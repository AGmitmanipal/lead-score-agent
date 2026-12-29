import { z } from "zod";
import { suggestColumnMapping } from "@/lib/fileParser";
import {
  TARGET_MAPPING_FIELDS,
  applyUserMappingEdit,
  type ColumnMappingDetails,
  type FieldMappingSuggestion,
  type MappingConfidence,
  type MappingSuggestionSource,
  type TargetMappingField,
} from "@/lib/columnMappingTypes";
import type { ColumnMapping } from "@/types/scoring";

export {
  TARGET_MAPPING_FIELDS,
  applyUserMappingEdit,
  type ColumnMappingDetails,
  type FieldMappingSuggestion,
  type MappingConfidence,
  type MappingSuggestionSource,
  type TargetMappingField,
};

export interface ColumnMappingSuggestionsResult {
  mapping: ColumnMapping;
  details: ColumnMappingDetails;
  usedProvider: "gemini" | "rule_based";
  fallbackReason: string | null;
}

export const AiMappingEntrySchema = z.object({
  targetField: z.enum(TARGET_MAPPING_FIELDS),
  sourceColumn: z.string().nullable(),
  confidence: z.enum(["high", "medium", "low"]).default("medium"),
  uncertain: z.boolean().default(false),
  reason: z.string().trim().max(240).default(""),
});

export const AiColumnMappingResponseSchema = z.object({
  mappings: z.array(AiMappingEntrySchema).max(32),
});

const CONFIDENCE_RANK: Record<MappingConfidence, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function createEmptyDetails(): ColumnMappingDetails {
  const details = {} as ColumnMappingDetails;
  for (const field of TARGET_MAPPING_FIELDS) {
    details[field] = {
      sourceColumn: null,
      confidence: "low",
      uncertain: false,
      reason: "No matching column suggested.",
      source: "none",
    };
  }
  return details;
}

/**
 * Wraps the existing rule-based header matcher into the same structured shape
 * used by AI-assisted mapping so the UI and fallback path behave consistently.
 */
export function buildRuleBasedSuggestions(
  headers: string[],
  fallbackReason: string | null = null
): ColumnMappingSuggestionsResult {
  const mapping = suggestColumnMapping(headers);
  const details = createEmptyDetails();

  for (const field of TARGET_MAPPING_FIELDS) {
    const col = mapping[field];
    if (col) {
      details[field] = {
        sourceColumn: col,
        confidence: "medium",
        uncertain: false,
        reason: "Matched common column name pattern.",
        source: "rule_based",
      };
    }
  }

  return {
    mapping,
    details,
    usedProvider: "rule_based",
    fallbackReason,
  };
}

/**
 * Validates raw Gemini JSON output against supported target fields and actual
 * uploaded headers. Safely rejects unknown column names and resolves duplicate
 * source-column or duplicate target-field assignments by confidence rank.
 */
export function validateAiColumnMapping(params: {
  rawOutput: unknown;
  headers: string[];
}): ColumnMappingSuggestionsResult {
  const { rawOutput, headers } = params;
  const parsed = AiColumnMappingResponseSchema.safeParse(rawOutput);

  if (!parsed.success) {
    const summary = parsed.error.issues
      .slice(0, 2)
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    return buildRuleBasedSuggestions(
      headers,
      `AI mapping output was invalid (${summary}). Used rule-based suggestions instead.`
    );
  }

  const headerSet = new Set(headers);
  const details = createEmptyDetails();

  // Pick the highest-confidence valid entry per target field
  const candidateByTarget = new Map<
    TargetMappingField,
    z.infer<typeof AiMappingEntrySchema>
  >();

  for (const entry of parsed.data.mappings) {
    const field = entry.targetField;

    if (entry.sourceColumn === null || entry.sourceColumn.trim() === "") {
      if (!candidateByTarget.has(field)) {
        candidateByTarget.set(field, entry);
      }
      continue;
    }

    if (!headerSet.has(entry.sourceColumn)) {
      // Ignore hallucinated or non-existent column names safely
      if (!candidateByTarget.has(field)) {
        details[field] = {
          sourceColumn: null,
          confidence: "low",
          uncertain: true,
          reason: `AI suggested "${entry.sourceColumn}", which does not exist in uploaded headers.`,
          source: "none",
        };
      }
      continue;
    }

    const existing = candidateByTarget.get(field);
    if (
      !existing ||
      existing.sourceColumn === null ||
      CONFIDENCE_RANK[entry.confidence] > CONFIDENCE_RANK[existing.confidence]
    ) {
      candidateByTarget.set(field, entry);
    }
  }

  // Resolve duplicate source-column assignments (higher confidence wins)
  const sortedEntries = Array.from(candidateByTarget.values()).sort(
    (a, b) => CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence]
  );

  const usedColumns = new Set<string>();
  const mapping: ColumnMapping = {};

  for (const entry of sortedEntries) {
    const field = entry.targetField;

    if (!entry.sourceColumn || !headerSet.has(entry.sourceColumn)) {
      if (details[field].source === "none" && entry.reason) {
        details[field] = {
          sourceColumn: null,
          confidence: entry.confidence,
          uncertain: entry.uncertain,
          reason: entry.reason,
          source: "none",
        };
      }
      continue;
    }

    if (usedColumns.has(entry.sourceColumn)) {
      details[field] = {
        sourceColumn: null,
        confidence: "low",
        uncertain: true,
        reason: `Column "${entry.sourceColumn}" was already assigned to a higher-confidence field.`,
        source: "none",
      };
      continue;
    }

    usedColumns.add(entry.sourceColumn);
    mapping[field] = entry.sourceColumn;
    details[field] = {
      sourceColumn: entry.sourceColumn,
      confidence: entry.confidence,
      uncertain: entry.uncertain || entry.confidence === "low",
      reason:
        entry.reason ||
        `Suggested by Gemini (${entry.confidence} confidence).`,
      source: "ai",
    };
  }

  return {
    mapping,
    details,
    usedProvider: "gemini",
    fallbackReason: null,
  };
}

/**
 * Runs AI-assisted column mapping using ONLY the header names, falling back
 * to the deterministic rule-based matcher when AI is disabled, fails, times out,
 * or returns invalid output.
 */
export async function suggestColumnMappingWithFallback(params: {
  headers: string[];
  isAiEnabled: boolean;
  aiSuggestFn: (headers: string[]) => Promise<unknown>;
}): Promise<ColumnMappingSuggestionsResult> {
  const { headers, isAiEnabled, aiSuggestFn } = params;

  if (!isAiEnabled) {
    return buildRuleBasedSuggestions(
      headers,
      "Gemini API is not configured. Using rule-based column suggestions."
    );
  }

  if (headers.length === 0) {
    return buildRuleBasedSuggestions(headers, null);
  }

  try {
    // Pass ONLY headers — never lead rows, names, emails, or PII
    const rawOutput = await aiSuggestFn([...headers]);
    return validateAiColumnMapping({ rawOutput, headers });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Unknown AI mapping error";
    const isTimeout = message.toLowerCase().includes("timed out");
    return buildRuleBasedSuggestions(
      headers,
      isTimeout
        ? "AI column mapping timed out. Used rule-based suggestions instead."
        : "AI column mapping was unavailable. Used rule-based suggestions instead."
    );
  }
}
