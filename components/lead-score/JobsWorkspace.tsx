"use client";

import type { RefObject } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  formatFriendlyLeadError,
  humanProviderLabel,
  jobStatusBadgeMeta,
  priorityBadgeMeta,
  scoreBarColor,
} from "@/components/lead-score/types";
import type { JobRecord, LeadResultRecord } from "@/types/scoring";

export type LeadFilterValue =
  | "all"
  | "high"
  | "medium"
  | "low"
  | "needs_review"
  | "failed"
  | "duplicates";

interface JobsWorkspaceProps {
  jobs: JobRecord[];
  activeJobId: string | null;
  activeJob: JobRecord | null;
  leads: LeadResultRecord[];
  filteredLeads: LeadResultRecord[];
  loadingJob: boolean;
  retrying: boolean;
  processingInFlightCount: number;
  progressPct: number;
  thresholds: { high: number; medium: number };
  submitWarning: string | null;
  setSubmitWarning: (msg: string | null) => void;
  jobError: string | null;
  search: string;
  setSearch: (val: string) => void;
  priorityFilter: LeadFilterValue;
  setPriorityFilter: (val: LeadFilterValue) => void;
  sortBy: "score_desc" | "score_asc" | "row";
  setSortBy: (val: "score_desc" | "score_asc" | "row") => void;
  chatOpen: boolean;
  setChatOpen: (next: boolean | ((prev: boolean) => boolean)) => void;
  chatMessages: Array<{ role: "user" | "assistant"; text: string; provider?: string }>;
  chatInput: string;
  setChatInput: (val: string) => void;
  chatLoading: boolean;
  archiveInputRef: RefObject<HTMLInputElement | null>;
  onGoToCreate: () => void;
  onRefreshJobs: () => void;
  onSelectJob: (jobId: string) => void;
  onDeleteJob: (jobId: string) => void;
  onResumeJob: (jobId: string) => void;
  onRetryFailed: (leadIds?: string[]) => void;
  onExportCsv: (job: JobRecord, leads: LeadResultRecord[]) => void;
  onExportArchive: () => void;
  onImportArchive: (file: File | undefined) => void;
  onSendChat: () => void;
  onSelectLead: (lead: LeadResultRecord) => void;
}

