import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import aiConfig from '../../config/ai.js';
import { aiError } from '../errors.js';

/**
 * Anthropic Claude provider (official @anthropic-ai/sdk).
 * Structured output: the response is constrained to the Zod schema and parsed by the SDK.
 * Server-side fallbacks ("default") let the API retry on another model if Claude declines.
 */
const LABEL = 'Claude';
let client;

const getClient = () => {
  if (!aiConfig.claude.apiKey) throw aiError.notConfigured(LABEL);
  client ??= new Anthropic({ apiKey: aiConfig.claude.apiKey, timeout: aiConfig.timeoutMs, maxRetries: 2 });
  return client;
};

function mapError(err) {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return aiError.auth(LABEL);
  if (err instanceof Anthropic.RateLimitError) return aiError.rateLimited(LABEL);
  if (err instanceof Anthropic.APIConnectionTimeoutError) return aiError.timeout(LABEL);
  if (err instanceof Anthropic.APIConnectionError) return aiError.unavailable(LABEL);
  if (err instanceof Anthropic.InternalServerError) return aiError.unavailable(LABEL);
  if (err instanceof Anthropic.BadRequestError) {
    // e.g. "Your credit balance is too low..." - Anthropic's own message, minus the request id
    const detail = err.error?.error?.message?.replace(/\s*\(request_id:.*$/, '');
    return aiError.failed(LABEL, err.status, detail);
  }
  if (err instanceof Anthropic.APIError) return aiError.failed(LABEL, err.status);
  return err;
}

export const claudeProvider = {
  id: 'claude',
  label: LABEL,
  get model() {
    return aiConfig.claude.model;
  },
  isConfigured: () => Boolean(aiConfig.claude.apiKey),

  /**
   * @param {{ system: string, prompt: string, schema: import('zod').ZodType }} request
   * @returns {Promise<{ data: unknown, model: string, usage: { inputTokens: number, outputTokens: number } }>}
   */
  async generateStructured({ system, prompt, schema }) {
    let response;
    try {
      response = await getClient().beta.messages.parse({
        model: aiConfig.claude.model,
        max_tokens: aiConfig.claude.maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        // The schema context is identical across requests: cache it.
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: prompt }],
        output_config: { effort: aiConfig.claude.effort, format: betaZodOutputFormat(schema) },
      });
    } catch (err) {
      throw mapError(err);
    }

    if (response.stop_reason === 'refusal') throw aiError.refused(LABEL, response.stop_details?.category);
    if (response.stop_reason === 'max_tokens') throw aiError.invalidOutput(LABEL, 'the answer was cut off');
    if (!response.parsed_output) throw aiError.invalidOutput(LABEL);

    return {
      data: response.parsed_output,
      model: response.model,
      usage: {
        inputTokens: (response.usage.input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0) +
          (response.usage.cache_creation_input_tokens ?? 0),
        outputTokens: response.usage.output_tokens ?? 0,
        cachedInputTokens: response.usage.cache_read_input_tokens ?? 0,
      },
    };
  },
};
