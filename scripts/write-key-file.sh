#!/usr/bin/env bash
# Writes the value of an environment variable to a new file under $RUNNER_TEMP
# that only the current user can read, and prints the file's path.
#
# Usage: path=$(write-key-file.sh VAR_NAME)
#
# The value is read by variable name so it never appears in a command line.
# Fails without creating a file when the variable is empty or unset. The
# runner deletes $RUNNER_TEMP after the job; callers should still remove the
# file once they are done with it.
set -euo pipefail

name=${1:?usage: write-key-file.sh VAR_NAME}
value=${!name-}
if [ -z "$value" ]; then
  echo "write-key-file.sh: $name is empty" >&2
  exit 1
fi

umask 077
file=$(mktemp "${RUNNER_TEMP:?RUNNER_TEMP is not set}/key.XXXXXX")
printf '%s' "$value" > "$file"
printf '%s\n' "$file"
