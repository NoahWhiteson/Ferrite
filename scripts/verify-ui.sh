#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
npm run build
echo "UI: run ./scripts/dev.sh and check the window (egui snapshot flow removed)."