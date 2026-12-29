"use client";

import Image from 'next/image'
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Database, Info, ShieldCheck, Sparkles, X } from "lucide-react";
import {
  DEFAULT_BUSINESS_CONTEXT,
  DEFAULT_SCORING_CRITERIA,
} from "@/lib/demoData";
import {
  createLocalArchive,
  createLocalJob,
  deleteLocalJob,
  getLocalJob,
  getLocalLeads,
  getSavedSettings,
  importLocalArchive,
  listLocalJobs,
  recoverInterruptedJobs,
  saveLocalJob,
  saveLocalJobProgress,
  saveSettings,
} from "@/lib/browserStorage";
import type { ColumnMappingDetails } from "@/lib/columnMappingTypes";
import {
  DEFAULT_SCORING_CONCURRENCY,
  runConcurrentLeadJob,
  type ScoreLeadResultPayload,
} from "@/lib/concurrentJobRunner";
import { normalizeCriteriaWeights } from "@/lib/criterionWeights";
import { buildExportCsv } from "@/lib/exportCsv";
import { summarizeLeads, withUpdatedJob } from "@/lib/jobState";
import { applyMappingAndDetectDuplicates } from "@/lib/leadMapping";
import { DEFAULT_SCORING_RPM_LIMIT } from "@/lib/rateLimiter";
import { ColumnMappingSchema, CriteriaListSchema } from "@/lib/validation";
import CreateJobFlow from "@/components/lead-score/CreateJobFlow";
import JobsWorkspace, {
  type LeadFilterValue,
} from "@/components/lead-score/JobsWorkspace";
import LeadDetailModal from "@/components/lead-score/LeadDetailModal";
import {
  humanProviderLabel,
  type ParsedPreview,
  type SystemStatus,
} from "@/components/lead-score/types";
import type {
  ColumnMapping,
  JobRecord,
  LeadResultRecord,
  ScoringCriterion,
  ScoringMode,
} from "@/types/scoring";

