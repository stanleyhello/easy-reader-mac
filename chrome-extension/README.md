# Easy Reader for Chrome

## Install

1. Unzip **Easy Reader Chrome 1.1.0.zip** if you downloaded the archive.
2. Open `chrome://extensions` in desktop Chrome 140 or newer and turn on **Developer mode**.
3. Choose **Load unpacked** and select the **Easy Reader Chrome** folder, which contains `manifest.json`. From a source build, select `chrome-extension/dist`.
4. Open Chrome’s Extensions menu and pin **Easy Reader** to the toolbar.

Keep the selected folder on your computer while you use the extension.

## Read

- Open a webpage with an article and click Easy Reader’s toolbar icon. Playback begins when the first sentence is ready. Click another sentence to jump to it.
- Use the floating player to pause, stop, switch between Heart and Fable, or set the speed. Closing the player ends playback.
- Right-click the toolbar icon and choose **Open PDF or Paste Text**. Drop a PDF, choose **Open PDF**, or paste text into the reader. Press **Play** to start. OCR is available for scanned pages with English text.
- If you open the toolbar button on Chrome’s PDF viewer, choose the PDF from your computer in the reader tab.

Voice generation and PDF reading work offline. The extension uses Chrome’s WebGPU acceleration on supported Apple GPUs and falls back to WebAssembly when needed. A webpage needs to be open in Chrome before Easy Reader can read it. Text and PDFs stay in browser memory during use. The extension saves your voice and speed preferences locally.

## Build

Run from `chrome-extension` with Node.js 22.13 or newer.

```sh
npm ci
npm run assets
npm run build
npm test
npm run test:chrome
```

The asset command downloads and verifies the pinned Kokoro files. The build places the complete offline extension in `dist`. The Chrome check uses a temporary profile with the installed macOS Chrome by default. Set `CHROME_BIN` to use another Chrome 158+ executable with the toolbar-action testing protocol.

Easy Reader is distributed under GPL-3.0. See [third-party components](THIRD-PARTY.md).
