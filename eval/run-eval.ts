import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_BUSINESS_CONTEXT,
  DEFAULT_SCORING_CRITERIA,
} from "../lib/demoData";
import { runMockLeadEvaluation } from "../lib/mockScorer";
import { validateAndComputeScore } from "../lib/scoring";
import { isGeminiConfigured } from "../lib/config";
import { scoreSingleLeadWithGemini } from "../lib/gemini";
import type { ColumnMapping, PriorityLevel } from "../types/scoring";

interface EvalCase {
  id: string;
  expectedPriority: PriorityLevel;
  expectNeedsReview: boolean;
  expectMissingInfo: boolean;
  mappedData: Partial<Record<keyof ColumnMapping, string>>;
}

interface EvalDataset {
  description: string;
  cases: EvalCase[];
}

async function main() {
  const mode = process.argv.includes("--gemini") ? "gemini" : "mock";
  const datasetPath = path.resolve(process.cwd(), "eval/dataset.json");
  const dataset = JSON.parse(
    fs.readFileSync(datasetPath, "utf-8")
  ) as EvalDataset;

  console.log("=== LeadIQ Evaluation Runner ===");
  console.log(`Mode: ${mode === "gemini" ? "REAL GEMINI API" : "DETERMINISTIC MOCK (NOT AN LLM)"}`);
  console.log(`Cases: ${dataset.cases.length}`);
  console.log(
    "Note: Labels are fictional author-assigned rubric expectations, NOT real-world conversion metrics.\n"
  );

  if (mode === "gemini" && !isGeminiConfigured()) {
    console.error("GEMINI_API_KEY is not configured. Run without --gemini for deterministic mock evaluation.");
    process.exit(1);
  }

  let schemaValid = 0;
  let criteriaComplete = 0;
  let mathExact = 0;
  let evidencePresent = 0;
  let priorityMatch = 0;
  let reviewFlagMatch = 0;
  let missingInfoMatch = 0;

  for (const tc of dataset.cases) {
    const leadId = `eval_${tc.id}`;
    const rawOutput =
      mode === "gemini"
        ? await scoreSingleLeadWithGemini({
            leadId,
            mappedData: tc.mappedData,
            originalData: tc.mappedData as Record<string, string>,
            criteria: DEFAULT_SCORING_CRITERIA,
            businessContext: DEFAULT_BUSINESS_CONTEXT,
            researchFindings: [],
            timeoutMs: 25000,
          })
        : runMockLeadEvaluation({
            leadId,
            mappedData: tc.mappedData,
            criteria: DEFAULT_SCORING_CRITERIA,
            businessContext: DEFAULT_BUSINESS_CONTEXT,
          });

    const computed = validateAndComputeScore({
      rawOutput,
      expectedLeadId: leadId,
      criteria: DEFAULT_SCORING_CRITERIA,
      mappedData: tc.mappedData,
    });

    const isValidSchema = computed.criterionEvaluations.length > 0;
    const allCriteriaScored =
      computed.criterionEvaluations.length === DEFAULT_SCORING_CRITERIA.length;
    const recomputedSum =
      Math.round(
        computed.criterionEvaluations.reduce(
          (sum, c) => sum + (c.weightedPoints ?? 0),
          0
        ) * 10
      ) / 10;
    const isMathExact =
      computed.status === "needs_review"
        ? computed.finalScore === null
        : computed.finalScore !== null &&
          Math.abs(computed.finalScore - recomputedSum) <= 0.1;
    const hasEvidence = computed.criterionEvaluations.every(
      (c) => c.evidence.trim().length > 0
    );
    const isPriorityOk = computed.priority === tc.expectedPriority;
    const isReviewOk =
      (computed.status === "needs_review") === tc.expectNeedsReview;
    const hasMissing = computed.missingInformation.length > 0;
    const isMissingOk = tc.expectMissingInfo ? hasMissing : true;

    if (isValidSchema) schemaValid++;
    if (allCriteriaScored) criteriaComplete++;
    if (isMathExact) mathExact++;
    if (hasEvidence) evidencePresent++;
    if (isPriorityOk) priorityMatch++;
    if (isReviewOk) reviewFlagMatch++;
    if (isMissingOk) missingInfoMatch++;

    console.log(
      `[${isPriorityOk && isReviewOk ? "PASS" : "CHECK"}] ${tc.id}: score=${computed.finalScore ?? "null"} priority=${computed.priority} (expected=${tc.expectedPriority}) status=${computed.status}`
    );
  }

  const total = dataset.cases.length;
  console.log("\n--- Summary ---");
  console.log(`Schema validated:        ${schemaValid}/${total}`);
  console.log(`All criteria scored:     ${criteriaComplete}/${total}`);
  console.log(`Weighted math exact:     ${mathExact}/${total}`);
  console.log(`Evidence present:        ${evidencePresent}/${total}`);
  console.log(`Priority matches label:  ${priorityMatch}/${total}`);
  console.log(`Review flag matches:     ${reviewFlagMatch}/${total}`);
  console.log(`Missing info detected:   ${missingInfoMatch}/${total}`);
}

main().catch((err) => {
  console.error("Evaluation failed:", err);
  process.exit(1);
});
