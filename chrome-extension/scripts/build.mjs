import { build } from "esbuild";
import { cp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { modelFiles, models, root, verifyAssets } from "./assets.mjs";
import { localRuntimes, ocrCores, ocrWorker } from "./packaged-runtimes.mjs";

await verifyAssets();
const dist = join(root, "dist");
const packages = join(root, "node_modules");
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

function copy(source, destination) {
  return cp(source, join(dist, destination), { recursive: true });
}
function copyPackage(source, destination) {
  return copy(join(packages, source), destination);
}

const localKokoroVoices = {
  name: "bundle-kokoro-voices",
  setup(builder) {
    builder.onLoad({ filter: /kokoro-js[\\/]dist[\\/]kokoro\.js$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const remote = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices";
      // Kokoro 1.2.1 memoizes the parsed voice in memory. Cache Storage rejects extension URLs.
      const cachedFetch = [
        'let t;try{t=await caches.open("kokoro-voices");const e=await t.match(a);if(e)return await e.arrayBuffer()}',
        'catch(e){console.warn("Unable to open cache",e)}const r=await fetch(a),n=await r.arrayBuffer();',
        'if(t)try{await t.put(a,new Response(n,{headers:r.headers}))}',
        'catch(e){console.warn("Unable to cache file",e)}return n',
      ].join("");
      const packagedFetch = `
        const response = await fetch(a);
        if (!response.ok) throw new Error("Could not load the packaged Kokoro voice.");
        return response.arrayBuffer();
      `;
      if (!source.includes(remote) || !source.includes(cachedFetch)) {
        throw new Error("Kokoro changed its voice asset loader.");
      }
      return {
        contents: source.replace(remote, "./models/kokoro/voices").replace(cachedFetch, packagedFetch),
        resolveDir: dirname(path),
        loader: "js",
      };
    });
  },
};

const wasm = "ort-wasm-simd-threaded.jsep";
const licenses = [
  ["@huggingface/transformers/LICENSE", "Transformers.txt"],
  ["@mozilla/readability/LICENSE.md", "Readability.txt"],
  ["base64-js/LICENSE", "Base64-JS.txt"],
  ["bmp-js/LICENSE", "BMP-JS.txt"],
  ["buffer/LICENSE", "Buffer.txt"],
  ["ieee754/LICENSE", "IEEE754.txt"],
  ["kokoro-js/LICENSE", "Kokoro-JS.txt"],
  ["pdfjs-dist/LICENSE", "PDF.js.txt"],
  ["phonemizer/LICENSE", "Phonemizer.txt"],
  ["tesseract.js/LICENSE.md", "Tesseract.js.txt"],
  ["tesseract.js-core/LICENSE", "Tesseract-Core.txt"],
  ["wasm-feature-detect/LICENSE", "WASM-Feature-Detect.txt"],
  ["zlibjs/LICENSE", "Zlib.js.txt"],
];

const options = {
  absWorkingDir: root,
  bundle: true,
  platform: "browser",
  target: "chrome140",
  minify: true,
  legalComments: "linked",
};

await Promise.all([
  build({ ...options, outdir: dist, format: "iife", entryPoints: ["src/background.js", "src/article.js"] }),
  build({
    ...options,
    outdir: dist,
    format: "esm",
    splitting: true,
    entryPoints: ["src/offscreen.js", "src/reader.js", "src/tts.worker.js"],
    plugins: [localKokoroVoices, localRuntimes],
  }),
  build({
    ...options,
    entryPoints: ["node_modules/tesseract.js/src/worker-script/browser/index.js"],
    outfile: join(dist, ocrWorker),
    format: "iife",
    define: { global: "globalThis" },
    inject: ["scripts/buffer-shim.mjs"],
    plugins: [localRuntimes],
  }),
  ...["manifest.json", "offscreen.html", "reader.html", "reader.css", "content-highlight.css", "icons"]
    .map((path) => copy(join(root, "src", path), path)),
  ...modelFiles.map((file) => copy(join(models, file), `models/kokoro/${file}`)),
  ...["mjs", "wasm"].map((extension) =>
    copyPackage(`@huggingface/transformers/dist/${wasm}.${extension}`, `vendor/onnx/${wasm}.${extension}`)),
  ...["cmaps", "standard_fonts", "iccs", "wasm"].map((path) => copyPackage(`pdfjs-dist/${path}`, `vendor/pdf/${path}`)),
  copyPackage("pdfjs-dist/build/pdf.worker.min.mjs", "vendor/pdf/pdf.worker.min.mjs"),
  ...ocrCores.map((file) => copyPackage(`tesseract.js-core/${file}`, `vendor/ocr/core/${file}`)),
  copyPackage("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "vendor/ocr/data/eng.traineddata.gz"),
  ...licenses.map(([source, destination]) => copyPackage(source, `licenses/${destination}`)),
  ...["Kokoro.txt", "ONNX-Runtime-LICENSE.txt", "ONNX-Runtime-ThirdPartyNotices.txt", "eSpeak-NG-COPYING.txt",
    "eSpeak-NG-COPYING.APACHE.txt", "eSpeak-NG-COPYING.BSD2.txt", "eSpeak-NG-COPYING.UCD.txt"]
    .map((file) => copy(join(root, "..", "Licenses", file), `licenses/${file}`)),
  copy(join(root, "..", "LICENSE"), "LICENSE"),
  copy(join(root, "THIRD-PARTY.md"), "THIRD-PARTY.md"),
  copy(join(root, "README.md"), "README.md"),
]);

// The runtime bundles must be readable by Chrome Web Store reviewers as packaged code.
const runtimeCDN = /https?:\/\/(?:cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)\b/i;
const scripts = (await readdir(dist, { recursive: true })).filter((file) => /\.(?:m?js|html)$/.test(file));
for (const file of scripts) {
  if (runtimeCDN.test(await readFile(join(dist, file), "utf8"))) {
    throw new Error(`Packaged runtime ${file} still contains a CDN URL.`);
  }
}
console.log(`Built ${dist}`);
