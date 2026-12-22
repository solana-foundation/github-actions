import { cleanup, main } from './lib.mjs'

await main(() => cleanup(process.env))
