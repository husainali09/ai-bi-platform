import { MemorySaver } from '@langchain/langgraph';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import dbConfig from '../config/database.js';
import { getPool } from '../db/pool.js';

/**
 * Workflow checkpoints (Step 10), stored in the application schema (bi_app) next to the
 * conversations: one checkpoint thread per conversation, a checkpoint after every node. The
 * read-only query role and the AI schema context cannot see this schema.
 *
 * If the checkpoint tables cannot be set up, the workflow falls back to in-memory checkpoints
 * (lost on restart) rather than stopping the assistant.
 */
let ready;

export function getCheckpointer() {
  ready ??= (async () => {
    try {
      const saver = new PostgresSaver(getPool(), undefined, { schema: dbConfig.appSchema });
      await saver.setup(); // creates the checkpoint tables if they do not exist (idempotent)
      return { saver, store: 'postgres' };
    } catch (err) {
      console.warn(`[workflow] PostgreSQL checkpoints unavailable (${err.message}); using in-memory checkpoints.`);
      return { saver: new MemorySaver(), store: 'memory' };
    }
  })();
  return ready;
}

export const conversationThread = (conversationId) => `conversation:${conversationId}`;
