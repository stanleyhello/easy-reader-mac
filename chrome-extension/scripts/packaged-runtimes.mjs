import { readFile } from "node:fs/promises";
import { dirname } from "node:path";

export const ocrWorker = "vendor/ocr/worker.min.js";
export const ocrCores = ["tesseract-core-simd-lstm.wasm.js", "tesseract-core-lstm.wasm.js"];

function sourceFile(path, contents) {
  return { contents, resolveDir: dirname(path), loader: "js" };
}

function replaceRequired(source, pattern, replacement, dependency) {
  if (!pattern.test(source)) throw new Error(`${dependency} changed its runtime loader.`);
  return source.replace(pattern, replacement);
}

export const localRuntimes = {
  name: "use-packaged-runtimes",
  setup(builder) {
    // The reader always starts the worker bundled in the extension.
    builder.onLoad({ filter: /tesseract\.js[\\/]src[\\/]worker[\\/]browser[\\/]defaultOptions\.js$/ }, ({ path }) =>
      sourceFile(path, 'module.exports = require("../../constants/defaultOptions");'));
    builder.onLoad({ filter: /tesseract\.js[\\/]src[\\/]worker[\\/]browser[\\/]spawnWorker\.js$/ }, ({ path }) =>
      sourceFile(path, `module.exports = () => new Worker(chrome.runtime.getURL(${JSON.stringify(ocrWorker)}));`));

    // Easy Reader bundles the two LSTM core variants. The worker picks one using WASM SIMD support.
    builder.onLoad({ filter: /tesseract\.js[\\/]src[\\/]worker-script[\\/]browser[\\/]getCore\.js$/ }, ({ path }) =>
      sourceFile(path, `
        const { simd } = require("wasm-feature-detect");
        module.exports = async (_lstmOnly, _corePath, response) => {
          if (!self.TesseractCore) {
            const status = "loading tesseract core";
            response.progress({ status, progress: 0 });
            const file = await simd()
              ? ${JSON.stringify("./core/" + ocrCores[0])}
              : ${JSON.stringify("./core/" + ocrCores[1])};
            self.importScripts(new URL(file, self.location.href).href);
            if (!self.TesseractCore) throw new Error("Could not load the packaged Tesseract core.");
            response.progress({ status, progress: 1 });
          }
          return self.TesseractCore;
        };
      `));

    builder.onLoad({ filter: /tesseract\.js[\\/]src[\\/]worker-script[\\/]index\.js$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const cdnDefault = /^[ \t]*const langPathDownload = langPath \|\| .*cdn\.jsdelivr\.net.*;\r?$/m;
      const packagedLanguage = '        const langPathDownload = new URL("./data/", self.location.href).href;';
      // The worker is built for modern Chrome and uses its native async functions.
      const contents = replaceRequired(source, cdnDefault, packagedLanguage, "Tesseract.js")
        .replace("require('regenerator-runtime/runtime');", "");
      return sourceFile(path, contents);
    });

    builder.onLoad({ filter: /@huggingface[\\/]transformers[\\/]dist[\\/]transformers\.web\.js$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const cdnDefault = /^[ \t]*ONNX_ENV\.wasm\.wasmPaths = .+cdn\.jsdelivr\.net.*;\r?$/m;
      const packagedWasm = '        ONNX_ENV.wasm.wasmPaths = new URL("./vendor/onnx/", self.location.href).href;';
      return sourceFile(path, replaceRequired(source, cdnDefault, packagedWasm, "Transformers.js"));
    });
  },
};
