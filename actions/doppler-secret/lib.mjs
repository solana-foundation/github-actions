// @ts-check
import { createPrivateKey, createPublicKey } from 'node:crypto'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const REQUEST_TIMEOUT_MS = 30_000

// DER header of a PKCS#8 Ed25519 private key; the 32-byte seed follows it.
const ED25519_PKCS8_PREFIX = Buffer.from(
  '302e020100300506032b657004220420',
  'hex'
)

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

/**
 * Fetches the secret the action inputs name and writes it to a new file only
 * the current user can read, under `RUNNER_TEMP`.
 *
 * Exchanges a GitHub OIDC token for a short-lived Doppler token, fetches one
 * secret with it, registers the token and the secret for log masking, and
 * revokes the Doppler token before returning, whether or not the fetch
 * succeeded. Sets the `path` output, and `pubkey` for `format: keypair`.
 * Saves the file's directory as `dir` state for `post.mjs` to delete.
 *
 * @param {NodeJS.ProcessEnv} env Runner environment: `INPUT_*`, `RUNNER_TEMP`,
 *   `GITHUB_OUTPUT`, `GITHUB_STATE`, `GITHUB_REPOSITORY_OWNER` and the
 *   `ACTIONS_ID_TOKEN_REQUEST_*` variables.
 * @returns {Promise<void>}
 * @throws {Error} With a message that never contains the secret or a token.
 */
export async function run(env) {
  const identity = requiredInput(env, 'identity-id')
  const project = requiredInput(env, 'project')
  const config = requiredInput(env, 'config')
  const name = requiredInput(env, 'name')
  const format = getInput(env, 'format') || 'keypair'
  if (format !== 'keypair' && format !== 'text') {
    throw new Error(`format must be keypair or text, got ${format}`)
  }
  const base = apiBase(getInput(env, 'api-host') || 'api.doppler.com')
  const audience =
    getInput(env, 'audience') ||
    `https://github.com/${env.GITHUB_REPOSITORY_OWNER}`
  const runnerTemp = env.RUNNER_TEMP
  if (!runnerTemp) throw new Error('RUNNER_TEMP is not set')

  const idToken = await requestIdToken(env, audience)
  mask(idToken)
  const token = await exchangeIdToken(base, identity, idToken)
  mask(token)

  try {
    log(`Fetching ${name} from Doppler ${project}/${config}`)
    const value = await fetchSecret(base, token, project, config, name)
    maskValue(value)

    let pubkey = ''
    if (format === 'keypair') {
      const keypair = parseKeypair(value, name)
      mask(base58(keypair))
      pubkey = base58(keypair.subarray(32))
    }

    // mkdtemp creates the directory with mode 0700.
    const dir = mkdtempSync(join(runnerTemp, 'doppler-secret-'))
    appendCommandFile(env, 'GITHUB_STATE', 'dir', dir)
    const path = join(dir, format === 'keypair' ? 'keypair.json' : 'secret')
    writeFileSync(path, value, { mode: 0o600, flag: 'wx' })

    appendCommandFile(env, 'GITHUB_OUTPUT', 'path', path)
    if (pubkey) {
      appendCommandFile(env, 'GITHUB_OUTPUT', 'pubkey', pubkey)
      log(`Public key: ${pubkey}`)
    }
  } finally {
    await revokeToken(base, token)
  }
}

/**
 * Deletes the directory `run` saved as `dir` state, if any.
 *
 * @param {NodeJS.ProcessEnv} env Runner environment, with `STATE_dir` set by
 *   the runner from the state `run` saved.
 */
export function cleanup(env) {
  const dir = env.STATE_dir
  if (dir) rmSync(dir, { recursive: true, force: true })
}

/**
 * Runs `fn` and turns a thrown error into a workflow error annotation and a
 * failing exit code.
 *
 * @param {() => unknown} fn
 */
export async function main(fn) {
  try {
    await fn()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stdout.write(`::error::${escapeCommandData(message)}\n`)
    process.exitCode = 1
  }
}

