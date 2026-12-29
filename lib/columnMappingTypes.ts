import type { ColumnMapping } from "@/types/scoring";

export const TARGET_MAPPING_FIELDS = [
  "name",
  "email",
  "company",
  "title",
  "industry",
  "companySize",
  "website",
  "notes",
] as const;

export type TargetMappingField = (typeof TARGET_MAPPING_FIELDS)[number];

export type MappingConfidence = "high" | "medium" | "low";

export type MappingSuggestionSource = "ai" | "rule_based" | "manual" | "none";

export interface FieldMappingSuggestion {
  sourceColumn: string | null;
  confidence: MappingConfidence;
  uncertain: boolean;
  reason: string;
  source: MappingSuggestionSource;
}

export type ColumnMappingDetails = Record<
  TargetMappingField,
  FieldMappingSuggestion
>;

/**
 * Applies a user edit (select, change, or clear) to a single target field.
 */
export function applyUserMappingEdit(params: {
  mapping: ColumnMapping;
  details: ColumnMappingDetails | null;
  field: TargetMappingField;
  sourceColumn: string | null;
}): { mapping: ColumnMapping; details: ColumnMappingDetails | null } {
  const { field, sourceColumn } = params;
  const nextMapping: ColumnMapping = { ...params.mapping };
  const cleaned =
    sourceColumn && sourceColumn.trim() !== "" ? sourceColumn : null;

  if (cleaned) {
    nextMapping[field] = cleaned;
  } else {
    delete nextMapping[field];
  }

  if (!params.details) {
    return { mapping: nextMapping, details: null };
  }

  const nextDetails: ColumnMappingDetails = { ...params.details };
  nextDetails[field] = cleaned
    ? {
        sourceColumn: cleaned,
        confidence: "high",
        uncertain: false,
        reason: "Selected by user.",
        source: "manual",
      }
    : {
        sourceColumn: null,
        confidence: "low",
        uncertain: false,
        reason: "Cleared by user.",
        source: "none",
      };

  return { mapping: nextMapping, details: nextDetails };
}
