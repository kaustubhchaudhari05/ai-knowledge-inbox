# AI Knowledge Inbox

Save notes and web pages, then ask questions about them in plain language. Answers are generated with
Retrieval-Augmented Generation (RAG): the app finds the most relevant passages in your saved content and
asks an LLM to answer **only from those passages**, with numbered citations that link back to the source
and the exact snippet used.

- **Save notes** (title + text) and **URLs** (the page is fetched and its readable text extracted on the server).
- **Browse and delete** saved items; deleting removes the item's chunks and embeddings too.
- **Ask questions** and get a grounded answer with citations `[1]`, `[2]`… and the matching snippets.
- Says so explicitly when nothing is saved, nothing relevant is found, or the content does not contain the answer.

Stack: React 19 + Vite · Node.js + Express 5 · SQLite (`node:sqlite`) · any OpenAI-compatible AI API
(default: Google Gemini free tier).

---

## Contents

1. [Quick start](#quick-start)
2. [Configuration](#configuration)
3. [Running the tests](#running-the-tests)
4. [Architecture](#architecture)
5. [API reference](#api-reference)
6. [Data model](#data-model)
7. [Security](#security)
8. [Logging](#logging)
9. [Design decisions and trade-offs](#design-decisions-and-trade-offs)
10. [Limitations and future improvements](#limitations-and-future-improvements)
11. [Project structure](#project-structure)

---

## Quick start

### Prerequisites

- **Node.js 22.5 or newer** (uses the built-in `node:sqlite` module; developed on Node 24).
- A **Google Gemini API key** (free): <https://aistudio.google.com/apikey>.
  Optional — the app also runs without a key using a built-in fake AI (see [Running without an API key](#running-without-an-api-key)).

No database server and no native build step are needed: SQLite is part of Node.

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
```

Edit `backend/.env` and set your key:

```ini
AI_API_KEY=your-gemini-key
```

Start the API on <http://localhost:3001>:

```bash
npm start        # or: npm run dev   (restarts on file changes)
```

Check it: <http://localhost:3001/api/health> → `{"status":"ok","database":"connected"}`.
The database file is created automatically at `backend/data/knowledge.db`.

### 2. Frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev      # http://localhost:5173
```

If port 5173 is taken, use another one: `npm run dev -- --port 5174`.
In development the browser only talks to Vite, which forwards `/api` to the backend
(`API_PROXY_TARGET`, default `http://localhost:3001`), so no CORS setup is needed for local use.

### Running without an API key

Set these in `backend/.env`:

```ini
AI_PROVIDER=fake
SIMILARITY_THRESHOLD=0
```

The fake AI returns deterministic word-overlap vectors and scripted answers, so the whole workflow can be
tried offline. Its similarity scores are low, hence the threshold of 0. Items saved with the fake provider
are not searchable after switching to a real model (vectors of different models are never compared) — delete
and re-add them.

### Production build (frontend)

```bash
cd frontend
npm run build    # static files in frontend/dist
```

Serve `dist/` from any static host and route `/api` to the backend, or set `CORS_ORIGIN` to the frontend's
origin if it calls the backend directly.

---

## Configuration

All backend settings come from environment variables (`backend/.env`, see `backend/.env.example`).
They are validated at startup; every problem is reported at once and the server refuses to start.

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | API port. |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated list of allowed browser origins. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` or `silent`. |
| `DATABASE_PATH` | `./data/knowledge.db` | SQLite file, relative to `backend/`. `:memory:` for a throwaway database. |
| `AI_PROVIDER` | `openai-compatible` | `openai-compatible` (real API, needs a key) or `fake` (offline). |
| `AI_API_KEY` | — | Provider API key. Only ever used by the backend. |
| `AI_BASE_URL` | Gemini endpoint | `https://generativelanguage.googleapis.com/v1beta/openai/`. Leave empty for OpenAI. |
| `EMBEDDING_MODEL` | `gemini-embedding-001` | Model used for chunks **and** questions. |
| `CHAT_MODEL` | `gemini-3.5-flash-lite` | Model that writes the answers. |
| `TOP_K` | `5` | Maximum number of chunks given to the LLM. |
| `SIMILARITY_THRESHOLD` | `0.5` | Minimum cosine similarity for a chunk to be used (0–1). |

**Switching provider** needs only `.env` changes. For OpenAI: empty `AI_BASE_URL`,
`EMBEDDING_MODEL=text-embedding-3-small`, an OpenAI chat model, and re-tune `SIMILARITY_THRESHOLD`.

**About the threshold:** scores depend on the embedding model. Measured with `gemini-embedding-001`, related
questions scored 0.58–0.75 and unrelated ones 0.43–0.53, so 0.5 filters most noise before any LLM call
(saving free-tier quota) while keeping a margin for relevant content. Anything borderline that passes is
still answered with "I couldn't find the answer in your saved content." by the LLM.

**Free-tier notes:** Gemini's free tier is rate-limited (the app reports this as a clear "rate limit" error)
and Google may use free-tier data to improve its products — don't save sensitive content.

---

## Running the tests

```bash
cd backend && npm test      # 228 tests (node:test)
cd frontend && npm test     # 49 tests (Vitest + Testing Library)
```

Tests never touch the network or your data:

- The backend tests start the real Express app on a random port with an **in-memory database**, a **fake AI
  client** (deterministic vectors, scripted answers) and a **fake URL fetcher**. The real AI client is tested
  against a local mock server; the real URL fetcher's SSRF protection is tested against local addresses only.
- The frontend tests mock the API service layer; they never call the backend.

What is covered: note and URL ingestion, validation, chunking, embeddings and their persistence, cosine
similarity, ranking, prompt building, citation mapping, all endpoints (including an API contract test that
checks every response's exact fields and the error format), an end-to-end RAG workflow, SSRF protection,
error handling (AI failures, database unavailable) and logging. Frontend: adding notes and URLs, the saved
items list, asking questions, answers with citations, loading and error states.

---

## Architecture

```
 Browser (React)                     Backend (Express)                               External
┌──────────────────┐  /api/*   ┌───────────────────────────────────────────┐
│ Add content      │──────────▶│ routes → validators → controllers         │
│ Saved knowledge  │           │                │                          │
│ Ask AI           │◀──────────│            services                       │   ┌──────────────────┐
└──────────────────┘   JSON    │  ingestion ─ urlFetcher ─ contentExtractor │──▶│ web pages        │
                               │      │     chunking ─ embedding ───────────│──▶│ AI provider      │
                               │  query ─ retrieval ─ promptBuilder ─ chat ─│──▶│ (embeddings+chat)│
                               │      └── citations                        │   └──────────────────┘
                               │                │                          │
                               │          repositories                     │
                               │                │                          │
                               │      SQLite (items, chunks, embeddings)   │
                               └───────────────────────────────────────────┘
```

Layers follow a strict direction: **routes** (endpoints + validation middleware) → **controllers** (HTTP
only) → **services** (all business logic) → **repositories** (SQL only). Dependencies are passed in as
factories (`createApp({ config, logger, db, aiClient, urlFetcher })`), which is what lets the tests swap in
the fake AI client, a fake fetcher and an in-memory database.

### Ingestion pipeline (`POST /api/ingest`)

1. **Validate** the request (types, lengths, URL syntax).
2. **For URLs:** fetch the page on the server (SSRF-safe, see [Security](#security)), then extract readable
   text with `node-html-parser`: scripts, styles, navigation, headers, footers and forms are removed;
   `<article>`/`<main>` is preferred when it has enough text; block elements become paragraphs. The title
   comes from `og:title`, `<title>`, `<h1>` or the URL. Text over 100,000 characters is truncated at a
   paragraph break.
3. **Chunk** the text: ~500 tokens per chunk with ~100 tokens of overlap (≈4 characters per token), split at
   paragraph boundaries where possible, then sentences, then words. Chunks are never empty, never over the
   limit, ordered, and together cover all of the text.
4. **Embed** all chunks with the embedding model (batched, up to 100 per request).
5. **Save** the item, its chunks and their vectors in **one transaction**.

All slow or failure-prone work (fetching, AI calls) happens **before** the transaction, so a failure — e.g.
the AI provider being rate-limited — saves nothing and never leaves an item without embeddings.

### Question answering (`POST /api/query`)

1. **Embed** the question with the same model as the chunks.
2. **Load** the stored vectors of that model only (vectors from different models are not comparable).
3. **Rank** by cosine similarity, keep those ≥ `SIMILARITY_THRESHOLD`, take the top `TOP_K`.
4. **Prompt** the LLM with the chunks labelled `[S1]`…`[Sn]` in rank order and strict instructions: answer only
   from the sources, cite them, never invent, and reply with a fixed sentence if the answer is not there.
   Source text is marked as data, not instructions.
5. **Map citations** deterministically: `[S#]` labels in the answer are matched to the retrieved chunks,
   numbered `[1]`, `[2]`… in order of first mention, and unknown labels are removed. Each source carries its
   item id, title, chunk id, a snippet and the similarity score — every citation points to a real chunk of a
   real saved item.

Shortcuts that save time and quota: **nothing saved** → fixed answer without any AI call; **nothing above the
threshold** → fixed answer without an LLM call.

The LLM is used only to write the answer. Chunking, similarity, ranking and citation mapping are plain,
deterministic, tested code.

### Frontend

A single page with three sections — **Add content**, **Saved knowledge**, **Ask AI** — built from small
function components. API calls live in `src/services/` (one module per resource, on a shared Axios client that
turns every failure into a readable message); state lives in hooks (`useIngest`, `useItems`, `useAskQuestion`).
Citations in the answer link to their source card; sources of an item deleted after the answer are marked
"deleted". Plain CSS with light and dark themes; two columns on wide screens, one on small screens.

---

## API reference

All endpoints are under `/api`, accept and return JSON, and return an `X-Request-Id` header.

| Method | Path | Success | Description |
|---|---|---|---|
| `GET` | `/api/health` | `200` | `{"status":"ok","database":"connected"}`; `503` if the database is unreachable. |
| `POST` | `/api/ingest` | `201` | Save a note or URL; returns the created item. |
| `GET` | `/api/items` | `200` | All items, newest first: `[{ id, title, sourceType, sourceUrl, createdAt }]` (no content, no vectors). |
| `GET` | `/api/items/:id` | `200` | One item: `{ id, title, sourceType, sourceUrl, content, createdAt, chunkCount }`. |
| `DELETE` | `/api/items/:id` | `204` | Delete an item with its chunks and embeddings. |
| `POST` | `/api/query` | `200` | Ask a question; returns `{ answer, sources }`. |

### Examples

```http
POST /api/ingest
{ "sourceType": "note", "title": "Learning RAG", "content": "RAG combines retrieval and generation..." }

POST /api/ingest
{ "sourceType": "url", "url": "https://example.com/article" }
```

```json
201 Created
{ "id": 1, "title": "Learning RAG", "sourceType": "note", "sourceUrl": null,
  "content": "RAG combines retrieval and generation...", "createdAt": "2026-12-09T10:00:00.000Z", "chunkCount": 1 }
```

```http
POST /api/query
{ "question": "What is RAG?" }
```

```json
200 OK
{
  "answer": "RAG combines retrieval with generation [1].",
  "sources": [
    { "itemId": 1, "title": "Learning RAG", "chunkId": 3,
      "snippet": "RAG combines retrieval and generation...", "similarity": 0.7502 }
  ]
}
```

`[n]` in the answer refers to `sources[n-1]`. When nothing is saved or nothing relevant is found, the answer is
a fixed sentence and `sources` is empty.

### Errors

Every error has the same shape, and `requestId` matches the `X-Request-Id` header:

```json
{ "error": { "code": "EMPTY_CONTENT", "message": "title must not be empty", "details": { "field": "title" } },
  "requestId": "216449aa-22ee-4743-bcaa-1ee547f6e4ec" }
```

| Status | Codes | When |
|---|---|---|
| `400` | `VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_URL` | Wrong fields or types, unknown fields, too long (title > 200, URL > 2,048, question > 1,000 chars), malformed JSON, non-http(s) URL, bad item id. |
| `404` | `NOT_FOUND`, `ROUTE_NOT_FOUND` | Unknown item or endpoint. |
| `413` | `CONTENT_TOO_LARGE`, `PAYLOAD_TOO_LARGE` | Note over 100,000 characters; request body over 1 MB. |
| `422` | `EMPTY_CONTENT`, `EMPTY_QUESTION` | Blank title, content, URL or question. |
| `422` | `URL_NOT_ALLOWED`, `UNSUPPORTED_CONTENT_TYPE`, `PAGE_TOO_LARGE`, `EXTRACTION_FAILED` | Private/local address; not HTML or text; page over 5 MB; no readable text (`details.reason: "JAVASCRIPT_REQUIRED"` for pages rendered by JavaScript). |
| `429` | `AI_RATE_LIMITED` | Provider rate limit (`details.retryAfterSeconds` when known). |
| `502` | `URL_UNREACHABLE`, `URL_FETCH_FAILED`, `TOO_MANY_REDIRECTS` | The web page could not be fetched. |
| `502` | `AI_AUTH_FAILED`, `AI_REQUEST_REJECTED`, `AI_PROVIDER_ERROR`, `AI_INVALID_RESPONSE` | Bad key, rejected request (e.g. unknown model), provider error or malformed response. |
| `503` | `AI_UNAVAILABLE`, `DATABASE_UNAVAILABLE` | Provider unreachable; database closed, locked or failing. |
| `504` | `URL_TIMEOUT`, `AI_TIMEOUT` | The page (10 s) or the AI provider (30 s) took too long. |
| `500` | `INTERNAL_ERROR` | Anything unexpected — generic message, details only in the server log. |

Provider error messages and internal details are never passed to the client.

---

## Data model

```
items 1 ──── n chunks 1 ──── n embeddings
```

| Table | Columns |
|---|---|
| `items` | `id`, `title`, `content`, `source_type` (`note` / `url`), `source_url`, `created_at` |
| `chunks` | `id`, `item_id` → items, `chunk_index`, `content`, `created_at` |
| `embeddings` | `id`, `chunk_id` → chunks, `vector` (JSON array), `model` |

- Foreign keys are enforced, with `ON DELETE CASCADE`: deleting an item removes its chunks and embeddings in
  one statement.
- `UNIQUE(item_id, chunk_index)` keeps chunk order unambiguous; `UNIQUE(chunk_id, model)` prevents duplicate
  embeddings. `CHECK` constraints reject blank titles/chunks, unknown source types and URL items without a URL.
- Indexes on `items.created_at` (listing) and `embeddings.model` (retrieval loads one model's vectors).
- Timestamps are ISO-8601 UTC strings. Schema changes go through numbered migrations (`PRAGMA user_version`).
- The database runs in WAL mode with a 5 s busy timeout.

---

## Security

- **API key** stays on the backend: read from the environment, never logged, never sent to the browser, never
  committed (`.env` is git-ignored; `.env.example` has no key).
- **Input validation** on every endpoint: allowed fields only, types, length limits, 1 MB body limit.
- **SSRF protection** for URL fetching:
  - only `http`/`https`; URLs with credentials are rejected;
  - `localhost`, private, loopback, link-local, cloud-metadata (`169.254.169.254`) and reserved ranges are
    blocked, for IPv4 and IPv6 (including IPv4-mapped IPv6);
  - the check runs inside the connection's DNS lookup, so the address that was checked is the address that is
    connected to (no DNS-rebinding gap);
  - redirects are followed manually (max 5) and every hop is checked again;
  - 10 s timeout and a 5 MB limit counted after decompression.
- **Scripts from fetched pages are never executed**: pages are parsed as text only.
- **Prompt injection:** saved content is passed to the LLM as quoted, labelled data, with instructions to treat
  it as information, not as commands; citations are validated against the retrieved chunks in code.
- **CORS** allows only the configured frontend origin(s).
- **Errors** never expose stack traces, SQL or provider messages.

---

## Logging

The backend writes one JSON object per line to stdout:

```json
{"time":"…","level":"warn","message":"request completed","requestId":"2164…","method":"POST","path":"/api/ingest","durationMs":13.7,"status":422,"errorCode":"EMPTY_CONTENT"}
{"time":"…","level":"info","message":"ai request","requestId":"0bff…","operation":"embed","model":"gemini-embedding-001","inputCount":1,"dimensions":3072,"durationMs":742,"outcome":"success"}
{"time":"…","level":"info","message":"query completed","requestId":"5ef9…","outcome":"answered","matchCount":1,"sourceCount":1,"chatModel":"gemini-3.5-flash-lite","llmDurationMs":1480,"durationMs":1534}
```

Every line of a request shares its `requestId` (also returned as `X-Request-Id`), so one search shows the
request, each AI call (duration, token counts, outcome), retrieval statistics and the result. Abandoned
requests are logged as `request aborted`. **Never logged:** API keys, note text, page content, questions and
answers.

---

## Design decisions and trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| **SQLite via `node:sqlite`** | Zero setup, one file, transactions and foreign keys; built into Node, so no native module to compile. | Single writer; not for many concurrent users. |
| **Vectors as JSON + cosine similarity in JavaScript** | Simple, transparent, no extra service; fast enough for a personal knowledge base. | Every question loads all vectors of the model into memory: O(n) per query. A 3,072-dim vector is ~65 KB as JSON. |
| **OpenAI-compatible client, Gemini free tier by default** | One SDK for many providers; free to run; switching is a `.env` change. | Free-tier rate limits; free-tier data may be used by the provider. |
| **Synchronous ingestion** | The user sees success or the exact error immediately; nothing half-saved. | A slow page or AI call blocks that request (up to the timeouts). |
| **Embed before the transaction** | A failed AI call saves nothing; an item never exists without embeddings. | A failed URL must be submitted again (the page is fetched again). |
| **Character-based token estimate (≈4 chars/token)** | No model-specific tokenizer dependency; chunks stay well within the embedding model's input limit. | Chunk sizes are approximate. |
| **Similarity threshold + "no answer" sentence** | Unrelated questions are stopped before the LLM; the LLM is told to admit when the sources lack the answer. | The threshold is model-specific and must be re-tuned when the embedding model changes. |
| **Deterministic citation mapping** | The LLM only writes text; code decides which chunk each citation refers to, so citations can't point to sources that weren't retrieved. | Relies on the model using the `[S#]` labels; answers without labels list all retrieved chunks. |
| **Generic HTML extraction (no headless browser)** | Small, safe (no page scripts run), no browser binary to install. | Pages rendered by JavaScript can't be read (clear error suggesting to save the text as a note); site-specific leftovers can remain. |

---

## Limitations and future improvements

**Current limitations**

- Embeddings are loaded and compared in application memory; search slows down as the dataset grows.
- URL ingestion is synchronous.
- No authentication or multi-user support (single-user by design).
- Extraction is generic: JavaScript-rendered pages yield no text, PDFs and other documents are not supported,
  and `<pre>` formatting is not preserved.
- No conversation history: each question is answered on its own.
- Answers are shown as plain text (no Markdown rendering).
- The same content saved twice is embedded twice.

**Production improvements**

- **PostgreSQL + pgvector** (or another vector index) for approximate nearest-neighbour search at scale.
- **Asynchronous ingestion** with a queue (Redis + BullMQ) and background workers; item status in the UI.
- **Authentication, authorization and per-user data isolation.**
- **Better document parsing**: Readability-style article extraction, PDF and Office files, optional headless
  rendering in an isolated worker.
- **Hybrid search** (keyword + semantic) and **reranking** of retrieved chunks.
- **Caching** of question embeddings and answers; reuse of embeddings for identical text.
- **Smaller vectors** (e.g. Gemini's 768-dimension output) to cut storage by ~75%.
- **Monitoring and tracing** (metrics, OpenTelemetry), building on the request ids already in the logs.
- Conversation history and streaming answers.

---

## Project structure

```
backend/
  src/
    app.js                 Express app factory (dependencies injected)
    server.js              Entry point: loads .env, opens the database, starts the server
    config/                env.js (validated config), database.js, schema.js (migrations)
    routes/                index.js — all /api routes with their validators
    controllers/           HTTP in/out only: health, ingest, items, query
    services/              ingestion, urlFetcher, contentExtractor, chunking, embedding,
                           retrieval, promptBuilder, query, citation, item
      ai/                  aiClient.js (factory), openAiCompatibleClient.js, fakeAiClient.js
    repositories/          SQL for items, chunks, embeddings
    middleware/            requestLogger, errorHandler, validateBody
    validators/            ingest, query, item id, shared helpers
    utils/                 logger, errors, cosineSimilarity, networkSafety (SSRF), databaseErrors
  tests/                   node:test suites + helpers/testServer.js
  .env.example
frontend/
  src/
    App.jsx, main.jsx
    pages/HomePage.jsx     The three sections
    components/            AddContentForm, SavedItemsList, SavedItemRow, AskQuestionForm,
                           AnswerView, SourceList, StatusMessage, AppHeader, ApiStatus
    hooks/                 useIngest, useItems, useAskQuestion, useApiStatus
    services/              apiClient (Axios + error mapping), ingest, item, query, health
    utils/                 limits (mirrors backend limits), formatDate
  scripts/vitest.mjs       Test launcher
```
