import { createFakeAiClient } from './fakeAiClient.js';
import { createOpenAiCompatibleClient } from './openAiCompatibleClient.js';

/**
 * Creates the AI client selected by AI_PROVIDER.
 * Every client exposes: provider, embeddingModel, chatModel,
 *   embed(texts) → number[][], chat(messages) → { text, finishReason }.
 */
export function createAiClient(config, logger) {
  if (config.ai.provider === 'fake') return createFakeAiClient();
  return createOpenAiCompatibleClient({
    apiKey: config.ai.apiKey,
    baseUrl: config.ai.baseUrl,
    embeddingModel: config.ai.embeddingModel,
    chatModel: config.ai.chatModel,
    logger,
  });
}
