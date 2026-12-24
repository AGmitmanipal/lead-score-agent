export type JobStatus =
  | "queued"
  | "processing"
  | "completed"
  | "partially_completed"
  | "failed";

export type LeadStatus =
  | "pending"
  | "processing"
  | "scored"
  | "needs_review"
  | "failed";

export type PriorityLevel = "high" | "medium" | "low" | "needs_review";

export type ScoringMode = "upload_only" | "web_research";

export type ScoringProvider = "mock" | "gemini";

export type EvidenceSource = "uploaded_data" | "web_research" | "model_inference";

export interface ScoringCriterion {
  id: string;
  name: string;
  description: string;
  weight: number; // Positive number; normalized on backend to sum to 100
  required?: boolean;
}

export interface ColumnMapping {
  name?: string;
  email?: string;
  company?: string;
  title?: string;
  industry?: string;
  companySize?: string;
  website?: string;
  notes?: string;
}

export interface ResearchFinding {
  claim: string;
  sourceUrl: string;
  sourceTitle: string;
  snippet: string;
  fetchedAt: string;
}

export interface CriterionEvaluation {
  criterionId: string;
  criterionName: string;
  rawScore: number | null; // 0 to 100 integer, or null if insufficient evidence
  weight: number; // Normalized percentage weight (0-100)
  weightedPoints: number | null; // round((rawScore * weight) / 100, 2), or null if rawScore is null
  evidence: string;
  evidenceSource: EvidenceSource;
  missingInfo: string[];
  uncertain: boolean;
}

export interface LeadResultRecord {
  id: string;
  jobId: string;
  leadId: string;
  rowIndex: number;
  status: LeadStatus;
  originalData: Record<string, string>;
  mappedData: Partial<Record<keyof ColumnMapping, string>>;
  isDuplicate: boolean;
  duplicateOfRow?: number | null;
  finalScore: number | null; // 0-100, calculated deterministically by backend
  priority: PriorityLevel;
  explanation: string;
  criterionEvaluations: CriterionEvaluation[];
  userProvidedFacts: string[];
  researchFindings: ResearchFinding[];
  modelInferences: string[];
  missingInformation: string[];
  reviewReason: string | null;
  errorMessage: string | null;
  providerUsed: ScoringProvider;
  attempts: number;
  updatedAt: string;
}

export interface JobSummaryStats {
  totalLeads: number;
  processedCount: number;
  scoredCount: number;
  needsReviewCount: number;
  failedCount: number;
  duplicateCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  avgScore: number | null;
}

export interface JobRecord {
  id: string;
  ownerId: string;
  name: string;
  fileName: string;
  status: JobStatus;
  scoringMode: ScoringMode;
  provider: ScoringProvider;
  businessContext: string;
  criteria: ScoringCriterion[];
  columnMapping: ColumnMapping;
  originalHeaders: string[];
  researchEnabled: boolean;
  researchDisclosureAccepted: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  stats: JobSummaryStats;
}
