import { a as address, g as getAddressDecoder, A as AccountRole, P as PROGRAM_METADATA_PROGRAM_ADDRESS, b as getBufferDecoder, c as AccountDiscriminator, d as getCloseInstruction, e as getProgramDerivedAddress, f as createAddressWithSeed, h as createNoopSigner, i as createRpc, j as createDefaultRpcTransport, k as createSolanaRpcApi, l as getBase64Encoder, D as DEFAULT_RPC_CONFIG, m as getTransactionEncoder, n as getCompiledTransactionMessageEncoder, s as signBytes, o as isWritableRole, p as isSignerRole, C as COMPUTE_BUDGET_PROGRAM_ADDRESS, q as getSetComputeUnitPriceInstruction, r as getSetComputeUnitLimitInstruction, t as getBase64Decoder, u as getAddressEncoder, v as getU64Encoder, w as bs58, x as createKeyPairSignerFromBytes, y as findCanonicalPda, z as ACCOUNT_HEADER_LENGTH, B as getTransferSolInstruction, E as getExtendInstruction, F as getSetDataInstruction, G as DataSource, H as Format, I as Compression, J as Encoding, K as getAllocateInstruction, L as getWriteInstruction, M as getInitializeInstruction, N as getTransactionDecoder, O as getCompiledTransactionMessageDecoder } from './solana.js';
import { M as MULTISIG_DISCRIMINATOR, g as getMultisigDecoder, a as getVaultTransactionCreateInstruction, S as SQUADS_MULTISIG_PROGRAM_PROGRAM_ADDRESS, b as getTransactionMessageEncoder, c as getProposalCreateInstruction } from './squads-client.js';

const BPF_UPGRADE_LOADER_ID$1 = address('BPFLoaderUpgradeab1e11111111111111111111111');
// UpgradeableLoaderState::Buffer, bincode encoded as a little-endian u32.
const LOADER_BUFFER_TAG = 1;
// UpgradeableLoaderInstruction::Close
const LOADER_CLOSE_DATA = new Uint8Array([5, 0, 0, 0]);
// sha256("account:IdlAccount")[..8]
const ANCHOR_IDL_ACCOUNT_DISCRIMINATOR = new Uint8Array([
    0x8c, 0x24, 0xa6, 0x02, 0x67, 0xc5, 0x21, 0xa4
]);
// Anchor's IDL_IX_TAG followed by IdlInstruction::Close
const ANCHOR_IDL_CLOSE_DATA = new Uint8Array([
    0x40, 0xf4, 0xbc, 0x78, 0xa7, 0xe9, 0x69, 0x0a, 0x05
]);
/**
 * Builds the instruction that closes `bufferAddress` with `authority` as its
 * signer and sends the rent to `recipient`.
 *
 * The buffer's owner picks the close instruction: the upgradeable BPF loader
 * for program buffers, program-metadata for metadata buffers, and Anchor's IDL
 * instruction for Anchor IDL buffers owned by any other program.
 *
 * Throws if the account is not a buffer of one of those kinds, if it is the
 * program's live Anchor IDL account, or if `authority` is not the buffer's
 * authority, so a proposal is never created for a close that cannot succeed.
 */
async function createCloseBufferInstruction(bufferAddress, account, authority, recipient) {
    const { owner, data } = account;
    if (owner === BPF_UPGRADE_LOADER_ID$1) {
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        if (data.length < 4 || view.getUint32(0, true) !== LOADER_BUFFER_TAG) {
            throw new Error(`${bufferAddress} is owned by the BPF loader but is not a program buffer`);
        }
        const bufferAuthority = data[4] === 1 ? getAddressDecoder().decode(data, 5) : undefined;
        assertAuthority(bufferAddress, bufferAuthority, authority);
        return {
            kind: 'program',
            instruction: {
                programAddress: BPF_UPGRADE_LOADER_ID$1,
                accounts: [
                    { address: bufferAddress, role: AccountRole.WRITABLE },
                    { address: recipient, role: AccountRole.WRITABLE },
                    { address: authority, role: AccountRole.READONLY_SIGNER }
                ],
                data: LOADER_CLOSE_DATA
            }
        };
    }
    if (owner === PROGRAM_METADATA_PROGRAM_ADDRESS) {
        const buffer = getBufferDecoder().decode(data);
        if (buffer.discriminator !== AccountDiscriminator.Buffer) {
            throw new Error(`${bufferAddress} is a program-metadata account but not a buffer`);
        }
        assertAuthority(bufferAddress, buffer.authority.__option === 'Some' ? buffer.authority.value : undefined, authority);
        return {
            kind: 'program-metadata',
            instruction: getCloseInstruction({
                account: bufferAddress,
                authority: createNoopSigner(authority),
                destination: recipient
            })
        };
    }
    if (data.length >= 40 &&
        ANCHOR_IDL_ACCOUNT_DISCRIMINATOR.every((byte, i) => data[i] === byte)) {
        if (bufferAddress === (await getAnchorIdlAddress(owner))) {
            throw new Error(`${bufferAddress} is the live Anchor IDL account of ${owner}, not a buffer`);
        }
        assertAuthority(bufferAddress, getAddressDecoder().decode(data, 8), authority);
        return {
            kind: 'anchor-idl',
            instruction: {
                programAddress: owner,
                accounts: [
                    { address: bufferAddress, role: AccountRole.WRITABLE },
                    { address: authority, role: AccountRole.READONLY_SIGNER },
                    { address: recipient, role: AccountRole.WRITABLE }
                ],
                data: ANCHOR_IDL_CLOSE_DATA
            }
        };
    }
    throw new Error(`${bufferAddress} (owner ${owner}) is not a program, program-metadata or Anchor IDL buffer`);
}
function assertAuthority(bufferAddress, bufferAuthority, expected) {
    if (bufferAuthority !== expected) {
        throw new Error(`Buffer ${bufferAddress} has authority ${bufferAuthority ?? 'none'}, ` +
            `but the Squads vault is ${expected}`);
    }
}
// Same as Anchor's `idlAddress`: derived with seed "anchor:idl" from the
// program's PDA with no seeds.
async function getAnchorIdlAddress(programId) {
    const [base] = await getProgramDerivedAddress({
        programAddress: programId,
        seeds: []
    });
    return createAddressWithSeed({
        baseAddress: base,
        programAddress: programId,
        seed: 'anchor:idl'
    });
}

