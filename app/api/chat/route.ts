import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isGeminiConfigured } from "@/lib/config";
import { answerJobQuestionWithGemini } from "@/lib/gemini";
import { CriteriaListSchema } from "@/lib/scoring";

export const maxDuration = 60;

const StatsSchema = z.object({
  totalLeads: z.number().int().nonnegative(),
  processedCount: z.number().int().nonnegative(),
  scoredCount: z.number().int().nonnegative(),
  needsReviewCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  duplicateCount: z.number().int().nonnegative(),
  highCount: z.number().int().nonnegative(),
  mediumCount: z.number().int().nonnegative(),
  lowCount: z.number().int().nonnegative(),
  avgScore: z.number().finite().nullable(),
});

const ChatSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  job: z.object({
    name: z.string().max(120),
    fileName: z.string().max(255),
    status: z.enum(["queued", "processing", "completed", "partially_completed", "failed"]),
    provider: z.enum(["mock", "gemini"]),
    businessContext: z.string().max(2000),
    stats: StatsSchema,
    criteria: CriteriaListSchema,
  }),
  leads: z.array(
    z.object({
      rowIndex: z.number().int().positive(),
      mappedData: z.object({
        name: z.string().optional(),
        company: z.string().optional(),
        title: z.string().optional(),
      }),
      status: z.string().max(32),
      finalScore: z.number().finite().nullable(),
      priority: z.string().max(32),
      isDuplicate: z.boolean(),
      explanation: z.string().max(800),
      missingInformation: z.array(z.string().max(300)).max(15),
      reviewReason: z.string().max(500).nullable(),
    })
  ).max(40),
});

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = ChatSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide a valid job summary, leads, and message." },
      { status: 400 }
    );
  }
  const { job, leads, message } = parsed.data;

  if (isGeminiConfigured()) {
    try {
      const reply = await answerJobQuestionWithGemini({
        question: message,
        job,
        leads,
      });
      return NextResponse.json({ reply, provider: "gemini" });
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : "Gemini error";
      return NextResponse.json(
        { error: `Failed to reach Gemini API: ${detail}` },
        { status: 502 }
      );
    }
  }

  const topLeads = leads
    .filter((lead) => typeof lead.finalScore === "number")
    .sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0))
    .slice(0, 3)
    .map(
      (lead) =>
        `- Row ${lead.rowIndex}: ${lead.mappedData.name || "Unnamed"} (${lead.mappedData.company || "No company"}) — ${lead.finalScore}/100 [${lead.priority}]`
    )
    .join("\n");
  const reply = [
    "[Local Summary — GEMINI_API_KEY is not configured, so no LLM was called.]",
    `Job "${job.name}" (${job.status}) has ${job.stats.totalLeads} lead(s): ${job.stats.highCount} high, ${job.stats.mediumCount} medium, ${job.stats.lowCount} low, ${job.stats.needsReviewCount} needs review, ${job.stats.failedCount} failed, ${job.stats.duplicateCount} duplicate(s).`,
    topLeads ? `\nTop scored rows:\n${topLeads}` : "",
    "\nAdd GEMINI_API_KEY in the server environment to enable conversational Q&A over this job.",
  ]
    .filter(Boolean)
    .join("\n");
  return NextResponse.json({ reply, provider: "mock" });
}
