import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUserId } from "@/lib/auth";
import { isGeminiConfigured } from "@/lib/config";
import { getJobById, getLeadResultsForJob } from "@/lib/db";
import { answerJobQuestionWithGemini } from "@/lib/gemini";

const ChatSchema = z.object({
  jobId: z.string().trim().min(1),
  message: z.string().trim().min(1).max(1500),
});

/**
 * POST /api/chat
 * Optional helper to ask follow-up questions about a specific persisted job.
 * Strictly enforces session ownership so users cannot query other users' jobs.
 */
export async function POST(request: Request) {
  const session = await getSessionUserId({ createIfMissing: false });
  if (!session.userId) {
    return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  }

  const raw = await request.json().catch(() => null);
  const parsed = ChatSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide a valid jobId and message." },
      { status: 400 }
    );
  }

  const job = getJobById(parsed.data.jobId, session.userId);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const leads = getLeadResultsForJob(job.id);

  // Use Gemini when configured; otherwise provide a clear, truthful local summary
  if (isGeminiConfigured()) {
    try {
      const reply = await answerJobQuestionWithGemini({
        question: parsed.data.message,
        job,
        leads,
      });
      return NextResponse.json({ reply, provider: "gemini" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gemini error";
      return NextResponse.json(
        { error: `Failed to reach Gemini API: ${msg}` },
        { status: 502 }
      );
    }
  }

  const topLeads = leads
    .filter((l) => typeof l.finalScore === "number")
    .sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0))
    .slice(0, 3)
    .map(
      (l) =>
        `• Row ${l.rowIndex}: ${l.mappedData.name || "Unnamed"} (${l.mappedData.company || "No company"}) — ${l.finalScore}/100 [${l.priority}]`
    )
    .join("\n");

  const reply = [
    "[Local Summary — GEMINI_API_KEY is not configured, so no LLM was called.]",
    `Job "${job.name}" (${job.status}) has ${job.stats.totalLeads} lead(s): ${job.stats.highCount} high, ${job.stats.mediumCount} medium, ${job.stats.lowCount} low, ${job.stats.needsReviewCount} needs review, ${job.stats.failedCount} failed, ${job.stats.duplicateCount} duplicate(s).`,
    topLeads ? `\nTop scored rows:\n${topLeads}` : "",
    "\nAdd GEMINI_API_KEY to .env.local to enable conversational Q&A over this job.",
  ]
    .filter(Boolean)
    .join("\n");

  return NextResponse.json({ reply, provider: "mock" });
}
