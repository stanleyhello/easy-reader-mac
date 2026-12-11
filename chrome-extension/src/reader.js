import { mountPlayback } from "./reader-playback.js";
import { collectSentences } from "./ranges.js";

const editor = document.querySelector("#editor");
const editorLabel = document.querySelector("#editor-label");
const reading = document.querySelector("#reading-text");
const open = document.querySelector("#open-pdf");
const edit = document.querySelector("#edit-text");
const fileInput = document.querySelector("#pdf-file");
const sourceStatus = document.querySelector("#source-status");

let importTask;
let pdfModule;
let dragLevel = 0;

const player = mountPlayback({
  parent: document.querySelector("#playback"),
  clickRoot: reading,
  onPrepare: prepare,
});

function status(text, isError = false) {
  sourceStatus.hidden = !text;
  sourceStatus.textContent = text;
  sourceStatus.dataset.error = String(isError);
}

function showEditor({ focus = false } = {}) {
  player.setSentences([]);
  reading.hidden = true;
  editor.hidden = editorLabel.hidden = false;
  edit.hidden = true;
  if (focus) editor.focus();
  player.setReady(Boolean(editor.value.trim()));
}

function prepare() {
  if (!editor.value.trim()) return;
  const paragraphs = editor.value.trim().split(/\r?\n[ \t]*\r?\n+/u).map((text) => {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    return paragraph;
  });
  reading.replaceChildren(...paragraphs);
  reading.hidden = false;
  editor.hidden = editorLabel.hidden = true;
  edit.hidden = false;
  player.setSentences(collectSentences(paragraphs));
}

async function loadPDF(file) {
  if (!file) return;
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    status("Choose a PDF file.", true);
    return;
  }
  importTask?.abort();
  const task = new AbortController();
  importTask = task;
  player.setSentences([]);
  player.setReady(false);
  editor.disabled = true;
  edit.disabled = true;
  status(`Opening ${file.name}…`);
  try {
    pdfModule ??= import("./pdf.js").catch((error) => {
      pdfModule = null;
      throw error;
    });
    const { readPDF } = await pdfModule;
    const text = await readPDF(file, { signal: task.signal, report: (text) => {
      if (importTask === task) status(text);
    } });
    if (importTask !== task) return;
    if (!text.trim()) throw new Error("No readable text was found in this PDF.");
    editor.value = text;
    status(file.name);
    prepare();
  } catch (error) {
    if (task.signal.aborted || importTask !== task) return;
    status(error.message || "Couldn’t open this PDF.", true);
    showEditor();
  } finally {
    if (importTask === task) {
      importTask = null;
      editor.disabled = false;
      edit.disabled = false;
    }
  }
}

open.addEventListener("click", () => fileInput.click());
edit.addEventListener("click", () => showEditor({ focus: true }));
fileInput.addEventListener("change", () => {
  const [file] = fileInput.files;
  fileInput.value = "";
  void loadPDF(file);
});
editor.addEventListener("input", () => player.setReady(Boolean(editor.value.trim())));

function hasFiles(event) {
  return event.dataTransfer?.types.includes("Files");
}

document.addEventListener("dragenter", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragLevel++;
  document.body.dataset.dragging = "";
});
document.addEventListener("dragover", (event) => {
  if (hasFiles(event)) event.preventDefault();
});
document.addEventListener("dragleave", () => {
  if (--dragLevel <= 0) {
    dragLevel = 0;
    delete document.body.dataset.dragging;
  }
});
document.addEventListener("drop", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragLevel = 0;
  delete document.body.dataset.dragging;
  void loadPDF(event.dataTransfer.files[0]);
});

window.addEventListener("pagehide", () => {
  importTask?.abort();
  player.destroy();
}, { once: true });

switch (new URLSearchParams(location.search).get("source")) {
  case "pdf":
    status("Open or drop a PDF from your computer.");
    open.focus();
    break;
  case "restricted":
    status("Chrome restricts reading on the previous tab. You can open a PDF or paste text here.");
    break;
}
