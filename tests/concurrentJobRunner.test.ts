import test from "node:test";
import assert from "node:assert/strict";
import {
  clampScoringConcurrency,
  runConcurrentLeadJob,
  type ScoreLeadResultPayload,
} from "../lib/concurrentJobRunner";
import { DEFAULT_SCORING_CRITERIA } from "../lib/demoData";
import { summarizeLeads } from "../lib/jobState";
import type { JobRecord, LeadResultRecord } from "../types/scoring";

function makeLead(
  rowIndex: number,
  status: LeadResultRecord["status"] = "pending",
  finalScore: number | null = null
): LeadResultRecord {
  return {
    id: `res_${rowIndex}`,
    jobId: "job_concurrent_test",
    leadId: `lead_${rowIndex}`,
    rowIndex,
    status,
    originalData: { Name: `Lead ${rowIndex}` },
    mappedData: { name: `Lead ${rowIndex}` },
    isDuplicate: false,
    duplicateOfRow: null,
    finalScore,
    priority:
      finalScore === null
        ? "needs_review"
        : finalScore >= 75
          ? "high"
          : "medium",
    explanation: status === "scored" ? "Already scored." : "",
    criterionEvaluations: [],
    userProvidedFacts: [],
    researchFindings: [],
    modelInferences: [],
    missingInformation: [],
    reviewReason: null,
    errorMessage: null,
    providerUsed: "mock",
    attempts: status === "scored" ? 1 : 0,
    updatedAt: new Date().toISOString(),
  };
}

function makeJob(leads: LeadResultRecord[]): JobRecord {
  const now = new Date().toISOString();
  return {
    id: "job_concurrent_test",
    name: "Concurrency Test",
    fileName: "leads.csv",
    status: "queued",
    scoringMode: "upload_only",
    provider: "mock",
    businessContext: "B2B SaaS",
    criteria: DEFAULT_SCORING_CRITERIA,
    columnMapping: { name: "Name" },
    originalHeaders: ["Name"],
    researchEnabled: false,
    researchDisclosureAccepted: false,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    stats: summarizeLeads(leads),
  };
}

function makeResult(score: number): ScoreLeadResultPayload {
  return {
    status: "scored",
    finalScore: score,
    priority: score >= 75 ? "high" : score >= 50 ? "medium" : "low",
    explanation: `Scored ${score}`,
    criterionEvaluations: [],
    userProvidedFacts: [],
    researchFindings: [],
    modelInferences: [],
    missingInformation: [],
    reviewReason: null,
    providerUsed: "mock",
  };
}

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

test("clampScoringConcurrency enforces bounds [1, 5] and defaults invalid values to 2", () => {
  assert.equal(clampScoringConcurrency(undefined), 2);
  assert.equal(clampScoringConcurrency("not-a-number"), 2);
  assert.equal(clampScoringConcurrency(0), 1);
  assert.equal(clampScoringConcurrency(-4), 1);
  assert.equal(clampScoringConcurrency(2.8), 2);
  assert.equal(clampScoringConcurrency(99), 5);
});

test("runConcurrentLeadJob never exceeds concurrency limit and saves out-of-order completions", async () => {
  const leads = [1, 2, 3, 4, 5].map((n) => makeLead(n));
  const job = makeJob(leads);

  const persistedLeads = new Map<string, LeadResultRecord>();
  let latestPersistedJob = null as JobRecord | null;
  let activeRequests = 0;
  let maxObservedActive = 0;
  const seenLeadIds = new Set<string>();

  // Lead 1 takes longest so lead 2 and lead 3 finish before lead 1
  const delaysMs: Record<string, number> = {
    lead_1: 60,
    lead_2: 10,
    lead_3: 15,
    lead_4: 25,
    lead_5: 5,
  };

  const { job: finalJob, leads: finalLeads } = await runConcurrentLeadJob({
    initialJob: job,
    initialLeads: leads,
    concurrency: 2,
    saveJob: async (j) => {
      latestPersistedJob = j;
    },
    saveProgress: async (j, l) => {
      latestPersistedJob = j;
      persistedLeads.set(l.leadId, l);
    },
    scoreOneLead: async (lead) => {
      assert.equal(seenLeadIds.has(lead.leadId), false, "lead claimed twice");
      seenLeadIds.add(lead.leadId);

      activeRequests++;
      if (activeRequests > maxObservedActive) {
        maxObservedActive = activeRequests;
      }
      await delay(delaysMs[lead.leadId] ?? 10);
      activeRequests--;

      return makeResult(60 + lead.rowIndex * 5);
    },
  });

  assert.equal(maxObservedActive, 2);
  assert.equal(finalJob.status, "completed");
  assert.equal(finalJob.stats.scoredCount, 5);
  assert.equal(finalJob.stats.processedCount, 5);
  assert.equal(persistedLeads.size, 5);
  assert.equal(latestPersistedJob?.stats.scoredCount, 5);

  for (let i = 0; i < 5; i++) {
    assert.equal(finalLeads[i].finalScore, 60 + (i + 1) * 5);
    assert.equal(persistedLeads.get(`lead_${i + 1}`)?.finalScore, 60 + (i + 1) * 5);
  }
});

test("runConcurrentLeadJob continues when one lead fails and marks job partially_completed", async () => {
  const leads = [1, 2, 3, 4].map((n) => makeLead(n));
  const job = makeJob(leads);

  const { job: finalJob, leads: finalLeads } = await runConcurrentLeadJob({
    initialJob: job,
    initialLeads: leads,
    concurrency: 2,
    saveJob: async () => {},
    saveProgress: async () => {},
    scoreOneLead: async (lead) => {
      await delay(lead.rowIndex === 2 ? 5 : 20);
      if (lead.leadId === "lead_2") {
        throw new Error("Simulated Gemini 429 rate limit");
      }
      return makeResult(82);
    },
  });

  assert.equal(finalJob.status, "partially_completed");
  assert.equal(finalJob.stats.scoredCount, 3);
  assert.equal(finalJob.stats.failedCount, 1);
  assert.equal(finalLeads[1].status, "failed");
  assert.match(finalLeads[1].errorMessage || "", /429/);
  assert.equal(finalLeads[0].status, "scored");
  assert.equal(finalLeads[2].status, "scored");
  assert.equal(finalLeads[3].status, "scored");
});

test("runConcurrentLeadJob skips already-completed leads on resume", async () => {
  const leads = [
    makeLead(1, "scored", 90),
    makeLead(2, "scored", 72),
    makeLead(3, "pending", null),
    makeLead(4, "pending", null),
  ];
  const job = makeJob(leads);
  const scoredCalls: string[] = [];

  const { job: finalJob, leads: finalLeads, processedInRun } =
    await runConcurrentLeadJob({
      initialJob: job,
      initialLeads: leads,
      concurrency: 3,
      saveJob: async () => {},
      saveProgress: async () => {},
      scoreOneLead: async (lead) => {
        scoredCalls.push(lead.leadId);
        await delay(5);
        return makeResult(80);
      },
    });

  assert.equal(processedInRun, 2);
  assert.deepEqual(scoredCalls.sort(), ["lead_3", "lead_4"]);
  assert.equal(finalJob.status, "completed");
  assert.equal(finalJob.stats.scoredCount, 4);
  assert.equal(finalLeads[0].finalScore, 90);
  assert.equal(finalLeads[1].finalScore, 72);
});
