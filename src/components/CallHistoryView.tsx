import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, Search } from 'lucide-react';
import type { CallDirection, CallHistoryEntry, CallStatus } from '../types/calling';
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
  const [directionFilter, setDirectionFilter] = useState<'ALL' | CallDirection>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | CallStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSid, setExpandedSid] = useState<string | null>(null);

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
    return history.filter((item) => {
      const dir: CallDirection = item.callDirection === 'inbound' ? 'inbound' : 'outbound';
      if (directionFilter !== 'ALL' && dir !== directionFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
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
  }, [history, directionFilter, statusFilter, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Call History
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Recorded outbound &amp; inbound AI call outcomes, booking details, timestamps, durations, summaries, and Google Sheet sync status.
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
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-5 py-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div
                aria-label="Filter calls by direction"
                className="flex items-center gap-1 rounded-md bg-zinc-100 p-1 w-fit"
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
                    onClick={() => setDirectionFilter(opt.id)}
                    className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      directionFilter === opt.id
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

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
                    {status === 'ALL' ? 'All Statuses' : status}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative w-full lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search call history"
                placeholder="Search customer, phone, item..."
                className="w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
              />
            </div>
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
            {filtered.length > 0 && (
              <tbody className="divide-y divide-zinc-100 text-sm">
                {filtered.map((item) => {
                  const isExpanded = expandedSid === item.callSid;
                  const isInbound = item.callDirection === 'inbound';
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
                      <tr className="hover:bg-zinc-50/70 transition-colors">
                        <td className="py-3 pl-5 pr-3 font-mono text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                          {item.startedAt}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium text-zinc-900">{item.customerName}</div>
                          <div className="text-[11px] text-zinc-500">
                            {isInbound ? (
                              <span className="text-emerald-700 font-medium">
                                Inbound{item.bookingDetails ? ` · ${item.bookingDetails.equipmentItem}` : ' · Direct ExoPhone'}
                              </span>
                            ) : (
                              <>
                                Outbound · Row #{item.rowNumber}
                                {item.company ? ` · ${item.company}` : ''}
                              </>
                            )}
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
                          <div className="text-[11px] text-zinc-400">{syncLabel}</div>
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
                                  Mode:{' '}
                                  <span className="font-medium text-zinc-800">
                                    {isInbound ? 'Inbound Booking' : 'Outbound Campaign'}
                                  </span>
                                </span>
                                <span>
                                  Call SID: <span className="font-mono text-zinc-800">{item.callSid}</span>
                                </span>
                                {item.endedAt && <span>Ended: {item.endedAt}</span>}
                                {item.interestAnalysis?.interested && (
                                  <span className="text-emerald-700 font-medium">
                                    Interested ({item.interestAnalysis.interestLevel})
                                    {item.interestedSheetSynced ? ' · Logged to Interested Sheet' : ''}
                                  </span>
                                )}
                                {item.error && (
                                  <span className="text-red-700">Error: {item.error}</span>
                                )}
                              </div>

                              {item.bookingDetails && (
                                <div className="border-t border-zinc-200 pt-2.5 space-y-1.5">
                                  <div className="text-[11px] font-medium text-zinc-500">
                                    Captured Inbound Booking
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-zinc-800">
                                    <div>
                                      <span className="text-zinc-500 block text-[11px]">Equipment / Item</span>
                                      <span className="font-medium text-zinc-900">
                                        {item.bookingDetails.equipmentItem}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-zinc-500 block text-[11px]">Details / Quantity</span>
                                      <span>{item.bookingDetails.detailsQuantity || '—'}</span>
                                    </div>
                                    <div>
                                      <span className="text-zinc-500 block text-[11px]">Preferred Date &amp; Time</span>
                                      <span>{item.bookingDetails.preferredDateTime || '—'}</span>
                                    </div>
                                    <div>
                                      <span className="text-zinc-500 block text-[11px]">Booking Status</span>
                                      <span className="font-medium text-emerald-700">
                                        {item.bookingDetails.bookingStatus}
                                        {item.bookingSheetSynced ? ' · Synced to Sheet' : ''}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {item.interestAnalysis?.interested &&
                                item.interestAnalysis.interests.length > 0 && (
                                  <div className="border-t border-zinc-200 pt-2.5 space-y-1">
                                    <div className="text-[11px] font-medium text-zinc-500">
                                      Extracted Equipment Interests
                                    </div>
                                    <div className="space-y-1 text-xs text-zinc-800">
                                      {item.interestAnalysis.interests.map((interest) => (
                                        <div key={interest.category}>
                                          <span className="font-medium text-zinc-900">
                                            {interest.category}:
                                          </span>{' '}
                                          <span>{interest.equipment}</span>
                                          {interest.notes && (
                                            <span className="text-zinc-500"> · {interest.notes}</span>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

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
                })}
              </tbody>
            )}
          </table>
        </div>

        {filtered.length === 0 && (
          <div className="px-6 py-14 text-center">
            <div className="mx-auto max-w-md space-y-1.5">
              <div className="font-display text-sm font-semibold text-zinc-900">
                {history.length === 0 ? 'No Calls Recorded Yet' : 'No Matching Calls'}
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                {history.length === 0
                  ? 'Once you initiate outbound calls from your Google Sheet or receive inbound booking calls on your ExoPhone, results, durations, bookings, and AI transcripts will appear here automatically.'
                  : 'No calls match your current direction, status, or search filter.'}
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

