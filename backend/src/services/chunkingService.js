/**
 * Splits text into overlapping chunks for embedding.
 *
 * Sizes are measured in estimated tokens (~4 characters per token for English).
 * A real tokenizer would be model-specific (OpenAI and Gemini count differently)
 * and add a large dependency; the estimate stays far below the embedding model's
 * input limit even for scripts where it under-counts.
 */
export const CHUNKING_DEFAULTS = Object.freeze({
  chunkSizeTokens: 500,
  overlapTokens: 100,
  charsPerToken: 4,
});

export function estimateTokens(text, charsPerToken = CHUNKING_DEFAULTS.charsPerToken) {
  return Math.ceil(text.length / charsPerToken);
}

// A unit is the smallest piece the packer moves around: a paragraph, or a
// sentence / word group of an oversized paragraph. `separator` is the text that
// joins it to the previous unit ("\n\n" between paragraphs, " " or "\n" inside one).
function unit(text, separator) {
  return { text, separator };
}

/** Joins units into chunk text; the first unit's separator is dropped. */
function joinUnits(units) {
  return units.map((u, index) => (index === 0 ? u.text : u.separator + u.text)).join('');
}

/** Splits text that has no usable sentence boundary into word groups of at most maxChars. */
function splitByWords(text, maxChars) {
  const pieces = [];
  let current = '';
  for (let word of text.split(/\s+/).filter(Boolean)) {
    // A single "word" longer than a chunk (e.g. a huge URL) is cut into slices.
    while (word.length > maxChars) {
      if (current) pieces.push(current);
      current = '';
      pieces.push(word.slice(0, maxChars));
      word = word.slice(maxChars);
    }
    if (!word) continue;
    if (current && current.length + 1 + word.length > maxChars) {
      pieces.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

/** Splits an oversized paragraph at sentence ends and line breaks, then by words if needed. */
function splitParagraph(paragraph, maxChars) {
  // The capture group keeps the separators: [sentence, sep, sentence, sep, ...]
  const parts = paragraph.split(/((?<=[.!?])\s+|\s*\n\s*)/);
  const units = [];
  for (let i = 0; i < parts.length; i += 2) {
    const sentence = parts[i].trim();
    if (!sentence) continue;
    const separator = i === 0 ? '\n\n' : parts[i - 1].includes('\n') ? '\n' : ' ';
    const pieces = sentence.length <= maxChars ? [sentence] : splitByWords(sentence, maxChars);
    pieces.forEach((piece, pieceIndex) => units.push(unit(piece, pieceIndex === 0 ? separator : ' ')));
  }
  return units;
}

function splitIntoUnits(text, maxChars) {
  const units = [];
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n[^\S\n]*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxChars) {
      units.push(unit(paragraph, '\n\n'));
    } else {
      units.push(...splitParagraph(paragraph, maxChars));
    }
  }
  return units;
}

/** The last words of `text` that fit in `budget` characters ('' if none fit). */
function lastWords(text, budget) {
  const words = text.split(/\s+/);
  let tail = '';
  for (let i = words.length - 1; i >= 0; i -= 1) {
    const candidate = tail ? `${words[i]} ${tail}` : words[i];
    if (candidate.length > budget) break;
    tail = candidate;
  }
  return tail;
}

/**
 * The tail of a chunk to repeat at the start of the next one: as many whole
 * trailing units as fit in overlapChars, topped up with the last words of the
 * unit before them, so the overlap stays close to overlapChars.
 */
function overlapTail(units, overlapChars) {
  if (overlapChars <= 0 || units.length === 0) return [];

  const tail = [];
  let i = units.length - 1;
  for (; i >= 0; i -= 1) {
    if (joinUnits([units[i], ...tail]).length > overlapChars) break;
    tail.unshift(units[i]);
  }

  if (i >= 0) {
    // Room left after the whole units, including the separator that joins them.
    const used = tail.length > 0 ? joinUnits(tail).length + tail[0].separator.length : 0;
    const partial = lastWords(units[i].text, overlapChars - used);
    if (partial) tail.unshift(unit(partial, units[i].separator));
  }
  return tail;
}

/**
 * Splits text into ordered, non-empty chunks of at most ~chunkSizeTokens,
 * each starting with ~overlapTokens of the previous chunk. Paragraph
 * boundaries are kept where possible.
 *
 * @returns {{ chunkIndex: number, content: string }[]}
 */
export function chunkText(text, options = {}) {
  const { chunkSizeTokens, overlapTokens, charsPerToken } = { ...CHUNKING_DEFAULTS, ...options };
  if (!(chunkSizeTokens > 0) || !(overlapTokens >= 0) || overlapTokens >= chunkSizeTokens) {
    throw new RangeError('chunkSizeTokens must be > 0 and overlapTokens must be between 0 and chunkSizeTokens');
  }
  const maxChars = chunkSizeTokens * charsPerToken;
  const overlapChars = overlapTokens * charsPerToken;

  const contents = [];
  let current = [];

  for (const next of splitIntoUnits(text ?? '', maxChars)) {
    if (current.length > 0 && joinUnits([...current, next]).length > maxChars) {
      contents.push(joinUnits(current));
      current = overlapTail(current, overlapChars);
      // Keep less overlap rather than exceed the chunk size.
      while (current.length > 0 && joinUnits([...current, next]).length > maxChars) current.shift();
    }
    current.push(next);
  }
  if (current.length > 0) contents.push(joinUnits(current));

  return contents.map((content, chunkIndex) => ({ chunkIndex, content }));
}
