# Corresponding source and third-party notices

Easy Reader 1.1 is distributed under GPL-3.0. The matching application sources and packaging scripts are in this repository at the `v1.1` tag. The executable statically links eSpeak NG through sherpa-onnx. Each third-party component retains its original license and copyright notices. See [the included license files](Licenses/).

The [release download](https://github.com/stanleyhello/easy-reader-mac/releases/tag/v1.1) includes a corresponding-source archive next to the app ZIP. It contains this application's source, the sherpa-onnx framework source and build recipe, the linked speech dependencies, and SwiftSoup. The matching ONNX Runtime source is available from the [pinned upstream source archive](https://codeload.github.com/csukuangfj/onnxruntime/tar.gz/33ca9628233dc8f002435e868d4c2e9f82766ca1).

## Native runtime

| Component | Source |
| --- | --- |
| sherpa-onnx 1.13.8 | [Tagged source](https://github.com/k2-fsa/sherpa-onnx/tree/v1.13.8) and [Mac static framework build script](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.8/build-macos.sh) |
| ONNX Runtime 1.28.2 | [Exact source revision](https://github.com/csukuangfj/onnxruntime/tree/33ca9628233dc8f002435e868d4c2e9f82766ca1) identified by the linked binary's build information, [build recipes](https://github.com/csukuangfj/onnxruntime-build/tree/95f2f1157ae42d0c920465d51422445153faa69f), and [framework release](https://github.com/csukuangfj/onnxruntime-libs/releases/tag/v1.28.2) |
| eSpeak NG | [Exact sherpa-onnx source revision](https://github.com/csukuangfj/espeak-ng/tree/ed530aa113046142eb5115cf2fc9157854d0ffe1) |
| Piper phonemize | [Exact sherpa-onnx source revision](https://github.com/csukuangfj/piper-phonemize/tree/f3ff95afc03640bc1399e113e83361192a2fafb4) |
| Kaldi native fbank 1.22.3 | [Tagged source](https://github.com/csukuangfj/kaldi-native-fbank/tree/v1.22.3) |
| Kaldi decoder 0.3.0 | [Tagged source](https://github.com/k2-fsa/kaldi-decoder/tree/v0.3.0) |
| kaldifst 1.8.0 | [Tagged source](https://github.com/k2-fsa/kaldifst/tree/v1.8.0) |
| KissFFT | [Exact Kaldi native fbank source revision](https://github.com/mborgerding/kissfft/tree/febd4caeed32e33ad8b2e0bb5ea77542c40f18ec) |
| Simple SentencePiece 0.7 | [Tagged source](https://github.com/pkufool/simple-sentencepiece/tree/v0.7) |
| OpenFst 1.8.5 | [Tagged source](https://github.com/csukuangfj/openfst/tree/v1.8.5-2026-07-09) |
| JSON for Modern C++ 3.12.0 | [Tagged source](https://github.com/nlohmann/json/tree/v3.12.0) |
| hclust-cpp | [Tagged source](https://github.com/csukuangfj/hclust-cpp/tree/2026-02-25) |

The upstream CMake files and ONNX Runtime dependency manifest in these source archives pin further compile-time inputs. The sherpa-onnx workflow builds the static framework with `build-macos.sh`. Easy Reader's [dependency preparation script](Packaging/prepare-dependencies.sh) pins both framework ZIP hashes, extracts their arm64 static libraries and headers, and prepares the app's remaining build inputs. The [packaging script](Packaging/package-app.sh) links these inputs into the application and creates the signed bundle.

## HTML parser and model data

- SwiftSoup 2.14.5 is included under MIT terms. [Tagged source](https://github.com/scinfu/SwiftSoup/tree/2.14.5)
- The Kokoro 82M v1.0 voice model is distributed under Apache-2.0. [Model source and weights](https://huggingface.co/hexgrad/Kokoro-82M) · [Bundled sherpa-onnx export](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_0.tar.bz2)
- The Kokoro export contains eSpeak's phoneme data. The corresponding eSpeak source and its data notices are included in the archive.
