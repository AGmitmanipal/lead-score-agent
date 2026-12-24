import type {
  JobRecord,
  JobStatus,
  JobSummaryStats,
  LeadResultRecord,
} from "@/types/scoring";

export function summarizeLeads(leads: LeadResultRecord[]): JobSummaryStats {
  const stats: JobSummaryStats = {
    totalLeads: leads.length,
    processedCount: 0,
    scoredCount: 0,
    needsReviewCount: 0,
    failedCount: 0,
    duplicateCount: 0,
    highCount: 0,
    mediumCount: 0,
    lowCount: 0,
    avgScore: null,
  };
  let scoreSum = 0;
  let scoreCount = 0;

  for (const lead of leads) {
    if (lead.status === "scored") stats.scoredCount++;
    if (lead.status === "needs_review") stats.needsReviewCount++;
    if (lead.status === "failed") stats.failedCount++;
    if (lead.status === "scored" || lead.status === "needs_review" || lead.status === "failed") {
      stats.processedCount++;
    }
    if (lead.isDuplicate) stats.duplicateCount++;
    if (lead.priority === "high") stats.highCount++;
    if (lead.priority === "medium") stats.mediumCount++;
    if (lead.priority === "low") stats.lowCount++;
    if (typeof lead.finalScore === "number" && Number.isFinite(lead.finalScore)) {
      scoreSum += lead.finalScore;
      scoreCount++;
    }
  }

  if (scoreCount > 0) {
    stats.avgScore = Math.round((scoreSum / scoreCount) * 10) / 10;
  }
  return stats;
}

export function getJobStatusForLeads(leads: LeadResultRecord[]): JobStatus {
  if (leads.some((lead) => lead.status === "pending" || lead.status === "processing")) {
    return "queued";
  }
  if (leads.length === 0 || leads.every((lead) => lead.status === "failed")) {
    return "failed";
  }
  if (leads.some((lead) => lead.status === "failed" || lead.status === "needs_review")) {
    return "partially_completed";
  }
  return "completed";
}

export function withUpdatedJob(
  job: JobRecord,
  leads: LeadResultRecord[],
  status: JobStatus,
  errorMessage: string | null = null
): JobRecord {
  const now = new Date().toISOString();
  const isTerminal =
    status === "completed" ||
    status === "partially_completed" ||
    status === "failed";
  return {
    ...job,
    status,
    errorMessage,
    stats: summarizeLeads(leads),
    updatedAt: now,
    completedAt: isTerminal ? now : null,
  };
}
