import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { getDatabasePath } from "@/lib/config";
import type {
  ColumnMapping,
  CriterionEvaluation,
  JobRecord,
  JobStatus,
  JobSummaryStats,
  LeadResultRecord,
  LeadStatus,
  PriorityLevel,
  ResearchFinding,
  ScoringCriterion,
  ScoringMode,
  ScoringProvider,
} from "@/types/scoring";

const globalForDb = globalThis as unknown as {
  __leadScoreDb?: DatabaseSync;
  __leadScoreDbPath?: string;
};

function initSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      status TEXT NOT NULL,
      scoring_mode TEXT NOT NULL,
      provider TEXT NOT NULL,
      business_context TEXT NOT NULL DEFAULT '',
      criteria_json TEXT NOT NULL,
      column_mapping_json TEXT NOT NULL,
      original_headers_json TEXT NOT NULL,
      research_enabled INTEGER NOT NULL DEFAULT 0,
      research_disclosure_accepted INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_owner ON jobs(owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS lead_results (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      lead_id TEXT NOT NULL,
      row_index INTEGER NOT NULL,
      status TEXT NOT NULL,
      original_data_json TEXT NOT NULL,
      mapped_data_json TEXT NOT NULL,
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      duplicate_of_row INTEGER,
      final_score REAL,
      priority TEXT NOT NULL DEFAULT 'needs_review',
      explanation TEXT NOT NULL DEFAULT '',
      criterion_evaluations_json TEXT NOT NULL DEFAULT '[]',
      user_provided_facts_json TEXT NOT NULL DEFAULT '[]',
      research_findings_json TEXT NOT NULL DEFAULT '[]',
      model_inferences_json TEXT NOT NULL DEFAULT '[]',
      missing_information_json TEXT NOT NULL DEFAULT '[]',
      review_reason TEXT,
      error_message TEXT,
      provider_used TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_lead_results_job ON lead_results(job_id, row_index ASC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_results_job_lead ON lead_results(job_id, lead_id);

    CREATE TABLE IF NOT EXISTS job_events (
      event_id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
    );
  `);
}

export function getDb(overridePath?: string): DatabaseSync {
  const dbPath = overridePath || getDatabasePath();
  if (
    globalForDb.__leadScoreDb &&
    globalForDb.__leadScoreDbPath === dbPath
  ) {
    return globalForDb.__leadScoreDb;
  }

  if (dbPath !== ":memory:") {
    const dir = path.dirname(path.resolve(dbPath));
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath === ":memory:" ? ":memory:" : path.resolve(dbPath));
  initSchema(db);

  globalForDb.__leadScoreDb = db;
  globalForDb.__leadScoreDbPath = dbPath;
  return db;
}

export function closeDbForTesting() {
  if (globalForDb.__leadScoreDb) {
    try {
      globalForDb.__leadScoreDb.close();
    } catch {
      // ignore close errors
    }
    globalForDb.__leadScoreDb = undefined;
    globalForDb.__leadScoreDbPath = undefined;
  }
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function computeJobStats(jobId: string, db = getDb()): JobSummaryStats {
  const rows = db
    .prepare(
      `SELECT status, priority, final_score, is_duplicate
       FROM lead_results WHERE job_id = ?`
    )
    .all(jobId) as Array<{
    status: LeadStatus;
    priority: PriorityLevel;
    final_score: number | null;
    is_duplicate: number;
  }>;

  const totalLeads = rows.length;
  let scoredCount = 0;
  let needsReviewCount = 0;
  let failedCount = 0;
  let duplicateCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const r of rows) {
    if (r.is_duplicate) duplicateCount++;
    if (r.status === "scored") scoredCount++;
    else if (r.status === "needs_review") needsReviewCount++;
    else if (r.status === "failed") failedCount++;

    if (r.priority === "high") highCount++;
    else if (r.priority === "medium") mediumCount++;
    else if (r.priority === "low") lowCount++;

    if (typeof r.final_score === "number" && Number.isFinite(r.final_score)) {
      scoreSum += r.final_score;
      scoreCount++;
    }
  }

  return {
    totalLeads,
    processedCount: scoredCount + needsReviewCount + failedCount,
    scoredCount,
    needsReviewCount,
    failedCount,
    duplicateCount,
    highCount,
    mediumCount,
    lowCount,
    avgScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
  };
}

interface RawJobRow {
  id: string;
  owner_id: string;
  name: string;
  file_name: string;
  status: JobStatus;
  scoring_mode: ScoringMode;
  provider: ScoringProvider;
  business_context: string;
  criteria_json: string;
  column_mapping_json: string;
  original_headers_json: string;
  research_enabled: number;
  research_disclosure_accepted: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

function mapJobRow(row: RawJobRow, db = getDb()): JobRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    fileName: row.file_name,
    status: row.status,
    scoringMode: row.scoring_mode,
    provider: row.provider,
    businessContext: row.business_context,
    criteria: safeJsonParse<ScoringCriterion[]>(row.criteria_json, []),
    columnMapping: safeJsonParse<ColumnMapping>(row.column_mapping_json, {}),
    originalHeaders: safeJsonParse<string[]>(row.original_headers_json, []),
    researchEnabled: Boolean(row.research_enabled),
    researchDisclosureAccepted: Boolean(row.research_disclosure_accepted),
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    stats: computeJobStats(row.id, db),
  };
}

interface RawLeadResultRow {
  id: string;
  job_id: string;
  lead_id: string;
  row_index: number;
  status: LeadStatus;
  original_data_json: string;
  mapped_data_json: string;
  is_duplicate: number;
  duplicate_of_row: number | null;
  final_score: number | null;
  priority: PriorityLevel;
  explanation: string;
  criterion_evaluations_json: string;
  user_provided_facts_json: string;
  research_findings_json: string;
  model_inferences_json: string;
  missing_information_json: string;
  review_reason: string | null;
  error_message: string | null;
  provider_used: ScoringProvider;
  attempts: number;
  updated_at: string;
}

function mapLeadResultRow(row: RawLeadResultRow): LeadResultRecord {
  return {
    id: row.id,
    jobId: row.job_id,
    leadId: row.lead_id,
    rowIndex: row.row_index,
    status: row.status,
    originalData: safeJsonParse<Record<string, string>>(row.original_data_json, {}),
    mappedData: safeJsonParse<Partial<Record<keyof ColumnMapping, string>>>(
      row.mapped_data_json,
      {}
    ),
    isDuplicate: Boolean(row.is_duplicate),
    duplicateOfRow: row.duplicate_of_row,
    finalScore: row.final_score,
    priority: row.priority,
    explanation: row.explanation,
    criterionEvaluations: safeJsonParse<CriterionEvaluation[]>(
      row.criterion_evaluations_json,
      []
    ),
    userProvidedFacts: safeJsonParse<string[]>(row.user_provided_facts_json, []),
    researchFindings: safeJsonParse<ResearchFinding[]>(
      row.research_findings_json,
      []
    ),
    modelInferences: safeJsonParse<string[]>(row.model_inferences_json, []),
    missingInformation: safeJsonParse<string[]>(row.missing_information_json, []),
    reviewReason: row.review_reason,
    errorMessage: row.error_message,
    providerUsed: row.provider_used,
    attempts: row.attempts,
    updatedAt: row.updated_at,
  };
}

export interface CreateJobInput {
  ownerId: string;
  name: string;
  fileName: string;
  scoringMode: ScoringMode;
  provider: ScoringProvider;
  businessContext: string;
  criteria: ScoringCriterion[];
  columnMapping: ColumnMapping;
  originalHeaders: string[];
  researchEnabled: boolean;
  researchDisclosureAccepted: boolean;
  leads: Array<{
    rowIndex: number;
    originalData: Record<string, string>;
    mappedData: Partial<Record<keyof ColumnMapping, string>>;
    isDuplicate: boolean;
    duplicateOfRow?: number | null;
  }>;
}

export function createJobWithLeads(input: CreateJobInput): JobRecord {
  const db = getDb();
  const jobId = `job_${randomUUID()}`;
  const now = new Date().toISOString();

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      `INSERT INTO jobs (
        id, owner_id, name, file_name, status, scoring_mode, provider,
        business_context, criteria_json, column_mapping_json, original_headers_json,
        research_enabled, research_disclosure_accepted, error_message,
        created_at, updated_at, completed_at
      ) VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)`
    ).run(
      jobId,
      input.ownerId,
      input.name,
      input.fileName,
      input.scoringMode,
      input.provider,
      input.businessContext,
      JSON.stringify(input.criteria),
      JSON.stringify(input.columnMapping),
      JSON.stringify(input.originalHeaders),
      input.researchEnabled ? 1 : 0,
      input.researchDisclosureAccepted ? 1 : 0,
      now,
      now
    );

    const insertLead = db.prepare(
      `INSERT INTO lead_results (
        id, job_id, lead_id, row_index, status, original_data_json,
        mapped_data_json, is_duplicate, duplicate_of_row, final_score,
        priority, explanation, criterion_evaluations_json,
        user_provided_facts_json, research_findings_json, model_inferences_json,
        missing_information_json, review_reason, error_message,
        provider_used, attempts, updated_at
      ) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, NULL, 'needs_review', '', '[]', '[]', '[]', '[]', '[]', NULL, NULL, ?, 0, ?)`
    );

    for (const lead of input.leads) {
      const leadId = `lead_${lead.rowIndex}_${randomUUID().slice(0, 8)}`;
      insertLead.run(
        `res_${randomUUID()}`,
        jobId,
        leadId,
        lead.rowIndex,
        JSON.stringify(lead.originalData),
        JSON.stringify(lead.mappedData),
        lead.isDuplicate ? 1 : 0,
        lead.duplicateOfRow ?? null,
        input.provider,
        now
      );
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getJobById(jobId, input.ownerId)!;
}

export function listJobsForOwner(ownerId: string): JobRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM jobs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 50`
    )
    .all(ownerId) as unknown as RawJobRow[];
  return rows.map((r) => mapJobRow(r, db));
}

