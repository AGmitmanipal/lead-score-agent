import type { ScoringCriterion } from "@/types/scoring";

export function normalizeCriteriaWeights(
  criteria: ScoringCriterion[]
): ScoringCriterion[] {
  const total = criteria.reduce((sum, criterion) => sum + Math.max(0, criterion.weight), 0);
  if (total <= 0) {
    throw new Error("Scoring criterion weights must sum to a positive number.");
  }

  const normalized = criteria.map((criterion) => ({
    ...criterion,
    weight: Math.round(((criterion.weight / total) * 100) * 100) / 100,
  }));
  const normalizedSum =
    Math.round(normalized.reduce((sum, criterion) => sum + criterion.weight, 0) * 100) / 100;
  const diff = Math.round((100 - normalizedSum) * 100) / 100;

  if (diff !== 0 && normalized.length > 0) {
    let maxIdx = 0;
    for (let i = 1; i < normalized.length; i++) {
      if (normalized[i].weight > normalized[maxIdx].weight) maxIdx = i;
    }
    normalized[maxIdx].weight =
      Math.round((normalized[maxIdx].weight + diff) * 100) / 100;
  }
  return normalized;
}
