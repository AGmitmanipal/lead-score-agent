import test from "node:test";
import assert from "node:assert/strict";
import { getJobStatusForLeads, summarizeLeads } from "../lib/jobState";
import type { LeadResultRecord } from "../types/scoring";

function makeLead(
  status: LeadResultRecord["status"],
  priority: LeadResultRecord["priority"],
  finalScore: number | null,
  isDuplicate = false
): LeadResultRecord {
  return {
    id: `result-${status}-${priority}-${finalScore}`,
    jobId: "job-local",
    leadId: `lead-${status}-${priority}-${finalScore}`,
    rowIndex: 1,
    status,
    originalData: {},
    mappedData: {},
    isDuplicate,
    duplicateOfRow: null,
    finalScore,
    priority,
    explanation: "",
    criterionEvaluations: [],
    userProvidedFacts: [],
    researchFindings: [],
    modelInferences: [],
    missingInformation: [],
    reviewReason: null,
    errorMessage: null,
    providerUsed: "mock",
    attempts: 0,
    updatedAt: new Date().toISOString(),
  };
}

test("local job summaries count only finished lead results", () => {
  const leads = [
    makeLead("scored", "high", 92, true),
    makeLead("needs_review", "needs_review", null),
    makeLead("failed", "needs_review", null),
    makeLead("pending", "needs_review", null),
  ];
  assert.deepEqual(summarizeLeads(leads), {
    totalLeads: 4,
    processedCount: 3,
    scoredCount: 1,
    needsReviewCount: 1,
    failedCount: 1,
    duplicateCount: 1,
    highCount: 1,
    mediumCount: 0,
    lowCount: 0,
    avgScore: 92,
  });
});

test("local job state distinguishes unfinished, review, failed, and complete jobs", () => {
  assert.equal(
    getJobStatusForLeads([makeLead("pending", "needs_review", null)]),
    "queued"
  );
  assert.equal(
    getJobStatusForLeads([
      makeLead("scored", "high", 80),
      makeLead("needs_review", "needs_review", null),
    ]),
    "partially_completed"
  );
  assert.equal(
    getJobStatusForLeads([makeLead("failed", "needs_review", null)]),
    "failed"
  );
  assert.equal(
    getJobStatusForLeads([makeLead("scored", "low", 20)]),
    "completed"
  );
});
