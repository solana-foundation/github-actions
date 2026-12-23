# Changelog

## [1.0.0](https://github.com/solana-foundation/github-actions/compare/v0.2.18...v1.0.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* move actions into an actions/ directory ([#55](https://github.com/solana-foundation/github-actions/issues/55))

### Features

* add reusable dependabot-dedupe workflow ([#78](https://github.com/solana-foundation/github-actions/issues/78)) ([fb59c25](https://github.com/solana-foundation/github-actions/commit/fb59c25ce19b6297dad08f5328d7de5fe07c5859))
* **build-anchor:** add arch input, default to v3 ([#91](https://github.com/solana-foundation/github-actions/issues/91)) ([e46f80c](https://github.com/solana-foundation/github-actions/commit/e46f80c5372c77684231738ebef84739077d99bc))
* pass arch and cargo-build-sbf-args through verified builds, default to v3 ([#77](https://github.com/solana-foundation/github-actions/issues/77)) ([e9fad1d](https://github.com/solana-foundation/github-actions/commit/e9fad1d62ad1dea82dfd712f75039fb4ad184b0e))
* pass solana-verify base-image through reusable-build and prepare-squads-release ([#95](https://github.com/solana-foundation/github-actions/issues/95)) ([07e912e](https://github.com/solana-foundation/github-actions/commit/07e912e406abe2f2f170e56123f5899ee6cb571a))
* **pr-hygiene:** add configurable account age check ([#92](https://github.com/solana-foundation/github-actions/issues/92)) ([0582771](https://github.com/solana-foundation/github-actions/commit/0582771d4ff1a902e0fb0f6ff7e6af9d956055cb))
* **pr-hygiene:** close pull requests from new accounts ([#94](https://github.com/solana-foundation/github-actions/issues/94)) ([11c04fa](https://github.com/solana-foundation/github-actions/commit/11c04fa124bfcea84b59d45d0aa9125ba5cca810))
* **pr-hygiene:** close pull requests over an added lines limit ([#98](https://github.com/solana-foundation/github-actions/issues/98)) ([7e971bc](https://github.com/solana-foundation/github-actions/commit/7e971bcedcbc5b60b8919f6a67479408f31785a7))
* **pr-hygiene:** reject external changes to restricted files ([#99](https://github.com/solana-foundation/github-actions/issues/99)) ([4dc1d98](https://github.com/solana-foundation/github-actions/commit/4dc1d98c8b917cde6c04436160f05e5a6aca9e95))
* **squads-program-action:** add Squads buffer closing support ([#52](https://github.com/solana-foundation/github-actions/issues/52)) ([b5a6b74](https://github.com/solana-foundation/github-actions/commit/b5a6b744b74f97e852d0cfb1665b1c6a8c8450e1))
* **squads-program-action:** close IDL buffers in the upgrade transaction ([#53](https://github.com/solana-foundation/github-actions/issues/53)) ([81e27fc](https://github.com/solana-foundation/github-actions/commit/81e27fcacc3ec311422520c8f4d4bf1eef731b2b))


### Bug Fixes

* **audit-fix:** cap advisory overrides at the fix major ([#76](https://github.com/solana-foundation/github-actions/issues/76)) ([8decce9](https://github.com/solana-foundation/github-actions/commit/8decce9e9298a0ee072bce26b8c972e4c6aa13a6))
* bump node to 26.15.1 ([#101](https://github.com/solana-foundation/github-actions/issues/101)) ([0e06bb2](https://github.com/solana-foundation/github-actions/commit/0e06bb23927dd1f8255dfaf2a8fbbe185d04269f))
* **squads-program-action:** fail when a sent transaction fails on-chain ([#73](https://github.com/solana-foundation/github-actions/issues/73)) ([1ebf5b5](https://github.com/solana-foundation/github-actions/commit/1ebf5b556f660f2a6a802c72ce98e0560d114917))
* **squads-program-action:** stop sending an empty commitment config ([#93](https://github.com/solana-foundation/github-actions/issues/93)) ([9b4ced3](https://github.com/solana-foundation/github-actions/commit/9b4ced3265de43cc4f69db363f5dda15d8f6a1ea))


### Code Refactoring

* move actions into an actions/ directory ([#55](https://github.com/solana-foundation/github-actions/issues/55)) ([0456cf1](https://github.com/solana-foundation/github-actions/commit/0456cf1264c38a4e9fd807c06c7eff810c86df22))

## Changelog

## Earlier releases

Releases from when the actions, the reusable workflows and the Squads action lived in separate repositories:

- Actions up to v0.2.18: [docs/history/github-actions-RELEASES.md](docs/history/github-actions-RELEASES.md)
- Reusable workflows up to v0.7.1: [docs/history/github-workflows-CHANGELOG.md](docs/history/github-workflows-CHANGELOG.md)
- Squads action up to v0.5.2: [docs/history/squads-program-action-CHANGELOG.md](docs/history/squads-program-action-CHANGELOG.md)
