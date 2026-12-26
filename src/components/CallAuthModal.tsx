import React, { useEffect, useMemo, useState } from 'react';
import { Flame, Mic, PhoneOutgoing, ShieldCheck, X } from 'lucide-react';
import type {
  BulkQueueOrder,
  CallHistoryEntry,
  ConversationLanguage,
  SheetCustomer,
} from '../types/calling';
import {
  buildLatestCallByPhoneMap,
  formatLeadTierLabel,
  resolveCustomerLeadInfo,
  sortCustomersSmartOrder,
} from '../utils/leadScoring';

export type CallDeliveryChannel = 'phone' | 'voice-demo';
export type BulkDispatchMode = 'simultaneous' | 'sequential';

export interface OutboundAuthRequest {
  mode: 'single' | 'retry' | 'bulk';
  defaultChannel: CallDeliveryChannel;
  defaultBulkMode?: BulkDispatchMode;
  defaultQueueOrder?: BulkQueueOrder;
  groupLabel?: string;
  includePreviouslyCalled?: boolean;
  telephonyConfigured: boolean;
  geminiConfigured: boolean;
  customers: SheetCustomer[];
  callHistory?: CallHistoryEntry[];
  sheetTitle: string;
  sheetTab: string;
  language: ConversationLanguage;
  voiceName: string;
  onConfirm: (
    channel: CallDeliveryChannel,
    bulkMode?: BulkDispatchMode,
    queueOrder?: BulkQueueOrder
  ) => Promise<void>;
}

interface CallAuthModalProps {
  request: OutboundAuthRequest | null;
  onClose: () => void;
}

