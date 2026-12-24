import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { getJobById, getLeadResultsForJob } from "@/lib/db";
import { escapeCsvCell } from "@/lib/security";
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

  // Preserve original uploaded columns in the CSV export
  const originalCols = job.originalHeaders;
  const headerLine = [...originalCols, ...scoreHeaders]
    .map(escapeCsvCell)
    .join(",");

  const dataLines = leads.map((lead) => {
    const origValues = originalCols.map((col) => lead.originalData[col] ?? "");
    const breakdown = lead.criterionEvaluations
      .map((c) =>
        c.rawScore === null
          ? `${c.criterionName}: N/A (insufficient evidence, w=${c.weight}%)`
          : `${c.criterionName}: ${c.rawScore}/100 (w=${c.weight}%, pts=${c.weightedPoints})`
      )
      .join(" | ");
    const sources = lead.researchFindings
      .map((r) => `${r.sourceTitle} (${r.sourceUrl})`)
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

/**
 * GET /api/jobs/[id]/export
 * Exports a job's scored results as CSV, preserving original uploaded columns
 * and guarding against spreadsheet formula injection. Strictly owner-verified.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const session = await getSessionUserId({ createIfMissing: false });

  if (!session.userId) {
    return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  }

  const job = getJobById(id, session.userId);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const leads = getLeadResultsForJob(job.id);
  const csv = buildExportCsv(job, leads);
  const safeBase = job.fileName
    .replace(/\.(csv|xlsx)$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .slice(0, 60);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeBase || "leads"}_scored.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
