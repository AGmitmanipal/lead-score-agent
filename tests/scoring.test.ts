import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCriteriaWeights,
  scoreToPriority,
  validateAndComputeScore,
} from "../lib/scoring";
import { DEFAULT_SCORING_CRITERIA } from "../lib/demoData";
import { runMockLeadEvaluation } from "../lib/mockScorer";

test("normalizeCriteriaWeights sums to exactly 100", () => {
  const normalized = normalizeCriteriaWeights([
    { id: "a", name: "A", description: "desc", weight: 1 },
    { id: "b", name: "B", description: "desc", weight: 1 },
    { id: "c", name: "C", description: "desc", weight: 1 },
  ]);
  const sum =
    Math.round(normalized.reduce((acc, c) => acc + c.weight, 0) * 100) / 100;
  assert.equal(sum, 100);
});

test("validateAndComputeScore computes deterministic weighted score", () => {
  const criteria = [
    { id: "fit", name: "Fit", description: "d", weight: 60, required: true },
    { id: "intent", name: "Intent", description: "d", weight: 40, required: true },
  ];
  const computed = validateAndComputeScore({
    criteria,
    expectedLeadId: "lead_1",
    mappedData: { name: "Maya", email: "maya@example.com", company: "CloudCo" },
    rawOutput: {
      leadId: "lead_1",
      criterionScores: [
        {
          criterionId: "fit",
          rawScore: 80,
          evidence: "Matches B2B SaaS.",
          evidenceSource: "uploaded_data",
          missingInfo: [],
          uncertain: false,
        },
        {
          criterionId: "intent",
          rawScore: 50,
          evidence: "Downloaded guide.",
          evidenceSource: "uploaded_data",
          missingInfo: ["Timeline"],
          uncertain: false,
        },
      ],
      explanation: "Solid fit with moderate intent.",
    },
  });

  // (80 * 60 + 50 * 40) / 100 = (4800 + 2000) / 100 = 68.0
  assert.equal(computed.status, "scored");
  assert.equal(computed.finalScore, 68);
  assert.equal(computed.priority, "medium");
  assert.equal(computed.missingInformation.includes("Timeline"), true);
});

test("null required criterion score yields finalScore=null and needs_review (never 0)", () => {
  const computed = validateAndComputeScore({
    criteria: [
      { id: "fit", name: "Fit", description: "d", weight: 60, required: true },
      { id: "intent", name: "Intent", description: "d", weight: 40, required: true },
    ],
    mappedData: { name: "Maya", email: "maya@example.com", company: "CloudCo" },
    rawOutput: {
      criterionScores: [
        {
          criterionId: "fit",
          rawScore: 90,
          evidence: "B2B SaaS match.",
          evidenceSource: "uploaded_data",
        },
        {
          criterionId: "intent",
          rawScore: null,
          evidence: "No notes or intent data provided.",
          evidenceSource: "uploaded_data",
          missingInfo: ["Stated need"],
          uncertain: true,
        },
      ],
      explanation: "Cannot evaluate intent from uploaded data.",
    },
  });

  assert.equal(computed.status, "needs_review");
  assert.equal(computed.priority, "needs_review");
  assert.equal(computed.finalScore, null);
});

test("mismatched leadId is flagged needs_review", () => {
  const computed = validateAndComputeScore({
    expectedLeadId: "lead_expected",
    criteria: [
      { id: "fit", name: "Fit", description: "d", weight: 100, required: true },
    ],
    mappedData: { name: "Maya", email: "maya@example.com" },
    rawOutput: {
      leadId: "lead_other",
      criterionScores: [
        {
          criterionId: "fit",
          rawScore: 80,
          evidence: "Fit.",
          evidenceSource: "uploaded_data",
        },
      ],
      explanation: "Wrong lead echoed.",
    },
  });

  assert.equal(computed.status, "needs_review");
  assert.equal(computed.finalScore, null);
});

test("validateAndComputeScore flags invalid output and missing required criteria for review", () => {
  const invalid = validateAndComputeScore({
    criteria: DEFAULT_SCORING_CRITERIA,
    mappedData: { name: "Maya", company: "CloudCo" },
    rawOutput: { notValid: true },
  });
  assert.equal(invalid.status, "needs_review");
  assert.equal(invalid.finalScore, null);

  const missingCriterion = validateAndComputeScore({
    criteria: [
      { id: "fit", name: "Fit", description: "d", weight: 50, required: true },
      { id: "intent", name: "Intent", description: "d", weight: 50, required: true },
    ],
    mappedData: { name: "Maya", company: "CloudCo" },
    rawOutput: {
      criterionScores: [
        {
          criterionId: "fit",
          rawScore: 90,
          evidence: "Good fit.",
          evidenceSource: "uploaded_data",
        },
      ],
      explanation: "Only scored one criterion.",
    },
  });
  assert.equal(missingCriterion.status, "needs_review");
  assert.equal(missingCriterion.finalScore, null);
});

test("validateAndComputeScore downgrades web_research source when no sources exist", () => {
  const computed = validateAndComputeScore({
    criteria: [
      { id: "fit", name: "Fit", description: "d", weight: 100, required: true },
    ],
    mappedData: { name: "Maya", email: "maya@example.com", company: "CloudCo" },
    researchFindings: [],
    rawOutput: {
      criterionScores: [
        {
          criterionId: "fit",
          rawScore: 80,
          evidence: "Claimed from web.",
          evidenceSource: "web_research",
        },
      ],
      explanation: "Test downgrade.",
    },
  });

  assert.equal(
    computed.criterionEvaluations[0].evidenceSource,
    "model_inference"
  );
});

test("sparse lead row returns null scores and is flagged needs_review", () => {
  const raw = runMockLeadEvaluation({
    leadId: "lead_sparse",
    mappedData: { name: "Unknown", notes: "Incomplete form." },
    criteria: DEFAULT_SCORING_CRITERIA,
    businessContext: "B2B SaaS",
  });
  const computed = validateAndComputeScore({
    rawOutput: raw,
    expectedLeadId: "lead_sparse",
    criteria: DEFAULT_SCORING_CRITERIA,
    mappedData: { name: "Unknown", notes: "Incomplete form." },
  });
  assert.equal(computed.status, "needs_review");
  assert.equal(computed.priority, "needs_review");
  assert.equal(computed.finalScore, null);
});

test("scoreToPriority default thresholds: High >= 75, Medium >= 50, Low < 50", () => {
  assert.equal(scoreToPriority(100), "high");
  assert.equal(scoreToPriority(75), "high");
  assert.equal(scoreToPriority(74.9), "medium");
  assert.equal(scoreToPriority(50), "medium");
  assert.equal(scoreToPriority(49.9), "low");
  assert.equal(scoreToPriority(0), "low");
  assert.equal(scoreToPriority(null), "needs_review");
});
