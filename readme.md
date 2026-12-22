## GitHub Actions Usage

This repository provides GitHub Actions for managing Solana program deployments and verification.
It is highly recommended to use the squads integration for program deployments.

### What is in this repository

| Path                             | What it is                                                          | Docs                                                                               |
| -------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `actions/<action>/action.yaml`   | Composite actions for building, verifying, deploying and publishing | This file                                                                          |
| `.github/workflows/`             | Reusable workflows that combine the actions                         | [docs/workflows.md](docs/workflows.md)                                             |
| `actions/squads-program-action/` | Action that creates the Squads multisig upgrade transaction         | [actions/squads-program-action/README.md](actions/squads-program-action/README.md) |
| `actions/doppler-secret/`        | Action that fetches one deploy key from Doppler into a private file | [actions/doppler-secret/README.md](actions/doppler-secret/README.md)               |

> **Action paths:** Actions live under `actions/`. Reference them as `solana-foundation/github-actions/actions/<action>@<release-tag-or-commit-sha>`. Releases before this layout used `solana-foundation/github-actions/<action>@...`; those tags and commit SHAs keep working, but upgrading to a newer release means adding `actions/` to the path. Reusable workflow paths (`.github/workflows/...`) did not change.

The reusable workflows and the Squads action used to live in `solana-foundation/github-workflows` and `solana-foundation/squads-program-action`. Those repositories keep serving their existing tags, and new releases are published from this one.