export default function LeadScoreApp() {
  const [view, setView] = useState<"create" | "jobs">("create");
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);

  // Create Job State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ParsedPreview | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [jobName, setJobName] = useState("");
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({});
  const [mappingDetails, setMappingDetails] =
    useState<ColumnMappingDetails | null>(null);
  const [businessContext, setBusinessContext] = useState(
    DEFAULT_BUSINESS_CONTEXT
  );
  const [criteria, setCriteria] = useState<ScoringCriterion[]>(
    DEFAULT_SCORING_CRITERIA
  );
  const [scoringMode, setScoringMode] = useState<ScoringMode>("upload_only");
  const [researchDisclosureAccepted, setResearchDisclosureAccepted] =
    useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitWarning, setSubmitWarning] = useState<string | null>(null);
  const [settingsReady, setSettingsReady] = useState(false);

  // Jobs & Results State
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<JobRecord | null>(null);
  const [leads, setLeads] = useState<LeadResultRecord[]>([]);
  const [loadingJob, setLoadingJob] = useState(false);
  const [jobError, setJobError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);

  // Filters & Sorting
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<LeadFilterValue>("all");
  const [sortBy, setSortBy] = useState<"score_desc" | "score_asc" | "row">(
    "score_desc"
  );
  const [detailLead, setDetailLead] = useState<LeadResultRecord | null>(null);

  // Optional Job-Scoped Q&A
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<
    Array<{ role: "user" | "assistant"; text: string; provider?: string }>
  >([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const archiveInputRef = useRef<HTMLInputElement>(null);
  const runningJobsRef = useRef<Set<string>>(new Set());

  const totalRawWeight = useMemo(
    () => criteria.reduce((sum, c) => sum + (Number(c.weight) || 0), 0),
    [criteria]
  );

  const thresholds = systemStatus?.priorityThresholds ?? {
    high: 75,
    medium: 50,
  };

  const loadSystemStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/health");
      if (res.ok) {
        setSystemStatus((await res.json()) as SystemStatus);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      const savedJobs = await listLocalJobs();
      setJobs(savedJobs);
      setStorageError(null);
      return savedJobs;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error
          ? err.message
          : "Could not read saved jobs in this browser."
      );
      return [];
    }
  }, []);

  const loadJobDetail = useCallback(async (jobId: string, silent = false) => {
    if (!silent) setLoadingJob(true);
    setJobError(null);
    try {
      const [job, savedLeads] = await Promise.all([
        getLocalJob(jobId),
        getLocalLeads(jobId),
      ]);
      if (!job) throw new Error("This job is not saved in this browser.");
      const data = {
        ...job,
        stats: summarizeLeads(savedLeads),
      };
      setActiveJob(data);
      setLeads(savedLeads);
      setJobs((prev) => {
        const exists = prev.some((j) => j.id === data.id);
        if (!exists) return [data, ...prev];
        return prev.map((j) => (j.id === data.id ? data : j));
      });
    } catch (err: unknown) {
      setJobError(err instanceof Error ? err.message : "Failed to load job");
    } finally {
      if (!silent) setLoadingJob(false);
    }
  }, []);

  useEffect(() => {
    void loadSystemStatus();
    void (async () => {
      try {
        const settings = await getSavedSettings();
        if (settings) {
          setCriteria(settings.criteria);
          setBusinessContext(settings.businessContext);
          setScoringMode(settings.scoringMode);
          setResearchDisclosureAccepted(settings.researchDisclosureAccepted);
        }
        setJobs(await recoverInterruptedJobs());
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error
            ? err.message
            : "Could not initialize browser storage."
        );
      } finally {
        setSettingsReady(true);
      }
    })();
  }, [loadSystemStatus]);

  useEffect(() => {
    if (!settingsReady) return;
    const timer = setTimeout(() => {
      void saveSettings({
        criteria: criteria.map((criterion) => ({
          ...criterion,
          weight: Number.isFinite(criterion.weight) ? criterion.weight : 0,
        })),
        businessContext,
        scoringMode,
        researchDisclosureAccepted,
      }).catch((err: unknown) => {
        setStorageError(
          err instanceof Error
            ? err.message
            : "Could not save settings in this browser."
        );
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [
    settingsReady,
    criteria,
    businessContext,
    scoringMode,
    researchDisclosureAccepted,
  ]);

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setParseError(null);
    setSubmitError(null);
    setParsing(true);
    setSelectedFile(file);

    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/parse", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not parse uploaded file.");
      }
      const parsedPreview = data as ParsedPreview;
      setPreview(parsedPreview);
      setColumnMapping(parsedPreview.suggestedMapping || {});
      setMappingDetails(parsedPreview.mappingDetails ?? null);
      setJobName(file.name.replace(/\.(csv|xlsx)$/i, ""));
    } catch (err: unknown) {
      setSelectedFile(null);
      setPreview(null);
      setMappingDetails(null);
      setParseError(err instanceof Error ? err.message : "File parse error");
    } finally {
      setParsing(false);
    }
  };

  const handleLoadDemo = async () => {
    setParseError(null);
    setSubmitError(null);
    setParsing(true);
    setSelectedFile(null);

    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ useDemo: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not load sample leads.");
      }
      const parsedPreview = data as ParsedPreview;
      setPreview(parsedPreview);
      setColumnMapping(parsedPreview.suggestedMapping || {});
      setMappingDetails(parsedPreview.mappingDetails ?? null);
      setJobName("Fictional Sample Leads");
    } catch (err: unknown) {
      setParseError(
        err instanceof Error ? err.message : "Failed to load sample leads"
      );
    } finally {
      setParsing(false);
    }
  };

  const updateCriterion = (idx: number, patch: Partial<ScoringCriterion>) => {
    setCriteria((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, ...patch } : c))
    );
  };

  const addCriterion = () => {
    if (criteria.length >= 12) return;
    const id = `custom_${Date.now().toString(36)}`;
    setCriteria((prev) => [
      ...prev,
      {
        id,
        name: "Custom Criterion",
        description: "Describe what evidence should raise or lower this score.",
        weight: 10,
        required: true,
      },
    ]);
  };

  const removeCriterion = (idx: number) => {
    if (criteria.length <= 1) return;
    setCriteria((prev) => prev.filter((_, i) => i !== idx));
  };

  const activeJobIdRef = useRef<string | null>(null);
  activeJobIdRef.current = activeJobId;

  const publishJob = useCallback(
    (job: JobRecord, nextLeads: LeadResultRecord[]) => {
      setJobs((prev) => {
        const exists = prev.some((item) => item.id === job.id);
        return exists
          ? prev.map((item) => (item.id === job.id ? job : item))
          : [job, ...prev];
      });
      if (activeJobIdRef.current === job.id) {
        setActiveJob(job);
        setLeads(nextLeads);
      }
    },
    []
  );

  const runJob = useCallback(
    async (jobId: string, leadIds?: string[]) => {
      if (runningJobsRef.current.has(jobId)) return;
      runningJobsRef.current.add(jobId);
      setRetrying(true);
      setJobError(null);

      try {
        const storedJob = await getLocalJob(jobId);
        if (!storedJob) {
          throw new Error("This job is not saved in this browser.");
        }
        const storedLeads = await getLocalLeads(jobId);

        const concurrency =
          systemStatus?.limits.scoringConcurrency ??
          DEFAULT_SCORING_CONCURRENCY;
        const maxRequestsPerMinute =
          systemStatus?.limits.scoringRpmLimit ?? DEFAULT_SCORING_RPM_LIMIT;

        const { processedInRun } = await runConcurrentLeadJob({
          initialJob: storedJob,
          initialLeads: storedLeads,
          leadIds,
          concurrency,
          maxRequestsPerMinute,
          saveJob: saveLocalJob,
          saveProgress: saveLocalJobProgress,
          onUpdate: publishJob,
          scoreOneLead: async (lead, job) => {
            const response = await fetch("/api/score", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                leadId: lead.leadId,
                mappedData: lead.mappedData,
                originalData: lead.originalData,
                criteria: job.criteria,
                businessContext: job.businessContext,
                isDuplicate: lead.isDuplicate,
                duplicateOfRow: lead.duplicateOfRow ?? null,
                researchEnabled: job.researchEnabled,
                researchDisclosureAccepted: job.researchDisclosureAccepted,
                performResearch:
                  job.researchEnabled &&
                  lead.rowIndex <=
                  (systemStatus?.limits.maxWebResearchLeads ?? 0),
              }),
            });
            const data = (await response.json()) as {
              result?: ScoreLeadResultPayload;
              error?: string;
            };
            if (!response.ok || !data.result) {
              throw new Error(
                data.error || "The server could not score this lead."
              );
            }
            return data.result;
          },
        });

        if (processedInRun === 0) {
          setJobError("There are no unfinished leads left to score.");
          return;
        }

        setStorageError(null);
      } catch (error: unknown) {
        const message =
          error instanceof Error
            ? error.message
            : "Could not save progress in this browser.";
        setJobError(message);
        setStorageError(message);
      } finally {
        runningJobsRef.current.delete(jobId);
        setRetrying(runningJobsRef.current.size > 0);
      }
    },
    [
      publishJob,
      systemStatus?.limits.maxWebResearchLeads,
      systemStatus?.limits.scoringConcurrency,
      systemStatus?.limits.scoringRpmLimit,
    ]
  );

  const handleCreateJob = async () => {
    if (!preview) return;
    if (totalRawWeight <= 0) {
      setSubmitError("Total criterion weights must be greater than zero.");
      return;
    }
    const preparedCriteria = criteria.map((criterion) => ({
      ...criterion,
      weight: Math.max(0.1, Number(criterion.weight) || 0.1),
    }));
    const validatedCriteria = CriteriaListSchema.safeParse(preparedCriteria);
    if (!validatedCriteria.success) {
      setSubmitError(
        validatedCriteria.error.issues[0]?.message ||
        "Please check your scoring criteria."
      );
      return;
    }
    const validatedMapping = ColumnMappingSchema.safeParse(columnMapping);
    if (!validatedMapping.success) {
      setSubmitError("Column mapping is invalid.");
      return;
    }
    if (businessContext.trim().length > 2000) {
      setSubmitError("Business description must be 2,000 characters or fewer.");
      return;
    }
    if (jobName.trim().length > 120) {
      setSubmitError("Job name must be 120 characters or fewer.");
      return;
    }
    if (scoringMode === "web_research" && !researchDisclosureAccepted) {
      setSubmitError(
        "Please accept the web research data-sharing notice before continuing."
      );
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    setSubmitWarning(null);

    try {
      const mappedRows = applyMappingAndDetectDuplicates(
        preview.rows,
        columnMapping
      );
      const now = new Date().toISOString();
      const jobId = `job_${crypto.randomUUID()}`;
      const normalizedCriteria = normalizeCriteriaWeights(
        validatedCriteria.data
      );
      let effectiveScoringMode = scoringMode;
      if (
        scoringMode === "web_research" &&
        !systemStatus?.webResearchConfigured
      ) {
        effectiveScoringMode = "upload_only";
        setSubmitWarning(
          "Web research is not enabled on this server. Scoring will use your uploaded spreadsheet only."
        );
      }
      const provider = systemStatus?.activeProvider || "mock";
      const localJob: JobRecord = {
        id: jobId,
        name: jobName.trim() || `Lead List — ${preview.fileName}`,
        fileName: preview.fileName,
        status: "queued",
        scoringMode: effectiveScoringMode,
        provider,
        businessContext: businessContext.trim(),
        criteria: normalizedCriteria,
        columnMapping: validatedMapping.data,
        originalHeaders: preview.headers,
        researchEnabled: effectiveScoringMode === "web_research",
        researchDisclosureAccepted,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        stats: summarizeLeads([]),
      };
      const localLeads: LeadResultRecord[] = mappedRows.map((mapped) => ({
        id: `res_${crypto.randomUUID()}`,
        jobId,
        leadId: `lead_${mapped.rowIndex}_${crypto.randomUUID().slice(0, 8)}`,
        rowIndex: mapped.rowIndex,
        status: "pending",
        originalData: mapped.originalData,
        mappedData: mapped.mappedData,
        isDuplicate: mapped.isDuplicate,
        duplicateOfRow: mapped.duplicateOfRow,
        finalScore: null,
        priority: "needs_review",
        explanation: "",
        criterionEvaluations: [],
        userProvidedFacts: [],
        researchFindings: [],
        modelInferences: [],
        missingInformation: [],
        reviewReason: null,
        errorMessage: null,
        providerUsed: provider,
        attempts: 0,
        updatedAt: now,
      }));
      const populatedJob = {
        ...localJob,
        stats: summarizeLeads(localLeads),
      };
      await createLocalJob(populatedJob, localLeads);
      activeJobIdRef.current = jobId;
      setActiveJobId(jobId);
      publishJob(populatedJob, localLeads);
      setChatMessages([]);
      setView("jobs");
      setStorageError(null);
      void runJob(jobId);
    } catch (error: unknown) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Could not save this scoring job."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryFailed = async (leadIds?: string[]) => {
    if (!activeJobId) return;
    setRetrying(true);
    setJobError(null);
    try {
      const storedJob = await getLocalJob(activeJobId);
      if (!storedJob) {
        throw new Error("This job is not saved in this browser.");
      }
      const storedLeads = await getLocalLeads(activeJobId);
      const retryable = storedLeads.filter(
        (lead) =>
          (!leadIds || leadIds.includes(lead.leadId)) &&
          (lead.status === "failed" || lead.status === "needs_review")
      );
      if (retryable.length === 0) {
        setJobError("No failed or review leads are available to retry.");
        return;
      }
      let nextLeads = storedLeads;
      for (const lead of retryable) {
        const pendingLead = {
          ...lead,
          status: "pending" as const,
          errorMessage: null,
          reviewReason: null,
          updatedAt: new Date().toISOString(),
        };
        nextLeads = nextLeads.map((item) =>
          item.leadId === lead.leadId ? pendingLead : item
        );
        const nextJob = withUpdatedJob(storedJob, nextLeads, "queued", null);
        await saveLocalJobProgress(nextJob, pendingLead);
        publishJob(nextJob, nextLeads);
      }
      await runJob(
        activeJobId,
        retryable.map((lead) => lead.leadId)
      );
    } catch (error: unknown) {
      setJobError(error instanceof Error ? error.message : "Retry failed.");
    } finally {
      setRetrying(runningJobsRef.current.size > 0);
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    try {
      await deleteLocalJob(jobId);
      setJobs((prev) => prev.filter((job) => job.id !== jobId));
      if (activeJobId === jobId) {
        setActiveJobId(null);
        setActiveJob(null);
        setLeads([]);
        setDetailLead(null);
      }
      setStorageError(null);
    } catch (error: unknown) {
      setStorageError(
        error instanceof Error
          ? error.message
          : "Could not delete this job from browser storage."
      );
    }
  };

  const handleExportCsv = (job: JobRecord, jobLeads: LeadResultRecord[]) => {
    try {
      const csv = buildExportCsv(job, jobLeads);
      const safeBase = job.fileName
        .replace(/\.(csv|xlsx)$/i, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 60);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${safeBase || "leads"}_scored.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error: unknown) {
      setJobError(
        error instanceof Error ? error.message : "Could not export CSV file."
      );
    }
  };

  const handleExportArchive = async () => {
    try {
      const archive = await createLocalArchive();
      const blob = new Blob([JSON.stringify(archive, null, 2)], {
        type: "application/json;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `leadiq-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setStorageError(null);
    } catch (error: unknown) {
      setStorageError(
        error instanceof Error ? error.message : "Could not create backup."
      );
    }
  };

  const handleImportArchive = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const count = await importLocalArchive(JSON.parse(text));
      const importedSettings = await getSavedSettings();
      if (importedSettings) {
        setCriteria(importedSettings.criteria);
        setBusinessContext(importedSettings.businessContext);
        setScoringMode(importedSettings.scoringMode);
        setResearchDisclosureAccepted(
          importedSettings.researchDisclosureAccepted
        );
      }
      setJobs(await recoverInterruptedJobs());
      setStorageError(
        count === 0
          ? "The backup file contains no jobs."
          : `Restored ${count} job(s) into this browser.`
      );
    } catch (error: unknown) {
      setStorageError(
        error instanceof Error
          ? error.message
          : "Could not restore this backup file."
      );
    } finally {
      if (archiveInputRef.current) archiveInputRef.current.value = "";
    }
  };

  const handleSendChat = async () => {
    if (!activeJob || !chatInput.trim() || chatLoading) return;
    const msg = chatInput.trim();
    setChatMessages((prev) => [...prev, { role: "user", text: msg }]);
    setChatInput("");
    setChatLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          job: {
            name: activeJob.name,
            fileName: activeJob.fileName,
            status: activeJob.status,
            provider: activeJob.provider,
            businessContext: activeJob.businessContext,
            stats: activeJob.stats,
            criteria: activeJob.criteria,
          },
          leads: leads.slice(0, 40).map((lead) => ({
            rowIndex: lead.rowIndex,
            mappedData: {
              name: lead.mappedData.name,
              company: lead.mappedData.company,
              title: lead.mappedData.title,
            },
            status: lead.status,
            finalScore: lead.finalScore,
            priority: lead.priority,
            isDuplicate: lead.isDuplicate,
            explanation: lead.explanation,
            missingInformation: lead.missingInformation,
            reviewReason: lead.reviewReason,
          })),
          message: msg,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not get an answer.");
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", text: data.reply, provider: data.provider },
      ]);
    } catch (error: unknown) {
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Error: ${error instanceof Error ? error.message : "Request failed"
            }`,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads
      .filter((lead) => {
        if (priorityFilter === "duplicates") {
          if (!lead.isDuplicate) return false;
        } else if (priorityFilter === "failed") {
          if (lead.status !== "failed") return false;
        } else if (priorityFilter === "needs_review") {
          if (
            lead.status !== "needs_review" &&
            lead.priority !== "needs_review"
          ) {
            return false;
          }
        } else if (priorityFilter !== "all") {
          if (lead.priority !== priorityFilter) return false;
        }

        if (!q) return true;
        const haystack = [
          ...Object.values(lead.originalData),
          lead.explanation,
          lead.reviewReason || "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        if (sortBy === "score_desc") {
          return (b.finalScore ?? -1) - (a.finalScore ?? -1);
        }
        if (sortBy === "score_asc") {
          return (a.finalScore ?? 999) - (b.finalScore ?? 999);
        }
        return a.rowIndex - b.rowIndex;
      });
  }, [leads, search, priorityFilter, sortBy]);

  const processingInFlightCount = useMemo(
    () => leads.filter((lead) => lead.status === "processing").length,
    [leads]
  );

  const progressPct = activeJob
    ? activeJob.stats.totalLeads > 0
      ? Math.round(
        (activeJob.stats.processedCount / activeJob.stats.totalLeads) * 100
      )
      : 0
    : 0;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setView("create")}
            className="flex items-center gap-3 text-left group rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
          >
            <img
              src="/lead-iq-image.png"
              alt="LeadIQ"
              className="h-12 w-12 rounded-xl border border-yellow-200 object-cover shadow-sm"
            />
            <div>
              <h1 className="font-semibold text-base tracking-tight text-slate-900 leading-tight group-hover:text-yellow-700 transition-colors">
                LeadIQ
              </h1>
              <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                Clear lead scoring from CSV &amp; Excel
              </p>
            </div>
          </button>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200"
          >
            <button
              type="button"
              onClick={() => setView("create")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition min-h-[34px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 ${view === "create"
                ? "bg-white text-yellow-700 shadow-xs border border-slate-200"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              Score Leads
            </button>
            <button
              type="button"
              onClick={() => {
                setView("jobs");
                void loadJobs();
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 min-h-[34px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600 ${view === "jobs"
                ? "bg-white text-yellow-700 shadow-xs border border-slate-200"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Saved Jobs</span>
              {jobs.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-yellow-100 text-yellow-800 font-semibold">
                  {jobs.length}
                </span>
              )}
            </button>
          </nav>

          <div className="hidden sm:flex items-center">
            {systemStatus && (
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border ${systemStatus.activeProvider === "gemini"
                  ? "bg-teal-50 border-teal-200 text-teal-800"
                  : "bg-slate-100 border-slate-200 text-slate-700"
                  }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${systemStatus.activeProvider === "gemini"
                    ? "bg-teal-600"
                    : "bg-slate-500"
                    }`}
                />
                {humanProviderLabel(systemStatus.activeProvider)}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {storageError && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 flex items-start justify-between gap-3"
          >
            <span>{storageError}</span>
            <button
              type="button"
              onClick={() => setStorageError(null)}
              className="text-amber-700 hover:text-amber-950 p-1 rounded"
              aria-label="Dismiss notice"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="mb-6 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 flex items-start gap-2.5 shadow-2xs">
          <Info
            className="w-4 h-4 text-yellow-600 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            <strong className="text-slate-900">Saved in this browser.</strong>{" "}
            Your lead lists, settings, and scores stay in this browser and do not
            sync automatically across devices. Scoring stops if you close this
            page, and unfinished leads can be resumed when you return. Scores show
            how well a lead matches your criteria—they do not guarantee a sale or
            predict an exact chance of conversion.
          </p>
        </div>

        {view === "create" ? (
          <CreateJobFlow
            systemStatus={systemStatus}
            fileInputRef={fileInputRef}
            selectedFile={selectedFile}
            preview={preview}
            parsing={parsing}
            parseError={parseError}
            jobName={jobName}
            setJobName={setJobName}
            columnMapping={columnMapping}
            setColumnMapping={setColumnMapping}
            mappingDetails={mappingDetails}
            setMappingDetails={setMappingDetails}
            businessContext={businessContext}
            setBusinessContext={setBusinessContext}
            criteria={criteria}
            totalRawWeight={totalRawWeight}
            updateCriterion={updateCriterion}
            addCriterion={addCriterion}
            removeCriterion={removeCriterion}
            scoringMode={scoringMode}
            setScoringMode={setScoringMode}
            researchDisclosureAccepted={researchDisclosureAccepted}
            setResearchDisclosureAccepted={setResearchDisclosureAccepted}
            submitting={submitting}
            settingsReady={settingsReady}
            submitError={submitError}
            thresholds={thresholds}
            onFileChange={(file) => void handleFileChange(file)}
            onLoadDemo={() => void handleLoadDemo()}
            onCreateJob={() => void handleCreateJob()}
          />
        ) : (
          <JobsWorkspace
            jobs={jobs}
            activeJobId={activeJobId}
            activeJob={activeJob}
            leads={leads}
            filteredLeads={filteredLeads}
            loadingJob={loadingJob}
            retrying={retrying}
            processingInFlightCount={processingInFlightCount}
            progressPct={progressPct}
            thresholds={thresholds}
            submitWarning={submitWarning}
            setSubmitWarning={setSubmitWarning}
            jobError={jobError}
            search={search}
            setSearch={setSearch}
            priorityFilter={priorityFilter}
            setPriorityFilter={setPriorityFilter}
            sortBy={sortBy}
            setSortBy={setSortBy}
            chatOpen={chatOpen}
            setChatOpen={setChatOpen}
            chatMessages={chatMessages}
            chatInput={chatInput}
            setChatInput={setChatInput}
            chatLoading={chatLoading}
            archiveInputRef={archiveInputRef}
            onGoToCreate={() => setView("create")}
            onRefreshJobs={() => void loadJobs()}
            onSelectJob={(jobId) => {
              setActiveJobId(jobId);
              setChatMessages([]);
              void loadJobDetail(jobId);
            }}
            onDeleteJob={(jobId) => void handleDeleteJob(jobId)}
            onResumeJob={(jobId) => void runJob(jobId)}
            onRetryFailed={(ids) => void handleRetryFailed(ids)}
            onExportCsv={handleExportCsv}
            onExportArchive={() => void handleExportArchive()}
            onImportArchive={(file) => void handleImportArchive(file)}
            onSendChat={() => void handleSendChat()}
            onSelectLead={(lead) => setDetailLead(lead)}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            LeadIQ — scores reflect your criteria and available evidence, not
            guaranteed conversion outcomes.
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-600" aria-hidden="true" />
            Saved in this browser · Export CSV or JSON backup anytime
          </span>
        </div>
      </footer>

      {detailLead && (
        <LeadDetailModal
          lead={detailLead}
          retrying={retrying}
          onClose={() => setDetailLead(null)}
          onRetryLead={(leadId) => {
            void handleRetryFailed([leadId]);
            setDetailLead(null);
          }}
        />
      )}
    </div>
  );
}
