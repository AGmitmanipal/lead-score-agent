import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

function readArg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function summarize(leads) {
  const stats = {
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
  const scores = [];
  for (const lead of leads) {
    if (["scored", "needs_review", "failed"].includes(lead.status)) {
      stats.processedCount++;
    }
    if (lead.status === "scored") stats.scoredCount++;
    if (lead.status === "needs_review") stats.needsReviewCount++;
    if (lead.status === "failed") stats.failedCount++;
    if (lead.isDuplicate) stats.duplicateCount++;
    if (lead.priority === "high") stats.highCount++;
    if (lead.priority === "medium") stats.mediumCount++;
    if (lead.priority === "low") stats.lowCount++;
    if (typeof lead.finalScore === "number" && Number.isFinite(lead.finalScore)) {
      scores.push(lead.finalScore);
    }
  }
  if (scores.length) {
    stats.avgScore = Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10;
  }
  return stats;
}

const inputPath = path.resolve(readArg("--input", "./data/lead-score.db"));
const outputPath = path.resolve(readArg("--output", "./lead-score-sqlite-backup.json"));
if (!fs.existsSync(inputPath)) {
  throw new Error(`SQLite file not found: ${inputPath}`);
}
if (fs.existsSync(outputPath)) {
  throw new Error(`Output already exists; choose a new path to avoid overwriting it: ${outputPath}`);
}

const db = new DatabaseSync(inputPath, { readOnly: true });
try {
  const rawJobs = db.prepare("SELECT * FROM jobs ORDER BY created_at DESC").all();
  const rawLeads = db.prepare("SELECT * FROM lead_results ORDER BY job_id, row_index").all();
  const leadsByJob = new Map();

  for (const row of rawLeads) {
    const lead = {
      id: row.id,
      jobId: row.job_id,
      leadId: row.lead_id,
      rowIndex: row.row_index,
      status: row.status,
      originalData: parseJson(row.original_data_json, {}),
      mappedData: parseJson(row.mapped_data_json, {}),
      isDuplicate: Boolean(row.is_duplicate),
      duplicateOfRow: row.duplicate_of_row,
      finalScore: row.final_score,
      priority: row.priority,
      explanation: row.explanation,
      criterionEvaluations: parseJson(row.criterion_evaluations_json, []),
      userProvidedFacts: parseJson(row.user_provided_facts_json, []),
      researchFindings: parseJson(row.research_findings_json, []),
      modelInferences: parseJson(row.model_inferences_json, []),
      missingInformation: parseJson(row.missing_information_json, []),
      reviewReason: row.review_reason,
      errorMessage: row.error_message,
      providerUsed: row.provider_used,
      attempts: row.attempts,
      updatedAt: row.updated_at,
    };
    const group = leadsByJob.get(row.job_id) || [];
    group.push(lead);
    leadsByJob.set(row.job_id, group);
  }

  const jobs = rawJobs.map((row) => {
    const leads = leadsByJob.get(row.id) || [];
    const job = {
      id: row.id,
      name: row.name,
      fileName: row.file_name,
      status: row.status,
      scoringMode: row.scoring_mode,
      provider: row.provider,
      businessContext: row.business_context,
      criteria: parseJson(row.criteria_json, []),
      columnMapping: parseJson(row.column_mapping_json, {}),
      originalHeaders: parseJson(row.original_headers_json, []),
      researchEnabled: Boolean(row.research_enabled),
      researchDisclosureAccepted: Boolean(row.research_disclosure_accepted),
      errorMessage: row.error_message,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      completedAt: row.completed_at,
      stats: summarize(leads),
    };
    return { job, leads };
  });

  fs.writeFileSync(
    outputPath,
    JSON.stringify({
      format: "lead-score-agent-browser-export",
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: null,
      jobs,
    }, null, 2),
    { flag: "wx" }
  );
  console.log(`Exported ${jobs.length} job(s) to ${outputPath}. The SQLite file was not changed.`);
} finally {
  db.close();
}