/**
 * Parses a Solana keypair in the JSON byte-array format that `solana-keygen`
 * writes and checks that its public half matches its private half.
 *
 * @param {string} value The secret value.
 * @param {string} name Secret name, used in error messages.
 * @returns {Buffer} The 64 keypair bytes: seed, then public key.
 * @throws {Error} Saying what is wrong without including the value.
 */
export function parseKeypair(value, name) {
  let parsed
  try {
    parsed = JSON.parse(value)
  } catch {
    // JSON.parse quotes part of its input in the error, so drop it.
    throw new Error(
      `${name} is not a JSON array. Store the keypair as the JSON byte array solana-keygen writes, or use format: text`
    )
  }
  if (!Array.isArray(parsed) || parsed.length !== 64) {
    throw new Error(
      `${name} must be a JSON array of 64 bytes, got ${Array.isArray(parsed) ? `${parsed.length} entries` : typeof parsed}`
    )
  }
  if (!parsed.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
    throw new Error(`${name} must contain only integers from 0 to 255`)
  }
  const bytes = Buffer.from(parsed)
  const privateKey = createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, bytes.subarray(0, 32)]),
    format: 'der',
    type: 'pkcs8'
  })
  const spki = createPublicKey(privateKey).export({
    format: 'der',
    type: 'spki'
  })
  if (!spki.subarray(-32).equals(bytes.subarray(32))) {
    throw new Error(
      `${name} is not a valid keypair: its last 32 bytes are not the public key of its first 32`
    )
  }
  return bytes
}

/**
 * Encodes bytes as base58 with the Bitcoin alphabet Solana uses.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function base58(bytes) {
  let n = 0n
  for (const b of bytes) n = n * 256n + BigInt(b)
  let out = ''
  while (n > 0n) {
    out = BASE58_ALPHABET[Number(n % 58n)] + out
    n /= 58n
  }
  for (const b of bytes) {
    if (b !== 0) break
    out = '1' + out
  }
  return out
}

/**
 * Returns the origin of the Doppler API from the `api-host` input: a host
 * name, which means HTTPS, or a full URL. Plain HTTP is allowed only for a
 * loopback host, for tests against a local stub.
 *
 * @param {string} host
 * @returns {string}
 */
export function apiBase(host) {
  const url = new URL(host.includes('://') ? host : `https://${host}`)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error(`api-host must use https, got ${url.protocol}`)
  }
  return url.origin
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {string} name
 */
