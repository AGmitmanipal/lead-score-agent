import * as XLSX from "xlsx";
import { getLimits } from "@/lib/config";
import type { ColumnMapping } from "@/types/scoring";

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Array<Record<string, string>>;
  suggestedMapping: ColumnMapping;
  fileType: "csv" | "xlsx";
}

export interface MappedLeadInput {
  rowIndex: number; // 1-based row number from file (excluding header)
  originalData: Record<string, string>;
  mappedData: Partial<Record<keyof ColumnMapping, string>>;
  isDuplicate: boolean;
  duplicateOfRow: number | null;
}

const ALLOWED_EXTENSIONS = new Set(["csv", "xlsx"]);

const HEADER_HINTS: Record<keyof ColumnMapping, string[]> = {
  name: ["full name", "fullname", "contact name", "lead name", "name", "person"],
  email: ["work email", "email address", "email", "e-mail", "mail"],
  company: ["company name", "organization", "organisation", "account", "company", "org"],
  title: ["job title", "role", "position", "title", "designation"],
  industry: ["industry", "sector", "vertical", "category"],
  companySize: ["company size", "employees", "headcount", "team size", "size"],
  website: ["website", "domain", "url", "company url", "site"],
  notes: ["notes", "message", "comment", "comments", "description", "context", "inquiry", "details"],
};

function cleanCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\r\n/g, "\n").trim();
}

export function getFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split(".");
  return parts.length > 1 ? parts[parts.length - 1] : "";
}

/**
 * Infers best-guess column mappings from spreadsheet headers.
 */
export function suggestColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const usedHeaders = new Set<string>();

  for (const field of Object.keys(HEADER_HINTS) as Array<keyof ColumnMapping>) {
    const hints = HEADER_HINTS[field];

    // Exact normalized match first
    const exact = headers.find(
      (h) => !usedHeaders.has(h) && hints.includes(h.trim().toLowerCase())
    );
    if (exact) {
      mapping[field] = exact;
      usedHeaders.add(exact);
      continue;
    }

    // Substring match second
    const partial = headers.find((h) => {
      if (usedHeaders.has(h)) return false;
      const lower = h.trim().toLowerCase();
      return hints.some((hint) => lower.includes(hint));
    });
    if (partial) {
      mapping[field] = partial;
      usedHeaders.add(partial);
    }
  }

  return mapping;
}

/**
 * Parses and validates a CSV or .xlsx file buffer.
 * Enforces allowed extensions, size limits, non-empty rows, and row-count limits.
 */
export function parseLeadSpreadsheet(
  buffer: Buffer,
  fileName: string
): ParsedSpreadsheet {
  const limits = getLimits();
  const ext = getFileExtension(fileName);

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file type ".${ext || "unknown"}". Please upload a .csv or .xlsx file.`
    );
  }

  if (buffer.byteLength === 0) {
    throw new Error("The uploaded file is empty.");
  }

  if (buffer.byteLength > limits.maxUploadSizeBytes) {
    throw new Error(
      `File exceeds the ${limits.maxUploadSizeMb} MB size limit.`
    );
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", raw: false });
  } catch {
    throw new Error(
      "Could not parse the file. Make sure it is a valid, uncorrupted .csv or .xlsx spreadsheet."
    );
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error("The spreadsheet contains no sheets.");
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    blankrows: false,
  });

  if (matrix.length < 2) {
    throw new Error(
      "The file must contain a header row and at least one lead row."
    );
  }

  const rawHeaders = (matrix[0] as unknown[]).map(cleanCell);
  const headers: string[] = [];
  const headerCounts = new Map<string, number>();

  for (let i = 0; i < rawHeaders.length; i++) {
    const base = rawHeaders[i] || `Column_${i + 1}`;
    const count = headerCounts.get(base) || 0;
    headerCounts.set(base, count + 1);
    headers.push(count === 0 ? base : `${base}_${count + 1}`);
  }

  const rows: Array<Record<string, string>> = [];
  for (let r = 1; r < matrix.length; r++) {
    const rawRow = matrix[r] as unknown[];
    const record: Record<string, string> = {};
    let hasValue = false;

    for (let c = 0; c < headers.length; c++) {
      const val = cleanCell(rawRow[c]);
      record[headers[c]] = val;
      if (val !== "") hasValue = true;
    }

    if (hasValue) {
      rows.push(record);
    }
  }

  if (rows.length === 0) {
    throw new Error("No non-empty lead rows were found in the file.");
  }

  if (rows.length > limits.maxLeadsPerJob) {
    throw new Error(
      `File contains ${rows.length} rows, which exceeds the limit of ${limits.maxLeadsPerJob} leads per job.`
    );
  }

  return {
    headers,
    rows,
    suggestedMapping: suggestColumnMapping(headers),
    fileType: ext as "csv" | "xlsx",
  };
}

/**
 * Applies user-confirmed column mapping and detects duplicate leads by
 * normalized email (primary) or normalized name + company (secondary).
 */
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
