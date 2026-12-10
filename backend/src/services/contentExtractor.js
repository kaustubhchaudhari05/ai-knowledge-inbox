import { parse, NodeType } from 'node-html-parser';

export const EXTRACTION_LIMITS = Object.freeze({
  titleMaxLength: 200,
  // Articles shorter than this are probably teasers; fall back to the whole body.
  minArticleLength: 200,
});

// Elements whose content is never readable article text. Scripts are only
// parsed as text and removed; nothing from the page is ever executed.
const REMOVED_SELECTOR = [
  'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed',
  'nav', 'header', 'footer', 'aside', 'form', 'button', 'select', 'input', 'textarea',
].join(', ');

const BLOCK_ELEMENTS = new Set([
  'address', 'article', 'blockquote', 'body', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section', 'summary',
  'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul',
]);

function collapseWhitespace(text) {
  return text.replace(/\s+/g, ' ').trim();
}

/** Collapses spaces within lines and keeps paragraphs separated by one blank line. */
export function normaliseText(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split('\n')
        .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
        .filter(Boolean)
        .join('\n'),
    )
    .filter(Boolean)
    .join('\n\n');
}

function collectText(node, parts) {
  if (node.nodeType === NodeType.TEXT_NODE) {
    // Entities decoded; source line breaks are plain whitespace in HTML (only <br> breaks lines).
    parts.push(node.text.replace(/\s+/g, ' '));
    return;
  }
  if (node.nodeType !== NodeType.ELEMENT_NODE) return; // comments etc.

  const tag = node.rawTagName?.toLowerCase();
  if (tag === 'br') {
    parts.push('\n');
    return;
  }
  const isBlock = BLOCK_ELEMENTS.has(tag);
  if (isBlock) parts.push('\n\n');
  for (const child of node.childNodes) collectText(child, parts);
  if (isBlock) parts.push('\n\n');
}

function textOf(node) {
  const parts = [];
  collectText(node, parts);
  return normaliseText(parts.join(''));
}

function truncateTitle(title) {
  const max = EXTRACTION_LIMITS.titleMaxLength;
  return title.length <= max ? title : `${title.slice(0, max - 1).trimEnd()}…`;
}

/** Fallback title: host name plus the last path segment, e.g. "example.com/rag-intro". */
function titleFromUrl(pageUrl) {
  const url = new URL(pageUrl);
  const lastSegment = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '');
  return lastSegment ? `${url.hostname}/${lastSegment}` : url.hostname;
}

function extractTitle(root, pageUrl) {
  const candidates = [
    root.querySelector('meta[property="og:title"]')?.getAttribute('content'),
    root.querySelector('title')?.text,
    root.querySelector('h1')?.text,
  ];
  const title = candidates.map((value) => collapseWhitespace(value ?? '')).find(Boolean);
  return truncateTitle(title ?? titleFromUrl(pageUrl));
}

/**
 * Extracts { title, text, requiresJavaScript } from an HTML document. Tolerates malformed HTML.
 * requiresJavaScript: no readable text, but the page has scripts — typically a single-page app
 * whose content is rendered in the browser (scripts are never run here).
 */
export function extractFromHtml(html, pageUrl) {
  const root = parse(html, { comment: false });
  const title = extractTitle(root, pageUrl);
  const hasScripts = root.querySelector('script') !== null;

  for (const element of root.querySelectorAll(REMOVED_SELECTOR)) element.remove();
  // The title is extracted separately, so its text must not appear in the content
  // (it would for pages without <body>). An unclosed <title> is parsed as raw text
  // holding the rest of the page, so it is only removed when it was closed.
  if (/<\/title\s*>/i.test(html)) {
    for (const titleElement of root.querySelectorAll('title')) titleElement.remove();
  }

  const body = root.querySelector('body') ?? root;
  const main = root.querySelector('article') ?? root.querySelector('main') ?? root.querySelector('[role="main"]');
  const mainText = main ? textOf(main) : '';
  const text = mainText.length >= EXTRACTION_LIMITS.minArticleLength ? mainText : textOf(body);

  return { title, text, requiresJavaScript: text === '' && hasScripts };
}

/** Extracts { title, text, requiresJavaScript } from a fetched page ({ body, contentType, finalUrl }). */
export function extractPageContent({ body, contentType, finalUrl }) {
  if (contentType === 'text/plain') {
    return { title: truncateTitle(titleFromUrl(finalUrl)), text: normaliseText(body), requiresJavaScript: false };
  }
  return extractFromHtml(body, finalUrl);
}
