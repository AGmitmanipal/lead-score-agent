"use client";

import { useEffect } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  HelpCircle,
  X,
} from "lucide-react";
import {
  formatFriendlyLeadError,
  humanProviderLabel,
  priorityBadgeMeta,
} from "@/components/lead-score/types";
import type { LeadResultRecord } from "@/types/scoring";

interface LeadDetailModalProps {
  lead: LeadResultRecord;
  retrying: boolean;
  onClose: () => void;
  onRetryLead: (leadId: string) => void;
}

export default function LeadDetailModal({
  lead,
  retrying,
  onClose,
  onRetryLead,
}: LeadDetailModalProps) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const pMeta = priorityBadgeMeta(lead.priority);
  const friendlyErr = formatFriendlyLeadError(lead.errorMessage);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="lead-modal-title"
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="lead-modal-title"
                className="text-lg font-semibold text-slate-900"
              >
                {lead.mappedData.name || `Row #${lead.rowIndex}`}
              </h3>
              <span
                className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${pMeta.classes}`}
              >
                {pMeta.label}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              {lead.mappedData.title || "No job title"} ·{" "}
              {lead.mappedData.company || "No company"} · Row #{lead.rowIndex}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 hover:text-slate-900 p-1.5 rounded-lg hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
            aria-label="Close lead details"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-2xl font-bold text-slate-900 font-mono">
              {lead.finalScore ?? "—"}
            </div>
            <div className="text-[11px] text-slate-600 mt-0.5">
              Weighted Score / 100
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-sm font-semibold text-yellow-700 mt-1.5">
              {humanProviderLabel(lead.providerUsed)}
            </div>
            <div className="text-[11px] text-slate-600 mt-1">Scoring mode</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-sm font-semibold text-slate-900 mt-1.5 capitalize">
              {lead.status === "needs_review" ? "Needs review" : lead.status}
            </div>
            <div className="text-[11px] text-slate-600 mt-1">Status</div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
          <div className="text-xs font-semibold text-slate-900">Summary</div>
          <p className="text-xs text-slate-700 leading-relaxed">
            {friendlyErr || lead.explanation || "No explanation recorded."}
          </p>
          {lead.reviewReason && (
            <div className="text-xs text-rose-800 pt-1 flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Why it needs review: {lead.reviewReason}</span>
            </div>
          )}
        </div>

        {lead.criterionEvaluations.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">
              Score breakdown by criterion
            </div>
            {lead.criterionEvaluations.map((c) => (
              <div
                key={c.criterionId}
                className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    {c.criterionName}
                  </span>
                  <span className="text-slate-700 font-mono text-[11px]">
                    {c.rawScore === null ? (
                      <span className="text-amber-800 font-sans font-medium">
                        No score (not enough evidence) · weight {c.weight}%
                      </span>
                    ) : (
                      <>
                        {c.rawScore}/100 × {c.weight}% ={" "}
                        <strong className="text-yellow-700">
                          {c.weightedPoints} pts
                        </strong>
                      </>
                    )}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full ${c.rawScore === null ? "bg-amber-400" : "bg-yellow-600"
                      }`}
                    style={{ width: `${c.rawScore ?? 0}%` }}
                  />
                </div>
                <div className="text-xs text-slate-700 leading-relaxed">
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 mr-1.5">
                    {c.evidenceSource === "uploaded_data"
                      ? "From spreadsheet"
                      : c.evidenceSource === "web_research"
                        ? "From web research"
                        : "AI interpretation"}
                  </span>
                  {c.evidence}
                </div>
                {c.uncertain && (
                  <div className="text-[11px] text-amber-800 flex items-center gap-1">
                    <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    Marked uncertain — verify manually
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
            <div className="font-semibold text-teal-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-teal-600" aria-hidden="true" />
              Facts from your spreadsheet
            </div>
            {lead.userProvidedFacts.length > 0 ? (
              <ul className="space-y-1 text-xs text-slate-700">
                {lead.userProvidedFacts.map((f, i) => (
                  <li key={i}>• {f}</li>
                ))}
              </ul>
            ) : (
              <div className="text-xs text-slate-500">None recorded</div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
            <div className="font-semibold text-amber-800 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden="true" />
              Missing or uncertain details
            </div>
            {lead.missingInformation.length > 0 ? (
              <ul className="space-y-1 text-xs text-slate-700">
                {lead.missingInformation.map((m, i) => (
                  <li key={i}>• {m}</li>
                ))}
              </ul>
            ) : (
              <div className="text-xs text-slate-500">None flagged</div>
            )}
          </div>
        </div>

        {lead.researchFindings.length > 0 && (
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-teal-900 flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-teal-700" aria-hidden="true" />
              Public company information found
            </div>
            {lead.researchFindings.map((r, i) => (
              <div key={i} className="text-xs text-slate-700 space-y-0.5">
                <a
                  href={r.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-yellow-700 hover:underline inline-flex items-center gap-1 font-medium"
                >
                  {r.sourceTitle}
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
                <p className="text-slate-600">{r.snippet}</p>
                <p className="text-[11px] text-slate-500">
                  Checked: {new Date(r.fetchedAt).toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        )}

        {lead.modelInferences.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
            <div className="text-xs font-semibold text-slate-800">
              Notes &amp; interpretations
            </div>
            <ul className="space-y-1 text-xs text-slate-700">
              {lead.modelInferences.map((inf, i) => (
                <li key={i}>• {inf}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          {(lead.status === "failed" || lead.status === "needs_review") && (
            <button
              type="button"
              onClick={() => onRetryLead(lead.leadId)}
              disabled={retrying}
              className="px-4 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
            >
              Retry this lead
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
