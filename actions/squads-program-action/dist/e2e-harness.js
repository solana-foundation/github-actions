import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { f as fetchProgramConfig, d as getMultisigCreateV2Instruction, e as fetchMultisig, h as fetchMaybeProposal, c as getProposalCreateInstruction, i as getProposalApproveInstruction, j as getVaultTransactionExecuteInstruction, k as fetchProposal, l as fetchVaultTransaction } from './chunks/squads-client.js';
import { a as createRpcClient, g as getVaultPda, b as getProposalPda, d as getTransactionPda, s as sendTransaction, S as SQUADS_PROGRAM_ID } from './chunks/lib.js';
import { ai as lamports, u as getAddressEncoder, x as createKeyPairSignerFromBytes, a as address, A as AccountRole, aj as createKeyPairSignerFromPrivateKeyBytes, e as getProgramDerivedAddress } from './chunks/solana.js';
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

/**
 * Sets up and drives a Squads multisig on a local surfnet for the end-to-end
 * tests in .github/workflows/e2e.yml. The surfnet runs the mainnet Squads
 * program, which validates every transaction built here and by the action.
 *
 * Usage:
 *   node dist/e2e-harness.js setup <rpc-url> <out-dir>
 *   node dist/e2e-harness.js approve-execute <rpc-url> <multisig> <approver-keypair-file>
 */
// Squads permission bits.
const INITIATE = 1;
const VOTE = 2;
const EXECUTE = 4;
// The send helpers log progress with console.log; send it to stderr so stdout
// carries only the key=value lines `setup` writes for $GITHUB_OUTPUT.
console.log = console.error;
/* istanbul ignore next */
const [command, ...args] = process.argv.slice(2);
/* istanbul ignore next */
if (command === 'setup') {
    await setup(args[0], args[1]);
}
else if (command === 'approve-execute') {
    await approveExecute(args[0], args[1], args[2]);
}
else {
    console.error(`Unknown command: ${command}`);
    process.exitCode = 1;
}
/**
 * Creates fresh deployer, approver and program keypairs, funds the deployer
 * and approver, and creates a 1-of-2 Squads multisig where the deployer can
 * only propose and the approver can vote and execute.
 *
 * Writes the keypairs as JSON files into `outDir` and prints `key=value` lines
 * for `$GITHUB_OUTPUT`, including the deployer and program keypairs inline in
 * the format the actions' `keypair` inputs take. These keys exist only on the
 * local surfnet.
 */
async function setup(rpcUrl, outDir) {
    const rpc = createRpcClient(rpcUrl);
    const [deployer, approver, program, createKey] = await Promise.all(Array.from({ length: 4 }, generateKeypair));
    for (const { signer } of [deployer, approver]) {
        const signature = await rpc
            .requestAirdrop(signer.address, lamports(100000000000n))
            .send();
        await waitForConfirmation(rpc, signature);
    }
    const programConfig = await fetchProgramConfig(rpc, await squadsPda('program_config'));
    const multisig = await squadsPda('multisig', getAddressEncoder().encode(createKey.signer.address));
    await send(rpc, [deployer.signer, createKey.signer], [
        getMultisigCreateV2Instruction({
            programConfig: programConfig.address,
            treasury: programConfig.data.treasury,
            multisig,
            createKey: createKey.signer,
            creator: deployer.signer,
            configAuthority: null,
            threshold: 1,
            members: [
                { key: deployer.signer.address, permissions: { mask: INITIATE } },
                {
                    key: approver.signer.address,
                    permissions: { mask: VOTE | EXECUTE }
                }
            ],
            timeLock: 0,
            rentCollector: null,
            memo: null
        })
    ]);
    mkdirSync(outDir, { recursive: true });
    const files = {
        deployer: join(outDir, 'deployer.json'),
        approver: join(outDir, 'approver.json'),
        program: join(outDir, 'program.json')
    };
    writeFileSync(files.deployer, deployer.json);
    writeFileSync(files.approver, approver.json);
    writeFileSync(files.program, program.json);
    const outputs = {
        deployer: deployer.signer.address,
        'deployer-keypair': deployer.json,
        'deployer-keypair-file': files.deployer,
        'approver-keypair-file': files.approver,
        'program-id': program.signer.address,
        'program-keypair': program.json,
        'program-keypair-file': files.program,
        multisig,
        vault: await getVaultPda(multisig, 0)
    };
    for (const [key, value] of Object.entries(outputs)) {
        process.stdout.write(`${key}=${value}\n`);
    }
}
/**
 * Creates the proposal for the multisig's most recent vault transaction (as a
 * member does in the Squads UI) unless it already exists, then approves and
 * executes it as the approver. Fails if any of these transactions fail or the
 * proposal does not end up executed.
 */
