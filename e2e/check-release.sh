#!/usr/bin/env bash
# Checks that a release landed on the surfnet: the program runs the v2 bytes,
# the program buffer was consumed, and the canonical IDL metadata matches the
# fixture.
#
# Env: RPC_URL, PROGRAM_ID, BUFFER, V2 (path to the v2 .so), IDL_PATH
set -euo pipefail

dumped="$(mktemp)"
solana program dump -u "$RPC_URL" "$PROGRAM_ID" "$dumped"
# The program data account can be larger than the program after an extend; the
# loader pads the rest with zeros.
if ! cmp -s <(head -c "$(wc -c < "$V2")" "$dumped") "$V2"; then
  echo "Program $PROGRAM_ID does not hold the v2 bytes"
  exit 1
fi
echo "Program $PROGRAM_ID holds the v2 bytes"

if solana account "$BUFFER" -u "$RPC_URL" >/dev/null 2>&1; then
  echo "Program buffer $BUFFER still exists after the upgrade"
  exit 1
fi
echo "Program buffer $BUFFER was consumed"

fetched="$(mktemp)"
NO_COLOR=1 npx @solana-program/program-metadata@0.11.0 fetch idl "$PROGRAM_ID" \
  --rpc "$RPC_URL" --output "$fetched"
if ! diff <(jq -S . "$IDL_PATH") <(jq -S . "$fetched"); then
  echo "On-chain IDL does not match $IDL_PATH"
  exit 1
fi
echo "On-chain IDL matches $IDL_PATH"
