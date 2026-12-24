import { z } from "zod";
import { getPriorityThresholds } from "@/lib/config";
import type {
  ColumnMapping,
  CriterionEvaluation,
  LeadStatus,
  PriorityLevel,
  ResearchFinding,
  ScoringCriterion,
} from "@/types/scoring";

export const ScoringCriterionSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "Criterion id must be alphanumeric/underscore/hyphen"),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(400),
  weight: z.number().finite().positive().max(1000),
  required: z.boolean().optional().default(true),
});

export const CriteriaListSchema = z
  .array(ScoringCriterionSchema)
  .min(1, "At least one scoring criterion is required")
  .max(12, "Maximum of 12 scoring criteria allowed");

export const ColumnMappingSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  company: z.string().optional(),
  title: z.string().optional(),
  industry: z.string().optional(),
  companySize: z.string().optional(),
  website: z.string().optional(),
  notes: z.string().optional(),
});

/**
 * Each criterion score returned by Gemini (or the local mock scorer).
 * `rawScore` may be `null` when there is insufficient evidence — missing data
 * must never be silently converted to 0.
 */
export const RawCriterionScoreSchema = z.object({
  criterionId: z.string().min(1),
  rawScore: z.number().finite().min(0).max(100).nullable(),
  evidence: z.string().trim().min(1).max(500),
  evidenceSource: z.enum(["uploaded_data", "web_research", "model_inference"]),
  missingInfo: z.array(z.string().trim().max(200)).max(10).default([]),
  uncertain: z.boolean().default(false),
});

export const RawModelScoringOutputSchema = z.object({
  leadId: z.string().trim().min(1).optional(),
  criterionScores: z.array(RawCriterionScoreSchema).min(1),
  explanation: z.string().trim().min(5).max(800),
  userProvidedFacts: z.array(z.string().trim().max(300)).max(15).default([]),
  modelInferences: z.array(z.string().trim().max(300)).max(15).default([]),
  missingInformation: z.array(z.string().trim().max(300)).max(15).default([]),
});

export type RawModelScoringOutput = z.infer<typeof RawModelScoringOutputSchema>;

export interface ComputedLeadScore {
  status: LeadStatus;
  finalScore: number | null;
  priority: PriorityLevel;
  explanation: string;
  criterionEvaluations: CriterionEvaluation[];
  userProvidedFacts: string[];
  researchFindings: ResearchFinding[];
  modelInferences: string[];
  missingInformation: string[];
  reviewReason: string | null;
}

/**
 * Normalizes criterion weights so they sum cleanly to 100.
 * Rounding residual is applied to the largest weight so totals equal exactly 100.00.
 */
export function normalizeCriteriaWeights(
  criteria: ScoringCriterion[]
): ScoringCriterion[] {
  const total = criteria.reduce((sum, c) => sum + Math.max(0, c.weight), 0);
  if (total <= 0) {
    throw new Error("Scoring criterion weights must sum to a positive number.");
  }

  const normalized = criteria.map((c) => ({
    ...c,
    weight: Math.round(((c.weight / total) * 100) * 100) / 100,
  }));

  const normalizedSum =
    Math.round(normalized.reduce((sum, c) => sum + c.weight, 0) * 100) / 100;
  const diff = Math.round((100 - normalizedSum) * 100) / 100;

  if (diff !== 0 && normalized.length > 0) {
    let maxIdx = 0;
    for (let i = 1; i < normalized.length; i++) {
      if (normalized[i].weight > normalized[maxIdx].weight) maxIdx = i;
    }
    normalized[maxIdx].weight =
      Math.round((normalized[maxIdx].weight + diff) * 100) / 100;
  }

  return normalized;
}

/**
 * Deterministically maps a numeric score (0-100) to a heuristic priority tier.
 * Defaults: High >= 75, Medium >= 50, Low < 50.
 */
