# LeadIQ — Explainable Lead Scoring with Gemini API

LeadIQ is a free, full-stack portfolio project built with **Next.js (App Router)**, **TypeScript**, **Zod**, **SQLite (`node:sqlite`)**, and **Google Gemini (`@google/genai`)**. It lets you upload a CSV or Excel (`.xlsx`) lead list, map columns, customize scoring criteria and weights, and receive **explainable, evidence-backed heuristic lead scores** with CSV export.

> **Important honesty note:** Scores are **heuristic assessments** based on the uploaded data and your criteria. They are **not** guaranteed predictions of sales or conversion.

*(Note: Both Razorpay payment functionality and external n8n workflows have been intentionally removed so the architecture stays simple, direct, and free to use.)*

---

## Architecture & End-to-End Flow

```text
Browser (Next.js App Router UI)
  │
  ├── 1. Upload CSV/.xlsx or load fictional demo ──► POST /api/parse
  │      (detects columns, previews rows, suggests mapping)
  │
  ├── 2. Confirm mapping + criteria + weights ────► POST /api/jobs
  │      (validates with Zod, detects duplicates, saves job + leads to SQLite,
  │       returns 202 Accepted with signed HttpOnly session cookie)
  │
  ├── 3. Server-side async runner (lib/asyncJobRunner.ts)
  │      ├── provider = "gemini" ► Direct Google Gemini API call (@google/genai)
  │      │                         with timeout & bounded retry (429/5xx/timeout)
  │      └── provider = "mock"   ► Deterministic local rule-based fallback
  │                                (used when GEMINI_API_KEY is not set; clearly labeled)
  │
  ├── 4. Validate & score deterministically (lib/scoring.ts)
  │      (Zod validates leadId + criterion scores [0–100 or null];
  │       backend calculates weighted total; missing required scores -> `needs_review`)
  │
  ├── 5. Poll progress & review results ──────────► GET /api/jobs/[id]
  │      (owner-verified by signed session cookie; retry via POST .../retry)
  │
  └── 6. Export CSV ──────────────────────────────► GET /api/jobs/[id]/export
         (preserves original uploaded columns + formula-injection protection)
```

---

## How Scoring Works

The backend — **not Gemini** — computes every final score:

1. Users define criteria (name, description, weight, required flag). Defaults:
   - **Role & Decision Authority** (weight `30`)
   - **Company & Industry Fit** (weight `25`)
   - **Stated Need & Timing** (weight `30`)
   - **Actionable Contact Completeness** (weight `15`)
2. For each lead, Gemini returns structured JSON with:
   - `leadId` (must match the requested lead)
   - `criterionScores`: array of `{ criterionId, rawScore (0–100 or null), evidence, evidenceSource, missingInfo, uncertain }`
   - `explanation`, `userProvidedFacts`, `modelInferences`, `missingInformation`
3. Weights are normalized to sum to `100%` (preventing division by zero). The backend computes:

```text
finalScore = sum(criterionScore × criterionWeight) / sum(criterionWeights)
```

rounded to **1 decimal place** (`0.1`).

4. **Missing data is never silently treated as zero:** if a required criterion returns `null` (insufficient evidence), is omitted, fails Zod validation, or the row lacks identifying fields, the backend sets `finalScore = null` and marks the lead `needs_review`.
5. Priority thresholds (configurable via env vars):
   - **High:** `75–100` (`PRIORITY_HIGH_THRESHOLD`)
   - **Medium:** `50–74.9` (`PRIORITY_MEDIUM_THRESHOLD`)
   - **Low:** below `50`
   - **Needs review:** `finalScore` is `null`

---

## Setup & Environment Variables

### Requirements
- **Node.js 22+** (tested on Node `v24.13.0`, which includes built-in `node:sqlite`)
- **npm**

### Install & Run
```bash
npm install
cp .env.local.example .env.local
npm run dev
```
Open `http://localhost:3000`.

