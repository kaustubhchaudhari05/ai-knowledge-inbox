import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { openDatabase } from '../../src/config/database.js';
import { silentLogger } from '../../src/utils/logger.js';

export function testConfig(overrides = {}) {
  return loadConfig({ AI_PROVIDER: 'fake', DATABASE_PATH: ':memory:', ...overrides });
}

/**
 * Starts the app on a random port with a fresh in-memory database.
 * Call close() when done; it also closes the database.
 */
export async function startTestServer({ config = testConfig(), logger = silentLogger, db = openDatabase(':memory:') } = {}) {
  const app = createApp({ config, logger, db });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    db,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          if (db.isOpen) db.close();
          resolve();
        });
      }),
  };
}