/**
 * Like kit's `createSolanaRpc`, but without its default `confirmed`
 * commitment: requests that don't set one use the node's default
 * (`finalized`), as the action's previous @solana/web3.js `Connection` did.
 */
function createRpcClient(url) {
    return createRpc({
        api: createSolanaRpcApi({
            ...DEFAULT_RPC_CONFIG,
            // kit treats `finalized` as the server default and leaves requests
            // untouched. `undefined` instead adds `{ commitment: undefined }`, which
            // serializes to `{}` and makes Agave reject methods whose config
            // requires `commitment`, such as getMinimumBalanceForRentExemption.
            defaultCommitment: 'finalized'
        }),
        transport: createDefaultRpcTransport({ url })
    });
}
async function fetchAccount(rpc, address, commitment) {
    const { value } = await rpc
        .getAccountInfo(address, {
        encoding: 'base64',
        ...(commitment && { commitment })
    })
        .send();
    if (!value)
        return null;
    return {
        owner: value.owner,
        lamports: Number(value.lamports),
        data: new Uint8Array(getBase64Encoder().encode(value.data[0]))
    };
}

const accountsOf = (ix) => (ix.accounts ?? []);
const addressComparator = new Intl.Collator('en', {
    localeMatcher: 'best fit',
    usage: 'sort',
    sensitivity: 'variant',
    ignorePunctuation: false,
    numeric: false,
    caseFirst: 'lower'
}).compare;
// Same as web3.js `Transaction.compileMessage()`: signers first, then writable
// accounts, then by address; the fee payer always goes first.
function orderLegacyKeys(feePayer, instructions) {
    const metas = new Map();
    const merge = (address, isSigner, isWritable) => {
        const meta = metas.get(address);
        if (meta) {
            meta.isSigner ||= isSigner;
            meta.isWritable ||= isWritable;
        }
        else {
            metas.set(address, { isSigner, isWritable });
        }
    };
    for (const ix of instructions) {
        for (const account of accountsOf(ix)) {
            merge(account.address, isSignerRole(account.role), isWritableRole(account.role));
        }
    }
    for (const ix of instructions)
        merge(ix.programAddress, false, false);
    const sorted = [...metas].sort(([xAddress, x], [yAddress, y]) => {
        if (x.isSigner !== y.isSigner)
            return x.isSigner ? -1 : 1;
        if (x.isWritable !== y.isWritable)
            return x.isWritable ? -1 : 1;
        return addressComparator(xAddress, yAddress);
    });
    const rest = sorted.filter(([address]) => address !== feePayer);
    return [[feePayer, { isSigner: true, isWritable: true }], ...rest];
}
// Same as web3.js `CompiledKeys` (v0 messages): grouped by signer/writable,
// otherwise in the order accounts first appear, with the fee payer first.
function orderV0Keys(feePayer, instructions) {
    const metas = new Map([
        [feePayer, { isSigner: true, isWritable: true }]
    ]);
    const getOrInsert = (address) => {
        let meta = metas.get(address);
        if (!meta) {
            meta = { isSigner: false, isWritable: false };
            metas.set(address, meta);
        }
        return meta;
    };
    for (const ix of instructions) {
        getOrInsert(ix.programAddress);
        for (const account of accountsOf(ix)) {
            const meta = getOrInsert(account.address);
            meta.isSigner ||= isSignerRole(account.role);
            meta.isWritable ||= isWritableRole(account.role);
        }
    }
    const entries = [...metas];
    const group = (isSigner, isWritable) => entries.filter(([, meta]) => meta.isSigner === isSigner && meta.isWritable === isWritable);
    return [
        ...group(true, true),
        ...group(true, false),
        ...group(false, true),
        ...group(false, false)
    ];
}
function compileMessageKeys(version, feePayer, instructions) {
    const ordered = (version === 'legacy' ? orderLegacyKeys : orderV0Keys)(feePayer, instructions);
    if (ordered.length > 256) {
        throw new Error('Max static account keys length exceeded');
    }
    const staticAccounts = ordered.map(([address]) => address);
    const indexOf = new Map(staticAccounts.map((address, i) => [address, i]));
    const signers = ordered.filter(([, meta]) => meta.isSigner);
    return {
        header: {
            numSignerAccounts: signers.length,
            numReadonlySignerAccounts: signers.filter(([, m]) => !m.isWritable)
                .length,
            numReadonlyNonSignerAccounts: ordered.filter(([, m]) => !m.isSigner && !m.isWritable).length
        },
        staticAccounts,
        instructions: instructions.map((ix) => ({
            programAddressIndex: indexOf.get(ix.programAddress),
            accountIndices: accountsOf(ix).map((a) => indexOf.get(a.address)),
            data: new Uint8Array(ix.data ?? [])
        }))
    };
}
function compileMessage(version, feePayer, lifetimeToken, instructions) {
    const keys = compileMessageKeys(version, feePayer, instructions);
    const messageBytes = new Uint8Array(getCompiledTransactionMessageEncoder().encode(version === 'legacy'
        ? { version, lifetimeToken, ...keys }
        : { version, lifetimeToken, ...keys, addressTableLookups: [] }));
    return {
        messageBytes,
        signerAddresses: keys.staticAccounts.slice(0, keys.header.numSignerAccounts)
    };
}
/**
 * Encodes a compiled message as a wire transaction. Signature slots without a
 * signature are left zeroed.
 */
function serializeTransaction({ messageBytes, signerAddresses }, signatures = {}) {
    return new Uint8Array(getTransactionEncoder().encode({
        messageBytes: messageBytes,
        signatures: Object.fromEntries(signerAddresses.map((address) => [address, signatures[address] ?? null]))
    }));
}
/** Signs a compiled message and encodes it as a wire transaction. */
async function signTransaction(message, signers) {
    const signatures = {};
    for (const signer of signers) {
        if (!message.signerAddresses.includes(signer.address)) {
            throw new Error(`unknown signer: ${signer.address}`);
        }
        signatures[signer.address] = await signBytes(signer.keyPair.privateKey, message.messageBytes);
    }
    return serializeTransaction(message, signatures);
}

/** A transaction that landed on-chain and failed; resending cannot help. */
class TransactionFailedError extends Error {
}
/**
 * Returns the error for `signature`, which landed with `err`, including the
 * program logs when the RPC still has the transaction.
 */
