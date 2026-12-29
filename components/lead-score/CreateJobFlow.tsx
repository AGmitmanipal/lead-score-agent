"use client";

import type { RefObject } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  FileSpreadsheet,
  Globe,
  Info,
  Loader2,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  applyUserMappingEdit,
  type ColumnMappingDetails,
  type FieldMappingSuggestion,
} from "@/lib/columnMappingTypes";
import {
  MAPPING_FIELDS,
  humanProviderLabel,
  type ParsedPreview,
  type SystemStatus,
} from "@/components/lead-score/types";
import type {
  ColumnMapping,
  ScoringCriterion,
  ScoringMode,
} from "@/types/scoring";

interface CreateJobFlowProps {
  systemStatus: SystemStatus | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  selectedFile: File | null;
  preview: ParsedPreview | null;
  parsing: boolean;
  parseError: string | null;
  jobName: string;
  setJobName: (val: string) => void;
  columnMapping: ColumnMapping;
  setColumnMapping: (next: ColumnMapping) => void;
  mappingDetails: ColumnMappingDetails | null;
  setMappingDetails: (next: ColumnMappingDetails | null) => void;
  businessContext: string;
  setBusinessContext: (val: string) => void;
  criteria: ScoringCriterion[];
  totalRawWeight: number;
  updateCriterion: (idx: number, patch: Partial<ScoringCriterion>) => void;
  addCriterion: () => void;
  removeCriterion: (idx: number) => void;
  scoringMode: ScoringMode;
  setScoringMode: (mode: ScoringMode) => void;
  researchDisclosureAccepted: boolean;
  setResearchDisclosureAccepted: (accepted: boolean) => void;
  submitting: boolean;
  settingsReady: boolean;
  submitError: string | null;
  thresholds: { high: number; medium: number };
  onFileChange: (file: File | undefined) => void;
  onLoadDemo: () => void;
  onCreateJob: () => void;
}

const WEIGHT_BAR_COLORS = [
  "bg-yellow-600",
  "bg-teal-600",
  "bg-sky-500",
  "bg-emerald-600",
  "bg-amber-500",
  "bg-slate-500",
];