> **Repository location:** This repo lives at [`solana-foundation/github-actions`](https://github.com/solana-foundation/github-actions). If you still reference `solana-developers/github-actions` in a workflow, update the `uses:` path to `solana-foundation/github-actions` (tags and commit SHAs stay the same). GitHub redirects the old URL after a transfer, but explicit updates are recommended.

### Features

- ✅ Automated program builds
- ✅ Program verification against source code
- ✅ IDL buffer creation and uploads
- ✅ Squads multisig integration
- ✅ Program deploys for both devnet and mainnet
- ✅ Compute budget optimization
- ✅ Retry mechanisms for RPC failures
- ✅ Program Metadata IDL uploads (alternative to Anchor IDL)

### How to use

The easiest way to use the github actions is using one of the [reusable workflows](docs/workflows.md).
You can also follow this [Video Walkthrough](https://youtu.be/h-ngRgWW_IM)

There are three examples:

- [Anchor Program](https://github.com/Woody4618/anchor-github-action-example)
- [Native Program](https://github.com/Woody4618/native-solana-github-action-example)
- [Anchor Program using Squads](https://github.com/Woody4618/workflow-tutorial)

### Required Secrets for specific actions

Some of the actions of the build workflow require you to add secrets to your repository:

```bash
# Network RPC URLs
DEVNET_SOLANA_DEPLOY_URL=   # Your devnet RPC URL - Recommended to use a payed RPC url
MAINNET_SOLANA_DEPLOY_URL=  # Your mainnet RPC URL - Recommended to use a payed RPC url

# Deployment Keys
DEVNET_DEPLOYER_KEYPAIR=    # Base58 encoded keypair for devnet
MAINNET_DEPLOYER_KEYPAIR=   # Base58 encoded keypair for mainnet

PROGRAM_ADDRESS_KEYPAIR=    # Keypair of the program address - Needed for initial deploy and for native programs to find the program address. Can also be overwritten in the workflow if you dont have the keypair.

# For Squads integration
MAINNET_MULTISIG=          # Mainnet Squads multisig address
MAINNET_MULTISIG_VAULT=    # Mainnet Squads vault address
```

Customize the workflow to your needs!

## Key Actions

### Setup & Configuration

- `setup-all`: Comprehensive development environment setup

  - Installs and configures Solana CLI tools
  - Sets up Anchor framework (if needed)
  - Installs solana-verify for build verification
  - Configures Node.js environment
  - Handles caching for faster subsequent runs
  - Inputs:
    - `solana_version`: Solana version to install
    - `anchor_version`: Anchor version to install
    - `verify_version`: solana-verify version to install
    - `node_version`: Node.js version to install

- `extract-versions`: Automatically detects required versions
  - Extracts Solana version from Cargo.lock
  - Detects Anchor version from Anchor.toml or Cargo.lock
  - Provides fallback versions if not found
  - Outputs:
    - `solana_version`: Detected Solana version
    - `anchor_version`: Detected Anchor version

### Build & Verification

- `build-verified`: Builds program with verification support
  - Uses solana-verify for reproducible builds
  - Supports both native and Anchor programs
  - Handles feature flags and conditional compilation
  - Inputs:
    - `program`: Program name to build
    - `features`: Optional Cargo features to enable
    - `base-image`: Optional solana-verify `--base-image`
    - `arch`: solana-verify `--arch`, default `v3`; empty omits the flag
    - `cargo-build-sbf-args`: Optional solana-verify `--cargo-build-sbf-args`
    - Pass the same `base-image`, `features`, `arch` and `cargo-build-sbf-args` to `verify-build` so the verify PDA matches the built program

### Cargo Publishing

- `cargo-publish`: Publishes one Rust crate to crates.io using Trusted Publishing
  - Uses GitHub OIDC and `rust-lang/crates-io-auth-action`
  - Runs `cargo publish --dry-run` before publishing
  - Optionally checks whether the crate version already exists on crates.io
  - Leaves checkout, tests, generated clients, tags, and GitHub releases to the caller workflow
  - Inputs:
    - `package`: Package name to publish, or empty to infer from the current package
    - `working-directory`: Directory containing the Cargo manifest or workspace
    - `toolchain`: Rust toolchain to install and use
    - `locked`: Pass `--locked` to `cargo publish`
    - `allow-dirty`: Pass `--allow-dirty` to `cargo publish` for generated files that are created during the workflow and are intentionally not checked into source control
    - `dry-run`: Validate without publishing to crates.io
    - `check-version-available`: Fail early when this crate version already exists on crates.io
    - `skip-existing`: Skip publishing successfully when this crate version already exists on crates.io
  - Outputs:
    - `package`: Published package name
    - `version`: Published package version
    - `published`: Whether the action published to crates.io
    - `already-published`: Whether this crate version already existed on crates.io

Caller workflows must grant OIDC token access and configure Trusted Publishing for the crate on crates.io. The Trusted Publisher configuration should match the caller repository and workflow file, not this shared action repository:

```yaml
permissions:
  contents: read
  id-token: write
```

Pin this action to a released tag or commit SHA instead of `main`.

Only set `allow-dirty: "true"` when a prior workflow step intentionally generated files that must be included in the crate but are not checked into source control.

Single crate:

```yaml
- uses: actions/checkout@v6

- name: Build package
  working-directory: path/to/package
  run: cargo build

- uses: solana-foundation/github-actions/actions/cargo-publish@<release-tag-or-commit-sha>
  with:
    package: my-crate
    working-directory: path/to/package
```

Workspace package:

```yaml
- uses: actions/checkout@v6

- name: Build workspace
  working-directory: path/to/workspace
  run: cargo build --workspace

- uses: solana-foundation/github-actions/actions/cargo-publish@<release-tag-or-commit-sha>
  with:
    package: my-workspace-crate
    working-directory: path/to/workspace
```

Generated client:

```yaml
- uses: actions/checkout@v6

- run: pnpm run generate-clients

- name: Build generated client
  working-directory: path/to/generated-crate
  run: cargo build

- uses: solana-foundation/github-actions/actions/cargo-publish@<release-tag-or-commit-sha>
  with:
    package: my-generated-crate
    working-directory: path/to/generated-crate
    allow-dirty: "true"
    skip-existing: "true"
```

### NPM Publishing

- `npm-publish`: Publishes one TypeScript package to npm with pnpm using Trusted Publishing
  - Uses GitHub OIDC and npm provenance, with no `NODE_AUTH_TOKEN`
  - Packs and validates the tarball, then publishes the built package
  - Resolves the npm dist-tag automatically (`beta` for prerelease versions, otherwise `latest`)
  - Optionally checks whether the package version already exists on npm
  - Leaves checkout, install, build, tests, generated clients, tags, and GitHub releases to the caller workflow
  - Inputs:
    - `package`: Package name to publish, or empty to infer from the package manifest
    - `package-directory`: Directory containing the built package manifest to pack and publish
    - `node-version`: Node.js version to install
    - `pnpm-version`: pnpm version to install, or empty to use the `packageManager` field
    - `tag`: npm dist-tag to publish under, or empty to resolve automatically
    - `dry-run`: Validate without publishing to npm
    - `check-version-available`: Fail early when this package version already exists on npm
    - `skip-existing`: Skip publishing successfully when this package version already exists on npm
    - `provenance`: Publish with npm provenance attestations (default `true`). npm only accepts provenance from public repositories, so private repositories set `false`
    - `require-dist`: Fail when the tarball has no `dist/` build artifacts (default `true`). Set `false` for packages that ship their sources
  - Outputs:
    - `package`: Published package name
    - `version`: Published package version
    - `tag`: npm dist-tag used for publishing
    - `published`: Whether the action published to npm
    - `already-published`: Whether this package version already existed on npm

Caller workflows must grant OIDC token access and configure Trusted Publishing for the package on npm. The Trusted Publisher configuration should match the caller repository and workflow file, not this shared action repository:

```yaml
permissions:
  contents: read
  id-token: write
```

Trusted Publishing requires npm 11.5.1 or newer. The action upgrades npm when the installed version is older, so `node-version: lts/*` works without a token.

Pin this action to a released tag or commit SHA instead of `main`.

The caller installs dependencies and builds the package before invoking the action.

Single package:

```yaml
- uses: actions/checkout@v6

- uses: pnpm/action-setup@v6

- run: pnpm install --frozen-lockfile

- name: Build package
  run: pnpm --filter "@scope/my-package" build

- uses: solana-foundation/github-actions/actions/npm-publish@<release-tag-or-commit-sha>
  with:
    package: "@scope/my-package"
    package-directory: clients/typescript
```

Generated client:

```yaml
- uses: actions/checkout@v6

- uses: pnpm/action-setup@v6

- run: pnpm install --frozen-lockfile

- run: pnpm run generate-clients

- name: Build generated client
  run: pnpm --filter "@scope/my-client" build

- uses: solana-foundation/github-actions/actions/npm-publish@<release-tag-or-commit-sha>
  with:
    package: "@scope/my-client"
    package-directory: clients/typescript
    skip-existing: "true"
```

### Deployment

- `write-program-buffer`: Writes a buffer that will then later be set either from the provided keypair or from the squads multisig

  - Creates buffer for program deployment
  - Set the buffer authority either to the provided keypair or to the squads multisig
  - Supports priority fees for faster transactions
  - Inputs:
    - `program-id`: Target program ID
    - `program`: Program name
    - `rpc-url`: Solana RPC endpoint
    - `keypair`: Deployer keypair
    - `keypair-path`: Path to a keypair file, instead of `keypair`
    - `buffer-authority-address`: Authority for the buffer
    - `priority-fee`: Transaction priority fee

- `prepare-squads-release`: Creates release buffers for a Squads-controlled upgrade without creating a Squads proposal from CI

  - Creates the program buffer
  - Transfers program buffer authority to the Squads vault
  - Optionally creates a program-metadata buffer and transfers its authority to the Squads vault
  - Pre-funds the metadata PDA rent from the payer so Squads proposals do not need a vault `SystemProgram.transfer` (which Squads marks insecure)
  - Optionally exports a `solana-verify` PDA transaction using the Squads vault as uploader
  - Does not require the deployer keypair to be a Squads member
  - Inputs:
    - `program-id`: Target program ID
    - `program`: Program name
    - `rpc-url`: Solana RPC endpoint
    - `keypair`: Payer keypair used for buffer preparation
    - `keypair-path`: Path to a keypair file, instead of `keypair`
    - `squads-vault`: Squads vault to set as buffer authority
    - `metadata-path`: Optional IDL or metadata JSON path
    - `metadata-seed`: Program-metadata seed (default: `idl`)
    - `prefund-metadata-account`: Pre-fund metadata PDA rent from payer (default: `true`)
    - `priority-fee`: Transaction priority fee
    - `export-verify-pda`: Export a verify PDA transaction
    - `repo-url`: GitHub repository URL for the verify PDA transaction
    - `commit-hash`: Git commit hash for the verify PDA transaction
    - `base-image`, `features`, `arch` (default `v3`) and `cargo-build-sbf-args`: solana-verify build settings for the verify PDA transaction; pass the values the program in the buffer was built with
    - `network`: Target network for the verify PDA transaction (default: `mainnet`; remote verification is skipped elsewhere)

- `write-idl-buffer`: Writes an Anchor IDL buffer that will then later be set either from the provided keypair or from the squads multisig
  - Creates IDL buffer
  - Pre-funds the on-chain IDL account with rent for the new size (from the deployer keypair) so Squads proposals avoid vault SOL transfers
  - Sets up IDL authority
  - Prepares for IDL updates
  - Inputs:
    - `program-id`: Program ID
    - `program`: Program name
    - `rpc-url`: Solana RPC endpoint
    - `keypair`: Deployer keypair
    - `keypair-path`: Path to a keypair file, instead of `keypair`
    - `idl-authority`: Authority for IDL updates

### Program Metadata (IDL Upload via program-metadata program)

These actions use the [program-metadata](https://github.com/solana-program/program-metadata) program to attach metadata (IDL, security.txt, etc.) to any Solana program. This is the newer alternative to Anchor's built-in IDL commands and supports any program, not just Anchor programs.

- `metadata-upload`: Writes metadata directly to a program or from a pre-created buffer

  - Supports any seed type (idl, security, or custom)
  - Handles both direct upload and Squads multisig workflows
  - Can export transactions for Squads signing
  - Inputs:
    - `program-id`: The program address
    - `idl-path`: Path to the metadata file (for direct upload)
    - `seed`: Metadata seed type (default: "idl")
    - `rpc-url`: Solana RPC endpoint
    - `keypair`: Deployer/authority keypair
    - `keypair-path`: Path to a keypair file, instead of `keypair`
    - `buffer`: Buffer address (for Squads workflow, instead of direct file upload)
    - `close-buffer`: Address to receive rent when closing buffer, or "true" for payer
    - `priority-fees`: Priority fees in micro-lamports (default: 100000)
    - `export`: Export transactions for multisig (provide vault address)
    - `export-encoding`: Encoding for exported transactions (default: base58)
  - Outputs (only set when `export` is provided):
    - `tx`: Exported transactions in the chosen encoding, one per line

- `write-metadata-buffer`: Creates a program-metadata buffer and transfers authority (for Squads multisig workflow)
  - Creates buffer with metadata content
  - Optionally pre-funds the canonical metadata PDA with rent for the new size (from the deployer keypair) so Squads proposals avoid vault `SystemProgram.transfer`
  - Transfers buffer authority to the Squads vault
  - Outputs the buffer address for use in `metadata-upload`
  - Inputs:
    - `idl-path`: Path to the metadata file
    - `rpc-url`: Solana RPC endpoint
    - `keypair`: Keypair for buffer creation
    - `keypair-path`: Path to a keypair file, instead of `keypair`
    - `buffer-authority`: Address to set as buffer authority (e.g. Squads vault)
    - `program-id`: Program ID (required for metadata PDA pre-funding)
    - `seed`: Metadata seed (default: `idl`)
    - `prefund-account`: Pre-fund metadata PDA rent (default: `true`)
    - `priority-fees`: Priority fees in micro-lamports (default: 100000)
  - Outputs:
    - `buffer`: Created buffer address

### Additional Actions

- `build-anchor`: Specialized Anchor program builder
  - Inputs:
    - `program`: Program name to build
    - `features`: Optional Cargo features to enable
    - `arch`: `cargo build-sbf --arch`, default `v3`; empty omits the flag and builds SBPFv0, which clusters reject for new deployments
- `program-upgrade`: Handles the exteding of the program account in case the program is getting bigger and either sets the buffer or skips that in case of squads deploy
- `idl-upload`: Either sets the Anchor IDL buffer or skips that in case of squads deploy
- `verify-build`: Writes the signer's verify PDA and queues a remote build with `solana-verify remote submit-job` on mainnet and devnet (or any cluster with the `remote-url` input), recording the hash before deploy so the buffer is resolvable via the osec api; with squads also exports the program-authority PDA tx (`pda_tx`) for the multisig

### Squads buffer-only release

For teams that do not want to add a CI-owned keypair as a Squads proposer, use `prepare-squads-release`. The keypair only pays for buffer preparation transactions. The resulting program buffer is owned by the Squads vault, and the upgrade proposal can be created manually in Squads.

Pin this action to a released tag or commit SHA instead of `main`.

```yaml
- name: Prepare Squads release buffers
  uses: solana-foundation/github-actions/actions/prepare-squads-release@<release-tag-or-commit-sha>
  with:
    program: ${{ env.PROGRAM }}
    program-id: ${{ env.PROGRAM_ID }}
    rpc-url: ${{ env.RPC_URL }}
    keypair: ${{ secrets.MAINNET_DEPLOYER_KEYPAIR }}
    squads-vault: ${{ secrets.MAINNET_MULTISIG_VAULT }}
    metadata-path: ./target/idl/${{ env.PROGRAM }}.json
    priority-fee: ${{ inputs.priority-fee }}
    export-verify-pda: "true"
    repo-url: ${{ github.server_url }}/${{ github.repository }}
    commit-hash: ${{ github.sha }}
```

After the action completes, use the program buffer from the job summary when creating the program upgrade in Squads.

### Key files and Doppler

Every action that signs takes the key in one of two ways. Set exactly one; setting both fails the step.

- `keypair`: the key itself, as a JSON byte array. The action writes it to a private temp file and deletes the file when it is done.
- `keypair-path`: the path of a key file the caller already wrote. The action reads the file as given and does not change or delete it. `program-upgrade` also takes `program-keypair-path`.

[`doppler-secret`](actions/doppler-secret/README.md) fetches a key from Doppler with GitHub OIDC and writes it to such a file, so GitHub stores no deploy key and no Doppler token:

```yaml
permissions:
  contents: read
  id-token: write

steps:
  - id: deployer
    uses: solana-foundation/github-actions/actions/doppler-secret@<release-tag-or-commit-sha>
    with:
      identity-id: ${{ vars.DOPPLER_MAINNET_IDENTITY_ID }}
      project: my-program
      config: prd
      name: MAINNET_DEPLOYER_KEYPAIR

  - uses: solana-foundation/github-actions/actions/prepare-squads-release@<release-tag-or-commit-sha>
    with:
      keypair-path: ${{ steps.deployer.outputs.path }}
      # other inputs unchanged
```

Run the build in a separate job without `id-token: write`: every step in a job with that permission, including a dependency's `build.rs`, can request an OIDC token and log in to Doppler itself.

> **Squads "insecure" warning:** Program size is extended in CI (`write-program-buffer`). Metadata/IDL rent is pre-funded from the payer with `solana transfer` so the Squads proposal does not need a vault `SystemProgram.transfer`. The Squads action (v0.5.1 or newer) only transfers the lamport shortfall and skips the transfer entirely when CI already funded the account, and it treats a system-owned pre-funded PDA as a fresh init (owner check) so `Allocate` still works.

## 📝 Todo List

### Program Verification

- [x] Trigger verified build PDA upload
- [x] Verify build remote trigger
- [x] Support and test squads Verify
- [x] Support and test squads IDL
- [x] Support and test squads Program deploy

### Action Improvements

- [x] Separate IDL and Program buffer action
- [x] Remove deprecated cache functions
- [x] Remove node-version from anchor build
- [x] Skip anchor build when native program build
- [ ] Make verify build and anchor build in parallel
- [x] Trigger release build on tag push
- [x] Trigger devnet releases on develop branch?
- [x] Make solana verify also work locally using cat
- [x] Use keypairs to find deployer address to remove 2 secrets
- [x] Add priority fees
- [x] Add extend program if needed
- [x] Bundle the needed TS scripts with the .github actions for easier copy paste

### Testing & Integration

- [x] Add running tests
  - Research support for different test frameworks
- [x] Add program-metadata IDL upload support
- [ ] Add Codama support
- [ ] Add to solana helpers or mucho -> release
- [ ] Write guide and record video

## Close Buffers Held by the Multisig

Buffers whose authority was handed to your Squads vault can only be closed by a multisig proposal. A successful upgrade closes its program and IDL buffers, but when the release flow fails between writing a buffer and executing the upgrade, the buffer stays open and keeps its rent.

Run the bundled command line from a clone; it needs Node 24 and no install:

```bash
solana program show --buffers --buffer-authority <your multisig vault address>

node actions/squads-program-action/dist/cli.js \
 --rpc "https://api.mainnet-beta.solana.com" \
 --multisig "FJviNjW3L2u2kR4TPxzUNpfe2ZjrULCRhQwWEu3LGzny" \
 --buffer "7SGJSG8aoZj39NeAkZvbUvsPDMRcUUrhRhPzgzKv7743" \
 --buffer "<metadata or Anchor IDL buffer>" \
 --keypair ~/.config/solana/id.json
```

It creates the vault transaction and its proposal; members then approve and execute it in the Squads UI. The rent goes to the vault unless you pass `--recipient`. Use `--export` instead of `--keypair` to print the transaction for the Squads transaction builder, so no member keypair is needed on the machine.

## Releasing

The actions, the reusable workflows and the Squads action share one version and one tag. [CHANGELOG.md](CHANGELOG.md) lists what changed in each release.

[release-please](https://github.com/googleapis/release-please) keeps a release pull request open against `main`. It derives the next version and the changelog from the [Conventional Commits](https://www.conventionalcommits.org) merged since the last release, and sets `version` in `squads-program-action/package.json` and `package-lock.json`. Pull requests are squash-merged, so the pull request title is the commit it reads: `fix:` is a patch, `feat:` a minor, and `feat!:` or a `BREAKING CHANGE:` footer a major release. The `PR Title` workflow fails a pull request whose title does not follow that format.

Merge the release pull request to release. release-please then creates the `vX.Y.Z` tag and the GitHub release.

Tags are never moved, and there is no floating major tag such as `v1`: pin a release tag or, better, its commit SHA.
