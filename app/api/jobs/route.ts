import { NextResponse } from "next/server";
import { z } from "zod";
import { enqueueJobProcessing } from "@/lib/asyncJobRunner";
import {
  getSessionCookieOptions,
  getSessionUserId,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import {
  getConfiguredProvider,
  isWebResearchConfigured,
} from "@/lib/config";
import { createJobWithLeads, listJobsForOwner } from "@/lib/db";
import {
  DEMO_COLUMN_MAPPING,
  DEMO_HEADERS,
  DEMO_LEADS_ROWS,
  DEFAULT_SCORING_CRITERIA,
} from "@/lib/demoData";
import {
  applyMappingAndDetectDuplicates,
  parseLeadSpreadsheet,
} from "@/lib/fileParser";
import {
  ColumnMappingSchema,
  CriteriaListSchema,
  normalizeCriteriaWeights,
} from "@/lib/scoring";
import type { ColumnMapping, ScoringCriterion, ScoringMode } from "@/types/scoring";

const JobOptionsSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  businessContext: z.string().trim().max(2000).optional().default(""),
  scoringMode: z.enum(["upload_only", "web_research"]).default("upload_only"),
  researchDisclosureAccepted: z.boolean().optional().default(false),
  criteria: CriteriaListSchema.optional(),
  columnMapping: ColumnMappingSchema.optional(),
  useDemo: z.boolean().optional().default(false),
});

function attachSessionCookie(
  response: NextResponse,
  session: { isNew: boolean; token?: string }
) {
  if (session.isNew && session.token) {
    response.cookies.set(
      SESSION_COOKIE_NAME,
      session.token,
      getSessionCookieOptions()
    );
  }
  return response;
}

/**
 * GET /api/jobs
 * Lists jobs owned strictly by the current signed session.
 */
export async function GET() {
  const session = await getSessionUserId({ createIfMissing: true });
  const jobs = listJobsForOwner(session.userId!);
  return attachSessionCookie(NextResponse.json({ jobs }), session);
}

/**
 * POST /api/jobs
 * Creates a persistent lead-scoring job, validates file/mapping/criteria,
 * and schedules asynchronous processing.
 */
export async function POST(request: Request) {
  const session = await getSessionUserId({ createIfMissing: true });

  try {
    const contentType = request.headers.get("content-type") || "";
    let fileName = "demo-leads.csv";
    let headers: string[] = [];
    let rows: Array<Record<string, string>> = [];
    let rawOptions: Record<string, unknown> = {};

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const metaRaw = formData.get("options")?.toString() || "{}";

      try {
        rawOptions = JSON.parse(metaRaw) as Record<string, unknown>;
      } catch {
        return attachSessionCookie(
          NextResponse.json(
            { error: "Invalid JSON in job options." },
            { status: 400 }
          ),
          session
        );
      }

      if (rawOptions.useDemo) {
        headers = DEMO_HEADERS;
        rows = DEMO_LEADS_ROWS;
        fileName = "demo-leads.csv";
      } else {
        if (!file || !(file instanceof File)) {
          return attachSessionCookie(
            NextResponse.json(
              { error: "A .csv or .xlsx file is required." },
              { status: 400 }
            ),
            session
          );
        }
        const buffer = Buffer.from(await file.arrayBuffer());
        const parsed = parseLeadSpreadsheet(buffer, file.name);
        headers = parsed.headers;
        rows = parsed.rows;
        fileName = file.name;
        if (!rawOptions.columnMapping) {
          rawOptions.columnMapping = parsed.suggestedMapping;
        }
      }
    } else {
      rawOptions = (await request.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (!rawOptions.useDemo) {
        return attachSessionCookie(
          NextResponse.json(
            { error: "Use multipart/form-data to upload a file, or pass useDemo: true." },
            { status: 400 }
          ),
          session
        );
      }
      headers = DEMO_HEADERS;
      rows = DEMO_LEADS_ROWS;
      fileName = "demo-leads.csv";
    }

    const optsParsed = JobOptionsSchema.safeParse(rawOptions);
    if (!optsParsed.success) {
      return attachSessionCookie(
        NextResponse.json(
          {
            error: "Invalid job configuration.",
            details: optsParsed.error.issues.map((i) => ({
              field: i.path.join("."),
              message: i.message,
            })),
          },
          { status: 400 }
        ),
        session
      );
    }

    const opts = optsParsed.data;
    const rawCriteria: ScoringCriterion[] =
      opts.criteria && opts.criteria.length > 0
        ? opts.criteria
        : DEFAULT_SCORING_CRITERIA;
    const criteria = normalizeCriteriaWeights(rawCriteria);

    const columnMapping: ColumnMapping = opts.columnMapping
      ? opts.columnMapping
      : opts.useDemo
        ? DEMO_COLUMN_MAPPING
        : {};

    const mappedLeads = applyMappingAndDetectDuplicates(rows, columnMapping);

    // Handle optional web research gracefully
    let scoringMode: ScoringMode = opts.scoringMode;
    let researchEnabled = false;
    let warning: string | null = null;

    if (scoringMode === "web_research") {
      if (!isWebResearchConfigured()) {
        scoringMode = "upload_only";
        warning =
          "Web research is not configured (TAVILY_API_KEY missing). Running in upload-only mode.";
      } else if (!opts.researchDisclosureAccepted) {
        return attachSessionCookie(
          NextResponse.json(
            {
              error:
                "Please confirm the external data-sharing disclosure before enabling web research.",
            },
            { status: 400 }
          ),
          session
        );
      } else {
        researchEnabled = true;
      }
    }

    const provider = getConfiguredProvider();
    const job = createJobWithLeads({
      ownerId: session.userId!,
      name: opts.name || `Lead Scoring — ${fileName}`,
      fileName,
      scoringMode,
      provider,
      businessContext: opts.businessContext,
      criteria,
      columnMapping,
      originalHeaders: headers,
      researchEnabled,
      researchDisclosureAccepted: opts.researchDisclosureAccepted,
      leads: mappedLeads,
    });

    // Kick off async processing in background (returns immediately with 202 Accepted)
    enqueueJobProcessing(job.id);

    return attachSessionCookie(
      NextResponse.json(
        {
          job,
          warning,
        },
        { status: 202 }
      ),
      session
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to create lead-scoring job.";
    return attachSessionCookie(
      NextResponse.json({ error: message }, { status: 400 }),
      session
    );
  }
}
