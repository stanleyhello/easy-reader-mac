import assert from "node:assert/strict";
import { test } from "node:test";
import { trimSpeechPadding } from "../src/speech-audio.js";

test("shortens quiet edges and preserves internal pauses and quiet speech", () => {
  const samples = new Float32Array(1000).fill(0.0001);
  samples.fill(0.003, 250, 350);
  samples.fill(-0.2, 450, 580);

  const trimmed = trimSpeechPadding(samples, 1000);

  assert.deepEqual(trimmed, samples.subarray(200, 750));
  assert.equal(trimmed[150], samples[350]);
  assert.equal(trimmed[50], samples[250]);
});

test("leaves a silent or already short clip intact", () => {
  const silent = new Float32Array(789);
  const short = Float32Array.of(0, 0.2, -0.5, 0.2, 0);
  assert.deepEqual(trimSpeechPadding(silent, 1000), silent);
  assert.deepEqual(trimSpeechPadding(short, 1000), short);
});
