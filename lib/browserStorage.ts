import { z } from "zod";
import { ColumnMappingSchema, CriteriaListSchema } from "@/lib/validation";
import { getJobStatusForLeads, summarizeLeads } from "@/lib/jobState";
import type {
  CriterionEvaluation,
  JobRecord,
  LeadResultRecord,
  ResearchFinding,
} from "@/types/scoring";

const DATABASE_NAME = "lead-score-agent";
const DATABASE_VERSION = 1;
const SETTINGS_KEY = "default";

export interface SavedSettings {
  criteria: JobRecord["criteria"];
  businessContext: string;
  scoringMode: JobRecord["scoringMode"];
  researchDisclosureAccepted: boolean;
}

export interface LocalArchive {
  format: "lead-score-agent-browser-export";
  version: 1;
  exportedAt: string;
  settings: SavedSettings | null;
  jobs: Array<{ job: JobRecord; leads: LeadResultRecord[] }>;
}

const StatsSchema = z.object({
  totalLeads: z.number().int().nonnegative(),
  processedCount: z.number().int().nonnegative(),
  scoredCount: z.number().int().nonnegative(),
  needsReviewCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  duplicateCount: z.number().int().nonnegative(),
  highCount: z.number().int().nonnegative(),
  mediumCount: z.number().int().nonnegative(),
  lowCount: z.number().int().nonnegative(),
  avgScore: z.number().finite().nullable(),
});

const JobSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  fileName: z.string(),
  status: z.enum(["queued", "processing", "completed", "partially_completed", "failed"]),
  scoringMode: z.enum(["upload_only", "web_research"]),
  provider: z.enum(["mock", "gemini"]),
  businessContext: z.string(),
  criteria: CriteriaListSchema,
  columnMapping: ColumnMappingSchema,
  originalHeaders: z.array(z.string()),
  researchEnabled: z.boolean(),
  researchDisclosureAccepted: z.boolean(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable(),
  stats: StatsSchema,
});

const ResearchFindingSchema: z.ZodType<ResearchFinding> = z.object({
  claim: z.string(),
  sourceUrl: z.string(),
  sourceTitle: z.string(),
  snippet: z.string(),
  fetchedAt: z.string(),
});

const CriterionEvaluationSchema: z.ZodType<CriterionEvaluation> = z.object({
  criterionId: z.string(),
  criterionName: z.string(),
  rawScore: z.number().finite().nullable(),
  weight: z.number().finite(),
  weightedPoints: z.number().finite().nullable(),
  evidence: z.string(),
  evidenceSource: z.enum(["uploaded_data", "web_research", "model_inference"]),
  missingInfo: z.array(z.string()),
  uncertain: z.boolean(),
});

const LeadSchema: z.ZodType<LeadResultRecord> = z.object({
  id: z.string().min(1),
  jobId: z.string().min(1),
  leadId: z.string().min(1),
  rowIndex: z.number().int().positive(),
  status: z.enum(["pending", "processing", "scored", "needs_review", "failed"]),
  originalData: z.record(z.string(), z.string()),
  mappedData: ColumnMappingSchema,
  isDuplicate: z.boolean(),
  duplicateOfRow: z.number().int().positive().nullable().optional(),
  finalScore: z.number().finite().nullable(),
  priority: z.enum(["high", "medium", "low", "needs_review"]),
  explanation: z.string(),
  criterionEvaluations: z.array(CriterionEvaluationSchema),
  userProvidedFacts: z.array(z.string()),
  researchFindings: z.array(ResearchFindingSchema),
  modelInferences: z.array(z.string()),
  missingInformation: z.array(z.string()),
  reviewReason: z.string().nullable(),
  errorMessage: z.string().nullable(),
  providerUsed: z.enum(["mock", "gemini"]),
  attempts: z.number().int().nonnegative(),
  updatedAt: z.string(),
});

