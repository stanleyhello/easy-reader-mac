#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

downloads=.scratch/downloads
mkdir -p "$downloads" .scratch/linked-frameworks Vendor/Runtime/include Vendor/SwiftSoup Vendor/Kokoro

check_archive() {
    printf '%s  %s\n' "$2" "$1" | /usr/bin/shasum -a 256 -c
}

download() {
    local file="$downloads/$1"
    local url="$2"
    local digest="$3"
    if [[ -f "$file" ]] && check_archive "$file" "$digest"; then
        return
    fi
    /usr/bin/curl --fail --location --silent --show-error --retry 3 --output "$file.part" "$url"
    check_archive "$file.part" "$digest"
    /bin/mv "$file.part" "$file"
}

download sherpa-onnx-v1.13.8-macos-static.xcframework.zip \
    https://github.com/k2-fsa/sherpa-onnx/releases/download/xcframework/sherpa-onnx-v1.13.8-macos-static.xcframework.zip \
    93f7a064abe99e0d6185a88c5b36ce18c4bff35cd0d5e4e81f81151de8e3e7e5
download onnxruntime-1.28.2-macos-static.xcframework.zip \
    https://github.com/csukuangfj/onnxruntime-libs/releases/download/v1.28.2/onnxruntime-macos-static-xcframework-1.28.2.xcframework.zip \
    cb0b0bec912c77229517c463e28a3fac9674c521f9599919efff1ef2b42f3da0
download SwiftSoup-2.14.5.tar.gz \
    https://codeload.github.com/scinfu/SwiftSoup/tar.gz/refs/tags/2.14.5 \
    58955d4d431ac2be605d0cf6b3c5e7c346131f8a8984f8c6d743df1191fd2c70
download Kokoro-82M-v1.0.tar.bz2 \
    https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_0.tar.bz2 \
    60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4

/usr/bin/unzip -oq "$downloads/sherpa-onnx-v1.13.8-macos-static.xcframework.zip" -d .scratch/linked-frameworks
/usr/bin/unzip -oq "$downloads/onnxruntime-1.28.2-macos-static.xcframework.zip" -d .scratch/linked-frameworks

sherpa_slice=.scratch/linked-frameworks/sherpa-onnx.xcframework/macos-arm64_x86_64/SherpaOnnxC.framework/Versions/A
onnx_slice=.scratch/linked-frameworks/onnxruntime.xcframework/macos-arm64_x86_64/onnxruntime.framework/Versions/A
/usr/bin/lipo "$sherpa_slice/SherpaOnnxC" -thin arm64 -output Vendor/Runtime/libSherpaOnnxC.a
/usr/bin/lipo "$onnx_slice/onnxruntime" -thin arm64 -output Vendor/Runtime/libonnxruntime.a
/bin/cp -R "$sherpa_slice/Headers/sherpa-onnx" Vendor/Runtime/include/
/usr/bin/tar -xzf "$downloads/SwiftSoup-2.14.5.tar.gz" -C Vendor/SwiftSoup --strip-components 1
/usr/bin/tar -xjf "$downloads/Kokoro-82M-v1.0.tar.bz2" -C Vendor/Kokoro --strip-components 1
