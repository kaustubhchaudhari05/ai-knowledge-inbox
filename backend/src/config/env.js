export const AI_PROVIDERS = Object.freeze(['openai-compatible', 'fake']);
export const LOG_LEVELS = Object.freeze(['debug', 'info', 'warn', 'error', 'silent']);

export class ConfigError extends Error {
  constructor(problems) {
    super(`Invalid configuration:\n- ${problems.join('\n- ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

function readString(env, name, defaultValue = '') {
  const value = env[name];
  return value === undefined || value.trim() === '' ? defaultValue : value.trim();
}

function readInteger(env, name, defaultValue, { min, max }, problems) {
  const raw = readString(env, name);
  if (raw === '') return defaultValue;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    problems.push(`${name} must be an integer between ${min} and ${max} (got "${raw}")`);
    return defaultValue;
  }
  return value;
}

function readNumber(env, name, defaultValue, { min, max }, problems) {
  const raw = readString(env, name);
  if (raw === '') return defaultValue;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    problems.push(`${name} must be a number between ${min} and ${max} (got "${raw}")`);
    return defaultValue;
  }
  return value;
}

function readOneOf(env, name, allowed, defaultValue, problems) {
  const value = readString(env, name, defaultValue);
  if (!allowed.includes(value)) {
    problems.push(`${name} must be one of: ${allowed.join(', ')} (got "${value}")`);
    return defaultValue;
  }
  return value;
}

function readUrl(env, name, problems) {
  const raw = readString(env, name);
  if (raw === '') return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('bad protocol');
    return url.toString();
  } catch {
    problems.push(`${name} must be an http(s) URL`);
    return null;
  }
}

/**
 * Builds the application configuration from environment variables.
 * Collects every problem and throws a single ConfigError so all of them
 * can be fixed at once. Never include secret values in error messages.
 */
export function loadConfig(env = process.env) {
  const problems = [];

  const aiProvider = readOneOf(env, 'AI_PROVIDER', AI_PROVIDERS, 'openai-compatible', problems);
  const aiApiKey = readString(env, 'AI_API_KEY');
  if (aiProvider === 'openai-compatible' && aiApiKey === '') {
    problems.push('AI_API_KEY is required when AI_PROVIDER is openai-compatible (use AI_PROVIDER=fake to run without a key)');
  }

  const corsOrigins = readString(env, 'CORS_ORIGIN', 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const config = {
    nodeEnv: readString(env, 'NODE_ENV', 'development'),
    port: readInteger(env, 'PORT', 3001, { min: 0, max: 65535 }, problems),
    logLevel: readOneOf(env, 'LOG_LEVEL', LOG_LEVELS, 'info', problems),
    corsOrigins,
    databasePath: readString(env, 'DATABASE_PATH', './data/knowledge.db'),
    ai: {
      provider: aiProvider,
      apiKey: aiApiKey,
      baseUrl: readUrl(env, 'AI_BASE_URL', problems),
      embeddingModel: readString(env, 'EMBEDDING_MODEL', 'gemini-embedding-001'),
      chatModel: readString(env, 'CHAT_MODEL', 'gemini-3.5-flash-lite'),
    },
    retrieval: {
      topK: readInteger(env, 'TOP_K', 5, { min: 1, max: 20 }, problems),
      similarityThreshold: readNumber(env, 'SIMILARITY_THRESHOLD', 0.5, { min: 0, max: 1 }, problems),
    },
  };

  if (problems.length > 0) throw new ConfigError(problems);

  // The API key must never be logged or serialised by accident.
  Object.defineProperty(config.ai, 'apiKey', { enumerable: false });
  return deepFreeze(config);
}

/** Safe-to-log summary of the configuration (no secrets). */
export function describeConfig(config) {
  return {
    nodeEnv: config.nodeEnv,
    port: config.port,
    databasePath: config.databasePath,
    corsOrigins: config.corsOrigins,
    aiProvider: config.ai.provider,
    aiBaseUrl: config.ai.baseUrl,
    embeddingModel: config.ai.embeddingModel,
    chatModel: config.ai.chatModel,
    topK: config.retrieval.topK,
    similarityThreshold: config.retrieval.similarityThreshold,
  };
}

function deepFreeze(object) {
  for (const value of Object.values(object)) {
    if (value && typeof value === 'object') deepFreeze(value);
  }
  return Object.freeze(object);
}
