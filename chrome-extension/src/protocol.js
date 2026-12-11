export const DEFAULT_PREFERENCES = { voice: "af_heart", rate: 1 };
export const VOICES = { af_heart: "Heart", bm_fable: "Fable" };
export const MIN_RATE = 0.75;
export const MAX_RATE = 2;
export const HIGHLIGHT_NAME = "easy-reader-current-sentence";
export const PDF_MENU = "easy-reader-open-file";

export function preferences(value = {}) {
  const voice = Object.hasOwn(VOICES, value.voice) ? value.voice : DEFAULT_PREFERENCES.voice;
  const rate = Number.isFinite(value.rate)
    ? Math.round(Math.max(MIN_RATE, Math.min(MAX_RATE, value.rate)) * 100) / 100
    : DEFAULT_PREFERENCES.rate;
  return { voice, rate };
}
