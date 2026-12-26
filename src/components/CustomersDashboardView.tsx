import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Flame,
  Loader2,
  Mail,
  MessageSquare,
  Mic,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Users,
  X,
} from 'lucide-react';
import type {
  AgentConfig,
  CallHistoryEntry,
  CallStatus,
  EquipmentInterestAnalytics,
  InboundBookingRecord,
  LeadTier,
  MemberGender,
  ServerCapabilities,
  SheetColumnMap,
  SheetCustomer,
} from '../types/calling';
import { CALL_STATUSES } from '../utils/sheetSchema';
import {
  buildLatestCallByPhoneMap,
  formatLeadTierLabel,
  resolveCustomerLeadInfo,
  sortCustomersSmartOrder,
} from '../utils/leadScoring';
import {
  getCallGroupLabel,
  selectCallableGroupCustomers,
  type CallGroupTarget,
} from '../utils/memberGrouping';
import { isValidEmailAddress } from '../utils/email';
import { GoogleSignInButton } from './GoogleSignInButton';

export interface GroupCallStartOptions {
  group: CallGroupTarget;
  groupLabel: string;
  includePreviouslyCalled: boolean;
}

interface CustomersDashboardViewProps {
  customers: SheetCustomer[];
  callHistory?: CallHistoryEntry[];
  columnMap: SheetColumnMap | null;
  spreadsheetUrlInput: string;
  connectedSheetTitle: string | null;
  connectedTab: string;
  availableTabs: string[];
  lastSyncedAt: string | null;
  isGoogleAuthed: boolean;
  googleUserEmail: string | null;
  isGoogleSigningIn: boolean;
  isSyncing: boolean;
  sheetError: string | null;
  callError: string | null;
  activeCallBanner: string | null;
  bulkRunning: boolean;
  cooldownRemaining: number;
  agentConfig: AgentConfig;
  capabilities: ServerCapabilities | null;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onChangeSheetUrl: (val: string) => void;
  onChangeTab: (tab: string) => void;
  onSyncSheet: (overrideTab?: string) => Promise<void>;
  onCallSingleCustomer: (
    customer: SheetCustomer,
    isRetry: boolean,
    channel: 'phone' | 'voice-demo'
  ) => void;
  onStartBulkCalling: (
    eligibleCustomers: SheetCustomer[],
    options: GroupCallStartOptions
  ) => void;
  onStopBulkCalling: () => void;
  onResetStuckStatus: (customer: SheetCustomer) => void;
  onDismissSheetError?: () => void;
  onDismissCallError?: () => void;
  interestAnalytics?: EquipmentInterestAnalytics;
  onOpenInterestAnalytics?: () => void;
  inboundSummary?: {
    totalInboundCalls: number;
    confirmedBookings: number;
    pendingSyncCount: number;
    recentBookings: InboundBookingRecord[];
  };
  onOpenBookings?: () => void;
  onStartInboundDemo?: () => void;
  onOpenWhatsAppAll?: () => void;
  onOpenWhatsAppSingle?: (customer: SheetCustomer) => void;
  onOpenEmailAll?: () => void;
  onOpenEmailSingle?: (customer: SheetCustomer) => void;
}

const STATUS_BADGE: Record<CallStatus, string> = {
  Pending: 'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border-black/8 dark:border-white/10',
  Calling: 'bg-[#F2511F]/12 text-[#F2511F] border-[#F2511F]/25',
  Completed: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  'No Answer': 'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border-black/8 dark:border-white/10',
  Busy: 'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border-black/8 dark:border-white/10',
  Failed: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/25',
};

const GENDER_SOURCE_HINT: Record<SheetCustomer['genderSource'], string> = {
  column: 'Detected from Gender/Title column',
  salutation: 'Detected from name salutation',
  name: 'Auto-detected from member name',
  notes: 'Detected from member details',
  unknown: 'Not auto-classified (still included in Call Everyone)',
};

