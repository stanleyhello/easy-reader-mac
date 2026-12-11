import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const models = join(root, ".assets/kokoro");
const revision = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const source = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${revision}/`;
const hashes = {
  "config.json": "df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f",
  "tokenizer.json": "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34",
  "tokenizer_config.json": "be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20",
  "onnx/model.onnx": "8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb",
  "onnx/model_quantized.onnx": "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478",
  "voices/af_heart.bin": "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b",
  "voices/bm_fable.bin": "f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1",
};
export const modelFiles = Object.keys(hashes);

async function verified(path, expected) {
  const exists = await stat(path).then((info) => info.isFile(), () => false);
  if (!exists) return false;
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest("hex") === expected;
}

export async function verifyAssets() {
  for (const [file, hash] of Object.entries(hashes)) {
    if (!await verified(join(models, file), hash)) {
      throw new Error(`Missing or invalid Kokoro asset: ${file}. Run npm run assets.`);
    }
  }
}

async function download() {
  for (const [file, hash] of Object.entries(hashes)) {
    const path = join(models, file);
    if (await verified(path, hash)) continue;
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.partial`;
    console.log(`Downloading ${file}`);
    try {
      const response = await fetch(source + file, { signal: AbortSignal.timeout(180_000) });
      if (!response.ok || !response.body) throw new Error(`Download failed: HTTP ${response.status} for ${file}`);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
      if (!await verified(temporary, hash)) throw new Error(`Checksum mismatch for ${file}`);
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await download();
