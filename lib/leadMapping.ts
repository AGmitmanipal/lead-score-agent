import type { ColumnMapping } from "@/types/scoring";

export interface MappedLeadInput {
  rowIndex: number;
  originalData: Record<string, string>;
  mappedData: Partial<Record<keyof ColumnMapping, string>>;
  isDuplicate: boolean;
  duplicateOfRow: number | null;
}

function cleanCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\r\n/g, "\n").trim();
}

export function applyMappingAndDetectDuplicates(
  rows: Array<Record<string, string>>,
  mapping: ColumnMapping
): MappedLeadInput[] {
  const seenEmails = new Map<string, number>();
  const seenNameCompany = new Map<string, number>();

  return rows.map((originalData, idx) => {
    const rowIndex = idx + 1;
    const mappedData: Partial<Record<keyof ColumnMapping, string>> = {};

    for (const key of Object.keys(mapping) as Array<keyof ColumnMapping>) {
      const colName = mapping[key];
      if (colName && Object.prototype.hasOwnProperty.call(originalData, colName)) {
        mappedData[key] = cleanCell(originalData[colName]);
      }
    }

    const emailKey = (mappedData.email || "").trim().toLowerCase();
    const nameKey = (mappedData.name || "").trim().toLowerCase();
    const companyKey = (mappedData.company || "").trim().toLowerCase();
    const nameCompanyKey = nameKey && companyKey ? `${nameKey}::${companyKey}` : "";

    let isDuplicate = false;
    let duplicateOfRow: number | null = null;

    if (emailKey) {
      if (seenEmails.has(emailKey)) {
        isDuplicate = true;
        duplicateOfRow = seenEmails.get(emailKey)!;
      } else {
        seenEmails.set(emailKey, rowIndex);
      }
    } else if (nameCompanyKey) {
      if (seenNameCompany.has(nameCompanyKey)) {
        isDuplicate = true;
        duplicateOfRow = seenNameCompany.get(nameCompanyKey)!;
      } else {
        seenNameCompany.set(nameCompanyKey, rowIndex);
      }
    }

    return {
      rowIndex,
      originalData,
      mappedData,
      isDuplicate,
      duplicateOfRow,
    };
  });
}
