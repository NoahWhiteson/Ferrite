#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
npm run tauri build
echo "Built: $ROOT/target/release/bundle/macos/ADE.app"