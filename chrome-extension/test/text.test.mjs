import assert from "node:assert/strict";
import { test } from "node:test";
import { preferences } from "../src/protocol.js";
import { formatPdfText, sentenceOffsets } from "../src/text.js";

test("sentence offsets retain original whitespace and inline punctuation", () => {
  const source = " “First line.”   A sentence over\n  two lines.";
  const result = sentenceOffsets(source);
  assert.deepEqual(result.map(({ text }) => text), ["“First line.”", "A sentence over", "two lines."]);
  assert.equal(source.slice(result[0].start, result[0].end), "“First line.”");
  assert.equal(source.slice(result[2].start, result[2].end), "two lines.");
});

test("long sentences split without losing text or splitting a surrogate pair", () => {
  const words = `${"A readable phrase ".repeat(30)}comes to an end.`;
  const result = sentenceOffsets(words);
  assert.ok(result.every(({ text }) => text.length <= 220));
  assert.equal(result.map(({ text }) => text).join(" "), words);
  const emoji = `${"x".repeat(219)}🌻`;
  assert.equal(sentenceOffsets(emoji)[1].text, "🌻");
});

test("PDF runs in one line keep word spaces and wrap into the same sentence", () => {
  const run = (str, x, y, width, hasEOL = false) => ({
    str, width, hasEOL, height: 12, transform: [12, 0, 0, 12, x, y],
  });
  assert.equal(formatPdfText([
    run("Read", 0, 22, 29), run("this", 34, 22, 20, true), run("sentence.", 0, 10, 54),
  ]), "Read this sentence.");
});

test("preferences keep supported voices and playback speeds", () => {
  assert.deepEqual(preferences({ voice: "bm_fable", rate: 1.3 }), { voice: "bm_fable", rate: 1.3 });
  assert.deepEqual(preferences({ voice: "unknown", rate: 9 }), { voice: "af_heart", rate: 2 });
});
