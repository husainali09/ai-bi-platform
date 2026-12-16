import dbConfig from '../config/database.js';
import { query, queryOne, withTransaction } from '../db/pool.js';

/**
 * Conversation sessions and messages (Step 9), in the application schema (bi_app),
 * which the AI and the read-only query role cannot see.
 */
const T = {
  conversations: `"${dbConfig.appSchema}".conversations`,
  messages: `"${dbConfig.appSchema}".messages`,
};

const CONVERSATION = `id, title, provider, created_at AS "createdAt", updated_at AS "updatedAt"`;
const MESSAGE = `id::text AS id, conversation_id AS "conversationId", role, content, kind, payload, created_at AS "createdAt"`;

export function createConversation({ title, provider }) {
  return queryOne(`INSERT INTO ${T.conversations} (title, provider) VALUES ($1, $2) RETURNING ${CONVERSATION}`, [title, provider ?? null]);
}

export function listConversations({ limit = 50 } = {}) {
  return query(
    `SELECT c.id, c.title, c.provider, c.created_at AS "createdAt", c.updated_at AS "updatedAt",
            (SELECT count(*)::int FROM ${T.messages} m WHERE m.conversation_id = c.id) AS "messageCount"
     FROM ${T.conversations} c
     ORDER BY c.updated_at DESC
     LIMIT $1`,
    [limit],
  );
}

export function findConversation(id) {
  return queryOne(`SELECT ${CONVERSATION} FROM ${T.conversations} WHERE id = $1`, [id]);
}

export function findMessages(conversationId, { limit = 200 } = {}) {
  return query(
    `SELECT * FROM (SELECT ${MESSAGE} FROM ${T.messages} WHERE conversation_id = $1 ORDER BY id DESC LIMIT $2) recent ORDER BY id::bigint`,
    [conversationId, limit],
  );
}

export async function deleteConversation(id) {
  const rows = await query(`DELETE FROM ${T.conversations} WHERE id = $1 RETURNING id`, [id]);
  return rows.length > 0;
}

/** Saves the user's message and the agent's reply together, and touches the conversation. */
export function saveTurn(conversationId, { user, assistant, title }) {
  return withTransaction(async (client) => {
    const insert = `INSERT INTO ${T.messages} (conversation_id, role, content, kind, payload) VALUES ($1, $2, $3, $4, $5) RETURNING ${MESSAGE}`;
    const u = await client.query(insert, [conversationId, 'user', user.content, user.kind ?? 'text', user.payload ?? {}]);
    const a = await client.query(insert, [conversationId, 'assistant', assistant.content, assistant.kind, assistant.payload]);
    await client.query(
      `UPDATE ${T.conversations} SET updated_at = now(), title = coalesce($2, title) WHERE id = $1`,
      [conversationId, title ?? null],
    );
    return { userMessage: u.rows[0], assistantMessage: a.rows[0] };
  });
}
