import React, { useEffect, useState } from 'react';
import { Mic, PhoneOutgoing, ShieldCheck, X } from 'lucide-react';
import type { ConversationLanguage, SheetCustomer } from '../types/calling';

export type CallDeliveryChannel = 'phone' | 'voice-demo';

export interface OutboundAuthRequest {
  mode: 'single' | 'retry' | 'bulk';
  defaultChannel: CallDeliveryChannel;
  exotelConfigured: boolean;
  geminiConfigured: boolean;
  customers: SheetCustomer[];
  sheetTitle: string;
  sheetTab: string;
  language: ConversationLanguage;
  voiceName: string;
  onConfirm: (channel: CallDeliveryChannel) => Promise<void>;
}

interface CallAuthModalProps {
  request: OutboundAuthRequest | null;
  onClose: () => void;
}

export const CallAuthModal: React.FC<CallAuthModalProps> = ({ request, onClose }) => {
  const [channel, setChannel] = useState<CallDeliveryChannel>('phone');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    setError(null);
    if (request.mode === 'bulk') {
      setChannel('phone');
    } else if (request.defaultChannel === 'phone' && !request.exotelConfigured && request.geminiConfigured) {
      setChannel('voice-demo');
    } else {
      setChannel(request.defaultChannel);
    }
  }, [request]);

  if (!request) return null;

  const isBulk = request.mode === 'bulk';
  const isRetry = request.mode === 'retry';
  const isVoiceDemo = !isBulk && channel === 'voice-demo';
  const firstCustomer = request.customers[0];

  const title = isBulk
    ? `Authorize Bulk Calling (${request.customers.length} Eligible Customers)`
    : isVoiceDemo
      ? `Start Live Voice Demo for ${firstCustomer?.name || 'Customer'}`
      : isRetry
        ? `Authorize Retry Call for ${firstCustomer?.name || 'Customer'}`
        : `Confirm Outbound AI Call`;

  const description = isBulk
    ? `Each customer will be re-verified against your live Google Sheet ("${request.sheetTitle}" / ${request.sheetTab}) before dialing, and their Call Status column will be updated automatically after every call.`
    : isVoiceDemo
      ? `Verifies Row #${firstCustomer?.rowNumber} in your live Google Sheet, then opens a real-time ${request.language} AI voice call directly in your browser speakers and microphone. When you end the call, the AI summary and status write back to "${request.sheetTab}".`
      : isRetry
        ? `This customer already has status "${firstCustomer?.status}". Confirm that you explicitly authorize a retry call and updating their Call Status in "${request.sheetTab}".`
        : `The backend will verify Row #${firstCustomer?.rowNumber} in your live Google Sheet before dialing and will update the Call Status column in "${request.sheetTab}" when the call completes.`;

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await request.onConfirm(isBulk ? 'phone' : channel);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/45 p-4"
    >
      <div className="w-full max-w-lg rounded-lg border border-zinc-200 bg-white">
        <div className="flex items-start justify-between border-b border-zinc-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-zinc-900 shrink-0" />
            <h2
              id="call-auth-title"
              className="font-display text-sm font-semibold text-zinc-900"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close confirmation dialog"
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">
          {!isBulk && (
            <div className="grid grid-cols-2 gap-2 rounded-md bg-zinc-100 p-1">
              <button
                type="button"
                disabled={!request.exotelConfigured || submitting}
                onClick={() => setChannel('phone')}
                className={`inline-flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  channel === 'phone'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <PhoneOutgoing className="h-3.5 w-3.5" />
                Phone Call (Exotel)
              </button>
              <button
                type="button"
                disabled={!request.geminiConfigured || submitting}
                onClick={() => setChannel('voice-demo')}
                className={`inline-flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  channel === 'voice-demo'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                Live Voice (Browser)
              </button>
            </div>
          )}

          <p className="text-sm text-zinc-600 leading-relaxed">{description}</p>

          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">Google Sheet</span>
              <span className="font-medium text-zinc-900 truncate">
                {request.sheetTitle} · {request.sheetTab}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">AI Conversation</span>
              <span className="font-medium text-zinc-900">
                {request.language} · {request.voiceName}
              </span>
            </div>

            {!isBulk && firstCustomer && (
              <>
                <div className="flex items-center justify-between gap-4 border-t border-zinc-200 pt-2">
                  <span className="text-zinc-500">Customer (Row #{firstCustomer.rowNumber})</span>
                  <span className="font-medium text-zinc-900">
                    {firstCustomer.name || 'Unnamed'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-zinc-500">Verified Sheet Phone</span>
                  <span className="font-mono text-zinc-900 tabular-nums">
                    {firstCustomer.normalizedPhone}
                  </span>
                </div>
              </>
            )}

            {isBulk && (
              <div className="border-t border-zinc-200 pt-2">
                <div className="text-zinc-500 mb-1.5">
                  Customers queued ({request.customers.length}):
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 font-mono text-[11px] text-zinc-700">
                  {request.customers.slice(0, 8).map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-sans text-zinc-800">
                        #{c.rowNumber} {c.name || 'Unnamed'}
                      </span>
                      <span className="tabular-nums shrink-0">{c.normalizedPhone}</span>
                    </div>
                  ))}
                  {request.customers.length > 8 && (
                    <div className="font-sans text-zinc-500 pt-1">
                      +{request.customers.length - 8} more verified sheet rows
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-zinc-200 px-5 py-3.5 bg-zinc-50/70 rounded-b-lg">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors"
          >
            {isVoiceDemo ? (
              <Mic className="h-3.5 w-3.5" />
            ) : (
              <PhoneOutgoing className="h-3.5 w-3.5" />
            )}
            {submitting
              ? 'Verifying Sheet...'
              : isBulk
                ? `Start Calling (${request.customers.length})`
                : isVoiceDemo
                  ? 'Start Live Voice Demo'
                  : isRetry
                    ? 'Authorize Retry Call'
                    : 'Verify & Place Call'}
          </button>
        </div>
      </div>
    </div>
  );
};
