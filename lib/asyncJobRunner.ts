import { getLimits } from "@/lib/config";
import {
  getJobById,
  getLeadResultsForJob,
  markLeadProcessing,
  recalculateJobTerminalStatus,
  saveLeadResult,
  updateJobStatus,
} from "@/lib/db";
import { scoreSingleLeadWithGemini } from "@/lib/gemini";
import { runMockLeadEvaluation } from "@/lib/mockScorer";
import { validateAndComputeScore } from "@/lib/scoring";
import { researchLeadOnWeb } from "@/lib/webResearch";
import type { ResearchFinding } from "@/types/scoring";

const globalForRunner = globalThis as unknown as {
  __activeJobRuns?: Set<string>;
};

function getActiveRuns(): Set<string> {
  if (!globalForRunner.__activeJobRuns) {
    globalForRunner.__activeJobRuns = new Set<string>();
  }
  return globalForRunner.__activeJobRuns;
}

/**
 * Schedules in-process background execution for a job so POST /api/jobs can
 * return 202 Accepted immediately while SQLite persists row-by-row progress.
 *
 * NOTE: This uses Node's in-process `setImmediate` — it is NOT a durable
 * distributed queue. If the server restarts mid-job, completed rows remain
 * saved in SQLite, and remaining `pending`/`processing` rows can be retried.
 */
export function enqueueJobProcessing(jobId: string): void {
  const active = getActiveRuns();
  if (active.has(jobId)) return;

  active.add(jobId);
  setImmediate(() => {
    void processJobById(jobId)
      .catch((err) => {
        console.error(`[job-runner] Job ${jobId} failed:`, err instanceof Error ? err.message : "unknown error");
        try {
          updateJobStatus(
            jobId,
            "failed",
            err instanceof Error ? err.message : "Unexpected job runner error"
          );
        } catch {
          // ignore secondary db error
        }
      })
      .finally(() => {
        active.delete(jobId);
      });
  });
}

export async function processJobById(jobId: string): Promise<void> {
  const job = getJobById(jobId);
  if (!job) return;

  const allLeads = getLeadResultsForJob(jobId);
  const pendingLeads = allLeads.filter((l) => l.status === "pending");

  if (pendingLeads.length === 0) {
    recalculateJobTerminalStatus(jobId);
    return;
  }

  const limits = getLimits();
  updateJobStatus(jobId, "processing", null);

  let researchCount = 0;

  for (const lead of pendingLeads) {
    markLeadProcessing(jobId, lead.leadId);

    // Optional bounded web research (only when enabled AND disclosure accepted)
    let researchFindings: ResearchFinding[] = [];
    const extraInferences: string[] = [];

    if (
      job.scoringMode === "web_research" &&
      job.researchEnabled &&
      job.researchDisclosureAccepted &&
      !lead.isDuplicate &&
      researchCount < limits.maxWebResearchLeads
    ) {
      researchCount++;
      const research = await researchLeadOnWeb(
        lead.mappedData,
        limits.perLeadTimeoutMs
      );
      researchFindings = research.findings;
      if (research.note) extraInferences.push(research.note);
    }

    try {
      const rawOutput =
        job.provider === "gemini"
          ? await scoreSingleLeadWithGemini({
              leadId: lead.leadId,
              mappedData: lead.mappedData,
              originalData: lead.originalData,
              criteria: job.criteria,
              businessContext: job.businessContext,
              researchFindings,
              timeoutMs: limits.perLeadTimeoutMs,
            })
          : runMockLeadEvaluation({
              leadId: lead.leadId,
              mappedData: lead.mappedData,
              criteria: job.criteria,
              businessContext: job.businessContext,
              researchFindings,
            });

      const computed = validateAndComputeScore({
        rawOutput,
        criteria: job.criteria,
        mappedData: lead.mappedData,
        expectedLeadId: lead.leadId,
        researchFindings,
      });

      const dupNote = lead.isDuplicate
        ? `Duplicate of row ${lead.duplicateOfRow ?? "earlier"}.`
        : null;

      saveLeadResult({
        jobId,
        leadId: lead.leadId,
        status: computed.status,
        finalScore: computed.finalScore,
        priority: computed.priority,
        explanation: computed.explanation,
        criterionEvaluations: computed.criterionEvaluations,
        userProvidedFacts: computed.userProvidedFacts,
        researchFindings: computed.researchFindings,
        modelInferences: [
          ...computed.modelInferences,
          ...extraInferences,
          ...(dupNote ? [dupNote] : []),
        ],
        missingInformation: computed.missingInformation,
        reviewReason: computed.reviewReason || dupNote,
        errorMessage: null,
        providerUsed: job.provider,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to evaluate lead";
      saveLeadResult({
        jobId,
        leadId: lead.leadId,
        status: "failed",
        finalScore: null,
        priority: "needs_review",
        explanation: "Lead scoring failed due to a processing error.",
        criterionEvaluations: [],
        userProvidedFacts: [],
        researchFindings,
        modelInferences: extraInferences,
        missingInformation: [],
        reviewReason: "Processing failed — retry this row.",
        errorMessage: msg,
        providerUsed: job.provider,
      });
    }
  }

  recalculateJobTerminalStatus(jobId);
}
