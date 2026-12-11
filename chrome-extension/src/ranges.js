import { HIGHLIGHT_NAME } from "./protocol.js";
import { sentenceOffsets } from "./text.js";

const skipped = "script,style,noscript,template,svg,button,select,input,textarea,[hidden],[aria-hidden='true']";
const interactive = "a[href],button,input,label,select,textarea,summary,audio,video,"
  + "[role='button'],[role='link'],[role='menuitem'],[role='textbox'],[role='switch'],[contenteditable]";

export function isVisible(element) {
  if (!element.isConnected || element.closest(skipped)) return false;
  if (element.checkVisibility) {
    return element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  }
  return getComputedStyle(element).visibility === "visible" && element.getClientRects().length > 0;
}

export function collectSentences(blocks) {
  const selected = new Set(blocks);
  const results = [];
  for (const block of blocks) {
    const collapseLines = ["collapse", "preserve-spaces"].includes(getComputedStyle(block).whiteSpaceCollapse);
    const chunks = [];
    let text = "";
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        if (selected.has(node) || node.matches(skipped)) return NodeFilter.FILTER_REJECT;
        if (node.localName === "br") return NodeFilter.FILTER_ACCEPT;
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_SKIP;
      },
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType !== Node.TEXT_NODE) {
        text += "\n";
        continue;
      }
      chunks.push({ node, start: text.length, end: text.length + node.length });
      text += collapseLines ? node.data.replace(/[\r\n]/gu, " ") : node.data;
    }
    for (const sentence of sentenceOffsets(text)) {
      const first = chunks.find(({ start, end }) => start <= sentence.start && sentence.start < end);
      const last = chunks.find(({ start, end }) => start < sentence.end && sentence.end <= end);
      if (!first || !last) continue;
      const range = document.createRange();
      range.setStart(first.node, sentence.start - first.start);
      range.setEnd(last.node, sentence.end - last.start);
      if (!range.collapsed) results.push({ text: sentence.text, range, block });
    }
  }
  return results.sort((left, right) => left.range.compareBoundaryPoints(Range.START_TO_START, right.range));
}

export function bindSentenceClicks(root, sentences, jump) {
  const byBlock = new Map();
  sentences.forEach(({ block, range }, index) => {
    if (!byBlock.has(block)) byBlock.set(block, []);
    byBlock.get(block).push({ range, index });
  });
  let pointer = null;
  function onPointerDown(event) {
    pointer = { x: event.clientX, y: event.clientY };
  }
  function onClick(event) {
    const { clientX: x, clientY: y, target } = event;
    const down = pointer;
    pointer = null;
    if (!down || Math.hypot(x - down.x, y - down.y) > 5 || event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !window.getSelection()?.isCollapsed
      || !(target instanceof Element) || target.closest(interactive)) return;

    const caret = document.caretPositionFromPoint(x, y);
    if (!caret) return;
    const { offsetNode: node, offset } = caret;
    let block = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    while (block && !byBlock.has(block)) block = block.parentElement;
    if (!block) return;
    const sentence = byBlock.get(block).find(({ range }) =>
      range.isPointInRange(node, offset) && Array.from(range.getClientRects()).some(
        (rect) => x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top && y <= rect.bottom,
      ));
    if (sentence) jump(sentence.index);
  }
  root.addEventListener("pointerdown", onPointerDown, true);
  root.addEventListener("click", onClick, true);
  return () => {
    root.removeEventListener("pointerdown", onPointerDown, true);
    root.removeEventListener("click", onClick, true);
  };
}

export function highlight(sentence) {
  if (sentence?.range.startContainer.isConnected && sentence.range.endContainer.isConnected) {
    CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(sentence.range));
  } else {
    CSS.highlights.delete(HIGHLIGHT_NAME);
  }
}
