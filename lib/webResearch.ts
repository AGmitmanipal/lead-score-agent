import { getLimits, isWebResearchConfigured } from "@/lib/config";
import { validateSafeExternalUrl } from "@/lib/security";
import type { ColumnMapping, ResearchFinding } from "@/types/scoring";

export interface WebResearchResult {
  findings: ResearchFinding[];
  status: "ok" | "skipped" | "unavailable" | "failed";
  note?: string;
}

/**
 * Optional, bounded web research using Tavily Search API.
 * - Never scrapes arbitrary pages directly or bypasses CAPTCHAs/logins.
 * - Validates returned source URLs to reject private/internal/malformed URLs.
 * - Gracefully degrades when TAVILY_API_KEY is not configured.
 */
export async function researchLeadOnWeb(
  mappedData: Partial<Record<keyof ColumnMapping, string>>,
  timeoutMs?: number
): Promise<WebResearchResult> {
  if (!isWebResearchConfigured()) {
    return {
      findings: [],
      status: "unavailable",
      note: "Web research is not configured (TAVILY_API_KEY missing). Scored using uploaded data only.",
    };
  }

  const company = mappedData.company?.trim() || "";
  const website = mappedData.website?.trim() || "";
  const industry = mappedData.industry?.trim() || "";

  if (!company && !website) {
    return {
      findings: [],
      status: "skipped",
      note: "Skipped web research because no company name or website was provided.",
    };
  }

  // Build minimal, non-sensitive search query (never send personal emails or notes!)
  const queryParts: string[] = [];
  if (company) queryParts.push(`"${company}"`);
  if (industry) queryParts.push(industry);
  if (website) {
    const check = validateSafeExternalUrl(
      website.startsWith("http") ? website : `https://${website}`
    );
    if (check.safe && check.url) {
      queryParts.push(`site:${check.url.hostname}`);
    }
  }
  queryParts.push("company overview product B2B");
  const query = queryParts.join(" ").slice(0, 200);

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    Math.min(timeoutMs || getLimits().perLeadTimeoutMs, 12000)
  );

  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query,
        search_depth: "basic",
        max_results: 3,
        include_answer: false,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        findings: [],
        status: "failed",
        note: `Search provider returned HTTP ${response.status}.`,
      };
    }

    const data = (await response.json()) as {
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
      }>;
    };

    const fetchedAt = new Date().toISOString();
    const findings: ResearchFinding[] = [];

    for (const item of (data.results || []).slice(0, 3)) {
      if (!item.url || !item.content) continue;
      const urlCheck = validateSafeExternalUrl(item.url);
      if (!urlCheck.safe) continue;

      const snippet = item.content.replace(/\s+/g, " ").trim().slice(0, 320);
      findings.push({
        claim: snippet,
        sourceUrl: urlCheck.url!.toString(),
        sourceTitle: (item.title || urlCheck.url!.hostname).trim().slice(0, 120),
        snippet,
        fetchedAt,
      });
    }

    return {
      findings,
      status: "ok",
      note:
        findings.length === 0
          ? "Web search completed with no usable public results."
          : `Retrieved ${findings.length} public web reference(s).`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown search error";
    return {
      findings: [],
      status: "failed",
      note: msg.includes("aborted")
        ? "Web research request timed out."
        : `Web research failed: ${msg}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
