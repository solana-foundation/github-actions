// Sets up and drives a Squads multisig on a local surfnet for the end-to-end
// tests in .github/workflows/e2e.yml. It uses the official @sqds/multisig SDK
// rather than the code in squads-program-action, so the transactions that
// action creates are executed by an independent implementation.
//
// Usage:
//   node harness.mjs setup <rpc-url> <out-dir>
//   node harness.mjs approve-execute <rpc-url> <multisig> <approver-keypair-file>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as multisig from '@sqds/multisig'
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  TransactionMessage,
  VersionedTransaction
} from '@solana/web3.js'

const { Permission, Permissions } = multisig.types

const [command, ...args] = process.argv.slice(2)

if (command === 'setup') {
  await setup(...args)
} else if (command === 'approve-execute') {
  await approveExecute(...args)
} else {
  console.error(`Unknown command: ${command}`)
  process.exit(1)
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
  const connection = new Connection(rpcUrl, 'confirmed')
  const deployer = Keypair.generate()
  const approver = Keypair.generate()
  const program = Keypair.generate()
  const createKey = Keypair.generate()

  for (const keypair of [deployer, approver]) {
    const signature = await connection.requestAirdrop(
      keypair.publicKey,
      100 * LAMPORTS_PER_SOL
    )
    await confirm(connection, signature)
  }

  const [programConfigPda] = multisig.getProgramConfigPda({})
  const programConfig =
    await multisig.accounts.ProgramConfig.fromAccountAddress(
      connection,
      programConfigPda
    )
  const [multisigPda] = multisig.getMultisigPda({
    createKey: createKey.publicKey
  })
  const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 })

  const signature = await multisig.rpc.multisigCreateV2({
    connection,
    treasury: programConfig.treasury,
    createKey,
    creator: deployer,
    multisigPda,
    configAuthority: null,
    threshold: 1,
    members: [
      {
        key: deployer.publicKey,
        permissions: Permissions.fromPermissions([Permission.Initiate])
      },
      {
        key: approver.publicKey,
        permissions: Permissions.fromPermissions([
          Permission.Vote,
          Permission.Execute
        ])
      }
    ],
    timeLock: 0,
    rentCollector: null
  })
  await confirm(connection, signature)

  mkdirSync(outDir, { recursive: true })
  const files = {
    deployer: join(outDir, 'deployer.json'),
    approver: join(outDir, 'approver.json'),
    program: join(outDir, 'program.json')
  }
  writeFileSync(files.deployer, JSON.stringify([...deployer.secretKey]))
  writeFileSync(files.approver, JSON.stringify([...approver.secretKey]))
  writeFileSync(files.program, JSON.stringify([...program.secretKey]))

  console.log(`deployer=${deployer.publicKey.toBase58()}`)
  console.log(`deployer-keypair=${JSON.stringify([...deployer.secretKey])}`)
  console.log(`deployer-keypair-file=${files.deployer}`)
  console.log(`approver-keypair-file=${files.approver}`)
  console.log(`program-id=${program.publicKey.toBase58()}`)
  console.log(`program-keypair=${JSON.stringify([...program.secretKey])}`)
  console.log(`program-keypair-file=${files.program}`)
  console.log(`multisig=${multisigPda.toBase58()}`)
  console.log(`vault=${vaultPda.toBase58()}`)
}

/**
 * Creates the proposal for the multisig's most recent vault transaction (as a
 * member does in the Squads UI) unless it already exists, then approves and
 * executes it as the approver. Fails if any of these transactions fail or the
 * proposal does not end up executed.
 */
async function approveExecute(rpcUrl, multisigAddress, approverFile) {
  const connection = new Connection(rpcUrl, 'confirmed')
  const approver = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(approverFile, 'utf8')))
  )
  const multisigPda = new PublicKey(multisigAddress)
  const account = await multisig.accounts.Multisig.fromAccountAddress(
    connection,
    multisigPda
  )
  const transactionIndex = BigInt(account.transactionIndex.toString())
  console.log(`Approving and executing transaction ${transactionIndex}`)

  const [proposalPda] = multisig.getProposalPda({
    multisigPda,
    transactionIndex
  })
  // The close-buffer flow creates its proposal; the upgrade flow leaves that
  // to a member.
  if (!(await connection.getAccountInfo(proposalPda))) {
    const proposalSignature = await multisig.rpc.proposalCreate({
      connection,
      feePayer: approver,
      creator: approver,
      multisigPda,
      transactionIndex
    })
    await confirm(connection, proposalSignature)
  }

  const approveSignature = await multisig.rpc.proposalApprove({
    connection,
    feePayer: approver,
    member: approver,
    multisigPda,
    transactionIndex
  })
  await confirm(connection, approveSignature)

  const { instruction, lookupTableAccounts } =
    await multisig.instructions.vaultTransactionExecute({
      connection,
      multisigPda,
      transactionIndex,
      member: approver.publicKey
    })
  const { blockhash } = await connection.getLatestBlockhash()
  const message = new TransactionMessage({
    payerKey: approver.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      instruction
    ]
  }).compileToV0Message(lookupTableAccounts)
  const transaction = new VersionedTransaction(message)
  transaction.sign([approver])
  const executeSignature = await connection.sendRawTransaction(
    transaction.serialize()
  )
  await confirm(connection, executeSignature)

  const proposal = await multisig.accounts.Proposal.fromAccountAddress(
    connection,
    proposalPda
  )
  if (proposal.status.__kind !== 'Executed') {
    throw new Error(`Proposal ${proposalPda} is ${proposal.status.__kind}`)
  }
  console.log(`Executed transaction ${transactionIndex}: ${executeSignature}`)
}

async function confirm(connection, signature) {
  const { value } = await connection.confirmTransaction(signature, 'confirmed')
  if (value.err) {
    const tx = await connection.getTransaction(signature, {
      commitment: 'confirmed',
      maxSupportedTransactionVersion: 0
    })
    console.error(tx?.meta?.logMessages?.join('\n'))
    throw new Error(
      `Transaction ${signature} failed: ${JSON.stringify(value.err)}`
    )
  }
}
