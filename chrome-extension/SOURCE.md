# Easy Reader for Chrome 1.1.1 source

This snapshot contains the extension source, dependency lockfile, build scripts, and tests. Easy Reader for Chrome is distributed under the GNU General Public License version 3. See [LICENSE](../LICENSE) and [third-party notices](THIRD-PARTY.md).

Run these commands from the `chrome-extension` directory with Node.js 22.13 or newer.

```sh
npm ci
npm run assets
npm run build
npm test
```

The build writes the unpacked extension to `dist/`. The asset script pins and verifies the model and voice files. The lockfile pins the exact JavaScript dependency releases. This version builds the OCR worker with local loaders and removes the ONNX Runtime CDN fallback.

The phonemizer package is built from [Phonemizer.js at commit 6835144](https://github.com/xenova/phonemizer.js/tree/6835144b7ee9043129222549c1ed2f6a27216278). It incorporates the [eSpeak NG project](https://github.com/espeak-ng/espeak-ng). The extension includes the eSpeak NG license notices.

[Easy Reader privacy policy](https://github.com/stanleyhello/easy-reader-mac/blob/main/chrome-extension-privacy.md)
