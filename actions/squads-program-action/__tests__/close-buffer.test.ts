import { afterEach, describe, expect, it, jest } from '@jest/globals'
import { createPrivateKey, createPublicKey } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type Address,
  getAddressEncoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder
} from '@solana/kit'
import {
  getBufferEncoder,
  PROGRAM_METADATA_PROGRAM_ADDRESS
} from '@solana-program/program-metadata'
import bs58 from 'bs58'
import { type FakeAccount, startFakeRpc } from '../__fixtures__/fake-rpc.js'
import { closeBuffers } from '../src/close-buffer.js'
import { parseCloseBufferArgs } from '../src/close-buffer-cli.js'
import {
  getTransactionMessageDecoder,
  getVaultTransactionCreateInstructionDataDecoder,
  PROPOSAL_CREATE_DISCRIMINATOR,
  VAULT_TRANSACTION_CREATE_DISCRIMINATOR
} from '../src/generated/squads/index.js'
import { getAnchorIdlAddress } from '../src/close-instructions.js'
import { getVaultPda } from '../src/squads.js'

const squadsGolden = JSON.parse(
  readFileSync(
    new URL('../__fixtures__/squads-golden.json', import.meta.url),
    'utf8'
  )
)
const MULTISIG = squadsGolden.multisigPda as Address
const SQUADS_PROGRAM = 'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf'

const BPF_LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111'
const addr = (n: number) => bs58.encode(Buffer.alloc(32, n)) as Address
const ANCHOR_PROGRAM = addr(50)
const PROGRAM_BUFFER = addr(51)
const IDL_BUFFER = addr(52)
const METADATA_BUFFER = addr(53)
const DEPLOYER = addr(54)

// Deterministic creator keypair, in the JSON format the action takes.
const seed = Buffer.alloc(32, 7)
const publicKey = Buffer.from(
  createPublicKey(
    createPrivateKey({
      key: Buffer.concat([
        Buffer.from('302e020100300506032b657004220420', 'hex'),
        seed
      ]),
      format: 'der',
      type: 'pkcs8'
    })
  ).export({ format: 'jwk' }).x as string,
  'base64url'
)
const KEYPAIR = JSON.stringify([...seed, ...publicKey])

const encodeAddress = (a: Address) => Buffer.from(getAddressEncoder().encode(a))

function loaderBuffer(authority: Address): FakeAccount {
  return {
    owner: BPF_LOADER,
    lamports: 1_000_000,
    data: Buffer.concat([
      Buffer.from([1, 0, 0, 0, 1]),
      encodeAddress(authority),
      Buffer.alloc(64, 0xaa)
    ])
  }
}

function anchorIdlAccount(authority: Address): FakeAccount {
  return {
    owner: ANCHOR_PROGRAM,
    lamports: 2_000_000,
    data: Buffer.concat([
      Buffer.from([0x8c, 0x24, 0xa6, 0x02, 0x67, 0xc5, 0x21, 0xa4]),
      encodeAddress(authority),
      Buffer.from([4, 0, 0, 0]),
      Buffer.from('idl!')
    ])
  }
}

function metadataBuffer(authority: Address): FakeAccount {
  return {
    owner: PROGRAM_METADATA_PROGRAM_ADDRESS,
    lamports: 3_000_000,
    data: Buffer.from(
      getBufferEncoder().encode({
        program: null,
        authority,
        canonical: false,
        seed: '',
        data: new Uint8Array(8)
      })
    )
  }
}

async function withRpc(accounts: Record<string, FakeAccount>) {
  const rpc = await startFakeRpc({
    [MULTISIG]: {
      owner: SQUADS_PROGRAM,
      lamports: 1_000_000,
      data: Buffer.from(squadsGolden.multisigAccount.data, 'hex')
    },
    ...accounts
  })
  closers.push(rpc.close)
  return rpc
}

const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()))
})

jest.spyOn(console, 'log').mockImplementation(() => {})

