# Release notes up to v0.2.18

Release notes for the actions before v1.0.0. Later releases are in [CHANGELOG.md](../../CHANGELOG.md).

## Release v0.2.18

### New Features

- `verify-build`: submits the remote verification job on devnet as well as mainnet, using the OtterSec devnet server. On devnet the submit is skipped when the installed `solana-verify` lacks `--remote-url`, so existing devnet runs keep passing
- `verify-build`: new `remote-url` input selects a verification server for any other cluster; empty uses the OtterSec server for the cluster

### Bug Fixes

- Patched vulnerable transitive npm dependencies (`ws`, `base-x`, `js-yaml`, `minimatch`, `nanoid`, `serialize-javascript`, `toml`, `uuid`) to resolve open Dependabot alerts

## Release v0.2.17

### Bug Fixes

- `cu-benchmark`: only updates the comment it posted itself; before, any comment containing `<!-- cu-report -->` was edited, so a planted comment could take over the report
- `cu-benchmark`: runs the renderer in Python isolated mode, so files in the checked-out repository cannot shadow standard library modules
- `cu-benchmark`: renders reports with short table rows or invalid UTF-8 instead of failing the step

## Release v0.2.16

### New Features

- `prepare-squads-release`: new `network` input (`mainnet`/`devnet`, default `mainnet`) for the verify PDA export, so devnet releases no longer queue a mainnet-only remote verify job
- `npm-publish`: new `provenance` input (default `true`); set `false` to publish from a private repository, since npm rejects provenance attestations from private repos
- `npm-publish`: new `require-dist` input (default `true`); set `false` for packages that ship their sources without a `dist/` build
- `run-tests`: new `package_manager` input (default `yarn`); `pnpm` installs pnpm before installing dependencies

### Improvements

- `run-tests`: installs Surfpool when `anchor_version` is `1.x`

## Release v0.2.15

### Bug Fixes

- Metadata/IDL rent pre-funding no longer depends on Node/npm. Address derivation now uses the `solana` CLI directly (`find-program-derived-address` for the canonical metadata PDA, `create-address-with-seed` for the Anchor IDL account), fixing an `ERR_MODULE_NOT_FOUND` on runners where the package was not locally installed
- Seed hex encoding uses `od` (coreutils) instead of `xxd` so it does not depend on a tool that may be absent on the runner

## Release v0.2.14

### New Features

- `write-metadata-buffer`: pre-funds the canonical metadata PDA from the payer (new `program-id`, `seed`, `prefund-account` inputs) so a Squads proposal can `Extend`/`SetData` without a vault `SystemProgram.transfer` that Squads flags as insecure
- `write-idl-buffer`: pre-funds the Anchor IDL account rent from the deployer for the same reason
- `prepare-squads-release`: new `metadata-seed` and `prefund-metadata-account` inputs; pre-funds the metadata PDA rent from the payer during buffer prep

### Improvements

- Only the lamport shortfall is transferred, and the step is skipped when the account is already rent-funded (safe no-op on re-runs)
- `write-program-buffer`: clarified that the program is extended in CI from the deployer keypair (permissionless) so the vault never needs to move SOL

### Notes

- Pair with `squads-program-action@v0.5.1` (or newer), which transfers only the shortfall and treats a system-owned pre-funded PDA as a fresh init so `Allocate` still works

### Required inputs

- `write-metadata-buffer`: `program-id` is now needed for metadata PDA pre-funding. It stays optional for backward compatibility — if omitted, the buffer is still created and authority transferred, but the prefund step is skipped and a warning is logged (the Squads proposal may then still include a vault `SystemProgram.transfer`)
- `write-idl-buffer` and `prepare-squads-release`: already required `program-id`, so no new required inputs; the new prefund inputs (`seed`/`metadata-seed`, `prefund-account`/`prefund-metadata-account`) are optional and default to `idl` / `true`

## Release v0.2.13

### New Features

- `verify-build`: write the signer's verify PDA and queue the remote build via `solana-verify remote submit-job` (mainnet only), replacing the deprecated `--remote` flag; the built hash is recorded before deploy so the buffer is resolvable via the osec `/resolve-hash` endpoint

## Release v0.2.12

### New Features

- `verify-build`: new `export-encoding` input (base58/base64) and `pda_tx` output for the exported verify PDA transaction
- `metadata-upload`: export mode captures exported transactions into a new `tx` output (one per line, base58 default)
- `verify-build`: pass `--base-image` and `--features` through build/verify

### Bug Fixes

- `write-program-buffer`: ensure program is extended by minimum 10,240 bytes

## Release v0.2.11

### Repository

- Move repository references from `solana-developers` to `solana-foundation`

### New Features

- `cu-benchmark`: posts PR comments with per-instruction compute-unit deltas vs a committed baseline
- `npm-publish`: publishes TypeScript packages to npm with pnpm using Trusted Publishing (OIDC, no `NODE_AUTH_TOKEN`)
- `cargo-publish`: publishes Rust crates to crates.io using Trusted Publishing
- `prepare-squads-release`: prepares program and metadata buffers with Squads vault authority, without creating a Squads proposal from CI

### Improvements

- Faster CLI installs in `setup-all` via `taiki-e/install-action`
- More resilient program buffer writes with partial resume, diagnostics, and configurable RPC/TPU transport
- Hardened `cargo-publish` and `npm-publish` validation and error handling

### Documentation

- Added README usage examples for publishing and Squads buffer-only releases
- Added `cu-benchmark` README with report contract and workflow example
- Added migration notice for the `solana-foundation` org move

## Release v0.2.7

### Pass library name to export pda tx

## Release v0.2.3

### Bug Fixes

- Fix extend program size check

## Release v0.2.2

### Bug Fixes

- Remove compute unit price from program extend

## Release v0.2.1

### Bug Fixes

- Fixed program size extraction in buffer write action

## Release v0.2.0

### Major Changes

- Combined setup actions into a single `setup-all` action
- Improved version management with override capabilities
- Added support for feature flags in builds and tests
- Enhanced caching strategy for faster builds

### New Features

- Added version override inputs:
  - `override-solana-version`
  - `override-anchor-version`
- Added feature flags support for tests
- Added toml-cli caching
- Improved error handling in buffer management

### Breaking Changes

- Removed individual setup actions in favor of `setup-all`
- Changed input parameter naming convention (using underscores instead of hyphens)
- Simplified build-verified action inputs

### Bug Fixes

- Fixed version extraction logic
- Fixed cache key generation
- Fixed buffer authority handling

### Documentation

- Updated README with detailed action descriptions
- Added comprehensive input/output documentation
- Added buffer cleanup instructions
