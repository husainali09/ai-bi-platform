import aiConfig from '../../config/ai.js';
import AppError from '../../utils/AppError.js';
import { claudeProvider } from './claudeProvider.js';
import { geminiProvider } from './geminiProvider.js';

/** Provider registry: every provider implements { id, label, model, isConfigured(), generateStructured() }. */
const PROVIDERS = new Map([geminiProvider, claudeProvider].map((p) => [p.id, p]));

export function getProvider(id = aiConfig.defaultProvider) {
  const provider = PROVIDERS.get(id);
  if (!provider) throw AppError.badRequest(`Unknown AI provider "${id}". Use one of: ${[...PROVIDERS.keys()].join(', ')}`);
  return provider;
}

/** Public provider info (never keys). */
export function listProviders() {
  return [...PROVIDERS.values()].map((p) => ({
    id: p.id,
    label: p.label,
    model: p.model,
    configured: p.isConfigured(),
    default: p.id === aiConfig.defaultProvider,
  }));
}
