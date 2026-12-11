import * as pdfjs from "pdfjs-dist";
import { createWorker } from "tesseract.js";
import { formatPdfText } from "./text.js";

const asset = (path) => chrome.runtime.getURL(path);
pdfjs.GlobalWorkerOptions.workerSrc = asset("vendor/pdf/pdf.worker.min.mjs");

async function makeOCR(report) {
  return createWorker("eng", 1, {
    workerPath: asset("vendor/ocr/worker.min.js"),
    corePath: asset("vendor/ocr/core"),
    langPath: asset("vendor/ocr/data"),
    workerBlobURL: false,
    cacheMethod: "none",
    logger(message) {
      if (message.status === "recognizing text") report(Math.round(message.progress * 100));
    },
  });
}

async function scanPage(page, worker, signal) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(2.5, 2400 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const canvasContext = canvas.getContext("2d", { alpha: false });
  try {
    const task = page.render({ canvasContext, viewport });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      await task.promise;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    signal.throwIfAborted();
    const result = await worker.recognize(canvas);
    return result.data.text.trim().replace(/(?<!\n)\n(?!\n)/gu, " ");
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function readPDF(file, { signal, report }) {
  const data = await file.arrayBuffer();
  signal.throwIfAborted();
  const loading = pdfjs.getDocument({
    data,
    cMapUrl: asset("vendor/pdf/cmaps/"),
    cMapPacked: true,
    standardFontDataUrl: asset("vendor/pdf/standard_fonts/"),
    wasmUrl: asset("vendor/pdf/wasm/"),
    iccUrl: asset("vendor/pdf/iccs/"),
    isEvalSupported: false,
  });

  loading.onPassword = (setPassword, reason) => {
    const label = reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD
      ? "Try your PDF password again." : "Enter the PDF password.";
    const password = window.prompt(label);
    if (password === null) setPassword(new Error("Password entry canceled."));
    else setPassword(password);
  };

  let worker;
  let pageNumber = 0;
  let numPages = 0;
  const stopLoading = () => loading.destroy().catch(() => {});
  signal.addEventListener("abort", stopLoading, { once: true });
  try {
    const pdf = await loading.promise;
    numPages = pdf.numPages;
    const pages = [];
    for (pageNumber = 1; pageNumber <= numPages; pageNumber++) {
      signal.throwIfAborted();
      report(`Reading page ${pageNumber} of ${numPages}…`);
      const page = await pdf.getPage(pageNumber);
      try {
        const { items } = await page.getTextContent();
        const text = formatPdfText(items);
        if (text) {
          pages.push(text);
        } else {
          report(`Scanning page ${pageNumber} of ${numPages}…`);
          worker ??= await makeOCR((progress) => {
            if (!signal.aborted) report(`Scanning page ${pageNumber} of ${numPages} · ${progress}%`);
          });
          signal.throwIfAborted();
          pages.push(await scanPage(page, worker, signal));
        }
      } finally {
        page.cleanup();
      }
    }
    signal.throwIfAborted();
    return pages.filter(Boolean).join("\n\n");
  } finally {
    signal.removeEventListener("abort", stopLoading);
    if (worker) await worker.terminate();
    if (!signal.aborted) await loading.destroy();
  }
}
