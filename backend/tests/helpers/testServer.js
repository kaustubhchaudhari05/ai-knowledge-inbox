import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { silentLogger } from '../../src/utils/logger.js';

export function testConfig(overrides = {}) {
  return loadConfig({ AI_PROVIDER: 'fake', DATABASE_PATH: ':memory:', ...overrides });
}

/** Starts the app on a random port; call close() when done. */
export async function startTestServer({ config = testConfig(), logger = silentLogger } = {}) {
  const app = createApp({ config, logger });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
