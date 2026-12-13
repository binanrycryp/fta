#!/usr/bin/env bash
# Run the Rust core, Go gateway and Vite dev server together.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data .tmp

pids=()
core_bin="core/target/debug/freebuff-core"
if [ -f "${core_bin}.exe" ]; then core_bin="${core_bin}.exe"; fi
api_bin="bin/freebuff-api"
if [ -f "${api_bin}.exe" ]; then api_bin="${api_bin}.exe"; fi
cleanup() {
  for pid in "${pids[@]:-}"; do kill "$pid" 2>/dev/null || true; done
}
trap cleanup EXIT INT TERM

if [ ! -f "$core_bin" ] && [ ! -f "${core_bin}.exe" ]; then echo "building core…"; (cd core && cargo build); fi
if [ ! -f "$api_bin" ] && [ ! -f "${api_bin}.exe" ]; then echo "building gateway…"; mkdir -p bin; (cd api && go build -o ../bin/freebuff-api .); fi

echo "→ Rust core  : http://127.0.0.1:8787"
DATA_FILE=./data/core.json PORT=8787 "$core_bin" > .tmp/core.log 2>&1 &
pids+=($!)

echo "→ Go gateway : http://127.0.0.1:8080"
"$api_bin" > .tmp/api.log 2>&1 &
pids+=($!)

echo "→ React UI   : http://127.0.0.1:5173"
npm --prefix web run dev > .tmp/web.log 2>&1 &
pids+=($!)

echo
echo "Sign in with rememberbinary@free.com / rememberbinary"
echo "Logs: .tmp/core.log .tmp/api.log .tmp/web.log"
wait
