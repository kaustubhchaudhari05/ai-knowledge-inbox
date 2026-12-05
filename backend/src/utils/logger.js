const LEVEL_PRIORITY = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

/**
 * Minimal structured logger: one JSON object per line.
 * Callers must not pass secrets or full user content in `fields`.
 */
export function createLogger({ level = 'info', write = (line) => process.stdout.write(`${line}\n`) } = {}) {
  const threshold = LEVEL_PRIORITY[level] ?? LEVEL_PRIORITY.info;

  function log(entryLevel, message, fields = {}) {
    if (LEVEL_PRIORITY[entryLevel] < threshold) return;
    write(JSON.stringify({ time: new Date().toISOString(), level: entryLevel, message, ...fields }));
  }

  return {
    debug: (message, fields) => log('debug', message, fields),
    info: (message, fields) => log('info', message, fields),
    warn: (message, fields) => log('warn', message, fields),
    error: (message, fields) => log('error', message, fields),
  };
}

export const silentLogger = createLogger({ level: 'silent' });
