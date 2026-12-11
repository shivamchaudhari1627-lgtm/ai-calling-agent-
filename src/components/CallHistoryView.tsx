import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, Search } from 'lucide-react';
import type { CallHistoryEntry, CallStatus } from '../types/calling';
import { CALL_STATUSES } from '../utils/sheetSchema';

interface CallHistoryViewProps {
  history: CallHistoryEntry[];
  isRefreshing: boolean;
  onRefresh: () => void;
}

const STATUS_STYLE: Record<CallStatus, string> = {
  Pending: 'text-zinc-600 font-medium',
  Calling: 'text-zinc-900 font-semibold',
  Completed: 'text-emerald-700 font-medium',
  'No Answer': 'text-amber-700 font-medium',
  Busy: 'text-amber-700 font-medium',
  Failed: 'text-red-700 font-medium',
};

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

export const CallHistoryView: React.FC<CallHistoryViewProps> = ({
  history,
  isRefreshing,
  onRefresh,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | CallStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSid, setExpandedSid] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.customerName.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.company.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.callSid.toLowerCase().includes(q)
      );
    });
  }, [history, statusFilter, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Call History
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Recorded outbound AI call outcomes, timestamps, durations, summaries, and Google Sheet status updates.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          Refresh History
        </button>
      </div>

      <section className="rounded-lg border border-zinc-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-zinc-100 p-1 w-fit">
            {(['ALL', ...CALL_STATUSES] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === status
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {status === 'ALL' ? `All (${history.length})` : status}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search call history"
              placeholder="Search customer, phone, summary..."
              className="w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500">
                <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Timestamp</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Customer</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Phone</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Language</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Duration</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Summary</th>
                <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">Transcript</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-14 text-center">
                    <div className="mx-auto max-w-md space-y-1.5">
                      <div className="font-display text-sm font-semibold text-zinc-900">
                        No Calls Recorded Yet
                      </div>
                      <p className="text-xs text-zinc-500 leading-relaxed">
                        Once you initiate verified outbound calls from your connected Google Sheet, results, durations, and AI call summaries will appear here automatically.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const isExpanded = expandedSid === item.callSid;
                  return (
                    <React.Fragment key={item.callSid}>
                      <tr className="hover:bg-zinc-50/70 transition-colors">
                        <td className="py-3 pl-5 pr-3 font-mono text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                          {item.startedAt}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium text-zinc-900">{item.customerName}</div>
                          <div className="text-[11px] text-zinc-500">
                            Row #{item.rowNumber}
                            {item.company ? ` · ${item.company}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-zinc-800 tabular-nums whitespace-nowrap">
                          {item.phone}
                        </td>
                        <td className="py-3 px-3 text-xs text-zinc-600 whitespace-nowrap">
                          {item.language} · {item.voiceName}
                        </td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          <div className={STATUS_STYLE[item.status]}>{item.status}</div>
                          <div className="text-[11px] text-zinc-400">
                            {item.sheetSynced ? 'Sheet updated' : 'Pending sync'}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-zinc-700 text-right tabular-nums whitespace-nowrap">
                          {formatDuration(item.durationSeconds)}
                        </td>
                        <td className="py-3 px-3 text-xs text-zinc-600 max-w-xs">
                          <div className="line-clamp-2">{item.summary || '—'}</div>
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSid(isExpanded ? null : item.callSid)
                            }
                            aria-expanded={isExpanded}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            {item.transcript.length > 0
                              ? `${item.transcript.length} turns`
                              : 'Details'}
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-zinc-50/80">
                          <td colSpan={8} className="px-6 py-4">
                            <div className="space-y-3 text-xs">
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-zinc-500">
                                <span>
                                  Call SID: <span className="font-mono text-zinc-800">{item.callSid}</span>
                                </span>
                                {item.endedAt && <span>Ended: {item.endedAt}</span>}
                                {item.error && (
                                  <span className="text-red-700">Error: {item.error}</span>
                                )}
                              </div>

                              {item.transcript.length === 0 ? (
                                <div className="text-zinc-500">
                                  No voice transcript was recorded for this call.
                                </div>
                              ) : (
                                <div className="space-y-2 border-t border-zinc-200 pt-3">
                                  {item.transcript.map((turn) => (
                                    <div key={turn.id} className="flex items-start gap-3">
                                      <span className="font-mono text-[11px] text-zinc-400 tabular-nums shrink-0 pt-0.5">
                                        {turn.timestamp}
                                      </span>
                                      <span className="font-medium text-zinc-900 shrink-0 w-20">
                                        {turn.speaker === 'agent' ? 'AI Agent' : 'Customer'}
                                      </span>
                                      <span className="text-zinc-700 leading-relaxed">
                                        {turn.text}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
