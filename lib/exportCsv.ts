import { escapeCsvCell } from "@/lib/csv";
import type { JobRecord, LeadResultRecord } from "@/types/scoring";

export function buildExportCsv(job: JobRecord, leads: LeadResultRecord[]): string {
  const scoreHeaders = [
    "row_index",
    "status",
    "final_score",
    "priority",
    "is_duplicate",
    "duplicate_of_row",
    "provider_used",
    "explanation",
    "criterion_breakdown",
    "user_provided_facts",
    "research_sources",
    "missing_information",
    "review_reason",
    "error_message",
  ];

  const originalCols = job.originalHeaders;
  const headerLine = [...originalCols, ...scoreHeaders]
    .map(escapeCsvCell)
    .join(",");

  const dataLines = leads.map((lead) => {
    const origValues = originalCols.map((col) => lead.originalData[col] ?? "");
    const breakdown = lead.criterionEvaluations
      .map((criterion) =>
        criterion.rawScore === null
          ? `${criterion.criterionName}: N/A (insufficient evidence, w=${criterion.weight}%)`
          : `${criterion.criterionName}: ${criterion.rawScore}/100 (w=${criterion.weight}%, pts=${criterion.weightedPoints})`
      )
      .join(" | ");
    const sources = lead.researchFindings
      .map((finding) => `${finding.sourceTitle} (${finding.sourceUrl})`)
      .join(" | ");
    const scoreValues = [
      lead.rowIndex,
      lead.status,
      lead.finalScore ?? "",
      lead.priority,
      lead.isDuplicate ? "yes" : "no",
      lead.duplicateOfRow ?? "",
      lead.providerUsed,
      lead.explanation,
      breakdown,
      lead.userProvidedFacts.join(" | "),
      sources,
      lead.missingInformation.join(" | "),
      lead.reviewReason ?? "",
      lead.errorMessage ?? "",
    ];

    return [...origValues, ...scoreValues].map(escapeCsvCell).join(",");
  });

  return [headerLine, ...dataLines].join("\r\n");
}
