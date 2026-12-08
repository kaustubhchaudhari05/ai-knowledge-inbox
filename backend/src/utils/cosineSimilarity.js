/**
 * Cosine similarity of two equal-length numeric vectors, in [-1, 1].
 *
 * Returns 0 when either vector has zero length (magnitude), because the angle
 * is undefined and such a vector carries no meaning to match on. The result is
 * clamped because floating-point rounding can give e.g. 1.0000000000000002.
 *
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) {
    throw new TypeError('cosineSimilarity expects two arrays');
  }
  if (a.length === 0 || a.length !== b.length) {
    throw new RangeError(`cosineSimilarity expects non-empty vectors of equal length (got ${a.length} and ${b.length})`);
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  if (normA === 0 || normB === 0) return 0;
  const similarity = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.min(1, Math.max(-1, similarity));
}
