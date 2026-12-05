#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

export SWIFTPM_MODULECACHE_OVERRIDE="$PWD/.scratch/toolchain-modules"
export CLANG_MODULE_CACHE_PATH="$SWIFTPM_MODULECACHE_OVERRIDE"
swift_flags=(--disable-sandbox --cache-path .scratch/swiftpm-cache --config-path .scratch/swiftpm-config --security-path .scratch/swiftpm-security)
/usr/bin/swift build "${swift_flags[@]}" -c release -j 4
bin_dir="$(/usr/bin/swift build "${swift_flags[@]}" -c release --show-bin-path)"
output_dir="${1:-dist}"
mkdir -p "$output_dir"
output_dir="$(cd "$output_dir" && pwd)"
bundle_name="$(/usr/bin/plutil -extract CFBundleName raw Packaging/Info.plist).app"
output="$output_dir/$bundle_name"
stage="$(mktemp -d .scratch/app.XXXXXX)"
app="$stage/$bundle_name"
previous="$stage/previous.app"

finish() {
    if [[ -d "$previous" && ! -e "$output" ]]; then
        /bin/mv "$previous" "$output"
    fi
    /bin/rm -rf "$stage"
}
trap finish EXIT

mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/Licenses"
/usr/bin/install -m 0755 "$bin_dir/LocalReader" "$app/Contents/MacOS/LocalReader"
/usr/bin/strip -S "$app/Contents/MacOS/LocalReader"
/bin/cp Packaging/Info.plist "$app/Contents/Info.plist"
/usr/bin/ditto Vendor/Kokoro "$app/Contents/Resources/Kokoro"
/usr/bin/ditto Licenses "$app/Contents/Resources/Licenses"
/bin/cp LICENSE "$app/Contents/Resources/Licenses/Easy-Reader-GPL.txt"
/bin/cp THIRD-PARTY.md "$app/Contents/Resources/Licenses/THIRD-PARTY.md"

/usr/bin/swiftc -module-cache-path .scratch/icon-module-cache Packaging/MakeIcon.swift -o "$stage/MakeIcon"
"$stage/MakeIcon" "$app/Contents/Resources/LocalReader.icns"
/usr/bin/plutil -lint "$app/Contents/Info.plist"
/usr/bin/codesign --force --sign - --timestamp=none "$app"
/usr/bin/codesign --verify --deep --strict "$app"
if [[ -e "$output" ]]; then /bin/mv "$output" "$previous"; fi
/bin/mv "$app" "$output"
printf '%s\n' "$output"
