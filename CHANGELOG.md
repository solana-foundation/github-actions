# Changelog

All notable changes to the actions, the reusable workflows and the Squads action are documented in this file. They share one version, and each release is one tag.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Earlier releases, from when the three lived in separate repositories:

- Actions up to v0.2.18: [docs/history/github-actions-RELEASES.md](docs/history/github-actions-RELEASES.md)
- Reusable workflows up to v0.7.1: [docs/history/github-workflows-CHANGELOG.md](docs/history/github-workflows-CHANGELOG.md)
- Squads action up to v0.5.2: [docs/history/squads-program-action-CHANGELOG.md](docs/history/squads-program-action-CHANGELOG.md)

## [1.0.0] - 2026-12-11

### Changed

- **Breaking:** the reusable workflows moved here from `solana-foundation/github-workflows`. Reference them as `solana-foundation/github-actions/.github/workflows/<file>@v1.0.0`
- **Breaking:** the Squads action moved here from `solana-foundation/squads-program-action`. Reference it as `solana-foundation/github-actions/squads-program-action@v1.0.0`. There is no floating `v0` or `v1` tag
- **Breaking:** the Squads action runs on Node 24 and needs a runner that supports `node24`
- `reusable-build.yaml`, `test.yaml` and `cu-benchmark.yml` run the actions from this repository at the workflow's own commit, checked out into `.solana-foundation-github-actions/` in the caller's workspace, instead of a pinned earlier release
- `prepare-squads-release` runs the `write-program-buffer`, `write-metadata-buffer` and `verify-build` released with it instead of older pinned commits. With `export-verify-pda`, it now also writes the payer's verify PDA and queues the remote verification job, as `reusable-build.yaml` does
- `metadata-upload` and `write-metadata-buffer` use the `@solana-program/program-metadata` CLI 0.11.0 (was 0.5.1). `metadata-upload` exports legacy transactions (were v0), which is what Squads imports
- The Squads action uses `@solana-program/program-metadata` 0.11 and `@solana/kit` 8. The transactions it builds are unchanged
- `test.yaml` installs Node 24 (was 20)

### Added

- `scripts/release.sh` tags and publishes a release
- CI for this repository: the Squads action's tests, lint, `dist/` check and CodeQL, `actionlint` over the workflows, and the `tidy-audit-fix` script tests
