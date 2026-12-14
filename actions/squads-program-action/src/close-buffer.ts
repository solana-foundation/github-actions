import {
  type Instruction,
  address,
  createKeyPairSignerFromBytes,
  createNoopSigner
} from '@solana/kit'
import { createCloseBufferInstruction } from './close-instructions.js'
import { getProposalCreateInstruction } from './generated/squads/index.js'
import { createRpcClient, fetchAccount } from './rpc.js'
import { buildExportTransaction } from './squad-upgrade.js'
import {
  createVaultTransactionCreateInstruction,
  fetchMultisigTransactionIndex,
  getProposalPda,
  getVaultPda
} from './squads.js'
import { sendTransaction } from './transaction-helpers.js'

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
