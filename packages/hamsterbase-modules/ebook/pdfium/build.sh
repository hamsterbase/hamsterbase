#!/usr/bin/env bash
set -euo pipefail
recipe=$(cd "$(dirname "$0")" && pwd)
output="$recipe/../.generated/native"
mkdir -p "$output"
# The immutable source and compiler inputs travel with the SDK. Validate before mounting them.
toolchain=$(node "$recipe/build/verify-source.mjs" --toolchain)
read -r image source_hash <<< "$toolchain"
docker run --rm --platform linux/amd64 --network none \
  --mount "type=bind,src=$recipe,dst=/recipe,readonly" \
  --mount "type=bind,src=$output,dst=/output" \
  --mount "type=volume,src=hamsterbase-ebook-pdfium-$source_hash,dst=/workspace/packages/pdfium" \
  --entrypoint bash "$image" /recipe/build/compile.sh
node "$recipe/assets.mjs" --use-source "$output/pdfium.wasm"
