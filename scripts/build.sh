#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo "→ building React console"
npm --prefix web install --no-audit --no-fund
npm --prefix web run build
echo "→ building Rust core (release)"
cargo build --release --manifest-path core/Cargo.toml
echo "→ building Go gateway"
(cd api && go build -o ../bin/freebuff-api.exe .)
echo "done"
