#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

module_dir=.build/arm64-apple-macosx/release
/usr/bin/swiftc -O -parse-as-library -target arm64-apple-macos15.0 \
    -module-cache-path .scratch/toolchain-modules -I "$module_dir/Modules" \
    -Xcc "-fmodule-map-file=$module_dir/KokoroBridge.build/module.modulemap" \
    Packaging/ReaderChecks.swift \
    Sources/LocalReader/Kokoro.swift Sources/LocalReader/ReaderDocument.swift \
    Sources/LocalReader/ReaderEditor.swift Sources/LocalReader/ReaderModel.swift Sources/LocalReader/SpeechPlayer.swift \
    "$module_dir"/SwiftSoup.build/*.o "$module_dir"/KokoroBridge.build/KokoroBridge.c.o \
    -L Vendor/Runtime -lSherpaOnnxC -lonnxruntime -lc++ -framework Accelerate -framework CoreML \
    -o .scratch/ReaderChecks
