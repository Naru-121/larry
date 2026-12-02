#!/bin/bash
# Build Larry .deb package on Ubuntu 24.04.
set -euo pipefail

cd "$(dirname "$0")/../../"

echo "=== Larry .deb build ==="
echo "Version: 0.3.0"
echo "Distro:  Ubuntu 24.04 (noble)"

export CARGO_HOME=/mnt/d/dev/rustup
export RUSTUP_HOME=/mnt/d/dev/rustup
export PATH="$CARGO_HOME/bin:$PATH"
source "$CARGO_HOME/env"

echo "--- Frontend build ---"
npm run build

echo "--- Tauri rust build (release) ---"
cargo build --manifest-path src-tauri/Cargo.toml --release

echo "--- Tauri bundle (deb) ---"
cargo tauri build --manifest-path src-tauri/Cargo.toml --deb

echo "--- Result ---"
ls -lh src-tauri/target/release/bundle/deb/*.deb 2>/dev/null || echo "no .deb found"
find src-tauri/target/release/bundle/deb -name "*.deb" -printf "  %p\n"