async function transactionFailedError(rpc, signature, err, commitment) {
    // kit parses the numbers in transaction errors (instruction indexes and
    // custom codes, all small) as bigints, which JSON.stringify rejects.
    const details = JSON.stringify(err, (_, value) => typeof value === 'bigint' ? Number(value) : value);
    let logs;
    try {
        const transaction = await rpc
            .getTransaction(signature, {
            commitment: commitment === 'processed' ? 'confirmed' : commitment,
            encoding: 'json',
            maxSupportedTransactionVersion: 0
        })
            .send();
        logs = transaction?.meta?.logMessages;
    }
    catch {
        // The logs only add detail; the failure itself is already known.
    }
    return new TransactionFailedError(`Transaction ${signature} failed: ${details}` +
        (logs?.length ? `\n${logs.join('\n')}` : ''));
}
const toBase64 = (bytes) => getBase64Decoder().decode(bytes);
// Was getSimulationUnits
// Credit https://twitter.com/stegabob, originally from
// https://x.com/stegaBOB/status/1766662289392889920
const getSimulationComputeUnits = async (rpc, instructions, payer, commitment = 'confirmed') => {
    const testInstructions = [
        // Set an arbitrarily high number in simulation
        // so we can be sure the transaction will succeed
        // and get the real compute units used
        getSetComputeUnitLimitInstruction({ units: 1_400_000 }),
        ...instructions
    ];
    const testTransaction = serializeTransaction(compileMessage(0, payer, 
    // RecentBlockhash can by any public key during simulation
    // since 'replaceRecentBlockhash' is set to 'true' below
    '11111111111111111111111111111111', testInstructions));
    const rpcResponse = await rpc
        .simulateTransaction(toBase64(testTransaction), {
        encoding: 'base64',
        replaceRecentBlockhash: true,
        sigVerify: false,
        commitment
    })
        .send();
    if (rpcResponse?.value?.err) {
        const logs = rpcResponse.value.logs?.join('\n  • ') || 'No logs available';
        throw new Error(`Transaction simulation failed:\n  •${logs}` +
            // Kit returns the error's numbers as bigints; print them as numbers
            JSON.stringify(rpcResponse?.value?.err, (_, v) => typeof v === 'bigint' ? Number(v) : v));
    }
    return Number(rpcResponse.value.unitsConsumed) || null;
};
/**
 * Constants for transaction retry configuration
 */
const RETRY_INTERVAL_MS = 2000;
const RETRY_INTERVAL_INCREASE = 200;
const MAX_RETRIES = 15;
/**
 * Default configuration values for transaction sending
 */
const DEFAULT_SEND_OPTIONS = {
    maxRetries: MAX_RETRIES,
    initialDelayMs: RETRY_INTERVAL_MS,
    commitment: 'confirmed',
    skipPreflight: true
};
/**
 * Sends a transaction with automatic retries and status updates
 *
 * @param rpc - The Solana RPC client
 * @param transaction - The transaction to send
 * @param signers - Array of signers needed for the transaction
 * @param options - Optional configuration for the retry mechanism
 *
 * @returns Promise that resolves to the transaction signature
 *
 * @remarks
 * This function implements a robust retry mechanism that:
 * 1. Signs the transaction (if signers are provided)
 * 2. Sends the transaction only once
 * 3. Monitors the transaction status until confirmation
 * 4. Retries on failure with a fixed delay
 * 5. Provides detailed status updates through the callback
 *
 * The function uses default values that can be partially overridden through the options parameter.
 * Default values are defined in DEFAULT_SEND_OPTIONS.
 *
 * Status updates include:
 * - "created": Initial transaction state
 * - "signed": Transaction has been signed
 * - "sent": Transaction has been sent (includes signature)
 * - "confirmed": Transaction is confirmed or finalized
 *
 * @throws Error if the transaction lands and fails (with its program logs),
 * without retrying, or is not confirmed after all retry attempts
 */
async function sendTransactionWithRetry(rpc, transaction, signers, { maxRetries = DEFAULT_SEND_OPTIONS.maxRetries, initialDelayMs = DEFAULT_SEND_OPTIONS.initialDelayMs, commitment = DEFAULT_SEND_OPTIONS.commitment, skipPreflight = DEFAULT_SEND_OPTIONS.skipPreflight, onStatusUpdate = (status) => console.log('Transaction status:', status) } = {}) {
    onStatusUpdate?.({ status: 'created' });
    if (transaction.recentBlockhash === undefined) {
        console.log('No blockhash provided. Setting recent blockhash');
        const { value } = await rpc.getLatestBlockhash({ commitment }).send();
        transaction.recentBlockhash = value.blockhash;
    }
    if (transaction.feePayer === undefined) {
        if (signers.length === 0) {
            throw new Error('No signers or fee payer provided');
        }
        transaction.feePayer = signers[0].address;
    }
    // Sign the transaction
    const wireTransaction = toBase64(await signTransaction(compileMessage('legacy', transaction.feePayer, transaction.recentBlockhash, transaction.instructions), signers));
    onStatusUpdate?.({ status: 'signed' });
    let signature = null;
    let status = null;
    let retries = 0;
    // Setting a minimum to decrease spam and for the confirmation to work
    let delayBetweenRetries = Math.max(initialDelayMs, 500);
    while (retries < maxRetries) {
        try {
            const isFirstSend = signature === null;
            // Send transaction if not sent yet
            signature = await rpc
                .sendTransaction(wireTransaction, {
                encoding: 'base64',
                skipPreflight,
                // Preflight commitment is irrelevant when preflight is skipped
                preflightCommitment: skipPreflight ? 'processed' : commitment,
                maxRetries: 0n
            })
                .send();
            if (isFirstSend) {
                onStatusUpdate?.({ status: 'sent', signature });
            }
            // Poll for confirmation
            let pollTimeout = delayBetweenRetries;
            const timeBetweenPolls = 500;
            while (pollTimeout > 0) {
                await new Promise((resolve) => setTimeout(resolve, timeBetweenPolls));
                const response = await rpc.getSignatureStatuses([signature]).send();
                if (response?.value?.[0]) {
                    status = response.value[0];
                    if (status.confirmationStatus === 'confirmed' ||
                        status.confirmationStatus === 'finalized') {
                        if (status.err) {
                            throw await transactionFailedError(rpc, signature, status.err, commitment);
                        }
                        onStatusUpdate?.({ status: 'confirmed', result: status });
                        return signature;
                    }
                }
                pollTimeout -= timeBetweenPolls;
            }
        }
        catch (error) {
            if (error instanceof TransactionFailedError)
                throw error;
            if (error instanceof Error) {
                console.log(`Attempt ${retries + 1} failed:`, error.message);
            }
            else {
                console.log(`Attempt ${retries + 1} failed:`, error);
            }
        }
        retries++;
        if (retries < maxRetries) {
            onStatusUpdate?.({ status: 'retry', signature: signature ?? null });
            delayBetweenRetries += RETRY_INTERVAL_INCREASE;
        }
    }
    throw new Error(`Transaction failed after ${maxRetries} attempts`);
}
/**
 * Prepares a transaction by adding compute budget instructions
 *
 * @param rpc - The Solana RPC client
 * @param tx - The transaction to prepare
 * @param payer - The address of the transaction payer
 * @param priorityFee - Priority fee in microLamports (default: 10000 which is the minimum required for helius to see a transaction as priority)
 * @param computeUnitBuffer - Optional buffer to add to simulated compute units
 *
 * @remarks
 * This function:
 * 1. Adds a compute unit price instruction with the specified priority fee
 * 2. Simulates the transaction to determine required compute units
 * 3. Applies any specified compute unit buffers
 * 4. Adds a compute unit limit instruction based on the simulation
 *
 * The compute unit buffer can be specified as:
 * - A multiplier (e.g., 1.1 adds 10% to simulated units)
 * - A fixed value (e.g., 1000 adds 1000 compute units)
 * - Both (multiplier is applied first, then fixed value is added)
 *
 * Priority Fees:
 * To find an appropriate priority fee, refer to your RPC provider's documentation:
 * - Helius: https://docs.helius.dev/solana-apis/priority-fee-api
 * - Triton: https://docs.triton.one/chains/solana/improved-priority-fees-api
 * - Quicknode: https://www.quicknode.com/docs/solana/qn_estimatePriorityFees
 *
 * @throws If the transaction simulation fails
 */