async function approveExecute(rpcUrl, multisigAddress, approverFile) {
    const rpc = createRpcClient(rpcUrl);
    const approver = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(approverFile, 'utf8'))));
    const multisig = address(multisigAddress);
    const { transactionIndex } = (await fetchMultisig(rpc, multisig, { commitment: 'confirmed' })).data;
    console.log(`Approving and executing transaction ${transactionIndex}`);
    const proposal = await getProposalPda(multisig, transactionIndex);
    const transaction = await getTransactionPda(multisig, transactionIndex);
    // The close-buffer flow creates its proposal; the upgrade flow leaves that
    // to a member.
    const existing = await fetchMaybeProposal(rpc, proposal, {
        commitment: 'confirmed'
    });
    if (!existing.exists) {
        await send(rpc, [approver], [
            getProposalCreateInstruction({
                multisig,
                proposal,
                creator: approver,
                rentPayer: approver,
                transactionIndex,
                draft: false
            })
        ]);
    }
    await send(rpc, [approver], [
        getProposalApproveInstruction({
            multisig,
            member: approver,
            proposal,
            args: { memo: null }
        })
    ]);
    const execute = getVaultTransactionExecuteInstruction({
        multisig,
        proposal,
        transaction,
        member: approver
    });
    const signature = await send(rpc, [approver], [
        {
            ...execute,
            accounts: [
                ...execute.accounts,
                ...(await executeAccounts(rpc, multisig, transaction))
            ]
        }
    ]);
    const { status } = (await fetchProposal(rpc, proposal, { commitment: 'confirmed' })).data;
    if (status.__kind !== 'Executed') {
        throw new Error(`Proposal ${proposal} is ${status.__kind}`);
    }
    console.log(`Executed transaction ${transactionIndex}: ${signature}`);
}
/**
 * Returns the accounts `vault_transaction_execute` takes after its named
 * ones: every account the stored message uses, with the message's
 * writability. The vault signs through the program, so no account is passed
 * as a signer.
 */
async function executeAccounts(rpc, multisig, transaction) {
    const { data } = await fetchVaultTransaction(rpc, transaction, {
        commitment: 'confirmed'
    });
    const { message } = data;
    // The action never creates these; supporting them would mean passing the
    // lookup tables and their loaded accounts too.
    if (message.addressTableLookups.length > 0) {
        throw new Error('Address lookup tables are not supported');
    }
    if (data.ephemeralSignerBumps.length > 0) {
        throw new Error('Ephemeral signers are not supported');
    }
    if (data.multisig !== multisig) {
        throw new Error(`Transaction ${transaction} belongs to ${data.multisig}`);
    }
    return message.accountKeys.map((key, index) => {
        const writable = index < message.numSigners
            ? index < message.numWritableSigners
            : index - message.numSigners < message.numWritableNonSigners;
        return {
            address: key,
            role: writable ? AccountRole.WRITABLE : AccountRole.READONLY
        };
    });
}
/**
 * Sends `instructions` signed by `signers`, the first of which pays, and
 * returns the signature. Throws with the program logs if the transaction
 * fails.
 */
async function send(rpc, signers, instructions) {
    const signature = await sendTransaction(rpc, { instructions }, signers, 1000);
    await waitForConfirmation(rpc, signature);
    return signature;
}
async function waitForConfirmation(rpc, signature) {
    for (let attempt = 0; attempt < 60; attempt++) {
        const transaction = await rpc
            .getTransaction(signature, {
            commitment: 'confirmed',
            encoding: 'json',
            maxSupportedTransactionVersion: 0
        })
            .send();
        if (transaction) {
            if (transaction.meta?.err) {
                console.error(transaction.meta.logMessages?.join('\n'));
                throw new Error(`Transaction ${signature} failed: ${JSON.stringify(transaction.meta.err, (_, value) => (typeof value === 'bigint' ? value.toString() : value))}`);
            }
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`Transaction ${signature} was not confirmed`);
}
/**
 * Generates a keypair and returns its signer and its 64-byte secret key as
 * the JSON array the Solana CLI and the actions' `keypair` inputs take.
 */
async function generateKeypair() {
    const seed = randomBytes(32);
    const signer = await createKeyPairSignerFromPrivateKeyBytes(seed);
    const secretKey = [...seed, ...getAddressEncoder().encode(signer.address)];
    return { signer, json: JSON.stringify(secretKey) };
}
async function squadsPda(...seeds) {
    const [pda] = await getProgramDerivedAddress({
        programAddress: SQUADS_PROGRAM_ID,
        seeds: ['multisig', ...seeds]
    });
    return pda;
}
