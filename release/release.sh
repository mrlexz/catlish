#!/bin/bash
# Prepares a draft release for the current commit: release/release.sh <notes file>
set -euo pipefail
notes=$(realpath "$1")
cd "$(dirname "$0")/.."
key="$HOME/.catlish/update.key"
version=$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml | head -1)
commit=$(git rev-parse HEAD)

[ -f "$key" ] || { echo "Missing $key" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Commit the changes first" >&2; exit 1; }
run=$(gh run list --workflow windows.yml --commit "$commit" --status success --limit 1 --json databaseId --jq '.[0].databaseId // empty')
[ -n "$run" ] || { echo "GitHub Actions has not passed for this commit" >&2; exit 1; }

out=$(mktemp -d)
gh run download "$run" --name Catlish-windows --dir "$out" &
npx -y @tauri-apps/cli@2 build
wait $!
bundle=src-tauri/target/release/bundle
cp "$bundle/dmg/Catlish_${version}_aarch64.dmg" "$out/"
COPYFILE_DISABLE=1 tar -czf "$out/Catlish_${version}_aarch64.app.tar.gz" -C "$bundle/macos" Catlish.app
node release/pack.mjs "$version" "$out" "https://github.com/mrlexz/catlish/releases/download/v$version" "$key"
[ "$(grep -c '"signature"' "$out/latest.json")" = 2 ] || { echo "latest.json must cover Mac and Windows" >&2; exit 1; }
rm "$out"/*.sig
gh release create "v$version" --draft --target "$commit" --title "Catlish $version" --notes-file "$notes" "$out"/*
echo "Packages: $out"