export function getJobById(jobId: string, ownerId?: string): JobRecord | null {
  const db = getDb();
  const row = (
    ownerId
      ? db
          .prepare(`SELECT * FROM jobs WHERE id = ? AND owner_id = ?`)
          .get(jobId, ownerId)
      : db.prepare(`SELECT * FROM jobs WHERE id = ?`).get(jobId)
  ) as unknown as RawJobRow | undefined;

  if (!row) return null;
  return mapJobRow(row, db);
}

export function getLeadResultsForJob(jobId: string): LeadResultRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM lead_results WHERE job_id = ? ORDER BY row_index ASC`
    )
    .all(jobId) as unknown as RawLeadResultRow[];
  return rows.map(mapLeadResultRow);
}

export function deleteJobForOwner(jobId: string, ownerId: string): boolean {
  const db = getDb();
  const result = db
    .prepare(`DELETE FROM jobs WHERE id = ? AND owner_id = ?`)
    .run(jobId, ownerId);
  return Number(result.changes) > 0;
}

export function updateJobStatus(
  jobId: string,
  status: JobStatus,
  errorMessage: string | null = null
): void {
  const db = getDb();
  const now = new Date().toISOString();
  const isTerminal =
    status === "completed" ||
    status === "partially_completed" ||
    status === "failed";

  db.prepare(
    `UPDATE jobs
     SET status = ?, error_message = ?, updated_at = ?, completed_at = ?
     WHERE id = ?`
  ).run(status, errorMessage, now, isTerminal ? now : null, jobId);
}

export function markLeadProcessing(jobId: string, leadId: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE lead_results
     SET status = 'processing', attempts = attempts + 1, updated_at = ?
     WHERE job_id = ? AND lead_id = ?`
  ).run(now, jobId, leadId);
}

