import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { launchChrome, until } from "./devtools.mjs";
import { scannedPDF, selectablePDF } from "./pdf-fixtures.mjs";

const browser = await launchChrome({ disableGPU: process.argv.includes("--no-gpu") });
const { send, attach, events } = browser;
const dist = process.env.EASY_READER_DIST ?? fileURLToPath(new URL("../dist", import.meta.url));
const domain = "https://reader.test";
const title = "A field guide to city birds.";
const target = "Click this sentence to hear it first.";
const html = `<!doctype html><html><head><title>${title}</title>
  <style>body { font: 18px/1.6 system-ui; max-width: 760px; margin: 25px auto; padding: 0 16px }
  nav { margin-bottom: 3rem } footer { margin-top: 3rem }</style>
  </head><body><nav>Website navigation lives here.</nav>
  <main><article><h1>${title}</h1>
  <p id="intro">As the sun rises, sparrows, finches, and pigeons wake up around the park.
  Nesting season gives people a chance to see many familiar birds without traveling far.
  Take an early walk along the quieter paths to hear their songs without the noise of traffic.</p>
  <p>The second section is longer so there are plenty of words to speak out loud.
  <span id="jump">Click this <em>sentence</em> to hear it first.</span>
  <a id="source-link" href="#sources">Read the sources.</a> The edges of ponds can reveal birds looking for insects in the morning.</p>
  <p id="drag">These ordinary words can still be selected using the mouse. A tiny wren will often prefer a hedge over an open branch.
  Listen once and then look for it with your binoculars.</p>
  <p><label>Notes <input id="notes"></label></p>
  <p id="hidden" style="display:none">This hidden text should never be read.</p>
  </article></main><footer id="sources">Article sources</footer></body></html>`;

const highlights = `[...(CSS.highlights.get('easy-reader-current-sentence') ?? [])].map(range => range.toString())`;
const phase = `document.querySelector('easy-reader-player')?.dataset.phase`;
const playerButton = (attribute) => `document.querySelector('easy-reader-player').shadowRoot.querySelector('[data-${attribute}]')`;
const openLogs = [];
events.on("Runtime.exceptionThrown", ({ exceptionDetails }) =>
  openLogs.push(exceptionDetails.exception?.description ?? exceptionDetails.text));
events.on("Runtime.consoleAPICalled", ({ type, args }) => {
  if (["error", "warning"].includes(type)) openLogs.push(args.map((arg) => arg.description ?? arg.value).join(" "));
});
events.on("Fetch.requestPaused", (request, sessionId) => {
  const path = new URL(request.request.url).pathname;
  const isPDF = path === "/document.pdf";
  const fixture = isPDF ? selectablePDF() : Buffer.from(path === "/away" ? "<p>Other tab.</p>" : html);
  send("Fetch.fulfillRequest", {
    requestId: request.requestId,
    responseCode: 200,
    responseHeaders: [
      { name: "Content-Type", value: isPDF ? "application/pdf" : "text/html; charset=UTF-8" },
    ],
    body: fixture.toString("base64"),
  }, sessionId).catch((error) => openLogs.push(error.message));
});

async function targetFor(url, intercept = false) {
  const { targetId: tabTargetId } = await send("Target.createTarget", { url: "about:blank", forTab: true });
  const { sessionId } = await send("Target.attachToTarget", { targetId: tabTargetId, flatten: true });
  const attached = new Promise((resolve) => {
    function onAttach({ targetInfo }, parentSession) {
      if (parentSession !== sessionId || targetInfo.type !== "page") return;
      events.off("Target.attachedToTarget", onAttach);
      resolve(targetInfo.targetId);
    }
    events.on("Target.attachedToTarget", onAttach);
  });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId);
  const tab = await attach(await attached);
  if (intercept) await tab.call("Fetch.enable", { patterns: [{ urlPattern: domain + "/*" }] });
  await tab.call("Page.navigate", { url });
  await until(() => tab.eval(`document.readyState === 'complete' && location.href === ${JSON.stringify(url)}`), `load ${url}`);
  return { ...tab, tabTargetId };
}

async function findTarget(match) {
  const { targetInfos } = await send("Target.getTargets", { filter: [{}] });
  return targetInfos.find(match);
}

async function state(tab, expected) {
  try {
    await until(() => tab.eval(`${phase} === ${JSON.stringify(expected)}`), `player state ${expected}`, 35_000);
  } catch (error) {
    const actual = await tab.eval(`(() => {
      const el = document.querySelector('easy-reader-player');
      return [location.href, el?.dataset.phase, el?.shadowRoot.querySelector('.status')?.textContent];
    })()`).catch(() => null);
    throw new Error(`${error.message}. Current page and state: ${JSON.stringify(actual)}`);
  }
}

