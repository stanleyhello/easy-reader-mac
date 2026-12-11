import { articleSentences } from "./article-extract.js";
import { background, mountPlayback } from "./reader-playback.js";

if (!globalThis.easyReaderArticleListener) {
  globalThis.easyReaderArticleListener = true;
  let player = null;

  function close() {
    player?.destroy();
    player = null;
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.to !== "article" || message.type !== "open") return;
    if (document.contentType === "application/pdf"
      || document.querySelector("body > embed:only-child[type='application/pdf']")) {
      reply({ pdf: true });
      return;
    }
    if (player && !["idle", "done", "stopped", "interrupted", "error"].includes(player.element.dataset.phase)) {
      reply({ ok: true });
      return;
    }

    close();
    player = mountPlayback({
      parent: document.documentElement,
      clickRoot: document,
      floating: true,
      onClose: close,
      onOpenReader: () => background("open-local-reader").catch(console.error),
    });

    let sentences;
    try {
      sentences = articleSentences();
    } catch (error) {
      console.error(error);
      sentences = [];
    }
    if (sentences.length) {
      player.setSentences(sentences);
      player.start();
    } else {
      player.setReady(false, "No readable article found on this tab.");
    }
    reply({ ok: true });
  });
  window.addEventListener("pagehide", close);
}
