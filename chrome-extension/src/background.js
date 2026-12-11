import { DEFAULT_PREFERENCES, PDF_MENU, preferences } from "./protocol.js";

const readerPath = "reader.html";
const offscreenPath = "offscreen.html";
const activeKey = "activeReading";
const preferenceKey = "preferences";
let work = Promise.resolve();

function runInOrder(operation) {
  const result = work.then(operation);
  work = result.catch(console.error);
  return result;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: PDF_MENU,
      title: "Open PDF or Paste Text",
      contexts: ["action"],
    });
  });
});

function openReader(source = "") {
  const query = source ? `?source=${source}` : "";
  return chrome.tabs.create({ url: chrome.runtime.getURL(readerPath + query) });
}

chrome.contextMenus.onClicked.addListener(({ menuItemId }) => {
  if (menuItemId === PDF_MENU) openReader().catch(console.error);
});

function looksLikePDF(url) {
  return url.startsWith("chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/")
    || /\.pdf(?:[?#]|$)/i.test(url);
}

chrome.action.onClicked.addListener(async (tab) => {
  const url = tab.url ?? "";
  if (looksLikePDF(url)) {
    await openReader("pdf");
    return;
  }
  if (!tab.id || !/^https?:\/\//i.test(url)) {
    await openReader();
    return;
  }
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["content-highlight.css"] });
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["article.js"],
    });
    const reply = await chrome.tabs.sendMessage(tab.id, { to: "article", type: "open" }, {
      documentId: injection.documentId,
    });
    if (reply?.pdf) await openReader("pdf");
  } catch {
    // A restricted page (including some instances of the PDF viewer) cannot run a content script.
    await openReader("restricted").catch(console.error);
  }
});

async function activeReading() {
  const stored = await chrome.storage.session.get(activeKey);
  return stored[activeKey];
}

function saveActive(reading) {
  return chrome.storage.session.set({ [activeKey]: reading });
}

async function savedPreferences() {
  const stored = await chrome.storage.local.get(preferenceKey);
  return preferences(stored[preferenceKey] ?? DEFAULT_PREFERENCES);
}

async function existingPlayer() {
  const documents = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(offscreenPath)],
  });
  return documents.length > 0;
}

async function ensurePlayer() {
  if (await existingPlayer()) return;
  await chrome.offscreen.createDocument({
    url: offscreenPath,
    reasons: ["AUDIO_PLAYBACK", "WORKERS"],
    justification: "Play locally generated speech and run the on-device voice in a worker.",
  });
}

function toPlayer(message) {
  return chrome.runtime.sendMessage({ ...message, to: "player" });
}

function toReader(owner, state) {
  return chrome.tabs.sendMessage(owner.tabId, {
    to: "reader",
    id: owner.id,
    state,
  }, { documentId: owner.documentId }).catch(() => {});
}

function ownsReading(owner, message, sender) {
  return owner?.id === message.id && owner.tabId === sender.tab?.id
    && owner.documentId === sender.documentId;
}

async function endReading(owner) {
  if (!owner) return;
  await chrome.storage.session.remove(activeKey);
  if (await existingPlayer()) await toPlayer({ type: "end", id: owner.id }).catch(() => {});
}

async function handle(message, sender) {
  if (sender.url === chrome.runtime.getURL(offscreenPath)) {
    const owner = await activeReading();
    if (message.type === "state" && owner?.id === message.id) await toReader(owner, message.state);
    if (message.type === "release" && await existingPlayer()) {
      const result = await toPlayer({ type: "can-release", token: message.token });
      if (result?.close) await chrome.offscreen.closeDocument();
    }
    return { ok: true };
  }

  if (!sender.tab?.id || !sender.documentId) return { ok: false };
  const owner = await activeReading();
  switch (message.type) {
    case "preferences":
      return { ok: true, preferences: await savedPreferences() };
    case "save-preferences": {
      const updated = preferences(message.preferences);
      await chrome.storage.local.set({ [preferenceKey]: updated });
      if (ownsReading(owner, message, sender) && await existingPlayer()) {
        await toPlayer({ type: "preferences", id: owner.id, preferences: updated });
      }
      return { ok: true, preferences: updated };
    }
    case "open-local-reader":
      await openReader();
      return { ok: true };
    case "start": {
      const reading = { id: message.id, tabId: sender.tab.id, documentId: sender.documentId, url: sender.url };
      await ensurePlayer();
      await saveActive(reading);
      const result = await toPlayer({
        type: "start",
        id: message.id,
        sentences: message.sentences,
        index: message.index,
        offset: message.offset,
        preferences: await savedPreferences(),
      });
      if (owner && owner.id !== reading.id) await toReader(owner, { phase: "interrupted", index: 0 });
      return result;
    }
    case "end":
      if (ownsReading(owner, message, sender)) await endReading(owner);
      return { ok: true };
    case "pause":
    case "resume":
    case "stop":
    case "seek":
      if (!ownsReading(owner, message, sender) || !await existingPlayer()) {
        return { ok: false, missing: true };
      }
      return toPlayer({ type: message.type, id: owner.id, index: message.index });
    default:
      return { ok: false };
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.to !== "background" || sender.id !== chrome.runtime.id) return;
  runInOrder(() => handle(message, sender)).then(reply, (error) => {
    console.error(error);
    reply({ ok: false, error: error.message });
  });
  return true;
});

function withoutFragment(url = "") {
  return url.split("#", 1)[0];
}

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url && change.status !== "loading") return;
  runInOrder(async () => {
    const owner = await activeReading();
    const moved = change.url && withoutFragment(change.url) !== withoutFragment(owner?.url);
    if (owner?.tabId === tabId && (moved || (change.status === "loading" && !change.url))) {
      await endReading(owner);
      await toReader(owner, { phase: "interrupted", index: 0 });
    }
  }).catch(console.error);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  runInOrder(async () => {
    const owner = await activeReading();
    if (owner?.tabId === tabId) await endReading(owner);
  }).catch(console.error);
});