export const CallAuthModal: React.FC<CallAuthModalProps> = ({ request, onClose }) => {
  const [channel, setChannel] = useState<CallDeliveryChannel>('phone');
  const [bulkMode, setBulkMode] = useState<BulkDispatchMode>('simultaneous');
  const [queueOrder, setQueueOrder] = useState<BulkQueueOrder>('smart');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    setError(null);
    if (request.mode === 'bulk') {
      setChannel('phone');
      setBulkMode(request.defaultBulkMode ?? 'simultaneous');
      setQueueOrder(request.defaultQueueOrder ?? 'smart');
    } else if (request.defaultChannel === 'phone' && !request.telephonyConfigured && request.geminiConfigured) {
      setChannel('voice-demo');
    } else {
      setChannel(request.defaultChannel);
    }
  }, [request]);

  const latestByPhone = useMemo(
    () => buildLatestCallByPhoneMap(request?.callHistory ?? []),
    [request?.callHistory]
  );

  const orderedCustomers = useMemo(() => {
    if (!request) return [];
    if (request.mode !== 'bulk' || queueOrder !== 'smart') {
      return request.customers;
    }
    return sortCustomersSmartOrder(request.customers, request.callHistory ?? []);
  }, [request, queueOrder]);

  const tierBreakdown = useMemo(() => {
    const counts = { hot: 0, warm: 0, cold: 0, unscored: 0 };
    for (const c of orderedCustomers) {
      const info = resolveCustomerLeadInfo(c, latestByPhone);
      if (info.tier === 'hot') counts.hot += 1;
      else if (info.tier === 'warm') counts.warm += 1;
      else if (info.tier === 'cold') counts.cold += 1;
      else counts.unscored += 1;
    }
    return counts;
  }, [orderedCustomers, latestByPhone]);

  if (!request) return null;

  const isBulk = request.mode === 'bulk';
  const isRetry = request.mode === 'retry';
  const isVoiceDemo = !isBulk && channel === 'voice-demo';
  const firstCustomer = orderedCustomers[0];
  const memberNoun = orderedCustomers.length === 1 ? 'Member' : 'Members';

  const title = isBulk
    ? request.groupLabel
      ? `Authorize Calling ${request.groupLabel} (${orderedCustomers.length} ${memberNoun})`
      : `Authorize Bulk Calling (${orderedCustomers.length} Eligible Customers)`
    : isVoiceDemo
      ? `Start Live Voice Demo for ${firstCustomer?.name || 'Customer'}`
      : isRetry
        ? `Authorize Retry Call for ${firstCustomer?.name || 'Customer'}`
        : `Confirm Outbound AI Call`;

  const description = isBulk
    ? bulkMode === 'simultaneous'
      ? `All ${orderedCustomers.length} verified ${request.groupLabel ? `${request.groupLabel.toLowerCase()} ` : ''}members from "${request.sheetTitle}" (${request.sheetTab}) will be dialed simultaneously (up to 5 active calls at a time)${queueOrder === 'smart' ? ' prioritized Hot → Warm → Cold → Unscored' : ' in Sheet row order'}, and each Call Status row will update automatically in your Google Sheet.`
      : `Each member from "${request.sheetTitle}" (${request.sheetTab}) will be re-verified against your live Google Sheet and dialed one-by-one${queueOrder === 'smart' ? ' (Hot leads first)' : ' (Sheet order)'} with your configured inter-call gap.`
    : isVoiceDemo
      ? `Verifies Row #${firstCustomer?.rowNumber} in your live Google Sheet, then opens a real-time ${request.language} AI voice call directly in your browser speakers and microphone. When you end the call, the AI summary and status write back to "${request.sheetTab}".`
      : isRetry
        ? `This customer already has status "${firstCustomer?.status}". Confirm that you explicitly authorize a retry call and updating their Call Status in "${request.sheetTab}".`
        : `The backend will verify Row #${firstCustomer?.rowNumber} in your live Google Sheet before dialing and will update the Call Status column in "${request.sheetTab}" when the call completes.`;

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await request.onConfirm(
        isBulk ? 'phone' : channel,
        isBulk ? bulkMode : undefined,
        isBulk ? queueOrder : undefined
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start call.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="call-auth-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-lg rounded-[20px] border border-black/8 dark:border-white/10 bg-white dark:bg-[#151517] shadow-[0_24px_70px_rgba(0,0,0,0.2)] overflow-hidden">
        <div className="flex items-start justify-between border-b border-black/6 dark:border-white/8 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F2511F]/12 text-[#F2511F] shrink-0">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2
              id="call-auth-title"
              className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close confirmation dialog"
            className="rounded-full p-1.5 text-[#8A8A8E] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#0B0B0C] dark:hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {!isBulk ? (
            <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8">
              <button
                type="button"
                disabled={!request.telephonyConfigured || submitting}
                onClick={() => setChannel('phone')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium transition-colors disabled:opacity-45 ${
                  channel === 'phone'
                    ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                    : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                }`}
              >
                <PhoneOutgoing className="h-3.5 w-3.5" />
                Phone Call (Plivo)
              </button>
              <button
                type="button"
                disabled={!request.geminiConfigured || submitting}
                onClick={() => setChannel('voice-demo')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium transition-colors disabled:opacity-45 ${
                  channel === 'voice-demo'
                    ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                    : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                Live Voice (Browser)
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setBulkMode('simultaneous')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium transition-colors ${
                    bulkMode === 'simultaneous'
                      ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  Call All At Once
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setBulkMode('sequential')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium transition-colors ${
                    bulkMode === 'sequential'
                      ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  One-by-One (With Gap)
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setQueueOrder('smart')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    queueOrder === 'smart'
                      ? 'bg-[#F2511F] text-white'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  Smart Order (Hot first)
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setQueueOrder('sheet')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    queueOrder === 'sheet'
                      ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  Sheet Row Order
                </button>
              </div>
            </div>
          )}

          <p className="text-sm text-[#3A3A3C] dark:text-[#C7C7CC] leading-relaxed">
            {description}
          </p>

          <div className="rounded-[14px] border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#8A8A8E]">Google Sheet</span>
              <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7] truncate">
                {request.sheetTitle} · {request.sheetTab}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#8A8A8E]">AI Conversation</span>
              <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                {request.language} · {request.voiceName}
              </span>
            </div>

            {isBulk && request.groupLabel && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#8A8A8E]">Selected Group</span>
                <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                  {request.groupLabel}
                  {request.includePreviouslyCalled ? ' (incl. previously called)' : ' (pending only)'}
                </span>
              </div>
            )}

            {isBulk && (tierBreakdown.hot > 0 || tierBreakdown.warm > 0 || tierBreakdown.cold > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {tierBreakdown.hot > 0 && (
                  <span className="inline-flex items-center rounded-full bg-[#F2511F]/12 text-[#F2511F] px-2 py-0.5 text-[10px] font-semibold">
                    Hot: {tierBreakdown.hot}
                  </span>
                )}
                {tierBreakdown.warm > 0 && (
                  <span className="inline-flex items-center rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[10px] font-semibold">
                    Warm: {tierBreakdown.warm}
                  </span>
                )}
                {tierBreakdown.cold > 0 && (
                  <span className="inline-flex items-center rounded-full bg-slate-500/12 text-slate-700 dark:text-slate-300 px-2 py-0.5 text-[10px] font-semibold">
                    Cold: {tierBreakdown.cold}
                  </span>
                )}
                {tierBreakdown.unscored > 0 && (
                  <span className="inline-flex items-center rounded-full bg-black/6 dark:bg-white/10 text-[#8A8A8E] px-2 py-0.5 text-[10px] font-medium">
                    Unscored: {tierBreakdown.unscored}
                  </span>
                )}
              </div>
            )}

            {!isBulk && firstCustomer && (
              <>
                <div className="flex items-center justify-between gap-4 border-t border-black/6 dark:border-white/8 pt-2">
                  <span className="text-[#8A8A8E]">Customer (Row #{firstCustomer.rowNumber})</span>
                  <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                    {firstCustomer.name || 'Unnamed'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#8A8A8E]">Verified Sheet Phone</span>
                  <span className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
                    {firstCustomer.normalizedPhone}
                  </span>
                </div>
              </>
            )}

            {isBulk && (
              <div className="border-t border-black/6 dark:border-white/8 pt-2">
                <div className="text-[#8A8A8E] mb-1.5">
                  Members queued ({orderedCustomers.length}):
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1 font-mono text-[11px] text-[#3A3A3C] dark:text-[#C7C7CC]">
                  {orderedCustomers.slice(0, 10).map((c) => {
                    const groupTag =
                      c.gender === 'male' ? 'Men' : c.gender === 'female' ? 'Women' : '';
                    const leadInfo = resolveCustomerLeadInfo(c, latestByPhone);
                    return (
                      <div key={c.id} className="flex items-center justify-between gap-2">
                        <span className="truncate font-sans text-[#0B0B0C] dark:text-[#F5F5F7]">
                          #{c.rowNumber} {c.name || 'Unnamed'}
                          {groupTag && (
                            <span className="ml-1.5 text-[10px] text-[#8A8A8E]">
                              · {groupTag}
                            </span>
                          )}
                          {leadInfo.tier && (
                            <span
                              className={`ml-1.5 inline-flex items-center rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                                leadInfo.tier === 'hot'
                                  ? 'bg-[#F2511F]/12 text-[#F2511F]'
                                  : leadInfo.tier === 'warm'
                                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                                    : 'bg-slate-500/12 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {formatLeadTierLabel(leadInfo.tier)}
                              {typeof leadInfo.score === 'number' ? ` ${leadInfo.score}` : ''}
                            </span>
                          )}
                        </span>
                        <span className="tabular-nums shrink-0">{c.normalizedPhone}</span>
                      </div>
                    );
                  })}
                  {orderedCustomers.length > 10 && (
                    <div className="font-sans text-[#8A8A8E] pt-1">
                      +{orderedCustomers.length - 10} more verified sheet rows
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-[12px] border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-black/6 dark:border-white/8 px-6 py-4 bg-[#FAF9F7] dark:bg-[#111113]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="vd-btn-secondary h-10 px-4 text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className="vd-btn-primary h-10 px-5 text-xs"
          >
            {isVoiceDemo ? (
              <Mic className="h-3.5 w-3.5" />
            ) : (
              <PhoneOutgoing className="h-3.5 w-3.5" />
            )}
            <span>
              {submitting
                ? 'Verifying Sheet...'
                : isBulk
                  ? bulkMode === 'simultaneous'
                    ? `Call ${request.groupLabel || 'All'} Now (${request.customers.length})`
                    : `Start Calling (${request.customers.length})`
                  : isVoiceDemo
                    ? 'Start Live Voice Demo'
                    : isRetry
                      ? 'Authorize Retry Call'
                      : 'Verify & Place Call'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