export function saveLeadResult(params: {
  jobId: string;
  leadId: string;
  status: LeadStatus;
  finalScore: number | null;
  priority: PriorityLevel;
  explanation: string;
  criterionEvaluations: CriterionEvaluation[];
  userProvidedFacts: string[];
  researchFindings: ResearchFinding[];
  modelInferences: string[];
  missingInformation: string[];
  reviewReason?: string | null;
  errorMessage?: string | null;
  providerUsed: ScoringProvider;
}): void {
  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE lead_results
     SET status = ?,
         final_score = ?,
         priority = ?,
         explanation = ?,
         criterion_evaluations_json = ?,
         user_provided_facts_json = ?,
         research_findings_json = ?,
         model_inferences_json = ?,
         missing_information_json = ?,
         review_reason = ?,
         error_message = ?,
         provider_used = ?,
         updated_at = ?
     WHERE job_id = ? AND lead_id = ?`
  ).run(
    params.status,
    params.finalScore,
    params.priority,
    params.explanation,
    JSON.stringify(params.criterionEvaluations),
    JSON.stringify(params.userProvidedFacts),
    JSON.stringify(params.researchFindings),
    JSON.stringify(params.modelInferences),
    JSON.stringify(params.missingInformation),
    params.reviewReason ?? null,
    params.errorMessage ?? null,
    params.providerUsed,
    now,
    params.jobId,
    params.leadId
  );
}

export function recalculateJobTerminalStatus(jobId: string): JobStatus {
  const stats = computeJobStats(jobId);
  const pendingOrProcessing = stats.totalLeads - stats.processedCount;

  if (pendingOrProcessing > 0) {
    updateJobStatus(jobId, "processing", null);
    return "processing";
  }

  if (stats.totalLeads === 0) {
    updateJobStatus(jobId, "failed", "Job contains no leads");
    return "failed";
  }

  if (stats.failedCount === stats.totalLeads) {
    updateJobStatus(jobId, "failed", "All leads failed to process");
    return "failed";
  }

  if (stats.failedCount > 0 || stats.needsReviewCount > 0) {
    updateJobStatus(jobId, "partially_completed", null);
    return "partially_completed";
  }

  updateJobStatus(jobId, "completed", null);
  return "completed";
}

export function resetLeadsForRetry(jobId: string, leadIds?: string[]): number {
  const db = getDb();
  const now = new Date().toISOString();

  if (leadIds && leadIds.length > 0) {
    const placeholders = leadIds.map(() => "?").join(",");
    const res = db
      .prepare(
        `UPDATE lead_results
         SET status = 'pending', error_message = NULL, review_reason = NULL, updated_at = ?
         WHERE job_id = ? AND lead_id IN (${placeholders})`
      )
      .run(now, jobId, ...leadIds);
    updateJobStatus(jobId, "queued", null);
    return Number(res.changes);
  }

  const res = db
    .prepare(
      `UPDATE lead_results
       SET status = 'pending', error_message = NULL, review_reason = NULL, updated_at = ?
       WHERE job_id = ? AND status IN ('failed', 'needs_review', 'processing')`
    )
    .run(now, jobId);

  if (Number(res.changes) > 0) {
    updateJobStatus(jobId, "queued", null);
  }
  return Number(res.changes);
}

/**
 * Records a job audit event idempotently.
 * Returns false if this eventId was already recorded.
 */
export function recordJobEventIfNew(params: {
  eventId: string;
  jobId: string;
  eventType: string;
  payload: unknown;
}): boolean {
  const db = getDb();
  const now = new Date().toISOString();
  try {
    db.prepare(
      `INSERT INTO job_events (event_id, job_id, event_type, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      params.eventId,
      params.jobId,
      params.eventType,
      JSON.stringify(params.payload),
      now
    );
    return true;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE constraint failed")) {
      return false;
    }
    throw err;
  }
}

export function getJobEvents(jobId: string): Array<{
  eventId: string;
  eventType: string;
  createdAt: string;
}> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT event_id, event_type, created_at
       FROM job_events WHERE job_id = ? ORDER BY created_at DESC LIMIT 50`
    )
    .all(jobId) as Array<{
    event_id: string;
    event_type: string;
    created_at: string;
  }>;

  return rows.map((r) => ({
    eventId: r.event_id,
    eventType: r.event_type,
    createdAt: r.created_at,
  }));
}
