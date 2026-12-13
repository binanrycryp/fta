#!/usr/bin/env bash
# Production-ish run: one Go port serves the built React app and the API.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data .tmp
if [ ! -f web/dist/index.html ]; then echo "web/dist missing — run scripts/build.sh first"; exit 1; fi
if [ ! -f "$core_bin" ] && [ ! -f "${core_bin}.exe" ]; then echo "release core missing — run scripts/build.sh first"; exit 1; fi

cleanup() {
  for pid in "${pids[@]:-}"; do kill "$pid" 2>/dev/null || true; done
}
trap cleanup EXIT INT TERM
pids=()
core_bin="core/target/release/freebuff-core"
if [ -f "${core_bin}.exe" ]; then core_bin="${core_bin}.exe"; fi
api_bin="bin/freebuff-api"
if [ -f "${api_bin}.exe" ]; then api_bin="${api_bin}.exe"; fi

DATA_FILE=./data/core.json PORT=8787 ./core/target/release/freebuff-core.exe > .tmp/core.log 2>&1 &
pids+=($!)
PORT=8080 "$api_bin" > .tmp/api.log 2>&1 &
pids+=($!)

echo "Console: http://127.0.0.1:8080  (rememberbinary@free.com / rememberbinary)"
wait
