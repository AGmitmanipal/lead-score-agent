import test from "node:test";
import assert from "node:assert/strict";
import {
  applyUserMappingEdit,
  suggestColumnMappingWithFallback,
  validateAiColumnMapping,
} from "../lib/columnMappingSuggest";

test("validateAiColumnMapping accepts valid AI suggestions for unfamiliar header names", () => {
  const headers = [
    "Contact",
    "Work Mail",
    "Org Name",
    "Designation",
    "Vertical",
    "Headcount",
    "Account URL",
    "Inquiry Details",
  ];
  const result = validateAiColumnMapping({
    headers,
    rawOutput: {
      mappings: [
        { targetField: "name", sourceColumn: "Contact", confidence: "high", uncertain: false, reason: "Contact name." },
        { targetField: "email", sourceColumn: "Work Mail", confidence: "high", uncertain: false, reason: "Email header." },
        { targetField: "company", sourceColumn: "Org Name", confidence: "high", uncertain: false, reason: "Organization name." },
        { targetField: "title", sourceColumn: "Designation", confidence: "high", uncertain: false, reason: "Synonym for job title." },
        { targetField: "industry", sourceColumn: "Vertical", confidence: "medium", uncertain: false, reason: "Synonym for industry." },
        { targetField: "companySize", sourceColumn: "Headcount", confidence: "high", uncertain: false, reason: "Employee count." },
        { targetField: "website", sourceColumn: "Account URL", confidence: "medium", uncertain: false, reason: "Company URL." },
        { targetField: "notes", sourceColumn: "Inquiry Details", confidence: "high", uncertain: false, reason: "Free-text notes." },
      ],
    },
  });

  assert.equal(result.usedProvider, "gemini");
  assert.equal(result.fallbackReason, null);
  assert.equal(result.mapping.title, "Designation");
  assert.equal(result.mapping.company, "Org Name");
  assert.equal(result.mapping.companySize, "Headcount");
  assert.equal(result.details.title.source, "ai");
  assert.equal(result.details.title.uncertain, false);
});

test("validateAiColumnMapping marks ambiguous or low-confidence suggestions uncertain", () => {
  const headers = ["Misc Text", "Tag"];
  const result = validateAiColumnMapping({
    headers,
    rawOutput: {
      mappings: [
        {
          targetField: "notes",
          sourceColumn: "Misc Text",
          confidence: "low",
          uncertain: false,
          reason: "Could contain notes or internal tags.",
        },
        {
          targetField: "industry",
          sourceColumn: null,
          confidence: "low",
          uncertain: true,
          reason: "No clear industry column.",
        },
      ],
    },
  });

  assert.equal(result.mapping.notes, "Misc Text");
  assert.equal(result.details.notes.uncertain, true);
  assert.equal(result.mapping.industry, undefined);
  assert.equal(result.details.industry.source, "none");
  assert.equal(result.details.industry.uncertain, true);
});

test("validateAiColumnMapping rejects unknown/hallucinated source columns and duplicate assignments", () => {
  const headers = ["Person", "Org"];
  const result = validateAiColumnMapping({
    headers,
    rawOutput: {
      mappings: [
        {
          targetField: "email",
          sourceColumn: "NonExistent Email",
          confidence: "high",
          uncertain: false,
          reason: "Hallucinated column.",
        },
        {
          targetField: "company",
          sourceColumn: "Org",
          confidence: "high",
          uncertain: false,
          reason: "Primary company column.",
        },
        {
          targetField: "industry",
          sourceColumn: "Org",
          confidence: "medium",
          uncertain: false,
          reason: "Lower-confidence duplicate assignment.",
        },
      ],
    },
  });

  assert.equal(result.mapping.email, undefined);
  assert.equal(result.details.email.uncertain, true);
  assert.match(result.details.email.reason, /does not exist/);

  // Higher-confidence target keeps "Org"; lower-confidence target is cleared safely
  assert.equal(result.mapping.company, "Org");
  assert.equal(result.mapping.industry, undefined);
  assert.equal(result.details.industry.uncertain, true);
  assert.match(result.details.industry.reason, /already assigned/);
});

test("validateAiColumnMapping falls back to rule-based mapping on invalid schema or unsupported targetField", () => {
  const headers = ["Full Name", "Work Email", "Job Title"];
  const result = validateAiColumnMapping({
    headers,
    rawOutput: {
      mappings: [
        {
          targetField: "unsupported_field",
          sourceColumn: "Full Name",
          confidence: "high",
          uncertain: false,
          reason: "Invalid target.",
        },
      ],
    },
  });

  assert.equal(result.usedProvider, "rule_based");
  assert.ok(result.fallbackReason);
  assert.equal(result.mapping.name, "Full Name");
  assert.equal(result.mapping.email, "Work Email");
  assert.equal(result.mapping.title, "Job Title");
});

test("suggestColumnMappingWithFallback uses rule-based fallback when AI is disabled or fails", async () => {
  const headers = ["Full Name", "Work Email", "Organization"];
  let called = false;

  const disabledResult = await suggestColumnMappingWithFallback({
    headers,
    isAiEnabled: false,
    aiSuggestFn: async () => {
      called = true;
      return {};
    },
  });
  assert.equal(called, false);
  assert.equal(disabledResult.usedProvider, "rule_based");
  assert.equal(disabledResult.mapping.company, "Organization");

  let receivedHeaders: string[] | null = null;
  const timeoutResult = await suggestColumnMappingWithFallback({
    headers,
    isAiEnabled: true,
    aiSuggestFn: async (hdrs) => {
      receivedHeaders = hdrs;
      throw new Error("Gemini mapping request timed out after 10000ms");
    },
  });
  assert.deepEqual(receivedHeaders, headers);
  assert.equal(timeoutResult.usedProvider, "rule_based");
  assert.match(timeoutResult.fallbackReason || "", /timed out/i);
});

test("applyUserMappingEdit lets users change and clear AI-suggested mappings", () => {
  const headers = ["Contact", "Designation"];
  const aiResult = validateAiColumnMapping({
    headers,
    rawOutput: {
      mappings: [
        {
          targetField: "title",
          sourceColumn: "Designation",
          confidence: "medium",
          uncertain: true,
          reason: "Tentative match.",
        },
      ],
    },
  });

  const changed = applyUserMappingEdit({
    mapping: aiResult.mapping,
    details: aiResult.details,
    field: "title",
    sourceColumn: "Contact",
  });
  assert.equal(changed.mapping.title, "Contact");
  assert.equal(changed.details?.title.source, "manual");
  assert.equal(changed.details?.title.uncertain, false);

  const cleared = applyUserMappingEdit({
    mapping: changed.mapping,
    details: changed.details,
    field: "title",
    sourceColumn: null,
  });
  assert.equal(cleared.mapping.title, undefined);
  assert.equal(cleared.details?.title.source, "none");
});
