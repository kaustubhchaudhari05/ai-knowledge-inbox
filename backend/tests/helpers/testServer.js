import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { openDatabase } from '../../src/config/database.js';
import { silentLogger } from '../../src/utils/logger.js';
import { createFakeAiClient } from '../../src/services/ai/fakeAiClient.js';

export function testConfig(overrides = {}) {
  return loadConfig({ AI_PROVIDER: 'fake', DATABASE_PATH: ':memory:', ...overrides });
}

/** Default fetcher for tests: real websites must never be contacted. */
export const offlineUrlFetcher = {
  async fetchPage() {
    throw new Error('Real URL fetching is disabled in tests; pass a fake urlFetcher');
  },
};

/** A fake fetcher that returns the given page (or throws the given error). */
export function fakeUrlFetcher(pageOrError) {
  const calls = [];
  return {
    calls,
    async fetchPage(url) {
      calls.push(url);
      if (pageOrError instanceof Error) throw pageOrError;
      return { finalUrl: url, contentType: 'text/html', ...pageOrError };
    },
  };
}

/**
 * Starts the app on a random port with a fresh in-memory database.
 * Call close() when done; it also closes the database.
 */
export async function startTestServer({
  config = testConfig(),
  logger = silentLogger,
  db = openDatabase(':memory:'),
  urlFetcher = offlineUrlFetcher,
  // Tests always use the offline fake AI client unless they pass their own.
  aiClient = createFakeAiClient(),
} = {}) {
  const app = createApp({ config, logger, db, urlFetcher, aiClient });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    db,
    aiClient,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          if (db.isOpen) db.close();
          resolve();
        });
      }),
  };
}