export const CustomersDashboardView: React.FC<CustomersDashboardViewProps> = ({
  customers,
  callHistory = [],
  columnMap,
  spreadsheetUrlInput,
  connectedSheetTitle,
  connectedTab,
  availableTabs,
  lastSyncedAt,
  isGoogleAuthed,
  googleUserEmail,
  isGoogleSigningIn,
  isSyncing,
  sheetError,
  callError,
  activeCallBanner,
  bulkRunning,
  cooldownRemaining,
  agentConfig,
  capabilities,
  onGoogleSignIn,
  onGoogleSignOut,
  onChangeSheetUrl,
  onChangeTab,
  onSyncSheet,
  onCallSingleCustomer,
  onStartBulkCalling,
  onStopBulkCalling,
  onResetStuckStatus,
  onDismissSheetError,
  onDismissCallError,
  interestAnalytics,
  onOpenInterestAnalytics,
  inboundSummary,
  onOpenBookings,
  onStartInboundDemo,
  onOpenWhatsAppAll,
  onOpenWhatsAppSingle,
  onOpenEmailAll,
  onOpenEmailSingle,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | CallStatus>('ALL');
  const [groupFilter, setGroupFilter] = useState<'ALL' | MemberGender>('ALL');
  const [tierFilter, setTierFilter] = useState<'ALL' | LeadTier>('ALL');
  const [sortByHot, setSortByHot] = useState(false);
  const [includePreviouslyCalled, setIncludePreviouslyCalled] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const latestCallByPhone = useMemo(
    () => buildLatestCallByPhoneMap(callHistory),
    [callHistory]
  );

  const metrics = useMemo(() => {
    let pending = 0;
    let completed = 0;
    let failed = 0;
    let calling = 0;
    let totalMen = 0;
    let totalWomen = 0;
    for (const c of customers) {
      if (c.status === 'Pending') pending += 1;
      else if (c.status === 'Completed') completed += 1;
      else if (c.status === 'Failed') failed += 1;
      else if (c.status === 'Calling') calling += 1;
      if (c.gender === 'male') totalMen += 1;
      else if (c.gender === 'female') totalWomen += 1;
    }
    return {
      total: customers.length,
      pending,
      completed,
      failed,
      calling,
      totalMen,
      totalWomen,
    };
  }, [customers]);

  const groupTargets = useMemo(() => {
    const opts = {
      respectDndColumn: agentConfig.respectDndColumn,
      includePreviouslyCalled,
    };
    return {
      everyone: selectCallableGroupCustomers(customers, 'everyone', opts),
      men: selectCallableGroupCustomers(customers, 'men', opts),
      women: selectCallableGroupCustomers(customers, 'women', opts),
    };
  }, [customers, agentConfig.respectDndColumn, includePreviouslyCalled]);

  const emailEligibleCount = useMemo(
    () =>
      customers.filter(
        (c) => (!agentConfig.respectDndColumn || !c.dndBlocked) && isValidEmailAddress(c.email)
      ).length,
    [customers, agentConfig.respectDndColumn]
  );

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = customers.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (groupFilter !== 'ALL' && c.gender !== groupFilter) return false;
      if (tierFilter !== 'ALL') {
        const info = resolveCustomerLeadInfo(c, latestCallByPhone);
        if (info.tier !== tierFilter) return false;
      }
      if (!q) return true;
      const extraMatch = Object.values(c.extraFields).some((v) =>
        v.toLowerCase().includes(q)
      );
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.normalizedPhone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q) ||
        String(c.rowNumber).includes(q) ||
        extraMatch
      );
    });
    return sortByHot ? sortCustomersSmartOrder(matched, callHistory) : matched;
  }, [customers, callHistory, latestCallByPhone, statusFilter, groupFilter, tierFilter, sortByHot, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedCustomers = filteredCustomers.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const extraHeaders = useMemo(
    () => (columnMap?.extraColumns ?? []).map((col) => col.header),
    [columnMap]
  );

  const isSheetConnected = Boolean(connectedSheetTitle);
  const canDialTelephony = Boolean(capabilities?.telephony.configured);

  const handleTriggerGroupCall = (group: CallGroupTarget) => {
    const targets = groupTargets[group];
    if (targets.length === 0) return;
    onStartBulkCalling(targets, {
      group,
      groupLabel: getCallGroupLabel(group),
      includePreviouslyCalled,
    });
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
            Customers
          </h2>
          <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#C7C7CC]">
            {isSheetConnected
              ? `Live records synced exclusively from "${connectedSheetTitle}" (${connectedTab}).`
              : 'Connect your Google Sheet to sync customer records and start verified AI outbound calls.'}
          </p>
        </div>

        {isSheetConnected && (
          <div className="flex items-center gap-2.5 shrink-0">
            {bulkRunning ? (
              <button
                type="button"
                onClick={onStopBulkCalling}
                className="inline-flex h-11 items-center gap-1.5 rounded-full bg-red-600 px-5 text-xs font-medium text-white hover:bg-red-700 transition-colors whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5" />
                Stop Group Calling
              </button>
            ) : (
              <button
                type="button"
                data-testid="btn-header-call-all"
                onClick={() => handleTriggerGroupCall('everyone')}
                disabled={groupTargets.everyone.length === 0 || !canDialTelephony}
                className="vd-btn-primary h-11 px-5 text-xs"
              >
                <PhoneOutgoing className="h-3.5 w-3.5" />
                <span>Call All Now ({groupTargets.everyone.length})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4-Column Hero-Style KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Total Customers</div>
          <div
            data-testid="kpi-total-customers"
            className="mt-3 font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums"
          >
            {metrics.total}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E]">
            {isSheetConnected
              ? `${metrics.totalMen} Men · ${metrics.totalWomen} Women`
              : 'No sheet connected'}
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Pending Calls</div>
          <div
            data-testid="kpi-pending-calls"
            className="mt-3 font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums"
          >
            {metrics.pending}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E]">
            {metrics.calling > 0
              ? `${metrics.calling} calling live now`
              : `${groupTargets.everyone.length} ready to dial`}
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Completed Calls</div>
          <div
            data-testid="kpi-completed-calls"
            className="mt-3 font-display text-3xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums"
          >
            {metrics.completed}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E]">Updated in sheet</div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Failed Calls</div>
          <div
            data-testid="kpi-failed-calls"
            className="mt-3 font-display text-3xl font-semibold text-red-600 dark:text-red-400 tabular-nums"
          >
            {metrics.failed}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E]">
            {agentConfig.language} · {agentConfig.voiceName}
          </div>
        </div>
      </div>

      {/* Live Equipment Interest Ratio Preview */}
      {isSheetConnected && interestAnalytics && interestAnalytics.categories.length > 0 && (
        <div
          aria-label="Live equipment interest overview"
          className="vd-card p-5 space-y-3.5"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#F2511F] shrink-0" />
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Equipment Interest Ratio
              </h3>
              <span className="text-xs text-[#8A8A8E] tabular-nums">
                · {interestAnalytics.uniqueInterestedCustomers}{' '}
                {interestAnalytics.uniqueInterestedCustomers === 1
                  ? 'interested customer'
                  : 'interested customers'}
              </span>
            </div>
            {onOpenInterestAnalytics && (
              <button
                type="button"
                onClick={onOpenInterestAnalytics}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:text-[#F2511F] transition-colors whitespace-nowrap"
              >
                Full Analytics
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {interestAnalytics.categories.slice(0, 4).map((cat) => (
              <div key={cat.category} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span
                    className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7] truncate"
                    title={cat.category}
                  >
                    {cat.category}
                  </span>
                  <span className="font-mono font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums shrink-0">
                    {cat.sharePercentage}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#F2511F] transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(100, cat.sharePercentage))}%` }}
                  />
                </div>
                <div className="text-[11px] text-[#8A8A8E] truncate tabular-nums">
                  {cat.interestedCount} {cat.interestedCount === 1 ? 'lead' : 'leads'}
                  {cat.equipments[0] ? ` · ${cat.equipments[0].name}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Inbound Bookings Overview Card */}
      {inboundSummary && (
        <section
          aria-label="Inbound bookings overview"
          data-testid="card-inbound-bookings-summary"
          className="vd-card p-5 space-y-3.5"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <PhoneIncoming className="h-4 w-4 text-[#F2511F] shrink-0" />
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Inbound Bookings &amp; Orders
              </h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  agentConfig.inboundEnabled
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-black/5 dark:bg-white/10 text-[#8A8A8E]'
                }`}
              >
                {agentConfig.inboundEnabled ? 'Active' : 'Paused'}
              </span>
              {capabilities?.telephony.callerId && (
                <span className="font-mono text-xs text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
                  {capabilities.telephony.callerId}
                </span>
              )}
              <span className="text-xs text-[#8A8A8E] tabular-nums">
                · {inboundSummary.totalInboundCalls} inbound{' '}
                {inboundSummary.totalInboundCalls === 1 ? 'call' : 'calls'}
                <span className="mx-1" aria-hidden="true">·</span>
                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                  {inboundSummary.confirmedBookings} confirmed
                </span>
                {inboundSummary.pendingSyncCount > 0 && (
                  <>
                    <span className="mx-1" aria-hidden="true">·</span>
                    <span className="text-[#F2511F]">
                      {inboundSummary.pendingSyncCount} pending sheet sync
                    </span>
                  </>
                )}
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {onStartInboundDemo && isGoogleAuthed && Boolean(capabilities?.geminiConfigured) && (
                <button
                  type="button"
                  onClick={onStartInboundDemo}
                  className="inline-flex items-center gap-1.5 rounded-full border border-black/10 dark:border-white/12 px-3 py-1.5 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] dark:hover:bg-[#1D1D20] transition-colors whitespace-nowrap"
                >
                  <Mic className="h-3.5 w-3.5" />
                  Test Inbound Demo
                </button>
              )}
              {onOpenBookings && (
                <button
                  type="button"
                  onClick={onOpenBookings}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:text-[#F2511F] transition-colors whitespace-nowrap"
                >
                  View Bookings
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {inboundSummary.recentBookings.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {inboundSummary.recentBookings.slice(0, 3).map((booking) => (
                <div
                  key={booking.id}
                  className="rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] px-4 py-3 text-xs space-y-1"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7] truncate">
                      {booking.customerName}
                    </span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                      {booking.bookingStatus}
                    </span>
                  </div>
                  <div className="text-[#3A3A3C] dark:text-[#C7C7CC] truncate" title={booking.equipmentItem}>
                    {booking.equipmentItem}
                  </div>
                  <div className="font-mono text-[11px] text-[#8A8A8E] tabular-nums truncate">
                    {booking.preferredDateTime} · {booking.phone}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#8A8A8E]">
              Customers dialing {capabilities?.telephony.callerId || 'your Plivo number'} can book reservations or buy items directly via VaaniDial, saved on the server and synced to the Bookings sheet tab.
            </p>
          )}
        </section>
      )}

      {/* One-Click Group Calling Section */}
      <section aria-label="One-click group calling" className="vd-card p-6 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#F2511F] shrink-0" />
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              One-Click Group Calling
            </h3>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={!includePreviouslyCalled}
              disabled={bulkRunning}
              onChange={(e) => setIncludePreviouslyCalled(!e.target.checked)}
              className="h-4 w-4 rounded border-black/20 dark:border-white/20 accent-[#F2511F]"
            />
            <span>Pending only (skip already-called)</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {bulkRunning ? (
            <button
              type="button"
              onClick={onStopBulkCalling}
              data-testid="btn-stop-group-calling"
              className="inline-flex h-11 items-center gap-1.5 rounded-full bg-red-600 px-5 text-xs font-medium text-white hover:bg-red-700 transition-colors whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Group Calling
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="btn-call-everyone"
                onClick={() => handleTriggerGroupCall('everyone')}
                disabled={!isSheetConnected || groupTargets.everyone.length === 0 || !canDialTelephony}
                className="vd-btn-primary h-11 px-5 text-xs"
              >
                <PhoneOutgoing className="h-3.5 w-3.5" />
                <span>Call Everyone ({groupTargets.everyone.length})</span>
              </button>

              <button
                type="button"
                data-testid="btn-call-men"
                onClick={() => handleTriggerGroupCall('men')}
                disabled={!isSheetConnected || groupTargets.men.length === 0 || !canDialTelephony}
                className="vd-btn-secondary h-11 px-4 text-xs"
              >
                <PhoneCall className="h-3.5 w-3.5 text-[#8A8A8E]" />
                <span>Call All Men ({groupTargets.men.length})</span>
              </button>

              <button
                type="button"
                data-testid="btn-call-women"
                onClick={() => handleTriggerGroupCall('women')}
                disabled={!isSheetConnected || groupTargets.women.length === 0 || !canDialTelephony}
                className="vd-btn-secondary h-11 px-4 text-xs"
              >
                <PhoneCall className="h-3.5 w-3.5 text-[#8A8A8E]" />
                <span>Call All Women / Girls ({groupTargets.women.length})</span>
              </button>

              {onOpenWhatsAppAll && (
                <button
                  type="button"
                  data-testid="btn-whatsapp-all"
                  onClick={onOpenWhatsAppAll}
                  disabled={!isSheetConnected || groupTargets.everyone.length === 0}
                  className="vd-btn-secondary h-11 px-4 text-xs"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-[#F2511F]" />
                  <span>WhatsApp All ({groupTargets.everyone.length})</span>
                </button>
              )}

              {onOpenEmailAll && (
                <button
                  type="button"
                  data-testid="btn-email-all"
                  onClick={onOpenEmailAll}
                  disabled={!isSheetConnected || emailEligibleCount === 0}
                  className="vd-btn-secondary h-11 px-4 text-xs"
                >
                  <Mail className="h-3.5 w-3.5 text-[#F2511F]" />
                  <span>Email All ({emailEligibleCount})</span>
                </button>
              )}
            </>
          )}
        </div>

        <p className="text-xs text-[#8A8A8E]">
          {!isSheetConnected
            ? 'Connect your Google Sheet below to automatically classify members and call Everyone, All Men, or All Women / Girls in one click.'
            : !canDialTelephony
              ? 'Configure Plivo telephony credentials to enable live one-click phone calling.'
              : 'Members are automatically identified from your Gender column, salutations (Mr./Mrs./Ms.), and names. Invalid numbers and DND-blocked rows are skipped automatically.'}
        </p>
      </section>

      {/* Google Sheet Connection & Live Sync Strip */}
      <section className="vd-card p-6 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[#F2511F] shrink-0" />
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Google Sheet Source
            </h3>
          </div>
          <div className="text-xs text-[#8A8A8E] tabular-nums">
            {isSheetConnected ? (
              <span>
                {connectedSheetTitle}
                <span className="mx-1.5" aria-hidden="true">·</span>
                {agentConfig.autoSyncIntervalSeconds > 0
                  ? `Auto-sync every ${agentConfig.autoSyncIntervalSeconds}s`
                  : 'Manual sync'}
                {lastSyncedAt && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    Last synced {lastSyncedAt}
                  </>
                )}
              </span>
            ) : (
              <span>Single source of truth · Live records only</span>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isGoogleAuthed) {
              onGoogleSignIn();
              return;
            }
            void onSyncSheet();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
        >
          <div className={availableTabs.length > 0 ? 'md:col-span-7' : 'md:col-span-9'}>
            <label htmlFor="google-sheet-url" className="sr-only">
              Google Sheets URL or Spreadsheet ID
            </label>
            <input
              id="google-sheet-url"
              type="text"
              value={spreadsheetUrlInput}
              onChange={(e) => onChangeSheetUrl(e.target.value)}
              placeholder="Paste your Google Sheets URL (https://docs.google.com/spreadsheets/d/...)"
              className="vd-input w-full font-mono text-xs"
            />
          </div>

          {availableTabs.length > 0 && (
            <div className="md:col-span-3">
              <label htmlFor="sheet-tab-selector" className="sr-only">
                Worksheet tab
              </label>
              <select
                id="sheet-tab-selector"
                value={connectedTab}
                onChange={(e) => {
                  const nextTab = e.target.value;
                  onChangeTab(nextTab);
                  void onSyncSheet(nextTab);
                }}
                className="vd-input w-full text-xs"
              >
                {availableTabs.map((tab) => (
                  <option key={tab} value={tab}>
                    {tab}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={availableTabs.length > 0 ? 'md:col-span-2' : 'md:col-span-3'}>
            {!isGoogleAuthed ? (
              <GoogleSignInButton
                userEmail={googleUserEmail}
                isLoading={isGoogleSigningIn}
                onSignIn={onGoogleSignIn}
                onSignOut={onGoogleSignOut}
              />
            ) : (
              <button
                type="submit"
                disabled={isSyncing}
                className="vd-btn-primary w-full h-12 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Syncing...' : isSheetConnected ? 'Sync Now' : 'Connect Sheet'}</span>
              </button>
            )}
          </div>
        </form>

        {sheetError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-xs text-red-700 dark:text-red-300 leading-relaxed"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{sheetError}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isGoogleAuthed && spreadsheetUrlInput.trim() && !isSyncing && (
                <button
                  type="button"
                  onClick={() => void onSyncSheet()}
                  className="rounded-full border border-red-500/30 bg-white dark:bg-[#151517] px-3 py-1 text-[11px] font-medium hover:bg-red-50 transition-colors whitespace-nowrap"
                >
                  Retry
                </button>
              )}
              {onDismissSheetError && (
                <button
                  type="button"
                  onClick={onDismissSheetError}
                  aria-label="Dismiss sheet error"
                  className="rounded-full p-1 hover:bg-red-500/15 transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {callError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-xs text-red-700 dark:text-red-300 leading-relaxed"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{callError}</span>
            </div>
            {onDismissCallError && (
              <button
                type="button"
                onClick={onDismissCallError}
                aria-label="Dismiss call error"
                className="rounded-full p-1 hover:bg-red-500/15 transition-colors shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {(activeCallBanner || cooldownRemaining > 0) && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#F2511F]/25 bg-[#F2511F]/8 px-4 py-3 text-xs text-[#0B0B0C] dark:text-[#F5F5F7]">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F2511F] shrink-0" />
              <span className="truncate">
                {activeCallBanner || `Inter-call gap: waiting ${cooldownRemaining}s before next verified customer...`}
              </span>
            </div>
            {cooldownRemaining > 0 && (
              <span className="font-mono text-[#F2511F] font-medium tabular-nums shrink-0">
                {cooldownRemaining}s
              </span>
            )}
          </div>
        )}
      </section>

      {/* Customer Data Table */}
      <section className="vd-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-black/6 dark:border-white/8 px-6 py-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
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
                  {status === 'ALL' ? `All (${customers.length})` : status}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="flex items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit">
                {(
                  [
                    { id: 'ALL', label: 'All Groups' },
                    { id: 'male', label: `Men (${metrics.totalMen})` },
                    { id: 'female', label: `Women (${metrics.totalWomen})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setGroupFilter(item.id);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      groupFilter === item.id
                        ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                        : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit">
                {(
                  [
                    { id: 'ALL', label: 'All Tiers' },
                    { id: 'hot', label: 'Hot' },
                    { id: 'warm', label: 'Warm' },
                    { id: 'cold', label: 'Cold' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTierFilter(item.id);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      tierFilter === item.id
                        ? item.id === 'hot'
                          ? 'bg-[#F2511F] text-white'
                          : 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                        : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                    }`}
                  >
                    {item.label}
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

              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8A8E]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Search customers"
                  placeholder="Search name, phone, company..."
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
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">Row</th>
                <th className="py-3 px-3 whitespace-nowrap">Customer Name</th>
                <th className="py-3 px-3 whitespace-nowrap">Group</th>
                <th className="py-3 px-3 whitespace-nowrap">Phone Number</th>
                <th className="py-3 px-3 whitespace-nowrap">Email</th>
                <th className="py-3 px-3 whitespace-nowrap">Company Name</th>
                <th className="py-3 px-3 whitespace-nowrap">Location</th>
                {extraHeaders.map((header) => (
                  <th key={header} className="py-3 px-3 whitespace-nowrap">
                    {header}
                  </th>
                ))}
                <th className="py-3 px-3 whitespace-nowrap">Call Status</th>
                <th className="py-3 px-3 whitespace-nowrap">Lead</th>
                <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6 dark:divide-white/8 text-sm">
              {isSyncing && customers.length === 0 ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={10 + extraHeaders.length} className="px-6 py-4">
                      <div className="h-4 w-full rounded bg-black/5 dark:bg-white/5 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : !isSheetConnected ? (
                <tr>
                  <td colSpan={10 + extraHeaders.length} className="px-6 py-14 text-center">
                    <div className="mx-auto max-w-md space-y-2">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] border border-black/8 dark:border-white/10 text-[#8A8A8E]">
                        <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="font-display text-sm font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                        No Google Sheet Connected
                      </div>
                      <p className="text-xs text-[#8A8A8E] leading-relaxed">
                        Sign in with Google above and paste your spreadsheet URL to sync live customer rows.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : pagedCustomers.length === 0 ? (
                <tr>
                  <td
                    colSpan={10 + extraHeaders.length}
                    className="px-6 py-12 text-center text-sm text-[#8A8A8E]"
                  >
                    {customers.length === 0
                      ? `No customer rows found in "${connectedTab}". Add rows in your Google Sheet and they will sync automatically.`
                      : 'No customers match your current filter or search query.'}
                  </td>
                </tr>
              ) : (
                pagedCustomers.map((customer) => {
                  const isCalling = customer.status === 'Calling';
                  const isPreviouslyCalled =
                    customer.status !== 'Pending' && customer.status !== 'Calling';
                  const isDndBlocked = agentConfig.respectDndColumn && customer.dndBlocked;
                  const canPhoneDial =
                    !bulkRunning &&
                    customer.phoneValid &&
                    !isDndBlocked &&
                    !isCalling &&
                    canDialTelephony;
                  const canVoiceDemo =
                    !bulkRunning &&
                    customer.phoneValid &&
                    !isDndBlocked &&
                    !isCalling &&
                    Boolean(capabilities?.geminiConfigured);

                  const groupDisplay =
                    customer.gender === 'male'
                      ? 'Men'
                      : customer.gender === 'female'
                        ? 'Women'
                        : '—';

                  return (
                    <tr
                      key={customer.id}
                      className={`transition-colors ${
                        isCalling
                          ? 'bg-[#F2511F]/5'
                          : 'hover:bg-[#FAF9F7]/70 dark:hover:bg-white/3'
                      }`}
                    >
                      <td className="py-3.5 pl-6 pr-3 font-mono text-xs text-[#8A8A8E] tabular-nums whitespace-nowrap">
                        #{customer.rowNumber}
                      </td>
                      <td className="py-3.5 px-3 font-medium text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-nowrap">
                        {customer.name || '—'}
                      </td>
                      <td
                        className="py-3.5 px-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] whitespace-nowrap"
                        title={GENDER_SOURCE_HINT[customer.genderSource]}
                      >
                        {groupDisplay}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums whitespace-nowrap">
                        {customer.phoneValid ? customer.normalizedPhone : customer.phone || '—'}
                        {!customer.phoneValid && customer.phone && (
                          <span className="ml-1.5 font-sans text-[11px] text-red-600 dark:text-red-400">
                            (Invalid)
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] whitespace-nowrap">
                        {customer.email || '—'}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] whitespace-nowrap">
                        {customer.company || '—'}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-[#8A8A8E] whitespace-nowrap">
                        {customer.location || '—'}
                      </td>
                      {extraHeaders.map((header) => (
                        <td
                          key={header}
                          className="py-3.5 px-3 text-xs text-[#8A8A8E] max-w-[180px] truncate"
                          title={customer.extraFields[header] || ''}
                        >
                          {customer.extraFields[header] || '—'}
                        </td>
                      ))}
                      <td className="py-3.5 px-3 text-xs whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${STATUS_BADGE[customer.status]}`}
                        >
                          {isCalling && <Loader2 className="h-3 w-3 animate-spin" />}
                          {customer.status}
                        </span>
                        {isDndBlocked && (
                          <span className="ml-2 text-[11px] text-red-600 dark:text-red-400">
                            · DND
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-xs whitespace-nowrap">
                        {(() => {
                          const leadInfo = resolveCustomerLeadInfo(customer, latestCallByPhone);
                          if (!leadInfo.tier && typeof leadInfo.score !== 'number') {
                            return <span className="text-[#8A8A8E]">—</span>;
                          }
                          const t = leadInfo.tier;
                          return (
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                t === 'hot'
                                  ? 'border-[#F2511F]/25 bg-[#F2511F]/12 text-[#F2511F]'
                                  : t === 'warm'
                                    ? 'border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                                    : 'border-slate-500/25 bg-slate-500/12 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {t ? formatLeadTierLabel(t) : 'Lead'}
                              {typeof leadInfo.score === 'number' ? ` · ${leadInfo.score}` : ''}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                        {isDndBlocked ? (
                          <span className="text-xs text-[#8A8A8E]">DND Blocked</span>
                        ) : isCalling ? (
                          <div className="inline-flex items-center justify-end gap-2">
                            <span className="text-xs font-medium text-[#F2511F]">In Call</span>
                            <button
                              type="button"
                              onClick={() => onResetStuckStatus(customer)}
                              aria-label={`Reset status for ${customer.name || customer.phone}`}
                              className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] px-2.5 py-1 text-[11px] font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] dark:hover:bg-[#1D1D20] transition-colors"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reset
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {onOpenWhatsAppSingle && customer.phoneValid && (
                              <button
                                type="button"
                                onClick={() => onOpenWhatsAppSingle(customer)}
                                aria-label={`WhatsApp ${customer.name || customer.phone}`}
                                title="Send WhatsApp message"
                                className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] px-3 py-1.5 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] dark:hover:bg-[#1D1D20] transition-colors"
                              >
                                <MessageSquare className="h-3 w-3" />
                                WhatsApp
                              </button>
                            )}
                            {onOpenEmailSingle && isValidEmailAddress(customer.email) && (
                              <button
                                type="button"
                                onClick={() => onOpenEmailSingle(customer)}
                                aria-label={`Email ${customer.name || customer.email}`}
                                title="Send follow-up email"
                                className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] px-3 py-1.5 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] dark:hover:bg-[#1D1D20] transition-colors"
                              >
                                <Mail className="h-3 w-3" />
                                Email
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onCallSingleCustomer(customer, isPreviouslyCalled, 'voice-demo')
                              }
                              disabled={!canVoiceDemo}
                              aria-label={`Live voice demo for ${customer.name || customer.phone}`}
                              className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] px-3 py-1.5 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] dark:hover:bg-[#1D1D20] disabled:opacity-45 transition-colors"
                            >
                              <Mic className="h-3 w-3" />
                              Voice Demo
                            </button>
                            {isPreviouslyCalled ? (
                              <button
                                type="button"
                                onClick={() => onCallSingleCustomer(customer, true, 'phone')}
                                disabled={!canPhoneDial}
                                aria-label={`Retry call to ${customer.name || customer.phone}`}
                                className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] px-3 py-1.5 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] dark:hover:bg-[#1D1D20] disabled:opacity-45 transition-colors"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Retry
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onCallSingleCustomer(customer, false, 'phone')}
                                disabled={!canPhoneDial}
                                aria-label={`Call ${customer.name || customer.phone}`}
                                className="inline-flex items-center gap-1 rounded-full bg-[#0B0B0C] dark:bg-white px-3.5 py-1.5 text-xs font-medium text-white dark:text-[#0B0B0C] hover:bg-[#232326] dark:hover:bg-[#EAEAEF] disabled:opacity-45 transition-colors"
                              >
                                <PhoneCall className="h-3 w-3" />
                                Call
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filteredCustomers.length > pageSize && (
          <div className="flex items-center justify-between border-t border-black/6 dark:border-white/8 px-6 py-3 text-xs text-[#8A8A8E]">
            <span className="tabular-nums">
              Page {safePage} of {totalPages} · {filteredCustomers.length} customers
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
