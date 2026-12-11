// JSON-RPC proxy that forwards to a surfnet and adds `commitment` to
// `getMinimumBalanceForRentExemption` configs that omit it. Surfpool (through
// v1.10.0) rejects `[size, {}]` with "missing field `commitment`", which Agave
// accepts and @solana/kit sends when no default commitment is set. Remove this
// once surfpool accepts the empty config.
//
// Usage: node rpc-shim.mjs <listen-port> <upstream-rpc-url>
import http from 'node:http'

const [port, upstream] = process.argv.slice(2)

function patch(request) {
  const params = request?.params
  if (
    request?.method === 'getMinimumBalanceForRentExemption' &&
    Array.isArray(params) &&
    params[1] &&
    params[1].commitment === undefined
  ) {
    params[1] = { ...params[1], commitment: 'finalized' }
  }
  return request
}

http
  .createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', async () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString())
        const patched = Array.isArray(body) ? body.map(patch) : patch(body)
        const response = await fetch(upstream, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(patched)
        })
        res.writeHead(response.status, { 'content-type': 'application/json' })
        res.end(await response.text())
      } catch (error) {
        res.writeHead(502, { 'content-type': 'text/plain' })
        res.end(String(error))
      }
    })
  })
  .listen(Number(port), '127.0.0.1')
