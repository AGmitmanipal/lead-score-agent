import test from "node:test";
import assert from "node:assert/strict";
import {
  clampScoringRpmLimit,
  createSlidingWindowRateLimiter,
} from "../lib/rateLimiter";
import { runConcurrentLeadJob } from "../lib/concurrentJobRunner";
import { DEFAULT_SCORING_CRITERIA } from "../lib/demoData";
import { summarizeLeads } from "../lib/jobState";
import type { JobRecord, LeadResultRecord } from "../types/scoring";

test("clampScoringRpmLimit enforces bounds [1, 120] and defaults invalid values to 15", () => {
  assert.equal(clampScoringRpmLimit(undefined), 15);
  assert.equal(clampScoringRpmLimit("abc"), 15);
  assert.equal(clampScoringRpmLimit(0), 1);
  assert.equal(clampScoringRpmLimit(-10), 1);
  assert.equal(clampScoringRpmLimit(25.9), 25);
  assert.equal(clampScoringRpmLimit(500), 120);
});

test("createSlidingWindowRateLimiter spaces requests past the RPM cap without exceeding the window", async () => {
  let fakeTime = 1_000_000;
  const sleepCalls: number[] = [];
  const startTimes: number[] = [];

  const limiter = createSlidingWindowRateLimiter({
    maxRequestsPerMinute: 2,
    windowMs: 60_000,
    now: () => fakeTime,
    sleep: async (ms) => {
      sleepCalls.push(ms);
      fakeTime += ms;
    },
  });

  // Launch 4 concurrent acquire() calls with a 2-per-minute cap
  await Promise.all([
    limiter.acquire().then(() => startTimes.push(fakeTime)),
    limiter.acquire().then(() => startTimes.push(fakeTime)),
    limiter.acquire().then(() => startTimes.push(fakeTime)),
    limiter.acquire().then(() => startTimes.push(fakeTime)),
  ]);

  assert.deepEqual(startTimes, [1_000_000, 1_000_000, 1_060_000, 1_060_000]);
  assert.deepEqual(sleepCalls, [60_000]);
});

test("runConcurrentLeadJob invokes the injected rate limiter once per pending lead", async () => {
  const leads: LeadResultRecord[] = [1, 2, 3].map((n) => ({
    id: `res_${n}`,
    jobId: "job_rl",
    leadId: `lead_${n}`,
    rowIndex: n,
    status: "pending",
    originalData: { Name: `Lead ${n}` },
    mappedData: { name: `Lead ${n}` },
    isDuplicate: false,
    duplicateOfRow: null,
    finalScore: null,
    priority: "needs_review",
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
  }));

  const job: JobRecord = {
    id: "job_rl",
    name: "Rate Limit Test",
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
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: null,
    stats: summarizeLeads(leads),
  };

  let acquired = 0;
  await runConcurrentLeadJob({
    initialJob: job,
    initialLeads: leads,
    concurrency: 2,
    rateLimiter: {
      acquire: async () => {
        acquired++;
      },
    },
    saveJob: async () => {},
    saveProgress: async () => {},
    scoreOneLead: async () => ({
      status: "scored",
      finalScore: 80,
      priority: "high",
      explanation: "Good fit.",
      criterionEvaluations: [],
      userProvidedFacts: [],
      researchFindings: [],
      modelInferences: [],
      missingInformation: [],
      reviewReason: null,
      providerUsed: "mock",
    }),
  });

  assert.equal(acquired, 3);
});
