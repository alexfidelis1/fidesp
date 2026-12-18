#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
echo "Iniciando Fidesp na porta 3000..."
cd "$DIR/backend"
exec node dist/index.js
