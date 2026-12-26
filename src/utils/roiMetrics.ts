import type {
  CallHistoryEntry,
  InboundBookingRecord,
  RoiDatePreset,
  WorkspaceSettings,
} from '../types/calling';
import { getIstClockParts } from './callingWindow.ts';
import { sanitizeSheetCellValue } from './sheetSchema.ts';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CustomDateRange {
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
}

export interface RoiDailyPoint {
  dateKey: string;
  label: string;
  callsMade: number;
  answeredCalls: number;
  interestedLeads: number;
  hotLeads: number;
  bookingsCount: number;
  estimatedCostInr: number;
}

export interface RoiFunnelStage {
  stage: 'Dialed' | 'Answered' | 'Interested' | 'Booked';
  count: number;
  percentageOfDialed: number;
}

export interface RoiObjectionStat {
  objection: string;
  count: number;
  percentage: number;
}

export interface RoiDashboardData {
  dateRangeLabel: string;
  fromDateKey: string;
  toDateKey: string;
  callsMade: number;
  answeredCalls: number;
  answeredPct: number;
  avgDurationSec: number;
  interestedLeads: number;
  hotLeads: number;
  bookingsCount: number;
  totalMinutes: number;
  estimatedCostInr: number;
  costPerLeadInr: number | null;
  costPerBookingInr: number | null;
  staffHoursSaved: number;
  estimatedHumanSavingsInr: number;
  dailySeries: RoiDailyPoint[];
  funnel: RoiFunnelStage[];
  topObjections: RoiObjectionStat[];
  filteredCalls: CallHistoryEntry[];
}

function parseDateKeyRange(dateKey: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateKey || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return Date.UTC(y, mo - 1, d, 0, 0, 0) - IST_OFFSET_MS;
}

export function resolveCallTimestampMs(call: Pick<CallHistoryEntry, 'startedAtMs' | 'startedAt'>): number {
  if (typeof call.startedAtMs === 'number' && Number.isFinite(call.startedAtMs) && call.startedAtMs > 0) {
    return call.startedAtMs;
  }
  const normalized = String(call.startedAt || '').trim();
  if (!normalized) return 0;
  // Format like "17 Dec 2026, 02:15:00 pm" or ISO
  const parsed = Date.parse(normalized);
  if (Number.isFinite(parsed)) return parsed;
  const cleaned = normalized.replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
  const retry = Date.parse(cleaned);
  return Number.isFinite(retry) ? retry : 0;
}

export function resolveBookingTimestampMs(booking: Pick<InboundBookingRecord, 'timestamp'>): number {
  const ts = String(booking.timestamp || '').trim();
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  if (Number.isFinite(parsed)) return parsed;
  const cleaned = ts.replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
  const retry = Date.parse(cleaned);
  return Number.isFinite(retry) ? retry : 0;
}

