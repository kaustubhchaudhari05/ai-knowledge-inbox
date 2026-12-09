/** Input limits; keep in sync with the backend validators (INGEST_LIMITS, QUERY_LIMITS). */
export const LIMITS = Object.freeze({
  titleMaxLength: 200,
  contentMaxLength: 100_000,
  urlMaxLength: 2_048,
  questionMaxLength: 1_000,
});
