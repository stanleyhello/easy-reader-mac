const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
const MAX_CHARS = 220;

function splitLongSentence(text, start, end) {
  const pieces = [];
  let cursor = start;
  while (cursor < end) {
    let limit = Math.min(cursor + MAX_CHARS, end);
    if (limit < end) {
      const prefix = text.slice(cursor, limit);
      const space = prefix.search(/\s+\S*$/u);
      if (space > MAX_CHARS / 2) {
        limit = cursor + space;
      } else if (/[\uD800-\uDBFF]/.test(text[limit - 1])) {
        limit--;
      }
    }
    const piece = text.slice(cursor, limit);
    const left = piece.length - piece.trimStart().length;
    const right = piece.trimEnd().length;
    if (left < right) {
      pieces.push({
        start: cursor + left,
        end: cursor + right,
        text: piece.trim().replace(/\s+/gu, " "),
      });
    }
    cursor = limit;
  }
  return pieces;
}

export function sentenceOffsets(text) {
  return Array.from(segmenter.segment(text)).flatMap(({ index, segment }) =>
    splitLongSentence(text, index, index + segment.length));
}

export function formatPdfText(items) {
  let text = "";
  let last = null;
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    if (last && !last.hasEOL && last.str && item.str && !/\s$/u.test(last.str) && !/^\s/u.test(item.str)) {
      const gap = item.transform[4] - (last.transform[4] + last.width);
      if (Math.abs(item.transform[5] - last.transform[5]) > Math.max(last.height, 3)) {
        text += " ";
      } else if (gap > Math.max(last.height * 0.14, 1)) {
        text += " ";
      }
    }
    text += item.str;
    if (item.hasEOL) text += " ";
    last = item;
  }
  return text.trim();
}