async function prepareTransactionWithCompute(rpc, tx, payer, priorityFee = 10000, computeUnitBuffer = {}, commitment = 'confirmed') {
    tx.instructions.push(getSetComputeUnitPriceInstruction({
        microLamports: priorityFee
    }));
    const simulatedCompute = await getSimulationComputeUnits(rpc, tx.instructions, payer, commitment);
    if (simulatedCompute === null) {
        throw new Error('Failed to simulate compute units');
    }
    console.log('Simulated compute units', simulatedCompute);
    // Apply buffer to compute units
    let finalComputeUnits = simulatedCompute;
    if (computeUnitBuffer.multiplier) {
        finalComputeUnits = Math.floor(finalComputeUnits * computeUnitBuffer.multiplier);
    }
    if (computeUnitBuffer.fixed) {
        finalComputeUnits += computeUnitBuffer.fixed;
    }
    console.log('Final compute units (with buffer)', finalComputeUnits);
    tx.instructions.push(getSetComputeUnitLimitInstruction({
        units: finalComputeUnits
    }));
}
/**
 * Sends a transaction with compute unit optimization and automatic retries
 *
 * @param rpc - The Solana RPC client
 * @param transaction - The transaction to send
 * @param signers - Array of signers needed for the transaction
 * @param priorityFee - Priority fee in microLamports (default: 10000 which is the minimum required for helius to see a transaction as priority)
 * @param options - Optional configuration for retry mechanism and compute units
 * @returns Promise that resolves to the transaction signature
 * @throws If simulation fails, the transaction lands and fails (with its
 * program logs), or it is not confirmed after all retry attempts
 *
 * @example
 * ```typescript
 * const signature = await sendTransaction(
 *   rpc,
 *   { instructions },
 *   [payer],
 *   10000,
 *   {
 *     computeUnitBuffer: { multiplier: 1.1 },
 *     onStatusUpdate: (status) => console.log(status),
 *   }
 * );
 * ```
 */
async function sendTransaction(rpc, transaction, signers, priorityFee = 10000, options = {}) {
    const { computeUnitBuffer: userComputeBuffer, // Rename to make clear it's user provided
    commitment = 'confirmed', ...sendOptions } = options;
    // Use user provided buffer or default to 1.1 multiplier
    const computeUnitBuffer = userComputeBuffer ?? { multiplier: 1.1 };
    if (transaction.recentBlockhash === undefined) {
        console.log('No blockhash provided. Setting recent blockhash');
        const { value } = await rpc.getLatestBlockhash({ commitment }).send();
        transaction.recentBlockhash = value.blockhash;
    }
    if (transaction.feePayer === undefined) {
        if (signers.length === 0) {
            throw new Error('No signers or fee payer provided');
        }
        transaction.feePayer = signers[0].address;
    }
    // Skip compute preparation if transaction already has compute instructions
    const hasComputeInstructions = transaction.instructions.some((ix) => ix.programAddress === COMPUTE_BUDGET_PROGRAM_ADDRESS);
    if (hasComputeInstructions) {
        console.log('Transaction already has compute instructions, skipping compute preparation');
        return sendTransactionWithRetry(rpc, transaction, signers, {
            commitment,
            ...sendOptions
        });
    }
    await prepareTransactionWithCompute(rpc, transaction, transaction.feePayer, priorityFee, computeUnitBuffer, commitment);
    return sendTransactionWithRetry(rpc, transaction, signers, {
        commitment,
        ...sendOptions
    });
}

