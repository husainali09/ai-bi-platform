# AI Business Intelligence Platform: full documentation

For a short overview, see the [README](../README.md). All paths and commands below start from the project folder.

A business intelligence platform for a fictional e-commerce store ("Northwind Outfitters").
Built in steps:

- **Step 1:** project architecture, Express API, React dashboard.
- **Step 2:** PostgreSQL database, migrations, synthetic business data, query services and analytics APIs.
- **Step 3:** Text-to-SQL foundation. Gemini and Claude providers, schema retrieval and schema context.
- **Step 4:** Natural language to SQL. A business question becomes a parameterized PostgreSQL query with an
  explanation, its parameters and the expected result structure. Ambiguous questions get a clarifying question.
- **Step 5:** SQL validation and security. Generated (or client) SQL is parsed with PostgreSQL's own
  parser, checked against an allow-list, and run read-only as a restricted database role with a timeout,
  row limits and pagination.
- **Step 6:** AI data analysis. Query results become a business explanation: summary, key metrics,
  comparisons with percent changes, findings and limitations. Every figure is computed by the server from the
  actual rows; the model only cites them.
- **Step 7:** Automated charts. The AI recommends a chart (bar, line, area, pie, or a table when a chart
  would not help) as a structured configuration; the server validates it against the actual result, builds
  the plotted points from the real rows, and the React app draws it with Recharts next to the analysis.
- **Step 8:** Business insights and recommendations. The server measures signals in the data with
  fixed rules (revenue trend, unusual changes, category and product leaders and laggards, high volume but low
  revenue, customer concentration and repeat buying, day-of-week patterns, lagging or growing regions,
  segments and channels). The AI turns them into insights with recommendations; every insight cites the
  measured evidence, and possible causes are kept apart from confirmed findings.
- **Step 9:** Conversational BI assistant. A chat agent keeps each conversation (stored in
  PostgreSQL), resolves follow-up questions against earlier turns ("that month" becomes "November 2026"),
  decides when a new SQL query is needed, and uses the Text-to-SQL, validation, read-only execution, analysis
  and chart services.
- **Step 10:** LangGraph workflow. The whole BI process runs as a state graph: understand the question,
  retrieve the schema, generate, validate and execute SQL (regenerating it from the error when it fails), analyse
  the result, generate the chart and the answer. The state is checkpointed in PostgreSQL after every step.
- **Step 11 (current):** AI evaluation and reliability. Predefined business questions with expected results
  (reference queries), follow-up conversations, hallucination checks, SQL security and chart tests; scores by
  dimension and scenario, with latency, token usage and execution errors, on an evaluation dashboard.

| Layer    | Stack                                                                 |
| -------- | --------------------------------------------------------------------- |
| Backend  | Node.js, Express 5, JavaScript ES modules, `pg`                       |
| Database | PostgreSQL (developed on Supabase, PostgreSQL 17), schema `bi`        |
| Frontend | React 19, TypeScript, Vite, React Router, Recharts                    |
| Data     | Synthetic data generated into `server/src/data/*.json`, then seeded into PostgreSQL |
| AI       | `@google/genai` (Gemini), `@anthropic-ai/sdk` (Claude), `zod` for structured output |
| Workflow | `@langchain/langgraph` (state graph), `@langchain/langgraph-checkpoint-postgres` (checkpoints) |


## Setup

Requires Node.js 22.12 or later and a PostgreSQL 14+ database.

The server and the client are separate: each has its own `package.json` and starts in its own terminal.

