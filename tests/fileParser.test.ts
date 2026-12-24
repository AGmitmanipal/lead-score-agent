import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import {
  applyMappingAndDetectDuplicates,
  parseLeadSpreadsheet,
  suggestColumnMapping,
} from "../lib/fileParser";

test("suggestColumnMapping matches common header variations", () => {
  const mapping = suggestColumnMapping([
    "Full Name",
    "Work Email",
    "Organization",
    "Role",
    "Notes",
  ]);
  assert.equal(mapping.name, "Full Name");
  assert.equal(mapping.email, "Work Email");
  assert.equal(mapping.company, "Organization");
  assert.equal(mapping.title, "Role");
  assert.equal(mapping.notes, "Notes");
});

test("parseLeadSpreadsheet parses valid CSV and preserves headers", () => {
  const csv = [
    "Full Name,Work Email,Company,Extra Col",
    "Maya Lin,maya@cloud.example,CloudCo,Tier A",
    "Devon Brooks,devon@fin.example,FinCo,Tier B",
  ].join("\n");

  const parsed = parseLeadSpreadsheet(Buffer.from(csv, "utf-8"), "leads.csv");
  assert.equal(parsed.fileType, "csv");
  assert.deepEqual(parsed.headers, [
    "Full Name",
    "Work Email",
    "Company",
    "Extra Col",
  ]);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0]["Extra Col"], "Tier A");
});

test("parseLeadSpreadsheet parses valid .xlsx workbook", () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ["Name", "Email", "Company", "Title"],
    ["Priya Nair", "priya@example.com", "SignalForge", "Head of Growth"],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, "Leads");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

  const parsed = parseLeadSpreadsheet(buf, "leads.xlsx");
  assert.equal(parsed.fileType, "xlsx");
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].Name, "Priya Nair");
});

test("parseLeadSpreadsheet rejects unsupported extensions and empty files", () => {
  assert.throws(
    () => parseLeadSpreadsheet(Buffer.from("hello"), "leads.pdf"),
    /Unsupported file type/
  );
  assert.throws(
    () => parseLeadSpreadsheet(Buffer.alloc(0), "leads.csv"),
    /empty/i
  );
  assert.throws(
    () => parseLeadSpreadsheet(Buffer.from("Name,Email\n"), "leads.csv"),
    /at least one lead row/i
  );
});

test("applyMappingAndDetectDuplicates flags duplicate email rows", () => {
  const rows = [
    { Name: "Maya", Email: "MAYA@example.com", Company: "CloudCo" },
    { Name: "Devon", Email: "devon@example.com", Company: "FinCo" },
    { Name: "Maya Copy", Email: "maya@example.com", Company: "CloudCo" },
  ];
  const mapped = applyMappingAndDetectDuplicates(rows, {
    name: "Name",
    email: "Email",
    company: "Company",
  });

  assert.equal(mapped[0].isDuplicate, false);
  assert.equal(mapped[1].isDuplicate, false);
  assert.equal(mapped[2].isDuplicate, true);
  assert.equal(mapped[2].duplicateOfRow, 1);
});
