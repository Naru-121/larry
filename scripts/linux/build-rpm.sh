#!/bin/bash
# Build Larry .rpm package on Fedora 45.
set -euo pipefail

cd "$(dirname "$0")/../../"

echo "=== Larry .rpm build ==="
echo "Version: 0.3.0"
echo "Distro:  Fedora 45"

export CARGO_HOME=/mnt/d/dev/rustup
export RUSTUP_HOME=/mnt/d/dev/rustup
export PATH="$CARGO_HOME/bin:$PATH"
source "$CARGO_HOME/env"

echo "--- Frontend build ---"
npm run build

echo "--- Tauri rust build (release) ---"
cargo build --manifest-path src-tauri/Cargo.toml --release

echo "--- Tauri bundle (rpm) ---"
cargo tauri build --manifest-path src-tauri/Cargo.toml --rpm

echo "--- Result ---"
find src-tauri/target/release/bundle/rpm -name "*.rpm" -printf "  %p\n"