const SQUADS_PROGRAM_ID = SQUADS_MULTISIG_PROGRAM_PROGRAM_ADDRESS;
const SEED_PREFIX = Buffer.from('multisig');
const SEED_VAULT = Buffer.from('vault');
const SEED_TRANSACTION = Buffer.from('transaction');
const SEED_PROPOSAL = Buffer.from('proposal');
async function getVaultPda(multisigPda, index) {
    const [pda] = await getProgramDerivedAddress({
        programAddress: SQUADS_PROGRAM_ID,
        seeds: [
            SEED_PREFIX,
            getAddressEncoder().encode(multisigPda),
            SEED_VAULT,
            Buffer.from([index])
        ]
    });
    return pda;
}
async function getTransactionPda(multisigPda, index) {
    const [pda] = await getProgramDerivedAddress({
        programAddress: SQUADS_PROGRAM_ID,
        seeds: [
            SEED_PREFIX,
            getAddressEncoder().encode(multisigPda),
            SEED_TRANSACTION,
            getU64Encoder().encode(index)
        ]
    });
    return pda;
}
async function getProposalPda(multisigPda, transactionIndex) {
    const [pda] = await getProgramDerivedAddress({
        programAddress: SQUADS_PROGRAM_ID,
        seeds: [
            SEED_PREFIX,
            getAddressEncoder().encode(multisigPda),
            SEED_TRANSACTION,
            getU64Encoder().encode(transactionIndex),
            SEED_PROPOSAL
        ]
    });
    return pda;
}
async function fetchMultisigTransactionIndex(rpc, multisigPda) {
    const account = await fetchAccount(rpc, multisigPda);
    if (!account) {
        throw new Error(`Unable to find Multisig account at ${multisigPda}`);
    }
    if (account.owner !== SQUADS_PROGRAM_ID) {
        throw new Error(`Account ${multisigPda} is not owned by the Squads program (${account.owner})`);
    }
    if (!Buffer.from(account.data.subarray(0, 8)).equals(Buffer.from(MULTISIG_DISCRIMINATOR))) {
        throw new Error(`Account ${multisigPda} is not a Squads multisig`);
    }
    return getMultisigDecoder().decode(account.data).transactionIndex;
}
// Serializes the message in the compact format the Squads program expects for
// `vault_transaction_create` (u8/u16 length prefixes instead of Borsh's u32).
// Address lookup tables are not supported, so the message only has static keys.
function transactionMessageToMultisigBytes(payer, instructions) {
    const { header, staticAccounts, instructions: compiled } = compileMessageKeys(0, payer, instructions);
    return new Uint8Array(getTransactionMessageEncoder().encode({
        numSigners: header.numSignerAccounts,
        numWritableSigners: header.numSignerAccounts - header.numReadonlySignerAccounts,
        numWritableNonSigners: staticAccounts.length -
            header.numSignerAccounts -
            header.numReadonlyNonSignerAccounts,
        accountKeys: staticAccounts,
        instructions: compiled.map((ix) => ({
            programIdIndex: ix.programAddressIndex,
            accountIndexes: ix.accountIndices,
            data: Array.from(ix.data)
        })),
        addressTableLookups: []
    }));
}
async function createVaultTransactionCreateInstruction({ multisigPda, transactionIndex, creator, vaultIndex, vaultPda, instructions, memo }) {
    const creatorSigner = createNoopSigner(creator);
    return getVaultTransactionCreateInstruction({
        multisig: multisigPda,
        transaction: await getTransactionPda(multisigPda, transactionIndex),
        creator: creatorSigner,
        rentPayer: creatorSigner,
        vaultIndex,
        ephemeralSigners: 0,
        transactionMessage: transactionMessageToMultisigBytes(vaultPda, instructions),
        memo: memo ?? null
    });
}

