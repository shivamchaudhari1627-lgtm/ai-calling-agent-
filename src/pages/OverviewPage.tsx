import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Flame,
  IndianRupee,
  MessageSquareWarning,
  PhoneCall,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type {
  CallHistoryEntry,
  CallStatus,
  EquipmentInterestAnalytics,
  InboundBookingRecord,
  RoiDatePreset,
  SheetCustomer,
  WorkspaceSettings,
} from '../types/calling';
import type { DashboardTab } from '../components/layout/Sidebar';
import { buildDefaultWorkspaceSettings, getIstClockParts } from '../utils/callingWindow';
import { buildRoiCsvExport, computeRoiDashboardData } from '../utils/roiMetrics';
import { formatLeadTierLabel } from '../utils/leadScoring';

interface OverviewPageProps {
  callHistory: CallHistoryEntry[];
  customers: SheetCustomer[];
  bookings: InboundBookingRecord[];
  interestAnalytics: EquipmentInterestAnalytics;
  workspaceSettings?: WorkspaceSettings;
  connectedSheetTitle: string | null;
  isRefreshingHistory: boolean;
  onNavigate: (tab: DashboardTab) => void;
}

function formatShortDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: amount >= 100 ? 0 : 2,
  }).format(amount);
}

function getCallBadgeMeta(entry: CallHistoryEntry): {
  label: string;
  className: string;
} {
  if (entry.interestAnalysis?.interested) {
    return {
      label: 'Interested',
      className: 'bg-[#F2511F]/12 text-[#F2511F] border border-[#F2511F]/25',
    };
  }
  if (entry.status === 'Completed') {
    return {
      label: 'Completed',
      className:
        'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
    };
  }
  if (entry.status === 'Failed') {
    return {
      label: 'Failed',
      className: 'bg-red-500/12 text-red-700 dark:text-red-300 border border-red-500/25',
    };
  }
  return {
    label: entry.status,
    className:
      'bg-black/5 dark:bg-white/10 text-[#3A3A3C] dark:text-[#C7C7CC] border border-black/8 dark:border-white/10',
  };
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  callHistory,
  customers,
  bookings,
  interestAnalytics,
  workspaceSettings,
  connectedSheetTitle,
  isRefreshingHistory,
  onNavigate,
}) => {
  const todayIstKey = useMemo(() => getIstClockParts().dateKey, []);
  const sevenDaysAgoKey = useMemo(
    () => getIstClockParts(Date.now() - 6 * 24 * 60 * 60 * 1000).dateKey,
    []
  );

  const [datePreset, setDatePreset] = useState<RoiDatePreset>('7d');
  const [fromDate, setFromDate] = useState(sevenDaysAgoKey);
  const [toDate, setToDate] = useState(todayIstKey);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'INTERESTED' | CallStatus>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const effectiveSettings = useMemo(
    () => workspaceSettings ?? buildDefaultWorkspaceSettings(),
    [workspaceSettings]
  );

  const roi = useMemo(
    () =>
      computeRoiDashboardData({
        callHistory,
        bookings,
        settings: effectiveSettings,
        preset: datePreset,
        customRange: datePreset === 'custom' ? { fromDate, toDate } : undefined,
      }),
    [callHistory, bookings, effectiveSettings, datePreset, fromDate, toDate]
  );

  const chartGeometry = useMemo(() => {
    const width = 680;
    const height = 210;
    const padX = 28;
    const padTop = 20;
    const padBottom = 28;
    const plotH = height - padTop - padBottom;
    const series = roi.dailySeries;
    const maxVal = Math.max(4, ...series.map((d) => d.callsMade));

    const pts = series.map((d, idx) => {
      const x =
        series.length <= 1
          ? width / 2
          : padX + (idx / Math.max(1, series.length - 1)) * (width - padX * 2);
      const yTotal = padTop + plotH - (d.callsMade / maxVal) * plotH;
      const yAnswered = padTop + plotH - (d.answeredCalls / maxVal) * plotH;
      const yInterested = padTop + plotH - (d.interestedLeads / maxVal) * plotH;
      return { x, yTotal, yAnswered, yInterested, ...d };
    });

    const buildSmoothPath = (points: Array<{ x: number; y: number }>) => {
      if (points.length === 0) return '';
      if (points.length === 1) {
        return `M ${Math.max(padX, points[0].x - 40)} ${points[0].y} L ${Math.min(
          width - padX,
          points[0].x + 40
        )} ${points[0].y}`;
      }
      let d = `M ${points[0].x} ${points[0].y}`;
      for (let i = 0; i < points.length - 1; i += 1) {
        const p0 = points[i];
        const p1 = points[i + 1];
        const cx = (p0.x + p1.x) / 2;
        d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
      }
      return d;
    };

    const totalPath = buildSmoothPath(pts.map((p) => ({ x: p.x, y: p.yTotal })));
    const areaPath =
      pts.length > 1
        ? `${totalPath} L ${pts[pts.length - 1].x} ${padTop + plotH} L ${pts[0].x} ${
            padTop + plotH
          } Z`
        : '';
    const answeredPath = buildSmoothPath(pts.map((p) => ({ x: p.x, y: p.yAnswered })));

    return { width, height, padTop, plotH, maxVal, pts, totalPath, areaPath, answeredPath };
  }, [roi.dailySeries]);

  const handleExportCsv = () => {
    const csv = buildRoiCsvExport(roi);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vaanidial-roi-${roi.fromDateKey}-to-${roi.toDateKey}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const filteredCalls = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return callHistory.filter((item) => {
      if (statusFilter === 'INTERESTED') {
        if (!item.interestAnalysis?.interested) return false;
      } else if (statusFilter !== 'ALL' && item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.customerName.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.language.toLowerCase().includes(q)
      );
    });
  }, [callHistory, searchQuery, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredCalls.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedCalls = filteredCalls.slice((safePage - 1) * pageSize, safePage * pageSize);

  const labelStep = chartGeometry.pts.length > 10 ? Math.ceil(chartGeometry.pts.length / 7) : 1;
  const hasAnyDataInWindow = roi.callsMade > 0 || roi.bookingsCount > 0;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#8A8A8E]">
            {connectedSheetTitle
              ? `Workspace connected to "${connectedSheetTitle}" · ${customers.length} synced contacts`
              : 'Connect a Google Sheet in Customers or Sheet Settings to start outbound calling'}
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
            ROI &amp; Operations Overview
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div
            aria-label="ROI date range selector"
            className="flex flex-wrap items-center gap-1 rounded-full bg-white dark:bg-[#151517] p-1 border border-black/8 dark:border-white/10"
          >
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7d' },
                { id: '30d', label: '30d' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setDatePreset(preset.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  datePreset === preset.id
                    ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                    : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            data-testid="btn-export-roi-csv"
            className="vd-btn-secondary h-10 px-4 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>

          {!connectedSheetTitle && (
            <button
              type="button"
              onClick={() => onNavigate('sheet')}
              className="vd-btn-secondary h-10 px-4 text-xs"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Link Sheet</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('customers')}
            className="vd-btn-primary h-10 px-5 text-xs"
          >
            <span>Open Customers Queue</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {datePreset === 'custom' && (
        <div className="vd-card px-5 py-3 flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
            <Calendar className="h-3.5 w-3.5 text-[#F2511F]" />
            Custom IST Range:
          </span>
          <label className="inline-flex items-center gap-1.5 text-[#8A8A8E]">
            <span>From</span>
            <input
              type="date"
              value={fromDate}
              max={toDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-lg border border-black/10 dark:border-white/12 bg-white dark:bg-[#1D1D20] px-2.5 py-1 font-mono text-xs text-[#0B0B0C] dark:text-[#F5F5F7]"
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-[#8A8A8E]">
            <span>To</span>
            <input
              type="date"
              value={toDate}
              min={fromDate}
              max={todayIstKey}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-lg border border-black/10 dark:border-white/12 bg-white dark:bg-[#1D1D20] px-2.5 py-1 font-mono text-xs text-[#0B0B0C] dark:text-[#F5F5F7]"
            />
          </label>
          <span className="text-[#8A8A8E] ml-auto">{roi.dateRangeLabel}</span>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="vd-card p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#8A8A8E]">
            <span>Calls made ({roi.dateRangeLabel})</span>
            <PhoneCall className="h-3.5 w-3.5 text-[#8A8A8E]" />
          </div>
          <div className="font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {roi.callsMade}
          </div>
          <div className="text-xs font-medium text-[#F2511F] tabular-nums">
            {roi.callsMade > 0
              ? `${roi.answeredPct}% answered (${roi.answeredCalls} connected)`
              : 'No calls in selected period'}
          </div>
        </div>

        <div className="vd-card p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#8A8A8E]">
            <span>Avg duration &amp; minutes</span>
            <TrendingUp className="h-3.5 w-3.5 text-[#8A8A8E]" />
          </div>
          <div className="font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {roi.callsMade > 0 ? formatShortDuration(roi.avgDurationSec) : '—'}
          </div>
          <div className="text-xs text-[#8A8A8E] tabular-nums">
            {roi.totalMinutes > 0
              ? `${roi.totalMinutes} total talk mins logged`
              : 'Awaiting completed call duration'}
          </div>
        </div>

        <div className="vd-card p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#8A8A8E]">
            <span>Interested &amp; Hot leads</span>
            <Flame className="h-3.5 w-3.5 text-[#F2511F]" />
          </div>
          <div className="font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {roi.interestedLeads}
          </div>
          <div className="text-xs font-medium text-[#F2511F] tabular-nums">
            {roi.hotLeads} Hot · {interestAnalytics.highIntentCustomers} sheet-verified
          </div>
        </div>

        <div className="vd-card p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#8A8A8E]">
            <span>Bookings captured</span>
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
          </div>
          <div className="font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {roi.bookingsCount}
          </div>
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
            {bookings.filter((b) => b.bookingStatus === 'Confirmed').length} total confirmed
          </div>
        </div>
      </div>

      {/* ROI Economics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="vd-card p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-[#8A8A8E]">
            <span>Estimated AI + Telephony Cost</span>
            <IndianRupee className="h-3.5 w-3.5 text-[#8A8A8E]" />
          </div>
          <div className="font-display text-2xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {roi.callsMade > 0 ? formatInr(roi.estimatedCostInr) : '₹0'}
          </div>
          <div className="text-[11px] text-[#8A8A8E] tabular-nums">
            ₹{effectiveSettings.telephonyRatePerMinInr}/min Plivo + ₹
            {effectiveSettings.geminiCostPerMinInr}/min Gemini
          </div>
        </div>

        <div className="vd-card p-5 space-y-1.5">
          <div className="text-xs font-medium text-[#8A8A8E]">Cost per Interested Lead</div>
          <div className="font-display text-2xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {roi.costPerLeadInr !== null ? formatInr(roi.costPerLeadInr) : '—'}
          </div>
          <div className="text-[11px] text-[#8A8A8E]">
            {roi.interestedLeads > 0
              ? `Across ${roi.interestedLeads} interested calls`
              : 'Computed once leads qualify'}
          </div>
        </div>

        <div className="vd-card p-5 space-y-1.5">
          <div className="text-xs font-medium text-[#8A8A8E]">Cost per Booking</div>
          <div className="font-display text-2xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {roi.costPerBookingInr !== null ? formatInr(roi.costPerBookingInr) : '—'}
          </div>
          <div className="text-[11px] text-[#8A8A8E]">
            {roi.bookingsCount > 0
              ? `Across ${roi.bookingsCount} booked outcomes`
              : 'Computed once bookings arrive'}
          </div>
        </div>

        <div className="vd-card p-5 space-y-1.5">
          <div className="text-xs font-medium text-[#8A8A8E]">Staff Hours &amp; Cost Saved</div>
          <div className="font-display text-2xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {roi.staffHoursSaved > 0 ? `${roi.staffHoursSaved} hrs` : '0 hrs'}
          </div>
          <div className="text-[11px] text-[#8A8A8E] tabular-nums">
            {roi.estimatedHumanSavingsInr > 0
              ? `≈ ${formatInr(roi.estimatedHumanSavingsInr)} saved @ ₹${effectiveSettings.humanHourlyCostInr}/hr`
              : `Calculated @ ₹${effectiveSettings.humanHourlyCostInr}/hr manual baseline`}
          </div>
        </div>
      </div>

      {/* Analytics Visuals: Trend Chart + Conversion Funnel + Top Objections */}
      {!hasAnyDataInWindow ? (
        <section className="vd-card p-8 text-center space-y-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] border border-black/8 dark:border-white/10 text-[#8A8A8E]">
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
          </span>
          <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
            No Call Activity in &ldquo;{roi.dateRangeLabel}&rdquo;
          </h3>
          <p className="mx-auto max-w-md text-xs text-[#8A8A8E] leading-relaxed">
            VaaniDial shows strictly real call telemetry. Place an outbound call, run a live browser voice demo, or switch to &ldquo;30d&rdquo; to inspect call trends, conversion funnel, and customer objections.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Trend Chart */}
          <section className="lg:col-span-7 vd-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Call Volume Trend ({roi.dateRangeLabel})
                </h3>
                <p className="text-xs text-[#8A8A8E] mt-0.5">
                  Daily total calls vs. answered calls in IST.
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#0B0B0C] dark:bg-white" />
                  Dialed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#F2511F]" />
                  Answered
                </span>
              </div>
            </div>

            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                className="w-full h-52 overflow-visible"
                role="img"
                aria-label="ROI call volume trend chart"
              >
                <defs>
                  <linearGradient id="vdChartArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.12" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {[0, 0.5, 1].map((step) => {
                  const y = chartGeometry.padTop + chartGeometry.plotH * step;
                  return (
                    <line
                      key={step}
                      x1={24}
                      x2={chartGeometry.width - 24}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity={0.08}
                      strokeDasharray={step === 1 ? undefined : '4 4'}
                    />
                  );
                })}

                {chartGeometry.areaPath && (
                  <path
                    d={chartGeometry.areaPath}
                    fill="url(#vdChartArea)"
                    className="text-[#0B0B0C] dark:text-white"
                  />
                )}

                {chartGeometry.totalPath && (
                  <path
                    d={chartGeometry.totalPath}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    className="text-[#0B0B0C] dark:text-white"
                  />
                )}

                {chartGeometry.answeredPath && (
                  <path
                    d={chartGeometry.answeredPath}
                    fill="none"
                    stroke="#F2511F"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                )}

                {chartGeometry.pts.map((pt, idx) => (
                  <g key={pt.dateKey}>
                    <circle
                      cx={pt.x}
                      cy={pt.yTotal}
                      r={chartGeometry.pts.length > 15 ? '2.8' : '3.5'}
                      className="fill-[#0B0B0C] dark:fill-white"
                    >
                      <title>{`${pt.label}: ${pt.callsMade} dialed · ${pt.answeredCalls} answered · ${pt.interestedLeads} interested`}</title>
                    </circle>
                    <circle
                      cx={pt.x}
                      cy={pt.yAnswered}
                      r={chartGeometry.pts.length > 15 ? '2.5' : '3'}
                      fill="#F2511F"
                    >
                      <title>{`${pt.label}: ${pt.answeredCalls} answered · ₹${pt.estimatedCostInr}`}</title>
                    </circle>
                    {(idx % labelStep === 0 || idx === chartGeometry.pts.length - 1) && (
                      <text
                        x={pt.x}
                        y={chartGeometry.height - 6}
                        textAnchor="middle"
                        fontSize="10.5"
                        className="fill-[#8A8A8E]"
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                ))}
              </svg>
            </div>
          </section>

          {/* Funnel & Objections */}
          <section className="lg:col-span-5 space-y-6">
            <div className="vd-card p-6 space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Conversion Funnel
                </h3>
                <p className="text-xs text-[#8A8A8E] mt-0.5">
                  Drop-off progression across calls in this period.
                </p>
              </div>
              <div className="space-y-3">
                {roi.funnel.map((stage) => (
                  <div key={stage.stage} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                        {stage.stage}
                      </span>
                      <span className="font-mono text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums">
                        {stage.count} ({stage.percentageOfDialed}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          stage.stage === 'Booked'
                            ? 'bg-emerald-600'
                            : stage.stage === 'Interested'
                              ? 'bg-[#F2511F]'
                              : 'bg-[#0B0B0C] dark:bg-white'
                        }`}
                        style={{
                          width: `${
                            stage.count > 0 ? Math.max(4, Math.min(100, stage.percentageOfDialed)) : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="vd-card p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MessageSquareWarning className="h-4 w-4 text-[#F2511F] shrink-0" />
                <div>
                  <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                    Top Customer Objections
                  </h3>
                  <p className="text-xs text-[#8A8A8E] mt-0.5">
                    Extracted automatically by AI lead scoring after each call.
                  </p>
                </div>
              </div>

              {roi.topObjections.length === 0 ? (
                <p className="text-xs text-[#8A8A8E] py-2">
                  No customer objections captured yet in this period.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {roi.topObjections.slice(0, 5).map((item) => (
                    <div key={item.objection} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7] truncate">
                          {item.objection}
                        </span>
                        <span className="font-mono text-[#8A8A8E] tabular-nums shrink-0">
                          {item.count} ({item.percentage}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#F2511F]"
                          style={{ width: `${Math.max(6, Math.min(100, item.percentage))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Recent Calls Table */}
      <section className="vd-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-black/6 dark:border-white/8 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Recent Calls
              </h3>
              <p className="text-xs text-[#8A8A8E]">
                Live record of outbound and inbound AI conversations
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="lg:hidden text-xs font-medium text-[#F2511F] whitespace-nowrap"
            >
              Full history →
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'INTERESTED', label: 'Interested' },
                  { id: 'Completed', label: 'Completed' },
                  { id: 'No Answer', label: 'No Answer' },
                  { id: 'Failed', label: 'Failed' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(item.id);
                    setPage(1);
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === item.id
                      ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8A8A8E]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                aria-label="Search recent calls"
                placeholder="Search caller, phone..."
                className="vd-input w-full h-10 pl-9 pr-3 text-xs"
              />
            </div>

            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="hidden lg:inline-flex items-center gap-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:text-[#F2511F] transition-colors whitespace-nowrap shrink-0 pl-1"
            >
              <span>Full history</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#FAF9F7] dark:bg-[#1D1D20] border-b border-black/6 dark:border-white/8">
              <tr className="text-xs font-medium text-[#8A8A8E]">
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">Caller</th>
                <th className="py-3 px-3 whitespace-nowrap">Phone</th>
                <th className="py-3 px-3 whitespace-nowrap">Direction &amp; Language</th>
                <th className="py-3 px-3 whitespace-nowrap">Outcome &amp; Lead Tier</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Duration</th>
                <th className="py-3 pl-3 pr-6 whitespace-nowrap">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6 dark:divide-white/8 text-sm">
              {isRefreshingHistory && callHistory.length === 0 ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={6} className="px-6 py-4">
                      <div className="h-4 w-full rounded bg-black/5 dark:bg-white/5 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : pagedCalls.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-14 text-center">
                    <div className="mx-auto max-w-sm space-y-2">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] border border-black/8 dark:border-white/10 text-[#8A8A8E]">
                        <PhoneCall className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="font-display text-sm font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                        {callHistory.length === 0
                          ? 'No calls recorded yet'
                          : 'No calls match your filter'}
                      </div>
                      <p className="text-xs text-[#8A8A8E]">
                        {callHistory.length === 0
                          ? 'Connect your Google Sheet or launch a browser voice demo to see live transcripts and outcomes here.'
                          : 'Try clearing your search term or switching the status filter.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                pagedCalls.map((entry) => {
                  const badge = getCallBadgeMeta(entry);
                  const tier = entry.leadScoring?.tier;
                  return (
                    <tr
                      key={entry.callSid}
                      className="hover:bg-[#FAF9F7]/70 dark:hover:bg-white/3 transition-colors"
                    >
                      <td className="py-3.5 pl-6 pr-3 whitespace-nowrap">
                        <div className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                          {entry.customerName}
                        </div>
                        <div className="font-mono text-[11px] text-[#8A8A8E] tabular-nums">
                          {entry.startedAt}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums whitespace-nowrap">
                        {entry.phone}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] whitespace-nowrap">
                        {entry.callDirection === 'inbound' ? 'Inbound' : 'Outbound'} · {entry.language}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          {tier && (
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                tier === 'hot'
                                  ? 'bg-[#F2511F]/12 text-[#F2511F]'
                                  : tier === 'warm'
                                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                                    : 'bg-slate-500/12 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {formatLeadTierLabel(tier)} · {entry.leadScoring?.score}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs text-[#0B0B0C] dark:text-[#F5F5F7] text-right tabular-nums whitespace-nowrap">
                        {formatShortDuration(entry.durationSeconds)}
                      </td>
                      <td className="py-3.5 pl-3 pr-6 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] max-w-xs">
                        <div className="line-clamp-2">{entry.summary || '—'}</div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {filteredCalls.length > pageSize && (
          <div className="flex items-center justify-between border-t border-black/6 dark:border-white/8 px-6 py-3 text-xs text-[#8A8A8E]">
            <span className="tabular-nums">
              Page {safePage} of {totalPages} · {filteredCalls.length} calls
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
