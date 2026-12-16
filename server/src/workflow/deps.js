import { generateStructured } from '../ai/aiService.js';
import { RoutingSchema, buildRoutingSystemPrompt, buildRoutingUserPrompt } from '../ai/prompts/conversation.js';
import { completeResult, ruleVisualization } from '../services/chartService.js';
import { analyzeQuery } from '../services/analysisService.js';
import * as sqlExecution from '../services/sqlExecutionService.js';
import { generateSql, getSchemaContext } from '../services/textToSqlService.js';

/**
 * The services the workflow nodes use (Step 10). The workflow orchestrates; the services do the
 * work exactly as in the earlier steps (Text-to-SQL, validation, read-only execution, analysis, charts).
 */
export const serviceDeps = {
  /** Conversation routing (step 9 prompt): one structured model call. */
  route: ({ turns, message, dataRange, provider }) =>
    generateStructured({
      provider: provider ?? undefined,
      system: buildRoutingSystemPrompt(),
      prompt: buildRoutingUserPrompt({ turns, message, dataRange }),
      schema: RoutingSchema,
    }),
  getSchemaContext: () => getSchemaContext(),
  generateSql,
  validate: (input) => sqlExecution.validate(input),
  execute: (input) => sqlExecution.execute(input),
  analyze: (input) => analyzeQuery(input),
  completeResult,
  ruleVisualization,
};