async function clickOn(tab, expression) {
  const { x, y } = await tab.eval(`(() => {
    const rect = (${expression}).getClientRects()[0];
    return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2};
  })()`);
  await tab.click(x, y);
}

async function loadPDF(tab, path, expectedText) {
  const { root } = await tab.call("DOM.getDocument");
  const { nodeId } = await tab.call("DOM.querySelector", { nodeId: root.nodeId, selector: "#pdf-file" });
  await tab.call("DOM.setFileInputFiles", { nodeId, files: [path] });
  await until(() => tab.eval(`document.querySelector("#reading-text").textContent.toLowerCase().includes(${JSON.stringify(expectedText.toLowerCase())})`),
    `extract ${expectedText}`, 45_000).catch(async (error) => {
    throw new Error(`${error.message}. ${await tab.eval('document.querySelector("#source-status").textContent')}`);
  });
  await clickOn(tab, playerButton("play"));
  await state(tab, "playing");
}

async function checkArticle(id, background) {
  const article = await targetFor(domain + "/article", true);
  assert.equal(await article.eval("document.querySelector('h1')?.textContent"), title);
  await send("Target.activateTarget", { targetId: article.targetId });
  let started = performance.now();
  await send("Extensions.triggerAction", { id, targetId: article.tabTargetId });
  await state(article, "playing");
  const offscreen = await until(async () => {
    const found = await findTarget(({ url }) => url === `chrome-extension://${id}/offscreen.html`);
    return found && attach(found.targetId);
  }, "offscreen playback document");
  const cold = Math.round(performance.now() - started);
  assert.deepEqual(await article.eval(highlights), [title]);
  console.log(`One toolbar activation to first highlighted audio: ${cold} ms cold`);
  if (process.argv.includes("--no-gpu")) {
    const vendor = await offscreen.eval("navigator.gpu?.requestAdapter().then(adapter => adapter?.info.vendor)");
    assert.notEqual(vendor, "apple", "The CPU fallback check should run without an Apple GPU adapter.");
  }

  await offscreen.eval(`(() => {
    const play = HTMLAudioElement.prototype.play;
    HTMLAudioElement.prototype.play = function (...args) {
      globalThis.checkedAudio = this;
      return play.apply(this, args);
    };
  })()`);

  await clickOn(article, playerButton("play"));
  await state(article, "paused");
  started = performance.now();
  await clickOn(article, 'document.querySelector("#jump")');
  await state(article, "playing");
  const warm = Math.round(performance.now() - started);
  assert.deepEqual(await article.eval(highlights), [target]);
  const duration = await offscreen.eval("checkedAudio.duration");
  assert.ok(duration > 1 && duration < 2.2, `Expected quiet sentence padding to be trimmed, got ${duration} seconds.`);
  console.log(`Clicking a different sentence to first highlighted audio: ${warm} ms warm`);

  await clickOn(article, playerButton("play"));
  await state(article, "paused");
  assert.equal(await offscreen.eval("checkedAudio.paused"), true);
  await clickOn(article, 'document.querySelector("#source-link")');
  assert.equal(await article.eval("location.hash"), "#sources");
  assert.equal(await article.eval(phase), "paused");
  await article.eval("window.scrollTo(0, 0)");
  await clickOn(article, 'document.querySelector("#notes")');
  assert.equal(await article.eval("document.activeElement.id"), "notes");
  assert.equal(await article.eval(phase), "paused");

  // DevTools mouse events lack native text selection. Set the browser selection directly.
  const selection = await article.eval(`(() => {
    const paragraph = document.querySelector("#drag");
    const range = new Range();
    range.setStart(paragraph.firstChild, 0);
    range.setEnd(paragraph.firstChild, 20);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    const rect = range.getClientRects()[0];
    const eventOptions = {
      bubbles: true, cancelable: true, button: 0, clientX: rect.x + 8, clientY: rect.y + 10,
    };
    const pointer = paragraph.dispatchEvent(new PointerEvent("pointerdown", eventOptions));
    const click = paragraph.dispatchEvent(new MouseEvent("click", eventOptions));
    return [pointer, click, window.getSelection().toString()];
  })()`);
  assert.deepEqual(selection, [true, true, "These ordinary words"]);
  assert.equal(await article.eval(phase), "paused");
  await article.eval("window.getSelection().removeAllRanges()");

  await article.eval(`(() => {
    const shadow = document.querySelector("easy-reader-player").shadowRoot;
    const rate = shadow.querySelector("input");
    rate.value = "1.6";
    rate.dispatchEvent(new Event("input"));
    const voice = shadow.querySelector("select");
    voice.value = "bm_fable";
    voice.dispatchEvent(new Event("change"));
  })()`);
  await clickOn(article, playerButton("play"));
  await state(article, "playing");
  assert.equal(await offscreen.eval("checkedAudio.playbackRate"), 1.6);
  assert.equal(await offscreen.eval("checkedAudio.preservesPitch"), true);
  const saved = await background.eval('chrome.storage.local.get("preferences")');
  assert.deepEqual(saved.preferences, { voice: "bm_fable", rate: 1.6 });

  const other = await targetFor(domain + "/away", true);
  await send("Target.activateTarget", { targetId: other.targetId });
  await wait(150);
  assert.equal(await offscreen.eval("checkedAudio.paused"), false);
  await article.call("Page.navigate", { url: domain + "/away" });
  await until(() => offscreen.eval("checkedAudio.paused"), "navigation to stop article audio");
  console.log("Pause, resume, Fable, speed, links, input, selection, switching tabs, and navigation passed.");
}

