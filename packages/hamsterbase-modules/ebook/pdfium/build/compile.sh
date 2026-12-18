#!/usr/bin/env bash
set -euo pipefail
package=/workspace/packages/pdfium
src="$package/pdfium-src"
out="$src/out/wasm"
build="$package/build"
exec 9>"$package/.build.lock"
flock 9
if [[ ! -d "$src" ]]; then
  temporary=$(mktemp -d "$package/.source-XXXXXX")
  trap 'rm -rf -- "$temporary"' EXIT
  tar -xzf /recipe/source/pdfium-source.tar.gz -C "$temporary"
  mv "$temporary" "$src"
fi
export PATH="$src/buildtools/linux64:$src/third_party/ninja:/emsdk/upstream/bin:$PATH"
export EMCC_CFLAGS="-mno-simd128 -mno-atomics -fno-exceptions"
for file in config/BUILDCONFIG.gn config/gclient_args.gni toolchain/wasm/BUILD.gn; do
  install -D -m 0644 "/recipe/build/patches/$file" "$src/build/$file"
done
mkdir -p "$out" "$build/code/cpp" "$build/wasm"
cp /recipe/build/args.gn "$out/args.gn"
cp /recipe/bindings/* "$build/code/cpp/"
cd "$src"
gn gen "$out" --root="$src"
ninja -C "$out" -j 6 pdfium

# Generate the C exports from the exact public headers used to compile this archive.
exports_dir="$build/wasm"
find public -path public/cpp -prune -o -name '*.h' -print | LC_ALL=C sort | sed 's|^|#include "|;s|$|"|' > "$exports_dir/all.h"
printf '%s\n' '#include "ext_api.h"' >> "$exports_dir/all.h"
clang -std=c11 -I"$src" -I"$build/code/cpp" -fsyntax-only -Xclang -ast-dump=json "$exports_dir/all.h" > "$exports_dir/ast.json"
node /recipe/build/generate-functions.mjs "$exports_dir/ast.json" "$exports_dir"
node /recipe/build/generate-runtime-methods.mjs "$exports_dir"

# Prime Emscripten's pinned zlib port from the bundled upstream source.
port="$(em-config CACHE)/ports/zlib"
mkdir -p "$port"
tar -xzf /recipe/source/zlib-1.2.13.tar.gz -C "$port"
node -e 'process.stdout.write(require("/recipe/source/lock.json").zlibPort.url+"\n")' > "$port/.emscripten_url"
cd "$build"
em++ ./code/cpp/*.cpp "$out/obj/libpdfium.a" \
  -sMIN_CHROME_VERSION=87 -sWASM_ASYNC_COMPILATION=1 \
  -sEXPORT_ES6=1 -sENVIRONMENT=node,worker,web,shell -sMODULARIZE=1 -sWASM=1 \
  -sALLOW_MEMORY_GROWTH=1 -sALLOW_TABLE_GROWTH=1 -sEXPORT_NAME=createPdfium \
  -sUSE_ZLIB=1 -sASSERTIONS=1 \
  "-sEXPORTED_RUNTIME_METHODS=$(cat "$exports_dir/exported-runtime-methods.txt")" \
  "-sEXPORTED_FUNCTIONS=$(cat "$exports_dir/exported-functions.txt")" \
  -lpdfium -L"$out/obj" -I"$src/public" -std=c++11 -Wall --no-entry -o ./wasm/pdfium.js
cp ./wasm/pdfium.wasm /output/pdfium.wasm
