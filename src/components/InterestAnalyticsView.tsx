import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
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

const INTENT_STYLE: Record<InterestedCustomerRecord['interestLevel'], string> = {
  High: 'text-emerald-700 font-semibold',
  Medium: 'text-zinc-900 font-medium',
  Low: 'text-amber-700 font-medium',
};

const BAR_FILLS = [
  'bg-zinc-900',
  'bg-emerald-700',
  'bg-zinc-600',
  'bg-amber-700',
  'bg-zinc-500',
  'bg-emerald-600',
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

  const sheetExternalUrl = useMemo(() => {
    if (!connectedSpreadsheetId) return null;
    const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      connectedSpreadsheetId
    )}/edit`;
    return interestedSheetGid !== null ? `${base}#gid=${interestedSheetGid}` : base;
  }, [connectedSpreadsheetId, interestedSheetGid]);

  // Reset selected category if it no longer exists after a sync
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

  const isSheetConnected = Boolean(connectedSpreadsheetId && connectedSheetTitle);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Interest Analytics
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            {isSheetConnected
              ? `Live equipment demand synced automatically from "${connectedSheetTitle}" · ${interestedSheetTab || INTERESTED_SHEET_TAB_NAME} tab.`
              : 'Automatically analyzes every completed call, records interested leads category-wise to Google Sheets, and tracks live equipment demand ratios.'}
          </p>
        </div>

        {isSheetConnected && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {sheetExternalUrl && interestedSheetExists && (
              <a
                href={sheetExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Interested Sheet
              </a>
            )}
            <button
              type="button"
              onClick={() => void (interestedSheetExists ? onRefresh() : onEnsureSheet())}
              disabled={isSyncing || !isGoogleAuthed}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing
                ? 'Syncing...'
                : interestedSheetExists
                  ? 'Sync & Analyze Calls'
                  : 'Create & Sync Sheet'}
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss analytics error"
            className="rounded p-0.5 text-red-500 hover:bg-red-100 hover:text-red-700 transition-colors shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-zinc-200 rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-r border-zinc-200 lg:border-b-0">
          <div className="text-xs text-zinc-500">Interested Customers</div>
          <div
            data-testid="kpi-interested-customers"
            className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums"
          >
            {analytics.uniqueInterestedCustomers}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 tabular-nums">
            {analytics.conversionPercentage !== null
              ? `${analytics.conversionPercentage}% of synced list`
              : `${analytics.totalInterestEntries} category entries`}
          </div>
        </div>

        <div className="px-5 py-4 border-b border-zinc-200 lg:border-b-0 lg:border-r">
          <div className="text-xs text-zinc-500">Equipment Categories</div>
          <div
            data-testid="kpi-equipment-categories"
            className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums"
          >
            {analytics.totalCategories}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 tabular-nums">
            {analytics.totalInterestEntries} total selections
          </div>
        </div>

        <div className="px-5 py-4 border-r border-zinc-200">
          <div className="text-xs text-zinc-500">Top Category Share</div>
          <div
            data-testid="kpi-top-category"
            className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums"
          >
            {analytics.topCategory ? `${analytics.topCategory.sharePercentage}%` : '0%'}
          </div>
          <div className="mt-0.5 text-xs text-zinc-600 truncate">
            {analytics.topCategory ? analytics.topCategory.category : 'No category data yet'}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs text-zinc-500">High-Intent Ratio</div>
          <div
            data-testid="kpi-high-intent"
            className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums"
          >
            {analytics.highIntentPercentage}%
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 tabular-nums">
            {analytics.highIntentCustomers} high-intent{' '}
            {analytics.highIntentCustomers === 1 ? 'lead' : 'leads'}
          </div>
        </div>
      </div>

      {!isSheetConnected ? (
        <section className="rounded-lg border border-zinc-200 bg-white px-6 py-14 text-center">
          <div className="mx-auto max-w-md space-y-3">
            <div className="font-display text-sm font-semibold text-zinc-900">
              Connect Your Google Sheet First
            </div>
            <p className="text-xs text-zinc-500 leading-relaxed">
              Once your Google Sheet is connected, every completed AI call is automatically analyzed and interested customers are recorded category-wise into an "{INTERESTED_SHEET_TAB_NAME}" sheet tab with real-time percentage analytics here.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={onGoToCustomers}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 transition-colors"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Go to Customers & Connect Sheet
              </button>
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* Category Ratio & Specific Equipment Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left: Category-Wise Percentage Ratio */}
            <section className="lg:col-span-7 rounded-lg border border-zinc-200 bg-white p-5 flex flex-col gap-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-zinc-500 shrink-0" />
                  <h2 className="font-display text-sm font-semibold text-zinc-900">
                    Equipment Category Interest Ratio
                  </h2>
                </div>
                <div className="text-xs text-zinc-500 tabular-nums">
                  {lastSyncedAt ? `Live · Updated ${lastSyncedAt}` : 'Real-time updates active'}
                </div>
              </div>

              {analytics.categories.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-10 text-center space-y-2.5">
                  <div className="font-display text-sm font-semibold text-zinc-900">
                    Waiting for Interested Call Data
                  </div>
                  <p className="max-w-sm text-xs text-zinc-500 leading-relaxed">
                    When an AI phone call or live voice demo finishes and the customer expresses interest in equipment, the conversation is analyzed automatically, written to "{interestedSheetTab || INTERESTED_SHEET_TAB_NAME}", and graphed here in real time.
                  </p>
                  {!interestedSheetExists && (
                    <button
                      type="button"
                      onClick={() => void onEnsureSheet()}
                      disabled={isSyncing}
                      className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 transition-colors"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Initialize "{INTERESTED_SHEET_TAB_NAME}" Tab Now
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  {analytics.categories.map((cat, idx) => {
                    const isSelected =
                      activeCategory.toLowerCase() === cat.category.toLowerCase();
                    const fillClass = BAR_FILLS[idx % BAR_FILLS.length];
                    return (
                      <button
                        key={cat.category}
                        type="button"
                        onClick={() =>
                          setSelectedCategory(isSelected ? 'ALL' : cat.category)
                        }
                        className={`w-full text-left rounded-md px-3 py-2.5 transition-colors border ${
                          isSelected
                            ? 'border-zinc-900 bg-zinc-50'
                            : 'border-transparent hover:bg-zinc-50/80'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <div className="min-w-0">
                            <span className="text-sm font-medium text-zinc-900">
                              {cat.category}
                            </span>
                            <span className="ml-2 text-xs text-zinc-500 tabular-nums">
                              {cat.interestedCount}{' '}
                              {cat.interestedCount === 1 ? 'customer' : 'customers'}
                              {cat.highIntentCount > 0 && (
                                <>
                                  <span className="mx-1" aria-hidden="true">·</span>
                                  <span className="text-emerald-700">
                                    {cat.highIntentCount} high intent
                                  </span>
                                </>
                              )}
                            </span>
                          </div>
                          <div className="shrink-0 text-right font-mono tabular-nums">
                            <div className="text-sm font-semibold text-zinc-900">
                              {cat.sharePercentage}%
                            </div>
                            {cat.customerRatioPercentage !== cat.sharePercentage && (
                              <div className="text-[11px] text-zinc-500">
                                {cat.customerRatioPercentage}% of leads
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-2 h-2 w-full rounded-sm bg-zinc-100 overflow-hidden">
                          <div
                            className={`h-full rounded-sm transition-all duration-300 ${fillClass}`}
                            style={{ width: `${Math.max(2, Math.min(100, cat.sharePercentage))}%` }}
                          />
                        </div>

                        {cat.equipments.length > 0 && (
                          <div className="mt-1.5 text-xs text-zinc-500 truncate">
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
            <section className="lg:col-span-5 rounded-lg border border-zinc-200 bg-white p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-semibold text-zinc-900">
                    Specific Equipment Demand
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {activeCategory === 'ALL'
                      ? 'Most requested equipment across all categories'
                      : `Filtered to ${activeCategory}`}
                  </p>
                </div>
                {activeCategory !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('ALL')}
                    className="text-xs font-medium text-zinc-600 hover:text-zinc-900 whitespace-nowrap"
                  >
                    Show All
                  </button>
                )}
              </div>

              {equipmentBreakdown.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-10 text-center text-xs text-zinc-500">
                  Specific equipment mentions will appear here once interested leads are recorded.
                </div>
              ) : (
                <div className="divide-y divide-zinc-100">
                  {equipmentBreakdown.map((item) => (
                    <div
                      key={`${item.category}-${item.name}`}
                      className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-zinc-900 truncate">
                          {item.name}
                        </div>
                        {activeCategory === 'ALL' && (
                          <div className="text-xs text-zinc-500 truncate">{item.category}</div>
                        )}
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div className="text-xs font-semibold text-zinc-900">
                          {item.percentage}%
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {item.count} {item.count === 1 ? 'req' : 'reqs'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Interested Customers Google Sheet Records Table */}
          <section className="rounded-lg border border-zinc-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-zinc-200 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-1 rounded-md bg-zinc-100 p-1 w-fit">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeCategory === 'ALL'
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  All Categories ({records.length})
                </button>
                {analytics.categories.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => setSelectedCategory(cat.category)}
                    className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      activeCategory.toLowerCase() === cat.category.toLowerCase()
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {cat.category} ({cat.sharePercentage}%)
                  </button>
                ))}
              </div>

              <div className="relative w-full lg:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search interested customers"
                  placeholder="Search customer, equipment..."
                  className="w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500">
                    <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Recorded At</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Customer</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Phone</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Equipment Category</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Specific Equipment</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Intent</th>
                    <th className="py-2.5 pl-3 pr-5 whitespace-nowrap">Conversation Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-sm">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs text-zinc-500">
                        {records.length === 0
                          ? `No interested customers recorded in "${interestedSheetTab || INTERESTED_SHEET_TAB_NAME}" yet. Interested leads are added automatically as soon as calls finish.`
                          : 'No interested customers match your current category filter or search query.'}
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((rec) => (
                      <tr key={rec.id} className="hover:bg-zinc-50/70 transition-colors">
                        <td className="py-3 pl-5 pr-3 font-mono text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                          {rec.timestamp || '—'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium text-zinc-900">{rec.customerName}</div>
                          {(rec.company || rec.location) && (
                            <div className="text-[11px] text-zinc-500">
                              {[rec.company, rec.location].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-zinc-800 tabular-nums whitespace-nowrap">
                          {rec.phone || '—'}
                        </td>
                        <td className="py-3 px-3 text-xs font-medium text-zinc-900 whitespace-nowrap">
                          {rec.category}
                        </td>
                        <td className="py-3 px-3 text-xs text-zinc-800 max-w-[220px]">
                          <div className="truncate" title={rec.equipment}>
                            {rec.equipment}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          <span className={INTENT_STYLE[rec.interestLevel]}>
                            {rec.interestLevel}
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-5 text-xs text-zinc-600 max-w-xs">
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
          </section>
        </>
      )}
    </div>
  );
};
