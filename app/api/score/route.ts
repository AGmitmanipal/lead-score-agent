import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ColumnMappingSchema, CriteriaListSchema, normalizeCriteriaWeights } from "@/lib/scoring";
import { scoreLead } from "@/lib/scoreLead";

export const maxDuration = 90;

const ScoreRequestSchema = z.object({
  leadId: z.string().trim().min(1).max(128),
  mappedData: ColumnMappingSchema,
  originalData: z.record(z.string(), z.string()),
  criteria: CriteriaListSchema,
  businessContext: z.string().max(2000),
  isDuplicate: z.boolean(),
  duplicateOfRow: z.number().int().positive().nullable(),
  researchEnabled: z.boolean(),
  researchDisclosureAccepted: z.boolean(),
  performResearch: z.boolean(),
});

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = ScoreRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid lead scoring request.",
        details: parsed.error.issues.slice(0, 5).map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }
  if (parsed.data.researchEnabled && !parsed.data.researchDisclosureAccepted) {
    return NextResponse.json(
      { error: "External research requires an accepted data-sharing disclosure." },
      { status: 400 }
    );
  }

  try {
    const result = await scoreLead({
      ...parsed.data,
      criteria: normalizeCriteriaWeights(parsed.data.criteria),
    });
    return NextResponse.json({ result });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Lead scoring failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