describe('closeBuffers', () => {
  it('proposes closing program, Anchor IDL and metadata buffers held by the vault', async () => {
    const vault = await getVaultPda(MULTISIG, 0)
    const rpc = await withRpc({
      [PROGRAM_BUFFER]: loaderBuffer(vault),
      [IDL_BUFFER]: anchorIdlAccount(vault),
      [METADATA_BUFFER]: metadataBuffer(vault)
    })

    await closeBuffers({
      rpc: rpc.url,
      multisig: MULTISIG,
      buffers: [PROGRAM_BUFFER, IDL_BUFFER, METADATA_BUFFER],
      keypair: KEYPAIR
    })

    const sent = rpc.requests.filter((r) => r.method === 'sendTransaction')
    expect(sent).toHaveLength(1)
    const wire = Buffer.from((sent[0].params as string[])[0], 'base64')
    const message = getCompiledTransactionMessageDecoder().decode(
      getTransactionDecoder().decode(wire).messageBytes
    )
    if (message.version === 1)
      throw new Error('expected a legacy or v0 message')
    const outer = message.instructions.map((ix) => ({
      program: message.staticAccounts[ix.programAddressIndex],
      data: ix.data ?? new Uint8Array()
    }))
    const squads = outer.filter((ix) => ix.program === SQUADS_PROGRAM)
    expect(squads.map((ix) => Buffer.from(ix.data.subarray(0, 8)))).toEqual([
      Buffer.from(VAULT_TRANSACTION_CREATE_DISCRIMINATOR),
      Buffer.from(PROPOSAL_CREATE_DISCRIMINATOR)
    ])

    const { transactionMessage } =
      getVaultTransactionCreateInstructionDataDecoder().decode(squads[0].data)
    const inner = getTransactionMessageDecoder().decode(transactionMessage)
    const closes = inner.instructions.map((ix) => ({
      program: inner.accountKeys[ix.programIdIndex],
      accounts: Array.from(ix.accountIndexes, (i) => inner.accountKeys[i])
    }))
    expect(closes).toEqual([
      { program: BPF_LOADER, accounts: [PROGRAM_BUFFER, vault, vault] },
      { program: ANCHOR_PROGRAM, accounts: [IDL_BUFFER, vault, vault] },
      {
        program: PROGRAM_METADATA_PROGRAM_ADDRESS,
        accounts: [
          METADATA_BUFFER,
          vault,
          PROGRAM_METADATA_PROGRAM_ADDRESS,
          PROGRAM_METADATA_PROGRAM_ADDRESS,
          vault
        ]
      }
    ])
  })

  it('refuses a buffer whose authority was never handed to the vault', async () => {
    const rpc = await withRpc({ [PROGRAM_BUFFER]: loaderBuffer(DEPLOYER) })

    await expect(
      closeBuffers({
        rpc: rpc.url,
        multisig: MULTISIG,
        buffers: [PROGRAM_BUFFER],
        keypair: KEYPAIR
      })
    ).rejects.toThrow(`has authority ${DEPLOYER}`)
    expect(rpc.requests.map((r) => r.method)).not.toContain('sendTransaction')
  })

  it("refuses to close the program's live Anchor IDL account", async () => {
    const vault = await getVaultPda(MULTISIG, 0)
    const idl = await getAnchorIdlAddress(ANCHOR_PROGRAM)
    const rpc = await withRpc({ [idl]: anchorIdlAccount(vault) })

    await expect(
      closeBuffers({
        rpc: rpc.url,
        multisig: MULTISIG,
        buffers: [idl],
        exportOnly: true
      })
    ).rejects.toThrow('live Anchor IDL account')
  })
})

describe('parseCloseBufferArgs', () => {
  it('reads repeated buffers and the keypair file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'close-buffer-'))
    const keypairFile = join(dir, 'id.json')
    writeFileSync(keypairFile, KEYPAIR)

    expect(
      parseCloseBufferArgs([
        '--rpc',
        'http://localhost:8899',
        '--multisig',
        MULTISIG,
        '--buffer',
        PROGRAM_BUFFER,
        '--buffer',
        IDL_BUFFER,
        '--keypair',
        keypairFile
      ])
    ).toEqual({
      rpc: 'http://localhost:8899',
      multisig: MULTISIG,
      buffers: [PROGRAM_BUFFER, IDL_BUFFER],
      keypair: KEYPAIR,
      vaultIndex: 0,
      priorityFee: 100000,
      recipient: undefined,
      exportOnly: false,
      exportEncoding: 'base58'
    })
  })

  it('requires a keypair unless exporting', () => {
    const args = ['--rpc', 'x', '--multisig', MULTISIG, '--buffer', IDL_BUFFER]
    expect(() => parseCloseBufferArgs(args)).toThrow('Missing --keypair')
    expect(parseCloseBufferArgs([...args, '--export'])?.exportOnly).toBe(true)
  })
})
