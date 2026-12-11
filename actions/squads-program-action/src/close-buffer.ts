import {
  type Address,
  type Instruction,
  AccountRole,
  address,
  createKeyPairSignerFromBytes,
  createNoopSigner,
  getAddressDecoder
} from '@solana/kit'
import {
  AccountDiscriminator,
  getBufferDecoder,
  getCloseInstruction,
  PROGRAM_METADATA_PROGRAM_ADDRESS
} from '@solana-program/program-metadata'
import { getProposalCreateInstruction } from './generated/squads/index.js'
import { type AccountInfo, createRpcClient, fetchAccount } from './rpc.js'
import { buildExportTransaction, getAnchorIdlAddress } from './squad-upgrade.js'
import {
  createVaultTransactionCreateInstruction,
  fetchMultisigTransactionIndex,
  getProposalPda,
  getVaultPda
} from './squads.js'
import { sendTransaction } from './transaction-helpers.js'

const BPF_UPGRADE_LOADER_ID = address(
  'BPFLoaderUpgradeab1e11111111111111111111111'
)

// UpgradeableLoaderState::Buffer, bincode encoded as a little-endian u32.
const LOADER_BUFFER_TAG = 1
// UpgradeableLoaderInstruction::Close
const LOADER_CLOSE_DATA = new Uint8Array([5, 0, 0, 0])

// sha256("account:IdlAccount")[..8]
const ANCHOR_IDL_ACCOUNT_DISCRIMINATOR = new Uint8Array([
  0x8c, 0x24, 0xa6, 0x02, 0x67, 0xc5, 0x21, 0xa4
])
// Anchor's IDL_IX_TAG followed by IdlInstruction::Close
const ANCHOR_IDL_CLOSE_DATA = new Uint8Array([
  0x40, 0xf4, 0xbc, 0x78, 0xa7, 0xe9, 0x69, 0x0a, 0x05
])

export type BufferKind = 'program' | 'anchor-idl' | 'program-metadata'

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
export async function createCloseBufferInstruction(
  bufferAddress: Address,
  account: AccountInfo,
  authority: Address,
  recipient: Address
): Promise<{ kind: BufferKind; instruction: Instruction }> {
  const { owner, data } = account

  if (owner === BPF_UPGRADE_LOADER_ID) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    if (data.length < 4 || view.getUint32(0, true) !== LOADER_BUFFER_TAG) {
      throw new Error(
        `${bufferAddress} is owned by the BPF loader but is not a program buffer`
      )
    }
    const bufferAuthority =
      data[4] === 1 ? getAddressDecoder().decode(data, 5) : undefined
    assertAuthority(bufferAddress, bufferAuthority, authority)
    return {
      kind: 'program',
      instruction: {
        programAddress: BPF_UPGRADE_LOADER_ID,
        accounts: [
          { address: bufferAddress, role: AccountRole.WRITABLE },
          { address: recipient, role: AccountRole.WRITABLE },
          { address: authority, role: AccountRole.READONLY_SIGNER }
        ],
        data: LOADER_CLOSE_DATA
      }
    }
  }

  if (owner === PROGRAM_METADATA_PROGRAM_ADDRESS) {
    const buffer = getBufferDecoder().decode(data)
    if (buffer.discriminator !== AccountDiscriminator.Buffer) {
      throw new Error(
        `${bufferAddress} is a program-metadata account but not a buffer`
      )
    }
    assertAuthority(
      bufferAddress,
      buffer.authority.__option === 'Some' ? buffer.authority.value : undefined,
      authority
    )
    return {
      kind: 'program-metadata',
      instruction: getCloseInstruction({
        account: bufferAddress,
        authority: createNoopSigner(authority),
        destination: recipient
      })
    }
  }

  if (
    data.length >= 40 &&
    ANCHOR_IDL_ACCOUNT_DISCRIMINATOR.every((byte, i) => data[i] === byte)
  ) {
    if (bufferAddress === (await getAnchorIdlAddress(owner))) {
      throw new Error(
        `${bufferAddress} is the live Anchor IDL account of ${owner}, not a buffer`
      )
    }
    assertAuthority(
      bufferAddress,
      getAddressDecoder().decode(data, 8),
      authority
    )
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
    }
  }

  throw new Error(
    `${bufferAddress} (owner ${owner}) is not a program, program-metadata or Anchor IDL buffer`
  )
}

function assertAuthority(
  bufferAddress: Address,
  bufferAuthority: Address | undefined,
  expected: Address
) {
  if (bufferAuthority !== expected) {
    throw new Error(
      `Buffer ${bufferAddress} has authority ${bufferAuthority ?? 'none'}, ` +
        `but the Squads vault is ${expected}`
    )
  }
}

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
export async function closeBuffers({
  rpc,
  multisig: multisigAddress,
  buffers,
  keypair,
  vaultIndex = 0,
  priorityFee = 100000,
  recipient,
  exportOnly = false,
  exportEncoding = 'base58'
}: {
  rpc: string
  multisig: string
  buffers: string[]
  /** Byte array of the creator's keypair as JSON, e.g. `[23,42,...]`. */
  keypair?: string
  vaultIndex?: number
  priorityFee?: number
  recipient?: string
  exportOnly?: boolean
  exportEncoding?: 'base58' | 'base64'
}): Promise<string | undefined> {
  if (buffers.length === 0) {
    throw new Error('No buffers to close')
  }
  if (!exportOnly && !keypair) {
    throw new Error('keypair is required unless export is true')
  }

  const connection = createRpcClient(rpc)
  const multisigPda = address(multisigAddress)
  const vaultPda = await getVaultPda(multisigPda, vaultIndex)
  const rentRecipient = recipient ? address(recipient) : vaultPda

  console.log('\n=== Close Buffers ===')
  console.log('Multisig:', multisigPda)
  console.log('Vault:', vaultPda)
  console.log('Rent recipient:', rentRecipient)

  const instructions: Instruction[] = []
  for (const buffer of [...new Set(buffers)].map((b) => address(b))) {
    const account = await fetchAccount(connection, buffer, 'confirmed')
    if (!account) {
      throw new Error(`Buffer ${buffer} does not exist`)
    }
    const { kind, instruction } = await createCloseBufferInstruction(
      buffer,
      account,
      vaultPda,
      rentRecipient
    )
    console.log(
      `Closing ${kind} buffer ${buffer} (${account.lamports} lamports)`
    )
    instructions.push(instruction)
  }

  if (exportOnly) {
    const encoded = buildExportTransaction(
      instructions,
      vaultPda,
      (await connection.getLatestBlockhash().send()).value.blockhash,
      exportEncoding
    )
    console.log('\n=== Exported Close Transaction ===')
    console.log(
      'Import this transaction into the Squads transaction builder to create the proposal:'
    )
    console.log(encoded)
    return encoded
  }

  const creator = await createKeyPairSignerFromBytes(
    Uint8Array.from(JSON.parse(keypair!))
  )
  const transactionIndex =
    (await fetchMultisigTransactionIndex(connection, multisigPda)) + 1n

  const signature = await sendTransaction(
    connection,
    {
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
    },
    [creator],
    priorityFee
  )

  console.log('\n=== Proposal Created ===')
  console.log('Transaction index:', transactionIndex)
  console.log('Signature:', signature)
  console.log('Approve and execute it in the Squads UI: https://v4.squads.so/')
  return undefined
}
