import OpenAI from 'openai';
import { AppError } from '../../utils/errors.js';

export const AI_CLIENT_DEFAULTS = Object.freeze({
  timeoutMs: 30_000,
  maxRetries: 2, // the SDK retries 408/409/429/5xx and connection errors with backoff
  embeddingBatchSize: 100, // Gemini accepts at most 100 inputs per embeddings request
  chatTemperature: 0.2, // low: answers should stick to the sources
});

function retryAfterSeconds(err) {
  const value = Number(err.headers?.get?.('retry-after'));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Maps SDK errors to AppErrors that are safe to return to API clients.
 * Provider messages are not passed through: they can be long or leak request details.
 */
export function toAiError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof OpenAI.APIConnectionTimeoutError) {
    return new AppError(504, 'AI_TIMEOUT', 'The AI provider did not respond in time. Please try again.');
  }
  if (err instanceof OpenAI.APIConnectionError) {
    return new AppError(503, 'AI_UNAVAILABLE', 'The AI provider is unreachable. Please try again later.');
  }
  if (err instanceof OpenAI.RateLimitError) {
    const seconds = retryAfterSeconds(err);
    return new AppError(
      429,
      'AI_RATE_LIMITED',
      'The AI provider rate limit was reached. Please wait and try again.',
      seconds ? { retryAfterSeconds: seconds } : undefined,
    );
  }
  if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) {
    return new AppError(502, 'AI_AUTH_FAILED', 'The AI provider rejected the API key. Check AI_API_KEY.');
  }
  if (err instanceof OpenAI.APIError && err.status >= 500) {
    return new AppError(502, 'AI_PROVIDER_ERROR', 'The AI provider returned an error. Please try again later.', {
      status: err.status,
    });
  }
  if (err instanceof OpenAI.APIError && err.status) {
    return new AppError(502, 'AI_REQUEST_REJECTED', 'The AI provider rejected the request. Check the model configuration.', {
      status: err.status,
    });
  }
  return new AppError(502, 'AI_PROVIDER_ERROR', 'The AI provider request failed.');
}

function invalidResponse(reason) {
  return new AppError(502, 'AI_INVALID_RESPONSE', `The AI provider returned an unexpected response: ${reason}`);
}

/** Checks an embeddings response and returns the vectors in input order. */
function readEmbeddings(response, expectedCount) {
  const data = response?.data;
  if (!Array.isArray(data) || data.length !== expectedCount) {
    throw invalidResponse(`expected ${expectedCount} embeddings, got ${Array.isArray(data) ? data.length : 'none'}`);
  }
  const ordered = [...data].sort((a, b) => a.index - b.index);
  return ordered.map(({ embedding }) => {
    if (!Array.isArray(embedding) || embedding.length === 0 || !embedding.every(Number.isFinite)) {
      throw invalidResponse('embedding is not a list of numbers');
    }
    return embedding;
  });
}

/** Checks a chat completion response and returns the answer text. */
function readChatCompletion(response) {
  const choice = response?.choices?.[0];
  const text = choice?.message?.content;
  if (typeof text !== 'string' || text.trim() === '') {
    throw invalidResponse(`empty answer (finish reason: ${choice?.finish_reason ?? 'unknown'})`);
  }
  return { text: text.trim(), finishReason: choice.finish_reason ?? null };
}

/**
 * AI client for any OpenAI-compatible API (Gemini's compatibility endpoint by default).
 * Never logs input text, answers or the API key.
 */
export function createOpenAiCompatibleClient({
  apiKey,
  baseUrl,
  embeddingModel,
  chatModel,
  logger,
  timeoutMs = AI_CLIENT_DEFAULTS.timeoutMs,
  maxRetries = AI_CLIENT_DEFAULTS.maxRetries,
  embeddingBatchSize = AI_CLIENT_DEFAULTS.embeddingBatchSize,
}) {
  const client = new OpenAI({ apiKey, baseURL: baseUrl ?? undefined, timeout: timeoutMs, maxRetries });

  /**
   * Runs one provider request, logs it (one `ai request` line) and maps errors.
   * `request()` returns `{ result, fields }`; `fields` are extra safe log fields.
   */
  async function logged(operation, model, baseFields, request) {
    const startedAt = Date.now();
    try {
      const { result, fields } = await request();
      logger.info('ai request', { operation, model, ...baseFields, ...fields, durationMs: Date.now() - startedAt, outcome: 'success' });
      return result;
    } catch (err) {
      const aiError = toAiError(err);
      logger.warn('ai request', {
        operation,
        model,
        ...baseFields,
        durationMs: Date.now() - startedAt,
        outcome: 'failure',
        errorCode: aiError.code,
        providerStatus: err.status,
      });
      throw aiError;
    }
  }

  function embedBatch(texts, requestId) {
    return logged('embed', embeddingModel, { requestId, inputCount: texts.length }, async () => {
      // 'float' explicitly: the SDK default (base64) is not supported by every compatible provider.
      const response = await client.embeddings.create({ model: embeddingModel, input: texts, encoding_format: 'float' });
      const vectors = readEmbeddings(response, texts.length);
      return { result: vectors, fields: { dimensions: vectors[0].length } };
    });
  }

  return {
    provider: 'openai-compatible',
    embeddingModel,
    chatModel,

    /**
     * Returns one vector per input text, in the same order.
     * @param options.requestId included in the log lines, to match AI calls to API requests
     */
    async embed(texts, { requestId } = {}) {
      const vectors = [];
      for (let start = 0; start < texts.length; start += embeddingBatchSize) {
        vectors.push(...(await embedBatch(texts.slice(start, start + embeddingBatchSize), requestId)));
      }
      if (vectors.some((vector) => vector.length !== vectors[0].length)) {
        throw invalidResponse('embeddings have different dimensions');
      }
      return vectors;
    },

    /**
     * One chat completion.
     * @param messages [{ role: 'system' | 'user', content }]
     * @param options.requestId included in the log line
     * @returns {{ text: string, finishReason: string | null }}
     */
    chat(messages, { temperature = AI_CLIENT_DEFAULTS.chatTemperature, requestId } = {}) {
      return logged('chat', chatModel, { requestId, messageCount: messages.length }, async () => {
        const response = await client.chat.completions.create({ model: chatModel, messages, temperature });
        const answer = readChatCompletion(response);
        return {
          result: answer,
          fields: {
            finishReason: answer.finishReason,
            promptTokens: response.usage?.prompt_tokens,
            completionTokens: response.usage?.completion_tokens,
          },
        };
      });
    },
  };
}
