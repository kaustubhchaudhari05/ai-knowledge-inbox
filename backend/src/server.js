import path from 'node:path';
import { createApp } from './app.js';
import { loadConfig, describeConfig, ConfigError } from './config/env.js';
import { openDatabase } from './config/database.js';
import { createLogger } from './utils/logger.js';

const BACKEND_DIR = path.resolve(import.meta.dirname, '..');

function loadEnvFile() {
  try {
    process.loadEnvFile(path.join(BACKEND_DIR, '.env'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // No .env file is fine; real env vars still apply.
  }
}

/** Relative DATABASE_PATH values are resolved against backend/, not the current directory. */
function resolveDatabasePath(databasePath) {
  return databasePath === ':memory:' ? databasePath : path.resolve(BACKEND_DIR, databasePath);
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

  const databasePath = resolveDatabasePath(config.databasePath);
  let db;
  try {
    db = openDatabase(databasePath);
  } catch (err) {
    logger.error('database failed to open', { databasePath, errorName: err.name, errorMessage: err.message });
    process.exit(1);
  }

  const app = createApp({ config, logger, db });

  const server = app.listen(config.port, () => {
    logger.info('server started', { port: server.address().port, ...describeConfig(config), databasePath });
  });

  server.on('error', (err) => {
    logger.error('server failed to start', { errorName: err.name, errorMessage: err.message });
    db.close();
    process.exit(1);
  });

  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled promise rejection', { errorMessage: String(reason?.message ?? reason) });
  });

  const shutdown = (signal) => {
    logger.info('shutting down', { signal });
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start();