function getInput(env, name) {
  return (env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`] ?? '').trim()
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {string} name
 */
function requiredInput(env, name) {
  const value = getInput(env, name)
  if (!value) throw new Error(`Input required and not supplied: ${name}`)
  return value
}

/**
 * Requests a GitHub OIDC token, as `@actions/core`'s `getIDToken` does.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {string} audience
 */
async function requestIdToken(env, audience) {
  const requestUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  if (!requestUrl || !requestToken) {
    throw new Error(
      'Could not request a GitHub OIDC token. Give the job `permissions: id-token: write`.'
    )
  }
  const url = new URL(requestUrl)
  url.searchParams.set('audience', audience)
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${requestToken}`,
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  if (!res.ok) {
    throw new Error(`GitHub OIDC token request failed with HTTP ${res.status}`)
  }
  const body = await res.json()
  if (typeof body?.value !== 'string' || !body.value) {
    throw new Error('GitHub OIDC token response had no token')
  }
  return body.value
}

/**
 * @param {string} base
 * @param {string} identity
 * @param {string} idToken
 */
async function exchangeIdToken(base, identity, idToken) {
  const res = await fetch(`${base}/v3/auth/oidc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identity, token: idToken }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  if (res.status === 401 || res.status === 403) {
    const claims = jwtClaims(idToken)
    throw new Error(
      `Doppler rejected the GitHub OIDC token for identity ${identity} (HTTP ${res.status}${await dopplerMessages(res)}). ` +
        `Check that the identity trusts audience "${claims.aud}" and subject "${claims.sub}".`
    )
  }
  if (!res.ok) {
    throw new Error(
      `Doppler OIDC login failed with HTTP ${res.status}${await dopplerMessages(res)}`
    )
  }
  const body = await res.json()
  if (typeof body?.token !== 'string' || !body.token) {
    throw new Error('Doppler OIDC login response had no token')
  }
  return body.token
}

/**
 * @param {string} base
 * @param {string} token
 * @param {string} project
 * @param {string} config
 * @param {string} name
 * @returns {Promise<string>}
 */
async function fetchSecret(base, token, project, config, name) {
  const url = new URL(`${base}/v3/configs/config/secret`)
  url.search = new URLSearchParams({ project, config, name }).toString()
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  if (!res.ok) {
    throw new Error(
      `Doppler returned HTTP ${res.status} for ${name} in ${project}/${config}${await dopplerMessages(res)}`
    )
  }
  const body = await res.json()
  const value = body?.value?.computed
  if (typeof value !== 'string') {
    throw new Error(
      `Doppler returned no value for ${name} in ${project}/${config}. A restricted secret may hide its value from this service account.`
    )
  }
  if (!value) throw new Error(`${name} in ${project}/${config} is empty`)
  return value
}

/**
 * Revokes a Doppler token. A failure is a warning: the token expires soon
 * anyway, and the step's result should reflect the fetch.
 *
 * @param {string} base
 * @param {string} token
 */
async function revokeToken(base, token) {
  try {
    const res = await fetch(`${base}/v3/auth/revoke`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    process.stdout.write(
      `::warning::${escapeCommandData(`Could not revoke the Doppler token: ${reason}`)}\n`
    )
  }
}

/**
 * Returns Doppler's error messages from a failed response as ` : a; b`, or an
 * empty string when the body has none.
 *
 * @param {Response} res
 */
async function dopplerMessages(res) {
  try {
    const body = await res.json()
    if (Array.isArray(body?.messages) && body.messages.length > 0) {
      return `: ${body.messages.join('; ').slice(0, 500)}`
    }
  } catch {
    // Not JSON; the status code alone has to do.
  }
  return ''
}

/**
 * Reads the `aud` and `sub` claims of a JWT without checking its signature.
 * They are only used to explain a rejected login.
 *
 * @param {string} jwt
 * @returns {{ aud?: string, sub?: string }}
 */
function jwtClaims(jwt) {
  try {
    const payload = jwt.split('.')[1] ?? ''
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    return {}
  }
}

/**
 * Registers a secret value for log masking, one line at a time: the runner
 * matches each log line against whole mask strings, so a mask that spans lines
 * would never match.
 *
 * @param {string} value
 */
function maskValue(value) {
  mask(value)
  const lines = value.split(/\r?\n/)
  if (lines.length < 2) return
  for (const line of lines) {
    // Short lines such as `[` or `  12,` in pretty-printed JSON reveal nothing
    // alone, and masking them would blank out unrelated log text.
    if (line.trim().length >= 8) mask(line.trim())
  }
}

/** @param {string} value */
function mask(value) {
  if (value) process.stdout.write(`::add-mask::${escapeCommandData(value)}\n`)
}

/** @param {string} message */
function log(message) {
  process.stdout.write(`${message}\n`)
}

/**
 * Appends `key=value` to a runner command file such as `$GITHUB_OUTPUT`.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {'GITHUB_OUTPUT' | 'GITHUB_STATE'} file
 * @param {string} key
 * @param {string} value
 */
function appendCommandFile(env, file, key, value) {
  const path = env[file]
  if (!path) throw new Error(`${file} is not set`)
  if (/[\r\n]/.test(value)) throw new Error(`${key} contains a line break`)
  appendFileSync(path, `${key}=${value}\n`)
}

/**
 * Escapes text for a `::command::` line, as `@actions/core` does.
 *
 * @param {string} s
 */
function escapeCommandData(s) {
  return s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
}
