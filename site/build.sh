#!/bin/sh
# Puts the page together with the app's own characters: site/build.sh <folder>
set -e
out=${1:?which folder?}
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$out/ui" "$out/docs"
cp "$root"/site/index.html "$root"/site/site.css "$root"/site/site.js "$root"/src-tauri/icons/icon.svg "$out"
cp "$root"/ui/os.js "$root"/ui/cat.js "$root"/ui/boss.js "$root"/ui/lesson.js "$root"/ui/room.js "$root"/ui/lesson.css "$out/ui"
cp "$root"/docs/home.png "$root"/docs/stats.png "$root"/docs/board.png "$out/docs"
