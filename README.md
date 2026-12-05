# Easy Reader for macOS

Easy Reader reads PDFs, public webpages, and pasted text aloud with on-device Kokoro voices.

## Download

Get **Easy-Reader-1.1-macos-arm64.zip** from [Releases](https://github.com/stanleyhello/easy-reader-mac/releases). Unzip the archive and open **Easy Reader.app**. The app targets Apple silicon Macs running macOS 15 or later.

This release uses an ad hoc signature. If macOS asks you to approve a downloaded copy, follow Apple's instructions for opening software you trust. [Apple Support](https://support.apple.com/en-us/102445)

## Use

- Drop a PDF into the window, paste text, or use **Open Link** for a public article.
- Press **Play** or click a sentence to start there. Option-click to place the cursor for editing.
- Choose Heart or Fable and adjust the playback speed. PDF reading, OCR for scanned pages, and speech generation work locally. Opening a webpage requires a network connection to the site.

## Build

On an Apple silicon Mac with Swift 6 and the Xcode Command Line Tools, run these commands from this checkout.

```sh
/bin/bash Packaging/prepare-dependencies.sh
/bin/bash Packaging/package-app.sh
```

The first command downloads and checks the pinned build inputs. The second builds and signs **dist/Easy Reader.app** for local use.

## License and source

Easy Reader is distributed under [GPL-3.0](LICENSE). The [corresponding source and third-party notices](THIRD-PARTY.md) identify the native runtime source, build recipes, model, and other dependencies used in this release.
