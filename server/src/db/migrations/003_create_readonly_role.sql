-- Read-only role for executing user / AI generated queries (Step 5).
--
-- bi_readonly is NOLOGIN: it has no password and nobody can connect as it. The application
-- switches to it per query with SET LOCAL ROLE inside a READ ONLY transaction, so those
-- queries run with only the privileges below - SELECT on the BI tables and views, nothing
-- else (no other schemas such as payment_ops, no schema_migrations, no writes).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bi_readonly') THEN
    CREATE ROLE bi_readonly NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;

COMMENT ON ROLE bi_readonly IS 'ai-bi-platform: read-only role for executing validated queries (SELECT on bi tables/views only)';

-- The migrating (application) user may switch to the role, but does not inherit from it.
GRANT bi_readonly TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;

-- The project schema (the migration runs with search_path set to it).
DO $$
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO bi_readonly', current_schema());
END
$$;

GRANT SELECT ON
  categories,
  products,
  customers,
  orders,
  order_items,
  payments,
  order_facts,
  sales_line_facts
TO bi_readonly;
