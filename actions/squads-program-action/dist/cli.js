import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import { c as closeBuffers } from './chunks/lib.js';
import './chunks/solana.js';
import 'events';
import 'https';
import 'http';
import 'net';
import 'querystring';
import 'tls';
import 'crypto';
import 'stream';
import 'url';
import 'zlib';
import 'util';
import 'buffer';
import './chunks/vendor.js';
import 'process';
import 'fs/promises';
import 'path';
import './chunks/squads-client.js';

const USAGE = `Usage: close-buffer --rpc <url> --multisig <address> --buffer <address> [--buffer <address> ...]
                    (--keypair <path> | --export) [options]

Creates a Squads proposal that closes program, program-metadata or Anchor IDL
buffers whose authority is the multisig vault.

Options:
  --rpc <url>               RPC URL
  --multisig <address>      Squads multisig address
  --buffer <address>        Buffer to close; repeat for several buffers
  --keypair <path>          Keypair file of a member with proposer permission
  --vault-index <n>         Squads vault index (default 0)
  --priority-fee <n>        Priority fee in lamports (default 100000)
  --recipient <address>     Account that receives the rent (default: the vault)
  --export                  Print the transaction for the Squads transaction
                            builder instead of creating the proposal
  --export-encoding <enc>   base58 (default) or base64
  -h, --help                Show this help`;
/**
 * Parses the `close-buffer` command line in `args` (without the node and
 * script paths) into the options for `closeBuffers`, reading the keypair file
 * it names. Returns undefined when help was requested.
 *
 * Throws with the usage text on unknown or missing options.
 */
function parseCloseBufferArgs(args) {
    let values;
    try {
        ;
        ({ values } = parseArgs({
            args,
            strict: true,
            options: {
                rpc: { type: 'string' },
                multisig: { type: 'string' },
                buffer: { type: 'string', multiple: true },
                keypair: { type: 'string' },
                'vault-index': { type: 'string', default: '0' },
                'priority-fee': { type: 'string', default: '100000' },
                recipient: { type: 'string' },
                export: { type: 'boolean', default: false },
                'export-encoding': { type: 'string', default: 'base58' },
                help: { type: 'boolean', short: 'h', default: false }
            }
        }));
    }
    catch (error) {
        throw new Error(`${error.message}\n\n${USAGE}`);
    }
    if (values.help)
        return undefined;
    const missing = ['rpc', 'multisig', 'buffer'].filter((name) => !values[name]?.length);
    if (!values.export && !values.keypair)
        missing.push('keypair');
    if (missing.length > 0) {
        throw new Error(`Missing ${missing.map((m) => `--${m}`).join(', ')}\n\n${USAGE}`);
    }
    const vaultIndex = Number(values['vault-index']);
    const priorityFee = Number(values['priority-fee']);
    if (!Number.isInteger(vaultIndex))
        throw new Error('Invalid --vault-index');
    if (!Number.isInteger(priorityFee))
        throw new Error('Invalid --priority-fee');
    const exportEncoding = values['export-encoding'];
    if (exportEncoding !== 'base58' && exportEncoding !== 'base64') {
        throw new Error('Invalid --export-encoding, use base58 or base64');
    }
    return {
        rpc: values.rpc,
        multisig: values.multisig,
        buffers: values.buffer,
        keypair: values.keypair
            ? readFileSync(values.keypair.replace(/^~(?=$|\/)/, homedir()), 'utf8')
            : undefined,
        vaultIndex,
        priorityFee,
        recipient: values.recipient,
        exportOnly: values.export,
        exportEncoding
    };
}
/**
 * Runs the `close-buffer` command with `args` and returns the process exit
 * code. Errors are printed rather than thrown.
 */
async function runCloseBufferCli(args) {
    try {
        const options = parseCloseBufferArgs(args);
        if (!options) {
            console.log(USAGE);
            return 0;
        }
        await closeBuffers(options);
        return 0;
    }
    catch (error) {
        console.error(error instanceof Error ? error.message : error);
        return 1;
    }
}

/**
 * Command line entrypoint for closing buffers through Squads. See
 * close-buffer-cli.ts for the options.
 */
/* istanbul ignore next */
process.exitCode = await runCloseBufferCli(process.argv.slice(2));
