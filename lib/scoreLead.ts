import { getConfiguredProvider, getLimits } from "@/lib/config";
import { scoreSingleLeadWithGemini } from "@/lib/gemini";
import { runMockLeadEvaluation } from "@/lib/mockScorer";
import { validateAndComputeScore } from "@/lib/scoring";
import { researchLeadOnWeb } from "@/lib/webResearch";
import type {
  ColumnMapping,
  ResearchFinding,
  ScoringCriterion,
} from "@/types/scoring";

export interface ScoreLeadInput {
  leadId: string;
  mappedData: Partial<Record<keyof ColumnMapping, string>>;
  originalData: Record<string, string>;
  criteria: ScoringCriterion[];
  businessContext: string;
  isDuplicate: boolean;
  duplicateOfRow: number | null;
  researchEnabled: boolean;
  researchDisclosureAccepted: boolean;
  performResearch: boolean;
}

export async function scoreLead(input: ScoreLeadInput) {
  const provider = getConfiguredProvider();
  const limits = getLimits();
  let researchFindings: ResearchFinding[] = [];
  const additionalInferences: string[] = [];

  if (
    input.researchEnabled &&
    input.researchDisclosureAccepted &&
    input.performResearch &&
    !input.isDuplicate
  ) {
    const research = await researchLeadOnWeb(
      input.mappedData,
      limits.perLeadTimeoutMs
    );
    researchFindings = research.findings;
    if (research.note) additionalInferences.push(research.note);
  }

  const rawOutput =
    provider === "gemini"
      ? await scoreSingleLeadWithGemini({
          leadId: input.leadId,
          mappedData: input.mappedData,
          originalData: input.originalData,
          criteria: input.criteria,
          businessContext: input.businessContext,
          researchFindings,
          timeoutMs: limits.perLeadTimeoutMs,
        })
      : runMockLeadEvaluation({
          leadId: input.leadId,
          mappedData: input.mappedData,
          criteria: input.criteria,
          businessContext: input.businessContext,
          researchFindings,
        });

  const result = validateAndComputeScore({
    rawOutput,
    criteria: input.criteria,
    mappedData: input.mappedData,
    expectedLeadId: input.leadId,
    researchFindings,
  });
  const duplicateNote = input.isDuplicate
    ? `Duplicate of row ${input.duplicateOfRow ?? "earlier"}.`
    : null;

  return {
    ...result,
    modelInferences: [
      ...result.modelInferences,
      ...additionalInferences,
      ...(duplicateNote ? [duplicateNote] : []),
    ],
    reviewReason: result.reviewReason || duplicateNote,
    providerUsed: provider,
  };
}
