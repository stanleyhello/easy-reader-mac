import { DEFAULT_PREFERENCES, MAX_RATE, MIN_RATE, VOICES } from "./protocol.js";

const playerCSS = `
  :host { color-scheme: light dark; color: CanvasText; font: 14px/1.4 system-ui, sans-serif; }
  :host([floating]) {
    all: initial; color-scheme: light dark; color: CanvasText; font: 14px/1.4 system-ui, sans-serif;
    display: block !important; position: fixed !important; z-index: 2147483647 !important;
    inset: auto max(14px, env(safe-area-inset-right)) max(14px, env(safe-area-inset-bottom)) auto !important;
    width: min(328px, calc(100vw - 28px)) !important;
  }
  *, *::before, *::after { box-sizing: border-box; }
  section { min-width: 0; padding: 12px; background: Canvas; color: CanvasText; border: 1px solid GrayText; border-radius: 8px; }
  :host([floating]) section { box-shadow: 0 4px 20px rgb(0 0 0 / 24%); }
  header, .controls, .settings { display: flex; align-items: center; gap: 8px; }
  header { justify-content: space-between; }
  strong { font-size: 14px; }
  .status { min-height: 20px; margin: 4px 0 8px; overflow-wrap: anywhere; }
  .settings { margin-top: 9px; flex-wrap: wrap; gap: 7px 10px; }
  .settings label { display: flex; align-items: center; gap: 5px; white-space: nowrap; }
  input, select, button { font: inherit; }
  button, select { color: CanvasText; background: Canvas; border: 1px solid GrayText; border-radius: 4px; padding: 4px 8px; }
  button { cursor: pointer; }
  button:disabled { opacity: .55; cursor: default; }
  button:not(:disabled):hover { background: ButtonFace; }
  button[data-play]:not(:disabled) { color: HighlightText; background: Highlight; border-color: Highlight; min-width: 58px; }
  button[data-close] { background: transparent; border-color: transparent; font-size: 18px; line-height: 1; padding: 2px 4px; }
  input { width: 70px; accent-color: Highlight; margin: 0; }
  output { min-width: 4ch; font-variant-numeric: tabular-nums; }
  [hidden] { display: none !important; }
`;

const statuses = {
  idle: "",
  loading: "Loading voice…",
  buffering: "Preparing sentence…",
  playing: "Reading",
  paused: "Paused",
  stopped: "Stopped",
  done: "Finished",
  interrupted: "Stopped",
  error: "Playback stopped. Press Play to try again.",
};

export function createPlayer({ floating = false, onToggle, onStop, onChange, onClose, onOpenReader }) {
  const element = document.createElement("easy-reader-player");
  if (floating) element.setAttribute("floating", "");
  const shadow = element.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(playerCSS);
  shadow.adoptedStyleSheets = [sheet];
  shadow.innerHTML = `
    <section aria-label="Easy Reader playback">
      <header ${floating || onClose ? "" : "hidden"}>
        <strong>Easy Reader</strong>
        <button type="button" aria-label="Close reader" data-close ${onClose ? "" : "hidden"}>×</button>
      </header>
      <p class="status" role="status"></p>
      <div class="controls">
        <button type="button" data-play>Play</button>
        <button type="button" data-stop>Stop</button>
        <button type="button" data-local hidden>Open PDF or Paste Text</button>
      </div>
      <div class="settings">
        <label>Voice <select aria-label="Voice"></select></label>
        <label>Speed <input aria-label="Playback speed" type="range" step="0.05"><output></output></label>
      </div>
    </section>`;
  const status = shadow.querySelector(".status");
  const play = shadow.querySelector("[data-play]");
  const stop = shadow.querySelector("[data-stop]");
  const close = shadow.querySelector("[data-close]");
  const local = shadow.querySelector("[data-local]");
  const voice = shadow.querySelector("select");
  const speed = shadow.querySelector("input");
  const speedLabel = shadow.querySelector("output");

  for (const [id, name] of Object.entries(VOICES)) voice.add(new Option(name, id));
  speed.min = MIN_RATE;
  speed.max = MAX_RATE;

  function setPreferences({ voice: voiceId, rate }) {
    voice.value = voiceId;
    speed.value = rate;
    speedLabel.value = `${rate}×`;
    speed.setAttribute("aria-valuetext", `${rate} times`);
  }

  function setState({ phase, message = statuses[phase], canPlay }) {
    const running = ["loading", "buffering", "playing"].includes(phase);
    element.dataset.phase = phase;
    if (status.textContent !== message) status.textContent = message;
    play.textContent = running ? "Pause" : "Play";
    play.disabled = !canPlay;
    stop.disabled = !running && phase !== "paused";
    local.hidden = canPlay || !onOpenReader;
    play.hidden = !canPlay && Boolean(onOpenReader);
    stop.hidden = play.hidden;
    shadow.querySelector(".settings").hidden = play.hidden;
  }

  play.addEventListener("click", onToggle);
  stop.addEventListener("click", onStop);
  if (onClose) close.addEventListener("click", onClose);
  if (onOpenReader) local.addEventListener("click", onOpenReader);
  voice.addEventListener("change", () => onChange({ voice: voice.value, rate: Number(speed.value) }));
  speed.addEventListener("input", () => {
    const rate = Number(speed.value);
    setPreferences({ voice: voice.value, rate });
    onChange({ voice: voice.value, rate });
  });
  setPreferences(DEFAULT_PREFERENCES);
  setState({ phase: "idle", canPlay: false });

  return { element, setState, setPreferences };
}
