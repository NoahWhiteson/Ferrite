#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
echo "Tauri dev (Vite HMR + native shell). First Rust compile can take a minute."
exec npm run tauri dev