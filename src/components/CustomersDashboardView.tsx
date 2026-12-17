import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  FileSpreadsheet,
  Loader2,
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
  CallStatus,
  EquipmentInterestAnalytics,
  InboundBookingRecord,
  MemberGender,
  ServerCapabilities,
  SheetColumnMap,
  SheetCustomer,
} from '../types/calling';
import { CALL_STATUSES } from '../utils/sheetSchema';
import {
  getCallGroupLabel,
  selectCallableGroupCustomers,
  type CallGroupTarget,
} from '../utils/memberGrouping';
import { GoogleSignInButton } from './GoogleSignInButton';

export interface GroupCallStartOptions {
  group: CallGroupTarget;
  groupLabel: string;
  includePreviouslyCalled: boolean;
}

interface CustomersDashboardViewProps {
  customers: SheetCustomer[];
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
}

const STATUS_STYLE: Record<CallStatus, string> = {
  Pending: 'text-zinc-600 font-medium',
  Calling: 'text-zinc-900 font-semibold',
  Completed: 'text-emerald-700 font-medium',
  'No Answer': 'text-amber-700 font-medium',
  Busy: 'text-amber-700 font-medium',
  Failed: 'text-red-700 font-medium',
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
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | CallStatus>('ALL');
  const [groupFilter, setGroupFilter] = useState<'ALL' | MemberGender>('ALL');
  const [includePreviouslyCalled, setIncludePreviouslyCalled] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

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

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (groupFilter !== 'ALL' && c.gender !== groupFilter) return false;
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
  }, [customers, statusFilter, groupFilter, searchQuery]);

  const extraHeaders = useMemo(
    () => (columnMap?.extraColumns ?? []).map((col) => col.header),
    [columnMap]
  );

  const isSheetConnected = Boolean(connectedSheetTitle);
  const canDialExotel = Boolean(capabilities?.exotel.configured);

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
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Customers
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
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
                className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5" />
                Stop Group Calling
              </button>
            ) : (
              <button
                type="button"
                data-testid="btn-header-call-all"
                onClick={() => handleTriggerGroupCall('everyone')}
                disabled={groupTargets.everyone.length === 0 || !canDialExotel}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                <PhoneOutgoing className="h-3.5 w-3.5" />
                Call All Now ({groupTargets.everyone.length})
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-zinc-200 rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-r border-zinc-200 lg:border-b-0">
          <div className="text-xs text-zinc-500">Total Customers</div>
          <div
            data-testid="kpi-total-customers"
            className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums"
          >
            {metrics.total}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500">
            {isSheetConnected
              ? `${metrics.totalMen} Men · ${metrics.totalWomen} Women`
              : 'No sheet connected'}
          </div>
        </div>

        <div className="px-5 py-4 border-b border-zinc-200 lg:border-b-0 lg:border-r">
          <div className="text-xs text-zinc-500">Pending Calls</div>
          <div
            data-testid="kpi-pending-calls"
            className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums"
          >
            {metrics.pending}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500">
            {metrics.calling > 0
              ? `${metrics.calling} calling live now`
              : `${groupTargets.everyone.length} ready to dial`}
          </div>
        </div>

        <div className="px-5 py-4 border-r border-zinc-200">
          <div className="text-xs text-zinc-500">Completed Calls</div>
          <div
            data-testid="kpi-completed-calls"
            className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums"
          >
            {metrics.completed}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500">Updated in sheet</div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs text-zinc-500">Failed Calls</div>
          <div
            data-testid="kpi-failed-calls"
            className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums"
          >
            {metrics.failed}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500">
            {agentConfig.language} · {agentConfig.voiceName}
          </div>
        </div>
      </div>

      {/* Live Equipment Interest Ratio Preview (auto-updated from Interested Customers Google Sheet) */}
      {isSheetConnected && interestAnalytics && interestAnalytics.categories.length > 0 && (
        <div
          aria-label="Live equipment interest overview"
          className="rounded-lg border border-zinc-200 bg-white px-5 py-4 space-y-3"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-zinc-500 shrink-0" />
              <h2 className="font-display text-sm font-semibold text-zinc-900">
                Equipment Interest Ratio
              </h2>
              <span className="text-xs text-zinc-500 tabular-nums">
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
                className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 transition-colors whitespace-nowrap"
              >
                Full Analytics
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {interestAnalytics.categories.slice(0, 4).map((cat) => (
              <div key={cat.category} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-800 truncate" title={cat.category}>
                    {cat.category}
                  </span>
                  <span className="font-mono font-semibold text-zinc-900 tabular-nums shrink-0">
                    {cat.sharePercentage}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-sm bg-zinc-100 overflow-hidden">
                  <div
                    className="h-full rounded-sm bg-zinc-900 transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(100, cat.sharePercentage))}%` }}
                  />
                </div>
                <div className="text-[11px] text-zinc-500 truncate tabular-nums">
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
          className="rounded-lg border border-zinc-200 bg-white px-5 py-4 space-y-3"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <PhoneIncoming className="h-4 w-4 text-zinc-500 shrink-0" />
              <h2 className="font-display text-sm font-semibold text-zinc-900">
                Inbound Bookings
              </h2>
              <span className="text-xs text-zinc-500 tabular-nums">
                · {inboundSummary.totalInboundCalls} inbound{' '}
                {inboundSummary.totalInboundCalls === 1 ? 'call' : 'calls'}
                <span className="mx-1" aria-hidden="true">·</span>
                <span className="font-medium text-emerald-700">
                  {inboundSummary.confirmedBookings} confirmed
                </span>
                {inboundSummary.pendingSyncCount > 0 && (
                  <>
                    <span className="mx-1" aria-hidden="true">·</span>
                    <span className="text-amber-700">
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
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 transition-colors whitespace-nowrap"
                >
                  <Mic className="h-3.5 w-3.5" />
                  Test Inbound Demo
                </button>
              )}
              {onOpenBookings && (
                <button
                  type="button"
                  onClick={onOpenBookings}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 hover:text-zinc-700 transition-colors whitespace-nowrap"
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
                  className="rounded-md border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium text-zinc-900 truncate">
                      {booking.customerName}
                    </span>
                    <span className="font-medium text-emerald-700 shrink-0">
                      {booking.bookingStatus}
                    </span>
                  </div>
                  <div className="text-zinc-700 truncate" title={booking.equipmentItem}>
                    {booking.equipmentItem}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500 tabular-nums truncate">
                    {booking.preferredDateTime} · {booking.phone}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-500">
              Customers calling your ExoPhone directly are handled automatically in Inbound Booking Mode, saved on the server even when this tab is closed, and synced to the Bookings sheet tab.
            </p>
          )}
        </section>
      )}

      {/* One-Click Group Calling Section */}
      <section
        aria-label="One-click group calling"
        className="rounded-lg border border-zinc-200 bg-white p-5 space-y-3.5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-zinc-500 shrink-0" />
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              One-Click Group Calling
            </h2>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-zinc-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={!includePreviouslyCalled}
              disabled={bulkRunning}
              onChange={(e) => setIncludePreviouslyCalled(!e.target.checked)}
              className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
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
              className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap"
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
                disabled={!isSheetConnected || groupTargets.everyone.length === 0 || !canDialExotel}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                <PhoneOutgoing className="h-3.5 w-3.5" />
                Call Everyone ({groupTargets.everyone.length})
              </button>

              <button
                type="button"
                data-testid="btn-call-men"
                onClick={() => handleTriggerGroupCall('men')}
                disabled={!isSheetConnected || groupTargets.men.length === 0 || !canDialExotel}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                <PhoneCall className="h-3.5 w-3.5 text-zinc-600" />
                Call All Men ({groupTargets.men.length})
              </button>

              <button
                type="button"
                data-testid="btn-call-women"
                onClick={() => handleTriggerGroupCall('women')}
                disabled={!isSheetConnected || groupTargets.women.length === 0 || !canDialExotel}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                <PhoneCall className="h-3.5 w-3.5 text-zinc-600" />
                Call All Women / Girls ({groupTargets.women.length})
              </button>

              {onOpenWhatsAppAll && (
                <button
                  type="button"
                  data-testid="btn-whatsapp-all"
                  onClick={onOpenWhatsAppAll}
                  disabled={!isSheetConnected || groupTargets.everyone.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-45 transition-colors whitespace-nowrap"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-zinc-600" />
                  WhatsApp All ({groupTargets.everyone.length})
                </button>
              )}
            </>
          )}
        </div>

        <p className="text-xs text-zinc-500">
          {!isSheetConnected
            ? 'Connect your Google Sheet below to automatically classify members and call Everyone, All Men, or All Women / Girls in one click.'
            : !canDialExotel
              ? 'Configure Exotel telephony credentials to enable live one-click phone calling.'
              : 'Members are automatically identified from your Gender column, salutations (Mr./Mrs./Ms.), and names. Invalid numbers and DND-blocked rows are skipped automatically.'}
        </p>
      </section>

      {/* Google Sheet Connection & Live Sync Strip */}
      <section className="rounded-lg border border-zinc-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-zinc-500 shrink-0" />
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              Google Sheet Source
            </h2>
          </div>
          <div className="text-xs text-zinc-500 tabular-nums">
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
              <span>Single source of truth · Zero mock records</span>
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
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center"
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
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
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
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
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
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? 'Syncing...' : isSheetConnected ? 'Sync Now' : 'Connect Sheet'}
              </button>
            )}
          </div>
        </form>

        {sheetError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{sheetError}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isGoogleAuthed && spreadsheetUrlInput.trim() && !isSyncing && (
                <button
                  type="button"
                  onClick={() => void onSyncSheet()}
                  className="rounded border border-red-300 bg-white px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-100/60 transition-colors whitespace-nowrap"
                >
                  Retry
                </button>
              )}
              {onDismissSheetError && (
                <button
                  type="button"
                  onClick={onDismissSheetError}
                  aria-label="Dismiss sheet error"
                  className="rounded p-0.5 text-red-500 hover:bg-red-100 hover:text-red-700 transition-colors"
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
            className="flex items-start justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{callError}</span>
            </div>
            {onDismissCallError && (
              <button
                type="button"
                onClick={onDismissCallError}
                aria-label="Dismiss call error"
                className="rounded p-0.5 text-red-500 hover:bg-red-100 hover:text-red-700 transition-colors shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {(activeCallBanner || cooldownRemaining > 0) && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-800">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-900 shrink-0" />
              <span className="truncate">
                {activeCallBanner || `Inter-call gap: waiting ${cooldownRemaining}s before next verified customer...`}
              </span>
            </div>
            {cooldownRemaining > 0 && (
              <span className="font-mono text-zinc-600 tabular-nums shrink-0">
                {cooldownRemaining}s
              </span>
            )}
          </div>
        )}
      </section>

      {/* Customer Data Table */}
      <section className="rounded-lg border border-zinc-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-5 py-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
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
                  {status === 'ALL' ? `All (${customers.length})` : status}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="flex items-center gap-1 rounded-md bg-zinc-100 p-1 w-fit">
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
                    onClick={() => setGroupFilter(item.id)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      groupFilter === item.id
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search customers"
                  placeholder="Search name, phone, company..."
                  className="w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500">
                <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Row</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Customer Name</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Group</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Phone Number</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Email</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Company Name</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Location</th>
                {extraHeaders.map((header) => (
                  <th key={header} className="py-2.5 px-3 whitespace-nowrap">
                    {header}
                  </th>
                ))}
                <th className="py-2.5 px-3 whitespace-nowrap">Call Status</th>
                <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-sm">
              {!isSheetConnected ? (
                <tr>
                  <td
                    colSpan={9 + extraHeaders.length}
                    className="px-6 py-14 text-center"
                  >
                    <div className="mx-auto max-w-md space-y-2">
                      <div className="font-display text-sm font-semibold text-zinc-900">
                        No Google Sheet Connected
                      </div>
                      <p className="text-xs text-zinc-500 leading-relaxed">
                        This dashboard displays only live records from your connected Google Sheet. Sign in with Google above and paste your spreadsheet URL to load your customer list.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : filteredCustomers.length === 0 ? (
                <tr>
                  <td
                    colSpan={9 + extraHeaders.length}
                    className="px-6 py-12 text-center text-sm text-zinc-500"
                  >
                    {customers.length === 0
                      ? `No customer rows found in "${connectedTab}". Add rows in your Google Sheet and they will sync automatically.`
                      : 'No customers match your current filter or search query.'}
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((customer) => {
                  const isCalling = customer.status === 'Calling';
                  const isPreviouslyCalled =
                    customer.status !== 'Pending' && customer.status !== 'Calling';
                  const isDndBlocked = agentConfig.respectDndColumn && customer.dndBlocked;
                  const canPhoneDial =
                    !bulkRunning &&
                    customer.phoneValid &&
                    !isDndBlocked &&
                    !isCalling &&
                    canDialExotel;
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
                        isCalling ? 'bg-zinc-50' : 'hover:bg-zinc-50/70'
                      }`}
                    >
                      <td className="py-3 pl-5 pr-3 font-mono text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                        #{customer.rowNumber}
                      </td>
                      <td className="py-3 px-3 font-medium text-zinc-900 whitespace-nowrap">
                        {customer.name || '—'}
                      </td>
                      <td
                        className="py-3 px-3 text-xs text-zinc-600 whitespace-nowrap"
                        title={GENDER_SOURCE_HINT[customer.genderSource]}
                      >
                        {groupDisplay}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-zinc-800 tabular-nums whitespace-nowrap">
                        {customer.phoneValid ? customer.normalizedPhone : customer.phone || '—'}
                        {!customer.phoneValid && customer.phone && (
                          <span className="ml-1.5 font-sans text-[11px] text-red-600">
                            (Invalid)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-zinc-600 whitespace-nowrap">
                        {customer.email || '—'}
                      </td>
                      <td className="py-3 px-3 text-xs text-zinc-700 whitespace-nowrap">
                        {customer.company || '—'}
                      </td>
                      <td className="py-3 px-3 text-xs text-zinc-600 whitespace-nowrap">
                        {customer.location || '—'}
                      </td>
                      {extraHeaders.map((header) => (
                        <td
                          key={header}
                          className="py-3 px-3 text-xs text-zinc-600 max-w-[180px] truncate"
                          title={customer.extraFields[header] || ''}
                        >
                          {customer.extraFields[header] || '—'}
                        </td>
                      ))}
                      <td className="py-3 px-3 text-xs whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 ${STATUS_STYLE[customer.status]}`}>
                          {isCalling && <Loader2 className="h-3 w-3 animate-spin" />}
                          {customer.status}
                        </span>
                        {isDndBlocked && (
                          <span className="ml-2 text-[11px] text-red-600">· DND</span>
                        )}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        {isDndBlocked ? (
                          <span className="text-xs text-zinc-400">DND Blocked</span>
                        ) : isCalling ? (
                          <div className="inline-flex items-center justify-end gap-2">
                            <span className="text-xs font-medium text-zinc-700">In Call</span>
                            <button
                              type="button"
                              onClick={() => onResetStuckStatus(customer)}
                              aria-label={`Reset status for ${customer.name || customer.phone}`}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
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
                                className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
                              >
                                <MessageSquare className="h-3 w-3" />
                                WhatsApp
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onCallSingleCustomer(customer, isPreviouslyCalled, 'voice-demo')
                              }
                              disabled={!canVoiceDemo}
                              aria-label={`Live voice demo for ${customer.name || customer.phone}`}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-45 transition-colors"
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
                                className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-45 transition-colors"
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
                                className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 transition-colors"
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
      </section>
    </div>
  );
};