async function checkLocalReader(id) {
  const pdfTab = await targetFor(domain + "/document.pdf", true);
  await send("Target.activateTarget", { targetId: pdfTab.targetId });
  await send("Extensions.triggerAction", { id, targetId: pdfTab.tabTargetId });
  const local = await until(async () => {
    const found = await findTarget(({ url }) => url === `chrome-extension://${id}/reader.html?source=pdf`);
    return found && attach(found.targetId);
  }, "PDF viewer to open the Easy Reader file workflow");
  await until(() => local.eval("document.readyState === 'complete' && Boolean(document.querySelector('easy-reader-player'))"), "local reader");
  await local.call("Network.emulateNetworkConditions", {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
  });

  const pasted = "Pasted words work offline. A second sentence is available.";
  await local.eval(`(() => {
    const editor = document.querySelector("#editor");
    editor.value = ${JSON.stringify(pasted)};
    editor.dispatchEvent(new Event("input"));
  })()`);
  await clickOn(local, playerButton("play"));
  await state(local, "playing");
  assert.deepEqual(await local.eval(highlights), ["Pasted words work offline."]);
  await clickOn(local, playerButton("stop"));
  await state(local, "stopped");
  assert.deepEqual(await local.eval(highlights), []);

  const selectable = join(browser.folder, "Selectable.pdf");
  await writeFile(selectable, selectablePDF());
  await loadPDF(local, selectable, "Selectable words are ready.");

  const base64 = await local.eval(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200; canvas.height = 600;
    const context = canvas.getContext("2d");
    context.fillStyle = "white"; context.fillRect(0, 0, 1200, 600);
    context.fillStyle = "black"; context.font = "55px sans-serif";
    context.fillText("Scanned words work offline.", 60, 170);
    context.fillText("This sentence comes from an image.", 60, 270);
    return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
  })()`);
  const scanned = join(browser.folder, "Scanned.pdf");
  await writeFile(scanned, scannedPDF(Buffer.from(base64, "base64")));
  await loadPDF(local, scanned, "Scanned words work offline.");
  assert.deepEqual(await local.eval(highlights), ["Scanned words work offline."]);
  console.log("PDF viewer handoff, pasted text, selectable PDF, and scanned PDF OCR passed offline.");
}

try {
  const version = await send("Browser.getVersion");
  console.log(version.product);
  await send("Target.setDiscoverTargets", { discover: true, filter: [{}] });
  const { id } = await send("Extensions.loadUnpacked", { path: resolve(dist) });
  const worker = await until(() => findTarget(({ url }) => url === `chrome-extension://${id}/background.js`), "extension service worker");
  const background = await attach(worker.targetId);
  assert.equal(await background.eval("chrome.action.onClicked.hasListeners()"), true);
  if (!process.argv.includes("--pdf-only")) await checkArticle(id, background);
  if (!process.argv.includes("--article-only")) await checkLocalReader(id);
} catch (error) {
  if (openLogs.length) console.error(openLogs.slice(-12).join("\n"));
  const { targetInfos } = await send("Target.getTargets", { filter: [{}] }).catch(() => ({ targetInfos: [] }));
  console.error(targetInfos.map(({ type, url }) => `${type}: ${url}`).join("\n"));
  throw error;
} finally {
  await browser.close();
}