const REALLOC_LIMIT = 10240;
const MAX_TRANSACTION_BYTES = 1232;
const BPF_UPGRADE_LOADER_ID = address('BPFLoaderUpgradeab1e11111111111111111111111');
const SYSVAR_RENT_ADDRESS = address('SysvarRent111111111111111111111111111111111');
const SYSVAR_CLOCK_ADDRESS = address('SysvarC1ock11111111111111111111111111111111');
async function main({ rpc, program, buffer, idlBuffer, metadataBuffer, multisig: multisigAddress, keypair, vaultIndex, priorityFee, pdaTx, exportOnly, exportEncoding }) {
    if (!exportOnly && !keypair) {
        throw new Error('keypair is required unless export is true');
    }
    const keypairObj = keypair
        ? await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(keypair)))
        : undefined;
    const connection = createRpcClient(rpc);
    const multisigPda = address(multisigAddress);
    const programId = address(program);
    const programBuffer = address(buffer);
    let idlBufferObj;
    let metadataBufferObj;
    if (idlBuffer != null && idlBuffer !== '') {
        idlBufferObj = address(idlBuffer);
    }
    if (metadataBuffer != null && metadataBuffer !== '') {
        metadataBufferObj = address(metadataBuffer);
    }
    if (idlBufferObj && metadataBufferObj) {
        throw new Error('Cannot use both idl-buffer and metadata-buffer. ' +
            'Use idl-buffer for Anchor IDL or metadata-buffer for program-metadata.');
    }
    // Get vault PDA (authority)
    const vaultPda = await getVaultPda(multisigPda, vaultIndex);
    console.log('\n=== Setup Info ===');
    console.log('Multisig:', multisigPda.toString());
    console.log('Vault:', vaultPda.toString());
    console.log('Program:', programId.toString());
    console.log('Program Buffer:', programBuffer.toString());
    if (idlBufferObj)
        console.log('Anchor IDL Buffer:', idlBufferObj.toString());
    if (metadataBufferObj)
        console.log('Metadata Buffer:', metadataBufferObj.toString());
    console.log('Extracted PDA transaction:', pdaTx?.toString());
    // Get current and new program sizes
    const programAccount = await getAccountInfoWithRetry(connection, programId);
    const bufferAccount = await getAccountInfoWithRetry(connection, programBuffer);
    if (!programAccount || !bufferAccount) {
        throw new Error('Could not fetch program or buffer account');
    }
    // The program buffer's rent goes here when the upgrade consumes it, and the
    // IDL buffer's rent when it is closed below.
    const spill = keypairObj?.address ?? vaultPda;
    const programUpgradeIx = await createProgramUpgradeInstruction(programId, programBuffer, vaultPda, spill);
    // Build transaction message with all instructions
    let instructions = [];
    let memo = 'Program upgrade';
    // Add Anchor IDL upgrade instruction if IDL buffer is provided
    if (idlBufferObj) {
        const idlUpgradeIx = await createIdlUpgradeInstruction(programId, idlBufferObj, vaultPda);
        instructions.push(idlUpgradeIx);
        memo += ' with Anchor IDL update';
    }
    // Add program-metadata IDL instruction(s) if metadata buffer is provided
    if (metadataBufferObj) {
        const metadataIxs = await createMetadataInstructions(connection, programId, metadataBufferObj, vaultPda);
        instructions.push(...metadataIxs);
        memo += ' with program-metadata IDL update';
    }
    // Add program upgrade instruction
    instructions.push(programUpgradeIx);
    // Anchor's SetBuffer and program-metadata's SetData copy the IDL buffer
    // without closing it, unlike the program upgrade, so close it here.
    const idlSourceBuffer = idlBufferObj ?? metadataBufferObj;
    if (idlSourceBuffer) {
        const account = await fetchAccount(connection, idlSourceBuffer, 'confirmed');
        if (!account) {
            throw new Error(`IDL buffer ${idlSourceBuffer} not found`);
        }
        const { instruction } = await createCloseBufferInstruction(idlSourceBuffer, account, vaultPda, spill);
        instructions.push(instruction);
        console.log(`Closing IDL buffer ${idlSourceBuffer} after the update`);
    }
    // Add verification instruction if provided
    if (pdaTx) {
        const verificationTx = await parseVerificationTransaction(pdaTx);
        if (verificationTx.instructions.length > 0) {
            console.log('Adding verification instruction');
            instructions = [verificationTx.instructions[1], ...instructions];
            memo += ' and PDA verification';
        }
    }
    if (exportOnly) {
        const encoded = buildExportTransaction(instructions, vaultPda, (await connection.getLatestBlockhash().send()).value.blockhash, exportEncoding);
        console.log('\n=== Exported Combined Transaction ===');
        console.log('Import this transaction into the Squads transaction builder to create the upgrade proposal:');
        console.log(encoded);
        return encoded;
    }
    if (!keypairObj) {
        throw new Error('keypair is required unless export is true');
    }
    // The Squads transaction message does not include a blockhash, but the
    // web3.js implementation fetched one here; kept so RPC traffic is unchanged.
    await connection.getLatestBlockhash().send();
    // Get next transaction index
    const currentTransactionIndex = await fetchMultisigTransactionIndex(connection, multisigPda);
    const newTransactionIndex = currentTransactionIndex + 1n;
    try {
        console.log('\n=== Creating Upgrade Transaction ===');
        // Create vault transaction instruction
        const createVaultTxIx = await createVaultTransactionCreateInstruction({
            multisigPda,
            transactionIndex: newTransactionIndex,
            creator: keypairObj.address,
            vaultIndex: vaultIndex,
            vaultPda,
            instructions,
            memo
        });
        // Create transaction and add compute budget
        const tx = {
            instructions: [createVaultTxIx],
            recentBlockhash: (await connection.getLatestBlockhash().send()).value
                .blockhash
        };
        // Send transaction
        const createVaultSignature = await sendTransaction(connection, tx, [keypairObj], priorityFee);
        console.log('Transaction Created - Signature:', createVaultSignature);
        // Create proposal instruction
        console.log('\n=== Creating Proposal ===');
        console.log('\nWith transaction index:', newTransactionIndex);
        console.log('\nPlease approve in Squads UI: https://v4.squads.so/');
    }
    catch (error) {
        console.error('\n=== Error ===');
        console.error('Error details:', error);
        process.exit(1);
    }
}
async function createMetadataInstructions(connection, programId, bufferAddress, authority) {
    const programAddr = programId;
    const bufferAddr = bufferAddress;
    const [metadataPda] = await findCanonicalPda({
        program: programAddr,
        seed: 'idl'
    });
    const programDataAddress = await getProgramDataAddress(programId);
    const programDataAddr = programDataAddress;
    console.log('\n=== Program Metadata Info ===');
    console.log('Metadata PDA:', metadataPda);
    console.log('Buffer:', bufferAddr);
    console.log('Program Data:', programDataAddress.toString());
    const authoritySigner = createNoopSigner(authority);
    const metadataAccount = await fetchAccount(connection, metadataPda, 'confirmed');
    // A CI pre-fund creates a system-owned account at the PDA before Allocate.
    // Treat anything not owned by program-metadata as "does not exist yet".
    const existingMetadata = metadataAccount &&
        metadataAccount.owner === PROGRAM_METADATA_PROGRAM_ADDRESS
        ? metadataAccount
        : null;
    if (existingMetadata) {
        console.log('Metadata account exists, updating via SetData');
        const bufferAccount = await fetchAccount(connection, bufferAddress, 'confirmed');
        if (!bufferAccount) {
            throw new Error(`Metadata buffer account ${bufferAddress.toString()} not found. ` +
                'Make sure the buffer was created and is on the correct cluster.');
        }
        const newDataLength = bufferAccount.data.length > ACCOUNT_HEADER_LENGTH
            ? bufferAccount.data.length - ACCOUNT_HEADER_LENGTH
            : bufferAccount.data.length;
        const currentDataLength = existingMetadata.data.length > ACCOUNT_HEADER_LENGTH
            ? existingMetadata.data.length - ACCOUNT_HEADER_LENGTH
            : existingMetadata.data.length;
        const sizeDifference = newDataLength - currentDataLength;
        console.log(`Current metadata data: ${currentDataLength} bytes, ` +
            `new buffer data: ${newDataLength} bytes, ` +
            `size difference: ${sizeDifference} bytes`);
        const updateInstructions = [];
        if (sizeDifference > 0) {
            // Prefer rent already sitting on the metadata account (e.g. CI pre-fund).
            // Only transfer the shortfall from the vault — a zero shortfall means no
            // SystemProgram.transfer, which Squads otherwise marks as insecure.
            const requiredRent = Number(await connection
                .getMinimumBalanceForRentExemption(BigInt(existingMetadata.data.length + sizeDifference))
                .send());
            const shortfall = Math.max(0, requiredRent - existingMetadata.lamports);
            if (shortfall > 0) {
                console.log(`Transferring ${shortfall} lamports shortfall for size increase ` +
                    `(required ${requiredRent}, have ${existingMetadata.lamports})`);
                updateInstructions.push(getTransferSolInstruction({
                    source: authoritySigner,
                    destination: metadataPda,
                    amount: BigInt(shortfall)
                }));
            }
            else {
                console.log(`Metadata account already rent-funded for new size ` +
                    `(${existingMetadata.lamports} >= ${requiredRent}); skipping SystemProgram.transfer`);
            }
            if (sizeDifference > REALLOC_LIMIT) {
                let remaining = sizeDifference;
                while (remaining > 0) {
                    const chunk = Math.min(remaining, REALLOC_LIMIT);
                    updateInstructions.push(getExtendInstruction({
                        account: metadataPda,
                        authority: authoritySigner,
                        program: programAddr,
                        programData: programDataAddr,
                        length: chunk
                    }));
                    remaining -= chunk;
                }
            }
        }
        updateInstructions.push(getSetDataInstruction({
            metadata: metadataPda,
            authority: authoritySigner,
            buffer: bufferAddr,
            program: programAddr,
            programData: programDataAddr,
            encoding: Encoding.Utf8,
            compression: Compression.Zlib,
            format: Format.Json,
            dataSource: DataSource.Direct
        }));
        return updateInstructions;
    }
    // Metadata account does not exist — follow the SDK's create flow:
    // Transfer -> Allocate -> Extend (if needed) -> Write -> Initialize
    console.log('Metadata account does not exist, adding init instructions');
    const bufferAccount = await fetchAccount(connection, bufferAddress, 'confirmed');
    if (!bufferAccount) {
        throw new Error(`Metadata buffer account ${bufferAddress.toString()} not found. ` +
            'Make sure the buffer was created and is on the correct cluster.');
    }
    const dataLength = bufferAccount.data.length > ACCOUNT_HEADER_LENGTH
        ? bufferAccount.data.length - ACCOUNT_HEADER_LENGTH
        : bufferAccount.data.length;
    const accountSize = BigInt(ACCOUNT_HEADER_LENGTH) + BigInt(dataLength);
    const rentLamports = Number(await connection.getMinimumBalanceForRentExemption(accountSize).send());
    console.log(`Buffer data: ${bufferAccount.data.length} bytes, ` +
        `data portion: ${dataLength} bytes, ` +
        `target account size: ${accountSize} bytes, ` +
        `rent: ${rentLamports} lamports`);
    const instructions = [];
    // 1. Fund the metadata PDA with rent only if CI did not already pre-fund it.
    // CreateAccountAllowPrefund accepts a system-owned pre-funded PDA.
    // `metadataAccount` here may be a system-owned pre-fund from CI.
    const existingLamports = metadataAccount?.lamports ?? 0;
    const initShortfall = Math.max(0, rentLamports - existingLamports);
    if (initShortfall > 0) {
        console.log(`Funding new metadata PDA with ${initShortfall} lamports ` +
            `(required ${rentLamports}, have ${existingLamports})`);
        instructions.push(getTransferSolInstruction({
            source: authoritySigner,
            destination: metadataPda,
            amount: BigInt(initShortfall)
        }));
    }
    else {
        console.log(`Metadata PDA already pre-funded with ${existingLamports} lamports; ` +
            `skipping SystemProgram.transfer`);
    }
    // 2. Allocate the PDA as a program-metadata buffer
    instructions.push(getAllocateInstruction({
        buffer: metadataPda,
        authority: authoritySigner,
        program: programAddr,
        programData: programDataAddr,
        seed: 'idl'
    }));
    // 3. Extend if data exceeds the realloc limit (10KB per instruction)
    if (dataLength > REALLOC_LIMIT) {
        let remaining = dataLength;
        while (remaining > 0) {
            const chunk = Math.min(remaining, REALLOC_LIMIT);
            instructions.push(getExtendInstruction({
                account: metadataPda,
                authority: authoritySigner,
                program: programAddr,
                programData: programDataAddr,
                length: chunk
            }));
            remaining -= chunk;
        }
    }
    // 4. Write data from the source buffer into the PDA buffer
    instructions.push(getWriteInstruction({
        buffer: metadataPda,
        authority: authoritySigner,
        sourceBuffer: bufferAddr,
        offset: 0
    }));
    // 5. Initialize — converts the pre-allocated buffer into a metadata account
    instructions.push(getInitializeInstruction({
        metadata: metadataPda,
        authority: authoritySigner,
        program: programAddr,
        programData: programDataAddr,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.Zlib,
        format: Format.Json,
        dataSource: DataSource.Direct
    }));
    return instructions;
}
async function getProgramDataAddress(programId) {
    const [programDataAddress] = await getProgramDerivedAddress({
        programAddress: BPF_UPGRADE_LOADER_ID,
        seeds: [getAddressEncoder().encode(programId)]
    });
    return programDataAddress;
}
async function createIdlUpgradeInstruction(programId, bufferAddress, upgradeAuthority) {
    const idlAddr = await getAnchorIdlAddress(programId);
    console.log('\n=== IDL Info ===');
    console.log('IDL Address:', idlAddr.toString());
    console.log('Buffer:', bufferAddress.toString());
    // Create instruction data: [40, f4, bc, 78, a7, e9, 69, 0a, 03]
    const data = new Uint8Array([
        0x40, 0xf4, 0xbc, 0x78, 0xa7, 0xe9, 0x69, 0x0a, 0x03
    ]);
    return {
        accounts: [
            { address: bufferAddress, role: AccountRole.WRITABLE },
            { address: idlAddr, role: AccountRole.WRITABLE },
            { address: upgradeAuthority, role: AccountRole.WRITABLE_SIGNER }
        ],
        programAddress: programId,
        data
    };
}
async function createProgramUpgradeInstruction(programId, bufferAddress, upgradeAuthority, spillAddress) {
    const programDataAddress = await getProgramDataAddress(programId);
    return {
        accounts: [
            { address: programDataAddress, role: AccountRole.WRITABLE },
            { address: programId, role: AccountRole.WRITABLE },
            { address: bufferAddress, role: AccountRole.WRITABLE },
            { address: spillAddress, role: AccountRole.WRITABLE },
            { address: SYSVAR_RENT_ADDRESS, role: AccountRole.READONLY },
            { address: SYSVAR_CLOCK_ADDRESS, role: AccountRole.READONLY },
            { address: upgradeAuthority, role: AccountRole.READONLY_SIGNER }
        ],
        programAddress: BPF_UPGRADE_LOADER_ID,
        data: new Uint8Array([3, 0, 0, 0])
    };
}
function buildExportTransaction(instructions, feePayer, recentBlockhash, encoding = 'base58') {
    let wire;
    try {
        wire = serializeTransaction(compileMessage('legacy', feePayer, recentBlockhash, instructions));
        if (wire.length > MAX_TRANSACTION_BYTES) {
            throw new Error(`Transaction too large: ${wire.length} > ${MAX_TRANSACTION_BYTES}`);
        }
    }
    catch (error) {
        throw new Error(`Combined transaction exceeds the ${MAX_TRANSACTION_BYTES} byte ` +
            'transaction limit. Export the verify, IDL, and upgrade ' +
            'transactions separately instead. Serialization error: ' +
            (error instanceof Error ? error.message : String(error)));
    }
    return encoding === 'base64'
        ? Buffer.from(wire).toString('base64')
        : bs58.encode(wire);
}
// Decodes a wire transaction into its instructions, with account roles taken
// from the message header. Only static accounts are supported.
function decodeTransaction(bytes) {
    const { messageBytes } = getTransactionDecoder().decode(bytes);
    const [message, offset] = getCompiledTransactionMessageDecoder().read(messageBytes, 0);
    if (message.version !== 'legacy' && message.version !== 0) {
        throw new Error(`Unsupported transaction version ${message.version}`);
    }
    if (offset !== messageBytes.length) {
        throw new Error('Unexpected trailing bytes after the transaction message');
    }
    if ('addressTableLookups' in message && message.addressTableLookups?.length) {
        throw new Error('Address lookup tables are not supported');
    }
    const { header, staticAccounts } = message;
    const numAccounts = staticAccounts.length;
    if (header.numSignerAccounts > numAccounts ||
        header.numReadonlySignerAccounts > header.numSignerAccounts ||
        header.numReadonlyNonSignerAccounts > numAccounts - header.numSignerAccounts) {
        throw new Error('Invalid transaction message header');
    }
    const accountAt = (index) => {
        if (index >= numAccounts) {
            throw new Error(`Account index ${index} out of range`);
        }
        const isSigner = index < header.numSignerAccounts;
        const isWritable = isSigner
            ? index < header.numSignerAccounts - header.numReadonlySignerAccounts
            : index < numAccounts - header.numReadonlyNonSignerAccounts;
        return {
            address: staticAccounts[index],
            role: ((isSigner ? 2 : 0) | (isWritable ? 1 : 0))
        };
    };
    return {
        instructions: message.instructions.map((ix) => ({
            programAddress: accountAt(ix.programAddressIndex).address,
            accounts: (ix.accountIndices ?? []).map(accountAt),
            data: new Uint8Array(ix.data ?? [])
        }))
    };
}
async function parseVerificationTransaction(encodedTransaction) {
    const value = encodedTransaction.trim();
    try {
        return decodeTransaction(Buffer.from(value, 'base64'));
    }
    catch (base64Error) {
        try {
            return decodeTransaction(Buffer.from(bs58.decode(value)));
        }
        catch (base58Error) {
            const base64Message = base64Error instanceof Error ? base64Error.message : String(base64Error);
            const base58Message = base58Error instanceof Error ? base58Error.message : String(base58Error);
            throw new Error('Unable to decode PDA verification transaction as base64 or base58. ' +
                `Base64 error: ${base64Message}. Base58 error: ${base58Message}.`);
        }
    }
}
async function getAccountInfoWithRetry(connection, pubkey, retries = 5, delay = 1000) {
    for (let i = 0; i < retries; i++) {
        try {
            const account = await fetchAccount(connection, pubkey);
            return account;
        }
        catch (error) {
            if (i === retries - 1) {
                throw new Error(`Failed to get account info for ${pubkey.toString()} after ${retries} attempts: ${error}`);
            }
            console.log(`Retry ${i + 1}/${retries} getting account info for ${pubkey.toString()}`);
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
    }
}
// Remove this block if not needed
// if (require.main === module) {
//   main({
//     rpc: process.argv[2],
//     program: process.argv[3],
//     buffer: process.argv[4],
//     idlBuffer: process.argv[5],
//     multisig: process.argv[6],
//     keypair: process.argv[7],
//     pdaTx: process.argv[8]
//   }).catch(console.error);
// }

/**
 * Creates a Squads vault transaction and its proposal that close the given
 * program, program-metadata or Anchor IDL buffers, whose authority must be the
 * multisig vault. The rent goes to `recipient`, or to the vault when it is
 * omitted. Members still have to approve and execute the proposal.
 *
 * With `exportOnly`, nothing is sent: returns the close instructions as a
 * transaction encoded in `exportEncoding`, for import into the Squads
 * transaction builder, and no keypair is needed. Otherwise returns undefined.
 *
 * Throws before sending anything if any buffer is missing or cannot be closed
 * by the vault.
 */
async function closeBuffers({ rpc, multisig: multisigAddress, buffers, keypair, vaultIndex = 0, priorityFee = 100000, recipient, exportOnly = false, exportEncoding = 'base58' }) {
    if (buffers.length === 0) {
        throw new Error('No buffers to close');
    }
    if (!exportOnly && !keypair) {
        throw new Error('keypair is required unless export is true');
    }
    const connection = createRpcClient(rpc);
    const multisigPda = address(multisigAddress);
    const vaultPda = await getVaultPda(multisigPda, vaultIndex);
    const rentRecipient = recipient ? address(recipient) : vaultPda;
    console.log('\n=== Close Buffers ===');
    console.log('Multisig:', multisigPda);
    console.log('Vault:', vaultPda);
    console.log('Rent recipient:', rentRecipient);
    const instructions = [];
    for (const buffer of [...new Set(buffers)].map((b) => address(b))) {
        const account = await fetchAccount(connection, buffer, 'confirmed');
        if (!account) {
            throw new Error(`Buffer ${buffer} does not exist`);
        }
        const { kind, instruction } = await createCloseBufferInstruction(buffer, account, vaultPda, rentRecipient);
        console.log(`Closing ${kind} buffer ${buffer} (${account.lamports} lamports)`);
        instructions.push(instruction);
    }
    if (exportOnly) {
        const encoded = buildExportTransaction(instructions, vaultPda, (await connection.getLatestBlockhash().send()).value.blockhash, exportEncoding);
        console.log('\n=== Exported Close Transaction ===');
        console.log('Import this transaction into the Squads transaction builder to create the proposal:');
        console.log(encoded);
        return encoded;
    }
    const creator = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(keypair)));
    const transactionIndex = (await fetchMultisigTransactionIndex(connection, multisigPda)) + 1n;
    const signature = await sendTransaction(connection, {
        instructions: [
            await createVaultTransactionCreateInstruction({
                multisigPda,
                transactionIndex,
                creator: creator.address,
                vaultIndex,
                vaultPda,
                instructions,
                memo: `Close ${instructions.length} buffer(s)`
            }),
            getProposalCreateInstruction({
                multisig: multisigPda,
                proposal: await getProposalPda(multisigPda, transactionIndex),
                creator: createNoopSigner(creator.address),
                rentPayer: createNoopSigner(creator.address),
                transactionIndex,
                draft: false
            })
        ]
    }, [creator], priorityFee);
    console.log('\n=== Proposal Created ===');
    console.log('Transaction index:', transactionIndex);
    console.log('Signature:', signature);
    console.log('Approve and execute it in the Squads UI: https://v4.squads.so/');
    return undefined;
}

export { SQUADS_PROGRAM_ID as S, createRpcClient as a, getProposalPda as b, closeBuffers as c, getTransactionPda as d, getVaultPda as g, main as m, sendTransaction as s };
