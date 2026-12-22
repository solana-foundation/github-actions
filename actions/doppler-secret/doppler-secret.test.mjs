import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A throwaway keypair made with solana-keygen for these tests only.
const KEYPAIR =
  '[73,59,173,24,223,214,69,38,198,30,99,230,198,230,254,46,136,212,84,55,253,17,181,101,66,75,210,202,135,122,250,171,234,17,138,156,137,55,144,97,156,99,101,29,150,233,24,5,144,189,178,197,1,225,254,121,143,230,44,157,80,21,215,146]'
const PUBKEY = 'Gkhv59EZmRzC8LY5GSxgbaAXnHrcvZvu4RUr5zeUvA5F'
const DOPPLER_TOKEN = 'dp.said.test-token'
const SUB = 'repo:acme/program:environment:mainnet'

/**
 * Serves GitHub's OIDC token endpoint and the three Doppler endpoints the
 * action calls. `secret` is the response to the secret fetch.
 */
async function startStub({
  secret = { status: 200, body: { value: { computed: KEYPAIR } } },
  login = { status: 200, body: { token: DOPPLER_TOKEN } }
} = {}) {
  const calls = { login: [], fetch: [], revoked: [] }
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const url = new URL(req.url, 'http://stub')
    const reply = ({ status, body }) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (url.pathname === '/github-oidc') {
      if (req.headers.authorization !== 'Bearer request-token') {
        return reply({ status: 401, body: {} })
      }
      const aud = url.searchParams.get('audience')
      return reply({ status: 200, body: { value: fakeJwt({ aud, sub: SUB }) } })
    }
    if (url.pathname === '/v3/auth/oidc' && req.method === 'POST') {
      calls.login.push(JSON.parse(raw))
      return reply(login)
    }
    if (url.pathname === '/v3/configs/config/secret') {
      calls.fetch.push({
        auth: req.headers.authorization,
        query: Object.fromEntries(url.searchParams)
      })
      return reply(secret)
    }
    if (url.pathname === '/v3/auth/revoke' && req.method === 'POST') {
      calls.revoked.push(JSON.parse(raw).token)
      return reply({ status: 200, body: {} })
    }
    reply({ status: 404, body: { messages: ['not found'] } })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  return { base, calls, close: () => server.close() }
}

