import {
  type Address,
  type Instruction,
  AccountRole,
  address,
  createAddressWithSeed,
  createNoopSigner,
  getAddressDecoder,
  getProgramDerivedAddress
} from '@solana/kit'
import {
  AccountDiscriminator,
  getBufferDecoder,
  getCloseInstruction,
  PROGRAM_METADATA_PROGRAM_ADDRESS
} from '@solana-program/program-metadata'
import type { AccountInfo } from './rpc.js'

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

// Same as Anchor's `idlAddress`: derived with seed "anchor:idl" from the
// program's PDA with no seeds.
export async function getAnchorIdlAddress(
  programId: Address
): Promise<Address> {
  const [base] = await getProgramDerivedAddress({
    programAddress: programId,
    seeds: []
  })
  return createAddressWithSeed({
    baseAddress: base,
    programAddress: programId,
    seed: 'anchor:idl'
  })
}
