/**
 * Command line entrypoint for closing buffers through Squads. See
 * close-buffer-cli.ts for the options.
 */
import { runCloseBufferCli } from './close-buffer-cli.js'

/* istanbul ignore next */
process.exitCode = await runCloseBufferCli(process.argv.slice(2))
