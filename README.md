# LeadIQ — Explainable Lead Scoring

LeadIQ is a Next.js App Router lead-scoring app using TypeScript, Zod, and Google Gemini. Upload a CSV or Excel (`.xlsx`) list, map columns, customize criteria and weights, review evidence-backed scores, and export the results.

> Scores are heuristic assessments based on the supplied lead data and criteria. They are not guaranteed predictions of sales or conversion.

## Architecture

```text
Browser
  ├── POST /api/parse       Parse and validate upload; return headers, preview, and rows
  ├── IndexedDB             Store settings, jobs, leads, progress, and scoring results
  ├── POST /api/score       Score leads with bounded concurrency (default 2 per job)
  └── POST /api/chat        Send a job summary for optional, request-only Q&A

Next.js server
  ├── Validate score requests and calculate final weighted scores
  ├── Call Gemini with GEMINI_API_KEY held only in the server environment
  └── Optionally call Tavily for disclosed public-company research
```

Scoring is deterministic after the model returns criterion-level assessments:

- Default criteria are Role & Decision Authority (30), Company & Industry Fit (25), Stated Need & Timing (30), and Actionable Contact Completeness (15).
- Criterion weights are normalized to 100%. The server computes the weighted score rounded to one decimal place.
- Missing required evidence is not silently treated as zero; it produces `needs_review`.
- Priority defaults: High ≥ 75, Medium ≥ 50, Low < 50. These thresholds can be configured.
- Gemini returns criterion scores and evidence, not the final score. Lead IDs, score ranges, and response structure are validated server-side.
- Optional research sends only company, industry, and website/domain to Tavily after the disclosure is accepted; it does not send personal email addresses or notes.

## AI-assisted column mapping

After `POST /api/parse` parses a `.csv` or `.xlsx` file with SheetJS (`xlsx`), the server optionally calls Gemini (`suggestColumnMappingWithGemini` in `lib/gemini.ts`) to suggest mappings from unfamiliar header variations (such as `"Designation"`, `"Org Name"`, `"Headcount"`, or `"Work Mail"`) to the app's 8 target fields (`name`, `email`, `company`, `title`, `industry`, `companySize`, `website`, `notes`).

- **Privacy:** Only the column header names are sent to Gemini during mapping—never lead rows, names, emails, or other personal information. Headers are treated as untrusted data, not instructions.
- **Validation:** `validateAiColumnMapping()` (`lib/columnMappingSuggest.ts`) validates Gemini's JSON response with Zod, rejects non-existent/hallucinated column names, rejects unsupported target fields, and resolves duplicate column assignments safely (higher confidence wins).
- **UI review:** Step 2 badges each field as `AI`, `AI · Review` (uncertain/low confidence), `Rule-based`, `Manual`, or `Unmapped`, and lets the user change or clear any suggestion before scoring starts.
- **Fallback:** If `GEMINI_API_KEY` is not configured, times out (10s cap), fails, or returns invalid JSON, the app automatically falls back to the existing rule-based header matcher (`suggestColumnMapping` in `lib/fileParser.ts`) and displays a notice so the user can adjust mappings manually. The fictional demo dataset uses rule-based mapping directly to avoid unnecessary API calls.
- **Limitations:** Ambiguous headers without row values (e.g., `"Field 1"`, `"Info"`) cannot be inferred reliably from names alone and are left unmapped or marked for review. Live Gemini column mapping requires a real server-side `GEMINI_API_KEY`.

## Browser storage and job behavior

Jobs, uploaded lead rows, criteria/settings, progress, and results are stored in IndexedDB for the current browser profile and application origin. They are not automatically synced to another device or browser. Clearing browser site data can delete them. There are no user accounts: people sharing the same browser profile and app origin share that local database.

The browser runs a bounded worker pool (`lib/concurrentJobRunner.ts`) that sends up to `SCORING_CONCURRENCY` leads at a time (default **`2`**, clamped `1–5`) and paces starts using a sliding-window rate limiter (`lib/rateLimiter.ts`, `SCORING_RPM_LIMIT`, default **`15` requests/minute**, clamped `1–120`). Each lead is still an independent request, and each finished or failed result is saved to IndexedDB through a serialized write chain before the worker picks up the next pending lead. Completed results remain available if another lead fails or if the page closes; interrupted `processing` leads are reset to `pending` on reload so you can resume without rescoring already-completed leads. **Jobs do not continue running after the browser closes.**

