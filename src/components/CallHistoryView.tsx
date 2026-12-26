import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flame,
  History,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { CallDirection, CallHistoryEntry, CallStatus, LeadTier } from '../types/calling';
import { formatLeadTierLabel } from '../utils/leadScoring';
import { CALL_STATUSES } from '../utils/sheetSchema';

interface CallHistoryViewProps {
  history: CallHistoryEntry[];
  isRefreshing: boolean;
  onRefresh: () => void;
}

const STATUS_BADGE: Record<CallStatus, string> = {
  Pending: 'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border-black/8 dark:border-white/10',
  Calling: 'bg-[#F2511F]/12 text-[#F2511F] border-[#F2511F]/25',
  Completed: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  'No Answer': 'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border-black/8 dark:border-white/10',
  Busy: 'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border-black/8 dark:border-white/10',
  Failed: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/25',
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
  const [directionFilter, setDirectionFilter] = useState<'ALL' | CallDirection>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | CallStatus>('ALL');
  const [tierFilter, setTierFilter] = useState<'ALL' | LeadTier>('ALL');
  const [sortByHot, setSortByHot] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSid, setExpandedSid] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const counts = useMemo(() => {
    let outbound = 0;
    let inbound = 0;
    for (const item of history) {
      if (item.callDirection === 'inbound') inbound += 1;
      else outbound += 1;
    }
    return { outbound, inbound };
  }, [history]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = history.filter((item) => {
      const dir: CallDirection = item.callDirection === 'inbound' ? 'inbound' : 'outbound';
      if (directionFilter !== 'ALL' && dir !== directionFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (tierFilter !== 'ALL' && item.leadScoring?.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        item.customerName.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.company.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.callSid.toLowerCase().includes(q) ||
        (item.bookingDetails?.equipmentItem || '').toLowerCase().includes(q)
      );
    });
    if (!sortByHot) return list;
    const rank = (t?: LeadTier) => (t === 'hot' ? 3 : t === 'warm' ? 2 : t === 'cold' ? 1 : 0);
    return [...list].sort((a, b) => {
      const ra = rank(a.leadScoring?.tier);
      const rb = rank(b.leadScoring?.tier);
      if (ra !== rb) return rb - ra;
      const sa = a.leadScoring?.score ?? -1;
      const sb = b.leadScoring?.score ?? -1;
      return sb - sa;
    });
  }, [history, directionFilter, statusFilter, tierFilter, sortByHot, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
            Call History
          </h2>
          <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#C7C7CC]">
            Recorded outbound &amp; inbound AI call outcomes, booking details, timestamps, durations, and Google Sheet sync status.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="vd-btn-secondary h-11 px-4 text-xs shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>Refresh History</span>
        </button>
      </div>

      <section className="vd-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-black/6 dark:border-white/8 px-6 py-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div
                aria-label="Filter calls by direction"
                className="flex items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit"
              >
                {(
                  [
                    { id: 'ALL', label: `All (${history.length})` },
                    { id: 'outbound', label: `Outbound (${counts.outbound})` },
                    { id: 'inbound', label: `Inbound (${counts.inbound})` },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`history-direction-${opt.id}`}
                    onClick={() => {
                      setDirectionFilter(opt.id);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      directionFilter === opt.id
                        ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                        : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit">
                {(['ALL', ...CALL_STATUSES] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => {
                      setStatusFilter(status);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      statusFilter === status
                        ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                        : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                    }`}
                  >
                    {status === 'ALL' ? 'All Statuses' : status}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit">
                {(
                  [
                    { id: 'ALL', label: 'All Tiers' },
                    { id: 'hot', label: 'Hot' },
                    { id: 'warm', label: 'Warm' },
                    { id: 'cold', label: 'Cold' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTierFilter(t.id);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      tierFilter === t.id
                        ? t.id === 'hot'
                          ? 'bg-[#F2511F] text-white'
                          : 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                        : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setSortByHot((v) => !v);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  sortByHot
                    ? 'border-[#F2511F]/40 bg-[#F2511F]/12 text-[#F2511F]'
                    : 'border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] text-[#3A3A3C] dark:text-[#C7C7CC]'
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                <span>Hot first</span>
              </button>

              <div className="relative w-full xl:w-64">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8A8E]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Search call history"
                  placeholder="Search customer, phone, item..."
                  className="vd-input w-full pl-10 pr-4 text-xs"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[600px]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#FAF9F7] dark:bg-[#1D1D20] border-b border-black/6 dark:border-white/8">
              <tr className="text-xs font-medium text-[#8A8A8E]">
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">Timestamp</th>
                <th className="py-3 px-3 whitespace-nowrap">Customer</th>
                <th className="py-3 px-3 whitespace-nowrap">Phone</th>
                <th className="py-3 px-3 whitespace-nowrap">Language</th>
                <th className="py-3 px-3 whitespace-nowrap">Status</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Duration</th>
                <th className="py-3 px-3 whitespace-nowrap">Summary</th>
                <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Transcript</th>
              </tr>
            </thead>

            {isRefreshing && history.length === 0 ? (
              <tbody className="divide-y divide-black/6 dark:divide-white/8">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8} className="px-6 py-4">
                      <div className="h-4 w-full rounded bg-black/5 dark:bg-white/5 animate-pulse" />
                    </td>
                  </tr>
                ))}
              </tbody>
            ) : paged.length > 0 ? (
              <tbody className="divide-y divide-black/6 dark:divide-white/8 text-sm">
                {paged.map((item) => {
                  const isExpanded = expandedSid === item.callSid;
                  const isInbound = item.callDirection === 'inbound';
                  const isInterested = Boolean(item.interestAnalysis?.interested);
                  const syncLabel = isInbound
                    ? item.bookingSheetSynced
                      ? 'Bookings sheet updated'
                      : item.bookingDetails
                        ? 'Booking saved on server'
                        : 'Inbound recorded'
                    : item.sheetSynced
                      ? 'Sheet updated'
                      : 'Pending sync';

                  return (
                    <React.Fragment key={item.callSid}>
                      <tr className="hover:bg-[#FAF9F7]/70 dark:hover:bg-white/3 transition-colors">
                        <td className="py-3.5 pl-6 pr-3 font-mono text-xs text-[#8A8A8E] tabular-nums whitespace-nowrap">
                          {item.startedAt}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                            {item.customerName}
                          </div>
                          <div className="text-[11px] text-[#8A8A8E]">
                            {isInbound ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Inbound
                                {item.bookingDetails
                                  ? ` · ${item.bookingDetails.equipmentItem}`
                                  : ' · Direct Plivo Call'}
                              </span>
                            ) : (
                              <>
                                Outbound · Row #{item.rowNumber}
                                {item.company ? ` · ${item.company}` : ''}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 font-mono text-xs text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums whitespace-nowrap">
                          {item.phone}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] whitespace-nowrap">
                          {item.language} · {item.voiceName}
                        </td>
                        <td className="py-3.5 px-3 text-xs whitespace-nowrap space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${STATUS_BADGE[item.status]}`}
                            >
                              {item.status}
                            </span>
                            {item.leadScoring && (
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  item.leadScoring.tier === 'hot'
                                    ? 'border-[#F2511F]/25 bg-[#F2511F]/12 text-[#F2511F]'
                                    : item.leadScoring.tier === 'warm'
                                      ? 'border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                                      : 'border-slate-500/25 bg-slate-500/12 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {formatLeadTierLabel(item.leadScoring.tier)} · {item.leadScoring.score}
                              </span>
                            )}
                            {isInterested && (
                              <span className="inline-flex items-center rounded-full border border-[#F2511F]/25 bg-[#F2511F]/12 px-2 py-0.5 text-[10px] font-semibold text-[#F2511F]">
                                Interested
                              </span>
                            )}
                            {item.dndRequested && (
                              <span className="inline-flex items-center rounded-full border border-red-500/25 bg-red-500/12 px-2 py-0.5 text-[10px] font-semibold text-red-700 dark:text-red-300">
                                DND
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#8A8A8E]">{syncLabel}</div>
                        </td>
                        <td className="py-3.5 px-3 font-mono text-xs text-[#0B0B0C] dark:text-[#F5F5F7] text-right tabular-nums whitespace-nowrap">
                          {formatDuration(item.durationSeconds)}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] max-w-xs">
                          <div className="line-clamp-2">{item.summary || '—'}</div>
                        </td>
                        <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedSid(isExpanded ? null : item.callSid)}
                            aria-expanded={isExpanded}
                            className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] px-3 py-1.5 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] dark:hover:bg-[#1D1D20] transition-colors"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {item.transcript.length > 0
                                ? `${item.transcript.length} turns`
                                : 'Details'}
                            </span>
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#FAF9F7]/80 dark:bg-[#111113]">
                          <td colSpan={8} className="px-6 py-4">
                            <div className="space-y-3 text-xs">
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#8A8A8E]">
                                <span>
                                  Mode:{' '}
                                  <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                                    {isInbound ? 'Inbound Booking' : 'Outbound Campaign'}
                                  </span>
                                </span>
                                <span>
                                  Call SID:{' '}
                                  <span className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7]">
                                    {item.callSid}
                                  </span>
                                </span>
                                {item.endedAt && <span>Ended: {item.endedAt}</span>}
                                {item.interestAnalysis?.interested && (
                                  <span className="text-[#F2511F] font-medium">
                                    Interested ({item.interestAnalysis.interestLevel})
                                    {item.interestedSheetSynced ? ' · Logged to Interested Sheet' : ''}
                                  </span>
                                )}
                                {item.error && (
                                  <span className="text-red-600 dark:text-red-400">
                                    Error: {item.error}
                                  </span>
                                )}
                              </div>

                              {item.leadScoring && (
                                <div className="border-t border-black/6 dark:border-white/8 pt-2.5 space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                    <span className="font-medium text-[#8A8A8E]">
                                      AI Lead Qualification:
                                    </span>
                                    <span className="font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                                      {formatLeadTierLabel(item.leadScoring.tier)} (
                                      {item.leadScoring.score}/100)
                                    </span>
                                    <span className="text-[#8A8A8E]">
                                      · Sentiment:{' '}
                                      <span className="capitalize text-[#0B0B0C] dark:text-[#F5F5F7]">
                                        {item.leadScoring.sentiment}
                                      </span>
                                    </span>
                                    {item.leadScoring.usedFallback && (
                                      <span className="text-[#8A8A8E]">· Fallback scoring</span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                                    <span className="text-[#8A8A8E]">Reasons: </span>
                                    {item.leadScoring.reasons.join(' · ')}
                                  </div>
                                  <div className="text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                                    <span className="text-[#8A8A8E]">Next Best Action: </span>
                                    <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                                      {item.leadScoring.nextBestAction}
                                    </span>
                                  </div>
                                  {item.leadScoring.objections.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                      <span className="text-[11px] text-[#8A8A8E]">Objections:</span>
                                      {item.leadScoring.objections.map((obj) => (
                                        <span
                                          key={obj}
                                          className="rounded-full bg-black/5 dark:bg-white/10 px-2 py-0.5 text-[11px] text-[#3A3A3C] dark:text-[#C7C7CC]"
                                        >
                                          {obj}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              {item.bookingDetails && (
                                <div className="border-t border-black/6 dark:border-white/8 pt-2.5 space-y-1.5">
                                  <div className="text-[11px] font-medium text-[#8A8A8E]">
                                    Captured Inbound Booking
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                                    <div>
                                      <span className="text-[#8A8A8E] block text-[11px]">
                                        Equipment / Item
                                      </span>
                                      <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                                        {item.bookingDetails.equipmentItem}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[#8A8A8E] block text-[11px]">
                                        Details / Quantity
                                      </span>
                                      <span>{item.bookingDetails.detailsQuantity || '—'}</span>
                                    </div>
                                    <div>
                                      <span className="text-[#8A8A8E] block text-[11px]">
                                        Preferred Date &amp; Time
                                      </span>
                                      <span>{item.bookingDetails.preferredDateTime || '—'}</span>
                                    </div>
                                    <div>
                                      <span className="text-[#8A8A8E] block text-[11px]">
                                        Booking Status
                                      </span>
                                      <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                        {item.bookingDetails.bookingStatus}
                                        {item.bookingSheetSynced ? ' · Synced to Sheet' : ''}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {item.interestAnalysis?.interested &&
                                item.interestAnalysis.interests.length > 0 && (
                                  <div className="border-t border-black/6 dark:border-white/8 pt-2.5 space-y-1">
                                    <div className="text-[11px] font-medium text-[#8A8A8E]">
                                      Extracted Equipment Interests
                                    </div>
                                    <div className="space-y-1 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                                      {item.interestAnalysis.interests.map((interest) => (
                                        <div key={interest.category}>
                                          <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                                            {interest.category}:
                                          </span>{' '}
                                          <span>{interest.equipment}</span>
                                          {interest.notes && (
                                            <span className="text-[#8A8A8E]">
                                              {' '}
                                              · {interest.notes}
                                            </span>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                              {item.transcript.length === 0 ? (
                                <div className="text-[#8A8A8E]">
                                  No voice transcript was recorded for this call.
                                </div>
                              ) : (
                                <div className="space-y-2 border-t border-black/6 dark:border-white/8 pt-3">
                                  {item.transcript.map((turn) => (
                                    <div key={turn.id} className="flex items-start gap-3">
                                      <span className="font-mono text-[11px] text-[#8A8A8E] tabular-nums shrink-0 pt-0.5">
                                        {turn.timestamp}
                                      </span>
                                      <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7] shrink-0 w-20">
                                        {turn.speaker === 'agent' ? 'AI Agent' : 'Customer'}
                                      </span>
                                      <span className="text-[#3A3A3C] dark:text-[#C7C7CC] leading-relaxed">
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
                })}
              </tbody>
            ) : null}
          </table>
        </div>

        {!isRefreshing && filtered.length === 0 && (
          <div className="px-6 py-14 text-center">
            <div className="mx-auto max-w-md space-y-2">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] border border-black/8 dark:border-white/10 text-[#8A8A8E]">
                <History className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="font-display text-sm font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                {history.length === 0 ? 'No Calls Recorded Yet' : 'No Matching Calls'}
              </div>
              <p className="text-xs text-[#8A8A8E] leading-relaxed">
                {history.length === 0
                  ? 'Initiate outbound calls from your Google Sheet or receive inbound calls to view transcripts and outcomes.'
                  : 'No calls match your current direction, status, or search filter.'}
              </p>
            </div>
          </div>
        )}

        {filtered.length > pageSize && (
          <div className="flex items-center justify-between border-t border-black/6 dark:border-white/8 px-6 py-3 text-xs text-[#8A8A8E]">
            <span className="tabular-nums">
              Page {safePage} of {totalPages} · {filtered.length} records
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
