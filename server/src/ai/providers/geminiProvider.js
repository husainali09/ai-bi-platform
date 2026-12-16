import { ApiError, GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import aiConfig from '../../config/ai.js';
import { aiError } from '../errors.js';

/**
 * Google Gemini provider (official @google/genai SDK).
 * Structured output: JSON mode with a JSON Schema generated from the same Zod
 * schema, then validated with Zod (Gemini's schema support is best-effort).
 */
const LABEL = 'Gemini';
let client;

const getClient = () => {
  if (!aiConfig.gemini.apiKey) throw aiError.notConfigured(LABEL);
  client ??= new GoogleGenAI({
    apiKey: aiConfig.gemini.apiKey,
    // Retry transient failures (408, 429, 5xx) like the Anthropic SDK does: 3 attempts in total.
    httpOptions: { timeout: aiConfig.timeoutMs, retryOptions: { attempts: 3, initialDelay: 1, maxDelay: 8 } },
  });
  return client;
};

function mapError(err) {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) return aiError.auth(LABEL);
    if (err.status === 400 && /API key/i.test(err.message)) return aiError.auth(LABEL);
    if (err.status === 429) return aiError.rateLimited(LABEL);
    if (err.status >= 500 && err.status !== 504) return aiError.unavailable(LABEL, err.status);
    if (err.status === 504) return aiError.timeout(LABEL);
    return aiError.failed(LABEL, err.status);
  }
  if (err?.name === 'AbortError' || /timed? ?out/i.test(err?.message ?? '')) return aiError.timeout(LABEL);
  if (err instanceof TypeError && /fetch/i.test(err.message)) return aiError.unavailable(LABEL);
  return err;
}

export const geminiProvider = {
  id: 'gemini',
  label: LABEL,
  get model() {
    return aiConfig.gemini.model;
  },
  isConfigured: () => Boolean(aiConfig.gemini.apiKey),

  /**
   * @param {{ system: string, prompt: string, schema: import('zod').ZodType }} request
   */
  async generateStructured({ system, prompt, schema }) {
    let response;
    try {
      response = await getClient().models.generateContent({
        model: aiConfig.gemini.model,
        contents: prompt,
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseJsonSchema: z.toJSONSchema(schema),
          temperature: 0,
        },
      });
    } catch (err) {
      throw mapError(err);
    }

    const candidate = response.candidates?.[0];
    if (response.promptFeedback?.blockReason || candidate?.finishReason === 'SAFETY') {
      throw aiError.refused(LABEL, response.promptFeedback?.blockReason ?? 'safety');
    }
    if (candidate?.finishReason === 'MAX_TOKENS') throw aiError.invalidOutput(LABEL, 'the answer was cut off');

    let json;
    try {
      json = JSON.parse(response.text ?? '');
    } catch {
      throw aiError.invalidOutput(LABEL, 'not valid JSON');
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw aiError.invalidOutput(LABEL, parsed.error.issues[0]?.message);

    return {
      data: parsed.data,
      model: response.modelVersion ?? aiConfig.gemini.model,
      usage: {
        inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: (response.usageMetadata?.candidatesTokenCount ?? 0) + (response.usageMetadata?.thoughtsTokenCount ?? 0),
        cachedInputTokens: response.usageMetadata?.cachedContentTokenCount ?? 0,
      },
    };
  },
};
