import { NextResponse } from "next/server";
import { z } from "zod";
import { enqueueJobProcessing } from "@/lib/asyncJobRunner";
import { getSessionUserId } from "@/lib/auth";
import { getJobById, resetLeadsForRetry } from "@/lib/db";

const RetryBodySchema = z.object({
  leadIds: z.array(z.string().min(1)).max(500).optional(),
});

/**
 * POST /api/jobs/[id]/retry
 * Resets failed or needs_review leads (or specific leadIds) back to pending
 * and re-enqueues the job for processing. Strictly owner-verified.
 */
export async function POST(
  request: Request,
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

  const rawBody = await request.json().catch(() => ({}));
  const parsed = RetryBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid retry payload" },
      { status: 400 }
    );
  }

  const resetCount = resetLeadsForRetry(job.id, parsed.data.leadIds);
  if (resetCount === 0) {
    return NextResponse.json(
      { message: "No failed or needs-review leads found to retry.", resetCount: 0 },
      { status: 200 }
    );
  }

  enqueueJobProcessing(job.id);

  return NextResponse.json(
    { message: `Queued ${resetCount} lead(s) for retry.`, resetCount },
    { status: 202 }
  );
}