const SettingsSchema = z.object({
  criteria: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string(),
        weight: z.number().finite(),
        required: z.boolean().optional(),
      })
    )
    .min(1)
    .max(12),
  businessContext: z.string(),
  scoringMode: z.enum(["upload_only", "web_research"]),
  researchDisclosureAccepted: z.boolean(),
});

const ArchiveSchema = z.object({
  format: z.literal("lead-score-agent-browser-export"),
  version: z.literal(1),
  exportedAt: z.string(),
  settings: SettingsSchema.nullable().optional(),
  jobs: z.array(
    z.object({
      job: JobSchema,
      leads: z.array(LeadSchema),
    })
  ),
});

let databasePromise: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this browser."));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("jobs")) {
          db.createObjectStore("jobs", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("leads")) {
          const leads = db.createObjectStore("leads", { keyPath: "id" });
          leads.createIndex("jobId", "jobId", { unique: false });
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => {
        databasePromise = undefined;
        reject(request.error || new Error("Could not open browser storage."));
      };
      request.onblocked = () => {
        databasePromise = undefined;
        reject(new Error("Browser storage is blocked by another open app tab."));
      };
    });
  }
  return databasePromise;
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || new Error("Browser storage transaction failed."));
    transaction.onabort = () =>
      reject(transaction.error || new Error("Browser storage transaction was aborted."));
  });
}

function validateArchive(value: unknown): LocalArchive {
  const parsed = ArchiveSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `Invalid Lead Scoring backup file: ${parsed.error.issues
        .slice(0, 3)
        .map((issue) => issue.message)
        .join("; ")}`
    );
  }
  for (const entry of parsed.data.jobs) {
    if (entry.leads.some((lead) => lead.jobId !== entry.job.id)) {
      throw new Error(`Backup job "${entry.job.name}" contains mismatched lead records.`);
    }
  }
  return { ...parsed.data, settings: parsed.data.settings ?? null };
}

export async function listLocalJobs(): Promise<JobRecord[]> {
  const db = await openDatabase();
  const transaction = db.transaction("jobs", "readonly");
  const done = transactionDone(transaction);
  const request = transaction.objectStore("jobs").getAll() as IDBRequest<JobRecord[]>;
  const jobs = await new Promise<JobRecord[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not read saved jobs."));
  });
  await done;
  return jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getLocalJob(jobId: string): Promise<JobRecord | null> {
  const db = await openDatabase();
  const transaction = db.transaction("jobs", "readonly");
  const done = transactionDone(transaction);
  const request = transaction.objectStore("jobs").get(jobId) as IDBRequest<JobRecord | undefined>;
  const job = await new Promise<JobRecord | null>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error || new Error("Could not read saved job."));
  });
  await done;
  return job;
}

export async function getLocalLeads(jobId: string): Promise<LeadResultRecord[]> {
  const db = await openDatabase();
  const transaction = db.transaction("leads", "readonly");
  const done = transactionDone(transaction);
  const request = transaction
    .objectStore("leads")
    .index("jobId")
    .getAll(jobId) as IDBRequest<LeadResultRecord[]>;
  const leads = await new Promise<LeadResultRecord[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not read saved leads."));
  });
  await done;
  return leads.sort((a, b) => a.rowIndex - b.rowIndex);
}

export async function createLocalJob(
  job: JobRecord,
  leads: LeadResultRecord[]
): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(["jobs", "leads"], "readwrite");
  const done = transactionDone(transaction);
  transaction.objectStore("jobs").put(job);
  const leadStore = transaction.objectStore("leads");
  for (const lead of leads) leadStore.put(lead);
  await done;
}

export async function saveLocalJob(job: JobRecord): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction("jobs", "readwrite");
  const done = transactionDone(transaction);
  transaction.objectStore("jobs").put(job);
  await done;
}

export async function saveLocalJobProgress(
  job: JobRecord,
  lead: LeadResultRecord
): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(["jobs", "leads"], "readwrite");
  const done = transactionDone(transaction);
  transaction.objectStore("jobs").put(job);
  transaction.objectStore("leads").put(lead);
  await done;
}

