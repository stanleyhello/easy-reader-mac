import { DEFAULT_PREFERENCES } from "./protocol.js";
import { createPlayer } from "./player.js";
import { bindSentenceClicks, highlight } from "./ranges.js";

export function background(type, values) {
  return chrome.runtime.sendMessage({ ...values, to: "background", type });
}

export function mountPlayback({ parent, clickRoot, floating = false, onPrepare, onClose, onOpenReader }) {
  let id = crypto.randomUUID();
  let sentences = [];
  let unbind = () => {};
  let phase = "idle";
  let index = 0;
  let offset = 0;
  let canPlay = false;
  let mounted = true;
  let command = 0;
  let preferred = DEFAULT_PREFERENCES;

  const controls = createPlayer({
    floating,
    onToggle: toggle,
    onStop: stop,
    onChange: setPreferences,
    onClose,
    onOpenReader,
  });
  parent.append(controls.element);
  chrome.runtime.onMessage.addListener(receive);
  background("preferences").then((result) => {
    if (mounted && preferred === DEFAULT_PREFERENCES && result?.preferences) {
      preferred = result.preferences;
      controls.setPreferences(preferred);
    }
  }).catch(() => {});

  function display(next, at = 0, position = 0, message) {
    phase = next;
    index = at;
    offset = position;
    controls.element.dataset.sentence = String(at);
    controls.setState({ phase, message, canPlay });
    highlight(["playing", "paused"].includes(phase) ? sentences[index] : null);
  }

  function receive(message) {
    if (message?.to !== "reader" || message.id !== id) return;
    const state = message.state;
    display(state.phase, state.index, state.offset, state.message);
  }

  function reset() {
    unbind();
    unbind = () => {};
    if (sentences.length) background("end", { id }).catch(() => {});
    id = crypto.randomUUID();
    command++;
    sentences = [];
  }

  function setSentences(items) {
    reset();
    sentences = items;
    canPlay = items.length > 0;
    if (canPlay) unbind = bindSentenceClicks(clickRoot, sentences, jump);
    display("idle");
  }

  function setReady(ready, message) {
    canPlay = ready;
    display("idle", 0, 0, message);
  }

  async function send(type, values = {}, missing) {
    const turn = ++command;
    try {
      const result = await background(type, { ...values, id });
      if (!mounted || command !== turn || result?.ok) return;
      if (result?.missing && missing) {
        missing();
        return;
      }
      display("error", index, offset);
    } catch (error) {
      if (mounted && command === turn) display("error", index, offset);
      console.error(error);
    }
  }

  function start(at = 0, position = 0) {
    if (!sentences[at]) return;
    display("loading", at, position);
    void send("start", { index: at, offset: position, sentences: sentences.map(({ text }) => text) });
  }

  function jump(at) {
    if (!sentences[at]) return;
    if (["idle", "interrupted", "error"].includes(phase)) {
      start(at);
      return;
    }
    display("buffering", at);
    void send("seek", { index: at }, () => start(at));
  }

  function toggle() {
    if (["loading", "buffering", "playing"].includes(phase)) {
      void send("pause", {}, () => display("paused", index, offset));
    } else if (phase === "paused") {
      const at = index;
      const position = offset;
      void send("resume", {}, () => start(at, position));
    } else {
      if (!sentences.length) onPrepare?.();
      start(phase === "error" ? index : 0, phase === "error" ? offset : 0);
    }
  }

  function stop() {
    void send("stop", {}, () => display("stopped"));
  }

  function setPreferences(next) {
    preferred = next;
    background("save-preferences", { id, preferences: next }).catch(console.error);
  }

  function destroy() {
    mounted = false;
    reset();
    chrome.runtime.onMessage.removeListener(receive);
    highlight(null);
    controls.element.remove();
  }

  return { element: controls.element, setSentences, setReady, start, destroy };
}
