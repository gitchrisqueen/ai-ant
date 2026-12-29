#!/usr/bin/env bash
# Shows which version a fix, a feature and a breaking change would get after a baseline tag.
# Works in throwaway clones under the temporary folder. Creates nothing here or on GitHub.
# Needs Node 26.13 or later. First: npm ci --ignore-scripts --prefix tools/release
set -euo pipefail

tools="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(git -C "$tools" rev-parse --show-toplevel)"
tmp="$(mktemp -d)"

for base in v0.1.0 v1.0.0; do
  for title in "fix: example" "feat: example" "feat!: example breaking change" "revert: example" "revert!: example" "docs: example"; do
    dir="$(mktemp -d "$tmp/XXXXXX")"
    git init -q --bare -b main "$dir/origin.git"
    git -C "$repo" push -q "$dir/origin.git" HEAD:refs/heads/main
    git clone -q "$dir/origin.git" "$dir/work"
    (
      cd "$dir/work"
      git tag "$base"
      git push -q origin "$base"
      git -c user.name=dry-run -c user.email=dry-run@invalid commit -q --allow-empty -m "$title"
      git push -q origin main
      # A clean environment, so that CI variables do not steer semantic-release.
      env -i PATH="$PATH" HOME="$HOME" RELEASE_LOCAL=1 "$tools/node_modules/.bin/semantic-release" \
        --extends "$tools/release.config.cjs" --repository-url "file://$dir/origin.git" \
        --dry-run --no-ci >"$dir/log" 2>&1 || { cat "$dir/log"; exit 1; }
    )
    next="$(grep -oE 'next release version is [0-9.]+' "$dir/log" | grep -oE '[0-9][0-9.]*$' || echo none)"
    printf '%-8s %-32s -> %s\n' "$base" "$title" "$next"
  done
done
echo "clones left in $tmp"