export async function deleteLocalJob(jobId: string): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(["jobs", "leads"], "readwrite");
  const done = transactionDone(transaction);
  transaction.objectStore("jobs").delete(jobId);
  const cursorRequest = transaction
    .objectStore("leads")
    .index("jobId")
    .openKeyCursor(IDBKeyRange.only(jobId));
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (cursor) {
      transaction.objectStore("leads").delete(cursor.primaryKey);
      cursor.continue();
    }
  };
  await done;
}

export async function getSavedSettings(): Promise<SavedSettings | null> {
  const db = await openDatabase();
  const transaction = db.transaction("settings", "readonly");
  const done = transactionDone(transaction);
  const request = transaction.objectStore("settings").get(SETTINGS_KEY) as IDBRequest<
    (SavedSettings & { id: string }) | undefined
  >;
  const stored = await new Promise<(SavedSettings & { id: string }) | undefined>(
    (resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error || new Error("Could not read saved settings."));
    }
  );
  await done;
  if (!stored) return null;
  const parsed = SettingsSchema.safeParse(stored);
  if (!parsed.success) {
    throw new Error("Saved browser settings are invalid and could not be loaded.");
  }
  return parsed.data;
}

export async function saveSettings(settings: SavedSettings): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction("settings", "readwrite");
  const done = transactionDone(transaction);
  transaction.objectStore("settings").put({ ...settings, id: SETTINGS_KEY });
  await done;
}

export async function createLocalArchive(): Promise<LocalArchive> {
  const [jobs, settings] = await Promise.all([
    listLocalJobs(),
    getSavedSettings(),
  ]);
  const entries = await Promise.all(
    jobs.map(async (job) => ({
      job,
      leads: await getLocalLeads(job.id),
    }))
  );
  return {
    format: "lead-score-agent-browser-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    jobs: entries,
  };
}

export async function importLocalArchive(value: unknown): Promise<number> {
  const archive = validateArchive(value);
  const db = await openDatabase();
  if (archive.settings) {
    const settingsTransaction = db.transaction("settings", "readwrite");
    const settingsDone = transactionDone(settingsTransaction);
    settingsTransaction
      .objectStore("settings")
      .put({ ...archive.settings, id: SETTINGS_KEY });
    await settingsDone;
  }
  for (const entry of archive.jobs) {
    const transaction = db.transaction(["jobs", "leads"], "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore("jobs").put(entry.job);
    const leadStore = transaction.objectStore("leads");
    for (const lead of entry.leads) leadStore.put(lead);
    await done;
  }
  return archive.jobs.length;
}

export async function recoverInterruptedJobs(): Promise<JobRecord[]> {
  const jobs = await listLocalJobs();
  const recovered: JobRecord[] = [];
  for (const job of jobs) {
    const leads = await getLocalLeads(job.id);
    let changed = false;
    const recoveredLeads = leads.map((lead) => {
      if (lead.status !== "processing") return lead;
      changed = true;
      return {
        ...lead,
        status: "pending" as const,
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      };
    });
    if (!changed && job.status !== "processing") {
      recovered.push(job);
      continue;
    }
    const nextStatus = getJobStatusForLeads(recoveredLeads);
    const hasUnfinished = recoveredLeads.some(
      (lead) => lead.status === "pending" || lead.status === "processing"
    );
    const nextJob = {
      ...job,
      status: hasUnfinished ? "queued" as const : nextStatus,
      errorMessage: hasUnfinished
        ? "Scoring was paused because the browser page closed. Resume to continue unfinished leads."
        : job.errorMessage,
      stats: summarizeLeads(recoveredLeads),
      updatedAt: new Date().toISOString(),
      completedAt: hasUnfinished ? null : job.completedAt,
    };
    const db = await openDatabase();
    const transaction = db.transaction(["jobs", "leads"], "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore("jobs").put(nextJob);
    const leadStore = transaction.objectStore("leads");
    for (const lead of recoveredLeads) leadStore.put(lead);
    await done;
    recovered.push(nextJob);
  }
  return recovered;
}
