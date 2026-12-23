import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type {
  EquipmentInterestAnalytics,
  InterestedCustomerRecord,
} from '../types/calling';
import { INTERESTED_SHEET_TAB_NAME } from '../utils/interestAnalytics';

interface InterestAnalyticsViewProps {
  connectedSpreadsheetId: string | null;
  connectedSheetTitle: string | null;
  interestedSheetTab: string;
  interestedSheetGid: number | null;
  interestedSheetExists: boolean;
  records: InterestedCustomerRecord[];
  analytics: EquipmentInterestAnalytics;
  lastSyncedAt: string | null;
  isSyncing: boolean;
  isGoogleAuthed: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onEnsureSheet: () => Promise<void>;
  onGoToCustomers: () => void;
  onDismissError: () => void;
}

const INTENT_BADGE: Record<InterestedCustomerRecord['interestLevel'], string> = {
  High: 'bg-[#F2511F]/12 text-[#F2511F] border-[#F2511F]/25',
  Medium: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  Low: 'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border-black/8 dark:border-white/10',
};

const BAR_FILLS = [
  'bg-[#F2511F]',
  'bg-[#0B0B0C] dark:bg-white',
  'bg-emerald-600',
  'bg-[#8A8A8E]',
  'bg-amber-600',
  'bg-emerald-500',
];