export default function JobsWorkspace({
  jobs,
  activeJobId,
  activeJob,
  leads,
  filteredLeads,
  loadingJob,
  retrying,
  processingInFlightCount,
  progressPct,
  thresholds,
  submitWarning,
  setSubmitWarning,
  jobError,
  search,
  setSearch,
  priorityFilter,
  setPriorityFilter,
  sortBy,
  setSortBy,
  chatOpen,
  setChatOpen,
  chatMessages,
  chatInput,
  setChatInput,
  chatLoading,
  archiveInputRef,
  onGoToCreate,
  onRefreshJobs,
  onSelectJob,
  onDeleteJob,
  onResumeJob,
  onRetryFailed,
  onExportCsv,
  onExportArchive,
  onImportArchive,
  onSendChat,
  onSelectLead,
}: JobsWorkspaceProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Sidebar: Saved Jobs */}
      <aside className="lg:col-span-3 space-y-3" aria-label="Saved lead lists">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Saved jobs
          </h2>
          <div className="flex items-center gap-1">
            <input
              ref={archiveInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => onImportArchive(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => archiveInputRef.current?.click()}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-slate-900 px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
              title="Restore jobs from a JSON backup file"
              aria-label="Import JSON backup"
            >
              <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
              Import
            </button>
            <button
              type="button"
              onClick={onExportArchive}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-slate-900 px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
              title="Download a JSON backup of all saved jobs and settings"
              aria-label="Export JSON backup"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Backup
            </button>
            <button
              type="button"
              onClick={onRefreshJobs}
              className="text-slate-600 hover:text-slate-900 p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
              title="Refresh saved jobs"
              aria-label="Refresh saved jobs"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {jobs.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-600 space-y-3 shadow-sm">
            <p className="leading-relaxed">
              No saved lead lists in this browser yet. Upload a CSV or Excel file or
              try the fictional sample leads to get started.
            </p>
            <button
              type="button"
              onClick={onGoToCreate}
              className="w-full py-2.5 px-3 rounded-lg bg-yellow-600 hover:bg-yellow-700 text-white font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
            >
              Score your first lead list
            </button>
          </div>
        ) : (
          <div className="space-y-2 max-h-[70vh] overflow-y-auto pr-1">
            {jobs.map((job) => {
              const statusMeta = jobStatusBadgeMeta(job.status);
              const isSelected = activeJobId === job.id;
              return (
                <div
                  key={job.id}
                  onClick={() => onSelectJob(job.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectJob(job.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-current={isSelected ? "true" : undefined}
                  className={`rounded-xl border p-3.5 cursor-pointer transition shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 ${isSelected
                      ? "border-yellow-600 bg-yellow-50/70"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {job.name}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteJob(job.id);
                      }}
                      disabled={retrying}
                      className="text-slate-400 hover:text-rose-700 p-1 rounded shrink-0 transition disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                      title={`Delete ${job.name} from this browser`}
                      aria-label={`Delete ${job.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-2.5">
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${statusMeta.classes}`}
                    >
                      {statusMeta.label}
                    </span>
                    <span className="text-[11px] text-slate-600 font-mono">
                      {job.stats.processedCount}/{job.stats.totalLeads}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-2 flex items-center justify-between">
                    <span>{humanProviderLabel(job.provider)}</span>
                    <span>{new Date(job.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </aside>

      {/* Main Results Area */}
      <section className="lg:col-span-9 space-y-4">
        {submitWarning && (
          <div
            role="status"
            className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-center justify-between gap-2"
          >
            <span>{submitWarning}</span>
            <button
              type="button"
              onClick={() => setSubmitWarning(null)}
              className="text-amber-700 hover:text-amber-950 p-1"
              aria-label="Dismiss warning"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {jobError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{jobError}</span>
          </div>
        )}

        {!activeJob && !loadingJob && (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-600 shadow-sm">
            {jobs.length > 0
              ? "Select a saved job on the left to inspect its scored leads."
              : "Once you start scoring a lead list, your results will appear here."}
          </div>
        )}

        {loadingJob && !activeJob && (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-700 flex items-center justify-center gap-2 shadow-sm">
            <Loader2 className="w-4 h-4 animate-spin text-yellow-600" aria-hidden="true" />
            Loading saved leads...
          </div>
        )}

        {activeJob && (
          <>
            {/* Summary Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold text-slate-900">
                      {activeJob.name}
                    </h2>
                    <span
                      className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${jobStatusBadgeMeta(activeJob.status).classes
                        }`}
                    >
                      {jobStatusBadgeMeta(activeJob.status).label}
                    </span>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700">
                      {humanProviderLabel(activeJob.provider)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Source file: <span className="text-slate-700">{activeJob.fileName}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(activeJob.stats.failedCount > 0 ||
                    activeJob.stats.needsReviewCount > 0) && (
                      <button
                        type="button"
                        onClick={() => onRetryFailed()}
                        disabled={retrying}
                        className="inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-50 transition min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Retry review / failed
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setChatOpen((o) => !o)}
                    aria-expanded={chatOpen}
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 transition min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-teal-600" aria-hidden="true" />
                    Ask about results
                  </button>
                  <button
                    type="button"
                    onClick={() => onExportCsv(activeJob, leads)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg bg-yellow-600 hover:bg-yellow-700 text-white transition min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 focus-visible:ring-offset-2"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Export CSV
                  </button>
                </div>
              </div>

              {activeJob.errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
                >
                  {formatFriendlyLeadError(activeJob.errorMessage)}
                </div>
              )}

              {activeJob.stats.totalLeads > activeJob.stats.processedCount &&
                activeJob.status !== "processing" && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      Some leads are still waiting to be scored. Scoring pauses if
                      you close this page—click Resume to continue from where you
                      left off.
                    </span>
                    <button
                      type="button"
                      onClick={() => onResumeJob(activeJob.id)}
                      disabled={retrying}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      {retrying ? "Scoring..." : "Resume unfinished"}
                    </button>
                  </div>
                )}

              {/* Progress */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 mb-1.5">
                  <span>
                    {activeJob.stats.processedCount} of{" "}
                    {activeJob.stats.totalLeads} leads scored
                    {processingInFlightCount > 0 && (
                      <span className="text-yellow-700 font-medium ml-1.5">
                        · {processingInFlightCount}{" "}
                        {processingInFlightCount === 1
                          ? "lead is being scored now"
                          : "leads are being scored now"}
                      </span>
                    )}
                  </span>
                  <span className="font-mono font-semibold text-slate-800">
                    {progressPct}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Lead scoring progress"
                  className="h-2.5 rounded-full bg-slate-100 overflow-hidden"
                >
                  <div
                    className="h-full bg-yellow-600 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* Stat Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {[
                  {
                    label: "High",
                    value: activeJob.stats.highCount,
                    color: "text-emerald-800",
                    bg: "border-emerald-200 bg-emerald-50/70",
                  },
                  {
                    label: "Medium",
                    value: activeJob.stats.mediumCount,
                    color: "text-amber-800",
                    bg: "border-amber-200 bg-amber-50/70",
                  },
                  {
                    label: "Low",
                    value: activeJob.stats.lowCount,
                    color: "text-slate-700",
                    bg: "border-slate-200 bg-slate-50",
                  },
                  {
                    label: "Needs Review",
                    value: activeJob.stats.needsReviewCount,
                    color: "text-rose-800",
                    bg: "border-rose-200 bg-rose-50/70",
                  },
                  {
                    label: "Duplicates",
                    value: activeJob.stats.duplicateCount,
                    color: "text-teal-800",
                    bg: "border-teal-200 bg-teal-50/70",
                  },
                  {
                    label: "Average Score",
                    value:
                      activeJob.stats.avgScore !== null
                        ? `${activeJob.stats.avgScore}`
                        : "—",
                    color: "text-yellow-800",
                    bg: "border-yellow-200 bg-yellow-50/70",
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className={`rounded-xl border p-3 text-center ${stat.bg}`}
                  >
                    <div className={`text-xl font-bold ${stat.color}`}>
                      {stat.value}
                    </div>
                    <div className="text-[11px] font-medium text-slate-600 mt-0.5">
                      {stat.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Optional Job Q&A */}
            {chatOpen && (
              <div className="rounded-2xl border border-yellow-200 bg-white p-4 sm:p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      Ask questions about this lead list
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Answers are based on this job&apos;s summary (up to 40 leads) and
                      are not saved after you leave.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setChatOpen(false)}
                    className="text-slate-500 hover:text-slate-900 p-1 rounded"
                    aria-label="Close Q&A panel"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="max-h-56 overflow-y-auto space-y-2 text-xs">
                  {chatMessages.length === 0 && (
                    <div className="text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200">
                      Example: &ldquo;Which leads need review and why?&rdquo; or
                      &ldquo;Summarize the top 3 leads.&rdquo;
                    </div>
                  )}
                  {chatMessages.map((m, i) => (
                    <div
                      key={i}
                      className={`rounded-xl p-3 whitespace-pre-wrap leading-relaxed ${m.role === "user"
                          ? "bg-yellow-600 text-white ml-8"
                          : "bg-slate-100 border border-slate-200 text-slate-800 mr-8"
                        }`}
                    >
                      {m.text}
                    </div>
                  ))}
                  {chatLoading && (
                    <div className="text-slate-600 flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-yellow-600" aria-hidden="true" />
                      Preparing answer...
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSendChat();
                  }}
                  className="flex gap-2"
                >
                  <label htmlFor="job-qa-input" className="sr-only">
                    Ask a question about these results
                  </label>
                  <input
                    id="job-qa-input"
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask a question about these scores..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                  />
                  <button
                    type="submit"
                    disabled={chatLoading || !chatInput.trim()}
                    aria-label="Send question"
                    className="px-4 py-2 rounded-lg bg-yellow-600 hover:bg-yellow-700 text-white disabled:opacity-50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                  </button>
                </form>
              </div>
            )}

            {/* Filter Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <label htmlFor="lead-search" className="sr-only">
                  Search leads
                </label>
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  id="lead-search"
                  type="text"
                  placeholder="Search name, company, role, or reason..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 min-h-[38px]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    ["all", "All"],
                    ["high", "High"],
                    ["medium", "Medium"],
                    ["low", "Low"],
                    ["needs_review", "Needs Review"],
                    ["failed", "Failed"],
                    ["duplicates", "Duplicates"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setPriorityFilter(val)}
                    aria-pressed={priorityFilter === val}
                    className={`px-3 py-1.5 rounded-lg border font-medium transition min-h-[34px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 ${priorityFilter === val
                        ? "border-yellow-600 bg-yellow-50 text-yellow-800"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                  >
                    {label}
                  </button>
                ))}

                <label htmlFor="lead-sort" className="sr-only">
                  Sort leads
                </label>
                <select
                  id="lead-sort"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(
                      e.target.value as "score_desc" | "score_asc" | "row"
                    )
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 min-h-[34px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
                >
                  <option value="score_desc">Score: High to Low</option>
                  <option value="score_asc">Score: Low to High</option>
                  <option value="row">Original Order</option>
                </select>
              </div>
            </div>

            {/* Results Table */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 text-[11px] uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">#</th>
                      <th className="px-4 py-3 font-semibold">Lead</th>
                      <th className="px-4 py-3 font-semibold w-28 text-center">
                        Score
                      </th>
                      <th className="px-4 py-3 font-semibold text-center">
                        Priority
                      </th>
                      <th className="px-4 py-3 font-semibold">
                        Reasoning &amp; Missing Info
                      </th>
                      <th className="px-4 py-3 font-semibold text-center">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLeads.map((lead) => {
                      const pMeta = priorityBadgeMeta(lead.priority);
                      const friendlyErr = formatFriendlyLeadError(
                        lead.errorMessage
                      );
                      return (
                        <tr
                          key={lead.id}
                          onClick={() => onSelectLead(lead)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSelectLead(lead);
                            }
                          }}
                          tabIndex={0}
                          className="hover:bg-yellow-50/40 cursor-pointer transition-colors focus-visible:outline-none focus-visible:bg-yellow-50/70"
                        >
                          <td className="px-4 py-3.5 text-slate-500 font-mono text-[11px]">
                            {lead.rowIndex}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-slate-900 flex flex-wrap items-center gap-1.5">
                              <span>
                                {lead.mappedData.name ||
                                  lead.originalData[
                                  activeJob.originalHeaders[0]
                                  ] ||
                                  "(Unnamed row)"}
                              </span>
                              {lead.isDuplicate && (
                                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                                  Duplicate of #{lead.duplicateOfRow}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              {lead.mappedData.title || "No job title"}
                              {lead.mappedData.company
                                ? ` · ${lead.mappedData.company}`
                                : ""}
                            </div>
                            {lead.mappedData.email && (
                              <div className="text-[11px] text-slate-500">
                                {lead.mappedData.email}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <div className="font-bold text-sm text-slate-900 font-mono">
                              {lead.finalScore !== null ? (
                                lead.finalScore
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </div>
                            <div className="h-1.5 w-16 mx-auto mt-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full ${scoreBarColor(
                                  lead.finalScore,
                                  thresholds
                                )}`}
                                style={{ width: `${lead.finalScore ?? 0}%` }}
                              />
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${pMeta.classes}`}
                            >
                              {lead.priority === "high" && (
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              )}
                              {lead.priority === "needs_review" && (
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              )}
                              {pMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 max-w-sm">
                            <p className="text-slate-700 line-clamp-2 leading-relaxed">
                              {friendlyErr ||
                                lead.explanation ||
                                (lead.status === "processing"
                                  ? "Scoring this lead now..."
                                  : "Waiting to be scored...")}
                            </p>
                            {lead.reviewReason && (
                              <div className="text-[11px] text-rose-700 mt-1 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{lead.reviewReason}</span>
                              </div>
                            )}
                            {lead.missingInformation.length > 0 && (
                              <div className="text-[11px] text-amber-800 mt-1">
                                Missing:{" "}
                                {lead.missingInformation
                                  .slice(0, 3)
                                  .join(", ")}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <span className="text-[11px] font-medium text-slate-700 capitalize">
                              {lead.status === "needs_review"
                                ? "Needs review"
                                : lead.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredLeads.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-slate-500"
                        >
                          No leads match your current search or filter. Try clearing
                          the filter to view all leads.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
