import { preferences } from "./protocol.js";
import { VoiceQueue } from "./voice-queue.js";

const voice = new VoiceQueue();
let session = null;
let idleTimer;
let idleToken = 0;

function notify(message) {
  chrome.runtime.sendMessage({ ...message, to: "background" }).catch(console.error);
}

function setIdle(idle) {
  clearTimeout(idleTimer);
  const token = ++idleToken;
  if (idle) {
    idleTimer = setTimeout(() => notify({ type: "release", token }), 60_000);
  }
}

function state(reading, phase, message) {
  reading.phase = phase;
  const idle = ["paused", "stopped", "done", "error"].includes(phase);
  setIdle(idle);
  notify({
    type: "state",
    id: reading.id,
    state: {
      phase,
      index: reading.index,
      offset: reading.media?.audio.currentTime ?? reading.offset,
      message,
    },
  });
}

function releaseMedia(reading) {
  const media = reading.media;
  reading.media = null;
  if (!media) return;
  clearTimeout(media.prefetchTimer);
  media.audio.pause();
  media.audio.removeAttribute("src");
  media.audio.load();
  URL.revokeObjectURL(media.url);
}

function reset(reading) {
  reading.generation++;
  reading.next = null;
  voice.discardWaiting();
  releaseMedia(reading);
}

function prepare(reading, index) {
  const voiceId = reading.preferences.voice;
  const key = `${voiceId}:${index}`;
  const cached = reading.recentAudio.get(key);
  if (cached) return Promise.resolve(cached);
  return voice.synthesize(reading.sentences[index], voiceId).then((wav) => {
    if (wav && session === reading) {
      reading.recentAudio.set(key, wav);
      if (reading.recentAudio.size > 6) reading.recentAudio.delete(reading.recentAudio.keys().next().value);
    }
    return wav;
  });
}

function prefetch(reading, media) {
  const index = reading.index + 1;
  if (index >= reading.sentences.length || reading.next) return;
  clearTimeout(media.prefetchTimer);
  // Give a quick pause or seek priority over starting another inference.
  media.prefetchTimer = setTimeout(() => {
    if (reading.media === media && reading.phase === "playing") {
      reading.next = { index, wav: prepare(reading, index).catch(() => null) };
    }
  }, 180);
}

function fail(reading, error) {
  console.error("Easy Reader playback", error);
  reading.offset = reading.media?.audio.currentTime ?? reading.offset;
  reset(reading);
  const message = error.name === "NotAllowedError" ? "Chrome blocked playback. Press Play to retry." : undefined;
  state(reading, "error", message);
}

function play(reading) {
  const media = reading.media;
  if (!media) return;
  media.audio.play().catch((error) => {
    if (reading.media === media && reading.phase !== "paused") fail(reading, error);
  });
}

function attachMedia(reading, wav) {
  const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
  const audio = new Audio(url);
  const media = { audio, url };
  reading.media = media;
  audio.preload = "auto";
  audio.preservesPitch = true;
  audio.playbackRate = reading.preferences.rate;

  audio.addEventListener("loadedmetadata", () => {
    if (reading.media === media && reading.offset > 0 && Number.isFinite(audio.duration)) {
      audio.currentTime = Math.min(reading.offset, Math.max(0, audio.duration - 0.05));
    }
  }, { once: true });
  audio.addEventListener("playing", () => {
    if (reading.media !== media || reading.phase === "paused") return;
    state(reading, "playing");
    prefetch(reading, media);
  });
  audio.addEventListener("ended", () => {
    if (reading.media !== media) return;
    const next = reading.index + 1;
    if (next < reading.sentences.length) {
      void moveTo(reading, next);
    } else {
      reset(reading);
      state(reading, "done");
    }
  }, { once: true });
  audio.addEventListener("error", () => {
    if (reading.media === media) fail(reading, new Error(audio.error?.message || "Audio failed to load."));
  }, { once: true });

  if (reading.phase !== "paused") play(reading);
}

async function moveTo(reading, index, { offset = 0, paused = false } = {}) {
  const ready = reading.next?.index === index ? reading.next.wav : null;
  if (ready) {
    reading.next = null;
    releaseMedia(reading);
  } else {
    reset(reading);
  }
  const generation = ++reading.generation;
  reading.index = index;
  reading.offset = offset;
  state(reading, paused ? "paused" : voice.ready ? "buffering" : "loading");

  const isCurrent = () => session === reading && reading.generation === generation;
  try {
    let wav = ready ? await ready : await prepare(reading, index);
    if (ready && !wav && isCurrent()) wav = await prepare(reading, index);
    if (wav && isCurrent()) attachMedia(reading, wav);
  } catch (error) {
    if (isCurrent()) fail(reading, error);
  }
}

function end() {
  if (session) {
    reset(session);
    session = null;
  }
  setIdle(true);
}

function handle(message) {
  if (message.type === "can-release") {
    return { ok: true, close: message.token === idleToken };
  }
  if (message.type === "start") {
    end();
    session = {
      id: message.id,
      sentences: message.sentences,
      preferences: preferences(message.preferences),
      generation: 0,
      media: null,
      next: null,
      recentAudio: new Map(),
    };
    void moveTo(session, message.index, { offset: message.offset });
    return { ok: true };
  }

  if (!session || session.id !== message.id) return { ok: false, missing: true };
  switch (message.type) {
    case "pause":
      if (["playing", "loading", "buffering"].includes(session.phase)) {
        session.media?.audio.pause();
        state(session, "paused");
      }
      break;
    case "resume":
      if (session.phase === "paused") {
        state(session, voice.ready ? "buffering" : "loading");
        play(session);
      }
      break;
    case "seek":
      if (session.sentences[message.index]) void moveTo(session, message.index);
      break;
    case "preferences": {
      const before = session.preferences;
      session.preferences = preferences(message.preferences);
      if (session.media) session.media.audio.playbackRate = session.preferences.rate;
      if (before.voice !== session.preferences.voice
        && ["playing", "loading", "buffering", "paused"].includes(session.phase)) {
        void moveTo(session, session.index, { paused: session.phase === "paused" });
      }
      break;
    }
    case "stop":
      reset(session);
      session.index = 0;
      session.offset = 0;
      state(session, "stopped");
      break;
    case "end":
      end();
      break;
  }
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.to !== "player" || sender.url !== chrome.runtime.getURL("background.js")) return;
  reply(handle(message));
});
