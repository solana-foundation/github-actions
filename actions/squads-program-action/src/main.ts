import * as core from '@actions/core'
import { readFileSync } from 'node:fs'
import { main as squadUpgradeMain } from './squad-upgrade.js'

/**
 * The main function for the action.
 *
 * @returns Resolves when the action is complete.
 */
export async function run(): Promise<void> {
  try {
    // Retrieve inputs
    const rpc = core.getInput('rpc')
    const program = core.getInput('program')
    const buffer = core.getInput('buffer')
    const idlBuffer = core.getInput('idl-buffer')
    const metadataBuffer = core.getInput('metadata-buffer')
    const multisig = core.getInput('multisig')
    const keypair = readKeypair(
      core.getInput('keypair'),
      core.getInput('keypair-path')
    )
    const priorityFee = parseInt(core.getInput('priority-fee') || '100000', 10)
    const vaultIndex = parseInt(core.getInput('vault-index') || '0', 10)
    const pdaTx = core.getInput('pda-tx')
    const exportOnly = core.getInput('export') === 'true'
    const exportEncoding = core.getInput('export-encoding') || 'base58'

    // Validate numeric inputs
    if (isNaN(priorityFee)) throw new Error('Invalid priority fee')
    if (isNaN(vaultIndex)) throw new Error('Invalid vault index')
    if (exportEncoding !== 'base58' && exportEncoding !== 'base64')
      throw new Error('Invalid export encoding, use base58 or base64')

    // Call the squad-upgrade main function with the inputs
    const exportedTx = await squadUpgradeMain({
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
    })

    if (exportedTx) core.setOutput('tx', exportedTx)
  } catch (error) {
    // Fail the workflow run if an error occurs
    if (error instanceof Error) core.setFailed(error.message)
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
export function readKeypair(keypair: string, keypairPath: string): string {
  if (keypair && keypairPath)
    throw new Error("Set either 'keypair' or 'keypair-path', not both")
  if (!keypairPath) return keypair
  return readFileSync(keypairPath, 'utf8')
}
