import { Readability } from "@mozilla/readability";
import { collectSentences, isVisible } from "./ranges.js";

const marker = "data-easy-reader-original-block";
const blockSelector = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,dt,dd,td,th,[role='paragraph']";
const excluded = "nav,aside,form,footer,[role='navigation'],[role='complementary'],[role='contentinfo'],[inert]";
const mainSelector = "article,main,[role='main']";

function readableBlock(element) {
  return !element.closest(excluded) && isVisible(element) && element.textContent.trim().length > 0;
}

function normalize(text) {
  return text?.trim().replace(/\s+/gu, " ").toLowerCase();
}

function mainBlocks(originals) {
  const container = Array.from(document.querySelectorAll(mainSelector))
    .filter(readableBlock)
    .sort((a, b) => b.textContent.length - a.textContent.length)[0];
  if (!container) return [];
  const nested = originals.filter((block) => container.contains(block) && readableBlock(block));
  return nested.length ? nested : [container];
}

export function articleSentences() {
  const originals = Array.from(document.querySelectorAll(blockSelector));
  const copy = document.cloneNode(true);
  copy.querySelectorAll(blockSelector).forEach((node, index) => node.setAttribute(marker, index));
  const article = new Readability(copy, {
    serializer: (node) => node,
    charThreshold: 100,
    maxElemsToParse: 60_000,
  }).parse();

  let blocks = article?.content
    ? Array.from(article.content.querySelectorAll(`[${marker}]`), (node) =>
      originals[Number(node.getAttribute(marker))]).filter((node) => node && readableBlock(node))
    : [];
  if (blocks.length) {
    const title = normalize(article.title);
    const heading = originals.find((block) => block.localName === "h1" && !blocks.includes(block)
      && normalize(block.textContent) === title && readableBlock(block)
      && Boolean(block.compareDocumentPosition(blocks[0]) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (heading) blocks.unshift(heading);
  } else {
    blocks = mainBlocks(originals);
  }
  return collectSentences(Array.from(new Set(blocks)));
}
