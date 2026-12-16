import { getProvider, listProviders } from './providers/index.js';
import { assertNoSecrets } from './guards.js';

/**
 * Provider-independent AI service. Callers name a provider ('gemini' | 'claude')
 * or get the default (AI_PROVIDER); the result has the same shape either way.
 * Models only ever receive text built by the application - they have no
 * database connection and nothing they return is executed here.
 */
export async function generateStructured({ provider: providerId, system, prompt, schema }) {
  const provider = getProvider(providerId);
  assertNoSecrets(system, prompt);

  const started = performance.now();
  const result = await provider.generateStructured({ system, prompt, schema });
  return {
    ...result,
    provider: provider.id,
    latencyMs: Math.round(performance.now() - started),
  };
}

export { listProviders };
