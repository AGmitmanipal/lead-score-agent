"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  HelpCircle,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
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
import { normalizeCriteriaWeights } from "@/lib/criterionWeights";
import {
  applyUserMappingEdit,
  type ColumnMappingDetails,
  type FieldMappingSuggestion,
} from "@/lib/columnMappingTypes";
import { buildExportCsv } from "@/lib/exportCsv";
import { getJobStatusForLeads, summarizeLeads, withUpdatedJob } from "@/lib/jobState";
import { applyMappingAndDetectDuplicates } from "@/lib/leadMapping";
import { ColumnMappingSchema, CriteriaListSchema } from "@/lib/validation";
import type {
  ColumnMapping,
  JobRecord,
  LeadResultRecord,
  PriorityLevel,
  ScoringCriterion,
  ScoringMode,
  ScoringProvider,
} from "@/types/scoring";

interface SystemStatus {
  activeProvider: ScoringProvider;
  requestedProvider: string;
  geminiConfigured: boolean;
  geminiModel: string;
  webResearchConfigured: boolean;
  priorityThresholds: {
    high: number;
    medium: number;
  };
  limits: {
    maxUploadSizeMb: number;
    maxLeadsPerJob: number;
    maxWebResearchLeads: number;
  };
}

interface ParsedPreview {
  fileName: string;
  fileType: "csv" | "xlsx";
  headers: string[];
  rowCount: number;
  previewRows: Array<Record<string, string>>;
  rows: Array<Record<string, string>>;
  suggestedMapping: ColumnMapping;
  mappingDetails?: ColumnMappingDetails;
  mappingProvider?: "gemini" | "rule_based";
  mappingFallbackReason?: string | null;
  isDemo: boolean;
}

const MAPPING_FIELDS: Array<{
  key: keyof ColumnMapping;
  label: string;
  hint: string;
}> = [
    { key: "name", label: "Contact Name", hint: "Full name" },
    { key: "email", label: "Email", hint: "Used for deduplication" },
    { key: "company", label: "Company", hint: "Organization name" },
    { key: "title", label: "Job Title", hint: "Role or seniority" },
    { key: "industry", label: "Industry", hint: "Sector or vertical" },
    { key: "companySize", label: "Company Size", hint: "Employee count" },
    { key: "website", label: "Website", hint: "Domain or URL" },
    { key: "notes", label: "Notes / Context", hint: "Inquiry or message" },
  ];

function priorityBadgeClasses(priority: PriorityLevel) {
  switch (priority) {
    case "high":
      return "bg-emerald-500/12 text-emerald-300 border-emerald-500/25";
    case "medium":
      return "bg-amber-500/12 text-amber-300 border-amber-500/25";
    case "low":
      return "bg-slate-500/15 text-slate-300 border-slate-500/25";
    default:
      return "bg-rose-500/12 text-rose-300 border-rose-500/25";
  }
}

function scoreBarColor(score: number | null, thresholds = { high: 75, medium: 50 }) {
  if (score === null) return "bg-rose-500/50";
  if (score >= thresholds.high) return "bg-emerald-400";
  if (score >= thresholds.medium) return "bg-amber-400";
  return "bg-slate-400";
}

function jobStatusClasses(status: JobRecord["status"]) {
  switch (status) {
    case "completed":
      return "bg-emerald-500/12 text-emerald-300 border-emerald-500/25";
    case "partially_completed":
      return "bg-amber-500/12 text-amber-300 border-amber-500/25";
    case "failed":
      return "bg-rose-500/12 text-rose-300 border-rose-500/25";
    case "processing":
      return "bg-indigo-500/15 text-indigo-300 border-indigo-500/30";
    default:
      return "bg-slate-500/15 text-slate-300 border-slate-500/25";
  }
}