**Scope of concurrency and rate limiting:** Both `SCORING_CONCURRENCY` and `SCORING_RPM_LIMIT` apply **per job in the active browser tab** (and are not shared across multiple open tabs, multiple simultaneous jobs, or server instances). Server-side bounded retries/backoff in `lib/gemini.ts` remain active if Gemini still returns `429` or transient errors.

The Jobs view includes:

- Per-job CSV export, preserving the uploaded columns and guarding against spreadsheet formula injection.
- Full JSON backup export and backup import for jobs, leads, scoring results, and saved scoring settings.
- Per-job deletion from this browser.

Chat is not saved as a server session or durable history. When used, the browser sends a bounded job summary and up to 40 leads to the server for a one-off answer. Gemini API keys are never sent to the browser.

## Setup

Requirements: Node.js 22+ and npm.

```powershell
npm install
if (-not (Test-Path .env.local)) { Copy-Item .env.local.example .env.local }
npm run dev
```

Open `http://localhost:3000`.

### Environment variables

Use placeholders in local configuration examples. Keep secrets in server-only environment variables; never prefix them with `NEXT_PUBLIC_`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | unset | Server-only key for Gemini scoring and Q&A |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model name |
| `SCORING_PROVIDER` | auto | `gemini` when a valid key is configured; otherwise deterministic `mock` |
| `TAVILY_API_KEY` | unset | Optional server-only key for disclosed company research |
| `PRIORITY_HIGH_THRESHOLD` | `75` | Minimum score for high priority |
| `PRIORITY_MEDIUM_THRESHOLD` | `50` | Minimum score for medium priority |
| `MAX_UPLOAD_SIZE_MB` | `5` | Maximum spreadsheet size |
| `MAX_LEADS_PER_JOB` | `500` | Maximum rows per job |
| `MAX_WEB_RESEARCH_LEADS` | `20` | Client-run research cap per job |
| `PER_LEAD_TIMEOUT_MS` | `25000` | Per-lead scoring timeout |
| `GEMINI_MAX_RETRIES` | `2` | Bounded retries for transient Gemini failures |
| `SCORING_CONCURRENCY` | `2` | Max simultaneous `/api/score` requests per job in the active tab (`1–5`) |
| `SCORING_RPM_LIMIT` | `15` | Max `/api/score` requests started per minute per job in the active tab (`1–120`) |

The checked-in `.env.local.example` contains placeholders only. A key that is unset or still a placeholder uses mock scoring.

## Deploy to Vercel

1. Import the repository into Vercel and use the standard Next.js build (`npm run build`).
2. In **Project Settings → Environment Variables**, set `GEMINI_API_KEY` and, if desired, `GEMINI_MODEL` and `SCORING_PROVIDER`. Add `TAVILY_API_KEY` only if optional web research is needed.
3. Add any desired threshold/limit variables from the table above, then redeploy.
4. Do not configure `DATABASE_PATH`, a SQLite volume, or a data-directory creation step. The app no longer creates or depends on a local database or local filesystem for user jobs.
5. Use one stable production origin. IndexedDB is origin-scoped, so changing the deployed hostname does not move existing browser data; export a JSON backup before changing origins and import it at the new origin.

The scoring route declares a 90-second maximum duration (60 seconds for chat) to accommodate the existing per-lead timeout and bounded Gemini retries. Confirm the Vercel plan/function settings allow those durations. If your plan has a lower limit, lower `PER_LEAD_TIMEOUT_MS` and `GEMINI_MAX_RETRIES` to fit it before deploying.

Gemini and Tavily requests execute in server route handlers. The browser only receives public configuration status and scoring responses; no API key is embedded in client code.

## Tests and checks

```powershell
npm test
npm run lint
npm run typecheck
npm run build
```

`npm run test:gemini` and `npx tsx eval/run-eval.ts --gemini` make live Gemini requests and require a real server-side key; deterministic tests do not.

## Limitations

- There is no server-side database, account system, session history, durable queue, background worker, or webhook/callback processing. Previous job ownership cookies, server polling, in-process jobs, and audit-event storage have been removed.
- Scoring only runs while the browser page is open. IndexedDB persistence protects completed work, not a running server-side job.
- Browser-local records are not user-account isolated, backed up automatically, or synchronized across browsers/devices. Use the JSON backup/restore or CSV export for portability.
- A Vercel deployment cannot recover a legacy SQLite file that existed only on an ephemeral serverless filesystem; retrieve a copy from its original local environment or backup first.
- Real Gemini and Tavily calls require their respective server-side keys and are subject to provider availability and limits.
