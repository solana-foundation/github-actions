import { g as getInput, s as setOutput, a as setFailed } from './chunks/actions.js';
import { c as closeBuffers, m as main } from './chunks/lib.js';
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
        const mode = getInput('mode') || 'upgrade';
        const rpc = getInput('rpc');
        const program = getInput('program');
        const buffer = getInput('buffer');
        const idlBuffer = getInput('idl-buffer');
        const metadataBuffer = getInput('metadata-buffer');
        const multisig = getInput('multisig');
        const keypair = getInput('keypair');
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
        let exportedTx;
        if (mode === 'close-buffer') {
            exportedTx = await closeBuffers({
                rpc,
                multisig,
                buffers: [buffer, idlBuffer, metadataBuffer].filter(Boolean),
                keypair,
                vaultIndex,
                priorityFee,
                recipient: getInput('recipient') || undefined,
                exportOnly,
                exportEncoding
            });
        }
        else if (mode === 'upgrade') {
            if (!program)
                throw new Error('program is required in upgrade mode');
            if (!buffer)
                throw new Error('buffer is required in upgrade mode');
            exportedTx = await main({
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
        }
        else {
            throw new Error(`Invalid mode ${mode}, use upgrade or close-buffer`);
        }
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
 * The entrypoint for the action. This file simply imports and runs the action's
 * main logic.
 */
/* istanbul ignore next */
run();
