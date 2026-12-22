#!/usr/bin/env bash
# Picks the key file a signing action uses, from either its `<input>` input
# (the key itself) or its `<input>-path` input (a key file the caller wrote),
# and prints `$GITHUB_OUTPUT` lines for it.
#
# Usage: resolve-key-file.sh [--optional] INPUT VALUE_VAR PATH_VAR >> "$GITHUB_OUTPUT"
#
# INPUT is the action's input name, used in error messages. VALUE_VAR and
# PATH_VAR name the environment variables that hold the two inputs.
#
# - PATH_VAR set: prints `path=<that path>`. The caller owns the file, so the
#   action must not change or delete it.
# - VALUE_VAR set: writes the key with write-key-file.sh and prints
#   `path=<file>` and `temp_path=<file>`. The action removes `temp_path` when
#   it is done.
# - Both set: fails, so it is never unclear which key signed.
# - Neither set: fails, or prints nothing with --optional.
set -euo pipefail

optional=false
if [ "${1-}" = "--optional" ]; then
  optional=true
  shift
fi

input=${1:?usage: resolve-key-file.sh [--optional] INPUT VALUE_VAR PATH_VAR}
value_var=${2:?usage: resolve-key-file.sh [--optional] INPUT VALUE_VAR PATH_VAR}
path_var=${3:?usage: resolve-key-file.sh [--optional] INPUT VALUE_VAR PATH_VAR}
value=${!value_var-}
path=${!path_var-}

if [ -n "$value" ] && [ -n "$path" ]; then
  echo "Error: set either '$input' or '$input-path', not both" >&2
  exit 1
fi

if [ -n "$path" ]; then
  # A newline would let the path write extra $GITHUB_OUTPUT lines.
  if [[ "$path" == *$'\n'* ]] || [ ! -f "$path" ] || [ ! -r "$path" ]; then
    echo "Error: '$input-path' is not a readable file: $path" >&2
    exit 1
  fi
  printf 'path=%s\n' "$path"
elif [ -n "$value" ]; then
  file=$("$(dirname "${BASH_SOURCE[0]}")/write-key-file.sh" "$value_var")
  printf 'path=%s\ntemp_path=%s\n' "$file" "$file"
elif [ "$optional" != "true" ]; then
  echo "Error: '$input' or '$input-path' is required" >&2
  exit 1
fi
