import { NO_ANSWER_TEXT } from './promptBuilder.js';

export const SNIPPET_MAX_LENGTH = 300;

// A bracket group of one or more labels: [S1], [S1, S3], [s2; S4]
const LABEL_GROUP = /\s*\[\s*S\d+(?:\s*[,;]\s*S\d+)*\s*\]/gi;
const LABEL = /S(\d+)/gi;

/** The start of a chunk as a short, single-line preview, cut at a word boundary. */
export function makeSnippet(content, maxLength = SNIPPET_MAX_LENGTH) {
  const text = content.replace(/\s+/g, ' ').trim();
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

function toSource(match) {
  return {
    itemId: match.itemId,
    title: match.title,
    chunkId: match.chunkId,
    snippet: makeSnippet(match.content),
    similarity: Math.round(match.similarity * 10_000) / 10_000,
  };
}

/**
 * Maps the model's [S#] labels to the retrieved chunks. Deterministic.
 *
 * - [S#] refers to matches[# - 1] (the prompt's numbering).
 * - Cited sources are numbered in order of first mention and the answer text is
 *   rewritten to [1], [2], ...: `[n]` in the answer is `sources[n - 1]`.
 * - Labels that match no retrieved chunk are removed, so every citation in the
 *   answer points to a real chunk and item.
 * - If the answer cites nothing: no sources for the "no answer" reply, otherwise
 *   all retrieved chunks (the answer was generated from exactly these).
 *
 * @param {string} answer raw LLM answer
 * @param {object[]} matches retrieved chunks in rank order
 * @returns {{ answer: string, sources: { itemId, title, chunkId, snippet, similarity }[] }}
 */
export function buildCitedAnswer(answer, matches) {
  const citedIndexes = []; // match indexes in order of first mention

  const rewritten = answer.replace(LABEL_GROUP, (group) => {
    const leadingSpace = group.match(/^\s*/)[0];
    const numbers = [];
    for (const [, digits] of group.matchAll(LABEL)) {
      const index = Number(digits) - 1;
      if (index < 0 || index >= matches.length) continue; // invented label
      if (!citedIndexes.includes(index)) citedIndexes.push(index);
      const number = citedIndexes.indexOf(index) + 1;
      if (!numbers.includes(number)) numbers.push(number);
    }
    return numbers.length > 0 ? `${leadingSpace}[${numbers.join(', ')}]` : '';
  });
  const text = rewritten.trim();

  if (citedIndexes.length > 0) {
    return { answer: text, sources: citedIndexes.map((index) => toSource(matches[index])) };
  }
  if (text === NO_ANSWER_TEXT) return { answer: text, sources: [] };
  return { answer: text, sources: matches.map(toSource) };
}
