# Third-party components

The extension build includes license texts and notices under `licenses/`.

- [Kokoro-82M v1.0 ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231), Apache-2.0. Bundles the float32 and q8 models, tokenizer, and Heart and Fable voice files.
- [Kokoro JS 1.2.1](https://github.com/hexgrad/kokoro/tree/main/kokoro.js), Apache-2.0. The bundler loads voice data directly from the packaged extension.
- [Phonemizer 1.2.1](https://github.com/xenova/phonemizer.js), Apache-2.0 wrapper with [eSpeak NG](https://github.com/espeak-ng/espeak-ng) WebAssembly, GPL-3.0-or-later. The Phonemizer repository includes the instructions for building the eSpeak NG component.
- [Transformers.js 3.8.1](https://github.com/huggingface/transformers.js/tree/3.8.1), Apache-2.0, with [ONNX Runtime](https://github.com/microsoft/onnxruntime), MIT. The exact package versions are in `package-lock.json`.
- [Mozilla Readability 0.6.0](https://github.com/mozilla/readability), Apache-2.0.
- [PDF.js 5.4.449](https://github.com/mozilla/pdf.js/tree/v5.4.449), Apache-2.0. Font, CMap and decoder notices are included with the PDF.js assets.
- [Tesseract.js 6.0.1](https://github.com/naptha/tesseract.js/tree/v6.0.1), the [Tesseract.js WebAssembly core](https://github.com/naptha/tesseract.js-core), and [English trained data](https://github.com/tesseract-ocr/tessdata_best), Apache-2.0.
- [Wasm Feature Detect](https://github.com/GoogleChromeLabs/wasm-feature-detect), Apache-2.0.

The extension builds the Tesseract worker with local loaders for the packaged OCR core and English data. It bundles the browser Buffer implementation used by Tesseract.js, along with its base64-js and ieee754 dependencies. It removes the Transformers.js CDN default for loading ONNX Runtime.
