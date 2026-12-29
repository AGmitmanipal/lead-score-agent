import type { ColumnMappingDetails } from "@/lib/columnMappingTypes";
import type {
  ColumnMapping,
  JobRecord,
  PriorityLevel,
  ScoringProvider,
} from "@/types/scoring";

export interface SystemStatus {
  activeProvider: ScoringProvider;
  requestedProvider: string;
  geminiConfigured: boolean;
  geminiModel: string;
  webResearchConfigured: boolean;
  priorityThresholds: {
    high: number;
    medium: number;
  };
  limits: {
    maxUploadSizeMb: number;
    maxLeadsPerJob: number;
    maxWebResearchLeads: number;
    scoringConcurrency?: number;
    scoringRpmLimit?: number;
  };
}

export interface ParsedPreview {
  fileName: string;
  fileType: "csv" | "xlsx";
  headers: string[];
  rowCount: number;
  previewRows: Array<Record<string, string>>;
  rows: Array<Record<string, string>>;
  suggestedMapping: ColumnMapping;
  mappingDetails?: ColumnMappingDetails;
  mappingProvider?: "gemini" | "rule_based";
  mappingFallbackReason?: string | null;
  isDemo: boolean;
}

export const MAPPING_FIELDS: Array<{
  key: keyof ColumnMapping;
  label: string;
  hint: string;
}> = [
    { key: "name", label: "Contact Name", hint: "Full name" },
    { key: "email", label: "Email", hint: "Used to spot duplicate rows" },
    { key: "company", label: "Company", hint: "Organization name" },
    { key: "title", label: "Job Title", hint: "Role or seniority" },
    { key: "industry", label: "Industry", hint: "Sector or vertical" },
    { key: "companySize", label: "Company Size", hint: "Employee count" },
    { key: "website", label: "Website", hint: "Company domain or URL" },
    { key: "notes", label: "Notes / Context", hint: "Inquiry or message" },
  ];

export function priorityBadgeMeta(priority: PriorityLevel): {
  label: string;
  classes: string;
} {
  switch (priority) {
    case "high":
      return {
        label: "High",
        classes: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    case "medium":
      return {
        label: "Medium",
        classes: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "low":
      return {
        label: "Low",
        classes: "bg-slate-100 text-slate-700 border-slate-300",
      };
    default:
      return {
        label: "Needs Review",
        classes: "bg-rose-50 text-rose-800 border-rose-200",
      };
  }
}

export function scoreBarColor(
  score: number | null,
  thresholds = { high: 75, medium: 50 }
): string {
  if (score === null) return "bg-rose-400";
  if (score >= thresholds.high) return "bg-emerald-600";
  if (score >= thresholds.medium) return "bg-amber-500";
  return "bg-slate-400";
}

export function jobStatusBadgeMeta(status: JobRecord["status"]): {
  label: string;
  classes: string;
} {
  switch (status) {
    case "completed":
      return {
        label: "Completed",
        classes: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    case "partially_completed":
      return {
        label: "Partially completed",
        classes: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "failed":
      return {
        label: "Failed",
        classes: "bg-rose-50 text-rose-800 border-rose-200",
      };
    case "processing":
      return {
        label: "Scoring",
        classes: "bg-yellow-50 text-yellow-800 border-yellow-200",
      };
    default:
      return {
        label: "Paused / Ready",
        classes: "bg-slate-100 text-slate-700 border-slate-300",
      };
  }
}

export function humanProviderLabel(provider: ScoringProvider): string {
  return provider === "gemini" ? "AI-powered scoring" : "Rule-based demo mode";
}

export function formatFriendlyLeadError(rawMessage: string | null): string | null {
  if (!rawMessage) return null;
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("429") ||
    lower.includes("rate limit") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota")
  ) {
    return "Processing was temporarily paused because the AI service is busy. You can retry this lead shortly.";
  }
  if (lower.includes("timed out") || lower.includes("timeout")) {
    return "This lead took too long to score. Please try retrying it.";
  }
  return rawMessage;
}
