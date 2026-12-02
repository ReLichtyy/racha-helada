#!/usr/bin/env bash
# Compila, optimiza y despliega Racha Helada en Testnet.
# Uso: ./scripts/deploy.sh [identidad]   (por defecto: sc-deployer)
# En Windows sin MSVC se usa el toolchain GNU de Rust.
set -euo pipefail
SOURCE="${1:-sc-deployer}"
TOOLCHAIN="${RUST_TOOLCHAIN:-}"

cargo ${TOOLCHAIN:++$TOOLCHAIN} build --target wasm32v1-none --release
stellar contract optimize --wasm target/wasm32v1-none/release/racha_helada.wasm
stellar contract deploy \
  --wasm target/wasm32v1-none/release/racha_helada.optimized.wasm \
  --source "$SOURCE" --network testnet --alias racha-helada
