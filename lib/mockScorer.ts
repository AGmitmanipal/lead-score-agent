import { buildUserFactsFromMapped, type RawModelScoringOutput } from "@/lib/scoring";
import type { ColumnMapping, ResearchFinding, ScoringCriterion } from "@/types/scoring";

/**
 * Transparent, deterministic LOCAL MOCK scorer.
 *
 * IMPORTANT:
 * This is NOT an AI/LLM call. It uses simple keyword and completeness rules so
 * the full app, async job runner, database, validation, UI, and tests can run
 * locally without a GEMINI_API_KEY. Outputs are always labeled provider="mock".
 *
 * Missing evidence returns `rawScore: null` (never silently converted to 0).
 */
export function runMockLeadEvaluation(params: {
  leadId?: string;
  mappedData: Partial<Record<keyof ColumnMapping, string>>;
  criteria: ScoringCriterion[];
  businessContext: string;
  researchFindings?: ResearchFinding[];
}): RawModelScoringOutput {
  const { leadId, mappedData, researchFindings = [] } = params;
  const title = (mappedData.title || "").toLowerCase();
  const industry = (mappedData.industry || "").toLowerCase();
  const companySize = (mappedData.companySize || "").toLowerCase();
  const notes = (mappedData.notes || "").toLowerCase();
  const email = (mappedData.email || "").trim();
  const company = (mappedData.company || "").trim();

  const missingInformation: string[] = [];
  if (!mappedData.email) missingInformation.push("Work email missing");
  if (!mappedData.company) missingInformation.push("Company name missing");
  if (!mappedData.title) missingInformation.push("Job title missing");
  if (!mappedData.industry) missingInformation.push("Industry missing");
  if (!mappedData.companySize) missingInformation.push("Company size missing");
  if (!mappedData.notes) missingInformation.push("Context notes / stated need missing");

  const criterionScores = params.criteria.map((c) => {
    const id = c.id;
    const text = `${c.id} ${c.name} ${c.description}`.toLowerCase();

    // Role / authority heuristic
    if (text.includes("role") || text.includes("authority") || text.includes("title")) {
      if (!title) {
        return {
          criterionId: id,
          rawScore: null,
          evidence: "No job title was provided in the uploaded row.",
          evidenceSource: "uploaded_data" as const,
          missingInfo: ["Job title"],
          uncertain: true,
        };
      }
      if (/\b(vp|vice president|director|head of|founder|ceo|cro|cto|chief)\b/.test(title)) {
        return {
          criterionId: id,
          rawScore: 88,
          evidence: `Uploaded title "${mappedData.title}" matches senior decision-maker keywords.`,
          evidenceSource: "uploaded_data" as const,
          missingInfo: [],
          uncertain: false,
        };
      }
      if (/\b(manager|lead|senior|ops|specialist)\b/.test(title)) {
        return {
          criterionId: id,
          rawScore: 62,
          evidence: `Uploaded title "${mappedData.title}" suggests mid-level or influencing role.`,
          evidenceSource: "uploaded_data" as const,
          missingInfo: ["Confirm purchasing authority"],
          uncertain: false,
        };
      }
      return {
        criterionId: id,
        rawScore: 30,
        evidence: `Uploaded title "${mappedData.title}" does not match typical B2B buyer roles.`,
        evidenceSource: "uploaded_data" as const,
        missingInfo: [],
        uncertain: false,
      };
    }

    // Company / industry fit heuristic
    if (text.includes("company") || text.includes("industry") || text.includes("fit")) {
      if (!company && !industry) {
        return {
          criterionId: id,
          rawScore: null,
          evidence: "No company name or industry provided in the uploaded row.",
          evidenceSource: "uploaded_data" as const,
          missingInfo: ["Company name", "Industry"],
          uncertain: true,
        };
      }
      const goodIndustry = /(saas|software|fintech|cloud|data|tech|ai|enterprise)/.test(industry);
      const sizeMatch = companySize.match(/\d+/);
      const headcount = sizeMatch ? Number(sizeMatch[0]) : null;
      const goodSize = headcount !== null && headcount >= 30 && headcount <= 1000;
      const hasBadIndustry = /(bakery|food|plumbing|local services|retail|restaurant)/.test(industry);

      if (hasBadIndustry) {
        return {
          criterionId: id,
          rawScore: 18,
          evidence: `Uploaded industry "${mappedData.industry}" appears outside B2B software target profile.`,
          evidenceSource: "uploaded_data" as const,
          missingInfo: [],
          uncertain: false,
        };
      }

      if (goodIndustry && goodSize) {
        return {
          criterionId: id,
          rawScore: 90,
          evidence: `Industry "${mappedData.industry}" and size "${mappedData.companySize}" align with target profile.`,
          evidenceSource: researchFindings.length > 0 ? ("web_research" as const) : ("uploaded_data" as const),
          missingInfo: [],
          uncertain: false,
        };
      }

      if (goodIndustry) {
        return {
          criterionId: id,
          rawScore: 68,
          evidence: `Industry "${mappedData.industry}" matches target sector; company size needs confirmation.`,
          evidenceSource: "uploaded_data" as const,
          missingInfo: headcount === null ? ["Company size"] : [],
          uncertain: false,
        };
      }

      return {
        criterionId: id,
        rawScore: 45,
        evidence: `Company "${company || "N/A"}" has partial or unclear industry fit ("${mappedData.industry || "unspecified"}").`,
        evidenceSource: "uploaded_data" as const,
        missingInfo: !industry ? ["Industry"] : [],
        uncertain: !industry,
      };
    }

    // Buying intent / need / timing heuristic
    if (text.includes("intent") || text.includes("need") || text.includes("timing")) {
      if (!notes) {
        return {
          criterionId: id,
          rawScore: null,
          evidence: "No notes or stated need were supplied.",
          evidenceSource: "uploaded_data" as const,
          missingInfo: ["Notes / inquiry context"],
          uncertain: true,
        };
      }
      if (/(pricing|budget|pilot|demo|evaluating|q2|q3|deadline|api integration|privacy)/.test(notes)) {
        return {
          criterionId: id,
          rawScore: 86,
          evidence: `Notes indicate active evaluation or concrete request: "${mappedData.notes?.slice(0, 120)}"`,
          evidenceSource: "uploaded_data" as const,
          missingInfo: [],
          uncertain: false,
        };
      }
      if (/(browsing|curiosity|website redesign|not b2b|wrong)/.test(notes)) {
        return {
          criterionId: id,
          rawScore: 15,
          evidence: `Notes indicate low or mismatched intent: "${mappedData.notes?.slice(0, 120)}"`,
          evidenceSource: "uploaded_data" as const,
          missingInfo: [],
          uncertain: false,
        };
      }
      if (/(webinar|downloaded|guide|exploring|next quarter)/.test(notes)) {
        return {
          criterionId: id,
          rawScore: 58,
          evidence: `Notes suggest early-stage exploration: "${mappedData.notes?.slice(0, 120)}"`,
          evidenceSource: "uploaded_data" as const,
          missingInfo: ["Confirmed budget or timeline"],
          uncertain: false,
        };
      }
      return {
        criterionId: id,
        rawScore: 45,
        evidence: `Notes were reviewed but do not clearly state urgency or budget.`,
        evidenceSource: "uploaded_data" as const,
        missingInfo: ["Urgency / timeline"],
        uncertain: true,
      };
    }

    // Data completeness or custom criterion fallback
    const presentCount = [
      mappedData.name,
      email,
      company,
      mappedData.title,
      mappedData.industry,
      mappedData.notes,
    ].filter((v) => v && v.trim() !== "").length;
    const completenessScore = Math.round((presentCount / 6) * 100);
    return {
      criterionId: id,
      rawScore: completenessScore,
      evidence: `${presentCount} of 6 key lead fields are populated in the uploaded row.`,
      evidenceSource: "uploaded_data" as const,
      missingInfo: missingInformation.slice(0, 3),
      uncertain: presentCount < 3,
    };
  });

  return {
    leadId,
    criterionScores,
    explanation:
      "[Local Mock Scorer — NOT an LLM call] Evaluated using deterministic keyword and completeness rules against the uploaded fields. Configure GEMINI_API_KEY for real Gemini evaluation.",
    userProvidedFacts: buildUserFactsFromMapped(mappedData),
    modelInferences: [
      "Local mock mode applied rule-based heuristics (seniority keywords, industry keywords, intent keywords, and field completeness).",
    ],
    missingInformation,
  };
}
