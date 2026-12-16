import AppError from '../utils/AppError.js';

/** Provider failures, normalized to API errors. Messages never include keys or prompts. */
export const aiError = {
  notConfigured: (provider) =>
    new AppError(`The ${provider} provider is not configured (missing API key in server/.env)`, 503, 'AI_PROVIDER_NOT_CONFIGURED'),
  auth: (provider) => new AppError(`${provider} rejected the configured API key`, 502, 'AI_AUTH_FAILED'),
  rateLimited: (provider) => new AppError(`${provider} rate limit reached. Try again shortly.`, 429, 'AI_RATE_LIMITED'),
  unavailable: (provider, status) =>
    new AppError(`${provider} is unavailable right now${status ? ` (HTTP ${status})` : ''}. Try again shortly.`, 503, 'AI_UNAVAILABLE'),
  timeout: (provider) => new AppError(`${provider} took too long to answer`, 504, 'AI_TIMEOUT'),
  refused: (provider, detail) =>
    new AppError(`${provider} declined to answer this request${detail ? ` (${detail})` : ''}`, 422, 'AI_REFUSED'),
  invalidOutput: (provider, detail) =>
    new AppError(`${provider} returned an answer in an unexpected format${detail ? `: ${detail}` : ''}`, 502, 'AI_INVALID_OUTPUT'),
  failed: (provider, status, detail) =>
    new AppError(
      `${provider} request failed${status ? ` (HTTP ${status})` : ''}${detail ? `: ${detail}` : ''}`,
      502,
      'AI_PROVIDER_ERROR',
    ),
};
