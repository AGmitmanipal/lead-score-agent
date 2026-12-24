import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  closeDbForTesting,
  createJobWithLeads,
  deleteJobForOwner,
  getDb,
  getJobById,
  getLeadResultsForJob,
  listJobsForOwner,
  recalculateJobTerminalStatus,
  recordJobEventIfNew,
  resetLeadsForRetry,
  saveLeadResult,
} from "../lib/db";
import { DEFAULT_SCORING_CRITERIA, DEMO_COLUMN_MAPPING } from "../lib/demoData";
import { processJobById } from "../lib/asyncJobRunner";

test("SQLite job persistence, user isolation, lifecycle, retry, and event idempotency", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "leadiq-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  process.env.DATABASE_PATH = dbPath;
  closeDbForTesting();
  getDb(dbPath);

  try {
    const job = createJobWithLeads({
      ownerId: "usr_owner_a_1234",
      name: "Test Job A",
      fileName: "test.csv",
      scoringMode: "upload_only",
      provider: "mock",
      businessContext: "B2B SaaS",
      criteria: DEFAULT_SCORING_CRITERIA,
      columnMapping: DEMO_COLUMN_MAPPING,
      originalHeaders: ["Full Name", "Work Email", "Company", "Job Title", "Industry", "Company Size", "Notes"],
      researchEnabled: false,
      researchDisclosureAccepted: false,
      leads: [
        {
          rowIndex: 1,
          originalData: {
            "Full Name": "Maya Lin",
            "Work Email": "maya@cloud.example",
            Company: "CloudCo",
            "Job Title": "VP Sales",
            Industry: "B2B SaaS",
            "Company Size": "120 employees",
            Notes: "Requested pricing for Q3.",
          },
          mappedData: {
            name: "Maya Lin",
            email: "maya@cloud.example",
            company: "CloudCo",
            title: "VP Sales",
            industry: "B2B SaaS",
            companySize: "120 employees",
            notes: "Requested pricing for Q3.",
          },
          isDuplicate: false,
        },
        {
          rowIndex: 2,
          originalData: { "Full Name": "Blank Row" },
          mappedData: { name: "Blank Row" },
          isDuplicate: false,
        },
      ],
    });

    // User isolation: Owner B cannot read or delete Owner A's job
    assert.equal(getJobById(job.id, "usr_owner_b_5678"), null);
    assert.equal(listJobsForOwner("usr_owner_b_5678").length, 0);
    assert.equal(deleteJobForOwner(job.id, "usr_owner_b_5678"), false);

    // Owner A can read it
    assert.ok(getJobById(job.id, "usr_owner_a_1234"));

    // Run job through deterministic mock runner
    await processJobById(job.id);
    const updatedJob = getJobById(job.id, "usr_owner_a_1234")!;
    assert.equal(updatedJob.status, "partially_completed");
    assert.equal(updatedJob.stats.scoredCount, 1);
    assert.equal(updatedJob.stats.needsReviewCount, 1);

    // Simulate restart by closing and reopening the same SQLite file
    closeDbForTesting();
    const afterRestart = getJobById(job.id, "usr_owner_a_1234")!;
    assert.equal(afterRestart.stats.totalLeads, 2);
    assert.equal(afterRestart.status, "partially_completed");

    // Idempotent event tracking
    const first = recordJobEventIfNew({
      eventId: "evt_unique_1",
      jobId: job.id,
      eventType: "lead_scored",
      payload: { ok: true },
    });
    const second = recordJobEventIfNew({
      eventId: "evt_unique_1",
      jobId: job.id,
      eventType: "lead_scored",
      payload: { ok: true },
    });
    assert.equal(first, true);
    assert.equal(second, false);

    // Retry resets failed/needs_review leads back to pending
    const resetCount = resetLeadsForRetry(job.id);
    assert.equal(resetCount, 1);
    const leads = getLeadResultsForJob(job.id);
    assert.equal(leads[1].status, "pending");

    // Force failure terminal check
    saveLeadResult({
      jobId: job.id,
      leadId: leads[1].leadId,
      status: "failed",
      finalScore: null,
      priority: "needs_review",
      explanation: "err",
      criterionEvaluations: [],
      userProvidedFacts: [],
      researchFindings: [],
      modelInferences: [],
      missingInformation: [],
      providerUsed: "mock",
    });
    assert.equal(recalculateJobTerminalStatus(job.id), "partially_completed");
  } finally {
    closeDbForTesting();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.DATABASE_PATH;
  }
});
