import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { escapeCsvCell, validateSafeExternalUrl } from "../lib/security";
import { buildExportCsv } from "../app/api/jobs/[id]/export/route";
import type { JobRecord, LeadResultRecord } from "../types/scoring";

test("validateSafeExternalUrl blocks SSRF targets and allows public https URLs", () => {
  assert.equal(validateSafeExternalUrl("https://example.com/about").safe, true);
  assert.equal(validateSafeExternalUrl("http://localhost:3000/api").safe, false);
  assert.equal(validateSafeExternalUrl("http://127.0.0.1/admin").safe, false);
  assert.equal(validateSafeExternalUrl("http://169.254.169.254/latest").safe, false);
  assert.equal(validateSafeExternalUrl("http://192.168.1.10/").safe, false);
  assert.equal(validateSafeExternalUrl("file:///etc/passwd").safe, false);
});

test("escapeCsvCell neutralizes formula injection", () => {
  assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), `"'=CMD|' /C calc'!A0"`);
  assert.equal(escapeCsvCell("+1+1"), `"'+1+1"`);
  assert.equal(escapeCsvCell("-2+3"), `"'-2+3"`);
  assert.equal(escapeCsvCell("@SUM(A1:A2)"), `"'@SUM(A1:A2)"`);
  assert.equal(escapeCsvCell("normal text"), `"normal text"`);
  assert.equal(escapeCsvCell(`say "hi"`), `"say ""hi"""`);
});

test("buildExportCsv preserves original uploaded columns and handles null criterion scores", () => {
  const job: JobRecord = {
    id: "job_1",
    ownerId: "usr_1",
    name: "Demo",
    fileName: "demo.csv",
    status: "completed",
    scoringMode: "upload_only",
    provider: "mock",
    businessContext: "",
    criteria: [],
    columnMapping: { name: "Full Name" },
    originalHeaders: ["Full Name", "Custom CRM ID"],
    researchEnabled: false,
    researchDisclosureAccepted: false,
    errorMessage: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    stats: {
      totalLeads: 1,
      processedCount: 1,
      scoredCount: 0,
      needsReviewCount: 1,
      failedCount: 0,
      duplicateCount: 0,
      highCount: 0,
      mediumCount: 0,
      lowCount: 0,
      avgScore: null,
    },
  };
  const leads: LeadResultRecord[] = [
    {
      id: "res_1",
      jobId: "job_1",
      leadId: "lead_1",
      rowIndex: 1,
      status: "needs_review",
      originalData: { "Full Name": "Maya Lin", "Custom CRM ID": "CRM-42" },
      mappedData: { name: "Maya Lin" },
      isDuplicate: false,
      finalScore: null,
      priority: "needs_review",
      explanation: "Insufficient evidence.",
      criterionEvaluations: [
        {
          criterionId: "intent",
          criterionName: "Stated Need",
          rawScore: null,
          weight: 100,
          weightedPoints: null,
          evidence: "No notes.",
          evidenceSource: "uploaded_data",
          missingInfo: ["Notes"],
          uncertain: true,
        },
      ],
      userProvidedFacts: ["Name: Maya Lin"],
      researchFindings: [],
      modelInferences: [],
      missingInformation: ["Notes"],
      reviewReason: "Missing/null required criteria",
      errorMessage: null,
      providerUsed: "mock",
      attempts: 1,
      updatedAt: new Date().toISOString(),
    },
  ];

  const csv = buildExportCsv(job, leads);
  assert.ok(csv.includes(`"Full Name","Custom CRM ID"`));
  assert.ok(csv.includes(`"Maya Lin","CRM-42"`));
  assert.ok(csv.includes(`"Stated Need: N/A (insufficient evidence, w=100%)"`));
});

test("Razorpay payment code and n8n workflow code have been removed", () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf-8")
  ) as { dependencies?: Record<string, string> };

  // Payment removal
  assert.equal(pkg.dependencies?.razorpay, undefined);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), "app/api/razorpay")), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), "components/PricingCard.tsx")), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), "lib/razorpay.ts")), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), "lib/tokenStore.ts")), false);

  // n8n removal
  assert.equal(fs.existsSync(path.resolve(process.cwd(), "n8n")), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), "app/api/webhooks/n8n")), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), "app/api/webhook/n8n")), false);
});
