import dbConfig from '../config/database.js';
import aiConfig from '../config/ai.js';

/**
 * Defense in depth: refuses to send a prompt that contains any configured secret
 * (database URL, its password or host, or an API key). The schema context is
 * built from catalog metadata only, so this should never trigger.
 */
export function secretFragments() {
  const fragments = [aiConfig.gemini.apiKey, aiConfig.claude.apiKey];
  if (dbConfig.connectionString) {
    fragments.push(dbConfig.connectionString);
    try {
      const url = new URL(dbConfig.connectionString);
      if (url.password) fragments.push(decodeURIComponent(url.password), url.password);
      if (url.hostname && url.hostname !== 'localhost') fragments.push(url.hostname);
      if (url.username && url.username.length > 8) fragments.push(url.username); // e.g. postgres.<project-ref>
    } catch {
      /* not a URL: the full string check above still applies */
    }
  }
  return fragments.filter((f) => typeof f === 'string' && f.length >= 6);
}

export function assertNoSecrets(...texts) {
  const fragments = secretFragments();
  for (const text of texts) {
    if (fragments.some((f) => text.includes(f))) {
      throw new Error('Refusing to send a prompt that contains a credential');
    }
  }
}
