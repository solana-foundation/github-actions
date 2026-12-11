# Squads Program Action

A GitHub Action to automate Solana program upgrades through Squads multisig.
This action creates and submits a multisig transaction that includes program
upgrade, optional IDL update, and optional PDA verification.

The easiest way to use this squads action is to use the
[reusable workflow](../docs/workflows.md) which will automatically handle the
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
- uses: solana-foundation/squads-program-action@v0.5.2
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

    # Required: Byte array of the keypair. Needs to have proposer permission in squads. Format: [23,42,53...]
    keypair: ${{ secrets.KEYPAIR }}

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
        description: 'Program buffer address'
        required: true
      idl-buffer:
        description: 'IDL buffer address'
        required: true

jobs:
  upgrade:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: solana-foundation/squads-program-action@v0.5.2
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
        description: 'Program buffer address'
        required: true

jobs:
  upgrade:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: solana-foundation/github-actions/write-metadata-buffer@<release-tag-or-commit-sha>
        id: metadata-buffer
        with:
          idl-path: ./target/idl/my_program.json
          rpc-url: ${{ secrets.RPC_URL }}
          keypair: ${{ secrets.DEPLOYER_KEYPAIR }}
          buffer-authority: ${{ secrets.SQUADS_VAULT }}

      - uses: solana-foundation/squads-program-action@v0.5.2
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
- uses: solana-foundation/squads-program-action@v0.5.2
  id: export-squads-tx
  with:
    rpc: ${{ secrets.RPC_URL }}
    program: BhV84MZrRnEvtWLdWMRJGJr1GbusxfVMHAwc3pq92g4z
    buffer: ${{ inputs.buffer }}
    metadata-buffer: ${{ steps.metadata-buffer.outputs.buffer }}
    multisig: ${{ secrets.MULTISIG }}
    export: 'true'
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
   - PDA verification (if provided)
2. Visit [Squads UI](https://v4.squads.so/) to:
   - Review the transaction
   - Approve with required signatures
3. Once enough members approve, Squads executes:
   - Program upgrade
   - IDL update (if included)
   - PDA verification (if included)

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

This project includes a helper script, [`script/release`](./script/release)
designed to streamline the process of tagging and pushing new releases for
GitHub Actions.

GitHub Actions allows users to select a specific version of the action to use,
based on release tags. This script simplifies this process by performing the
following steps:

1. **Retrieving the latest release tag:** The script starts by fetching the most
   recent SemVer release tag of the current branch, by looking at the local data
   available in your repository.
1. **Prompting for a new release tag:** The user is then prompted to enter a new
   release tag. To assist with this, the script displays the tag retrieved in
   the previous step, and validates the format of the inputted tag (vX.X.X). The
   user is also reminded to update the version field in package.json.
1. **Tagging the new release:** The script then tags a new release and syncs the
   separate major tag (e.g. v1, v2) with the new release tag (e.g. v1.0.0,
   v2.1.2). When the user is creating a new major release, the script
   auto-detects this and creates a `releases/v#` branch for the previous major
   version.
1. **Pushing changes to remote:** Finally, the script pushes the necessary
   commits, tags and branches to the remote repository. From here, you will need
   to create a new release in GitHub so users can easily reference the new tags
   in their workflows.