export default function CreateJobFlow({
  systemStatus,
  fileInputRef,
  selectedFile,
  preview,
  parsing,
  parseError,
  jobName,
  setJobName,
  columnMapping,
  setColumnMapping,
  mappingDetails,
  setMappingDetails,
  businessContext,
  setBusinessContext,
  criteria,
  totalRawWeight,
  updateCriterion,
  addCriterion,
  removeCriterion,
  scoringMode,
  setScoringMode,
  researchDisclosureAccepted,
  setResearchDisclosureAccepted,
  submitting,
  settingsReady,
  submitError,
  thresholds,
  onFileChange,
  onLoadDemo,
  onCreateJob,
}: CreateJobFlowProps) {
  return (
    <div className="space-y-6">
      {/* Intro & Stepper */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Prioritize your lead list with clear reasoning
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Upload a CSV or Excel spreadsheet, check your column matches, and set what
            matters most to your team. Every score shows the exact evidence used and
            flags missing details instead of guessing.
          </p>
        </div>

        <ol
          aria-label="Lead scoring steps"
          className="flex flex-wrap items-center gap-2 text-xs font-medium shrink-0"
        >
          <li
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${!preview
                ? "border-yellow-600 bg-yellow-50 text-yellow-800"
                : "border-teal-200 bg-teal-50 text-teal-800"
              }`}
          >
            {preview && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
            1. Upload leads
          </li>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          <li
            className={`px-3 py-1.5 rounded-full border ${preview
                ? "border-yellow-600 bg-yellow-50 text-yellow-800"
                : "border-slate-200 bg-white text-slate-500"
              }`}
          >
            2. Map columns
          </li>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          <li
            className={`px-3 py-1.5 rounded-full border ${preview
                ? "border-yellow-600 bg-yellow-50 text-yellow-800"
                : "border-slate-200 bg-white text-slate-500"
              }`}
          >
            3. Criteria &amp; score
          </li>
        </ol>
      </div>

      {/* Step 1: Upload or Demo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Step 1 — Upload your lead list
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Accepts <code className="text-slate-800 font-medium">.csv</code> or{" "}
              <code className="text-slate-800 font-medium">.xlsx</code> files up to{" "}
              {systemStatus?.limits.maxUploadSizeMb ?? 5} MB and{" "}
              {systemStatus?.limits.maxLeadsPerJob ?? 500} rows.
            </p>
          </div>
          <a
            href="/demo-leads.csv"
            download="demo-leads.csv"
            className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-yellow-700 hover:text-yellow-800 border border-yellow-200 bg-yellow-50 hover:bg-yellow-100 px-3.5 py-2 rounded-lg transition min-h-[38px] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Download sample CSV
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={parsing}
            className="group rounded-xl border-2 border-dashed border-slate-300 hover:border-yellow-500 bg-slate-50/70 hover:bg-yellow-50/50 p-5 text-left transition flex items-start gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 disabled:opacity-60"
          >
            <div className="w-11 h-11 rounded-xl bg-yellow-100 text-yellow-700 flex items-center justify-center shrink-0">
              <UploadCloud className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">
                {selectedFile ? selectedFile.name : "Choose a CSV or Excel file"}
              </div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Your column headers are detected automatically, and all original
                columns stay intact in your final export.
              </p>
            </div>
          </button>
          <input
            id="lead-file-upload"
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={(e) => onFileChange(e.target.files?.[0])}
          />

          <button
            type="button"
            onClick={onLoadDemo}
            disabled={parsing}
            className="group rounded-xl border border-slate-200 hover:border-teal-500 bg-white hover:bg-teal-50/40 p-5 text-left transition flex items-start gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 disabled:opacity-60"
          >
            <div className="w-11 h-11 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Try fictional sample leads (10 rows)
              </div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Includes strong matches, low matches, a duplicate email, and a sparse
                row with missing details so you can explore the workflow safely.
              </p>
            </div>
          </button>
        </div>

        {parsing && (
          <div
            role="status"
            className="mt-4 text-xs font-medium text-yellow-700 flex items-center gap-2"
          >
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            Reading your spreadsheet and preparing column suggestions...
          </div>
        )}

        {parseError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <span className="font-semibold">Could not read file: </span>
              <span>{parseError}</span>
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Column Mapping */}
      {preview && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  Step 2 — Review column mapping
                </h3>
                {preview.mappingProvider === "gemini" ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full border border-yellow-200 bg-yellow-50 text-yellow-800">
                    AI-suggested (headers only)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full border border-slate-200 bg-slate-100 text-slate-700">
                    Standard name matching
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Found <strong className="text-slate-900">{preview.rowCount}</strong>{" "}
                row(s) and{" "}
                <strong className="text-slate-900">{preview.headers.length}</strong>{" "}
                column(s) in{" "}
                <code className="text-slate-800 font-medium">{preview.fileName}</code>.
                Adjust any dropdown below before scoring.
              </p>
              {preview.mappingProvider === "gemini" && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Only your column header names were sent to Google Gemini to suggest
                  these matches—no lead rows, names, or emails were shared.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1 sm:w-64">
              <label
                htmlFor="job-name"
                className="text-xs font-medium text-slate-700"
              >
                Job name
              </label>
              <input
                id="job-name"
                type="text"
                value={jobName}
                onChange={(e) => setJobName(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 min-h-[38px]"
              />
            </div>
          </div>

          {preview.mappingFallbackReason && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
              <span>{preview.mappingFallbackReason}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {MAPPING_FIELDS.map((field) => {
              const detail: FieldMappingSuggestion | undefined =
                mappingDetails?.[field.key];
              const selectedValue = columnMapping[field.key] || "";
              const isUncertain = Boolean(detail?.uncertain);
              const selectId = `map-field-${field.key}`;

              const badgeLabel =
                detail?.source === "ai"
                  ? isUncertain
                    ? "AI · Check"
                    : "AI match"
                  : detail?.source === "manual"
                    ? "Edited"
                    : detail?.source === "rule_based"
                      ? "Auto match"
                      : isUncertain
                        ? "Needs check"
                        : "Unmapped";

              const badgeClass =
                detail?.source === "ai"
                  ? isUncertain
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-yellow-200 bg-yellow-50 text-yellow-800"
                  : detail?.source === "manual"
                    ? "border-teal-200 bg-teal-50 text-teal-800"
                    : detail?.source === "rule_based"
                      ? "border-slate-200 bg-slate-100 text-slate-700"
                      : isUncertain
                        ? "border-amber-200 bg-amber-50 text-amber-800"
                        : "border-slate-200 bg-white text-slate-500";

              const handleSelectChange = (nextCol: string) => {
                const updated = applyUserMappingEdit({
                  mapping: columnMapping,
                  details: mappingDetails,
                  field: field.key,
                  sourceColumn: nextCol || null,
                });
                setColumnMapping(updated.mapping);
                setMappingDetails(updated.details);
              };

              return (
                <div
                  key={field.key}
                  className={`rounded-xl border p-3.5 ${isUncertain
                      ? "border-amber-300 bg-amber-50/40"
                      : "border-slate-200 bg-slate-50/60"
                    }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <label
                      htmlFor={selectId}
                      className="block text-xs font-semibold text-slate-900"
                    >
                      {field.label}
                    </label>
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${badgeClass}`}
                      title={detail?.reason || ""}
                    >
                      {badgeLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mb-2">{field.hint}</p>
                  <div className="flex items-center gap-1.5">
                    <select
                      id={selectId}
                      value={selectedValue}
                      onChange={(e) => handleSelectChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 min-h-[36px]"
                    >
                      <option value="">(Not mapped)</option>
                      {preview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                    {selectedValue && (
                      <button
                        type="button"
                        onClick={() => handleSelectChange("")}
                        className="p-2 rounded-lg border border-slate-300 bg-white text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                        title={`Clear ${field.label} mapping`}
                        aria-label={`Clear ${field.label} mapping`}
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {detail?.reason && (detail.source === "ai" || isUncertain) && (
                    <p
                      className={`text-[11px] mt-1.5 leading-snug ${isUncertain ? "text-amber-900" : "text-slate-600"
                        }`}
                    >
                      {detail.reason}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 mb-2">
              Spreadsheet preview (first {preview.previewRows.length} rows)
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                  <tr>
                    {preview.headers.map((h) => (
                      <th key={h} className="px-3 py-2.5 font-semibold whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 bg-white">
                  {preview.previewRows.map((row, i) => (
                    <tr key={i} className="hover:bg-slate-50/70">
                      {preview.headers.map((h) => (
                        <td
                          key={h}
                          className="px-3 py-2 max-w-[220px] truncate"
                          title={row[h] || ""}
                        >
                          {row[h] || (
                            <span className="text-slate-400 italic">empty</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Step 3: Criteria, Weights & Run */}
      {preview && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-yellow-600" aria-hidden="true" />
                Step 3 — Set scoring criteria, weights &amp; start
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Weights are scaled automatically to 100%. Default priority bands:
                High {thresholds.high}–100, Medium {thresholds.medium}–
                {thresholds.high - 1}, Low below {thresholds.medium}.
              </p>
            </div>
            <button
              type="button"
              onClick={addCriterion}
              disabled={criteria.length >= 12}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition min-h-[38px] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add criterion
            </button>
          </div>

          <div>
            <label
              htmlFor="business-context"
              className="block text-xs font-semibold text-slate-800 mb-1.5"
            >
              Who is a good customer for your business?
            </label>
            <textarea
              id="business-context"
              rows={2}
              value={businessContext}
              onChange={(e) => setBusinessContext(e.target.value)}
              placeholder="Describe your ideal customer profile, target company size, and buying signals..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
            />
          </div>

          {totalRawWeight > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Weight balance</span>
                <span className="font-medium text-slate-800">Normalized to 100%</span>
              </div>
              <div className="h-2.5 rounded-full overflow-hidden flex bg-slate-100 gap-0.5">
                {criteria.map((c, idx) => {
                  const pct = ((Number(c.weight) || 0) / totalRawWeight) * 100;
                  return (
                    <div
                      key={c.id}
                      className={`${WEIGHT_BAR_COLORS[idx % WEIGHT_BAR_COLORS.length]} transition-all`}
                      style={{ width: `${pct}%` }}
                      title={`${c.name}: ${Math.round(pct * 10) / 10}%`}
                    />
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-3">
            {criteria.map((c, idx) => {
              const normalizedPct =
                totalRawWeight > 0
                  ? Math.round(((Number(c.weight) || 0) / totalRawWeight) * 1000) /
                  10
                  : 0;
              const nameId = `criterion-name-${c.id}`;
              const descId = `criterion-desc-${c.id}`;
              const weightId = `criterion-weight-${c.id}`;
              const reqId = `criterion-req-${c.id}`;

              return (
                <div
                  key={c.id}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 items-start"
                >
                  <div className="md:col-span-3">
                    <label
                      htmlFor={nameId}
                      className="text-[11px] font-medium text-slate-700 block mb-1"
                    >
                      Criterion name
                    </label>
                    <input
                      id={nameId}
                      type="text"
                      value={c.name}
                      onChange={(e) =>
                        updateCriterion(idx, { name: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                    />
                  </div>
                  <div className="md:col-span-5">
                    <label
                      htmlFor={descId}
                      className="text-[11px] font-medium text-slate-700 block mb-1"
                    >
                      What evidence to look for
                    </label>
                    <input
                      id={descId}
                      type="text"
                      value={c.description}
                      onChange={(e) =>
                        updateCriterion(idx, { description: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label
                      htmlFor={weightId}
                      className="text-[11px] font-medium text-slate-700 block mb-1"
                    >
                      Weight ({normalizedPct}%)
                    </label>
                    <input
                      id={weightId}
                      type="number"
                      min={1}
                      max={1000}
                      value={c.weight}
                      onChange={(e) =>
                        updateCriterion(idx, {
                          weight: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                    />
                  </div>
                  <div className="md:col-span-2 flex items-center justify-between md:justify-end gap-3 pt-5">
                    <label
                      htmlFor={reqId}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        id={reqId}
                        type="checkbox"
                        checked={c.required !== false}
                        onChange={(e) =>
                          updateCriterion(idx, { required: e.target.checked })
                        }
                        className="rounded border-slate-300 text-yellow-600 focus:ring-yellow-600"
                      />
                      Required
                    </label>
                    <button
                      type="button"
                      onClick={() => removeCriterion(idx)}
                      disabled={criteria.length <= 1}
                      className="p-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-30 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                      title="Remove criterion"
                      aria-label={`Remove ${c.name}`}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Optional Web Research */}
          <fieldset className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <legend className="text-xs font-semibold text-slate-800 px-1 flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-teal-600" aria-hidden="true" />
              Information sources for scoring
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`rounded-xl border p-3.5 cursor-pointer transition ${scoringMode === "upload_only"
                    ? "border-yellow-600 bg-yellow-50/60"
                    : "border-slate-200 bg-white"
                  }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="scoring-mode"
                    checked={scoringMode === "upload_only"}
                    onChange={() => setScoringMode("upload_only")}
                    className="text-yellow-600 focus:ring-yellow-600"
                  />
                  <span className="text-xs font-semibold text-slate-900">
                    Use uploaded file only (default)
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1.5 ml-5 leading-relaxed">
                  Scores leads using only the information in your spreadsheet. No
                  external web searches are performed.
                </p>
              </label>

              <label
                className={`rounded-xl border p-3.5 transition ${systemStatus?.webResearchConfigured
                    ? "cursor-pointer"
                    : "opacity-65 cursor-not-allowed"
                  } ${scoringMode === "web_research"
                    ? "border-yellow-600 bg-yellow-50/60"
                    : "border-slate-200 bg-white"
                  }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="scoring-mode"
                    disabled={!systemStatus?.webResearchConfigured}
                    checked={scoringMode === "web_research"}
                    onChange={() => setScoringMode("web_research")}
                    className="text-yellow-600 focus:ring-yellow-600"
                  />
                  <span className="text-xs font-semibold text-slate-900">
                    Find public company information (web research)
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1.5 ml-5 leading-relaxed">
                  {systemStatus?.webResearchConfigured
                    ? `Looks up public company pages (up to ${systemStatus.limits.maxWebResearchLeads} leads per job) and shows source links.`
                    : "Not enabled on this server. You can continue using your uploaded file."}
                </p>
              </label>
            </div>

            {scoringMode === "web_research" && (
              <label className="flex items-start gap-2.5 text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-xl p-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 rounded border-amber-400 text-yellow-600 focus:ring-yellow-600"
                  checked={researchDisclosureAccepted}
                  onChange={(e) =>
                    setResearchDisclosureAccepted(e.target.checked)
                  }
                />
                <span>
                  I understand that company name, industry, and website domain (not
                  personal emails or notes) will be sent to an external web search
                  service (Tavily) to find public company information.
                </span>
              </label>
            )}
          </fieldset>

          {submitError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-200">
            <div className="text-xs text-slate-600 flex items-start gap-2">
              <ShieldCheck
                className="w-4 h-4 text-teal-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Mode:{" "}
                <strong className="text-slate-900">
                  {humanProviderLabel(systemStatus?.activeProvider || "mock")}
                </strong>
                .{" "}
                {systemStatus?.activeProvider === "gemini"
                  ? "Lead rows and your scoring criteria are sent to Google Gemini for AI assessment."
                  : "Rule-based demo scoring runs on the app server without calling an external AI service."}
              </span>
            </div>

            <button
              type="button"
              onClick={onCreateJob}
              disabled={submitting || !settingsReady}
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-yellow-600 hover:bg-yellow-700 text-white text-sm font-semibold shadow-sm transition min-h-[44px] disabled:opacity-50 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 focus-visible:ring-offset-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Starting scoring...
                </>
              ) : !settingsReady ? (
                "Loading saved settings..."
              ) : (
                <>
                  Start scoring leads
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
