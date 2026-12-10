const LEVEL_PRIORITY = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

/**
 * JSON for one log entry. Logging must never break a request, so if the fields
 * cannot be serialised (BigInt, circular objects) a line without them is written.
 */
function serialise(entry) {
  try {
    return JSON.stringify(entry);
  } catch (err) {
    const { time, level, message } = entry;
    return JSON.stringify({ time, level, message, logError: `fields could not be serialised: ${err.message}` });
  }
}

/**
 * Minimal structured logger: one JSON object per line.
 * Callers must not pass secrets or full user content in `fields`.
 */
export function createLogger({ level = 'info', write = (line) => process.stdout.write(`${line}\n`) } = {}) {
  const threshold = LEVEL_PRIORITY[level] ?? LEVEL_PRIORITY.info;

  function log(entryLevel, message, fields = {}) {
    if (LEVEL_PRIORITY[entryLevel] < threshold) return;
    write(serialise({ time: new Date().toISOString(), level: entryLevel, message, ...fields }));
  }

  return {
    debug: (message, fields) => log('debug', message, fields),
    info: (message, fields) => log('info', message, fields),
    warn: (message, fields) => log('warn', message, fields),
    error: (message, fields) => log('error', message, fields),
  };
}

export const silentLogger = createLogger({ level: 'silent' });