export const InterestAnalyticsView: React.FC<InterestAnalyticsViewProps> = ({
  connectedSpreadsheetId,
  connectedSheetTitle,
  interestedSheetTab,
  interestedSheetGid,
  interestedSheetExists,
  records,
  analytics,
  lastSyncedAt,
  isSyncing,
  isGoogleAuthed,
  error,
  onRefresh,
  onEnsureSheet,
  onGoToCustomers,
  onDismissError,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const sheetExternalUrl = useMemo(() => {
    if (!connectedSpreadsheetId) return null;
    const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      connectedSpreadsheetId
    )}/edit`;
    return interestedSheetGid !== null ? `${base}#gid=${interestedSheetGid}` : base;
  }, [connectedSpreadsheetId, interestedSheetGid]);

  const activeCategory = useMemo(() => {
    if (selectedCategory === 'ALL') return 'ALL';
    const exists = analytics.categories.some(
      (c) => c.category.toLowerCase() === selectedCategory.toLowerCase()
    );
    return exists ? selectedCategory : 'ALL';
  }, [selectedCategory, analytics.categories]);

  const equipmentBreakdown = useMemo(() => {
    if (activeCategory !== 'ALL') {
      const cat = analytics.categories.find(
        (c) => c.category.toLowerCase() === activeCategory.toLowerCase()
      );
      return (cat?.equipments ?? []).map((eq) => ({
        ...eq,
        category: cat?.category ?? activeCategory,
      }));
    }

    const totals = new Map<string, { name: string; category: string; count: number }>();
    let grandTotal = 0;
    for (const cat of analytics.categories) {
      for (const eq of cat.equipments) {
        grandTotal += eq.count;
        const key = `${cat.category.toLowerCase()}::${eq.name.toLowerCase()}`;
        const existing = totals.get(key);
        if (existing) {
          existing.count += eq.count;
        } else {
          totals.set(key, { name: eq.name, category: cat.category, count: eq.count });
        }
      }
    }

    return Array.from(totals.values())
      .map((item) => ({
        ...item,
        percentage: grandTotal > 0 ? Math.round((item.count / grandTotal) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 12);
  }, [activeCategory, analytics.categories]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (
        activeCategory !== 'ALL' &&
        rec.category.toLowerCase() !== activeCategory.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        rec.customerName.toLowerCase().includes(q) ||
        rec.phone.toLowerCase().includes(q) ||
        rec.company.toLowerCase().includes(q) ||
        rec.location.toLowerCase().includes(q) ||
        rec.category.toLowerCase().includes(q) ||
        rec.equipment.toLowerCase().includes(q) ||
        rec.summary.toLowerCase().includes(q)
      );
    });
  }, [records, activeCategory, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRecords = filteredRecords.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const isSheetConnected = Boolean(connectedSpreadsheetId && connectedSheetTitle);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
            Interest Analytics
          </h2>
          <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#C7C7CC]">
            {isSheetConnected
              ? `Live demand synced from "${connectedSheetTitle}" · ${interestedSheetTab || INTERESTED_SHEET_TAB_NAME} tab.`
              : 'Automatically analyzes completed calls, logs interested leads category-wise to Google Sheets, and tracks live demand.'}
          </p>
        </div>

        {isSheetConnected && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {sheetExternalUrl && interestedSheetExists && (
              <a
                href={sheetExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="vd-btn-secondary h-11 px-4 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Interested Sheet</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => void (interestedSheetExists ? onRefresh() : onEnsureSheet())}
              disabled={isSyncing || !isGoogleAuthed}
              className="vd-btn-primary h-11 px-5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>
                {isSyncing
                  ? 'Syncing...'
                  : interestedSheetExists
                    ? 'Sync & Analyze Calls'
                    : 'Create & Sync Sheet'}
              </span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-xs text-red-700 dark:text-red-300 leading-relaxed"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss analytics error"
            className="rounded-full p-1 hover:bg-red-500/15 transition-colors shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 4-Column KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Interested Customers</div>
          <div
            data-testid="kpi-interested-customers"
            className="mt-3 font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums"
          >
            {analytics.uniqueInterestedCustomers}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E] tabular-nums">
            {analytics.conversionPercentage !== null
              ? `${analytics.conversionPercentage}% of synced list`
              : `${analytics.totalInterestEntries} category entries`}
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Equipment Categories</div>
          <div
            data-testid="kpi-equipment-categories"
            className="mt-3 font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums"
          >
            {analytics.totalCategories}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E] tabular-nums">
            {analytics.totalInterestEntries} total selections
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Top Category Share</div>
          <div
            data-testid="kpi-top-category"
            className="mt-3 font-display text-3xl font-semibold text-[#F2511F] tabular-nums"
          >
            {analytics.topCategory ? `${analytics.topCategory.sharePercentage}%` : '0%'}
          </div>
          <div className="mt-1.5 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] truncate">
            {analytics.topCategory ? analytics.topCategory.category : 'No category data yet'}
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">High-Intent Ratio</div>
          <div
            data-testid="kpi-high-intent"
            className="mt-3 font-display text-3xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums"
          >
            {analytics.highIntentPercentage}%
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E] tabular-nums">
            {analytics.highIntentCustomers} high-intent{' '}
            {analytics.highIntentCustomers === 1 ? 'lead' : 'leads'}
          </div>
        </div>
      </div>

      {!isSheetConnected ? (
        <section className="vd-card px-6 py-14 text-center">
          <div className="mx-auto max-w-md space-y-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] border border-black/8 dark:border-white/10 text-[#8A8A8E]">
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Connect Your Google Sheet First
            </div>
            <p className="text-xs text-[#8A8A8E] leading-relaxed">
              Once connected, every completed AI call is automatically analyzed and interested customers are recorded into &ldquo;{INTERESTED_SHEET_TAB_NAME}&rdquo; with live percentage analytics.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onGoToCustomers}
                className="vd-btn-primary h-11 px-5 text-xs"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Go to Customers &amp; Connect Sheet</span>
              </button>
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* Category Ratio & Specific Equipment Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <section className="lg:col-span-7 vd-card p-6 flex flex-col gap-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#F2511F] shrink-0" />
                  <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                    Category Interest Ratio
                  </h3>
                </div>
                <div className="text-xs text-[#8A8A8E] tabular-nums">
                  {lastSyncedAt ? `Live · Updated ${lastSyncedAt}` : 'Real-time updates active'}
                </div>
              </div>

              {analytics.categories.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-10 text-center space-y-2.5">
                  <div className="font-display text-sm font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                    Waiting for Interested Call Data
                  </div>
                  <p className="max-w-sm text-xs text-[#8A8A8E] leading-relaxed">
                    When an AI call finishes and the customer expresses interest, the conversation is analyzed automatically, written to &ldquo;{interestedSheetTab || INTERESTED_SHEET_TAB_NAME}&rdquo;, and graphed here.
                  </p>
                  {!interestedSheetExists && (
                    <button
                      type="button"
                      onClick={() => void onEnsureSheet()}
                      disabled={isSyncing}
                      className="vd-btn-secondary h-10 px-4 text-xs mt-1"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      <span>Initialize &ldquo;{INTERESTED_SHEET_TAB_NAME}&rdquo; Tab</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {analytics.categories.map((cat, idx) => {
                    const isSelected =
                      activeCategory.toLowerCase() === cat.category.toLowerCase();
                    const fillClass = BAR_FILLS[idx % BAR_FILLS.length];
                    return (
                      <button
                        key={cat.category}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(isSelected ? 'ALL' : cat.category);
                          setPage(1);
                        }}
                        className={`w-full text-left rounded-2xl px-4 py-3 transition-colors border ${
                          isSelected
                            ? 'border-[#F2511F]/40 bg-[#F2511F]/6'
                            : 'border-transparent hover:bg-[#FAF9F7] dark:hover:bg-white/4'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <div className="min-w-0">
                            <span className="text-sm font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                              {cat.category}
                            </span>
                            <span className="ml-2 text-xs text-[#8A8A8E] tabular-nums">
                              {cat.interestedCount}{' '}
                              {cat.interestedCount === 1 ? 'customer' : 'customers'}
                              {cat.highIntentCount > 0 && (
                                <>
                                  <span className="mx-1" aria-hidden="true">·</span>
                                  <span className="text-[#F2511F] font-medium">
                                    {cat.highIntentCount} high intent
                                  </span>
                                </>
                              )}
                            </span>
                          </div>
                          <div className="shrink-0 text-right font-mono tabular-nums">
                            <div className="text-sm font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                              {cat.sharePercentage}%
                            </div>
                            {cat.customerRatioPercentage !== cat.sharePercentage && (
                              <div className="text-[11px] text-[#8A8A8E]">
                                {cat.customerRatioPercentage}% of leads
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-2 h-2 w-full rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${fillClass}`}
                            style={{ width: `${Math.max(2, Math.min(100, cat.sharePercentage))}%` }}
                          />
                        </div>

                        {cat.equipments.length > 0 && (
                          <div className="mt-1.5 text-xs text-[#8A8A8E] truncate">
                            Top items:{' '}
                            {cat.equipments
                              .slice(0, 3)
                              .map((e) => `${e.name} (${e.count})`)
                              .join(' · ')}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right: Specific Equipment Demand Breakdown */}
            <section className="lg:col-span-5 vd-card p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                    Specific Equipment Demand
                  </h3>
                  <p className="mt-0.5 text-xs text-[#8A8A8E]">
                    {activeCategory === 'ALL'
                      ? 'Most requested items across all categories'
                      : `Filtered to ${activeCategory}`}
                  </p>
                </div>
                {activeCategory !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('ALL');
                      setPage(1);
                    }}
                    className="text-xs font-medium text-[#F2511F] hover:underline whitespace-nowrap"
                  >
                    Show All
                  </button>
                )}
              </div>

              {equipmentBreakdown.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-10 text-center text-xs text-[#8A8A8E]">
                  Specific equipment mentions will appear here once interested leads are recorded.
                </div>
              ) : (
                <div className="divide-y divide-black/6 dark:divide-white/8">
                  {equipmentBreakdown.map((item) => (
                    <div
                      key={`${item.category}-${item.name}`}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#0B0B0C] dark:text-[#F5F5F7] truncate">
                          {item.name}
                        </div>
                        {activeCategory === 'ALL' && (
                          <div className="text-xs text-[#8A8A8E] truncate">{item.category}</div>
                        )}
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div className="text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                          {item.percentage}%
                        </div>
                        <div className="text-[11px] text-[#8A8A8E]">
                          {item.count} {item.count === 1 ? 'req' : 'reqs'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Interested Customers Records Table */}
          <section className="vd-card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-black/6 dark:border-white/8 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('ALL');
                    setPage(1);
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeCategory === 'ALL'
                      ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  All Categories ({records.length})
                </button>
                {analytics.categories.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.category);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      activeCategory.toLowerCase() === cat.category.toLowerCase()
                        ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                        : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                    }`}
                  >
                    {cat.category} ({cat.sharePercentage}%)
                  </button>
                ))}
              </div>

              <div className="relative w-full lg:w-64">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8A8E]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Search interested customers"
                  placeholder="Search customer, equipment..."
                  className="vd-input w-full pl-10 pr-4 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto max-h-[560px]">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-[#FAF9F7] dark:bg-[#1D1D20] border-b border-black/6 dark:border-white/8">
                  <tr className="text-xs font-medium text-[#8A8A8E]">
                    <th className="py-3 pl-6 pr-3 whitespace-nowrap">Recorded At</th>
                    <th className="py-3 px-3 whitespace-nowrap">Customer</th>
                    <th className="py-3 px-3 whitespace-nowrap">Phone</th>
                    <th className="py-3 px-3 whitespace-nowrap">Category</th>
                    <th className="py-3 px-3 whitespace-nowrap">Specific Equipment</th>
                    <th className="py-3 px-3 whitespace-nowrap">Intent</th>
                    <th className="py-3 pl-3 pr-6 whitespace-nowrap">Conversation Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6 dark:divide-white/8 text-sm">
                  {isSyncing && records.length === 0 ? (
                    Array.from({ length: 4 }).map((_, idx) => (
                      <tr key={idx}>
                        <td colSpan={7} className="px-6 py-4">
                          <div className="h-4 w-full rounded bg-black/5 dark:bg-white/5 animate-pulse" />
                        </td>
                      </tr>
                    ))
                  ) : pagedRecords.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs text-[#8A8A8E]">
                        {records.length === 0
                          ? `No interested customers recorded in "${interestedSheetTab || INTERESTED_SHEET_TAB_NAME}" yet.`
                          : 'No interested customers match your current category filter or search query.'}
                      </td>
                    </tr>
                  ) : (
                    pagedRecords.map((rec) => (
                      <tr
                        key={rec.id}
                        className="hover:bg-[#FAF9F7]/70 dark:hover:bg-white/3 transition-colors"
                      >
                        <td className="py-3.5 pl-6 pr-3 font-mono text-xs text-[#8A8A8E] tabular-nums whitespace-nowrap">
                          {rec.timestamp || '—'}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                            {rec.customerName}
                          </div>
                          {(rec.company || rec.location) && (
                            <div className="text-[11px] text-[#8A8A8E]">
                              {[rec.company, rec.location].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 font-mono text-xs text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums whitespace-nowrap">
                          {rec.phone || '—'}
                        </td>
                        <td className="py-3.5 px-3 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-nowrap">
                          {rec.category}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] max-w-[220px]">
                          <div className="truncate" title={rec.equipment}>
                            {rec.equipment}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-xs whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${INTENT_BADGE[rec.interestLevel]}`}
                          >
                            {rec.interestLevel}
                          </span>
                        </td>
                        <td className="py-3.5 pl-3 pr-6 text-xs text-[#8A8A8E] max-w-xs">
                          <div className="line-clamp-2" title={rec.summary}>
                            {rec.summary || '—'}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {filteredRecords.length > pageSize && (
              <div className="flex items-center justify-between border-t border-black/6 dark:border-white/8 px-6 py-3 text-xs text-[#8A8A8E]">
                <span className="tabular-nums">
                  Page {safePage} of {totalPages} · {filteredRecords.length} leads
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
        </>
      )}
    </div>
  );
};