export function resolveRoiWindowBounds(
  preset: RoiDatePreset,
  customRange?: CustomDateRange,
  nowMs: number = Date.now()
): {
  startMs: number;
  endMs: number;
  fromDateKey: string;
  toDateKey: string;
  label: string;
  dayKeys: string[];
} {
  const todayParts = getIstClockParts(nowMs);
  const todayStartMs =
    Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day, 0, 0, 0) - IST_OFFSET_MS;
  const todayEndMs = todayStartMs + DAY_MS - 1;

  let startMs = todayStartMs;
  let endMs = todayEndMs;
  let label = 'Today';

  if (preset === '7d') {
    startMs = todayStartMs - 6 * DAY_MS;
    label = 'Last 7 Days';
  } else if (preset === '30d') {
    startMs = todayStartMs - 29 * DAY_MS;
    label = 'Last 30 Days';
  } else if (preset === 'custom') {
    const customStart = customRange?.fromDate ? parseDateKeyRange(customRange.fromDate) : null;
    const customEnd = customRange?.toDate ? parseDateKeyRange(customRange.toDate) : null;
    if (customStart !== null && customEnd !== null) {
      startMs = Math.min(customStart, customEnd);
      endMs = Math.max(customStart, customEnd) + DAY_MS - 1;
      label = `${customRange?.fromDate} to ${customRange?.toDate}`;
    } else if (customStart !== null) {
      startMs = customStart;
      endMs = Math.max(todayEndMs, customStart + DAY_MS - 1);
      label = `From ${customRange?.fromDate}`;
    } else {
      startMs = todayStartMs - 6 * DAY_MS;
      label = 'Last 7 Days';
    }
  }

  const fromDateKey = getIstClockParts(startMs).dateKey;
  const toDateKey = getIstClockParts(endMs).dateKey;

  const dayKeys: string[] = [];
  const maxDays = 90;
  for (let t = startMs; t <= endMs && dayKeys.length < maxDays; t += DAY_MS) {
    dayKeys.push(getIstClockParts(t).dateKey);
  }

  return { startMs, endMs, fromDateKey, toDateKey, label, dayKeys };
}

