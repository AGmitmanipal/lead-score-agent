import { getJobStatusForLeads, withUpdatedJob } from "@/lib/jobState";
import {
  DEFAULT_SCORING_RPM_LIMIT,
  createSlidingWindowRateLimiter,
  type RateLimiter,
} from "@/lib/rateLimiter";
import type { JobRecord, LeadResultRecord } from "@/types/scoring";

export const DEFAULT_SCORING_CONCURRENCY = 2;
export const MIN_SCORING_CONCURRENCY = 1;
export const MAX_SCORING_CONCURRENCY = 5;

export function clampScoringConcurrency(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SCORING_CONCURRENCY;
  return Math.min(
    MAX_SCORING_CONCURRENCY,
    Math.max(MIN_SCORING_CONCURRENCY, Math.floor(num))
  );
}

export type ScoreLeadResultPayload = Pick<
  LeadResultRecord,
  | "status"
  | "finalScore"
  | "priority"
  | "explanation"
  | "criterionEvaluations"
  | "userProvidedFacts"
  | "researchFindings"
  | "modelInferences"
  | "missingInformation"
  | "reviewReason"
  | "providerUsed"
>;

export interface RunConcurrentJobParams {
  initialJob: JobRecord;
  initialLeads: LeadResultRecord[];
  leadIds?: string[];
  concurrency?: number;
  maxRequestsPerMinute?: number;
  rateLimiter?: RateLimiter;
  scoreOneLead: (
    lead: LeadResultRecord,
    job: JobRecord
  ) => Promise<ScoreLeadResultPayload>;
  saveJob: (job: JobRecord) => Promise<void>;
  saveProgress: (job: JobRecord, lead: LeadResultRecord) => Promise<void>;
  onUpdate?: (job: JobRecord, leads: LeadResultRecord[]) => void;
}

/**
 * Processes pending leads for a single job using a bounded worker pool.
 *
 * Concurrency safety:
 * - Each worker claims the next index synchronously via `nextIndex++` before
 *   awaiting, so two workers can never claim the same lead.
 * - A serialized promise mutex (`enqueuePersist`) ensures out-of-order lead
 *   completions never overwrite each other's job stats or race on IndexedDB/UI state.
 * - Only `status === "pending"` leads are processed; completed/review/failed leads
 *   are preserved untouched when resuming.
 */
export async function runConcurrentLeadJob(
  params: RunConcurrentJobParams
): Promise<{ job: JobRecord; leads: LeadResultRecord[]; processedInRun: number }> {
  const {
    initialJob,
    initialLeads,
    leadIds,
    scoreOneLead,
    saveJob,
    saveProgress,
    onUpdate,
  } = params;

  const limit = clampScoringConcurrency(params.concurrency);
  const limiter =
    params.rateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequestsPerMinute:
        params.maxRequestsPerMinute ?? DEFAULT_SCORING_RPM_LIMIT,
    });
  const selected = initialLeads.filter((lead) =>
    leadIds
      ? leadIds.includes(lead.leadId) && lead.status === "pending"
      : lead.status === "pending"
  );

  if (selected.length === 0) {
    return { job: initialJob, leads: initialLeads, processedInRun: 0 };
  }

  let currentLeads = [...initialLeads];
  let currentJob = withUpdatedJob(initialJob, currentLeads, "processing", null);
  await saveJob(currentJob);
  onUpdate?.(currentJob, currentLeads);

  // Serialize state & IndexedDB writes so concurrent completions never race
  let persistChain: Promise<void> = Promise.resolve();
  const enqueuePersist = (task: () => Promise<void>): Promise<void> => {
    const next = persistChain.then(task);
    persistChain = next.catch(() => {
      // Keep chain alive if a caller catches an error
    });
    return next;
  };

  let nextIndex = 0;

  const worker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= selected.length) return;

      const targetLead = selected[idx];
      await limiter.acquire();

      const processingLead: LeadResultRecord = {
        ...targetLead,
        status: "processing",
        attempts: targetLead.attempts + 1,
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      };

      await enqueuePersist(async () => {
        currentLeads = currentLeads.map((item) =>
          item.leadId === processingLead.leadId ? processingLead : item
        );
        currentJob = withUpdatedJob(
          currentJob,
          currentLeads,
          "processing",
          null
        );
        await saveProgress(currentJob, processingLead);
        onUpdate?.(currentJob, currentLeads);
      });

      let finishedLead: LeadResultRecord;
      try {
        const result = await scoreOneLead(processingLead, currentJob);
        finishedLead = {
          ...processingLead,
          ...result,
          updatedAt: new Date().toISOString(),
        };
      } catch (error: unknown) {
        finishedLead = {
          ...processingLead,
          status: "failed",
          finalScore: null,
          priority: "needs_review",
          explanation: "Lead scoring failed due to a processing error.",
          criterionEvaluations: [],
          userProvidedFacts: [],
          researchFindings: [],
          modelInferences: [],
          missingInformation: [],
          reviewReason: "Processing failed — retry this row.",
          errorMessage:
            error instanceof Error ? error.message : "Lead scoring failed.",
          updatedAt: new Date().toISOString(),
        };
      }

      await enqueuePersist(async () => {
        currentLeads = currentLeads.map((item) =>
          item.leadId === finishedLead.leadId ? finishedLead : item
        );
        const nextProvider =
          finishedLead.status === "failed"
            ? currentJob.provider
            : finishedLead.providerUsed;
        currentJob = {
          ...withUpdatedJob(currentJob, currentLeads, "processing", null),
          provider: nextProvider,
        };
        await saveProgress(currentJob, finishedLead);
        onUpdate?.(currentJob, currentLeads);
      });
    }
  };

  const workerCount = Math.min(limit, selected.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  await persistChain;

  const finalStatus = getJobStatusForLeads(currentLeads);
  const hasPending = currentLeads.some(
    (lead) => lead.status === "pending" || lead.status === "processing"
  );
  const finalError = hasPending
    ? "Some leads are unfinished. Resume scoring to continue."
    : currentLeads.some((lead) => lead.status === "failed")
      ? "One or more leads failed. Their completed results are saved; retry failed leads."
      : null;

  currentJob = withUpdatedJob(currentJob, currentLeads, finalStatus, finalError);
  await saveJob(currentJob);
  onUpdate?.(currentJob, currentLeads);

  return {
    job: currentJob,
    leads: currentLeads,
    processedInRun: selected.length,
  };
}
