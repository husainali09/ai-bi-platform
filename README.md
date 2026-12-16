# AI Business Intelligence Platform

Ask a business question in plain English and get the answer with the SQL, an explanation and a chart.

For example, ask *"Show me total revenue this year"*, then *"Which month performed the best?"*, then *"Show me the top five products in that month"*. The assistant remembers the conversation, writes a safe database query for each question and explains the result.

> This is a demo project. The data is a made-up online store with 500 customers and 3,982 orders.

## What it does

- **BI Assistant:** a chat that understands follow-up questions such as "that month" or "show that as a pie chart".
- **Ask AI:** one question at a time, showing the SQL, its values and the assumptions made.
- **Insights:** finds trends, unusual changes and risks in the data, then suggests actions with evidence.
- **Dashboard and analytics:** revenue, orders, products and customers.
- **Evaluation:** tests the AI and shows its scores, speed and token use.

## How a question is answered

```mermaid
flowchart TD
    Q[Question] --> U[Understand it, using the earlier chat]
    U -->|unclear| C[Ask the user which meaning is right]
    U -->|needs data| S[Read the database structure]
    S --> G[AI writes the SQL]
    G --> V[Check the SQL is safe]
    V -->|not allowed| G
    V -->|safe| E[Run it read-only]
    E -->|error| G
    E -->|rows| A[Explain the result]
    A --> H[Choose a chart]
    H --> R[Answer]
```

This is a simplified view of the LangGraph workflow. If a query is rejected or fails, the AI gets the error and tries again, up to 3 attempts in all. Progress is saved in PostgreSQL after every step.

## The AI parts

| Part | How it is used |
| --- | --- |
| **Text-to-SQL** | The AI gets the database structure and business definitions, never the connection details |
| **LangGraph** | Runs the steps, retries failed queries and saves progress |
| **Clarifying questions** | If a question has more than one meaning, the assistant asks instead of guessing |
| **Grounded answers** | The server calculates the figures from the real rows. The AI refers to them, and figures that don't match the data are flagged |
| **Charts** | The AI suggests a chart, and the server checks that it fits the data |
| **Two AI providers** | Gemini or Claude, chosen in the app |

## How AI-written SQL is kept safe

Each layer protects the database on its own:

1. **Checked by a real parser.** PostgreSQL's own parser reads the query. Only a single `SELECT` is allowed.
2. **Allow-list.** Only approved tables, columns and functions can be used.
3. **Values kept separate.** Values from the question are never placed in the SQL text.
4. **Read-only access.** Queries run in a read-only transaction, as a database role that can only read.
5. **Limits.** Every query has a time limit and a row limit.

## Evaluation results

The evaluation has 99 cases: business questions, follow-up chats, insights, SQL security and charts. Answers are compared with the results of hand-written queries.

| Full run (`gemini-3.5-flash-lite`) | Passed | Failed | Could not run |
| --- | --- | --- | --- |
| First | 95 | 4 | 0 |
| After fixes | 98 | 0 | 1 (Gemini was unavailable) |

## Tech stack

| Layer | Technology |
| --- | --- |
| Client | React 19, TypeScript, Vite 8, React Router 7, Recharts |
| Server | Node.js, Express 5, Zod |
| AI | LangGraph, Gemini, Claude |
| Database | PostgreSQL (Supabase works) |

## Project structure

```text
ai-bi-platform/
├── client/
│   └── src/            Pages, components, charts and API calls
├── server/
│   ├── scripts/        Sample data generator and evaluation command
│   ├── src/
│   │   ├── workflow/   LangGraph workflow
│   │   ├── ai/         AI providers, prompts and database context
│   │   ├── sql/        SQL safety checks
│   │   ├── analysis/   Figures calculated from the results
│   │   ├── charts/     Chart rules
│   │   ├── insights/   Trend and risk detection
│   │   ├── evaluation/ AI test cases and scoring
│   │   └── db/         Database setup and sample data loading
│   └── test/           Automated tests
└── docs/DETAILS.md     Full documentation
```

## Run it on your computer

**You need**

- Node.js 22.12 or newer
- A PostgreSQL database, such as a free Supabase project
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey), or an Anthropic API key

**1. Start the server**

```bash
cd server
npm install
cp .env.example .env
```

Open `server/.env` and fill in `DATABASE_URL` and `GOOGLE_API_KEY`. To use Claude instead, fill in `ANTHROPIC_API_KEY` and set `AI_PROVIDER=claude`. Then run:

```bash
npm run db:setup   # first time only: creates the tables and loads the sample data
npm run dev
```

The server runs on http://localhost:3001.

**2. Start the client, in a second terminal**

```bash
cd client
npm install
npm run dev
```

Open http://localhost:5174.

### Try these questions

- Show me total revenue this year.
- Which month performed the best?
- Show me the top five products in that month.
- Show that as a pie chart.

## Test it

Run these in the `server` folder.

```bash
npm test           # 140 automated tests, no database or AI key needed
npm run eval       # the AI evaluation (makes real AI calls)
```

## More details

[docs/DETAILS.md](docs/DETAILS.md) covers the database, every API endpoint, all settings and how each part works. The app has no login, so add one before putting it online.

## Author

**Husain Aalwala**, [husainaalwala.tech](https://husainaalwala.tech)
