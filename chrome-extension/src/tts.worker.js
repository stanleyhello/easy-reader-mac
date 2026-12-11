import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";
import { trimSpeechPadding } from "./speech-audio.js";

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.useBrowserCache = false;
env.localModelPath = new URL("./models/", self.location.href).href;
env.backends.onnx.wasm.wasmPaths = new URL("./vendor/onnx/", self.location.href).href;
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated
  ? Math.min(4, Math.max(1, Math.ceil(navigator.hardwareConcurrency / 2)))
  : 1;
env.backends.onnx.wasm.proxy = false;

let model;
let tryGPU = true;

async function loadCPU() {
  return { engine: await KokoroTTS.from_pretrained("kokoro", { dtype: "q8", device: "wasm" }) };
}

async function loadVoice() {
  if (tryGPU) {
    try {
      const adapter = await navigator.gpu?.requestAdapter();
      // Use the accelerated model on the Apple GPUs verified with these voice assets.
      if (adapter?.info.vendor === "apple" && !adapter.info.isFallbackAdapter) {
        env.backends.onnx.webgpu.adapter = adapter;
        const engine = await KokoroTTS.from_pretrained("kokoro", { dtype: "fp32", device: "webgpu" });
        return { engine, accelerated: true };
      }
    } catch (error) {
      console.warn("Easy Reader could not initialize WebGPU.", error);
    }
    tryGPU = false;
  }
  return loadCPU();
}

async function render(text, voice) {
  const { engine, accelerated } = await (model ??= loadVoice());
  try {
    return await generate(engine, text, voice);
  } catch (error) {
    if (!accelerated) throw error;
    console.warn("Easy Reader is switching from WebGPU to WebAssembly.", error);
    tryGPU = false;
    await engine.model.dispose().catch(() => {});
    model = loadCPU();
    const local = await model;
    return generate(local.engine, text, voice);
  }
}

async function generate(engine, text, voice) {
  const audio = await engine.generate(text, { voice });
  if (!audio.audio.length || !audio.audio.every(Number.isFinite)) {
    throw new Error("Kokoro returned invalid audio.");
  }
  audio.audio = trimSpeechPadding(audio.audio, audio.sampling_rate);
  return audio;
}

self.addEventListener("message", async ({ data }) => {
  const { id, text, voice } = data;
  try {
    const audio = await render(text, voice);
    const wav = audio.toWav();
    self.postMessage({ id, wav }, [wav]);
  } catch (error) {
    model = undefined;
    self.postMessage({ id, error: error.message });
  }
});
