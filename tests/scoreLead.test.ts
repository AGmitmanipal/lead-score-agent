import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SCORING_CRITERIA } from "../lib/demoData";
import { scoreLead } from "../lib/scoreLead";

test("server lead-scoring service returns validated mock results without persistence", async () => {
  const previousProvider = process.env.SCORING_PROVIDER;
  process.env.SCORING_PROVIDER = "mock";
  try {
    const result = await scoreLead({
      leadId: "lead_test_1",
      mappedData: {
        name: "Maya Lin",
        email: "maya@example.test",
        company: "CloudCo",
        title: "VP Sales",
        industry: "B2B SaaS",
        companySize: "120 employees",
        notes: "Requested pricing for Q3.",
      },
      originalData: {
        Name: "Maya Lin",
        Company: "CloudCo",
      },
      criteria: DEFAULT_SCORING_CRITERIA,
      businessContext: "B2B software buyers",
      isDuplicate: false,
      duplicateOfRow: null,
      researchEnabled: false,
      researchDisclosureAccepted: false,
      performResearch: false,
    });

    assert.equal(result.providerUsed, "mock");
    assert.equal(result.status, "scored");
    assert.equal(result.finalScore, 87.9);
    assert.equal(result.criterionEvaluations.length, DEFAULT_SCORING_CRITERIA.length);
  } finally {
    if (previousProvider === undefined) delete process.env.SCORING_PROVIDER;
    else process.env.SCORING_PROVIDER = previousProvider;
  }
});