function providerLabel(provider: ScoringProvider): string {
  return provider === "gemini" ? "Gemini API" : "Mock Mode";
}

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
  const [businessContext, setBusinessContext] = useState(DEFAULT_BUSINESS_CONTEXT);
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
  const [priorityFilter, setPriorityFilter] = useState<
    "all" | "high" | "medium" | "low" | "needs_review" | "failed" | "duplicates"
  >("all");
  const [sortBy, setSortBy] = useState<"score_desc" | "score_asc" | "row">(
    "score_desc"
  );
  const [detailLead, setDetailLead] = useState<LeadResultRecord | null>(null);

  // Optional Job-Scoped Chat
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
        err instanceof Error ? err.message : "Could not read browser storage."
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
      if (!job) throw new Error("This job is not present in this browser.");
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
          err instanceof Error ? err.message : "Could not initialize browser storage."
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
          err instanceof Error ? err.message : "Could not save settings in this browser."
        );
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [settingsReady, criteria, businessContext, scoringMode, researchDisclosureAccepted]);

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
        throw new Error(data.error || "Could not load demo dataset.");
      }
      const parsedPreview = data as ParsedPreview;
      setPreview(parsedPreview);
      setColumnMapping(parsedPreview.suggestedMapping || {});
      setMappingDetails(parsedPreview.mappingDetails ?? null);
      setJobName("Fictional Demo Leads");
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : "Failed to load demo");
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

  const publishJob = useCallback((job: JobRecord, nextLeads: LeadResultRecord[]) => {
    setActiveJob(job);
    setLeads(nextLeads);
    setJobs((prev) => {
      const exists = prev.some((savedJob) => savedJob.id === job.id);
      return exists
        ? prev.map((savedJob) => (savedJob.id === job.id ? job : savedJob))
        : [job, ...prev];
    });
  }, []);

  const runJob = useCallback(async (jobId: string, leadIds?: string[]) => {
    if (runningJobsRef.current.has(jobId)) return;
    runningJobsRef.current.add(jobId);
    setRetrying(true);
    setJobError(null);

    try {
      const storedJob = await getLocalJob(jobId);
      if (!storedJob) throw new Error("This job is not present in this browser.");
      let storedLeads = await getLocalLeads(jobId);
      const selected = storedLeads.filter((lead) =>
        leadIds
          ? leadIds.includes(lead.leadId) && lead.status === "pending"
          : lead.status === "pending"
      );
      if (selected.length === 0) {
        setJobError("There are no unfinished leads to score.");
        return;
      }

      let job = withUpdatedJob(storedJob, storedLeads, "processing", null);
      await saveLocalJob(job);
      publishJob(job, storedLeads);

      for (const lead of selected) {
        const processingLead: LeadResultRecord = {
          ...lead,
          status: "processing",
          attempts: lead.attempts + 1,
          errorMessage: null,
          updatedAt: new Date().toISOString(),
        };
        storedLeads = storedLeads.map((item) =>
          item.leadId === lead.leadId ? processingLead : item
        );
        job = withUpdatedJob(job, storedLeads, "processing", null);
        await saveLocalJobProgress(job, processingLead);
        publishJob(job, storedLeads);

        let updatedLead: LeadResultRecord;
        try {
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
                lead.rowIndex <= (systemStatus?.limits.maxWebResearchLeads ?? 0),
            }),
          });
          const data = (await response.json()) as {
            result?: Pick<
              LeadResultRecord,
              | "status"
              | "finalScore"
              | "priority"
              | "explanation"
              | "criterionEvaluations"
              | "userProvidedFacts"
              | "researchFindings"
              | "modelInferences"
              | "missingInformation"
              | "reviewReason"
              | "providerUsed"
            >;
            error?: string;
          };
          if (!response.ok || !data.result) {
            throw new Error(data.error || "The scoring server rejected this lead.");
          }
          updatedLead = {
            ...processingLead,
            ...data.result,
            updatedAt: new Date().toISOString(),
          };
          job = { ...job, provider: updatedLead.providerUsed };
        } catch (error: unknown) {
          updatedLead = {
            ...processingLead,
            status: "failed",
            finalScore: null,
            priority: "needs_review",
            explanation: "Lead scoring failed due to a processing error.",
            criterionEvaluations: [],
            userProvidedFacts: [],
            researchFindings: [],
            modelInferences: [],
            missingInformation: [],
            reviewReason: "Processing failed — retry this row.",
            errorMessage:
              error instanceof Error ? error.message : "Lead scoring failed.",
            updatedAt: new Date().toISOString(),
          };
        }

        storedLeads = storedLeads.map((item) =>
          item.leadId === updatedLead.leadId ? updatedLead : item
        );
        job = withUpdatedJob(job, storedLeads, "processing", null);
        await saveLocalJobProgress(job, updatedLead);
        publishJob(job, storedLeads);
      }

      const finalStatus = getJobStatusForLeads(storedLeads);
      const hasPending = storedLeads.some(
        (lead) => lead.status === "pending" || lead.status === "processing"
      );
      const finalError = hasPending
        ? "Some leads are unfinished. Resume scoring to continue."
        : storedLeads.some((lead) => lead.status === "failed")
          ? "One or more leads failed. Their completed results are saved; retry failed leads."
          : null;
      job = withUpdatedJob(job, storedLeads, finalStatus, finalError);
      await saveLocalJob(job);
      publishJob(job, storedLeads);
      setStorageError(null);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Could not save job progress.";
      setJobError(message);
      setStorageError(message);
    } finally {
      runningJobsRef.current.delete(jobId);
      setRetrying(runningJobsRef.current.size > 0);
    }
  }, [publishJob, systemStatus?.limits.maxWebResearchLeads]);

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
      setSubmitError(validatedCriteria.error.issues[0]?.message || "Invalid scoring criteria.");
      return;
    }
    const validatedMapping = ColumnMappingSchema.safeParse(columnMapping);
    if (!validatedMapping.success) {
      setSubmitError("Column mapping is invalid.");
      return;
    }
    if (businessContext.trim().length > 2000) {
      setSubmitError("Business context must be 2,000 characters or fewer.");
      return;
    }
    if (jobName.trim().length > 120) {
      setSubmitError("Job name must be 120 characters or fewer.");
      return;
    }
    if (scoringMode === "web_research" && !researchDisclosureAccepted) {
      setSubmitError("Please accept the external data-sharing disclosure to use web research.");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    setSubmitWarning(null);

    try {
      const mappedRows = applyMappingAndDetectDuplicates(preview.rows, columnMapping);
      const now = new Date().toISOString();
      const jobId = `job_${crypto.randomUUID()}`;
      const normalizedCriteria = normalizeCriteriaWeights(validatedCriteria.data);
      let effectiveScoringMode = scoringMode;
      if (scoringMode === "web_research" && !systemStatus?.webResearchConfigured) {
        effectiveScoringMode = "upload_only";
        setSubmitWarning(
          "Web research is not configured on the server. This job will use uploaded data only."
        );
      }
      const provider = systemStatus?.activeProvider || "mock";
      const localJob: JobRecord = {
        id: jobId,
        name: jobName.trim() || `Lead Score — ${preview.fileName}`,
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
      publishJob(populatedJob, localLeads);
      setActiveJobId(jobId);
      setChatMessages([]);
      setView("jobs");
      setStorageError(null);
      void runJob(jobId);
    } catch (error: unknown) {
      setSubmitError(
        error instanceof Error ? error.message : "Could not save the scoring job."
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
      if (!storedJob) throw new Error("This job is not present in this browser.");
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
      await runJob(activeJobId, retryable.map((lead) => lead.leadId));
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
    } catch (error: unknown) {
      setStorageError(
        error instanceof Error ? error.message : "Could not delete the saved job."
      );
    }
  };

  const handleExportCsv = (job: JobRecord, jobLeads: LeadResultRecord[]) => {
    const csv = buildExportCsv(job, jobLeads);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    const safeBase = job.fileName
      .replace(/\.(csv|xlsx)$/i, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .slice(0, 60);
    link.download = `${safeBase || "leads"}_scored.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportArchive = async () => {
    try {
      const archive = await createLocalArchive();
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(archive, null, 2)], { type: "application/json" })
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "lead-score-browser-backup.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStorageError(null);
    } catch (error: unknown) {
      setStorageError(
        error instanceof Error ? error.message : "Could not export browser data."
      );
    }
  };

  const handleImportArchive = async (file: File | undefined) => {
    if (!file) return;
    try {
      const count = await importLocalArchive(JSON.parse(await file.text()) as unknown);
      const importedSettings = await getSavedSettings();
      if (importedSettings) {
        setCriteria(importedSettings.criteria);
        setBusinessContext(importedSettings.businessContext);
        setScoringMode(importedSettings.scoringMode);
        setResearchDisclosureAccepted(importedSettings.researchDisclosureAccepted);
      }
      setJobs(await recoverInterruptedJobs());
      setStorageError(
        count === 0
          ? "The backup contains no jobs."
          : `Imported ${count} job(s) into this browser. Existing jobs with matching IDs were replaced.`
      );
    } catch (error: unknown) {
      setStorageError(
        error instanceof Error ? error.message : "Could not import this backup."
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
      if (!res.ok) throw new Error(data.error || "Chat request failed.");
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", text: data.reply, provider: data.provider },
      ]);
    } catch (error: unknown) {
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Error: ${error instanceof Error ? error.message : "Request failed"}`,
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
          if (lead.status !== "needs_review" && lead.priority !== "needs_review")
            return false;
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

  const progressPct = activeJob
    ? activeJob.stats.totalLeads > 0
      ? Math.round(
        (activeJob.stats.processedCount / activeJob.stats.totalLeads) * 100
      )
      : 0
    : 0;

  return (
    <div className="min-h-screen flex flex-col text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#090c15]/85 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setView("create")}
            className="flex items-center gap-3 text-left group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/20 ring-1 ring-white/20">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <h1 className="font-semibold text-[15px] tracking-tight text-white leading-tight group-hover:text-indigo-200 transition-colors">
                Lead Scoring Agent
              </h1>
              <p className="text-[11px] text-slate-400 leading-tight mt-0.5">
                Explainable prioritization from CSV &amp; Excel
              </p>
            </div>
          </button>

          <nav className="flex items-center gap-1.5 bg-white/[0.04] p-1 rounded-xl border border-white/[0.07]">
            <button
              onClick={() => setView("create")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${view === "create"
                ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
                }`}
            >
              New Job
            </button>
            <button
              onClick={() => {
                setView("jobs");
                void loadJobs();
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${view === "jobs"
                ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
                }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>Jobs</span>
              {jobs.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/15 text-white">
                  {jobs.length}
                </span>
              )}
            </button>
          </nav>

          <div className="hidden sm:flex items-center gap-2">
            {systemStatus && (
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-full border ${systemStatus.activeProvider === "gemini"
                  ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                  : "bg-amber-500/10 border-amber-500/25 text-amber-200"
                  }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${systemStatus.activeProvider === "gemini"
                    ? "bg-emerald-400"
                    : "bg-amber-400"
                    }`}
                />
                {providerLabel(systemStatus.activeProvider)}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {storageError && (
          <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-100 flex items-start justify-between gap-3">
            <span>{storageError}</span>
            <button
              type="button"
              onClick={() => setStorageError(null)}
              className="text-amber-100/70 hover:text-white"
              aria-label="Dismiss browser storage message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div className="mb-5 rounded-xl border border-sky-500/20 bg-sky-500/[0.06] p-4 text-xs text-sky-100/90 leading-relaxed">
          <strong className="text-sky-100">Stored in this browser only.</strong>{" "}
          Jobs, leads, settings, and results use this browser&apos;s IndexedDB. They do
          not sync to another device or browser and can be deleted if browser storage
          is cleared. Export your results or backup before clearing it. Scoring runs
          only while this page is open; closing the page pauses unfinished leads,
          while results already saved remain here. Scoring sends one lead at a time to
          this app&apos;s server; with Gemini enabled, the server forwards lead data and
          criteria to Google. API keys remain server-side.
        </div>
        {view === "create" ? (
          <div className="space-y-6">
            {/* Clean Hero */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-2">
              <div className="max-w-2xl">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                  Score leads with clear, inspectable reasoning
                </h2>
                <p className="text-sm text-slate-400 mt-2 leading-relaxed">
                  Upload a spreadsheet, map your columns, and customize weights. Every
                  score is calculated deterministically from criterion-level evidence —
                  never a black box.
                </p>
              </div>

              {/* Compact Step Indicator */}
              <div className="flex items-center gap-2 text-[11px] text-slate-400 shrink-0">
                <span
                  className={`px-2.5 py-1 rounded-full border ${!preview
                    ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-200"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    }`}
                >
                  1. Upload
                </span>
                <ArrowRight className="w-3 h-3 text-slate-600" />
                <span
                  className={`px-2.5 py-1 rounded-full border ${preview
                    ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-200"
                    : "border-white/10 bg-white/[0.03]"
                    }`}
                >
                  2. Map
                </span>
                <ArrowRight className="w-3 h-3 text-slate-600" />
                <span
                  className={`px-2.5 py-1 rounded-full border ${preview
                    ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-200"
                    : "border-white/10 bg-white/[0.03]"
                    }`}
                >
                  3. Score
                </span>
              </div>
            </div>

            {/* Step 1: Upload or Demo */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#0f1320]/90 p-5 sm:p-6 shadow-xl shadow-black/20">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Step 1 — Add your lead list
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Supports <code className="text-slate-200">.csv</code> and{" "}
                    <code className="text-slate-200">.xlsx</code> up to{" "}
                    {systemStatus?.limits.maxUploadSizeMb ?? 5} MB and{" "}
                    {systemStatus?.limits.maxLeadsPerJob ?? 500} rows.
                  </p>
                </div>
                <a
                  href="/demo-leads.csv"
                  download="demo-leads.csv"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300 hover:text-indigo-200 border border-indigo-500/25 bg-indigo-500/10 hover:bg-indigo-500/15 px-3 py-1.5 rounded-lg transition shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download sample CSV
                </a>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={parsing}
                  className="group rounded-xl border border-dashed border-white/15 hover:border-indigo-400/70 bg-white/[0.02] hover:bg-indigo-500/[0.06] p-6 text-left transition-all flex items-start gap-4"
                >
                  <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center text-indigo-300 group-hover:scale-105 transition-transform shrink-0">
                    <UploadCloud className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-white">
                      {selectedFile
                        ? selectedFile.name
                        : "Upload CSV or Excel file"}
                    </div>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      Headers are detected automatically and your original columns are
                      preserved in the exported results.
                    </p>
                  </div>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e.target.files?.[0])}
                />

                <button
                  type="button"
                  onClick={() => void handleLoadDemo()}
                  disabled={parsing}
                  className="group rounded-xl border border-white/[0.09] hover:border-emerald-400/50 bg-white/[0.02] hover:bg-emerald-500/[0.05] p-6 text-left transition-all flex items-start gap-4"
                >
                  <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-300 group-hover:scale-105 transition-transform shrink-0">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-white">
                      Try fictional demo data (10 rows)
                    </div>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      Preloaded with strong fits, weak fits, a duplicate email, and a
                      sparse row missing details.
                    </p>
                  </div>
                </button>
              </div>

              {parsing && (
                <div className="mt-4 text-xs text-indigo-300 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Reading spreadsheet and detecting columns...
                </div>
              )}

              {parseError && (
                <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}
            </section>

            {/* Step 2: Column Mapping */}
            {preview && (
              <section className="rounded-2xl border border-white/[0.08] bg-[#0f1320]/90 p-5 sm:p-6 shadow-xl shadow-black/20 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-white">
                        Step 2 — Confirm column mapping
                      </h3>
                      {preview.mappingProvider === "gemini" ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border border-indigo-500/30 bg-indigo-500/15 text-indigo-200">
                          <Sparkles className="w-3 h-3" />
                          AI-assisted (headers only)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border border-white/10 bg-white/[0.04] text-slate-300">
                          Rule-based mapping
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Detected{" "}
                      <strong className="text-slate-200">{preview.rowCount}</strong>{" "}
                      row(s) and{" "}
                      <strong className="text-slate-200">
                        {preview.headers.length}
                      </strong>{" "}
                      column(s) in{" "}
                      <code className="text-slate-200">{preview.fileName}</code>.
                      Review every suggestion before scoring starts.
                      {preview.mappingProvider === "gemini" && (
                        <span className="block text-[11px] text-slate-500 mt-0.5">
                          Privacy: only column header names were sent to Gemini — never lead rows, names, or emails.
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-slate-400" htmlFor="job-name">
                      Job name
                    </label>
                    <input
                      id="job-name"
                      type="text"
                      value={jobName}
                      onChange={(e) => setJobName(e.target.value)}
                      className="rounded-lg border border-white/10 bg-[#080b13] px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none w-56"
                    />
                  </div>
                </div>

                {preview.mappingFallbackReason && (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{preview.mappingFallbackReason}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {MAPPING_FIELDS.map((field) => {
                    const detail: FieldMappingSuggestion | undefined =
                      mappingDetails?.[field.key];
                    const selectedValue = columnMapping[field.key] || "";
                    const isUncertain = Boolean(detail?.uncertain);
                    const badgeLabel =
                      detail?.source === "ai"
                        ? isUncertain
                          ? "AI · Review"
                          : "AI"
                        : detail?.source === "manual"
                          ? "Manual"
                          : detail?.source === "rule_based"
                            ? "Rule-based"
                            : isUncertain
                              ? "Review"
                              : "Unmapped";
                    const badgeClass =
                      detail?.source === "ai"
                        ? isUncertain
                          ? "border-amber-500/35 bg-amber-500/15 text-amber-200"
                          : "border-indigo-500/35 bg-indigo-500/15 text-indigo-200"
                        : detail?.source === "manual"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : detail?.source === "rule_based"
                            ? "border-white/10 bg-white/[0.04] text-slate-300"
                            : isUncertain
                              ? "border-amber-500/35 bg-amber-500/15 text-amber-200"
                              : "border-white/[0.07] bg-transparent text-slate-500";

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
                        className={`rounded-xl border p-3 ${
                          isUncertain
                            ? "border-amber-500/30 bg-amber-500/[0.04]"
                            : "border-white/[0.07] bg-white/[0.02]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <label className="block text-xs font-medium text-slate-200">
                            {field.label}
                          </label>
                          <span
                            className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full border shrink-0 ${badgeClass}`}
                            title={detail?.reason || ""}
                          >
                            {badgeLabel}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 mb-2">
                          {field.hint}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={selectedValue}
                            onChange={(e) => handleSelectChange(e.target.value)}
                            className="w-full rounded-lg border border-white/10 bg-[#080b13] px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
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
                              className="p-1.5 rounded-lg border border-white/10 text-slate-400 hover:text-white hover:bg-white/5 shrink-0"
                              title={`Clear ${field.label} mapping`}
                              aria-label={`Clear ${field.label} mapping`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        {detail?.reason &&
                          (detail.source === "ai" || isUncertain) && (
                            <p
                              className={`text-[10px] mt-1.5 leading-snug ${
                                isUncertain ? "text-amber-200/90" : "text-slate-400"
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
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-2">
                    Preview (first {preview.previewRows.length} rows)
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-white/[0.03] text-slate-300">
                        <tr>
                          {preview.headers.map((h) => (
                            <th
                              key={h}
                              className="px-3 py-2.5 font-medium whitespace-nowrap"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05] text-slate-400">
                        {preview.previewRows.map((row, i) => (
                          <tr key={i} className="hover:bg-white/[0.02]">
                            {preview.headers.map((h) => (
                              <td
                                key={h}
                                className="px-3 py-2 max-w-[200px] truncate"
                                title={row[h] || ""}
                              >
                                {row[h] || (
                                  <span className="text-slate-600 italic">empty</span>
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
              <section className="rounded-2xl border border-white/[0.08] bg-[#0f1320]/90 p-5 sm:p-6 shadow-xl shadow-black/20 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-indigo-400" />
                      Step 3 — Define criteria, weights &amp; run
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Weights are normalized automatically to 100%. Priority bands:
                      High ≥ {thresholds.high}, Medium {thresholds.medium}–
                      {thresholds.high - 1}, Low &lt; {thresholds.medium}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addCriterion}
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add criterion
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1.5">
                    Business context
                  </label>
                  <textarea
                    rows={2}
                    value={businessContext}
                    onChange={(e) => setBusinessContext(e.target.value)}
                    placeholder="Describe your ideal customer profile and what makes a lead valuable..."
                    className="w-full rounded-xl border border-white/10 bg-[#080b13] px-3.5 py-2.5 text-xs text-slate-100 leading-relaxed focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {/* Weight Distribution Bar */}
                {totalRawWeight > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Weight distribution</span>
                      <span>Normalized to 100%</span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden flex bg-white/[0.05] gap-0.5">
                      {criteria.map((c, idx) => {
                        const pct = ((Number(c.weight) || 0) / totalRawWeight) * 100;
                        const colors = [
                          "bg-indigo-500",
                          "bg-violet-500",
                          "bg-sky-500",
                          "bg-emerald-500",
                          "bg-amber-500",
                          "bg-rose-500",
                        ];
                        return (
                          <div
                            key={c.id}
                            className={`${colors[idx % colors.length]} transition-all`}
                            style={{ width: `${pct}%` }}
                            title={`${c.name}: ${Math.round(pct * 10) / 10}%`}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {criteria.map((c, idx) => {
                    const normalizedPct =
                      totalRawWeight > 0
                        ? Math.round(
                          ((Number(c.weight) || 0) / totalRawWeight) * 1000
                        ) / 10
                        : 0;
                    return (
                      <div
                        key={c.id}
                        className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 items-start"
                      >
                        <div className="md:col-span-3">
                          <label className="text-[10px] text-slate-500 block mb-1">
                            Criterion name
                          </label>
                          <input
                            type="text"
                            value={c.name}
                            onChange={(e) =>
                              updateCriterion(idx, { name: e.target.value })
                            }
                            className="w-full rounded-lg border border-white/10 bg-[#080b13] px-2.5 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                        <div className="md:col-span-5">
                          <label className="text-[10px] text-slate-500 block mb-1">
                            Evidence to look for
                          </label>
                          <input
                            type="text"
                            value={c.description}
                            onChange={(e) =>
                              updateCriterion(idx, { description: e.target.value })
                            }
                            className="w-full rounded-lg border border-white/10 bg-[#080b13] px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="text-[10px] text-slate-500 block mb-1">
                            Weight ({normalizedPct}%)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            value={c.weight}
                            onChange={(e) =>
                              updateCriterion(idx, {
                                weight: Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-white/10 bg-[#080b13] px-2.5 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                        <div className="md:col-span-2 flex items-center justify-between md:justify-end gap-3 pt-5">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={c.required !== false}
                              onChange={(e) =>
                                updateCriterion(idx, { required: e.target.checked })
                              }
                            />
                            Required
                          </label>
                          <button
                            type="button"
                            onClick={() => removeCriterion(idx)}
                            disabled={criteria.length <= 1}
                            className="p-1 text-slate-500 hover:text-rose-400 disabled:opacity-30 transition"
                            title="Remove criterion"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Research mode */}
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 space-y-3">
                  <div className="text-xs font-medium text-slate-200 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-indigo-400" />
                    Data source
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label
                      className={`rounded-xl border p-3.5 cursor-pointer transition ${scoringMode === "upload_only"
                        ? "border-indigo-500/70 bg-indigo-500/10"
                        : "border-white/[0.07] bg-[#080b13]"
                        }`}
                    >
                      <input
                        type="radio"
                        name="mode"
                        className="mr-2"
                        checked={scoringMode === "upload_only"}
                        onChange={() => setScoringMode("upload_only")}
                      />
                      <span className="text-xs font-medium text-white">
                        Uploaded data only (default)
                      </span>
                      <p className="text-[11px] text-slate-400 mt-1 ml-5 leading-relaxed">
                        Scores leads strictly using your file columns without calling
                        external search APIs.
                      </p>
                    </label>

                    <label
                      className={`rounded-xl border p-3.5 transition ${systemStatus?.webResearchConfigured
                        ? "cursor-pointer"
                        : "opacity-60 cursor-not-allowed"
                        } ${scoringMode === "web_research"
                          ? "border-indigo-500/70 bg-indigo-500/10"
                          : "border-white/[0.07] bg-[#080b13]"
                        }`}
                    >
                      <input
                        type="radio"
                        name="mode"
                        className="mr-2"
                        disabled={!systemStatus?.webResearchConfigured}
                        checked={scoringMode === "web_research"}
                        onChange={() => setScoringMode("web_research")}
                      />
                      <span className="text-xs font-medium text-white">
                        Optional web research (Tavily)
                      </span>
                      <p className="text-[11px] text-slate-400 mt-1 ml-5 leading-relaxed">
                        {systemStatus?.webResearchConfigured
                          ? `Looks up public company info only (max ${systemStatus.limits.maxWebResearchLeads} leads/job).`
                          : "Disabled — add TAVILY_API_KEY in .env.local to enable."}
                      </p>
                    </label>
                  </div>

                  {scoringMode === "web_research" && (
                    <label className="flex items-start gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-xl p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={researchDisclosureAccepted}
                        onChange={(e) =>
                          setResearchDisclosureAccepted(e.target.checked)
                        }
                      />
                      <span>
                        I understand that company name, industry, and website domain
                        (not personal emails or notes) will be sent to Tavily Search.
                      </span>
                    </label>
                  )}
                </div>

                {submitError && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-white/[0.06]">
                  <div className="text-[11px] text-slate-400 flex items-start gap-2">
                    <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>
                      Runs with{" "}
                      <strong className="text-slate-200">
                        {providerLabel(systemStatus?.activeProvider || "mock")}
                      </strong>
                      .{" "}
                      {systemStatus?.activeProvider === "gemini"
                        ? "Submitted lead rows and criteria are sent server-side to Google Gemini during scoring."
                        : "Rule-based scoring runs on the app server; no external scoring API is called."}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCreateJob()}
                    disabled={submitting || !settingsReady}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-sm font-medium shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50 shrink-0"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Starting job...
                      </>
                    ) : !settingsReady ? (
                      "Loading browser settings..."
                    ) : (
                      <>
                        Start scoring job
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </section>
            )}
          </div>
        ) : (
          /* JOBS & RESULTS VIEW */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Sidebar */}
            <aside className="lg:col-span-3 space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Saved Jobs <span className="normal-case">(this browser)</span>
                </h2>
                <div className="flex items-center gap-1">
                  <input
                    ref={archiveInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(event) => void handleImportArchive(event.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => archiveInputRef.current?.click()}
                    className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 transition"
                    title="Import a JSON backup, including one exported from legacy SQLite"
                    aria-label="Import backup"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span className="text-[10px]">Import</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportArchive()}
                    className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 transition"
                    title="Export all jobs and results as JSON backup"
                    aria-label="Export browser backup"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="text-[10px]">Backup</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadJobs()}
                    className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 transition"
                    title="Refresh jobs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {jobs.length === 0 ? (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0f1320]/90 p-5 text-xs text-slate-400 space-y-3">
                  <p>No scoring jobs yet.</p>
                  <button
                    onClick={() => setView("create")}
                    className="w-full py-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-200 font-medium transition"
                  >
                    Create first job
                  </button>
                </div>
              ) : (
                <div className="space-y-2 max-h-[72vh] overflow-y-auto pr-1">
                  {jobs.map((job) => (
                    <div
                      key={job.id}
                      onClick={() => {
                        setActiveJobId(job.id);
                        setChatMessages([]);
                        void loadJobDetail(job.id);
                      }}
                      className={`rounded-xl border p-3.5 cursor-pointer transition-all ${activeJobId === job.id
                        ? "border-indigo-500/70 bg-indigo-500/10 shadow-md shadow-indigo-950/40"
                        : "border-white/[0.08] bg-[#0f1320]/80 hover:bg-white/[0.04]"
                        }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-medium text-white truncate">
                          {job.name}
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteJob(job.id);
                          }}
                          disabled={retrying}
                          className="text-slate-500 hover:text-rose-400 shrink-0 transition disabled:opacity-40"
                          title="Delete job from this browser"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-2.5">
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full border capitalize ${jobStatusClasses(
                            job.status
                          )}`}
                        >
                          {job.status.replace("_", " ")}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {job.stats.processedCount}/{job.stats.totalLeads}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 mt-2 flex items-center justify-between">
                        <span>{providerLabel(job.provider)}</span>
                        <span>{new Date(job.createdAt).toLocaleDateString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </aside>

            {/* Results Area */}
            <section className="lg:col-span-9 space-y-4">
              {submitWarning && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-center justify-between gap-2">
                  <span>{submitWarning}</span>
                  <button onClick={() => setSubmitWarning(null)}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {jobError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                  {jobError}
                </div>
              )}

              {!activeJob && !loadingJob && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0f1320]/90 p-12 text-center text-sm text-slate-400">
                  Select a job on the left to inspect its scored leads.
                </div>
              )}

              {loadingJob && !activeJob && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0f1320]/90 p-12 text-center text-sm text-slate-300 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                  Loading job...
                </div>
              )}

              {activeJob && (
                <>
                  {/* Summary Card */}
                  <div className="rounded-2xl border border-white/[0.08] bg-[#0f1320]/90 p-5 sm:p-6 space-y-5 shadow-xl shadow-black/20">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-semibold text-white">
                            {activeJob.name}
                          </h2>
                          <span
                            className={`text-[10px] font-medium px-2.5 py-0.5 rounded-full border capitalize ${jobStatusClasses(
                              activeJob.status
                            )}`}
                          >
                            {activeJob.status.replace("_", " ")}
                          </span>
                          <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/10 text-slate-300">
                            {providerLabel(activeJob.provider)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1">
                          {activeJob.fileName} · ID:{" "}
                          <code className="text-slate-300">{activeJob.id}</code>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(activeJob.stats.failedCount > 0 ||
                          activeJob.stats.needsReviewCount > 0) && (
                            <button
                              onClick={() => void handleRetryFailed()}
                              disabled={retrying}
                              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 transition"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Retry review / failed
                            </button>
                          )}
                        <button
                          onClick={() => setChatOpen((o) => !o)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] transition"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          Ask about job
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportCsv(activeJob, leads)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export CSV
                        </button>
                      </div>
                    </div>

                    {activeJob.errorMessage && (
                      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                        {activeJob.errorMessage}
                      </div>
                    )}
                    {activeJob.stats.totalLeads > activeJob.stats.processedCount &&
                      activeJob.status !== "processing" && (
                        <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Unfinished leads are saved locally. Scoring does not run while
                            this page is closed.
                          </span>
                          <button
                            type="button"
                            onClick={() => void runJob(activeJob.id)}
                            disabled={retrying}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 font-medium hover:bg-amber-500/20 disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {retrying ? "Scoring..." : "Resume unfinished"}
                          </button>
                        </div>
                      )}

                    {/* Progress */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                        <span>
                          {activeJob.stats.processedCount} of{" "}
                          {activeJob.stats.totalLeads} leads processed
                        </span>
                        <span className="font-mono text-slate-300">
                          {progressPct}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/[0.05] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>

                    {/* Stat Cards */}
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                      {[
                        {
                          label: "High",
                          value: activeJob.stats.highCount,
                          color: "text-emerald-300",
                          bg: "border-emerald-500/15 bg-emerald-500/[0.04]",
                        },
                        {
                          label: "Medium",
                          value: activeJob.stats.mediumCount,
                          color: "text-amber-300",
                          bg: "border-amber-500/15 bg-amber-500/[0.04]",
                        },
                        {
                          label: "Low",
                          value: activeJob.stats.lowCount,
                          color: "text-slate-300",
                          bg: "border-white/[0.07] bg-white/[0.02]",
                        },
                        {
                          label: "Review",
                          value: activeJob.stats.needsReviewCount,
                          color: "text-rose-300",
                          bg: "border-rose-500/15 bg-rose-500/[0.04]",
                        },
                        {
                          label: "Duplicates",
                          value: activeJob.stats.duplicateCount,
                          color: "text-sky-300",
                          bg: "border-sky-500/15 bg-sky-500/[0.04]",
                        },
                        {
                          label: "Avg Score",
                          value:
                            activeJob.stats.avgScore !== null
                              ? `${activeJob.stats.avgScore}`
                              : "—",
                          color: "text-indigo-300",
                          bg: "border-indigo-500/15 bg-indigo-500/[0.04]",
                        },
                      ].map((stat) => (
                        <div
                          key={stat.label}
                          className={`rounded-xl border p-3 text-center ${stat.bg}`}
                        >
                          <div className={`text-xl font-semibold ${stat.color}`}>
                            {stat.value}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {stat.label}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Optional Job-Scoped Chat */}
                  {chatOpen && (
                    <div className="rounded-2xl border border-indigo-500/25 bg-[#0f1320]/95 p-4 space-y-3 shadow-xl">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-semibold text-white">
                          Ask about this job
                        </div>
                        <button
                          onClick={() => setChatOpen(false)}
                          className="text-slate-400 hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-2 text-xs">
                        {chatMessages.length === 0 && (
                          <div className="text-slate-500">
                            Example: &ldquo;Which leads need manual review and
                            why?&rdquo; or &ldquo;Summarize the top 3 leads.&rdquo;
                          </div>
                        )}
                        {chatMessages.map((m, i) => (
                          <div
                            key={i}
                            className={`rounded-xl p-3 whitespace-pre-wrap leading-relaxed ${m.role === "user"
                              ? "bg-indigo-600/20 border border-indigo-500/30 text-indigo-100 ml-8"
                              : "bg-white/[0.04] border border-white/[0.08] text-slate-200 mr-8"
                              }`}
                          >
                            {m.text}
                          </div>
                        ))}
                        {chatLoading && (
                          <div className="text-slate-400 flex items-center gap-1.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Thinking...
                          </div>
                        )}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSendChat();
                        }}
                        className="flex gap-2"
                      >
                        <input
                          type="text"
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          placeholder="Ask a question about this job's scores..."
                          className="flex-1 rounded-lg border border-white/10 bg-[#080b13] px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={chatLoading || !chatInput.trim()}
                          className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 transition"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    </div>
                  )}

                  {/* Filter Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search name, company, title, or reasoning..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full rounded-xl border border-white/[0.08] bg-[#0f1320]/90 pl-9 pr-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {(
                        [
                          ["all", "All"],
                          ["high", "High"],
                          ["medium", "Medium"],
                          ["low", "Low"],
                          ["needs_review", "Review"],
                          ["failed", "Failed"],
                          ["duplicates", "Duplicates"],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          onClick={() => setPriorityFilter(val)}
                          className={`px-2.5 py-1.5 rounded-lg border transition ${priorityFilter === val
                            ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                            : "border-white/[0.07] bg-[#0f1320]/80 text-slate-400 hover:text-white"
                            }`}
                        >
                          {label}
                        </button>
                      ))}

                      <select
                        value={sortBy}
                        onChange={(e) =>
                          setSortBy(
                            e.target.value as "score_desc" | "score_asc" | "row"
                          )
                        }
                        className="rounded-lg border border-white/[0.08] bg-[#0f1320] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
                      >
                        <option value="score_desc">Score: High → Low</option>
                        <option value="score_asc">Score: Low → High</option>
                        <option value="row">Original Order</option>
                      </select>
                    </div>
                  </div>

                  {/* Table */}
                  <div className="rounded-2xl border border-white/[0.08] bg-[#0f1320]/90 overflow-hidden shadow-xl shadow-black/20">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-white/[0.025] text-slate-400 text-[10px] uppercase tracking-wider border-b border-white/[0.07]">
                          <tr>
                            <th className="px-4 py-3 font-medium">#</th>
                            <th className="px-4 py-3 font-medium">Lead</th>
                            <th className="px-4 py-3 font-medium w-28 text-center">
                              Score
                            </th>
                            <th className="px-4 py-3 font-medium text-center">
                              Priority
                            </th>
                            <th className="px-4 py-3 font-medium">
                              Reasoning &amp; Flags
                            </th>
                            <th className="px-4 py-3 font-medium text-center">
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05]">
                          {filteredLeads.map((lead) => (
                            <tr
                              key={lead.id}
                              onClick={() => setDetailLead(lead)}
                              className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                            >
                              <td className="px-4 py-3.5 text-slate-500 font-mono text-[11px]">
                                {lead.rowIndex}
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="font-medium text-white flex items-center gap-1.5">
                                  <span>
                                    {lead.mappedData.name ||
                                      lead.originalData[
                                      activeJob.originalHeaders[0]
                                      ] ||
                                      "(Unnamed row)"}
                                  </span>
                                  {lead.isDuplicate && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/25">
                                      dup #{lead.duplicateOfRow}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  {lead.mappedData.title || "No title"}
                                  {lead.mappedData.company
                                    ? ` · ${lead.mappedData.company}`
                                    : ""}
                                </div>
                                {lead.mappedData.email && (
                                  <div className="text-[10px] text-slate-500">
                                    {lead.mappedData.email}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-center">
                                <div className="font-semibold text-sm text-white font-mono">
                                  {lead.finalScore !== null ? (
                                    lead.finalScore
                                  ) : (
                                    <span className="text-slate-500">—</span>
                                  )}
                                </div>
                                <div className="h-1 w-16 mx-auto mt-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                                  <div
                                    className={`h-full ${scoreBarColor(
                                      lead.finalScore,
                                      thresholds
                                    )}`}
                                    style={{
                                      width: `${lead.finalScore ?? 0}%`,
                                    }}
                                  />
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-center">
                                <span
                                  className={`text-[10px] font-medium px-2.5 py-0.5 rounded-full border capitalize ${priorityBadgeClasses(
                                    lead.priority
                                  )}`}
                                >
                                  {lead.priority.replace("_", " ")}
                                </span>
                              </td>
                              <td className="px-4 py-3.5 max-w-sm">
                                <p className="text-slate-300 line-clamp-2 leading-relaxed">
                                  {lead.explanation ||
                                    lead.errorMessage ||
                                    "Waiting to process..."}
                                </p>
                                {lead.reviewReason && (
                                  <div className="text-[10px] text-rose-300 mt-1 flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    {lead.reviewReason}
                                  </div>
                                )}
                                {lead.missingInformation.length > 0 && (
                                  <div className="text-[10px] text-amber-300/80 mt-1">
                                    Missing:{" "}
                                    {lead.missingInformation
                                      .slice(0, 3)
                                      .join(", ")}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-center">
                                <span className="text-[10px] text-slate-300 capitalize">
                                  {lead.status.replace("_", " ")}
                                </span>
                              </td>
                            </tr>
                          ))}
                          {filteredLeads.length === 0 && (
                            <tr>
                              <td
                                colSpan={6}
                                className="px-4 py-10 text-center text-slate-500"
                              >
                                No leads match this filter.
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
        )}
      </main>

      {/* Subtle Footer */}
      <footer className="border-t border-white/[0.06] bg-[#080b13]/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Lead Scoring Agent — scores are heuristic assessments from your criteria,
            not conversion guarantees.
          </span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
            Browser-local IndexedDB storage
          </span>
        </div>
      </footer>

      {/* Lead Detail Modal */}
      {detailLead && activeJob && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDetailLead(null)}
        >
          <div
            className="bg-[#0f1320] border border-white/15 rounded-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold text-white">
                    {detailLead.mappedData.name || `Row #${detailLead.rowIndex}`}
                  </h3>
                  <span
                    className={`text-[10px] font-medium px-2.5 py-0.5 rounded-full border capitalize ${priorityBadgeClasses(
                      detailLead.priority
                    )}`}
                  >
                    {detailLead.priority.replace("_", " ")}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {detailLead.mappedData.title || "No title"} ·{" "}
                  {detailLead.mappedData.company || "No company"} · Row #
                  {detailLead.rowIndex}
                </p>
              </div>
              <button
                onClick={() => setDetailLead(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                <div className="text-2xl font-bold text-white font-mono">
                  {detailLead.finalScore ?? "—"}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Weighted Score / 100
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                <div className="text-sm font-semibold text-indigo-300 mt-1.5">
                  {providerLabel(detailLead.providerUsed)}
                </div>
                <div className="text-[10px] text-slate-400 mt-1">Provider</div>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                <div className="text-sm font-semibold text-slate-200 mt-1.5 capitalize">
                  {detailLead.status.replace("_", " ")}
                </div>
                <div className="text-[10px] text-slate-400 mt-1">Status</div>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#080b13] p-4 space-y-2">
              <div className="text-xs font-medium text-slate-200">
                Explanation
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {detailLead.explanation || detailLead.errorMessage}
              </p>
              {detailLead.reviewReason && (
                <div className="text-xs text-rose-300 pt-1 flex items-start gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Review reason: {detailLead.reviewReason}</span>
                </div>
              )}
            </div>

            {detailLead.criterionEvaluations.length > 0 && (
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-200">
                  Criterion Breakdown
                </div>
                {detailLead.criterionEvaluations.map((c) => (
                  <div
                    key={c.criterionId}
                    className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-white">
                        {c.criterionName}
                      </span>
                      <span className="text-slate-300 font-mono text-[11px]">
                        {c.rawScore === null ? (
                          <span className="text-amber-300">
                            No score (insufficient evidence) · w={c.weight}%
                          </span>
                        ) : (
                          <>
                            {c.rawScore}/100 × {c.weight}% ={" "}
                            <strong className="text-indigo-300">
                              {c.weightedPoints} pts
                            </strong>
                          </>
                        )}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className={`h-full ${c.rawScore === null ? "bg-amber-500/40" : "bg-indigo-500"
                          }`}
                        style={{ width: `${c.rawScore ?? 0}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-400 leading-relaxed">
                      <span className="uppercase text-[9px] px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/10 text-slate-300 mr-1.5">
                        {c.evidenceSource.replace("_", " ")}
                      </span>
                      {c.evidence}
                    </div>
                    {c.uncertain && (
                      <div className="text-[10px] text-amber-300 flex items-center gap-1">
                        <HelpCircle className="w-3 h-3" />
                        Marked uncertain
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5 space-y-1.5">
                <div className="font-medium text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Provided facts
                </div>
                {detailLead.userProvidedFacts.length > 0 ? (
                  <ul className="space-y-1 text-[11px] text-slate-300">
                    {detailLead.userProvidedFacts.map((f, i) => (
                      <li key={i}>• {f}</li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-[11px] text-slate-500">None recorded</div>
                )}
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5 space-y-1.5">
                <div className="font-medium text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Missing / uncertain info
                </div>
                {detailLead.missingInformation.length > 0 ? (
                  <ul className="space-y-1 text-[11px] text-slate-300">
                    {detailLead.missingInformation.map((m, i) => (
                      <li key={i}>• {m}</li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-[11px] text-slate-500">None flagged</div>
                )}
              </div>
            </div>

            {detailLead.researchFindings.length > 0 && (
              <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3.5 space-y-2">
                <div className="text-xs font-medium text-sky-300 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  Cited Web Research
                </div>
                {detailLead.researchFindings.map((r, i) => (
                  <div key={i} className="text-[11px] text-slate-300 space-y-0.5">
                    <a
                      href={r.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-300 hover:underline inline-flex items-center gap-1 font-medium"
                    >
                      {r.sourceTitle}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <p className="text-slate-400">{r.snippet}</p>
                    <p className="text-[10px] text-slate-500">
                      Fetched: {new Date(r.fetchedAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {detailLead.modelInferences.length > 0 && (
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5 space-y-1.5">
                <div className="text-xs font-medium text-violet-300">
                  Inferences &amp; processing notes
                </div>
                <ul className="space-y-1 text-[11px] text-slate-300">
                  {detailLead.modelInferences.map((inf, i) => (
                    <li key={i}>• {inf}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
              {(detailLead.status === "failed" ||
                detailLead.status === "needs_review") && (
                  <button
                    onClick={() => {
                      void handleRetryFailed([detailLead.leadId]);
                      setDetailLead(null);
                    }}
                    disabled={retrying}
                    className="px-3.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs font-medium hover:bg-amber-500/20 transition disabled:opacity-50"
                  >
                    Retry this lead
                  </button>
                )}
              <button
                onClick={() => setDetailLead(null)}
                className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
