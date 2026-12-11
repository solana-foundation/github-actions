#!/usr/bin/env bash
#
# Tags and publishes a release of this repository.
#
# Usage: scripts/release.sh vX.Y.Z
#
# Run it on an up-to-date main, after the pull request that prepared the
# release has merged. It checks that the version is recorded in
# squads-program-action/package.json and has a section in CHANGELOG.md, then
# asks before it creates and pushes the tag and publishes the GitHub release
# with that changelog section as its notes.

set -euo pipefail

remote=origin
branch=main

fail() {
  echo "error: $*" >&2
  exit 1
}

tag=${1:-}
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "usage: scripts/release.sh vX.Y.Z"
version=${tag#v}

cd "$(git rev-parse --show-toplevel)"

[ "$(git rev-parse --abbrev-ref HEAD)" = "$branch" ] || fail "releases are cut from $branch"
[ -z "$(git status --porcelain)" ] || fail "the working tree has uncommitted changes"

git fetch --quiet --tags "$remote" "$branch"
[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] || fail "$branch is not at $remote/$branch"
if git rev-parse --quiet --verify "refs/tags/$tag" >/dev/null; then
  fail "tag $tag already exists"
fi

squads_version=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' squads-program-action/package.json)
[ "$squads_version" = "$version" ] || fail "squads-program-action/package.json is at $squads_version, expected $version"

# The changelog section runs from its heading to the next release heading.
notes=$(awk -v version="$version" '
  index($0, "## [" version "]") == 1 { found = 1; next }
  found && /^## \[/ { exit }
  found { print }
' CHANGELOG.md)
[ -n "${notes//[[:space:]]/}" ] || fail "CHANGELOG.md has no section for $version"

echo "Releasing $tag at $(git rev-parse --short HEAD) with these notes:"
echo "$notes"
read -r -p "Create and push $tag? [y/N] " answer
[[ "$answer" == [yY] ]] || fail "aborted"

git tag --annotate "$tag" --message "$tag"
git push "$remote" "refs/tags/$tag"
gh release create "$tag" --verify-tag --title "$tag" --notes "$notes"
