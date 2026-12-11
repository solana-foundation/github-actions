import * as core from '@actions/core'
import { closeBuffers } from './close-buffer.js'
import { main as squadUpgradeMain } from './squad-upgrade.js'

/**
 * The main function for the action.
 *
 * @returns Resolves when the action is complete.
 */
export async function run(): Promise<void> {
  try {
    // Retrieve inputs
    const mode = core.getInput('mode') || 'upgrade'
    const rpc = core.getInput('rpc')
    const program = core.getInput('program')
    const buffer = core.getInput('buffer')
    const idlBuffer = core.getInput('idl-buffer')
    const metadataBuffer = core.getInput('metadata-buffer')
    const multisig = core.getInput('multisig')
    const keypair = core.getInput('keypair')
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

    let exportedTx: string | undefined
    if (mode === 'close-buffer') {
      exportedTx = await closeBuffers({
        rpc,
        multisig,
        buffers: [buffer, idlBuffer, metadataBuffer].filter(Boolean),
        keypair,
        vaultIndex,
        priorityFee,
        recipient: core.getInput('recipient') || undefined,
        exportOnly,
        exportEncoding
      })
    } else if (mode === 'upgrade') {
      if (!program) throw new Error('program is required in upgrade mode')
      if (!buffer) throw new Error('buffer is required in upgrade mode')
      exportedTx = await squadUpgradeMain({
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
    } else {
      throw new Error(`Invalid mode ${mode}, use upgrade or close-buffer`)
    }

    if (exportedTx) core.setOutput('tx', exportedTx)
  } catch (error) {
    // Fail the workflow run if an error occurs
    if (error instanceof Error) core.setFailed(error.message)
  }
}
