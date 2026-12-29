import type { ScoringProvider } from "@/types/scoring";

function isRealValue(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (
    /^your_.+_here$/i.test(trimmed) ||
    trimmed.includes("YourKey") ||
    trimmed.includes("change-this-") ||
    trimmed === "placeholder"
  ) {
    return false;
  }
  return true;
}

export function isGeminiConfigured(): boolean {
  return isRealValue(process.env.GEMINI_API_KEY);
}

export function isWebResearchConfigured(): boolean {
  return isRealValue(process.env.TAVILY_API_KEY);
}

export function getConfiguredProvider(): ScoringProvider {
  const requested = (process.env.SCORING_PROVIDER || "").trim().toLowerCase();

  if (requested === "gemini" && isGeminiConfigured()) {
    return "gemini";
  }
  if (requested === "mock") {
    return "mock";
  }

  // Sensible default when SCORING_PROVIDER is omitted
  return isGeminiConfigured() ? "gemini" : "mock";
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
}

export function getPriorityThresholds() {
  const highRaw = Number(process.env.PRIORITY_HIGH_THRESHOLD ?? 75);
  const mediumRaw = Number(process.env.PRIORITY_MEDIUM_THRESHOLD ?? 50);

  const high =
    Number.isFinite(highRaw) && highRaw > 0 && highRaw <= 100 ? highRaw : 75;
  const medium =
    Number.isFinite(mediumRaw) && mediumRaw >= 0 && mediumRaw < high
      ? mediumRaw
      : Math.min(50, high - 1);

  return { high, medium };
}

export function getLimits() {
  const concurrencyRaw = Number(process.env.SCORING_CONCURRENCY ?? 2);
  const scoringConcurrency = Number.isFinite(concurrencyRaw)
    ? Math.min(5, Math.max(1, Math.floor(concurrencyRaw)))
    : 2;

  const rpmRaw = Number(process.env.SCORING_RPM_LIMIT ?? 15);
  const scoringRpmLimit = Number.isFinite(rpmRaw)
    ? Math.min(120, Math.max(1, Math.floor(rpmRaw)))
    : 15;

  return {
    maxUploadSizeBytes:
      Math.max(1, Number(process.env.MAX_UPLOAD_SIZE_MB || 5)) * 1024 * 1024,
    maxUploadSizeMb: Math.max(1, Number(process.env.MAX_UPLOAD_SIZE_MB || 5)),
    maxLeadsPerJob: Math.max(1, Number(process.env.MAX_LEADS_PER_JOB || 500)),
    maxWebResearchLeads: Math.max(
      1,
      Number(process.env.MAX_WEB_RESEARCH_LEADS || 20)
    ),
    perLeadTimeoutMs: Math.max(
      3000,
      Number(process.env.PER_LEAD_TIMEOUT_MS || 25000)
    ),
    geminiMaxRetries: Math.min(
      4,
      Math.max(0, Number(process.env.GEMINI_MAX_RETRIES ?? 2))
    ),
    scoringConcurrency,
    scoringRpmLimit,
  };
}

export function getPublicSystemStatus() {
  const activeProvider = getConfiguredProvider();
  const requestedProvider = (process.env.SCORING_PROVIDER || "auto")
    .trim()
    .toLowerCase();
  const limits = getLimits();

  return {
    activeProvider,
    requestedProvider,
    geminiConfigured: isGeminiConfigured(),
    geminiModel: getGeminiModel(),
    webResearchConfigured: isWebResearchConfigured(),
    priorityThresholds: getPriorityThresholds(),
    limits: {
      maxUploadSizeMb: limits.maxUploadSizeMb,
      maxLeadsPerJob: limits.maxLeadsPerJob,
      maxWebResearchLeads: limits.maxWebResearchLeads,
      scoringConcurrency: limits.scoringConcurrency,
      scoringRpmLimit: limits.scoringRpmLimit,
    },
  };
}
