import './env.js';

/**
 * AI provider configuration only. API keys are read from server/.env and stay
 * on the server: they are never logged, returned by the API, or put in prompts.
 */
export const PROVIDERS = ['gemini', 'claude'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

const toInt = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const defaultProvider = (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
if (!PROVIDERS.includes(defaultProvider)) {
  throw new Error(`AI_PROVIDER "${defaultProvider}" is invalid: use one of ${PROVIDERS.join(', ')}`);
}
const claudeEffort = (process.env.CLAUDE_EFFORT || 'medium').trim();
if (!EFFORTS.includes(claudeEffort)) {
  throw new Error(`CLAUDE_EFFORT "${claudeEffort}" is invalid: use one of ${EFFORTS.join(', ')}`);
}

const aiConfig = Object.freeze({
  defaultProvider,
  timeoutMs: toInt(process.env.AI_TIMEOUT_MS, 60_000),
  maxQuestionLength: toInt(process.env.AI_MAX_QUESTION_LENGTH, 1000),
  /** Data analysis (Step 6): rows fetched for an analysis, and rows shown to the model. */
  analysis: Object.freeze({
    maxRows: toInt(process.env.AI_ANALYSIS_MAX_ROWS, 500),
    maxRowsInPrompt: toInt(process.env.AI_ANALYSIS_ROWS_IN_PROMPT, 100),
  }),
  gemini: Object.freeze({
    apiKey: process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  }),
  claude: Object.freeze({
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.CLAUDE_MODEL || 'claude-opus-5-5',
    effort: claudeEffort,
    maxTokens: toInt(process.env.CLAUDE_MAX_TOKENS, 16_000),
  }),
});

export default aiConfig;
