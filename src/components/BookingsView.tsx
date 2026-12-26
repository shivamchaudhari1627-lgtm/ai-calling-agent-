import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Mic,
  Phone,
  PhoneIncoming,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import type {
  AgentConfig,
  BookingStatus,
  InboundBookingRecord,
  InboundRequestType,
  InboundUseCaseMode,
  ServerCapabilities,
} from '../types/calling';
import {
  BOOKINGS_SHEET_TAB_NAME,
  formatCallableIndianNumber,
  getDefaultInboundGreetingForLanguage,
  getDefaultInboundPromptForLanguage,
} from '../utils/inboundBookings';

interface BookingsViewProps {
  bookings: InboundBookingRecord[];
  totalInboundCalls: number;
  confirmedBookings: number;
  syncedToSheetCount: number;
  pendingSyncCount: number;
  connectedSpreadsheetId: string | null;
  connectedSheetTitle: string | null;
  bookingsSheetTab: string;
  bookingsSheetGid: number | null;
  bookingsSheetExists: boolean;
  lastSyncedAt: string | null;
  isSyncing: boolean;
  isGoogleAuthed: boolean;
  geminiConfigured: boolean;
  telephonyCallerId: string;
  capabilities: ServerCapabilities | null;
  agentConfig: AgentConfig;
  error: string | null;
  onUpdateConfig: (partial: Partial<AgentConfig>) => void;
  onSyncBookings: (ensureTab?: boolean) => Promise<void>;
  onStartInboundDemo: () => void;
  onOpenVoiceSettings: () => void;
  onDismissError: () => void;
}

const BOOKING_STATUS_FILTERS: ReadonlyArray<'ALL' | BookingStatus> = [
  'ALL',
  'Confirmed',
  'Follow-up',
  'Pending',
  'Cancelled',
];

