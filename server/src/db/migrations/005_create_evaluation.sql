-- Step 11: AI evaluation runs and their per-case results.
--
-- Stored in the application schema ("<project schema>_app", bi_app by default), next to the
-- conversations: invisible to the AI schema context and to the read-only query role.
DO $$
DECLARE
  app text := current_schema() || '_app';
BEGIN
  EXECUTE format('CREATE SCHEMA IF NOT EXISTS %I', app);

  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.eval_runs (
      id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      status       VARCHAR(20) NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
      suites       TEXT[]      NOT NULL,
      provider     VARCHAR(20),
      model        VARCHAR(100),
      total_cases  INTEGER     NOT NULL DEFAULT 0,
      summary      JSONB,
      error        TEXT,
      started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      finished_at  TIMESTAMPTZ
    )$sql$, app);

  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.eval_results (
      id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      run_id         UUID         NOT NULL REFERENCES %I.eval_runs (id) ON DELETE CASCADE,
      suite          VARCHAR(30)  NOT NULL,
      case_id        VARCHAR(80)  NOT NULL,
      category       VARCHAR(40)  NOT NULL,
      title          TEXT         NOT NULL,
      status         VARCHAR(10)  NOT NULL CHECK (status IN ('pass', 'fail', 'error')),
      checks         JSONB        NOT NULL DEFAULT '[]'::jsonb,
      latency_ms     INTEGER,
      input_tokens   INTEGER      NOT NULL DEFAULT 0,
      output_tokens  INTEGER      NOT NULL DEFAULT 0,
      ai_calls       INTEGER      NOT NULL DEFAULT 0,
      execution_errors INTEGER    NOT NULL DEFAULT 0,
      regenerations  INTEGER      NOT NULL DEFAULT 0,
      error          TEXT,
      details        JSONB        NOT NULL DEFAULT '{}'::jsonb,
      created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
    )$sql$, app, app);

  EXECUTE format('CREATE INDEX IF NOT EXISTS eval_results_run_idx ON %I.eval_results (run_id, id)', app);
  EXECUTE format('CREATE INDEX IF NOT EXISTS eval_runs_started_idx ON %I.eval_runs (started_at DESC)', app);
END
$$;