### Setting Up Gemini API
1. Create a key at [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Add it to `.env.local` (server-side only — never prefix with `NEXT_PUBLIC_`):
   ```env
   GEMINI_API_KEY=your_actual_key_here
   GEMINI_MODEL=gemini-2.5-flash
   SCORING_PROVIDER=gemini
   ```
3. Verify connectivity:
   ```bash
   npm run test:gemini
   ```

When `GEMINI_API_KEY` is omitted or still a placeholder, the server runs in clearly labeled **Local Mock Mode** (`provider = "mock"`).

### All Environment Variables

| Variable | Required? | Default | Purpose |
| --- | --- | --- | --- |
| `SCORING_PROVIDER` | No | auto (`gemini` if key set, else `mock`) | `"gemini"` or `"mock"` |
| `GEMINI_API_KEY` | For real LLM | — | Google Gemini API key (server-only) |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model name |
| `SESSION_SECRET` | Recommended | ephemeral random secret | HMAC-SHA256 secret for signing `ls_session` cookies |
| `DATABASE_PATH` | No | `./data/lead-score.db` | Local SQLite database file path |
| `PRIORITY_HIGH_THRESHOLD` | No | `75` | Minimum score for `high` priority |
| `PRIORITY_MEDIUM_THRESHOLD` | No | `50` | Minimum score for `medium` priority |
| `TAVILY_API_KEY` | Optional | — | Enables opt-in public company web research |
| `MAX_UPLOAD_SIZE_MB` | No | `5` | Max upload size |
| `MAX_LEADS_PER_JOB` | No | `500` | Max rows per job |
| `MAX_WEB_RESEARCH_LEADS` | No | `20` | Cap on external search calls per job |
| `PER_LEAD_TIMEOUT_MS` | No | `25000` | Per-lead timeout in ms |
| `GEMINI_MAX_RETRIES` | No | `2` | Bounded retries for 429/5xx/timeout errors |

---

## Trying the Fictional Demo Data

1. Start the app with `npm run dev` and open `http://localhost:3000`.
2. Click **"Load fictional demo dataset (10 rows)"** (or download [`public/demo-leads.csv`](public/demo-leads.csv) and upload it).
3. Review auto-detected column mappings, edit criteria/weights if desired, and click **"Start scoring job"**.
4. Inspect progress, filter by priority/review/duplicates, click any row to see the exact weighted math breakdown, and export to CSV.

---

## Data Storage, Privacy & Security

- **Where data is stored:** Uploaded files are parsed in memory and **not** written to disk. Jobs and lead results are stored locally in SQLite at `DATABASE_PATH` (default `./data/lead-score.db`, excluded from git via `.gitignore`). To delete data, click the trash icon on any job or remove `./data/lead-score.db`.
- **External data sharing:** When `SCORING_PROVIDER=gemini`, submitted lead rows, mapped fields, and criteria are sent server-side to the Google Gemini API. In optional web research mode (disabled unless `TAVILY_API_KEY` is set and the user checks the disclosure box), only `company`, `industry`, and `website` domain are sent — never personal emails or notes.
- **No secret exposure or PII logging:** API keys stay strictly on the server; the runner does not log full lead files or keys.
- **Session isolation:** Each browser gets an HMAC-signed `HttpOnly` cookie (`ls_session`). Every job read, retry, export, delete, and chat request verifies `owner_id === session.userId`.
- **CSV export safety:** Cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'` to mitigate spreadsheet formula injection.

---

## Running Tests & Evaluation

```bash
npm run test        # Unit & integration tests (node:test via tsx)
npm run eval        # Deterministic mock evaluation harness (5 fictional cases)
npm run lint        # ESLint
npm run typecheck   # TypeScript check (tsc --noEmit)
npm run build       # Next.js production build
```

With a valid `GEMINI_API_KEY` configured, you can run a real small evaluation:
```bash
npx tsx eval/run-eval.ts --gemini
```

### What Was Tested Real vs. Mocked
- **Tested with deterministic mocks / unit tests:** CSV & `.xlsx` parsing, invalid files, column mapping, duplicate detection, weight normalization, `null`/missing criterion handling (`needs_review`), `leadId` mismatch rejection, SQLite persistence across reopen, session ownership isolation, retry reset, formula-safe CSV export, and removal of Razorpay and n8n files.
- **NOT tested live in this environment:** Real Gemini API calls (`GEMINI_API_KEY` is not set to a real key in `.env.local`) and live Tavily web research (`TAVILY_API_KEY` is not set).

---

## Known Limitations

- **In-process background runner:** `lib/asyncJobRunner.ts` uses `setImmediate` inside the Next.js server process. It is **not** a durable distributed worker. If the server restarts mid-job, already-scored rows remain saved in SQLite, and remaining `pending`/`processing` rows can be retried manually via **"Retry failed / review"**.
- **Local SQLite:** Well suited for local dev and single-instance demos, not horizontal multi-instance hosting (use PostgreSQL + a real queue like BullMQ or Inngest for multi-instance deployments).
- **Optional web research disabled by default:** Requires `TAVILY_API_KEY` and has not been tested live in this environment.
- **Anonymous cookie sessions:** Clearing browser cookies creates a new session; full user accounts (email/OAuth) would be needed for cross-device history.
