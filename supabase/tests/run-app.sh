#!/bin/sh
# Tests the app's own code against the real SQL, on this computer only.
set -e
cd "$(dirname "$0")"
log=$(mktemp)
python3 server.py 54398 >"$log" 2>&1 & server=$!
trap 'kill $server; wait $server 2>/dev/null || true; rm -f "$log"' EXIT
for _ in $(seq 60); do grep -q ready "$log" && break; kill -0 $server || { cat "$log"; exit 1; }; sleep 0.25; done
CATLISH_CLOUD='{"url":"http://127.0.0.1:54398","key":"test"}' cargo test --manifest-path ../../src-tauri/Cargo.toml -- --ignored || { cat "$log"; exit 1; }