const BOOKING_STATUS_BADGE: Record<BookingStatus, string> = {
  Confirmed:
    'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  'Follow-up': 'bg-[#F2511F]/12 text-[#F2511F] border-[#F2511F]/25',
  Pending:
    'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border-black/8 dark:border-white/10',
  Cancelled: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/25',
};

const REQUEST_TYPE_BADGE: Record<InboundRequestType, string> = {
  Reservation: 'bg-black/5 dark:bg-white/10 text-[#0B0B0C] dark:text-[#F5F5F7]',
  Order: 'bg-[#F2511F]/12 text-[#F2511F]',
  Booking: 'bg-black/5 dark:bg-white/10 text-[#8A8A8E]',
};

const USE_CASE_OPTIONS: ReadonlyArray<{ id: InboundUseCaseMode; label: string }> = [
  { id: 'both', label: 'Reservations & Orders' },
  { id: 'reservation', label: 'Reservations Only' },
  { id: 'order', label: 'Product Orders' },
];

export const BookingsView: React.FC<BookingsViewProps> = ({
  bookings,
  totalInboundCalls,
  confirmedBookings,
  syncedToSheetCount,
  pendingSyncCount,
  connectedSpreadsheetId,
  connectedSheetTitle,
  bookingsSheetTab,
  bookingsSheetGid,
  bookingsSheetExists,
  lastSyncedAt,
  isSyncing,
  isGoogleAuthed,
  geminiConfigured,
  telephonyCallerId,
  capabilities,
  agentConfig,
  error,
  onUpdateConfig,
  onSyncBookings,
  onStartInboundDemo,
  onOpenVoiceSettings,
  onDismissError,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [copiedUrlKey, setCopiedUrlKey] = useState<'dynamic' | 'wss' | null>(null);
  const [showTelephonyGuide, setShowTelephonyGuide] = useState(false);
  const pageSize = 15;

  const formattedNumber = useMemo(
    () => formatCallableIndianNumber(telephonyCallerId),
    [telephonyCallerId]
  );

  const sheetExternalUrl = useMemo(() => {
    if (!connectedSpreadsheetId) return null;
    const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      connectedSpreadsheetId
    )}/edit`;
    return bookingsSheetGid !== null ? `${base}#gid=${bookingsSheetGid}` : base;
  }, [connectedSpreadsheetId, bookingsSheetGid]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((item) => {
      if (statusFilter !== 'ALL' && item.bookingStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        item.customerName.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        (item.requestType || '').toLowerCase().includes(q) ||
        item.equipmentItem.toLowerCase().includes(q) ||
        item.detailsQuantity.toLowerCase().includes(q) ||
        item.preferredDateTime.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q)
      );
    });
  }, [bookings, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedBookings = filteredBookings.slice((safePage - 1) * pageSize, safePage * pageSize);

  const isSheetConnected = Boolean(connectedSpreadsheetId && connectedSheetTitle);
  const telephonyReady = Boolean(capabilities?.telephony.configured);
  const wsSecretReady = capabilities?.telephony.wsSecretConfigured !== false;
  const inboundActive = agentConfig.inboundEnabled && telephonyReady && geminiConfigured;

  const handleCopy = async (text: string, kind: 'phone' | 'dynamic' | 'wss') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'phone') {
        setCopiedPhone(true);
        window.setTimeout(() => setCopiedPhone(false), 1800);
      } else {
        setCopiedUrlKey(kind);
        window.setTimeout(() => setCopiedUrlKey(null), 1800);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSwitchUseCase = (nextMode: InboundUseCaseMode) => {
    const prevGreetingDefault = getDefaultInboundGreetingForLanguage(agentConfig.language, {
      businessName: agentConfig.inboundBusinessName,
      useCase: agentConfig.inboundUseCase,
    });
    const prevPromptDefault = getDefaultInboundPromptForLanguage(agentConfig.language, {
      businessName: agentConfig.inboundBusinessName,
      useCase: agentConfig.inboundUseCase,
    });

    const replaceGreeting =
      !agentConfig.inboundGreeting.trim() ||
      agentConfig.inboundGreeting.trim() === prevGreetingDefault.trim();
    const replacePrompt =
      !agentConfig.inboundPrompt.trim() ||
      agentConfig.inboundPrompt.trim() === prevPromptDefault.trim();

    onUpdateConfig({
      inboundUseCase: nextMode,
      ...(replaceGreeting
        ? {
            inboundGreeting: getDefaultInboundGreetingForLanguage(agentConfig.language, {
              businessName: agentConfig.inboundBusinessName,
              useCase: nextMode,
            }),
          }
        : {}),
      ...(replacePrompt
        ? {
            inboundPrompt: getDefaultInboundPromptForLanguage(agentConfig.language, {
              businessName: agentConfig.inboundBusinessName,
              useCase: nextMode,
            }),
          }
        : {}),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
            Inbound Bookings &amp; Orders
          </h2>
          <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#C7C7CC]">
            {isSheetConnected
              ? `Callers dialing your Plivo number can book reservations or place product orders, synced to "${connectedSheetTitle}" · ${bookingsSheetTab || BOOKINGS_SHEET_TAB_NAME}.`
              : 'Callers dialing your Plivo number can book reservations or place orders automatically, saved on server and synced to your Bookings tab once a sheet is connected.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sheetExternalUrl && bookingsSheetExists && (
            <a
              href={sheetExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="vd-btn-secondary h-11 px-4 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Bookings Sheet</span>
            </a>
          )}

          {isSheetConnected && (
            <button
              type="button"
              onClick={() => void onSyncBookings(!bookingsSheetExists)}
              disabled={isSyncing || !isGoogleAuthed}
              className="vd-btn-secondary h-11 px-4 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>
                {isSyncing
                  ? 'Syncing...'
                  : bookingsSheetExists
                    ? 'Sync Bookings Sheet'
                    : 'Create Bookings Tab'}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="btn-start-inbound-demo"
            onClick={onStartInboundDemo}
            disabled={!isGoogleAuthed || !geminiConfigured}
            title={
              !isGoogleAuthed
                ? 'Sign in with Google first to test the Inbound Booking Demo'
                : !geminiConfigured
                  ? 'GEMINI_API_KEY is required on the server'
                  : 'Simulate an inbound customer reservation or order call in your browser'
            }
            className="vd-btn-primary h-11 px-5 text-xs"
          >
            <Mic className="h-3.5 w-3.5" />
            <span>Test Inbound Demo</span>
          </button>
        </div>
      </div>

      {/* Active Inbound Phone Line Card */}
      <section
        aria-label="Active inbound phone line"
        data-testid="card-inbound-phone-line"
        className="vd-card p-6 space-y-5"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                  !agentConfig.inboundEnabled
                    ? 'border-black/10 dark:border-white/12 bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC]'
                    : inboundActive && wsSecretReady
                      ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'border-[#F2511F]/30 bg-[#F2511F]/12 text-[#F2511F]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    !agentConfig.inboundEnabled
                      ? 'bg-[#8A8A8E]'
                      : inboundActive && wsSecretReady
                        ? 'bg-emerald-500'
                        : 'bg-[#F2511F]'
                  }`}
                />
                {!agentConfig.inboundEnabled
                  ? 'Inbound Line Paused'
                  : !telephonyReady
                    ? 'Needs Plivo Credentials'
                    : !wsSecretReady
                      ? 'Add PLIVO_WS_SECRET to Answer Live Calls'
                      : 'Inbound Calling Active'}
              </span>

              <span className="text-xs text-[#8A8A8E]">
                {agentConfig.inboundBusinessName || 'VaaniDial'} · {agentConfig.language} ({agentConfig.voiceName})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div>
                <div className="text-xs text-[#8A8A8E]">
                  Customers can call this number to reserve or order
                </div>
                <div
                  data-testid="inbound-callable-number"
                  className="mt-0.5 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0B0B0C] dark:text-[#F5F5F7] font-mono tabular-nums"
                >
                  {formattedNumber.display || 'Sign in to view Plivo Number'}
                </div>
              </div>

              {formattedNumber.display && (
                <div className="flex items-center gap-2 pt-2 sm:pt-0">
                  <button
                    type="button"
                    onClick={() => void handleCopy(telephonyCallerId, 'phone')}
                    className="vd-btn-secondary h-9 px-3.5 text-xs"
                  >
                    {copiedPhone ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy Number</span>
                      </>
                    )}
                  </button>
                  {formattedNumber.telHref && (
                    <a
                      href={formattedNumber.telHref}
                      className="vd-btn-secondary h-9 px-3.5 text-xs"
                    >
                      <Phone className="h-3.5 w-3.5 text-[#F2511F]" />
                      <span>Call</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Controls: Activation Switch, Mode Switcher, Script Link */}
          <div className="flex flex-col gap-3 sm:items-end">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                role="switch"
                aria-checked={agentConfig.inboundEnabled}
                data-testid="toggle-inbound-enabled"
                onClick={() => onUpdateConfig({ inboundEnabled: !agentConfig.inboundEnabled })}
                className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-xs font-medium transition-colors ${
                  agentConfig.inboundEnabled
                    ? 'border-[#0B0B0C] bg-[#0B0B0C] text-white dark:border-white dark:bg-white dark:text-[#0B0B0C]'
                    : 'border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] text-[#3A3A3C] dark:text-[#C7C7CC]'
                }`}
              >
                <span>{agentConfig.inboundEnabled ? 'Inbound Active' : 'Paused'}</span>
              </button>

              <button
                type="button"
                onClick={onOpenVoiceSettings}
                className="vd-btn-secondary h-9 px-3.5 text-xs"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Menu &amp; Script</span>
              </button>
            </div>

            <div
              aria-label="Inbound call handling mode"
              className="inline-flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8"
            >
              {USE_CASE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`inbound-mode-${opt.id}`}
                  onClick={() => handleSwitchUseCase(opt.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    agentConfig.inboundUseCase === opt.id
                      ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Plivo Inbound Flow Setup Toggle & URLs */}
        <div className="border-t border-black/6 dark:border-white/8 pt-4">
          <button
            type="button"
            onClick={() => setShowTelephonyGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#F2511F] transition-colors"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${showTelephonyGuide ? 'rotate-180' : ''}`}
            />
            <span>Plivo Inbound Flow Setup (Connect Plivo Number {formattedNumber.display || telephonyCallerId || ''})</span>
          </button>

          {showTelephonyGuide && (
            <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                    Answer URL (Plivo Application → Answer URL)
                  </span>
                  {capabilities?.telephony.answerUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(capabilities.telephony.answerUrl || '', 'dynamic')
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:text-[#F2511F]"
                    >
                      {copiedUrlKey === 'dynamic' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>
                <div className="rounded-xl border border-black/6 dark:border-white/8 bg-white dark:bg-[#151517] px-3 py-2 font-mono text-[11px] text-[#3A3A3C] dark:text-[#C7C7CC] break-all">
                  {capabilities?.telephony.answerUrl || 'Sign in to load public Answer URL'}
                </div>
                <p className="text-[11px] text-[#8A8A8E] leading-relaxed">
                  In Plivo Console → Voice → Applications, set Answer URL to this endpoint (POST) and Hangup URL to{' '}
                  <span className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7]">
                    {capabilities?.telephony.webhookUrl || '/api/telephony/webhook'}
                  </span>
                  . VaaniDial returns bidirectional PCM16 <span className="font-mono">&lt;Stream&gt;</span> XML automatically.
                </p>
              </div>

              <div className="rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                    Audio Stream WebSocket URL
                  </span>
                  {capabilities?.telephony.streamWsUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(capabilities.telephony.streamWsUrl || '', 'wss')
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:text-[#F2511F]"
                    >
                      {copiedUrlKey === 'wss' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>
                <div className="rounded-xl border border-black/6 dark:border-white/8 bg-white dark:bg-[#151517] px-3 py-2 font-mono text-[11px] text-[#3A3A3C] dark:text-[#C7C7CC] break-all">
                  {capabilities?.telephony.streamWsUrl || 'Sign in to load WebSocket URL'}
                </div>
                <p className="text-[11px] text-[#8A8A8E] leading-relaxed">
                  {wsSecretReady
                    ? 'WebSocket secret (?secret=) is active and automatically appended inside the Answer XML.'
                    : 'Set PLIVO_WS_SECRET in server environment variables so Plivo WebSocket connections authenticate cleanly.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-[16px] border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300 leading-relaxed"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss bookings error"
            className="rounded-full p-1 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="vd-card p-5 space-y-1.5">
          <div className="text-xs font-medium text-[#8A8A8E]">Total Inbound Calls</div>
          <div
            data-testid="kpi-inbound-calls"
            className="font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums text-right"
          >
            {totalInboundCalls}
          </div>
          <div className="text-xs text-[#8A8A8E] text-right truncate">
            {formattedNumber.display ? `Line ${formattedNumber.display}` : 'Direct Voicebot stream'}
          </div>
        </div>

        <div className="vd-card p-5 space-y-1.5">
          <div className="text-xs font-medium text-[#8A8A8E]">Confirmed Bookings &amp; Orders</div>
          <div
            data-testid="kpi-confirmed-bookings"
            className="font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums text-right"
          >
            {confirmedBookings}
          </div>
          <div className="text-xs font-medium text-[#F2511F] text-right tabular-nums">
            ▲ {bookings.length} total captured
          </div>
        </div>

        <div className="vd-card p-5 space-y-1.5">
          <div className="text-xs font-medium text-[#8A8A8E]">Synced to Sheet</div>
          <div
            data-testid="kpi-synced-bookings"
            className="font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums text-right"
          >
            {syncedToSheetCount}
          </div>
          <div className="text-xs text-[#8A8A8E] text-right truncate">
            {isSheetConnected
              ? `${bookingsSheetTab || BOOKINGS_SHEET_TAB_NAME} tab`
              : 'Connect sheet to sync'}
          </div>
        </div>

        <div className="vd-card p-5 space-y-1.5">
          <div className="text-xs font-medium text-[#8A8A8E]">Pending Sheet Sync</div>
          <div
            data-testid="kpi-pending-bookings"
            className={`font-display text-3xl font-semibold tabular-nums text-right ${
              pendingSyncCount > 0 ? 'text-[#F2511F]' : 'text-[#0B0B0C] dark:text-[#F5F5F7]'
            }`}
          >
            {pendingSyncCount}
          </div>
          <div className="text-xs text-[#8A8A8E] text-right tabular-nums">
            {lastSyncedAt ? `Updated ${lastSyncedAt}` : 'Saved on server'}
          </div>
        </div>
      </div>

      {/* Live Bookings Table */}
      <section className="vd-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-black/6 dark:border-white/8 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit">
            {BOOKING_STATUS_FILTERS.map((status) => (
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
                {status === 'ALL' ? `All (${bookings.length})` : status}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8A8E]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              aria-label="Search inbound bookings"
              placeholder="Search customer, phone, item..."
              className="vd-input w-full pl-10 pr-4 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-[580px]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#FAF9F7] dark:bg-[#1D1D20] border-b border-black/6 dark:border-white/8">
              <tr className="text-xs font-medium text-[#8A8A8E]">
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">Timestamp</th>
                <th className="py-3 px-3 whitespace-nowrap">Customer Name</th>
                <th className="py-3 px-3 whitespace-nowrap">Phone Number</th>
                <th className="py-3 px-3 whitespace-nowrap">Equipment / Item</th>
                <th className="py-3 px-3 whitespace-nowrap">Details / Quantity</th>
                <th className="py-3 px-3 whitespace-nowrap">Preferred Date &amp; Time</th>
                <th className="py-3 px-3 whitespace-nowrap">Booking Status</th>
                <th className="py-3 pl-3 pr-6 whitespace-nowrap">Call Summary</th>
              </tr>
            </thead>
            {pagedBookings.length > 0 && (
              <tbody className="divide-y divide-black/6 dark:divide-white/8 text-sm">
                {pagedBookings.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[#FAF9F7]/70 dark:hover:bg-white/3 transition-colors"
                  >
                    <td className="py-3.5 pl-6 pr-3 font-mono text-xs text-[#8A8A8E] tabular-nums whitespace-nowrap">
                      {item.timestamp || '—'}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                        {item.customerName}
                      </div>
                      {item.callSid && (
                        <div className="font-mono text-[11px] text-[#8A8A8E] truncate max-w-[140px]">
                          {item.callSid.startsWith('inbound_demo_')
                            ? 'Inbound Demo'
                            : 'Plivo Call'}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-xs text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums whitespace-nowrap">
                      {item.phone || '—'}
                    </td>
                    <td className="py-3.5 px-3 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] max-w-[220px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {item.requestType && (
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${REQUEST_TYPE_BADGE[item.requestType]}`}
                          >
                            {item.requestType}
                          </span>
                        )}
                        <span className="truncate" title={item.equipmentItem}>
                          {item.equipmentItem}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] max-w-[200px]">
                      <div className="truncate" title={item.detailsQuantity}>
                        {item.detailsQuantity || '—'}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-nowrap">
                      {item.preferredDateTime || '—'}
                    </td>
                    <td className="py-3.5 px-3 text-xs whitespace-nowrap space-y-1">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${BOOKING_STATUS_BADGE[item.bookingStatus]}`}
                      >
                        {item.bookingStatus}
                      </span>
                      <div className="text-[11px] text-[#8A8A8E]">
                        {item.sheetSynced ? 'Synced to Sheet' : 'Saved on Server'}
                      </div>
                    </td>
                    <td className="py-3.5 pl-3 pr-6 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] max-w-xs">
                      <div className="line-clamp-2" title={item.summary}>
                        {item.summary || '—'}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>

        {filteredBookings.length === 0 && (
          <div className="px-6 py-14 text-center">
            <div className="mx-auto max-w-md space-y-2">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] border border-black/8 dark:border-white/10 text-[#8A8A8E]">
                {bookings.length === 0 ? (
                  <PhoneIncoming className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <div className="font-display text-sm font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                {bookings.length === 0 ? 'No Inbound Bookings Yet' : 'No Matching Bookings'}
              </div>
              <p className="text-xs text-[#8A8A8E] leading-relaxed">
                {bookings.length === 0
                  ? `When a customer dials your Plivo number${
                      telephonyCallerId ? ` (${telephonyCallerId})` : ''
                    } or you run an Inbound Booking Demo, VaaniDial captures their booking and syncs it to "${BOOKINGS_SHEET_TAB_NAME}".`
                  : 'No bookings match your current status filter or search query.'}
              </p>
            </div>
          </div>
        )}

        {filteredBookings.length > pageSize && (
          <div className="flex items-center justify-between border-t border-black/6 dark:border-white/8 px-6 py-3 text-xs text-[#8A8A8E]">
            <span className="tabular-nums">
              Page {safePage} of {totalPages} · {filteredBookings.length} bookings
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
