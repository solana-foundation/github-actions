# Squads Program Action

A GitHub Action to automate Solana program upgrades through Squads multisig.
This action creates and submits a multisig transaction that includes program
upgrade, optional IDL update, and optional PDA verification.

The easiest way to use this squads action is to use the
[reusable workflow](../../docs/workflows.md) which will automatically handle the
build, upload, and verify steps.

## Features

- Creates a Squads multisig transaction containing:
  - Program upgrade instruction using a new buffer
  - Anchor IDL upgrade instruction using an IDL buffer
  - Program-metadata IDL update using a metadata buffer (alternative to Anchor
    IDL, works with any program)
  - Optional PDA verification instruction
- Handles automatic retries for RPC connections
- Supports custom RPC endpoints
- Works with any Squads v4 multisig

## Usage

```yaml
- uses: solana-foundation/github-actions/actions/squads-program-action@<release-tag-or-commit-sha>
  with:
    # Required: RPC URL for Solana
    rpc: ${{ secrets.RPC_URL }}

    # Required: Program ID to upgrade
    program: BhV84MZrRnEvtWLdWMRJGJr1GbusxfVMHAwc3pq92g4z

    # Required: Buffer containing the new program
    buffer: 7SGJSG8aoZj39NeAkZvbUvsPDMRcUUrhRhPzgzKv7743

    # Optional: Buffer containing the new Anchor IDL
    idl-buffer: E74BKk75nHtSScZJ4YZ5gB2orvhdzLjcFyxyqkNx6MNc

    # Optional: Buffer containing the new IDL via program-metadata (alternative to idl-buffer)
    # metadata-buffer: <address from write-metadata-buffer action>

    # Required: Squads multisig address
    multisig: ${{ secrets.MULTISIG }}

    # Required unless export is true: Byte array of the keypair. Needs to have proposer permission in squads. Format: [23,42,53...]
    keypair: ${{ secrets.KEYPAIR }}

    # Alternative to keypair: path to a keypair file in the same format, for example
    # the path output of actions/doppler-secret. The action does not delete the file.
    # keypair-path: ${{ steps.deployer.outputs.path }}

    # Optional: Priority fee in lamports for the transaction (default: 100000)
    priority-fee: 100000

    # Optional: Index of the Squads vault to use (default: 0)
    vault-index: 0

    # Optional: Base58 or base64 encoded PDA verification transaction. Get this from solana verify cli using solana-verify export-pda-tx
    pda-tx: ${{ secrets.PDA_TX }}
```

## Prerequisites

Before using this action, you need:

1. A Squads v4 multisig with:
   - Program upgrade authority
   - Required members set up
2. Program buffer uploaded to Solana
3. IDL buffer uploaded to Solana (either Anchor IDL or program-metadata buffer)
4. Keypair with permission to create transactions in the multisig

> **Note:** Both `idl-buffer` (Anchor) and `metadata-buffer` (program-metadata)
> assume the IDL/metadata account has already been initialized. The initial
> setup is typically done during the first deploy before transferring authority
> to the multisig.

## Example Workflow (Anchor IDL)

```yaml
name: Upgrade Program
on:
  workflow_dispatch:
    inputs:
      buffer:
        description: "Program buffer address"
        required: true
      idl-buffer:
        description: "IDL buffer address"
        required: true

jobs:
  upgrade:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: solana-foundation/github-actions/actions/squads-program-action@<release-tag-or-commit-sha>
        with:
          rpc: ${{ secrets.RPC_URL }}
          program: BhV84MZrRnEvtWLdWMRJGJr1GbusxfVMHAwc3pq92g4z
          buffer: ${{ inputs.buffer }}
          idl-buffer: ${{ inputs.idl-buffer }}
          multisig: ${{ secrets.MULTISIG }}
          keypair: ${{ secrets.KEYPAIR }}
          priority-fee: 200000
          vault-index: 0
```

## Example Workflow (Program Metadata IDL)

Use this approach for non-Anchor programs or as a modern alternative to Anchor
IDL. Requires the [write-metadata-buffer](../write-metadata-buffer/action.yaml)
action to create the buffer first.