function formatDayLabelShort(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mo = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${Number(m[3])} ${months[mo]}`;
}

export function isAnsweredCall(call: CallHistoryEntry): boolean {
  return call.status === 'Completed' || (call.transcript?.length ?? 0) > 0;
}

export function isInterestedLeadCall(call: CallHistoryEntry): boolean {
  return Boolean(
    call.interestAnalysis?.interested ||
      call.leadScoring?.tier === 'hot' ||
      (call.leadScoring?.score ?? 0) >= 65
  );
}

export function isBookedCall(call: CallHistoryEntry, bookedCallSids: Set<string>): boolean {
  return Boolean(call.bookingDetails) || bookedCallSids.has(call.callSid);
}

export function computeRoiDashboardData(params: {
  callHistory: CallHistoryEntry[];
  bookings: InboundBookingRecord[];
  settings: WorkspaceSettings;
  preset: RoiDatePreset;
  customRange?: CustomDateRange;
  nowMs?: number;
}): RoiDashboardData {
  const { callHistory, bookings, settings, preset, customRange, nowMs = Date.now() } = params;
  const bounds = resolveRoiWindowBounds(preset, customRange, nowMs);

  const filteredCalls = callHistory.filter((call) => {
    const ts = resolveCallTimestampMs(call);
    if (ts <= 0) {
      // If timestamp missing/unparseable, include only when not filtering strictly out
      return preset === '30d';
    }
    return ts >= bounds.startMs && ts <= bounds.endMs;
  });

  const bookedCallSids = new Set<string>();
  let extraBookingsInWindow = 0;
  const filteredCallSidSet = new Set(filteredCalls.map((c) => c.callSid));

  for (const b of bookings) {
    if (b.bookingStatus === 'Cancelled') continue;
    const bTs = resolveBookingTimestampMs(b);
    const inRange = bTs > 0 ? bTs >= bounds.startMs && bTs <= bounds.endMs : preset === '30d';
    if (!inRange) continue;
    if (b.callSid) {
      bookedCallSids.add(b.callSid);
      if (!filteredCallSidSet.has(b.callSid)) {
        extraBookingsInWindow += 1;
      }
    } else {
      extraBookingsInWindow += 1;
    }
  }

  const callsMade = filteredCalls.length;
  let answeredCalls = 0;
  let totalDurationSec = 0;
  let interestedLeads = 0;
  let hotLeads = 0;
  let bookingsFromCalls = 0;

  const objectionCounts = new Map<string, number>();
  const seriesByDay = new Map<string, RoiDailyPoint>();
  for (const dayKey of bounds.dayKeys) {
    seriesByDay.set(dayKey, {
      dateKey: dayKey,
      label: formatDayLabelShort(dayKey),
      callsMade: 0,
      answeredCalls: 0,
      interestedLeads: 0,
      hotLeads: 0,
      bookingsCount: 0,
      estimatedCostInr: 0,
    });
  }

  const perMinuteTotalCost =
    Math.max(0, settings.telephonyRatePerMinInr) + Math.max(0, settings.geminiCostPerMinInr);

  for (const call of filteredCalls) {
    const answered = isAnsweredCall(call);
    const durSec = Math.max(0, Math.round(Number(call.durationSeconds) || 0));
    const interested = isInterestedLeadCall(call);
    const hot = call.leadScoring?.tier === 'hot';
    const booked = isBookedCall(call, bookedCallSids);

    if (answered) answeredCalls += 1;
    totalDurationSec += durSec;
    if (interested) interestedLeads += 1;
    if (hot) hotLeads += 1;
    if (booked) bookingsFromCalls += 1;

    if (Array.isArray(call.leadScoring?.objections)) {
      for (const rawObj of call.leadScoring.objections) {
        const cleanObj = rawObj.trim();
        if (!cleanObj) continue;
        const normalizedKey = cleanObj.toLowerCase();
        // Keep canonical casing of first occurrence by storing cleanly
        const existingKey = Array.from(objectionCounts.keys()).find(
          (k) => k.toLowerCase() === normalizedKey
        );
        const key = existingKey || cleanObj;
        objectionCounts.set(key, (objectionCounts.get(key) ?? 0) + 1);
      }
    }

    const ts = resolveCallTimestampMs(call);
    const dayKey = getIstClockParts(ts > 0 ? ts : nowMs).dateKey;
    const pt = seriesByDay.get(dayKey);
    if (pt) {
      pt.callsMade += 1;
      if (answered) pt.answeredCalls += 1;
      if (interested) pt.interestedLeads += 1;
      if (hot) pt.hotLeads += 1;
      if (booked) pt.bookingsCount += 1;
      pt.estimatedCostInr =
        Math.round((pt.estimatedCostInr + (durSec / 60) * perMinuteTotalCost) * 100) / 100;
    }
  }

  const bookingsCount = bookingsFromCalls + extraBookingsInWindow;
  const answeredPct = callsMade > 0 ? Math.round((answeredCalls / callsMade) * 100) : 0;
  const avgDurationSec =
    answeredCalls > 0
      ? Math.round(
          filteredCalls
            .filter((c) => isAnsweredCall(c))
            .reduce((acc, c) => acc + Math.max(0, Number(c.durationSeconds) || 0), 0) /
            answeredCalls
        )
      : callsMade > 0
        ? Math.round(totalDurationSec / callsMade)
        : 0;

  const totalMinutes = Math.round((totalDurationSec / 60) * 100) / 100;
  const estimatedCostInr = Math.round(totalMinutes * perMinuteTotalCost * 100) / 100;
  const costPerLeadInr =
    interestedLeads > 0 ? Math.round((estimatedCostInr / interestedLeads) * 100) / 100 : null;
  const costPerBookingInr =
    bookingsCount > 0 ? Math.round((estimatedCostInr / bookingsCount) * 100) / 100 : null;

  // Each handled call saves talk duration + ~1.5 min dial/wrap/CRM logging vs manual calling
  const manualEquivalentSeconds = totalDurationSec + callsMade * 90;
  const staffHoursSaved = Math.round((manualEquivalentSeconds / 3600) * 100) / 100;
  const estimatedHumanSavingsInr = Math.round(
    staffHoursSaved * Math.max(0, settings.humanHourlyCostInr)
  );

  const funnel: RoiFunnelStage[] = [
    {
      stage: 'Dialed',
      count: callsMade,
      percentageOfDialed: callsMade > 0 ? 100 : 0,
    },
    {
      stage: 'Answered',
      count: answeredCalls,
      percentageOfDialed: callsMade > 0 ? Math.round((answeredCalls / callsMade) * 100) : 0,
    },
    {
      stage: 'Interested',
      count: interestedLeads,
      percentageOfDialed: callsMade > 0 ? Math.round((interestedLeads / callsMade) * 100) : 0,
    },
    {
      stage: 'Booked',
      count: bookingsCount,
      percentageOfDialed: callsMade > 0 ? Math.round((bookingsCount / callsMade) * 100) : 0,
    },
  ];

  const totalObjectionMentions = Array.from(objectionCounts.values()).reduce((a, b) => a + b, 0);
  const topObjections: RoiObjectionStat[] = Array.from(objectionCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([objection, count]) => ({
      objection,
      count,
      percentage:
        totalObjectionMentions > 0 ? Math.round((count / totalObjectionMentions) * 100) : 0,
    }));

  return {
    dateRangeLabel: bounds.label,
    fromDateKey: bounds.fromDateKey,
    toDateKey: bounds.toDateKey,
    callsMade,
    answeredCalls,
    answeredPct,
    avgDurationSec,
    interestedLeads,
    hotLeads,
    bookingsCount,
    totalMinutes,
    estimatedCostInr,
    costPerLeadInr,
    costPerBookingInr,
    staffHoursSaved,
    estimatedHumanSavingsInr,
    dailySeries: Array.from(seriesByDay.values()),
    funnel,
    topObjections,
    filteredCalls,
  };
}

function escapeCsvField(raw: unknown): string {
  const neutralized = sanitizeSheetCellValue(String(raw ?? ''), 2000);
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildRoiCsvExport(data: RoiDashboardData): string {
  const lines: string[] = [];

  lines.push(['VaaniDial ROI Report', data.dateRangeLabel].map(escapeCsvField).join(','));
  lines.push(
    [
      'Metric',
      'Value',
    ]
      .map(escapeCsvField)
      .join(',')
  );

  const summaryRows: Array<[string, string | number]> = [
    ['Calls Made', data.callsMade],
    ['Answered Calls', data.answeredCalls],
    ['Answered %', `${data.answeredPct}%`],
    ['Avg Duration (sec)', data.avgDurationSec],
    ['Interested Leads', data.interestedLeads],
    ['Hot Leads', data.hotLeads],
    ['Bookings', data.bookingsCount],
    ['Total Minutes', data.totalMinutes],
    ['Estimated AI + Telephony Cost (INR)', data.estimatedCostInr],
    ['Cost Per Lead (INR)', data.costPerLeadInr ?? 'N/A'],
    ['Cost Per Booking (INR)', data.costPerBookingInr ?? 'N/A'],
    ['Estimated Staff Hours Saved', data.staffHoursSaved],
    ['Estimated Human Cost Saved (INR)', data.estimatedHumanSavingsInr],
  ];

  for (const [k, v] of summaryRows) {
    lines.push([k, v].map(escapeCsvField).join(','));
  }

  lines.push('');
  lines.push(
    [
      'Call SID',
      'Direction',
      'Timestamp',
      'Customer Name',
      'Phone',
      'Status',
      'Duration (s)',
      'Lead Tier',
      'Lead Score',
      'Sentiment',
      'Objections',
      'Next Best Action',
      'Summary',
    ]
      .map(escapeCsvField)
      .join(',')
  );

  for (const call of data.filteredCalls) {
    lines.push(
      [
        call.callSid,
        call.callDirection || 'outbound',
        call.startedAt,
        call.customerName,
        call.phone,
        call.status,
        call.durationSeconds,
        call.leadScoring?.tier || '',
        call.leadScoring?.score ?? '',
        call.leadScoring?.sentiment || '',
        (call.leadScoring?.objections || []).map((o) => sanitizeSheetCellValue(o, 120)).join('; '),
        call.leadScoring?.nextBestAction || '',
        call.summary,
      ]
        .map(escapeCsvField)
        .join(',')
    );
  }

  return lines.join('\n');
}