export function scoreToPriority(
  score: number | null,
  thresholds = getPriorityThresholds()
): PriorityLevel {
  if (score === null || !Number.isFinite(score)) return "needs_review";
  if (score >= thresholds.high) return "high";
  if (score >= thresholds.medium) return "medium";
  return "low";
}

/**
 * Validates raw Gemini/mock output and computes the final weighted score
 * deterministically on the server:
 *
 *   finalScore = sum(criterionScore * criterionWeight) / sum(criterionWeights)
 *   rounded to 1 decimal place (0.1 precision).
 *
 * Missing/null required scores are NEVER silently treated as 0 — the lead is
 * marked `needs_review` with `finalScore: null`.
 */
export function validateAndComputeScore(params: {
  rawOutput: unknown;
  criteria: ScoringCriterion[];
  mappedData: Partial<Record<keyof ColumnMapping, string>>;
  expectedLeadId?: string;
  researchFindings?: ResearchFinding[];
}): ComputedLeadScore {
  const {
    rawOutput,
    mappedData,
    expectedLeadId,
    researchFindings = [],
  } = params;
  const criteria = normalizeCriteriaWeights(params.criteria);

  const parsed = RawModelScoringOutputSchema.safeParse(rawOutput);
  if (!parsed.success) {
    const issueSummary = parsed.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");

    return {
      status: "needs_review",
      finalScore: null,
      priority: "needs_review",
      explanation:
        "The scoring output did not pass structured validation and was flagged for manual review.",
      criterionEvaluations: [],
      userProvidedFacts: buildUserFactsFromMapped(mappedData),
      researchFindings,
      modelInferences: [],
      missingInformation: ["Valid structured criterion scores"],
      reviewReason: `Invalid scoring output schema: ${issueSummary}`,
    };
  }

  const data = parsed.data;

  // Reject mismatched leadId if the model echoed a different lead
  if (expectedLeadId && data.leadId && data.leadId !== expectedLeadId) {
    return {
      status: "needs_review",
      finalScore: null,
      priority: "needs_review",
      explanation:
        "The returned assessment referenced a different lead ID and was flagged for review.",
      criterionEvaluations: [],
      userProvidedFacts: buildUserFactsFromMapped(mappedData),
      researchFindings,
      modelInferences: [],
      missingInformation: ["Matching leadId in scoring output"],
      reviewReason: `Lead ID mismatch (expected ${expectedLeadId}, got ${data.leadId})`,
    };
  }

  const scoreMap = new Map(data.criterionScores.map((s) => [s.criterionId, s]));

  const criterionEvaluations: CriterionEvaluation[] = [];
  const missingRequired: string[] = [];
  let weightedNumerator = 0;
  let activeWeightSum = 0;
  let uncertainRequiredCount = 0;
  const collectedMissing = new Set<string>(data.missingInformation);

  for (const criterion of criteria) {
    const entry = scoreMap.get(criterion.id);

    if (!entry) {
      if (criterion.required !== false) {
        missingRequired.push(`${criterion.name} (not returned)`);
      }
      collectedMissing.add(`Missing score for criterion: ${criterion.name}`);
      continue;
    }

    for (const m of entry.missingInfo) {
      if (m.trim()) collectedMissing.add(m.trim());
    }

    // Do not allow claiming web_research source if no actual citations exist
    const effectiveSource =
      entry.evidenceSource === "web_research" && researchFindings.length === 0
        ? "model_inference"
        : entry.evidenceSource;

    if (entry.rawScore === null) {
      if (criterion.required !== false) {
        missingRequired.push(`${criterion.name} (insufficient evidence)`);
      }
      collectedMissing.add(
        `Insufficient evidence to score criterion: ${criterion.name}`
      );
      criterionEvaluations.push({
        criterionId: criterion.id,
        criterionName: criterion.name,
        rawScore: null,
        weight: criterion.weight,
        weightedPoints: null,
        evidence: entry.evidence,
        evidenceSource: effectiveSource,
        missingInfo: entry.missingInfo,
        uncertain: true,
      });
      continue;
    }

    const rawScore = Math.round(entry.rawScore);
    const weightedPoints =
      Math.round(((rawScore * criterion.weight) / 100) * 100) / 100;

    weightedNumerator += rawScore * criterion.weight;
    activeWeightSum += criterion.weight;

    if (entry.uncertain && criterion.required !== false) {
      uncertainRequiredCount++;
    }

    criterionEvaluations.push({
      criterionId: criterion.id,
      criterionName: criterion.name,
      rawScore,
      weight: criterion.weight,
      weightedPoints,
      evidence: entry.evidence,
      evidenceSource: effectiveSource,
      missingInfo: entry.missingInfo,
      uncertain: entry.uncertain,
    });
  }

  const userProvidedFacts =
    data.userProvidedFacts.length > 0
      ? data.userProvidedFacts
      : buildUserFactsFromMapped(mappedData);

  // Never silently treat missing/null required scores as zero
  if (missingRequired.length > 0 || activeWeightSum <= 0) {
    return {
      status: "needs_review",
      finalScore: null,
      priority: "needs_review",
      explanation:
        missingRequired.length > 0
          ? `Insufficient evidence or missing score for required criterion: ${missingRequired.join(", ")}. Flagged for manual review instead of assuming zero.`
          : "No valid criterion weights could be calculated. Flagged for manual review.",
      criterionEvaluations,
      userProvidedFacts,
      researchFindings,
      modelInferences: data.modelInferences,
      missingInformation: Array.from(collectedMissing),
      reviewReason:
        missingRequired.length > 0
          ? `Missing/null required criteria: ${missingRequired.join(", ")}`
          : "Zero usable criterion weight",
    };
  }

  const finalScore =
    Math.round(
      Math.min(100, Math.max(0, weightedNumerator / activeWeightSum)) * 10
    ) / 10;

  const coreFieldCount = [
    mappedData.name,
    mappedData.email,
    mappedData.company,
    mappedData.title,
  ].filter((v) => v && v.trim() !== "").length;

  const reviewReasons: string[] = [];
  if (coreFieldCount <= 1) {
    reviewReasons.push(
      "Insufficient identifying fields (fewer than 2 of: name, email, company, title)."
    );
  }
  if (uncertainRequiredCount >= 2) {
    reviewReasons.push(
      `${uncertainRequiredCount} required criteria were marked uncertain.`
    );
  }

  if (reviewReasons.length > 0) {
    return {
      status: "needs_review",
      finalScore: null,
      priority: "needs_review",
      explanation: data.explanation,
      criterionEvaluations,
      userProvidedFacts,
      researchFindings,
      modelInferences: data.modelInferences,
      missingInformation: Array.from(collectedMissing),
      reviewReason: reviewReasons.join(" "),
    };
  }

  return {
    status: "scored",
    finalScore,
    priority: scoreToPriority(finalScore),
    explanation: data.explanation,
    criterionEvaluations,
    userProvidedFacts,
    researchFindings,
    modelInferences: data.modelInferences,
    missingInformation: Array.from(collectedMissing),
    reviewReason: null,
  };
}

export function buildUserFactsFromMapped(
  mappedData: Partial<Record<keyof ColumnMapping, string>>
): string[] {
  const facts: string[] = [];
  if (mappedData.name) facts.push(`Name: ${mappedData.name}`);
  if (mappedData.title) facts.push(`Title: ${mappedData.title}`);
  if (mappedData.company) facts.push(`Company: ${mappedData.company}`);
  if (mappedData.industry) facts.push(`Industry: ${mappedData.industry}`);
  if (mappedData.companySize) facts.push(`Company size: ${mappedData.companySize}`);
  if (mappedData.email) facts.push(`Email: ${mappedData.email}`);
  if (mappedData.website) facts.push(`Website: ${mappedData.website}`);
  if (mappedData.notes) facts.push(`Notes: ${mappedData.notes}`);
  return facts;
}
