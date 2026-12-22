import { g as getInput, s as setOutput, a as setFailed } from './chunks/actions.js';
import { readFileSync } from 'node:fs';
import { m as main } from './chunks/lib.js';
import 'assert';
import 'node:assert';
import 'node:net';
import 'node:http';
import 'node:stream';
import 'node:buffer';
import 'node:util';
import 'node:querystring';
import 'node:events';
import 'node:diagnostics_channel';
import 'node:tls';
import 'node:zlib';
import 'node:perf_hooks';
import 'node:util/types';
import 'node:worker_threads';
import 'node:url';
import 'node:async_hooks';
import 'node:console';
import 'node:dns';
import 'string_decoder';
import 'path';
import 'os';
import 'crypto';
import 'fs';
import 'http';
import 'https';
import 'net';
import 'tls';
import 'events';
import 'util';
import './chunks/vendor.js';
import 'querystring';
import 'stream';
import 'url';
import 'zlib';
import 'buffer';
import 'process';
import 'child_process';
import 'timers';
import './chunks/solana.js';
import 'fs/promises';
import './chunks/squads-client.js';

/**
 * The main function for the action.
 *
 * @returns Resolves when the action is complete.
 */
async function run() {
    try {
        // Retrieve inputs
        const rpc = getInput('rpc');
        const program = getInput('program');
        const buffer = getInput('buffer');
        const idlBuffer = getInput('idl-buffer');
        const metadataBuffer = getInput('metadata-buffer');
        const multisig = getInput('multisig');
        const keypair = readKeypair(getInput('keypair'), getInput('keypair-path'));
        const priorityFee = parseInt(getInput('priority-fee') || '100000', 10);
        const vaultIndex = parseInt(getInput('vault-index') || '0', 10);
        const pdaTx = getInput('pda-tx');
        const exportOnly = getInput('export') === 'true';
        const exportEncoding = getInput('export-encoding') || 'base58';
        // Validate numeric inputs
        if (isNaN(priorityFee))
            throw new Error('Invalid priority fee');
        if (isNaN(vaultIndex))
            throw new Error('Invalid vault index');
        if (exportEncoding !== 'base58' && exportEncoding !== 'base64')
            throw new Error('Invalid export encoding, use base58 or base64');
        // Call the squad-upgrade main function with the inputs
        const exportedTx = await main({
            rpc,
            program,
            buffer,
            idlBuffer,
            metadataBuffer,
            multisig,
            keypair,
            vaultIndex,
            priorityFee,
            pdaTx,
            exportOnly,
            exportEncoding
        });
        if (exportedTx)
            setOutput('tx', exportedTx);
    }
    catch (error) {
        // Fail the workflow run if an error occurs
        if (error instanceof Error)
            setFailed(error.message);
    }
}
/**
 * Returns the keypair JSON from either the `keypair` input or the file named
 * by the `keypair-path` input, or an empty string when neither is set. The
 * file is read as given and left in place.
 *
 * @param keypair Value of the `keypair` input.
 * @param keypairPath Value of the `keypair-path` input.
 * @returns The keypair as a JSON byte array string, or `''`.
 */
function readKeypair(keypair, keypairPath) {
    if (keypair && keypairPath)
        throw new Error("Set either 'keypair' or 'keypair-path', not both");
    if (!keypairPath)
        return keypair;
    return readFileSync(keypairPath, 'utf8');
}

/**
 * The entrypoint for the action. This file simply imports and runs the action's
 * main logic.
 */
/* istanbul ignore next */
run();