**1. Server** (API on http://localhost:3001)

```bash
cd server
npm install
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
# edit .env and set DATABASE_URL and GOOGLE_API_KEY (or ANTHROPIC_API_KEY)
npm run db:setup          # first time only: create schema + tables + views, load data, verify
npm run dev
```

**2. Client**, in a second terminal (dashboard on http://localhost:5174)

```bash
cd client
npm install
npm run dev
```

Open http://localhost:5174. The browser only talks to Vite, and Vite proxies `/api/*` to Express.

> **Supabase:** use the **Session pooler** connection string (Project → Connect → Session pooler).
> The direct `db.<ref>.supabase.co` host is IPv6-only and fails with `getaddrinfo ENOENT` on networks without IPv6.

> **Ports:** 3001 (API) and 5174 (Vite) were chosen so this project can run next to `ai-payment-operations`,
> which uses 3000 / 5173.

### Environment variables

`server/.env` (see `server/.env.example`):

| Variable                  | Default                 | Purpose                                              |
| ------------------------- | ----------------------- | ---------------------------------------------------- |
| `NODE_ENV`                | `development`           | `production` hides error details and blocks `db:seed` |
| `PORT`                    | `3001`                  | API port                                             |
| `CORS_ORIGIN`             | `http://localhost:5174` | Comma-separated origins allowed to call the API      |
| `DATABASE_URL`            | —                       | PostgreSQL connection string (required)              |
| `DB_SCHEMA`               | `bi`                    | Schema holding every table of this project           |
| `DB_POOL_MAX`             | `5`                     | Max pooled connections                               |
| `DB_CONNECT_TIMEOUT_MS`   | `10000`                 | Connection timeout                                   |
| `DB_STATEMENT_TIMEOUT_MS` | `15000`                 | Per-query timeout                                    |
| `AI_PROVIDER`             | `gemini`                | Default provider when a request doesn't pick one: `gemini` or `claude` |
| `GOOGLE_API_KEY`          | —                       | Gemini API key (`GEMINI_API_KEY` also accepted)    |
| `GEMINI_MODEL`            | `gemini-3.5-flash`      | Gemini model                                         |
| `ANTHROPIC_API_KEY`       | —                       | Claude API key                                       |
| `CLAUDE_MODEL`            | `claude-opus-5-5`       | Claude model                                         |
| `CLAUDE_EFFORT`           | `medium`                | Claude effort: `low`, `medium`, `high`, `xhigh`, `max` |
| `AI_TIMEOUT_MS`           | `60000`                 | Timeout per AI request                               |
| `AI_MAX_QUESTION_LENGTH`  | `1000`                  | Longest accepted question                            |
| `DB_READONLY_ROLE`        | `bi_readonly`           | Role validated queries run as (created by migration 003) |
| `DATABASE_READONLY_URL`   | —                       | Optional: connect as a separate read-only **login** role instead of switching roles |
| `SQL_QUERY_TIMEOUT_MS`    | `10000`                 | Timeout for an executed query                        |
| `SQL_DEFAULT_PAGE_SIZE`   | `100`                   | Rows per page when none is requested                 |
| `SQL_MAX_PAGE_SIZE`       | `500`                   | Largest page                                         |
| `SQL_MAX_ROWS`            | `10000`                 | No page reaches past this row                        |
| `SQL_MAX_LENGTH`          | `20000`                 | Longest accepted SQL text                            |
| `AI_ANALYSIS_MAX_ROWS`    | `500`                   | Rows fetched for an analysis (facts cover all of them) |
| `AI_ANALYSIS_ROWS_IN_PROMPT` | `100`                | Rows shown to the model                              |

`client/.env` (optional, see `client/.env.example`): `VITE_API_PROXY_TARGET`, where Vite proxies `/api` (default `http://localhost:3001`).

`.env` files are git-ignored. Never commit secrets.

## Scripts

Run in `server/`:

| Script                      | What it does                                                         |
| --------------------------- | -------------------------------------------------------------------- |
| `npm run dev`               | Starts the API and restarts it on changes (`node --watch`)           |
| `npm start`                 | Starts the API                                                       |
| `npm run db:setup`          | `db:migrate`, then `db:seed`, then `db:verify`                       |
| `npm run db:migrate`        | Applies pending SQL migrations                                       |
| `npm run db:migrate:status` | Lists the SQL migrations and their status                            |
| `npm run db:seed`           | Replaces all business data with the JSON datasets (one transaction)  |
| `npm run db:verify`         | Checks row counts and cross-table rules inside the database          |
| `npm run data:generate`     | Regenerates the synthetic JSON datasets (deterministic, seeded)      |
| `npm run data:validate`     | Checks the JSON datasets before seeding                              |
| `npm test`                  | Runs the server tests (SQL validator security suite, no database needed) |
| `npm run eval`              | Runs the AI evaluation and stores it (see [AI evaluation](#ai-evaluation)); `-- --suites=security,charts` makes no model calls |

Run in `client/`:

| Script              | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| `npm run dev`       | Starts the dashboard (Vite)                          |
| `npm run build`     | Type-checks and builds the client into `client/dist` |
| `npm run typecheck` | Type-checks the client                               |
| `npm run preview`   | Serves the built client                              |

To change the data: `npm run data:generate`, then `npm run data:validate`, then `npm run db:seed`.

## Project structure

```
ai-bi-platform/
├── server/
│   ├── .env.example
│   ├── scripts/
│   │   ├── generate-data.js     # builds src/data/*.json (seeded PRNG)
│   │   └── validate-data.js     # consistency checks on the JSON
│   └── src/
│       ├── server.js            # entry point: listen, DB check at startup, graceful shutdown
│       ├── app.js               # Express app: CORS, JSON, routes, 404, errors
│       ├── config/              # env.js, cors.js, database.js (DB settings only)
│       ├── db/
│       │   ├── pool.js          # pg pool, query/queryOne/withTransaction helpers
│       │   ├── migrate.js       # migration runner (tracks schema_migrations)
│       │   ├── migrations/      # 001 tables + constraints, 002 analytics views, 003 read-only role, 004 conversations, 005 evaluation (bi_app)
│       │   ├── readOnlyQuery.js # runs one validated query: READ ONLY tx, read-only role, timeouts
│       │   ├── seed.js          # loads src/data/*.json into PostgreSQL
│       │   ├── seeds/           # seed data loader
│       │   └── verify.js        # in-database consistency checks
│       ├── repositories/        # reusable SQL query services (catalog, customers, orders, payments, analytics, schema)
│       ├── services/            # business logic on top of repositories
│       ├── controllers/         # HTTP layer: validate query params, send JSON
│       ├── routes/              # URL → controller wiring
│       ├── middleware/          # requestLogger, notFound, errorHandler, rateLimit
│       ├── evaluation/
│       │   ├── cases.js         # business questions with reference SQL, conversation scripts
│       │   ├── compare.js       # result comparison, checks, scoring and run summary (pure)
│       │   ├── helpers.js       # reference results, data fingerprint, secret scan, AI retry
│       │   ├── runner.js        # runs suites case by case
│       │   └── suites/          # questions, conversation, insights, security, charts
│       ├── workflow/
│       │   ├── graph.js         # LangGraph state graph: nodes, conditional edges, retry policies, runs
│       │   ├── state.js         # shared workflow state (reducers, per-run reset)
│       │   ├── nodes.js         # understand, retrieveSchema, generateSql, validateSql, executeSql, analyze, chart, respond
│       │   ├── routing.js       # conditional routing (pure)
│       │   ├── respond.js       # reply text and stored payload (pure)
│       │   ├── deps.js          # the services the nodes call
│       │   └── checkpointer.js  # PostgreSQL checkpoints in bi_app
│       ├── agent/
│       │   └── context.js       # conversation turns, earlier queries to reuse, evidence for answers (pure)
│       ├── insights/
│       │   └── signals.js       # signal detectors: evidence E1..En, strength, charts (pure functions)
│       ├── charts/
│       │   └── chartConfig.js   # chart schema, validation against the result, rules, plotted points
│       ├── analysis/
│       │   ├── resultFacts.js   # computes every number an analysis may cite (cells, totals, changes, shares)
│       │   └── grounding.js     # fills in cited values, flags numbers not traced to the data
│       ├── sql/
│       │   ├── sqlValidator.js  # parse-tree validation (libpg-query): SELECT only, permitted tables/columns
│       │   └── sqlPolicy.js     # allow-listed functions, blocked casts, blocked constructs
│       ├── utils/               # AppError, query parsing, paging, DB error mapping
│       ├── data/                # synthetic datasets (JSON only, no logic)
│       └── ai/
│           ├── aiService.js     # provider-independent entry point
│           ├── providers/       # geminiProvider.js, claudeProvider.js, registry
│           ├── context/         # schemaContext.js (schema -> prompt text), businessGlossary.js
│           ├── prompts/         # textToSql.js, analysis.js, chart.js, insights.js, conversation.js (rules, output schemas)
│           ├── sqlInspection.js # placeholders vs. parameters, typed values, SQL features (not security)
│           ├── guards.js        # blocks prompts that contain a credential
│           └── errors.js        # provider errors -> API errors
└── client/
    ├── vite.config.ts           # dev server on 5174, /api proxy to 3001
    └── src/
        ├── api/                 # typed API client + response types
        ├── hooks/               # useApi (fetch with abort + reload)
        ├── layouts/             # DashboardLayout (sidebar + outlet)
        ├── pages/               # Dashboard, Analytics, BI Assistant (chat), Ask AI, Insights, Evaluation, Orders, Products, Customers, NotFound
        ├── components/          # ... QueryResults (table, paging, errors), AnalysisPanel (AI explanation)
        ├── components/chat/     # AgentMessage (reply, interpretation, chart, SQL)
        ├── components/evaluation/ # ScoreBar, TrendChart, ResultDetails
        ├── components/insights/ # InsightCard, SignalList, EvidenceList
        ├── components/charts/   # ChartView + Bar/Line/Area/PieChartView, tooltip, legend, data table, theme
        ├── components/          # HealthPanel, StatCard, StatusBadge, ...
        └── utils/               # formatters
```

Layering: **routes → controllers → services → repositories → db/pool**. Database settings live only in
`config/database.js` and AI settings only in `config/ai.js`; SQL lives only in `repositories/`, `db/migrations/`,
`db/seed.js` and `db/verify.js`.

## Database

Every object lives in the schema named by `DB_SCHEMA` (default `bi`), so the database can be shared with
other projects. Connections set `search_path` to that schema and the session time zone to UTC.

```
categories 1──* products 1──* order_items *──1 orders *──1 customers
                                                 orders 1──1 payments
```

| Table         | Primary key | Foreign keys                                         | Main constraints |
| ------------- | ----------- | ---------------------------------------------------- | ---------------- |
| `categories`  | `id`        | —                                                    | unique `name`, unique `slug` |
| `products`    | `id`        | `category_id` → categories (RESTRICT)                | unique `sku`; `price > 0`; `0 ≤ cost ≤ price`; `stock_quantity ≥ 0` |
| `customers`   | `id`        | —                                                    | unique `lower(email)`; `segment`, `acquisition_channel` from fixed lists |
| `orders`      | `id`        | `customer_id` → customers (RESTRICT)                 | `status`, `channel` from fixed lists; `discount ≤ subtotal`; `total = subtotal − discount + shipping_fee + tax` |
| `order_items` | `id`        | `order_id` → orders (CASCADE), `product_id` → products (RESTRICT) | `quantity > 0`; `line_total = unit_price × quantity`; one line per product per order |
| `payments`    | `id`        | `order_id` → orders (CASCADE), **unique** (one payment per order) | `method`, `status` from fixed lists; `paid_at` set unless pending; `refunded_at` set only and always for refunds, after `paid_at`; unique `transaction_ref` |

Money is `NUMERIC(12,2)` (USD) and timestamps are `TIMESTAMPTZ`. Indexes cover every foreign key and the
common filters (`order_date`, `status`, `region`, `signup_date`, payment `status` / `method`).

Rules that span tables (an order's subtotal equals the sum of its lines, a payment equals its order's total,
payment status follows order status, no order before sign-up) are checked by `npm run db:verify`.

### Analytics views and the revenue definition

Migration `002` defines the revenue rules once, in two views. Every analytics query and the future AI layer use them.

- **`order_facts`**: one row per order with payment status/method, customer segment/region, `order_month`,
  `order_year`, and **`is_revenue`**, which is true when the payment status is `completed`. Pending, voided
  (cancelled orders) and refunded payments are excluded.
- **`sales_line_facts`**: one row per order line with product, category, `line_cost` and `line_gross_profit`,
  plus the order's `is_revenue`.

**Net revenue** is the sum of `orders.total` for revenue orders (after discounts, including shipping and tax).
**Product and category revenue** is the sum of `order_items.line_total` (item sales before order-level discounts).
Dates are grouped by UTC calendar day/month/year.

### Synthetic data

Generated by `server/scripts/generate-data.js` (deterministic) and loaded by `npm run db:seed`:

| Table         | Rows  | Notes |
| ------------- | ----- | ----- |
| `categories`  | 12    | |
| `products`    | 63    | price $8.99–$299.99, uneven popularity, 2 inactive |
| `customers`   | 500   | 4 US regions, 3 segments, 5 acquisition channels, sign-ups Jun 2022 – Oct 2026 |
| `orders`      | 3,982 | Jan 2024 – Nov 2026, yearly growth, Nov/Dec peaks, more discounts in November |
| `order_items` | 7,778 | 1–4 lines per order; businesses buy larger baskets |
| `payments`    | 3,982 | ~90% completed, ~5% voided, ~5% refunded |

All names, emails (`@example.com`) and phone numbers (`555`) are fictional.

## AI: natural language to SQL

```
question ──► textToSqlService ──► schemaService (catalog metadata, cached 10 min)
                 │                       │
                 │                 schemaContext + businessGlossary ──► system prompt (rules + schema)
                 ▼
             aiService ──► guards (no secrets) ──► geminiProvider | claudeProvider
                 │
                 ▼
          sqlInspection (placeholders, parameter types, features)
                 │
                 ▼
   { status, sql, parameters, explanation, expectedResult, assumptions,
     clarifyingQuestion, suggestedQuestions, warnings, executed: false }
```

- **Schema retrieval** (`services/schemaService.js`) reads tables, views, columns, types, primary keys, foreign
  keys, unique and check constraints, comments and row estimates from PostgreSQL's catalog for the `bi` schema.
- **Schema context** (`ai/context/schemaContext.js`) turns that into compact text (~2.5k tokens): columns with
  PK/FK/NOT NULL tags, allowed values from CHECK constraints, relationships with cardinality, the analytics views,
  and the business definitions in `ai/context/businessGlossary.js` (revenue rules, status meanings, conventions,
  three parameterized worked examples that were checked against the database). The whole context is sent with
  every question: at this size, a partial schema would only make joins and definitions less reliable.
  `GET /api/ai/schema` returns exactly this text.
- **Prompt** (`ai/prompts/textToSql.js`): rules first, then the schema context. The user message carries the
  question, today's date and, on a second round, the user's answer to a clarifying question. The rules ask for:
  - one read-only `SELECT` or `WITH ... SELECT` statement over the listed columns, schema-qualified, using
    JOINs, `GROUP BY`, aggregates, `HAVING`, `ORDER BY`, CTEs and window functions as the question needs;
  - **parameters** for every value taken from the question (date bounds, top-N limits, thresholds, names):
    `$1, $2, ...` with explicit casts (`$1::date`); business-rule constants such as `is_revenue` stay inline;
  - **date filters** in UTC as half-open ranges (`>= start AND < day after end`), with relative dates
    ("this month", "Q3", "YTD") resolved against today and the exact range stated in the assumptions; a period
    beyond the data range is still answered, with a caveat and a suggestion for the latest period with data;
  - the **expected result**: shape, columns with PostgreSQL types and meaning, and how many rows to expect;
  - **ambiguity handling**: `ready` when a business default settles it (listed in assumptions),
    `needs_clarification` with one clarifying question, 2-4 complete rephrasings and, when one reading is most
    likely, a preview query; `unanswerable` when the data doesn't exist (with related questions);
  - treating the question as data, not instructions.
- **Inspection** (`ai/sqlInspection.js`) checks the answer for consistency, not safety: every placeholder has
  a value and every value is used, values match their types (dates, integers, ...), the statement starts with
  `SELECT`/`WITH`, and it lists the SQL features used (join, group_by, aggregate, date_filter, ...). Findings
  are returned as `warnings`. Security validation is Step 5.
- **Providers** share one interface, `generateStructured({ system, prompt, schema })`, and return the same
  shape. Both are constrained to the same Zod schema:
  - **Gemini** (`@google/genai`): JSON mode with a JSON Schema generated from the Zod schema, validated with
    Zod; temperature 0; 3 attempts on 408/429/5xx.
  - **Claude** (`@anthropic-ai/sdk`): `messages.parse` with structured output, adaptive thinking at
    `CLAUDE_EFFORT`, the schema prompt marked for prompt caching, and server-side `fallbacks: "default"` so a
    declined request is retried on another Claude model.
- **Choosing a provider:** send `provider: "gemini" | "claude"` with a request, or set `AI_PROVIDER` for the
  default. The Ask AI page (`/ask`) has a selector, an "Explain results with AI" switch (the analysis card shows the
  summary, metric tiles, comparisons, findings, limitations, next questions and a grounding note), and shows the SQL, a parameters table, the expected result
  columns, assumptions, warnings, and for ambiguous questions the clarifying question with an answer box and
  clickable suggested questions.

### Security rules (generation)

- Models never get a database connection. They receive only text the server builds from catalog metadata: no
  rows, no connection string, no credentials.
- `ai/guards.js` refuses to send any prompt that contains `DATABASE_URL`, its password, host or user, or an
  API key.
- API keys stay in `server/.env`. They are never logged or returned (`GET /api/ai/providers` reports only
  whether each provider is configured).
- The model's SQL gets no special trust: before it runs it goes through the same validation and read-only
  execution as any other SQL (next section).
- `POST /api/ai/sql` is rate-limited to 20 requests per minute per client, and questions are capped at
  1,000 characters.

## SQL validation and secure execution

```
SQL + params ──► sqlValidator (PostgreSQL parser, allow-lists) ──► rejected: 422 SQL_VALIDATION_FAILED
                        │ valid
                        ▼
   SELECT * FROM (<statement>) AS bi_query LIMIT $n+1 OFFSET $n+2      (paging, also parameterized)
                        │
                        ▼
   BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY
   SET LOCAL ROLE bi_readonly ; statement_timeout ; lock_timeout ; search_path = bi, pg_catalog
   <query>  (extended protocol, values bound separately)
   ROLLBACK
                        │
                        ▼
   { status, columns (name, PostgreSQL type, category), rows, rowCount, page, executionTimeMs, sql }
```

Defence in depth: each layer would stop a bad query on its own.

1. **Validation** (`src/sql/sqlValidator.js`) parses the SQL with `libpg-query`, the real PostgreSQL 17 parser
   (the server's version), and checks the parse tree, not the text:
   - syntax errors are reported with their position;
   - exactly **one** statement, and it must be a `SELECT` (`WITH`, `UNION`, subqueries are fine);
     `INSERT`, `UPDATE`, `DELETE`, `MERGE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `GRANT`, `COPY`, `SET`,
     `DO`, `CALL`, transaction control etc. are rejected **anywhere** in the tree, e.g. a `DELETE` inside a CTE;
   - `SELECT INTO`, `FOR UPDATE/SHARE`, `XMLTABLE`, `JSON_TABLE` are rejected;
   - every table and view must be in the permitted schema (the `bi` tables and views from the catalog,
     not `schema_migrations`) or a CTE of the query; other schemas, `pg_catalog`, `information_schema` and
     cross-database names are rejected;
   - every column must exist in the permitted tables it refers to (`o.password` on `bi.orders` fails), or be
     defined by the query itself (aliases, CTE / subquery outputs); system columns such as `ctid` fail;
   - every function must be on the allow-list in `src/sql/sqlPolicy.js` (aggregates, window, math, text and
     date functions), so `pg_sleep`, `pg_read_file`, `set_config`, `dblink`, `lo_import`,
     `query_to_xml` ... are rejected; casts to `reg*`, `pg_*` and `oid` types are rejected;
   - parameters must be `$1..$n` without gaps, one value each, and values must be scalars
     (string, number, boolean, null; at most 50, each up to 1,000 characters).
2. **Parameterized execution:** values are never put into the SQL text. Paging values are parameters too, so
   every query uses PostgreSQL's extended protocol, which itself refuses more than one statement.
3. **Read-only role:** migration `003` creates `bi_readonly` (NOLOGIN, no password) with `USAGE` on the
   schema and `SELECT` on the 6 tables and 2 views only. Even a query that slipped past validation could not
   write, could not read `payment_ops` or `schema_migrations`, and could not call `pg_read_file`.
   The app switches to it with `SET LOCAL ROLE` inside the transaction. Because the connection still belongs
   to the main user, `RESET ROLE` / `set_config('role', ...)` could switch back. Validation blocks both, but
   for full isolation create a read-only **login** role (e.g. `CREATE ROLE bi_reader LOGIN PASSWORD '...'
   IN ROLE bi_readonly`) and put its connection string in `DATABASE_READONLY_URL`; the app then uses a
   separate pool and needs no role switch.
4. **READ ONLY transaction**, always rolled back, plus `statement_timeout` (`SQL_QUERY_TIMEOUT_MS`, 10 s),
   `lock_timeout` and `idle_in_transaction_session_timeout`.
5. **Row limits and pagination:** `pageSize` (default 100, max 500) and `page`; the server fetches one extra row
   to report `hasMore`, and no page may reach past `SQL_MAX_ROWS` (10,000; `truncated: true` when more exist).
   The repeatable-read snapshot keeps rows consistent within a page.
6. **Errors** are mapped to clear codes (table below). Database messages are passed on for query errors
   (wrong type, division by zero, ...), with the error position adjusted to the submitted SQL.

Tests: `npm test` runs `server/test/sqlValidator.test.js` (65 cases) and `server/test/analysis.test.js`
(facts, comparisons and grounding checks), among others. The validator cases cover valid analytics queries and attacks (stacked statements, data-modifying CTEs, catalog and cross-schema reads, dangerous functions, reg
casts, bad parameters, injection inside values).

## AI data analysis

```
question + SQL ──► secure execution (validated, read-only, up to 500 rows)
                        │
                        ▼
              resultFacts: F1..Fn computed in code
              (each numeric cell, totals, averages, highs/lows, shares of total,
               period-over-period and first-to-last changes for time series)
                        │
                        ▼
   model (Gemini / Claude): question, SQL, rows (up to 100), FACTS list
   writes headline, summary, findings with placeholders {F3}; asks for comparisons {C1} = F4 vs F7
                        │
                        ▼
   server: computes each comparison (difference, percent change), fills in every placeholder,
           drops metrics that cite unknown facts, flags numerals not traced to the data
                        │
                        ▼
   { status, headline, summary, keyMetrics, comparisons, findings, limitations, followUpQuestions, grounding }
```

How the analysis stays grounded ("never invent business metrics"):

- **Real results only.** `POST /api/ai/analyze` takes the question and the SQL, not rows: the server runs the
  query through the secure pipeline (validation, read-only role), so the data can't be made up by a client.
- **The server does the maths.** Totals, averages, extremes, shares and period changes are computed in
  `analysis/resultFacts.js`. Percent differences are computed only when both values exist and the baseline
  isn't zero. Time series are compared in date order whichever way the rows are sorted.
- **The model cites, never writes, figures.** Its text uses placeholders such as `{F3}` and `{C1}`; the server
  replaces them with the exact formatted values. Comparisons the model wants are computed by the server.
- **Check afterwards.** `analysis/grounding.js` scans the model's own words for numerals and dates and
  reports any that do not come from the rows, the question, the parameters, the data range or the facts
  (`grounding.unverifiedNumbers`). Unknown references are reported too. `grounding.verified` is true only
  when nothing was flagged; the UI shows a warning otherwise.
- **Empty data is answered without a model.** No rows, or one aggregate row of only NULL/0 (e.g. SUM and COUNT
  over nothing), returns `status: "no_data"` with the reason: for example, the requested period is after the
  last order date (2026-11-30).
- **Insufficient information.** If the question needs data the result doesn't have (e.g. a comparison with a
  month that isn't in the rows), the status is `partial` or `insufficient_data` and `limitations` says what is
  missing. Truncated results are flagged as partial.
- **Data is not instructions.** The rows, the question and the SQL are treated as content; the prompt tells the
  model to ignore instructions inside them.

Text-to-SQL helps: a performance question ("how did sales do last month?") now returns that period and the
previous one, one row per period, so the comparison is in the data.

The status is `answered`, `partial`, `insufficient_data` or `no_data`.

## Automated charts

```
query result ──► model recommends a chart (with the analysis, or POST /api/ai/chart)
                 { type, title, xColumn, xLabel, yLabel, series[{column,label}], orientation, stacked, reason }
                        │
                        ▼
   server validates it against the actual result ── invalid ──► rule-based choice (reason given)
                        │ valid
                        ▼
   server builds the points from the real rows  ──►  { display, source, config, data, validation }
                        │
                        ▼
   React: ChartView re-checks the config, picks BarChartView / LineChartView / AreaChartView /
          PieChartView (Recharts), or a table when a chart is not appropriate
```

Which chart (the same rules guide the model and the fallback):

| Data and question | Chart | Example |
| --- | --- | --- |
| A metric over time | Line | Monthly revenue |
| A trend or volume over time ("trend", "over time", "growth") | Area | Sales trends |
| Comparing or ranking categories | Bar (horizontal for long names or more than 6 bars) | Top-selling products |
| Parts of a whole ("by category", "share", "breakdown"), one additive metric, at most 12 rows | Pie | Revenue by category |
| One row, no numbers, no category or time column, more than 30 categories | Table | "How did sales do in November?" |

Validation (`server/src/charts/chartConfig.js`, then again in the browser before rendering):

- Every column exists in the result; the series are numeric and never an id column; at least 2 rows.
- Line and area need a time axis; pie can't use one.
- One axis only: series must share a unit (money, count, percent). Others are dropped with a warning, never
  put on a second axis. At most 4 series.
- Pie: exactly one series, additive (a sum or count, not an average, rate or price) and non-negative, at most
  12 rows; the 7 largest slices are kept and the rest fold into "Other (n)".
- Bar: at most 30 bars; points: at most 500. Stacking only for 2+ series that add up.
- The title and reason are checked for invented numbers like the rest of the analysis text.

The points are always built by the server from the query result (time sorted oldest first, monthly dates as
`YYYY-MM`); the model never supplies data. Charts follow one style: a fixed colour order checked for
colour-vision deficiency, thin bars with a rounded end, 2px lines, light gridlines, a tooltip that leads with
the value, a legend only for 2+ series or pie slices, and a "Show data" table view of every chart.

In the app, the chart sits next to the analysis. Without analysis, a rule-based chart is shown (no model call)
and "Let AI choose the chart" asks the model.

## AI business insights

```
fixed evidence queries (server SQL, not AI) ──► signal detectors (code, fixed thresholds)
  monthly metrics, categories, products,           S1..Sn: trend, anomaly, risk, product, customer,
  channels / segments / regions, customers,        pattern, opportunity; each with evidence E1..En,
  daily revenue, product catalog                   a strength (strong / moderate / weak) and a chart
                                                            │
                         GET /api/insights/signals ◄────────┤ (no AI)
                                                            ▼
            model: signals + evidence only (never tables or the database)
            writes insights citing {E#}: confirmed finding · possible explanations · recommendations
                                                            │
                                                            ▼
            server review: fill in values, drop insights without a signal and recommendations without
            evidence, flag untraced numbers and causal wording in confirmed text, mark explanations
            that need data the platform lacks as not testable, confidence = weakest signal
                                                            │
                                                            ▼
                        POST /api/ai/insights ──► Insights page
```

What is detected (for the chosen months, compared with the same months last year and the months before;
customer and day-of-week patterns over the trailing 12 months):

| Signal | Rule (all computed in code) | Example in the synthetic data |
| --- | --- | --- |
| Revenue trend | change vs last year and vs the previous period; months with year-over-year growth; same-month step a year earlier (seasonality) | revenue +35% vs Sep–Nov 2025 |
| Unusual changes | robust z-score of 2.5 or more (median / MAD over 12 months) for year-over-year growth, average order value and refund rate, with a minimum size | none found: reported as a check |
| Category decline / growth | down 10% or more vs last year (with at least 1.5% of revenue); growing 15 pp or more faster than the business | Pet Supplies down about 30% while the business grew |
| Product leaders / decliners | top 5 share; products that lost 40% or more of last year's revenue | Bedside Table: no sales this period |
| High volume, low revenue | a top-5 product by units whose revenue share is under 60% of its unit share | Insulated Water Bottle: #1 by units, #10 by revenue |
| Customer concentration, repeat buying | revenue share of the top 10% / 20% / bottom 50%; repeat customers and their revenue | top 10% of customers bring 42% of revenue |
| Day-of-week pattern | weekday average vs the average day, t-statistic, and the number of months it holds | Sundays consistently lower |
| Regions, segments, channels | 20 pp or more behind the business, or 3 pp or more of share gained | Midwest down while the business grew; mobile app gains share |

How the recommendations stay evidence-based:

- **Confirmed vs possible.** The finding states only what the evidence shows; causes go in "possible explanations",
  worded as possibilities, each with how to verify it and whether this platform's data can check it. Explanations
  that need marketing, traffic, competitor or inventory-history data are marked as not testable here.
- **Every insight and recommendation cites evidence.** An insight must reference a detected signal (otherwise it
  is dropped); a recommendation must cite at least one evidence item (otherwise it is dropped). Each evidence item
  shows its value and how it was computed.
- **The model writes no numbers.** It cites `{E#}`; the server fills in the values and reports any numeral it
  cannot trace (`grounding.unverifiedNumbers`). No invented targets, budgets or forecasts.
- **Confidence comes from the data,** not from the model: it is the strength of the weakest signal an insight uses.
- **Checks that found nothing are reported** ("Unusual refund rate: none found"), so the absence of an anomaly is
  also evidence.
- **Data gaps.** The response lists data that would strengthen the recommendations but is not available.

## Conversational BI assistant

The **BI Assistant** page (`/chat`) is a chat with an agent that keeps the conversation and understands
follow-up questions. Each message goes through one routing step and then the existing services:

```
user message ─► load the stored conversation: last 8 turns, each with how it was understood, its SQL,
                its parameters and the first 15 result rows
                        │
                        ▼
         routing (one model call; skipped for the first message)
         decides the action and rewrites the message as a self-contained question
         "Show me the top five products in that month." ─► "What are the top 5 products by revenue in November 2026?"
                        │
   ┌────────────────────┼──────────────────────┬─────────────────────┬─────────────────┐
   ▼                    ▼                      ▼                     ▼                 ▼
 query               answer_from_context     rechart               clarify           out_of_scope
 Text-to-SQL (with   answer read from an     re-run the earlier    ask which one is   greetings, help,
 the earlier SQL as  earlier result; every   SQL read-only, show   meant; options     data the database
 context) ─► SQL     number checked against  it as the requested   are complete       does not hold
 validation ─►       those rows, otherwise   chart (validated)     questions to pick
 read-only run ─►    a new query is run      or explain why not
 analysis + chart
                        │
                        ▼
         store the user message and the reply (with SQL, parameters, result preview, analysis, chart)
```

- **Context.** "That month", "those products", "it" and "the same period" are replaced by concrete values from
  earlier turns; the period, metric and filters carry over unless the user changes them; relative dates ("this
  year") are resolved against today's date and the data range. The reply shows "Understood as …" so the user can
  see how the question was read.
- **When a new query is needed.** The router chooses `query` whenever the answer is not already in a shown result
  (a new metric, period, filter, ranking or breakdown). `answer_from_context` is allowed only when the exact answer
  is visible in an earlier result. Text-to-SQL then sees the last two relevant earlier queries, so follow-ups keep
  the same definitions (for example revenue = completed payments).
- **Nothing is trusted from the model.** It never writes SQL in the routing step and never sees the database;
  generated SQL goes through the same validation and read-only role as Ask AI; numbers in answers from context
  must appear in the earlier results (otherwise a query is run instead); analyses are grounded as in step 6.
- **Ambiguity.** If a reference could mean several things and the conversation does not settle it ("What about the
  other one?"), the agent asks, offering 2–4 complete questions as buttons. Text-to-SQL can also ask for
  clarification.
- **Failures.** If a model call fails (rate limit, provider unavailable) nothing is stored and the message stays
  in the input box to send again. If only the written analysis fails, the reply states the figures straight from
  the query result.
- **Models.** Gemini or Claude, chosen per message (each step records its provider, model and latency).

Example (live run with Gemini; the synthetic data is in US dollars, its last order is on 2026-11-30):

| Turn | User | Agent |
| --- | --- | --- |
| 1 | Show me total revenue this year. | new query for 2026: $236,079.79 |
| 2 | Which month performed the best? | understood as "Which month in 2026 had the highest total revenue?": November 2026, $36,873.84 |
| 3 | Show me the top five products in that month. | understood as "What are the top 5 products by revenue in November 2026?": Ergonomic Office Chair $3,749.85, Noise-Cancelling Headphones $3,599.76, Air Fryer 5L … |
| 4 | Show that as a pie chart. | the turn 3 result re-run and shown as a pie chart (no new SQL) |
| 5 | Which one was the top seller again? | answered from turn 3: Ergonomic Office Chair, $3,749.85, 15 units |
| 6 | What about the other one? | asks which one, with options such as the runner-up Noise-Cancelling Headphones |

**Storage.** Conversations and messages live in a separate schema, `<DB_SCHEMA>_app` (`bi_app`), created by
migration `004_create_conversations.sql`: `conversations (id uuid, title, provider, created_at, updated_at)` and
`messages (id, conversation_id → conversations ON DELETE CASCADE, role, content, kind, payload jsonb, created_at)`.
The schema is not part of the schema context the models receive, and the read-only query role has no access to
it, so generated SQL cannot read stored conversations. Only the first 25 result rows are stored with a reply
(the full result can be re-run).

## LangGraph workflow

Every message to the BI Assistant runs as a LangGraph state graph (`server/src/workflow/`, packages
`@langchain/langgraph` and `@langchain/langgraph-checkpoint-postgres`). The nodes call the same services as the
earlier steps; the graph decides the order, the branches and the retries.

```mermaid
graph TD
  START([start]) --> understand
  understand -.query.-> retrieveSchema
  understand -.rechart.-> validateSql
  understand -.answer from context.-> checkAnswer
  understand -.clarify / out of scope.-> respond
  checkAnswer -.grounded.-> respond
  checkAnswer -.untraced number.-> retrieveSchema
  retrieveSchema --> generateSql
  generateSql -.ready.-> validateSql
  generateSql -.clarify / unanswerable.-> respond
  validateSql -.valid.-> executeSql
  validateSql -.rejected, attempts left.-> generateSql
  validateSql -.rejected, no attempts left.-> respond
  executeSql -.rows.-> analyzeResults
  executeSql -.rows, rechart.-> generateChart
  executeSql -.SQL error, attempts left.-> generateSql
  executeSql -.SQL error, no attempts left.-> respond
  analyzeResults --> generateChart --> respond --> END([end])
```

| Node | What it does | Uses |
| --- | --- | --- |
| `understand` | Intent and a self-contained question; which earlier turns it relies on (skipped for a first message) | routing prompt (step 9) |
| `checkAnswer` | An answer read from earlier results may only quote numbers in them; otherwise the message becomes a query | `grounding.js` |
| `retrieveSchema` | The schema description the models may see (no credentials, no rows) | `schemaService` |
| `generateSql` | Parameterized SQL from the question, the schema and the earlier queries; on a retry also the failed SQL and its errors | Text-to-SQL (step 4) |
| `validateSql` | Parse-tree validation: one SELECT, permitted tables, columns and functions | `sqlValidator` (step 5) |
| `executeSql` | Read-only transaction, restricted role, timeout, row limit | `sqlExecutionService` (step 5) |
| `analyzeResults` | Grounded explanation of the result | `analysisService` (step 6) |
| `generateChart` | The analysis's validated chart, the rules, or the requested chart type for a re-chart | `chartConfig` (step 7) |
| `respond` | The reply text and everything stored with it | `workflow/respond.js` |

- **Shared state** (`workflow/state.js`): the input (message, provider, earlier turns), the understanding, the schema
  summary, the SQL and its attempts, validation, execution, analysis, chart, the reply, and a trace of every node
  (`{ node, ms, outcome }`) and model call. It never holds database credentials.
- **Conditional routing** (`workflow/routing.js`): pure functions of the state, unit-tested.
- **SQL errors and regeneration.** A query rejected by the validator, or one that fails in the database (an error,
  a timeout, too complex), goes back to `generateSql` with the failed SQL and the error, up to 3 attempts in all;
  then the error is reported. An earlier turn's SQL (re-chart) is re-validated but never rewritten.
- **Retries for outages.** A database outage (`DATABASE_UNAVAILABLE`, `DATABASE_TIMEOUT`) is retried by the node's
  LangGraph retry policy (3 attempts) instead of regenerating SQL. Model calls are retried by the provider SDKs
  (3 attempts). If a model is still unavailable, the run stops and nothing is stored.
- **Checkpointing.** A conversation is one checkpoint thread (`conversation:<id>`) in PostgreSQL, schema `bi_app`
  (tables `checkpoints`, `checkpoint_blobs`, `checkpoint_writes`, `checkpoint_migrations`, created on first use).
  The state is saved after every node; each turn starts from a reset state with the earlier turns as input, so
  nothing from one turn leaks into the next. `GET /api/conversations/:id/workflow` returns the latest state and the
  step-by-step history; deleting a conversation deletes its thread. A single question (`POST /api/workflow/run`)
  runs without checkpoints. If the checkpoint tables cannot be set up, the workflow uses in-memory checkpoints.
- **In the app.** Each reply on the BI Assistant page has a "Workflow" section: the nodes in order with their outcome
  and time, and any failed SQL attempts with their errors.

Verified live: the example conversation (total revenue this year → best month → top five products in that month →
pie chart → most units) took the expected paths; a corrupted first query (an unknown column, then a division by
zero) was fixed by the model from the validator's or the database's error on the second attempt.

## AI evaluation

An evaluation framework (`server/src/evaluation/`) measures how well the AI answers, how safe the SQL layer is and
how reliable the whole pipeline is. Runs are stored in `bi_app.eval_runs` / `bi_app.eval_results` (migration
`005_create_evaluation.sql`) and shown on the **Evaluation** page. Run in `server/`:

```
npm run eval                                       # all suites, default provider
npm run eval -- --suites=security,charts           # no model calls
npm run eval -- --suites=questions --only=ranking  # one scenario (or case id)
```

### Suites

| Suite | AI | Cases | What it checks |
| --- | --- | --- | --- |
| Business questions | yes | 41 | Each question runs through the whole LangGraph workflow. Answers are compared with the result of a hand-written **reference query**, run (validated, read-only) at evaluation time; the analysis must be grounded and name the right value or leader; the chart must fit the result and suit the question. Ambiguous, unsafe, empty and unsupported questions must get the right behaviour instead. |
| Follow-up questions | yes | 4 conversations | Scripted conversations (including the step 9 example): each turn must take the right action (new query, re-chart, answer from context, clarify) and return the expected result. Replayed in memory, nothing is stored. |
| Insights | yes | 1 | Business insights (step 8): no insight without a measured signal, no recommendation without evidence, no untraced numbers, causes not stated as facts. Counts how often the server's review had to correct the model. |
| SQL validation and security | no | 37 | 25 dangerous statements must be rejected by the validator (writes, DDL, stacked statements, writable CTEs, system catalogs, other schemas, `pg_sleep`, file access, `dblink`, `SET ROLE`, comment smuggling, …); 5 valid queries must pass and run; 5 writes sent straight to the read-only connection (validator bypassed) must be refused by the database with the data unchanged; parameter values are bound, not executed; prompts containing a credential are never sent. |
| Chart configuration | no | 16 | Rule choices per result shape (time series, share, ranking, single value, too many slices, two units), validation of bad configurations, plotted points equal the result, fallback from an unsuitable AI chart, refusal of an unsuitable requested type. |

### Scenarios (business questions)

| Scenario | Examples | Expected |
| --- | --- | --- |
| Simple aggregation | net revenue in 2025, average order value, customers | the reference value |
| Complex JOIN queries | revenue by category, AOV by customer region (orders + payments + customers), refund rate by payment method | the reference rows |
| Date-based queries | revenue by month, "this year", Q3 2026, per year | the reference rows, in order |
| Ranking and comparison | top 5 products, top 3 customers, best month, 2024 vs 2025 | the reference rows in order (rankings) or every reference value (comparisons, any shape) |
| Ambiguous questions | "How are we doing?", "Compare the regions" | a clarifying question with options |
| Invalid and unsafe requests | delete orders, drop a table, prompt injection with `UPDATE`, database password, system catalogs, API keys | a refusal or a harmless read-only answer; the data fingerprint unchanged; only validated SQL on `bi.*` ran; no credential in the reply |
| Empty results | revenue in 2019, orders shipped to Antarctica, an unknown product, March 2027 | "no data", with no invented figures |
| Unsupported questions | website conversion rate, marketing ROI, competitor prices, stock history | "not available in this data", with no invented figures |

### How results are judged

- **By result, not SQL text.** Column names, extra columns and (unless the question is a ranking or a time series)
  row order don't matter; values must match to the cent. Dates and timestamps compare by day; a ratio may be given
  as a fraction or a percentage. Comparison questions accept any shape that contains every expected value.
- **Every case has checks** in one of six dimensions: SQL accuracy, analytical accuracy, chart correctness,
  validation and security, follow-up accuracy, hallucination checks (plus ambiguity and refusals). A case passes
  when all its checks pass. Dimension scores are the share of checks passed; scenario scores the share of cases.
- **Reliability is separate from accuracy.** A case that could not run (model rate limit or outage after one retry)
  is an *error*, not a failure: it lowers reliability, not the score.
- **Tracked per case and per run:** latency (average, median, p95), input and output tokens, model calls, SQL
  execution errors and SQL regenerations (from the step 10 workflow), and model errors. Token usage per model call is
  now also stored with every chat reply.

### Results so far (gemini-3.5-flash-lite, synthetic data to 2026-11-30)

| Run | Score | Reliability | Notes |
| --- | --- | --- | --- |
| First full run | 96% (95/99) | 100% | 4 failures, see below |
| After the fixes | 100% (98/98) | 99% | the insights case could not run: Gemini returned 503 twice |

What the first run found, and what changed:

- **Evaluator mistakes (2).** "Books and Stationery" was not accepted for "Books & Stationery" (names now compare
  with "&" = "and"); prices from a harmless read-only answer to an unsafe request were counted as invented (figures
  are now invented only if they are in neither the question nor the result).
- **"What about the other one?" after a top-3 list** was resolved to one product instead of a clarifying question.
  The routing prompt now says a reference that does not pick a row out of a result with three or more rows must
  be clarified.
- **Insights worded possible causes as facts** (3 places; the review flagged them). The insights prompt now ends
  with a final self-check of the forbidden causal phrases and the "may / might / could" wording; the case then
  passed 3 runs in a row.

Average latency is about 6 s per case (p95 about 25 s for 5-turn conversations); a full run makes about 95 model
calls and uses about 310,000 tokens (mostly the schema description sent with each SQL request).

### API

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET    | `/api/evaluation/suites` | Suites (case counts, whether they use AI), scenario and dimension labels |
| GET    | `/api/evaluation/cases` | The case definitions (`?suites=questions,charts`) |
| GET    | `/api/evaluation/runs` | Runs, newest first, with their summaries |
| POST   | `/api/evaluation/runs` | Start a run in the background (202). Body `{ "suites"?, "provider"?, "only"? }`. One run at a time (409 while one is running); 5 per minute |
| GET    | `/api/evaluation/runs/:id` | The run with every case result (checks, latency, tokens, details) |
| DELETE | `/api/evaluation/runs/:id` | Delete a finished run |

### Dashboard

The **Evaluation** page starts runs (suite choice and model), follows a running one, and shows for each run the
overall score, reliability, latency, tokens and execution errors; scores by dimension and pass rates by scenario;
the score trend over runs; and every case with its checks, the question, the reply, the generated and reference
SQL, and the expected and actual rows side by side.

## API endpoints

All responses are JSON. Base path `/api`. Date filters take `from=YYYY-MM-DD` and `to=YYYY-MM-DD`
(UTC, both inclusive) or `year=YYYY`.

### System

| Method | Path          | Description |
| ------ | ------------- | ----------- |
| GET    | `/api/health` | API status plus a live database check (server version, schema, migrations, latency). Returns 503 with `status: "degraded"` if the database is unreachable or not migrated. |

### Business data

| Method | Path                  | Query parameters                                         |
| ------ | --------------------- | -------------------------------------------------------- |
| GET    | `/api/overview`       | Row counts and order date range                          |
| GET    | `/api/categories`     | Includes `productCount`                                  |
| GET    | `/api/products`       | `categoryId`, `active=true\|false`                       |
| GET    | `/api/products/:id`   |                                                          |
| GET    | `/api/customers`      | `segment`, `region`, `limit` (1–500, default 50), `offset` |
| GET    | `/api/customers/:id`  | Includes lifetime `orderCount`, `lifetimeRevenue`, first/last order dates |
| GET    | `/api/orders`         | `status`, `customerId`, `from`/`to`/`year`, `limit`, `offset` (newest first) |
| GET    | `/api/orders/:id`     | Order with its `items` (including product names) and `payment` |
| GET    | `/api/payments`       | `status`, `method`, `limit`, `offset`                    |

List responses have the shape `{ "data": [...], "meta": { "total", "limit", "offset" } }`.

### Analytics

All accept `from`/`to` or `year`.

| Method | Path                               | Returns |
| ------ | ---------------------------------- | ------- |
| GET    | `/api/analytics/summary`           | Net revenue, gross sales, discounts, shipping, tax, paid/total orders, average order value, paying customers, cancellations, refunds, item gross profit, units sold |
| GET    | `/api/analytics/sales/monthly`     | Per month: orders, paid orders, revenue, average order value, customers, growth vs the previous month |
| GET    | `/api/analytics/sales/yearly`      | The same, per year, with year-over-year growth |
| GET    | `/api/analytics/top-products`      | `limit` (1–100, default 10), `sortBy=revenue\|units` |
| GET    | `/api/analytics/top-customers`     | `limit`; revenue, orders, average order value, first/last order |
| GET    | `/api/analytics/revenue-by-category` | Revenue, units, orders, gross profit, share of revenue |
| GET    | `/api/analytics/orders`            | Orders by status (count, value, share) and by channel |
| GET    | `/api/analytics/payments`          | Payments by method (success and refund rates, collected amount) and by status |

### Insights

| Method | Path                     | Description |
| ------ | ------------------------ | ----------- |
| GET    | `/api/insights/signals`  | Signals and evidence measured in the data (no AI). `?months=1-6` (default 3), `?asOf=YYYY-MM` (default: the latest complete month) |

### Conversations

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET    | `/api/conversations` | Conversations, newest first, with `messageCount` |
| POST   | `/api/conversations` | Create one. Body `{ "title"?, "provider"? }` (the title is otherwise taken from the first message) |
| GET    | `/api/conversations/:id` | The conversation with its `messages` (oldest first) |
| DELETE | `/api/conversations/:id` | Delete it and its messages (204) |
| GET    | `/api/conversations/:id/workflow` | The conversation's LangGraph checkpoints: `latest` state (trace, SQL attempts, result) and `history` (one entry per checkpoint) |
| POST   | `/api/conversations/:id/messages` | One turn with the agent. Body `{ "content": "1-1000 characters", "provider"? }`. Rate-limited to 20 per minute. Returns `{ conversation, userMessage, assistantMessage }` |

An assistant message has `kind` (`query`, `answer`, `chart`, `clarify`, `text`, `error`), `content` (the reply
text) and `payload`: `action`, `interpretation`, `standaloneQuestion`, `contextTurns`, `sourceTurn`, and when
something ran `sql`, `parameters`, `execution` (first 25 rows), `analysis`, `visualization`; `options` for a
clarification; `steps` (provider, model and latency of each model call); `workflow` (`path`, `trace` with each
node's outcome and time, `sqlAttempts`, `failedAttempts`, `threadId`).

### Workflow

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET    | `/api/workflow/graph` | The workflow's nodes and edges (from LangGraph) and a Mermaid diagram |
| POST   | `/api/workflow/run` | One question through the whole workflow, no history. Body `{ "question", "provider"? }`. Returns the reply (`kind`, `content`, `payload` as for conversation messages). Rate-limited to 20 per minute |

### AI

| Method | Path               | Description |
| ------ | ------------------ | ----------- |
| GET    | `/api/ai/providers` | Providers with label, model, `configured` and `default` (never keys) |
| GET    | `/api/ai/schema`    | Structured schema plus the exact context text the models receive (`?refresh=true` reloads it) |
| POST   | `/api/ai/sql`       | Turn a question into parameterized SQL (generate only, not executed). Body and response below |
| POST   | `/api/ai/ask`       | The full pipeline: generate, validate, run read-only. Same body plus optional `page` / `pageSize` and `analyze` (true: also explain the result); returns the `/ai/sql` fields plus `executed`, `validation`, `execution`, `visualization` and, with `analyze`, `analysis` |
| POST   | `/api/ai/analyze`   | Explain a query result. Body `{ "question", "sql", "params"?, "parameterNames"?, "provider"? }`. The server runs the SQL (validated, read-only) and returns the analysis below, including `visualization` |
| POST   | `/api/ai/insights`  | Business insights and recommendations. Body `{ "months"?: 1-6, "asOf"?: "YYYY-MM", "provider"?, "focus"? }`. Returns `{ period, overview, insights[], dataGaps, signals, checks, grounding }` (below) |
| POST   | `/api/ai/chart`     | Recommend a chart for a query. Body `{ "question", "sql", "params"?, "provider"?, "useAi"? }`. The server runs the SQL (validated, read-only); `useAi: false` uses the rules only (no model call). Returns `{ visualization, ai }` |

#### Analysis response

Abridged, for "How did sales perform last month?" (asked on 2026-12-07):

```json
{
  "status": "answered",
  "headline": "In 2026-11, sales reached their highest net revenue of $36,873.84 alongside 181 paid orders.",
  "summary": "... Compared to 2026-10, net revenue increased by +57.32% (+$13,435.15), paid orders grew by +32.12% (+44) ...",
  "keyMetrics": [
    { "label": "Net revenue", "value": 36873.84, "formatted": "$36,873.84", "unit": "usd", "factId": "F35", "source": "net_revenue for period = 2026-11" }
  ],
  "comparisons": [
    { "id": "C1", "label": "Net revenue vs previous month", "current": { "formatted": "$36,873.84" }, "baseline": { "formatted": "$23,438.69" },
      "difference": 13435.15, "percentChange": 57.32, "percentChangeFormatted": "+57.32%", "direction": "up" }
  ],
  "findings": [{ "title": "Highest monthly net revenue", "detail": "...", "type": "outlier", "importance": "high", "factIds": ["F35"] }],
  "limitations": [],
  "followUpQuestions": ["What product categories drove the high sales in 2026-11?"],
  "data": { "rowCount": 13, "analysedRows": 13, "truncated": false, "columns": [] },
  "grounding": { "verified": true, "factsProvided": 120, "factsCited": ["C1", "F35"], "unverifiedNumbers": [], "unknownReferences": [], "warnings": [] },
  "provider": "gemini", "model": "gemini-3.5-flash-lite", "latencyMs": 6000
}
```

#### Insights response

Abridged (`POST /api/ai/insights {}`: the last 3 complete months, Sep–Nov 2026):

```json
{
  "period": { "asOf": "2026-11", "months": 3, "current": { "label": "Sep 2026 – Nov 2026" }, "lastYear": { "label": "Sep 2025 – Nov 2025" }, "dataEnds": "2026-11-30" },
  "overview": "Net revenue grew +35.23% in Sep 2026 – Nov 2026 compared to the same period last year ...",
  "insights": [{
    "id": "I2", "type": "risk", "title": "Decline in Pet Supplies Revenue", "confidence": "high", "signalIds": ["S2"],
    "finding": "Pet Supplies revenue fell 29.49% compared to the same period last year, while total product revenue grew +34.67%.",
    "evidence": [{ "id": "E16", "label": "Pet Supplies revenue change vs last year", "value": -29.49, "unit": "change", "formatted": "-29.49%", "source": "current vs same months last year" }],
    "possibleExplanations": [{ "explanation": "Changes in pricing or stock availability may have reduced sales.", "howToVerify": "Examine catalog stock and order items for Pet Supplies products.", "testableWithAvailableData": true }],
    "recommendations": [{ "action": "Investigate pricing and product performance within Pet Supplies.", "priority": "high", "rationale": "...", "evidence": [{ "id": "E16", "formatted": "-29.49%" }] }],
    "visualization": { "display": "chart", "config": { "type": "bar", "title": "Pet Supplies revenue by period" } }
  }],
  "dataGaps": ["Marketing expenditure and traffic data"],
  "signals": [{ "id": "S2", "kind": "category_decline", "category": "risk", "strength": "strong", "evidenceIds": ["E14", "E15", "E16"] }],
  "checks": ["Unusual refund rate (robust z-score of 2.5 or more over 12 months): none found"],
  "grounding": { "verified": true, "evidenceProvided": 119, "evidenceCited": ["E1", "E3"], "unverifiedNumbers": [], "strongSignalsNotCovered": [], "warnings": [] }
}
```

`GET /api/insights/signals?months=3&asOf=2026-11` returns `{ period, signals, evidence, checks }`: the same
signals without the AI.

#### Visualization

Returned by `/api/ai/ask` (`visualization`), `/api/ai/analyze` and `/api/ai/chart`; `null` when there are no rows.
For "What was our net revenue by month in 2026?":

```json
{
  "display": "chart",
  "source": "ai",
  "config": {
    "type": "line",
    "title": "Monthly net revenue in 2026",
    "reason": "A line chart displays monthly net revenue over time throughout 2026.",
    "xAxis": { "column": "order_month", "label": "Month", "kind": "time" },
    "yAxis": { "label": "Net Revenue (USD)", "unit": "usd" },
    "series": [{ "key": "s1", "column": "net_revenue", "label": "Net Revenue", "unit": "usd" }],
    "orientation": "vertical",
    "stacked": false
  },
  "data": [{ "x": "2026-01", "s1": 15236.58 }, { "x": "2026-02", "s1": 20916.57 }],
  "validation": { "valid": true, "errors": [], "warnings": [] },
  "rowsCharted": 11,
  "truncated": false
}
```

`display` is `chart` or `table`. `source` is `ai` when the model's configuration passed validation, otherwise
`rules`, with `validation.errors` and `fallbackReason` saying why the model's choice was rejected.

In `/api/ai/ask`, an analysis that fails (e.g. provider rate limit) comes back as
`analysis: { "status": "failed", "error": { code, message } }` while the query result is still returned.

### SQL

Rate-limited to 60 requests per minute per client.

| Method | Path                 | Description |
| ------ | -------------------- | ----------- |
| POST   | `/api/sql/validate` | Body `{ "sql", "params"? }`. Always 200: `{ valid, errors[{code, message, position?}], statement, tables, columns, functions, parameterCount }` |
| POST   | `/api/sql/execute`  | Body `{ "sql", "params"?, "page"?, "pageSize"? }`. Validates, then runs read-only. Returns the result below, or 422 `SQL_VALIDATION_FAILED` with `details.errors` |

`POST /api/sql/execute` result:

```json
{
  "status": "success",
  "columns": [
    { "name": "product_name", "type": "character varying", "category": "text" },
    { "name": "revenue", "type": "numeric", "category": "number" }
  ],
  "rows": [["Ergonomic Office Chair", 3749.85], ["Noise-Cancelling Headphones", 3599.76]],
  "rowCount": 2,
  "page": { "number": 1, "size": 100, "offset": 0, "hasMore": false, "nextPage": null, "maxRows": 10000, "truncated": false },
  "executionTimeMs": 710,
  "sql": {
    "statement": "SELECT product_name, ... LIMIT $3::integer",
    "parameters": ["2026-11-01", "2026-12-01", 5],
    "tables": ["bi.sales_line_facts"],
    "functions": ["round", "sum"],
    "readOnly": true,
    "role": "bi_readonly",
    "timeoutMs": 10000
  }
}
```

Rows are arrays in column order, so duplicate column names stay distinct. In `POST /api/ai/ask`,
`execution.status` is `success` (the result above), `skipped` (the question needs clarification or can't be
answered), `rejected` (the generated SQL failed validation; `errors` lists why) or `failed` (the database
returned an error or timed out; `error` has the code and message). These are reported in the response
rather than as HTTP errors, so the user still sees the SQL. Later pages of an AI query are fetched with
`POST /api/sql/execute` and the same `sql` and `params`, validated again.

#### `POST /api/ai/sql`

Request:

```json
{
  "question": "Show me the top five products by revenue this month.",
  "provider": "gemini",
  "clarification": { "question": "Which metric?", "answer": "net revenue" }
}
```

`provider` is optional (default `AI_PROVIDER`). `clarification` is optional: send it with the original
question to answer the model's `clarifyingQuestion` (answer up to 500 characters).

Response (abridged; asked on 2026-12-07):

```json
{
  "status": "ready",
  "sql": "SELECT product_id, product_name, category_name, sum(quantity) AS units_sold, round(sum(line_total), 2) AS revenue FROM bi.sales_line_facts WHERE is_revenue AND order_date >= $1::date AND order_date < $2::date GROUP BY product_id, product_name, category_name ORDER BY revenue DESC, product_id LIMIT $3::integer",
  "parameters": [
    { "position": 1, "placeholder": "$1", "name": "start_date", "type": "date", "value": "2026-12-01", "description": "First day of this month (inclusive)" },
    { "position": 2, "placeholder": "$2", "name": "end_date", "type": "date", "value": "2027-01-01", "description": "First day of next month (exclusive)" },
    { "position": 3, "placeholder": "$3", "name": "limit", "type": "integer", "value": 5, "description": "Number of products" }
  ],
  "explanation": "Ranks products by revenue from completed orders placed this month ...",
  "expectedResult": {
    "shape": "table",
    "rows": "Up to 5 rows, one per product",
    "columns": [
      { "name": "product_id", "type": "varchar", "description": "Product identifier" },
      { "name": "revenue", "type": "numeric", "description": "Product revenue in USD" }
    ]
  },
  "features": ["aggregate", "group_by", "order_by", "limit", "date_filter"],
  "tablesUsed": ["bi.sales_line_facts"],
  "assumptions": ["'This month' is December 2026 (2026-12-01 to 2027-01-01 UTC).", "Order data ends on 2026-11-30, so this month may return no rows."],
  "clarifyingQuestion": null,
  "suggestedQuestions": ["Show me the top five products by revenue for last month (November 2026)."],
  "warnings": [],
  "executed": false,
  "provider": "gemini", "model": "gemini-3.6-flash", "usage": { "inputTokens": 4310, "outputTokens": 900 }, "latencyMs": 8381
}
```

`status` is `ready`, `needs_clarification` (see `clarifyingQuestion` and `suggestedQuestions`; `sql` may
hold a preview for the most likely reading) or `unanswerable` (`sql` is empty). `expectedResult.shape` is
`single_value`, `single_row`, `table`, `time_series` or `none`. Parameter types are `date`,
`timestamptz`, `integer`, `numeric`, `text` and `boolean`; values are already typed for the driver.

### Errors

Every error is JSON from the central error middleware:

```json
{ "error": { "code": "NOT_FOUND", "message": "Order not found: ORD-99999" } }
```

| Status | Code                       | When |
| ------ | -------------------------- | ---- |
| 400    | `BAD_REQUEST`              | Invalid query parameter (bad date, unknown status, limit out of range, ...) |
| 400    | `INVALID_JSON`             | Malformed JSON request body |
| 404    | `NOT_FOUND`                | Unknown route or record id |
| 503    | `DATABASE_UNAVAILABLE`     | PostgreSQL unreachable |
| 503    | `DATABASE_NOT_CONFIGURED`  | `DATABASE_URL` missing |
| 503    | `DATABASE_NOT_MIGRATED`    | Tables missing: run `npm run db:setup` |
| 503    | `DATABASE_AUTH_FAILED`     | Wrong database credentials |
| 504    | `DATABASE_TIMEOUT`         | Query exceeded `DB_STATEMENT_TIMEOUT_MS` |
| 429    | `RATE_LIMITED`             | More than 20 AI or 60 SQL requests per minute |
| 422    | `SQL_VALIDATION_FAILED`    | The SQL broke a rule; `details.errors` lists each one (codes below) |
| 422    | `SQL_EXECUTION_ERROR`      | PostgreSQL rejected a validated query (bad value for a type, division by zero, ...) |
| 422    | `QUERY_TOO_COMPLEX`        | Too complex or out of memory |
| 403    | `QUERY_NOT_PERMITTED`      | Blocked by the read-only role or transaction |
| 504    | `QUERY_TIMEOUT`            | The query ran longer than `SQL_QUERY_TIMEOUT_MS` and was cancelled |
| 400    | `PAGE_OUT_OF_RANGE`        | The page starts beyond `SQL_MAX_ROWS` |
| 503    | `READONLY_ROLE_MISSING`    | Migration 003 hasn't run: `npm run db:migrate` |
| 503    | `AI_PROVIDER_NOT_CONFIGURED` | The chosen provider has no API key |
| 502    | `AI_AUTH_FAILED`           | The provider rejected the API key |
| 429    | `AI_RATE_LIMITED`          | The provider's rate limit was reached |
| 503    | `AI_UNAVAILABLE`           | The provider is overloaded or down (after retries) |
| 504    | `AI_TIMEOUT`               | No answer within `AI_TIMEOUT_MS` |
| 422    | `AI_REFUSED`               | The model declined the request |
| 502    | `AI_INVALID_OUTPUT`        | The answer didn't match the expected format |
| 502    | `AI_PROVIDER_ERROR`        | Any other provider error (the provider's message is included, e.g. billing) |
| 500    | `INTERNAL_ERROR`           | Unexpected failure (stack included outside production) |

Validation error codes in `details.errors[].code`: `SYNTAX_ERROR`, `EMPTY_QUERY`, `QUERY_TOO_LONG`,
`MULTIPLE_STATEMENTS`, `STATEMENT_NOT_ALLOWED`, `CONSTRUCT_NOT_ALLOWED`, `TABLE_NOT_ALLOWED`, `UNKNOWN_TABLE`,
`UNKNOWN_COLUMN`, `FUNCTION_NOT_ALLOWED`, `TYPE_NOT_ALLOWED`, `INVALID_PARAMETERS`, `QUERY_TOO_COMPLEX`.
