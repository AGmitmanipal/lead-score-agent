import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import {
  deleteJobForOwner,
  getJobById,
  getJobEvents,
  getLeadResultsForJob,
} from "@/lib/db";

/**
 * GET /api/jobs/[id]
 * Returns job status, progress stats, results, and recent webhook events.
 * Strictly enforces session ownership.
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
  const events = getJobEvents(job.id);

  return NextResponse.json({ job, leads, events });
}

/**
 * DELETE /api/jobs/[id]
 * Deletes a job and all its lead results if owned by the current session.
 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const session = await getSessionUserId({ createIfMissing: false });

  if (!session.userId) {
    return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  }

  const deleted = deleteJobForOwner(id, session.userId);
  if (!deleted) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