```yaml
name: Upgrade Program
on:
  workflow_dispatch:
    inputs:
      buffer:
        description: "Program buffer address"
        required: true

jobs:
  upgrade:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: solana-foundation/github-actions/actions/write-metadata-buffer@<release-tag-or-commit-sha>
        id: metadata-buffer
        with:
          idl-path: ./target/idl/my_program.json
          rpc-url: ${{ secrets.RPC_URL }}
          keypair: ${{ secrets.DEPLOYER_KEYPAIR }}
          buffer-authority: ${{ secrets.SQUADS_VAULT }}

      - uses: solana-foundation/github-actions/actions/squads-program-action@<release-tag-or-commit-sha>
        with:
          rpc: ${{ secrets.RPC_URL }}
          program: BhV84MZrRnEvtWLdWMRJGJr1GbusxfVMHAwc3pq92g4z
          buffer: ${{ inputs.buffer }}
          metadata-buffer: ${{ steps.metadata-buffer.outputs.buffer }}
          multisig: ${{ secrets.MULTISIG }}
          keypair: ${{ secrets.KEYPAIR }}
          priority-fee: 200000
          vault-index: 0
```

## Example Workflow (Export Only, No Squads Membership)

Set `export: 'true'` to output the combined transaction instead of creating the
Squads vault transaction. No keypair or Squads membership is required. A
multisig member imports the output into the
[Squads transaction builder](https://v4.squads.so/) to create the proposal — one
import, one approval.

```yaml
- uses: solana-foundation/github-actions/actions/squads-program-action@<release-tag-or-commit-sha>
  id: export-squads-tx
  with:
    rpc: ${{ secrets.RPC_URL }}
    program: BhV84MZrRnEvtWLdWMRJGJr1GbusxfVMHAwc3pq92g4z
    buffer: ${{ inputs.buffer }}
    metadata-buffer: ${{ steps.metadata-buffer.outputs.buffer }}
    multisig: ${{ secrets.MULTISIG }}
    export: "true"
    export-encoding: base58

- run: echo "${{ steps.export-squads-tx.outputs.tx }}"
```

The export contains all instructions (program upgrade, IDL update, PDA
verification) in one transaction. If they exceed the 1232 byte transaction size
limit, the action fails instead of exporting a partial transaction.

## What Happens After Running

1. The action creates a transaction in your Squads multisig containing:
   - Program upgrade instruction
   - IDL upgrade instruction
   - Close of the IDL or metadata buffer, returning its rent
   - PDA verification (if provided)
2. Visit [Squads UI](https://v4.squads.so/) to:
   - Review the transaction
   - Approve with required signatures
3. Once enough members approve, Squads executes:
   - Program upgrade
   - IDL update and buffer close (if included)
   - PDA verification (if included)

The upgrade consumes the program buffer and closes the `idl-buffer` or
`metadata-buffer`. Their rent goes to the keypair's address, or to the vault
when exporting. A buffer can still be left behind when a release fails before
the proposal executes; close it as shown below.

## Close Buffers

Buffers whose authority is the vault can only be closed through the multisig.
The bundled command line creates a vault transaction and its proposal that close
them, and runs from a clone without installing anything. Pass `--buffer` once
per buffer; each may be a program buffer, an Anchor IDL buffer or a
program-metadata buffer, and the close instruction is picked from the account's
owner. The rent goes to the vault, or to `--recipient` if set. It fails without
creating anything if a buffer does not exist, its authority is not the vault, or
it is a program's live Anchor IDL account.

```bash
node actions/squads-program-action/dist/cli.js \
  --rpc https://api.mainnet-beta.solana.com \
  --multisig <multisig> \
  --buffer <buffer> \
  --keypair ~/.config/solana/id.json
```

Use `--export` instead of `--keypair` to print the transaction for the Squads
transaction builder, so no member keypair is needed. Run it with `--help` for
all options.

## Security Notes

- The provided keypair only needs permission to create transactions
- Actual upgrade authority comes from the Squads vault
- Keep your keypair and multisig address secure in GitHub Secrets
- Use a reliable RPC endpoint as the action includes retry logic

## Development Guide

To contribute or modify this action:

1. Clone the repository
2. Install dependencies:

   ```bash
   cd squads-program-action
   npm install
   ```

3. Make your changes
4. Build the action:

   ```bash
   npm run bundle
   ```

5. Test locally:

   ```bash
   npm run local-action
   ```

## Publishing a New Release

This action is released together with the rest of the repository, under one
version. See [Releasing](../../readme.md#releasing).
