-- Step 9: conversation sessions and messages for the conversational BI agent.
--
-- Stored in a separate schema, "<project schema>_app" (bi_app by default), on purpose:
--   * the AI schema context lists only the project schema, so models never see these tables;
--   * the SQL validator only permits the analytics tables, and the read-only role has no grant here,
--     so generated SQL can never read conversation history.
DO $$
DECLARE
  app text := current_schema() || '_app';
BEGIN
  EXECUTE format('CREATE SCHEMA IF NOT EXISTS %I', app);

  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.conversations (
      id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      title       VARCHAR(200) NOT NULL DEFAULT 'New conversation',
      provider    VARCHAR(20),
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )$sql$, app);

  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.messages (
      id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      conversation_id  UUID        NOT NULL REFERENCES %I.conversations (id) ON DELETE CASCADE,
      role             VARCHAR(10) NOT NULL CHECK (role IN ('user', 'assistant')),
      content          TEXT        NOT NULL,
      kind             VARCHAR(20) NOT NULL DEFAULT 'text',
      payload          JSONB       NOT NULL DEFAULT '{}'::jsonb,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
    )$sql$, app, app);

  EXECUTE format('CREATE INDEX IF NOT EXISTS messages_conversation_idx ON %I.messages (conversation_id, id)', app);
  EXECUTE format('CREATE INDEX IF NOT EXISTS conversations_updated_idx ON %I.conversations (updated_at DESC)', app);
  EXECUTE format('COMMENT ON SCHEMA %I IS %L', app, 'Application data for the BI platform (conversations). Not visible to the AI or the read-only query role.');
END
$$;
