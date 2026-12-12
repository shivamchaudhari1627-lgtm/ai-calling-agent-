import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Loader2,
  Mic,
  PhoneCall,
  PhoneOutgoing,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Users,
} from 'lucide-react';
import type {
  AgentConfig,
  CallStatus,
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
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | CallStatus>('ALL');
  const [groupFilter, setGroupFilter] = useState<'ALL' | MemberGender>('ALL');
  const [includePreviouslyCalled, setIncludePreviouslyCalled] = useState(false);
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

        {isSheetConnected && bulkRunning && (
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onStopBulkCalling}
              className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Group Calling
            </button>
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
              checked={includePreviouslyCalled}
              disabled={bulkRunning}
              onChange={(e) => setIncludePreviouslyCalled(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
            />
            <span>Include already-called members</span>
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
            className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed"
          >
            {sheetError}
          </div>
        )}

        {callError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed"
          >
            {callError}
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
