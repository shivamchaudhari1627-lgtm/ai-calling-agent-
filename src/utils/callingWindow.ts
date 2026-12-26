import type { WorkspaceSettings } from '../types/calling';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_CALLING_WINDOW_START_IST = '09:00';
export const DEFAULT_CALLING_WINDOW_END_IST = '21:00';

export function normalizeHhMm(raw: unknown, fallback: string): string {
  const str = String(raw ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(str);
  if (!match) return fallback;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallback;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseHhMmToMinutes(raw: unknown, fallbackMinutes: number): number {
  const normalized = normalizeHhMm(raw, '');
  if (!normalized) return fallbackMinutes;
  const [hStr, mStr] = normalized.split(':');
  return Number(hStr) * 60 + Number(mStr);
}

export function getIstClockParts(nowMs: number = Date.now()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  minutesSinceMidnight: number;
  dateKey: string;
  clockLabel: string;
} {
  const shifted = new Date(nowMs + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const minutesSinceMidnight = hour * 60 + minute;
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const clockLabel = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} IST`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    minutesSinceMidnight,
    dateKey,
    clockLabel,
  };
}

export function formatIstDateTimeShort(ms: number): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms));
}

export interface CallingWindowEvaluation {
  allowed: boolean;
  enforced: boolean;
  startIst: string;
  endIst: string;
  currentIstClock: string;
  nextWindowStartMs: number;
  nextWindowStartIst: string;
  reason?: string;
}

/**
 * Evaluates whether current IST time falls inside the configured calling window [startIst, endIst).
 * Handles midnight-wrapping windows (if configured) cleanly and computes the exact next opening timestamp in UTC ms.
 */
export function evaluateCallingWindow(
  settings: Pick<
    WorkspaceSettings,
    'callingWindowStartIst' | 'callingWindowEndIst' | 'enforceCallingWindow'
  >,
  nowMs: number = Date.now()
): CallingWindowEvaluation {
  const startIst = normalizeHhMm(settings.callingWindowStartIst, DEFAULT_CALLING_WINDOW_START_IST);
  const endIst = normalizeHhMm(settings.callingWindowEndIst, DEFAULT_CALLING_WINDOW_END_IST);
  const startMin = parseHhMmToMinutes(startIst, 9 * 60);
  const endMin = parseHhMmToMinutes(endIst, 21 * 60);
  const parts = getIstClockParts(nowMs);

  const isInside =
    startMin === endMin
      ? true
      : startMin < endMin
        ? parts.minutesSinceMidnight >= startMin && parts.minutesSinceMidnight < endMin
        : parts.minutesSinceMidnight >= startMin || parts.minutesSinceMidnight < endMin;

  if (!settings.enforceCallingWindow || isInside) {
    return {
      allowed: true,
      enforced: Boolean(settings.enforceCallingWindow),
      startIst,
      endIst,
      currentIstClock: parts.clockLabel,
      nextWindowStartMs: nowMs,
      nextWindowStartIst: formatIstDateTimeShort(nowMs),
    };
  }

  // Compute UTC midnight for today's IST date
  const istMidnightUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0) - IST_OFFSET_MS;
  let nextWindowStartMs = istMidnightUtcMs + startMin * 60_000;
  if (nextWindowStartMs <= nowMs) {
    nextWindowStartMs += DAY_MS;
  }

  const nextWindowStartIst = formatIstDateTimeShort(nextWindowStartMs);
  return {
    allowed: false,
    enforced: true,
    startIst,
    endIst,
    currentIstClock: parts.clockLabel,
    nextWindowStartMs,
    nextWindowStartIst,
    reason: `Outside permitted IST calling window (${startIst}–${endIst} IST; currently ${parts.clockLabel}). Next window opens at ${nextWindowStartIst} IST.`,
  };
}

export function buildDefaultWorkspaceSettings(env?: {
  callingWindowStartIst?: string;
  callingWindowEndIst?: string;
  enforceCallingWindow?: string;
  telephonyRatePerMinInr?: string;
  geminiCostPerMinInr?: string;
  humanHourlyCostInr?: string;
}): WorkspaceSettings {
  const parseRate = (raw: string | undefined, fallback: number, min: number, max: number) => {
    const clean = (raw || '').trim();
    if (!clean) return fallback;
    const n = Number(clean);
    if (!Number.isFinite(n) || n < min || n > max) return fallback;
    return Math.round(n * 100) / 100;
  };

  const enforceRaw = (env?.enforceCallingWindow || '').trim().toLowerCase();
  const enforceCallingWindow = enforceRaw === 'false' || enforceRaw === '0' ? false : true;

  return {
    callingWindowStartIst: normalizeHhMm(
      env?.callingWindowStartIst,
      DEFAULT_CALLING_WINDOW_START_IST
    ),
    callingWindowEndIst: normalizeHhMm(env?.callingWindowEndIst, DEFAULT_CALLING_WINDOW_END_IST),
    enforceCallingWindow,
    telephonyRatePerMinInr: parseRate(env?.telephonyRatePerMinInr, 1.2, 0, 500),
    geminiCostPerMinInr: parseRate(env?.geminiCostPerMinInr, 0.5, 0, 500),
    humanHourlyCostInr: parseRate(env?.humanHourlyCostInr, 150, 0, 50000),
    updatedAt: new Date().toISOString(),
  };
}
