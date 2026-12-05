import path from 'node:path';
import { createApp } from './app.js';
import { loadConfig, describeConfig, ConfigError } from './config/env.js';
import { createLogger } from './utils/logger.js';

function loadEnvFile() {
  const envPath = path.resolve(import.meta.dirname, '..', '.env');
  try {
    process.loadEnvFile(envPath);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // No .env file is fine; real env vars still apply.
  }
}

function start() {
  loadEnvFile();

  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const logger = createLogger({ level: config.logLevel });
  const app = createApp({ config, logger });

  const server = app.listen(config.port, () => {
    logger.info('server started', { port: server.address().port, ...describeConfig(config) });
  });

  server.on('error', (err) => {
    logger.error('server failed to start', { errorName: err.name, errorMessage: err.message });
    process.exit(1);
  });

  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled promise rejection', { errorMessage: String(reason?.message ?? reason) });
  });

  const shutdown = (signal) => {
    logger.info('shutting down', { signal });
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start();
