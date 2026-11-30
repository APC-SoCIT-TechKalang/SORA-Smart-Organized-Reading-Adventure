"use client";
import { sanitizeEnrichmentReport, type EnrichmentReport } from '../../lib/enrichment-diagnostic-report';

const reasonLabels: Record<string, string> = {
  invalid_shape: 'Malformed suggestion', unrequested_field: 'Field was not requested', unknown_evidence: 'Unknown source reference',
  quote_mismatch: 'Quote does not match source', unsupported_value: 'Value unsupported by cited evidence or field rules', response_limit: 'Suggestion limit exceeded',
};
const statusLabels: Record<string, string> = {
  not_requested: 'Skipped: no eligible evidence task or AI disabled', unconfigured: 'Skipped: no configured AI provider',
  busy: 'Skipped: enrichment capacity reached', cache: 'Reused cached information', shared: 'Shared an in-flight request',
  provider_error: 'AI request failed or returned an unusable response', completed: 'AI response received and validated',
};
function exportReport(report: EnrichmentReport) {
  const sanitized = sanitizeEnrichmentReport(report);
  const output = { ...sanitized, exportedAt: new Date().toISOString() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = `isbn-ai-diagnostic-${report.isbn ?? 'lookup'}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function EnrichmentDiagnostics({ value }: { value?: unknown }) {
  const report = sanitizeEnrichmentReport(value);
  if (!report) return null;

  const details = [
    ['AI invoked', report.invoked ? 'Yes' : 'No'], ['Provider', report.provider ?? 'Unavailable'], ['Model', report.model ?? 'Unavailable'],
    ['Result', statusLabels[report.status]], ['Data origin', [report.status === 'cache' ? 'Cache' : report.status === 'shared' ? 'Shared request' : report.invoked ? 'Fresh request' : 'Retrieved sources', report.seriesReused ? 'Shared series evidence' : ''].filter(Boolean).join(' · ')],
    ['Fields requested', report.requestedFields.join(', ') || 'None'], ['AI populated', report.appliedFields.join(', ') || 'None'],
    ['Suggestions', `Accepted ${report.accepted ?? 'unknown'} · Rejected ${report.rejected ?? 'unknown'} · Submitted ${report.submitted ?? 'unknown'}`],
    ['Manual review', report.manualReview.join(', ') || 'None reported'],
    ['Timing', `Lookup ${report.lookupMs ?? 'unknown'} ms · AI ${report.latencyMs ?? 'unknown'} ms`],
    ['HTTP status', report.httpStatus ?? 'Unavailable'],
    ['Tokens', `Input ${report.inputTokens ?? 'unavailable'} · Output ${report.outputTokens ?? 'unavailable'}`],
    ['Provider-reported cost (USD)', report.costUsd ?? 'Unavailable'],
  ];
  return <details className="mt-3 rounded-xl border border-[#ddc8a9] bg-[#fffaf2] text-[#65432d]">
    <summary className="cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a83d12]">AI enrichment diagnostics · Preview</summary>
    <div className="space-y-3 px-3 pb-3 text-[11px]">
      <dl className="space-y-2">{details.map(([label, text]) => <div key={String(label)} className="grid gap-0.5 sm:grid-cols-[130px_1fr]"><dt className="font-semibold">{label}</dt><dd className="min-w-0 break-words">{text}</dd></div>)}</dl>
      {!!Object.keys(report.rejectionReasons).length && <ul className="list-disc space-y-1 pl-4">{Object.entries(report.rejectionReasons).map(([reason, count]) => <li key={reason}>{reasonLabels[reason]} ({count})</li>)}</ul>}
      <button type="button" onClick={() => exportReport(report)} className="min-h-10 rounded-lg border border-[#cfa675] px-3 py-2 font-semibold">Export sanitized diagnostics</button>
    </div>
  </details>;
}