function fakeJwt(claims) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${part({ alg: 'none' })}.${part(claims)}.sig`
}

/**
 * Runs the action's main script (and its post script, which the runner runs
 * at the end of the job) the way the runner would, and returns its log, exit
 * code, outputs and state.
 */
async function runAction(stub, inputs = {}, { idTokenEnv = true } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'doppler-secret-test-'))
  const runnerTemp = join(work, 'temp')
  const outputFile = join(work, 'output')
  const stateFile = join(work, 'state')
  writeFileSync(outputFile, '')
  writeFileSync(stateFile, '')
  mkdirSync(runnerTemp)

  const env = {
    PATH: process.env.PATH,
    RUNNER_TEMP: runnerTemp,
    GITHUB_OUTPUT: outputFile,
    GITHUB_STATE: stateFile,
    GITHUB_REPOSITORY_OWNER: 'acme',
    'INPUT_IDENTITY-ID': 'identity-123',
    INPUT_PROJECT: 'program',
    INPUT_CONFIG: 'prd',
    INPUT_NAME: 'MAINNET_DEPLOYER_KEYPAIR',
    INPUT_FORMAT: 'keypair',
    INPUT_AUDIENCE: '',
    'INPUT_API-HOST': stub.base
  }
  if (idTokenEnv) {
    env.ACTIONS_ID_TOKEN_REQUEST_URL = `${stub.base}/github-oidc?api-version=2.0`
    env.ACTIONS_ID_TOKEN_REQUEST_TOKEN = 'request-token'
  }
  for (const [k, v] of Object.entries(inputs)) {
    env[`INPUT_${k.toUpperCase()}`] = v
  }

  const result = await node('index.mjs', env)
  const outputs = parseCommandFile(outputFile)
  const state = parseCommandFile(stateFile)
  const fileWhileRunning = outputs.path && {
    contents: readFileSync(outputs.path, 'utf8'),
    mode: statSync(outputs.path).mode & 0o777
  }
  const post = await node('post.mjs', { ...env, STATE_dir: state.dir ?? '' })
  rmSync(work, { recursive: true, force: true })
  return { ...result, outputs, state, fileWhileRunning, post }
}

function node(script, env) {
  return new Promise((resolve) => {
    const child = spawn('node', [join(import.meta.dirname, script)], { env })
    let stdout = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stdout += d))
    child.on('close', (code) => resolve({ code, stdout }))
  })
}

function parseCommandFile(path) {
  return Object.fromEntries(
    readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => [
        line.slice(0, line.indexOf('=')),
        line.slice(line.indexOf('=') + 1)
      ])
  )
}

/** The log without `::add-mask::` lines, which hand values to the runner. */
function visibleLog(stdout) {
  return stdout
    .split('\n')
    .filter((line) => !line.startsWith('::add-mask::'))
    .join('\n')
}

test('writes a valid keypair to a 0600 file and outputs its public key', async () => {
  const stub = await startStub()
  try {
    const r = await runAction(stub)
    assert.equal(r.code, 0, r.stdout)
    assert.equal(r.outputs.pubkey, PUBKEY)
    assert.equal(r.fileWhileRunning.contents, KEYPAIR)
    assert.equal(r.fileWhileRunning.mode, 0o600)
    assert.ok(r.outputs.path.startsWith(r.state.dir))

    assert.deepEqual(stub.calls.login, [
      {
        identity: 'identity-123',
        token: fakeJwt({ aud: 'https://github.com/acme', sub: SUB })
      }
    ])
    assert.deepEqual(stub.calls.fetch, [
      {
        auth: `Bearer ${DOPPLER_TOKEN}`,
        query: {
          project: 'program',
          config: 'prd',
          name: 'MAINNET_DEPLOYER_KEYPAIR'
        }
      }
    ])
    assert.deepEqual(stub.calls.revoked, [DOPPLER_TOKEN])
    assert.ok(r.stdout.includes(`::add-mask::${KEYPAIR}`))
    assert.ok(r.stdout.includes(`::add-mask::${DOPPLER_TOKEN}`))
    assert.ok(!visibleLog(r.stdout).includes(KEYPAIR))

    assert.equal(r.post.code, 0, r.post.stdout)
    assert.ok(!existsSync(r.state.dir), 'post step deletes the directory')
  } finally {
    stub.close()
  }
})

test('format text writes any value and sets no pubkey', async () => {
  const url = 'https://rpc.example.com/?api-key=abc123'
  const stub = await startStub({
    secret: { status: 200, body: { value: { computed: url } } }
  })
  try {
    const r = await runAction(stub, {
      name: 'MAINNET_SOLANA_DEPLOY_URL',
      format: 'text'
    })
    assert.equal(r.code, 0, r.stdout)
    assert.equal(r.fileWhileRunning.contents, url)
    assert.equal(r.outputs.pubkey, undefined)
    assert.ok(!visibleLog(r.stdout).includes(url))
  } finally {
    stub.close()
  }
})

for (const [label, value] of [
  [
    'a base58 key',
    '3sbn2Hk8gPyJpwB4nEXQKbNyC7H3Se9QdwvVkTRjTHPd7C6Zj8yLxuPd4YpUxC3LQpWkm8R1hDSh3gTk7cVkqFt'
  ],
  ['an array of the wrong length', '[1,2,3]'],
  ['a key whose public half does not match', KEYPAIR.replace(/^\[73,/, '[74,')]
]) {
  test(`rejects ${label} without printing it`, async () => {
    const stub = await startStub({
      secret: { status: 200, body: { value: { computed: value } } }
    })
    try {
      const r = await runAction(stub)
      assert.equal(r.code, 1)
      assert.match(r.stdout, /::error::MAINNET_DEPLOYER_KEYPAIR /)
      assert.ok(!visibleLog(r.stdout).includes(value), r.stdout)
      assert.equal(r.outputs.path, undefined)
      assert.deepEqual(stub.calls.revoked, [DOPPLER_TOKEN])
    } finally {
      stub.close()
    }
  })
}

test('a rejected login names the audience and subject to check', async () => {
  const stub = await startStub({
    login: {
      status: 403,
      body: { messages: ['Identity rejected'], success: false }
    }
  })
  try {
    const r = await runAction(stub, { audience: 'https://github.com/other' })
    assert.equal(r.code, 1)
    assert.match(r.stdout, /HTTP 403: Identity rejected/)
    assert.match(r.stdout, /audience "https:\/\/github.com\/other"/)
    assert.ok(r.stdout.includes(`subject "${SUB}"`))
    assert.deepEqual(stub.calls.fetch, [])
  } finally {
    stub.close()
  }
})

test('revokes the Doppler token when the secret fetch fails', async () => {
  const stub = await startStub({
    secret: {
      status: 404,
      body: { messages: ['Could not find requested secret'] }
    }
  })
  try {
    const r = await runAction(stub)
    assert.equal(r.code, 1)
    assert.match(
      r.stdout,
      /HTTP 404 for MAINNET_DEPLOYER_KEYPAIR in program\/prd: Could not find/
    )
    assert.deepEqual(stub.calls.revoked, [DOPPLER_TOKEN])
    assert.equal(r.state.dir, undefined)
  } finally {
    stub.close()
  }
})

test('explains a missing id-token permission', async () => {
  const stub = await startStub()
  try {
    const r = await runAction(stub, {}, { idTokenEnv: false })
    assert.equal(r.code, 1)
    assert.match(r.stdout, /permissions: id-token: write/)
    assert.deepEqual(stub.calls.login, [])
  } finally {
    stub.close()
  }
})
