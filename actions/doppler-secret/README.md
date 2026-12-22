# Doppler Secret

Fetches one secret from [Doppler](https://www.doppler.com/) and writes it to a
file under `$RUNNER_TEMP` that only the runner user can read. The job proves
its identity to Doppler with a GitHub OIDC token, so GitHub stores no Doppler
token and no deploy key.

Pass the `path` output to the `keypair-path` input of this repository's signing
actions. The key then never appears in workflow text, step outputs or
environment variables.

## Usage

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: mainnet
    permissions:
      contents: read
      id-token: write # lets the job request a GitHub OIDC token
    steps:
      - id: deployer
        uses: solana-foundation/github-actions/actions/doppler-secret@<release-tag-or-commit-sha>
        with:
          identity-id: ${{ vars.DOPPLER_MAINNET_IDENTITY_ID }}
          project: my-program
          config: prd
          name: MAINNET_DEPLOYER_KEYPAIR

      - uses: solana-foundation/github-actions/actions/write-program-buffer@<release-tag-or-commit-sha>
        with:
          keypair-path: ${{ steps.deployer.outputs.path }}
          buffer-authority-address: ${{ vars.MAINNET_MULTISIG_VAULT }}
          # other inputs unchanged
```

Add one `doppler-secret` step per key. Each step logs in to Doppler, fetches its
one secret and revokes its Doppler token before it finishes.

## Inputs

| Input         | Required | Default                                 | Meaning                                                                                                                  |
| ------------- | -------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `identity-id` | yes      |                                         | Doppler service account identity ID. Not secret; store it in a repository variable                                       |
| `project`     | yes      |                                         | Doppler project                                                                                                          |
| `config`      | yes      |                                         | Doppler config, such as `dev` or `prd`                                                                                   |
| `name`        | yes      |                                         | Secret name, such as `MAINNET_DEPLOYER_KEYPAIR`                                                                          |
| `format`      | no       | `keypair`                               | `keypair` checks that the value is a Solana keypair as a JSON array of 64 bytes. `text` accepts any value, such as a URL |
| `audience`    | no       | `https://github.com/<repository owner>` | OIDC audience. Must match the identity's audience in Doppler                                                             |
| `api-host`    | no       | `api.doppler.com`                       | Doppler API host. Must use HTTPS                                                                                         |

## Outputs

| Output   | Meaning                                                                                     |
| -------- | ------------------------------------------------------------------------------------------- |
| `path`   | Path of a `0600` file under `$RUNNER_TEMP` that holds the secret. Deleted when the job ends |
| `pubkey` | Base58 public key of the keypair. Set only for `format: keypair`                            |

## What it logs

Only the project, config, secret name and, for a keypair, its public key. The
secret, the Doppler token and the GitHub OIDC token are registered for log
masking. A keypair is also masked in its base58 form. Masking is a backstop:
GitHub masks only exact matches, so the action never prints the value at all.

When the value is not a valid keypair, the error says what is wrong (not JSON,
wrong length, public key does not match) without quoting it.

## Doppler setup

Service account identities need Doppler's Team or Enterprise plan.

1. Store the keypair in a Doppler config as the JSON byte array
   `solana-keygen` writes, for example `[23,42,...]`.
2. Create a service account per network with read access to that one config.
3. Add an identity to the service account with:
   - audience `https://github.com/<owner>`, or the value you pass as `audience`
   - subject `repo:<owner>/<repo>:environment:<environment>`, which is what
     GitHub sends when the job runs in that environment
4. Put the identity ID in a repository variable.

In GitHub, give the environment required reviewers and a deployment rule that
allows only protected branches or release tags. The subject names only the
repository and environment, so that rule is what stops a workflow on another
branch from claiming the environment.

## Keep the build in another job

Every step in a job with `id-token: write` can request an OIDC token, including
build scripts such as a dependency's `build.rs`. Such a script could log in to
Doppler itself. Build in a job without `id-token: write`, pass the program as an
artifact, and fetch keys only in the deploy job.

## Revoking access

Delete the identity in Doppler, or remove its service account's access to the
config. The next login or fetch fails. A Doppler token already issued to a
running job stays valid until it expires, which Doppler documents only as
short-lived. If a key may have leaked, also rotate it: revoking stops future
fetches, but only rotation makes a leaked key useless.

## Using `dopplerhq/secrets-fetch-action` instead

The signing actions keep their `keypair` input, so this works too:

```yaml
- id: doppler
  uses: dopplerhq/secrets-fetch-action@<sha>
  with:
    auth-method: oidc
    doppler-identity-id: ${{ vars.DOPPLER_MAINNET_IDENTITY_ID }}
    doppler-project: my-program
    doppler-config: prd

- uses: solana-foundation/github-actions/actions/write-program-buffer@<release-tag-or-commit-sha>
  with:
    keypair: ${{ steps.doppler.outputs.MAINNET_DEPLOYER_KEYPAIR }}
```

It is the second choice: it loads every secret in the config into the job, and
the key passes through workflow template text and `INPUT_*` environment
variables.
