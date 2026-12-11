import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, LiveServerMessage, Modality, Type } from '@google/genai';
import {
  buildExotelFlowUrl,
  cleanEnvValue,
  ExotelPcmChunker,
  explainExotelError,
  extractExotelStartMetadata,
  formatExotelDialNumber,
  getExotelAuthCandidates,
  getExotelCandidateSubdomains,
  inspectExotelCredentialFormat,
  isExotelVoicebotPath,
  parseExotelCustomField,
  resamplePcm16,
  resolveDynamicVoicebotWsUrl,
  sanitizeExotelCustomFieldValue,
  sanitizeExotelSubdomain,
} from './src/utils/exotelAudio.ts';
import {
  ALLOWED_VOICE_NAMES,
  CALL_STATUSES,
  columnIndexToLetter,
  extractSpreadsheetId,
  getDefaultPromptForLanguage,
  isActiveCallRecordStale,
  normalizeIndianPhone,
  parseSheetValuesToCustomers,
  reconcileCustomerCallingStatus,
  sanitizeSheetCellValue,
  validateCustomerCallEligibility,
} from './src/utils/sheetSchema.ts';
import type {
  CallHistoryEntry,
  CallStatus,
  CallTranscriptTurn,
  ConversationLanguage,
} from './src/types/calling.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const DEFAULT_EXOTEL_APP_ID = '1420128';
const DEFAULT_EXOTEL_CALLER_ID = '09513886363';

const TERMINAL_EXOTEL_STATUSES = new Set([
  'completed',
  'no-answer',
  'busy',
  'failed',
  'canceled',
  'cancelled',
]);

const MAX_CALL_RECORDS = 500;
const TOKEN_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_TOKEN_CACHE_ENTRIES = 200;

interface VerifiedGoogleUser {
  sub: string;
  email?: string;
}

interface InternalCallRecord extends CallHistoryEntry {
  ownerSub: string;
  webhookToken: string;
  spreadsheetId: string;
  sheetTab: string;
  subdomain: string;
  exotelAuthHeader?: string;
  systemPrompt: string;
  terminal: boolean;
  streamConnected: boolean;
  startedAtMs: number;
  lastPolledExotelAt: number;
}

const callRecords = new Map<string, InternalCallRecord>();
const activeCallBySheetRow = new Map<string, string>(); // `${spreadsheetId}:${sheetTab}:${rowNumber}` -> callSid
const verifiedTokenCache = new Map<string, { user: VerifiedGoogleUser; expiresAt: number }>();
const pendingVoiceDemoTickets = new Map<string, { callSid: string; expiresAt: number }>();

interface VoicebotTraceEvent {
  at: string;
  event: string;
  detail: string;
}
const recentVoicebotEvents: VoicebotTraceEvent[] = [];

function recordVoicebotEvent(event: string, detail: string): void {
  recentVoicebotEvents.unshift({
    at: formatIstClock(),
    event,
    detail: detail.slice(0, 260),
  });
  if (recentVoicebotEvents.length > 25) {
    recentVoicebotEvents.length = 25;
  }
}

function appendTranscriptTurn(
  record: InternalCallRecord,
  speaker: 'agent' | 'customer',
  text: string
): void {
  const clean = text.trim();
  if (!clean) return;
  const prev = record.transcript[record.transcript.length - 1];
  if (prev && prev.speaker === speaker) {
    prev.text = `${prev.text} ${clean}`.replace(/\s+/g, ' ').trim();
  } else {
    const turn: CallTranscriptTurn = {
      id: `turn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      speaker,
      text: clean,
      timestamp: formatIstClock(),
    };
    record.transcript.push(turn);
  }
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function storeCallRecord(record: InternalCallRecord): void {
  callRecords.set(record.callSid, record);
  if (callRecords.size > MAX_CALL_RECORDS) {
    const oldestTerminal = Array.from(callRecords.values())
      .filter((r) => r.terminal)
      .sort((a, b) => a.startedAtMs - b.startedAtMs);
    for (const old of oldestTerminal) {
      if (callRecords.size <= MAX_CALL_RECORDS) break;
      callRecords.delete(old.callSid);
    }
  }
}

async function verifyGoogleAccessToken(accessToken: string): Promise<VerifiedGoogleUser | null> {
  if (!accessToken || accessToken.length < 20 || accessToken.length > 4096) {
    return null;
  }
  const cacheKey = crypto.createHash('sha256').update(accessToken).digest('hex');
  const now = Date.now();
  const cached = verifiedTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.user;
  }

  let verifiedSub = '';
  let verifiedEmail: string | undefined;

  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        sub?: unknown;
        email?: unknown;
      };
      if (typeof body.sub === 'string' && body.sub.trim()) {
        verifiedSub = body.sub.trim();
        verifiedEmail = typeof body.email === 'string' ? body.email : undefined;
      }
    }
  } catch {
    // Fall through to tokeninfo check below
  }

  // Fallback for Sheets-scoped OAuth tokens where userinfo may reject missing profile scope
  if (!verifiedSub) {
    try {
      const tokenInfoRes = await fetch('https://oauth2.googleapis.com/tokeninfo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ access_token: accessToken }).toString(),
      });
      if (tokenInfoRes.ok) {
        const info = (await tokenInfoRes.json().catch(() => ({}))) as {
          sub?: unknown;
          user_id?: unknown;
          email?: unknown;
          expires_in?: unknown;
        };
        const candidateSub =
          typeof info.sub === 'string' && info.sub.trim()
            ? info.sub.trim()
            : typeof info.user_id === 'string' && info.user_id.trim()
              ? info.user_id.trim()
              : '';
        if (candidateSub) {
          verifiedSub = candidateSub;
          verifiedEmail = typeof info.email === 'string' ? info.email : undefined;
        }
      }
    } catch {
      // ignore network failure
    }
  }

  if (!verifiedSub) {
    verifiedTokenCache.delete(cacheKey);
    return null;
  }

  const user: VerifiedGoogleUser = {
    sub: verifiedSub,
    email: verifiedEmail,
  };
  if (verifiedTokenCache.size >= MAX_TOKEN_CACHE_ENTRIES) {
    const firstKey = verifiedTokenCache.keys().next().value;
    if (firstKey) verifiedTokenCache.delete(firstKey);
  }
  verifiedTokenCache.set(cacheKey, { user, expiresAt: now + TOKEN_CACHE_TTL_MS });
  return user;
}

function makeRowKey(spreadsheetId: string, sheetTab: string, rowNumber: number): string {
  return `${spreadsheetId}:${sheetTab}:${rowNumber}`;
}

function formatIstTimestamp(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);
}

function formatIstClock(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);
}

function getExotelAppId(): string {
  return cleanEnvValue(process.env.EXOTEL_APP_ID) || DEFAULT_EXOTEL_APP_ID;
}

function getExotelCallerId(): string {
  return cleanEnvValue(process.env.EXOTEL_CALLER_ID) || DEFAULT_EXOTEL_CALLER_ID;
}

function getExotelSid(): string {
  return cleanEnvValue(process.env.EXOTEL_SID);
}

function getPublicHostFromRequest(req?: express.Request | http.IncomingMessage): string {
  if (!req) return '';
  return String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
}

function getVoicebotWsUrl(req?: express.Request | http.IncomingMessage): string {
  return resolveDynamicVoicebotWsUrl({
    configuredWsUrl: process.env.EXOTEL_VOICEBOT_WS_URL,
    requestHost: getPublicHostFromRequest(req),
    appUrl: process.env.RENDER_EXTERNAL_URL || process.env.APP_URL,
  });
}

function getPublicHttpOrigin(req?: express.Request): string {
  const wsUrl = getVoicebotWsUrl(req);
  if (!wsUrl) return '';
  try {
    const u = new URL(wsUrl);
    const proto = u.protocol === 'ws:' ? 'http:' : 'https:';
    return `${proto}//${u.host}`;
  } catch {
    return '';
  }
}

function getExotelConfigStatus(includeDetails: boolean = false, req?: express.Request) {
  const configured = Boolean(
    cleanEnvValue(process.env.EXOTEL_API_KEY) &&
      cleanEnvValue(process.env.EXOTEL_API_TOKEN) &&
      getExotelSid() &&
      getExotelCallerId() &&
      getExotelAppId()
  );
  if (!includeDetails) {
    return {
      configured,
      appId: '',
      callerId: '',
      subdomain: '',
      voicebotWsUrl: '',
    };
  }
  return {
    configured,
    appId: getExotelAppId(),
    callerId: getExotelCallerId(),
    subdomain: sanitizeExotelSubdomain(cleanEnvValue(process.env.EXOTEL_SUBDOMAIN)) || 'auto',
    voicebotWsUrl: getVoicebotWsUrl(req),
  };
}

async function verifyExotelCallSidWithApi(callSid: string): Promise<{
  valid: boolean;
  from?: string;
  to?: string;
  customField?: string;
  subdomain?: string;
}> {
  if (!callSid) return { valid: false };
  const sid = getExotelSid();
  const authCandidates = getExotelAuthHeaders();
  if (!sid || authCandidates.length === 0) return { valid: false };
  const subdomains = getExotelCandidateSubdomains(cleanEnvValue(process.env.EXOTEL_SUBDOMAIN));
  for (const subdomain of subdomains) {
    for (const auth of authCandidates) {
      try {
        const res = await fetch(
          `https://${subdomain}/v1/Accounts/${encodeURIComponent(sid)}/Calls/${encodeURIComponent(
            callSid
          )}.json`,
          { headers: { Authorization: `Basic ${auth.header}` } }
        );
        if (res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            Call?: { From?: string; To?: string; CustomField?: string };
          };
          return {
            valid: true,
            from: body?.Call?.From,
            to: body?.Call?.To,
            customField: body?.Call?.CustomField,
            subdomain,
          };
        }
        if (res.status !== 401) break;
      } catch {
        break;
      }
    }
  }
  return { valid: false };
}

function getExotelAuthHeaders(): Array<{ mode: 'key_token' | 'sid_token' | 'token_key'; header: string }> {
  return getExotelAuthCandidates({
    apiKey: process.env.EXOTEL_API_KEY,
    apiToken: process.env.EXOTEL_API_TOKEN,
    sid: process.env.EXOTEL_SID,
  });
}

function mapExotelStatusToCallStatus(rawExotelStatus: string): CallStatus {
  const s = (rawExotelStatus || '').trim().toLowerCase();
  if (s === 'completed') return 'Completed';
  if (s === 'no-answer' || s === 'no_answer') return 'No Answer';
  if (s === 'busy') return 'Busy';
  if (s === 'failed' || s === 'canceled' || s === 'cancelled') return 'Failed';
  return 'Calling';
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match && match[1].trim() ? match[1].trim() : null;
}

function escapeSheetTab(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

async function fetchGoogleSheetsJson<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      body?.error?.message ||
      `Google Sheets API rejected the request (HTTP ${res.status}).`;
    const err = new Error(msg) as Error & { statusCode?: number };
    err.statusCode = res.status;
    throw err;
  }
  return body as T;
}

async function syncLiveGoogleSheet(
  spreadsheetIdInput: string,
  requestedTab: string | undefined,
  accessToken: string
) {
  const spreadsheetId = extractSpreadsheetId(spreadsheetIdInput);
  if (!spreadsheetId) {
    const err = new Error('Enter a valid Google Sheets URL or Spreadsheet ID.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets.properties.title`;

  const meta = await fetchGoogleSheetsJson<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(metaUrl, accessToken);

  const tabs = (meta.sheets ?? [])
    .map((s) => s.properties?.title)
    .filter((t): t is string => Boolean(t));

  if (tabs.length === 0) {
    const err = new Error('This Google Spreadsheet has no readable worksheet tabs.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const sheetTab =
    requestedTab && tabs.includes(requestedTab) ? requestedTab : tabs[0];

  const range = encodeURIComponent(`${escapeSheetTab(sheetTab)}!A1:Z1000`);
  const valuesUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${range}`;

  const data = await fetchGoogleSheetsJson<{ values?: string[][] }>(
    valuesUrl,
    accessToken
  );

  const parsed = parseSheetValuesToCustomers(data.values ?? []);

  // Reconcile live server call state against Google Sheet statuses:
  // - Expire stale active calls and poll Exotel for calls older than 60s
  // - Overlay "Calling" ONLY for genuinely active non-stale calls
  // - Auto-heal stale "Calling" cells in the Google Sheet back to "Pending" when no call is active
  const nowMs = Date.now();
  const staleCallingRows: number[] = [];
  const customers = [];

  for (const customer of parsed.customers) {
    const key = makeRowKey(spreadsheetId, sheetTab, customer.rowNumber);
    const activeSid = activeCallBySheetRow.get(key);
    let hasLiveActiveCall = false;

    if (activeSid) {
      const rec = callRecords.get(activeSid);
      if (!rec) {
        activeCallBySheetRow.delete(key);
      } else {
        if (
          !rec.terminal &&
          rec.subdomain !== 'voice-demo' &&
          nowMs - rec.startedAtMs > 60_000
        ) {
          await pollExotelCallStatus(rec);
        }
        if (isActiveCallRecordStale(rec, nowMs)) {
          activeCallBySheetRow.delete(key);
          if (!rec.terminal) {
            rec.terminal = true;
            rec.endedAt = rec.endedAt || formatIstTimestamp();
            if (rec.status === 'Calling') {
              rec.status = rec.transcript.length > 0 ? 'Completed' : 'No Answer';
            }
          }
        } else {
          hasLiveActiveCall = true;
        }
      }
    }

    const reconciled = reconcileCustomerCallingStatus(customer.status, hasLiveActiveCall);
    if (reconciled.staleCallingCleared) {
      staleCallingRows.push(customer.rowNumber);
    }
    customers.push(
      reconciled.status === customer.status
        ? customer
        : { ...customer, status: reconciled.status }
    );
  }

  // Persist auto-healed stale "Calling" -> "Pending" back to Google Sheet so it never reappears
  if (staleCallingRows.length > 0 && parsed.columnMap.statusIndex >= 0) {
    try {
      const statusColLetter = columnIndexToLetter(parsed.columnMap.statusIndex);
      const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`;
      await fetchGoogleSheetsJson(batchUrl, accessToken, {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: staleCallingRows.map((rowNumber) => ({
            range: `${escapeSheetTab(sheetTab)}!${statusColLetter}${rowNumber}`,
            values: [['Pending']],
          })),
        }),
      });
      console.log(
        `[Sheet Sync] Auto-cleared ${staleCallingRows.length} stale "Calling" row(s) back to Pending: rows ${staleCallingRows.join(', ')}`
      );
    } catch (healErr) {
      console.log(
        `[Sheet Sync] Could not write auto-healed Pending status back to sheet (non-fatal): ${
          healErr instanceof Error ? healErr.message : String(healErr)
        }`
      );
    }
  }

  return {
    spreadsheetId,
    spreadsheetTitle: meta.properties?.title || 'Untitled Google Sheet',
    sheetTab,
    tabs,
    headers: parsed.headers,
    columnMap: parsed.columnMap,
    customers,
    syncedAt: new Date().toISOString(),
  };
}

async function writeCustomerStatusToSheet(params: {
  spreadsheetId: string;
  sheetTab: string;
  rowNumber: number;
  status: CallStatus;
  summary?: string;
  durationSeconds?: number;
  lastCalled?: string;
  accessToken: string;
}): Promise<{ updatedColumns: string[] }> {
  const {
    spreadsheetId,
    sheetTab,
    rowNumber,
    status,
    summary,
    durationSeconds,
    lastCalled,
    accessToken,
  } = params;

  const headerRange = encodeURIComponent(`${escapeSheetTab(sheetTab)}!A1:Z1`);
  const headerData = await fetchGoogleSheetsJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${headerRange}`,
    accessToken
  );

  const rawHeaders = (headerData.values?.[0] ?? []).map((h) => String(h ?? '').trim());
  const parsedHeaders = parseSheetValuesToCustomers([rawHeaders]);
  const colMap = parsedHeaders.columnMap;

  const updates: Array<{ range: string; values: string[][] }> = [];
  const updatedColumns: string[] = [];

  // Determine or append Call Status column
  let statusColIdx = colMap.statusIndex;
  if (statusColIdx < 0) {
    statusColIdx = rawHeaders.length;
    const colLetter = columnIndexToLetter(statusColIdx);
    updates.push({
      range: `${escapeSheetTab(sheetTab)}!${colLetter}1`,
      values: [['Call Status']],
    });
  }
  const statusColLetter = columnIndexToLetter(statusColIdx);
  updates.push({
    range: `${escapeSheetTab(sheetTab)}!${statusColLetter}${rowNumber}`,
    values: [[status]],
  });
  updatedColumns.push('Call Status');

  if (summary && colMap.summaryIndex >= 0) {
    const safeSummary = sanitizeSheetCellValue(summary, 2000);
    if (safeSummary) {
      const letter = columnIndexToLetter(colMap.summaryIndex);
      updates.push({
        range: `${escapeSheetTab(sheetTab)}!${letter}${rowNumber}`,
        values: [[safeSummary]],
      });
      updatedColumns.push('Call Summary');
    }
  }

  if (lastCalled && colMap.lastCalledIndex >= 0) {
    const safeLastCalled = sanitizeSheetCellValue(lastCalled, 100);
    if (safeLastCalled) {
      const letter = columnIndexToLetter(colMap.lastCalledIndex);
      updates.push({
        range: `${escapeSheetTab(sheetTab)}!${letter}${rowNumber}`,
        values: [[safeLastCalled]],
      });
      updatedColumns.push('Last Called');
    }
  }

  if (typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && colMap.durationIndex >= 0) {
    const clampedDuration = Math.max(0, Math.min(86400, Math.round(durationSeconds)));
    const letter = columnIndexToLetter(colMap.durationIndex);
    updates.push({
      range: `${escapeSheetTab(sheetTab)}!${letter}${rowNumber}`,
      values: [[`${clampedDuration}s`]],
    });
    updatedColumns.push('Duration');
  }

  const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values:batchUpdate`;

  await fetchGoogleSheetsJson(batchUrl, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: updates,
    }),
  });

  return { updatedColumns };
}

async function summarizeCallTranscript(record: InternalCallRecord): Promise<{
  status: CallStatus;
  summary: string;
}> {
  if (record.transcript.length === 0) {
    const defaultNotes: Record<CallStatus, string> = {
      Pending: 'Call did not start.',
      Calling: 'Call in progress.',
      Completed: 'Call connected via telephony provider (no Voicebot audio transcript captured).',
      'No Answer': 'Customer did not answer the call within ring timeout.',
      Busy: 'Customer line was busy or declined the call.',
      Failed: record.error || 'Outbound call failed on telephony network.',
    };
    return {
      status: record.status,
      summary: defaultNotes[record.status] || 'Call finished.',
    };
  }

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: record.status === 'Calling' ? 'Completed' : record.status,
      summary: `Conversation recorded (${record.transcript.length} turns).`,
    };
  }

  try {
    const transcriptText = record.transcript
      .map((t) => `${t.speaker === 'agent' ? 'AI Agent' : 'Customer'}: ${t.text}`)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Summarize this outbound phone call in 1-2 clear English sentences and classify its final status.
Customer: ${record.customerName} (${record.company || 'N/A'})
Language: ${record.language}
Telephony Status: ${record.status}

Transcript:
${transcriptText}

Rules:
- status must be one of: "Completed", "No Answer", "Busy", "Failed".
- summary should concisely capture customer response, interest, or requested follow-up.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            status: {
              type: Type.STRING,
              enum: ['Completed', 'No Answer', 'Busy', 'Failed'],
            },
            summary: { type: Type.STRING },
          },
          required: ['status', 'summary'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      status?: CallStatus;
      summary?: string;
    };
    return {
      status: parsed.status && CALL_STATUSES.includes(parsed.status) ? parsed.status : 'Completed',
      summary: (parsed.summary || '').trim() || 'Call completed.',
    };
  } catch (err) {
    return {
      status: record.status === 'Calling' ? 'Completed' : record.status,
      summary: `Call completed (${record.transcript.length} turns). Summary fallback: ${
        err instanceof Error ? err.message : 'unavailable'
      }`,
    };
  }
}

function toPublicHistoryEntry(rec: InternalCallRecord): CallHistoryEntry {
  return {
    callSid: rec.callSid,
    rowNumber: rec.rowNumber,
    customerName: rec.customerName,
    phone: rec.phone,
    company: rec.company,
    language: rec.language,
    voiceName: rec.voiceName,
    status: rec.status,
    startedAt: rec.startedAt,
    endedAt: rec.endedAt,
    durationSeconds: rec.durationSeconds,
    summary: rec.summary,
    transcript: rec.transcript,
    sheetSynced: rec.sheetSynced,
    error: rec.error,
  };
}

async function finalizeCallRecord(rec: InternalCallRecord, finalStatus?: CallStatus): Promise<void> {
  if (rec.terminal && rec.summary) return;
  if (finalStatus) {
    rec.status = finalStatus;
  } else if (rec.status === 'Calling') {
    rec.status = rec.transcript.length > 0 ? 'Completed' : 'No Answer';
  }
  rec.terminal = true;
  rec.endedAt = rec.endedAt || formatIstTimestamp();
  if (rec.durationSeconds <= 0) {
    rec.durationSeconds = Math.max(0, Math.round((Date.now() - rec.startedAtMs) / 1000));
  }

  const rowKey = makeRowKey(rec.spreadsheetId, rec.sheetTab, rec.rowNumber);
  if (activeCallBySheetRow.get(rowKey) === rec.callSid) {
    activeCallBySheetRow.delete(rowKey);
  }

  const result = await summarizeCallTranscript(rec);
  rec.status = result.status;
  rec.summary = result.summary;
}

async function pollExotelCallStatus(rec: InternalCallRecord): Promise<void> {
  if (rec.terminal || rec.subdomain === 'voice-demo') return;
  const now = Date.now();
  if (now - rec.lastPolledExotelAt < 3000) return;
  rec.lastPolledExotelAt = now;

  const sid = getExotelSid();
  const authHeader = rec.exotelAuthHeader || getExotelAuthHeaders()[0]?.header;
  if (!sid || !authHeader) return;

  try {
    const endpoint = `https://${rec.subdomain}/v1/Accounts/${encodeURIComponent(
      sid
    )}/Calls/${encodeURIComponent(rec.callSid)}.json`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: { Authorization: `Basic ${authHeader}` },
    });
    if (!res.ok) return;

    const body = await res.json().catch(() => ({}));
    const rawStatus = String(body?.Call?.Status || '').toLowerCase();
    const rawDuration = Number(body?.Call?.Duration || body?.Call?.ConversationDuration || 0);
    if (Number.isFinite(rawDuration) && rawDuration > 0) {
      rec.durationSeconds = Math.round(rawDuration);
    }

    if (!rawStatus) return;

    const mapped = mapExotelStatusToCallStatus(rawStatus);
    rec.status = mapped;

    if (TERMINAL_EXOTEL_STATUSES.has(rawStatus)) {
      await finalizeCallRecord(rec, mapped);
    }
  } catch {
    // non-fatal poll failure
  }
}

function buildLanguageGreetingInstruction(
  language: ConversationLanguage,
  customerName: string
): string {
  if (language === 'Hindi') {
    return `फोन कॉल जुड़ गई है। कृपया ${customerName} को हिंदी में विनम्र नमस्ते कहें और संक्षेप में कॉल का कारण बताएं।`;
  }
  if (language === 'English') {
    return `The outbound call is now connected. Greet ${customerName} politely in clear Indian English and briefly state the reason for calling.`;
  }
  return `The outbound call is connected. Greet ${customerName} warmly in natural Hinglish (Hindi + English) and briefly introduce the purpose of the call.`;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '256kb' }));

  app.get('/api/health', async (req, res) => {
    const token = extractBearerToken(req);
    const verifiedUser = token ? await verifyGoogleAccessToken(token) : null;
    res.json({
      status: 'ok',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      exotel: getExotelConfigStatus(Boolean(verifiedUser), req),
      timestamp: new Date().toISOString(),
    });
  });

  // Read-only authenticated Exotel connectivity & cluster verification (never exposes secrets)
  app.get('/api/exotel/diagnostics', async (req, res) => {
    const token = extractBearerToken(req);
    const verifiedUser = token ? await verifyGoogleAccessToken(token) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to verify Exotel connectivity.' });
      return;
    }

    const exotelCfg = getExotelConfigStatus(true);
    const checkedAt = new Date().toISOString();
    if (!exotelCfg.configured) {
      res.json({
        configured: false,
        reachable: false,
        workingSubdomain: null,
        testedSubdomains: [],
        callerId: exotelCfg.callerId,
        appId: exotelCfg.appId,
        httpStatus: 503,
        message:
          'Exotel credentials (EXOTEL_API_KEY, EXOTEL_API_TOKEN, EXOTEL_SID, EXOTEL_CALLER_ID, EXOTEL_APP_ID) are missing in server Secrets.',
        checkedAt,
      });
      return;
    }

    const sid = getExotelSid();
    const candidates = getExotelCandidateSubdomains(cleanEnvValue(process.env.EXOTEL_SUBDOMAIN));
    const authCandidates = getExotelAuthHeaders();
    const formatWarnings = inspectExotelCredentialFormat({
      apiKey: process.env.EXOTEL_API_KEY,
      apiToken: process.env.EXOTEL_API_TOKEN,
      sid: process.env.EXOTEL_SID,
    });
    const testedSubdomains: string[] = [];
    let lastStatus = 502;
    let lastMessage = 'Unable to reach Exotel API.';

    for (const subdomain of candidates) {
      testedSubdomains.push(subdomain);
      for (const authCandidate of authCandidates) {
        try {
          const probeUrl = `https://${subdomain}/v1/Accounts/${encodeURIComponent(
            sid
          )}/Calls.json?PageSize=1`;
          const probeRes = await fetch(probeUrl, {
            method: 'GET',
            headers: { Authorization: `Basic ${authCandidate.header}` },
          });
          const rawText = await probeRes.text();
          let parsed: Record<string, any> = {};
          try {
            parsed = JSON.parse(rawText);
          } catch {
            parsed = {};
          }

          if (probeRes.ok) {
            let accountType = '';
            let kycStatus = '';
            let balanceText = '';
            let verifiedDevices = -1;
            let totalDevices = 0;

            try {
              const accRes = await fetch(
                `https://${subdomain}/v1/Accounts/${encodeURIComponent(sid)}.json`,
                { headers: { Authorization: `Basic ${authCandidate.header}` } }
              );
              if (accRes.ok) {
                const accBody = (await accRes.json().catch(() => ({}))) as {
                  Account?: { Type?: string; KycStatus?: string };
                };
                accountType = String(accBody?.Account?.Type || '');
                kycStatus = String(accBody?.Account?.KycStatus || '');
              }
            } catch {
              // non-fatal
            }

            try {
              const balRes = await fetch(
                `https://${subdomain}/v1/Accounts/${encodeURIComponent(sid)}/Balance.json`,
                { headers: { Authorization: `Basic ${authCandidate.header}` } }
              );
              if (balRes.ok) {
                const balBody = (await balRes.json().catch(() => ({}))) as {
                  Balance?: { Amount?: number };
                };
                if (typeof balBody?.Balance?.Amount === 'number') {
                  balanceText = `₹${balBody.Balance.Amount}`;
                }
              }
            } catch {
              // non-fatal
            }

            try {
              const ccmHost = subdomain.includes('.in.exotel.com')
                ? 'ccm-api.in.exotel.com'
                : 'ccm-api.exotel.com';
              const usersRes = await fetch(
                `https://${ccmHost}/v2/accounts/${encodeURIComponent(sid)}/users?fields=devices`,
                { headers: { Authorization: `Basic ${authCandidate.header}` } }
              );
              if (usersRes.ok) {
                const usersBody = (await usersRes.json().catch(() => ({}))) as {
                  response?: Array<{
                    data?: { devices?: Array<{ verified?: boolean }> };
                  }>;
                };
                verifiedDevices = 0;
                for (const item of usersBody?.response ?? []) {
                  for (const dev of item?.data?.devices ?? []) {
                    totalDevices += 1;
                    if (dev?.verified) verifiedDevices += 1;
                  }
                }
              }
            } catch {
              // non-fatal
            }

            const kycBlocked =
              kycStatus !== '' &&
              !['approved', 'completed', 'verified'].includes(kycStatus.toLowerCase());
            const summaryParts = [
              `Cluster: ${subdomain}`,
              accountType ? `Account: ${accountType}` : '',
              balanceText ? `Balance: ${balanceText}` : '',
              kycStatus ? `KYC: ${kycStatus}` : '',
              verifiedDevices >= 0
                ? `Verified Co-worker phones: ${verifiedDevices}/${totalDevices}`
                : '',
            ].filter(Boolean);

            if (kycBlocked && verifiedDevices === 0) {
              res.json({
                configured: true,
                reachable: false,
                workingSubdomain: subdomain,
                testedSubdomains,
                callerId: exotelCfg.callerId,
                appId: exotelCfg.appId,
                httpStatus: 403,
                message: `Exotel credentials are valid (${summaryParts.join(' · ')}), but Exotel blocks outbound calls until KYC is completed or your phone is verified. Open my.exotel.com → Co-workers & groups, click UNVERIFIED, and give a missed call to +91-9513885656 (or 02249360005), or submit KYC Docs.`,
                checkedAt,
              });
              return;
            }

            // Check whether this website's public origin is reachable by Exotel Voicebot (without login cookies)
            let voicebotReachabilityNote = '';
            const resolvedWsUrl = getVoicebotWsUrl(req);
            const publicOrigin = getPublicHttpOrigin(req);
            if (publicOrigin) {
              try {
                const pubRes = await fetch(`${publicOrigin}/api/health`, {
                  method: 'GET',
                  redirect: 'manual',
                });
                const loc = pubRes.headers.get('location') || '';
                if (pubRes.status === 302 || pubRes.status === 401 || pubRes.status === 403 || loc.includes('cookie_check')) {
                  voicebotReachabilityNote =
                    ' Note: This URL is behind a login/cookie redirect, so Exotel Voicebot cannot open its WebSocket and will hang up after pickup. Use a public website URL and paste wss://<your-public-domain>/exotel/media-stream in Exotel App Bazaar (Voicebot Applet).';
                }
              } catch {
                // non-fatal
              }
            }

            const recentTraceSummary =
              recentVoicebotEvents.length > 0
                ? ` Last Voicebot stream events: ${recentVoicebotEvents
                    .slice(0, 3)
                    .map((e) => `[${e.at}] ${e.event}: ${e.detail}`)
                    .join(' | ')}.`
                : ` No Exotel Voicebot WebSocket connections received by this server yet — make sure Exotel App ID ${exotelCfg.appId} has a Voicebot Applet pointing to ${resolvedWsUrl || 'wss://<your-domain>/exotel/media-stream'}.`;

            res.json({
              configured: true,
              reachable: true,
              workingSubdomain: subdomain,
              testedSubdomains,
              callerId: exotelCfg.callerId,
              appId: exotelCfg.appId,
              httpStatus: probeRes.status,
              message: `Exotel verified (${summaryParts.join(' · ')}). Ready to dial with Caller ID ${exotelCfg.callerId} and App ID ${exotelCfg.appId}.${voicebotReachabilityNote}${recentTraceSummary}`,
              checkedAt,
            });
            return;
          }

          const rawMsg =
            parsed?.RestException?.Message ||
            parsed?.message ||
            rawText.slice(0, 220) ||
            `HTTP ${probeRes.status}`;
          lastStatus = probeRes.status;
          lastMessage = explainExotelError({
            subdomain,
            httpStatus: probeRes.status,
            rawMessage: rawMsg,
            callerId: exotelCfg.callerId,
            appId: exotelCfg.appId,
            formatWarnings,
          });
          if (probeRes.status !== 401) {
            res.json({
              configured: true,
              reachable: false,
              workingSubdomain: subdomain,
              testedSubdomains,
              callerId: exotelCfg.callerId,
              appId: exotelCfg.appId,
              httpStatus: lastStatus,
              message: lastMessage,
              checkedAt,
            });
            return;
          }
        } catch (err) {
          lastStatus = 502;
          lastMessage = `Exotel (${subdomain}) network error: ${
            err instanceof Error ? err.message : 'Connection failed'
          }`;
          break;
        }
      }
    }

    res.json({
      configured: true,
      reachable: false,
      workingSubdomain: null,
      testedSubdomains,
      callerId: exotelCfg.callerId,
      appId: exotelCfg.appId,
      httpStatus: lastStatus,
      message: lastMessage,
      checkedAt,
    });
  });

  // Sync live customer records directly from Google Sheets API (Single Source of Truth)
  app.post('/api/sheets/sync', async (req, res) => {
    const accessToken = extractBearerToken(req);
    if (!accessToken) {
      res.status(401).json({ error: 'Google sign-in is required to read your Google Sheet.' });
      return;
    }

    const { spreadsheetId, sheetTab } = req.body ?? {};
    if (!spreadsheetId || typeof spreadsheetId !== 'string') {
      res.status(400).json({ error: 'Google Sheet URL or Spreadsheet ID is required.' });
      return;
    }

    try {
      const result = await syncLiveGoogleSheet(
        spreadsheetId,
        typeof sheetTab === 'string' ? sheetTab : undefined,
        accessToken
      );
      res.json(result);
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode || 502;
      const message =
        error instanceof Error ? error.message : 'Failed to sync Google Sheet.';
      res.status(status).json({ error: message });
    }
  });

  // Write updated call status (and optional summary/duration/timestamp) back to Google Sheet
  app.post('/api/sheets/update-status', async (req, res) => {
    const accessToken = extractBearerToken(req);
    if (!accessToken) {
      res.status(401).json({ error: 'Google sign-in is required to update your Google Sheet.' });
      return;
    }

    const {
      spreadsheetId: rawSpreadsheetId,
      sheetTab,
      rowNumber,
      status,
      summary,
      durationSeconds,
      lastCalled,
      callSid,
    } = req.body ?? {};

    const spreadsheetId = extractSpreadsheetId(String(rawSpreadsheetId || ''));
    const cleanTab = typeof sheetTab === 'string' ? sheetTab.replace(/[\r\n]/g, '').trim() : '';
    if (!spreadsheetId || !cleanTab || cleanTab.length > 100) {
      res.status(400).json({ error: 'Valid spreadsheetId and sheetTab are required.' });
      return;
    }
    const rowNum = Number(rowNumber);
    if (!Number.isInteger(rowNum) || rowNum < 2 || rowNum > 10000) {
      res.status(400).json({ error: 'Valid customer rowNumber (2-10000) is required.' });
      return;
    }
    if (!CALL_STATUSES.includes(status)) {
      res.status(400).json({ error: `Invalid status. Must be one of: ${CALL_STATUSES.join(', ')}.` });
      return;
    }

    try {
      const resolvedLastCalled =
        typeof lastCalled === 'string'
          ? lastCalled
          : status === 'Pending'
            ? undefined
            : formatIstTimestamp();

      const result = await writeCustomerStatusToSheet({
        spreadsheetId,
        sheetTab: cleanTab,
        rowNumber: rowNum,
        status,
        summary: typeof summary === 'string' ? summary : undefined,
        durationSeconds: typeof durationSeconds === 'number' ? durationSeconds : undefined,
        lastCalled: resolvedLastCalled,
        accessToken,
      });

      const verifiedUser =
        status !== 'Calling' || (typeof callSid === 'string' && callRecords.has(callSid))
          ? await verifyGoogleAccessToken(accessToken)
          : null;

      if (typeof callSid === 'string' && callRecords.has(callSid)) {
        const existingRec = callRecords.get(callSid)!;
        if (verifiedUser && existingRec.ownerSub === verifiedUser.sub) {
          existingRec.sheetSynced = true;
        }
      }

      // Release any stuck in-memory call lock when resetting or finalizing a row
      if (status !== 'Calling') {
        const rowKey = makeRowKey(spreadsheetId, cleanTab, rowNum);
        const activeSid = activeCallBySheetRow.get(rowKey);
        if (activeSid) {
          const activeRec = callRecords.get(activeSid);
          if (
            !activeRec ||
            isActiveCallRecordStale(activeRec) ||
            (verifiedUser && activeRec.ownerSub === verifiedUser.sub)
          ) {
            activeCallBySheetRow.delete(rowKey);
            if (activeRec && !activeRec.terminal) {
              activeRec.terminal = true;
              activeRec.status = status;
              activeRec.endedAt = formatIstTimestamp();
            }
          }
        }
      }

      res.json({ updated: true, updatedColumns: result.updatedColumns });
    } catch (error) {
      const code = (error as { statusCode?: number }).statusCode || 502;
      const message =
        error instanceof Error ? error.message : 'Failed to update Google Sheet status.';
      res.status(code).json({ error: message });
    }
  });

  // Strict Outbound Call Endpoint:
  // ALWAYS re-fetches & validates the customer against live Google Sheet data before calling Exotel.
  app.post('/api/calls/outbound', async (req, res) => {
    const accessToken = extractBearerToken(req);
    if (!accessToken) {
      res.status(401).json({
        error: 'Google sign-in required. Outbound calls must be verified against your connected Google Sheet.',
      });
      return;
    }

    const verifiedUser = await verifyGoogleAccessToken(accessToken);
    if (!verifiedUser) {
      res.status(401).json({
        error: 'Your Google session is invalid or expired. Please sign in with Google again.',
      });
      return;
    }

    const {
      spreadsheetId: rawSpreadsheetId,
      sheetTab,
      rowNumber,
      expectedPhone,
      language = 'Hinglish',
      voiceName = 'Kore',
      systemPrompt,
      allowRetry = false,
      respectDndColumn = true,
    } = req.body ?? {};

    const spreadsheetId = extractSpreadsheetId(String(rawSpreadsheetId || ''));
    const cleanTab = typeof sheetTab === 'string' ? sheetTab.replace(/[\r\n]/g, '').trim() : '';
    const rowNum = Number(rowNumber);
    if (
      !spreadsheetId ||
      !cleanTab ||
      cleanTab.length > 100 ||
      !Number.isInteger(rowNum) ||
      rowNum < 2 ||
      rowNum > 10000
    ) {
      res.status(400).json({
        error: 'Valid connected Google Sheet reference (spreadsheetId, sheetTab, rowNumber) is required. Manual/external numbers are not permitted.',
      });
      return;
    }
    if (typeof expectedPhone !== 'string' || !expectedPhone.trim()) {
      res.status(400).json({
        error: 'Expected sheet phone number is required for strict pre-call verification.',
      });
      return;
    }

    const exotelCfg = getExotelConfigStatus(true);
    if (!exotelCfg.configured) {
      res.status(503).json({
        error:
          'Indian telephony credentials (EXOTEL_API_KEY, EXOTEL_API_TOKEN, EXOTEL_SID, EXOTEL_CALLER_ID, EXOTEL_APP_ID) are missing on the server.',
      });
      return;
    }

    // Step 1: Verify customer exists in latest live Google Sheet data
    let liveSheet;
    try {
      liveSheet = await syncLiveGoogleSheet(spreadsheetId, sheetTab.trim(), accessToken);
    } catch (error) {
      const code = (error as { statusCode?: number }).statusCode || 502;
      res.status(code).json({
        error: `Could not verify customer in Google Sheet before calling: ${
          error instanceof Error ? error.message : 'Sheet sync failed'
        }`,
      });
      return;
    }

    const verifiedCustomer = liveSheet.customers.find((c) => c.rowNumber === rowNum);
    const eligibility = validateCustomerCallEligibility(verifiedCustomer, {
      expectedPhone: typeof expectedPhone === 'string' ? expectedPhone : undefined,
      allowRetry: Boolean(allowRetry),
      respectDndColumn: Boolean(respectDndColumn),
    });

    if (!eligibility.eligible || !verifiedCustomer) {
      const statusCode = !verifiedCustomer
        ? 404
        : eligibility.requiresRetryAuth
          ? 409
          : 403;
      res.status(statusCode).json({
        error: eligibility.reason || 'Customer failed Google Sheet verification.',
        requiresRetryAuth: eligibility.requiresRetryAuth,
      });
      return;
    }

    // Step 2: Place real outbound call via Exotel using ONLY the sheet-verified phone number.
    // Note: Live "Calling" state is tracked in activeCallBySheetRow only after Exotel accepts
    // the call, and only final terminal statuses are written to Google Sheets so rows never get stuck.
    const sid = getExotelSid();
    const appId = getExotelAppId();
    const callerId = getExotelCallerId();
    const dialNumber = formatExotelDialNumber(verifiedCustomer.normalizedPhone);
    const appUrl = getPublicHttpOrigin(req) || (process.env.APP_URL || '').trim().replace(/\/$/, '');
    const candidates = getExotelCandidateSubdomains(cleanEnvValue(process.env.EXOTEL_SUBDOMAIN));

    const safeLang: ConversationLanguage =
      language === 'Hindi' || language === 'English' || language === 'Hinglish'
        ? language
        : 'Hinglish';
    const safeVoiceName =
      typeof voiceName === 'string' &&
      (ALLOWED_VOICE_NAMES as readonly string[]).includes(voiceName)
        ? voiceName
        : 'Kore';
    const resolvedPrompt =
      typeof systemPrompt === 'string' && systemPrompt.trim()
        ? systemPrompt.trim().slice(0, 4000)
        : getDefaultPromptForLanguage(safeLang);

    const webhookToken = crypto.randomBytes(24).toString('hex');
    const safeCustomName = sanitizeExotelCustomFieldValue(
      verifiedCustomer.name || 'Customer',
      60
    );
    const safeCustomPhone = sanitizeExotelCustomFieldValue(
      verifiedCustomer.normalizedPhone,
      20
    );

    const authCandidates = getExotelAuthHeaders();
    const formatWarnings = inspectExotelCredentialFormat({
      apiKey: process.env.EXOTEL_API_KEY,
      apiToken: process.env.EXOTEL_API_TOKEN,
      sid: process.env.EXOTEL_SID,
    });
    let lastErrorStatus = 502;
    let lastErrorMessage = 'Exotel API rejected the outbound call request.';
    let stopAllRetries = false;

    for (const subdomain of candidates) {
      if (stopAllRetries) break;
      const flowUrl = buildExotelFlowUrl(subdomain, sid, appId);
      const params = new URLSearchParams({
        From: dialNumber,
        CallerId: callerId,
        Url: flowUrl,
        CallType: 'trans',
        TimeOut: '30',
        TimeLimit: '180',
        CustomField: `row=${verifiedCustomer.rowNumber}|name=${safeCustomName || 'Customer'}|phone=${safeCustomPhone}|lang=${safeLang}|voice=${safeVoiceName}`,
      });
      if (appUrl) {
        params.set('StatusCallback', `${appUrl}/api/exotel/webhook?token=${webhookToken}`);
        params.set('StatusCallbackEvents[0]', 'terminal');
      }

      const endpoint = `https://${subdomain}/v1/Accounts/${encodeURIComponent(sid)}/Calls/connect.json`;
      for (const authCandidate of authCandidates) {
        try {
          const exotelRes = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Basic ${authCandidate.header}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
          });

          const rawText = await exotelRes.text();
          let body: Record<string, any> = {};
          try {
            body = JSON.parse(rawText);
          } catch {
            body = {};
          }

          if (exotelRes.ok) {
            const callSid = String(body?.Call?.Sid || `exo_${Date.now()}`);
            const nowMs = Date.now();
            const record: InternalCallRecord = {
              callSid,
              ownerSub: verifiedUser.sub,
              webhookToken,
              spreadsheetId,
              sheetTab: liveSheet.sheetTab,
              rowNumber: verifiedCustomer.rowNumber,
              customerName: verifiedCustomer.name || 'Unnamed Customer',
              phone: verifiedCustomer.normalizedPhone,
              company: verifiedCustomer.company || '',
              language: safeLang,
              voiceName: safeVoiceName,
              systemPrompt: resolvedPrompt,
              subdomain,
              exotelAuthHeader: authCandidate.header,
              status: 'Calling',
              startedAt: formatIstTimestamp(new Date(nowMs)),
              endedAt: null,
              durationSeconds: 0,
              summary: '',
              transcript: [],
              sheetSynced: false,
              error: null,
              terminal: false,
              streamConnected: false,
              startedAtMs: nowMs,
              lastPolledExotelAt: nowMs,
            };

            storeCallRecord(record);
            activeCallBySheetRow.set(
              makeRowKey(spreadsheetId, liveSheet.sheetTab, verifiedCustomer.rowNumber),
              callSid
            );

            console.log(
              `[Outbound Call] Verified Sheet Row #${verifiedCustomer.rowNumber} -> CallSid=${callSid} Cluster=${subdomain} AuthMode=${authCandidate.mode}`
            );

            res.json({
              callSid,
              status: 'Calling',
              subdomain,
              customer: verifiedCustomer,
              historyEntry: toPublicHistoryEntry(record),
            });
            return;
          }

          const exotelMsg =
            body?.RestException?.Message ||
            body?.message ||
            rawText.slice(0, 220) ||
            `HTTP ${exotelRes.status}`;
          if (exotelRes.status === 403) {
            console.log(
              `[Outbound Call Policy Block] Cluster=${subdomain} Status=403 Msg=${exotelMsg}`
            );
          } else {
            console.warn(
              `[Outbound Call Failed] Cluster=${subdomain} AuthMode=${authCandidate.mode} Status=${exotelRes.status} Msg=${exotelMsg}`
            );
          }
          lastErrorStatus = exotelRes.status;
          lastErrorMessage = explainExotelError({
            subdomain,
            httpStatus: exotelRes.status,
            rawMessage: exotelMsg,
            callerId,
            appId,
            formatWarnings,
          });
          if (exotelRes.status === 401) {
            continue;
          }
          // Any non-401 response (400, 403 KYC/DND/Trial, 404 App ID, 429, 5xx) proves
          // credentials matched this Exotel cluster — never fall through and overwrite it with another cluster's 401.
          stopAllRetries = true;
          break;
        } catch (err) {
          lastErrorStatus = 502;
          lastErrorMessage = `Exotel (${subdomain}) network error: ${
            err instanceof Error ? err.message : 'Connection failed'
          }`;
          break;
        }
      }
    }

    // Record failed attempt in history and update sheet status to Failed
    const failedSid = `failed_${Date.now()}`;
    const failedRecord: InternalCallRecord = {
      callSid: failedSid,
      ownerSub: verifiedUser.sub,
      webhookToken,
      spreadsheetId,
      sheetTab: liveSheet.sheetTab,
      rowNumber: verifiedCustomer.rowNumber,
      customerName: verifiedCustomer.name || 'Unnamed Customer',
      phone: verifiedCustomer.normalizedPhone,
      company: verifiedCustomer.company || '',
      language: safeLang,
      voiceName: safeVoiceName,
      systemPrompt: resolvedPrompt,
      subdomain: candidates[0],
      status: 'Failed',
      startedAt: formatIstTimestamp(),
      endedAt: formatIstTimestamp(),
      durationSeconds: 0,
      summary: lastErrorMessage,
      transcript: [],
      sheetSynced: false,
      error: lastErrorMessage,
      terminal: true,
      streamConnected: false,
      startedAtMs: Date.now(),
      lastPolledExotelAt: Date.now(),
    };
    storeCallRecord(failedRecord);

    try {
      await writeCustomerStatusToSheet({
        spreadsheetId,
        sheetTab: liveSheet.sheetTab,
        rowNumber: verifiedCustomer.rowNumber,
        status: 'Failed',
        summary: lastErrorMessage,
        durationSeconds: 0,
        lastCalled: failedRecord.startedAt,
        accessToken,
      });
      failedRecord.sheetSynced = true;
    } catch {
      // non-fatal
    }

    const safeHttpStatus =
      lastErrorStatus >= 400 && lastErrorStatus < 600 ? lastErrorStatus : 502;
    res.status(safeHttpStatus).json({
      error: lastErrorMessage,
      historyEntry: toPublicHistoryEntry(failedRecord),
    });
  });

  // Live Interactive Browser Voice Demo (for Judges & Testing without PSTN/Exotel):
  // Enforces the exact same live Google Sheet verification, DND, and duplicate-call guards,
  // then issues a single-use cryptographic ticket to bridge browser audio <-> Gemini Live.
  app.post('/api/calls/voice-demo', async (req, res) => {
    const accessToken = extractBearerToken(req);
    if (!accessToken) {
      res.status(401).json({
        error: 'Google sign-in required. Voice calls must be verified against your connected Google Sheet.',
      });
      return;
    }

    const verifiedUser = await verifyGoogleAccessToken(accessToken);
    if (!verifiedUser) {
      res.status(401).json({
        error: 'Your Google session is invalid or expired. Please sign in with Google again.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server for live voice sessions.',
      });
      return;
    }

    const {
      spreadsheetId: rawSpreadsheetId,
      sheetTab,
      rowNumber,
      expectedPhone,
      language = 'Hinglish',
      voiceName = 'Kore',
      systemPrompt,
      allowRetry = false,
      respectDndColumn = true,
    } = req.body ?? {};

    const spreadsheetId = extractSpreadsheetId(String(rawSpreadsheetId || ''));
    const cleanTab = typeof sheetTab === 'string' ? sheetTab.replace(/[\r\n]/g, '').trim() : '';
    const rowNum = Number(rowNumber);
    if (
      !spreadsheetId ||
      !cleanTab ||
      cleanTab.length > 100 ||
      !Number.isInteger(rowNum) ||
      rowNum < 2 ||
      rowNum > 10000
    ) {
      res.status(400).json({
        error: 'Valid connected Google Sheet reference (spreadsheetId, sheetTab, rowNumber) is required.',
      });
      return;
    }
    if (typeof expectedPhone !== 'string' || !expectedPhone.trim()) {
      res.status(400).json({
        error: 'Expected sheet phone number is required for strict pre-call verification.',
      });
      return;
    }

    // Step 1: Verify customer exists in latest live Google Sheet data
    let liveSheet;
    try {
      liveSheet = await syncLiveGoogleSheet(spreadsheetId, cleanTab, accessToken);
    } catch (error) {
      const code = (error as { statusCode?: number }).statusCode || 502;
      res.status(code).json({
        error: `Could not verify customer in Google Sheet before starting live voice demo: ${
          error instanceof Error ? error.message : 'Sheet sync failed'
        }`,
      });
      return;
    }

    const verifiedCustomer = liveSheet.customers.find((c) => c.rowNumber === rowNum);
    const eligibility = validateCustomerCallEligibility(verifiedCustomer, {
      expectedPhone,
      allowRetry: Boolean(allowRetry),
      respectDndColumn: Boolean(respectDndColumn),
    });

    if (!eligibility.eligible || !verifiedCustomer) {
      const statusCode = !verifiedCustomer
        ? 404
        : eligibility.requiresRetryAuth
          ? 409
          : 403;
      res.status(statusCode).json({
        error: eligibility.reason || 'Customer failed Google Sheet verification.',
        requiresRetryAuth: eligibility.requiresRetryAuth,
      });
      return;
    }

    // Live "Calling" state is tracked in-memory via activeCallBySheetRow while the voice demo runs;
    // final status is written back to Google Sheets when the call finishes so interrupted demos never stick.

    const safeLang: ConversationLanguage =
      language === 'Hindi' || language === 'English' || language === 'Hinglish'
        ? language
        : 'Hinglish';
    const safeVoiceName =
      typeof voiceName === 'string' &&
      (ALLOWED_VOICE_NAMES as readonly string[]).includes(voiceName)
        ? voiceName
        : 'Kore';
    const resolvedPrompt =
      typeof systemPrompt === 'string' && systemPrompt.trim()
        ? systemPrompt.trim().slice(0, 4000)
        : getDefaultPromptForLanguage(safeLang);

    const nowMs = Date.now();
    const callSid = `demo_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const ticket = crypto.randomBytes(24).toString('hex');

    const record: InternalCallRecord = {
      callSid,
      ownerSub: verifiedUser.sub,
      webhookToken: crypto.randomBytes(24).toString('hex'),
      spreadsheetId,
      sheetTab: liveSheet.sheetTab,
      rowNumber: verifiedCustomer.rowNumber,
      customerName: verifiedCustomer.name || 'Unnamed Customer',
      phone: verifiedCustomer.normalizedPhone,
      company: verifiedCustomer.company || '',
      language: safeLang,
      voiceName: safeVoiceName,
      systemPrompt: resolvedPrompt,
      subdomain: 'voice-demo',
      status: 'Calling',
      startedAt: formatIstTimestamp(new Date(nowMs)),
      endedAt: null,
      durationSeconds: 0,
      summary: '',
      transcript: [],
      sheetSynced: false,
      error: null,
      terminal: false,
      streamConnected: false,
      startedAtMs: nowMs,
      lastPolledExotelAt: nowMs,
    };

    storeCallRecord(record);
    activeCallBySheetRow.set(
      makeRowKey(spreadsheetId, liveSheet.sheetTab, verifiedCustomer.rowNumber),
      callSid
    );

    // Prune expired demo tickets and issue single-use 90s ticket
    for (const [k, v] of pendingVoiceDemoTickets.entries()) {
      if (v.expiresAt <= nowMs) pendingVoiceDemoTickets.delete(k);
    }
    pendingVoiceDemoTickets.set(ticket, { callSid, expiresAt: nowMs + 90_000 });

    console.log(
      `[Voice Demo] Verified Sheet Row #${verifiedCustomer.rowNumber} -> CallSid=${callSid} Lang=${safeLang}`
    );

    res.json({
      callSid,
      ticket,
      status: 'Calling',
      customer: verifiedCustomer,
      historyEntry: toPublicHistoryEntry(record),
    });
  });

  app.get('/api/calls/history', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to view call history.' });
      return;
    }

    const entries = Array.from(callRecords.values())
      .filter((rec) => rec.ownerSub === verifiedUser.sub)
      .sort((a, b) => b.startedAtMs - a.startedAtMs)
      .map(toPublicHistoryEntry);
    res.json({ history: entries });
  });

  app.get('/api/calls/:callSid', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to inspect call status.' });
      return;
    }

    const rec = callRecords.get(req.params.callSid);
    if (!rec || rec.ownerSub !== verifiedUser.sub) {
      res.status(404).json({ error: 'Call record not found.' });
      return;
    }

    await pollExotelCallStatus(rec);

    res.json({
      terminal: rec.terminal,
      streamConnected: rec.streamConnected,
      historyEntry: toPublicHistoryEntry(rec),
    });
  });

  const handleExotelWebhook = async (req: express.Request, res: express.Response) => {
    const payload = {
      ...req.query,
      ...(req.body && typeof req.body === 'object' ? req.body : {}),
    };
    const callSid = String(payload.CallSid || payload.call_sid || '').trim();
    const providedToken = String(req.query.token || payload.token || '').trim();
    const rawStatus = String(payload.Status || payload.CallStatus || payload.status || 'completed').toLowerCase();
    const rawDuration = Number(payload.Duration || payload.ConversationDuration || 0);

    const rec = callSid ? callRecords.get(callSid) : undefined;
    if (!rec || !providedToken || !timingSafeEqualStrings(providedToken, rec.webhookToken)) {
      res.status(401).json({ error: 'Unauthorized webhook callback.' });
      return;
    }

    console.log(`[Exotel Webhook] Verified CallSid=${callSid} Status=${rawStatus}`);

    if (Number.isFinite(rawDuration) && rawDuration > 0) {
      rec.durationSeconds = Math.min(86400, Math.round(rawDuration));
    }
    const mapped = mapExotelStatusToCallStatus(rawStatus);
    rec.status = mapped;
    if (TERMINAL_EXOTEL_STATUSES.has(rawStatus)) {
      await finalizeCallRecord(rec, mapped);
    }

    res.json({ received: true, callSid, status: rawStatus });
  };

  app.post('/api/exotel/webhook', handleExotelWebhook);
  app.get('/api/exotel/webhook', handleExotelWebhook);

  // Supports Exotel Voicebot Dynamic URL mode (returns wss:// URL when queried over HTTPS GET or POST)
  const handleExotelDynamicUrl = (req: express.Request, res: express.Response) => {
    const wsUrl = getVoicebotWsUrl(req);
    recordVoicebotEvent(
      'http_dynamic_url',
      `${req.method} ${req.path} -> ${wsUrl || '(empty)'}`
    );
    console.log(`[Exotel Dynamic URL] ${req.method} ${req.path} -> ${wsUrl}`);
    res.json({ url: wsUrl });
  };
  app.get('/exotel/media-stream', handleExotelDynamicUrl);
  app.post('/exotel/media-stream', handleExotelDynamicUrl);
  app.get('/ws/exotel-voicebot', handleExotelDynamicUrl);
  app.post('/ws/exotel-voicebot', handleExotelDynamicUrl);
  app.get('/exotel/voicebot', handleExotelDynamicUrl);
  app.post('/exotel/voicebot', handleExotelDynamicUrl);

  const server = http.createServer(app);
  const exotelWss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  const voiceDemoWss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    const parsedUrl = new URL(request.url || '/', 'http://localhost');
    const pathname = parsedUrl.pathname;
    if (pathname === '/ws/voice-demo') {
      const providedTicket = (parsedUrl.searchParams.get('ticket') || '').trim();
      const ticketEntry = providedTicket ? pendingVoiceDemoTickets.get(providedTicket) : undefined;
      if (providedTicket) {
        pendingVoiceDemoTickets.delete(providedTicket);
      }
      const record =
        ticketEntry && ticketEntry.expiresAt > Date.now()
          ? callRecords.get(ticketEntry.callSid)
          : undefined;
      if (!record || record.terminal || record.streamConnected || record.subdomain !== 'voice-demo') {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      voiceDemoWss.handleUpgrade(request, socket, head, (ws) => {
        voiceDemoWss.emit('connection', ws, request, record);
      });
    } else if (isExotelVoicebotPath(pathname)) {
      recordVoicebotEvent('ws_upgrade', `Accepted upgrade on ${pathname}`);
      console.log(`[Exotel Voicebot WS] Upgrade accepted on ${pathname}`);
      exotelWss.handleUpgrade(request, socket, head, (ws) => {
        exotelWss.emit('connection', ws, request);
      });
    } else {
      recordVoicebotEvent('ws_upgrade_rejected', `Rejected upgrade on unknown path ${pathname}`);
      console.log(`[WS Upgrade] Rejected unknown path ${pathname}`);
      socket.destroy();
    }
  });

  // Exotel Voicebot Applet (8kHz/16kHz PCM16) <-> Gemini Live API (Hindi / English / Hinglish)
  exotelWss.on('connection', (exotelWs: WebSocket, request: http.IncomingMessage) => {
    const reqUrl = new URL(request?.url || '/exotel/media-stream', 'http://localhost');
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let connectingLive = false;
    let streamSid: string | null = null;
    let activeRecord: InternalCallRecord | null = null;
    let exotelSampleRate: 8000 | 16000 | 24000 = 8000;
    let pcmChunker = new ExotelPcmChunker(8000, 200);
    let outboundSeq = 0;
    let outboundDurationMs = 0;
    let inboundFrames = 0;
    let outboundChunks = 0;
    const pendingInboundAudio: string[] = [];
    let isClosed = false;

    // Keep reverse proxies (Render / Cloudflare / Nginx) from dropping idle WebSockets
    const pingTimer = setInterval(() => {
      if (exotelWs.readyState === WebSocket.OPEN) {
        try {
          exotelWs.ping();
        } catch {
          // ignore
        }
      }
    }, 25_000);

    const appendTurn = (speaker: 'agent' | 'customer', text: string) => {
      if (!activeRecord) return;
      appendTranscriptTurn(activeRecord, speaker, text);
    };

    const sendExotelAudioChunk = (pcmChunk: Uint8Array) => {
      if (exotelWs.readyState !== WebSocket.OPEN || pcmChunk.byteLength === 0) return;
      outboundSeq += 1;
      outboundChunks += 1;
      const chunkMs = Math.round((pcmChunk.byteLength / (exotelSampleRate * 2)) * 1000);
      outboundDurationMs += chunkMs;
      exotelWs.send(
        JSON.stringify({
          event: 'media',
          sequence_number: String(outboundSeq),
          stream_sid: streamSid || activeRecord?.callSid || 'stream',
          media: {
            chunk: String(outboundSeq),
            timestamp: String(outboundDurationMs),
            payload: Buffer.from(pcmChunk).toString('base64'),
          },
        })
      );
      if (outboundChunks === 1) {
        recordVoicebotEvent(
          'first_audio_sent',
          `Sent first ${pcmChunk.byteLength}B PCM chunk @ ${exotelSampleRate}Hz to Exotel`
        );
      }
    };

    const forwardExotelMediaToGemini = (payloadB64: string) => {
      if (!liveSession || !payloadB64) return;
      const pcmIn = Buffer.from(payloadB64, 'base64');
      if (pcmIn.byteLength < 2) return;
      const pcm16k = resamplePcm16(pcmIn, exotelSampleRate, 16000);
      if (pcm16k.byteLength < 2) return;
      liveSession.sendRealtimeInput({
        audio: {
          data: Buffer.from(pcm16k).toString('base64'),
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    };

    const cleanup = async (reason?: string) => {
      if (isClosed) return;
      isClosed = true;
      clearInterval(pingTimer);
      pendingInboundAudio.length = 0;
      pcmChunker.clear();
      recordVoicebotEvent(
        'ws_closed',
        `${reason || 'ended'} (inFrames=${inboundFrames}, outChunks=${outboundChunks})`
      );
      console.log(
        `[Exotel Voicebot WS] Closed (${reason || 'ended'}) inFrames=${inboundFrames} outChunks=${outboundChunks}`
      );
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
      if (activeRecord && !activeRecord.terminal && activeRecord.transcript.length > 0) {
        await finalizeCallRecord(activeRecord, 'Completed');
      }
    };

    exotelWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const eventType = String(msg.event || '').toLowerCase();

        if (eventType === 'connected') {
          recordVoicebotEvent('ws_connected', 'Exotel sent connected handshake');
          console.log('[Exotel Voicebot WS] Handshake connected');
          return;
        }

        if (eventType === 'start') {
          if (liveSession || connectingLive) {
            return;
          }
          connectingLive = true;

          const startMeta = extractExotelStartMetadata(msg, reqUrl.searchParams);
          streamSid = startMeta.streamSid;
          exotelSampleRate = startMeta.sampleRate;
          pcmChunker = new ExotelPcmChunker(exotelSampleRate, 200);

          const parsedCustom = parseExotelCustomField(startMeta.customRaw);
          const normFrom = startMeta.from ? normalizeIndianPhone(startMeta.from).normalized : '';
          const normTo = startMeta.to ? normalizeIndianPhone(startMeta.to).normalized : '';

          const isLocalCandidate = (r: InternalCallRecord | undefined): r is InternalCallRecord =>
            Boolean(r && !r.terminal && r.subdomain !== 'voice-demo');

          let matched: InternalCallRecord | null = null;
          if (startMeta.callSid && isLocalCandidate(callRecords.get(startMeta.callSid))) {
            matched = callRecords.get(startMeta.callSid)!;
          } else if (parsedCustom.rowNumber && parsedCustom.phone) {
            matched =
              Array.from(callRecords.values()).find(
                (r) =>
                  isLocalCandidate(r) &&
                  r.rowNumber === parsedCustom.rowNumber &&
                  r.phone === parsedCustom.phone
              ) ?? null;
          } else if (normFrom || normTo) {
            const nowMs = Date.now();
            matched =
              Array.from(callRecords.values())
                .filter(
                  (r) =>
                    isLocalCandidate(r) &&
                    nowMs - r.startedAtMs <= 5 * 60_000 &&
                    (r.phone === normFrom || r.phone === normTo)
                )
                .sort((a, b) => b.startedAtMs - a.startedAtMs)[0] ?? null;
          }
          if (!matched) {
            const nowMs = Date.now();
            matched =
              Array.from(callRecords.values())
                .filter((r) => isLocalCandidate(r) && nowMs - r.startedAtMs <= 180_000)
                .sort((a, b) => b.startedAtMs - a.startedAtMs)[0] ?? null;
          }

          // Cross-server / restart resilience: if call was initiated from another server (e.g. AI Studio)
          // or after a process restart, verify Exotel account_sid or live CallSid via Exotel REST API
          // instead of hanging up with 1008!
          if (!matched) {
            const configuredSid = getExotelSid().toLowerCase();
            const accountSidMatches =
              Boolean(configuredSid) &&
              Boolean(startMeta.accountSid) &&
              startMeta.accountSid.toLowerCase() === configuredSid;

            let apiCheck: Awaited<ReturnType<typeof verifyExotelCallSidWithApi>> = { valid: false };
            if (!accountSidMatches && startMeta.callSid) {
              apiCheck = await verifyExotelCallSidWithApi(startMeta.callSid);
            }

            if (accountSidMatches || apiCheck.valid) {
              const apiCustom = parseExotelCustomField(apiCheck.customField || startMeta.customRaw);
              const fallbackPhone =
                apiCustom.phone ||
                parsedCustom.phone ||
                normFrom ||
                normTo ||
                startMeta.from ||
                'Unknown';
              const fallbackLang: ConversationLanguage =
                apiCustom.language || parsedCustom.language || 'Hinglish';
              const fallbackVoice =
                apiCustom.voiceName &&
                (ALLOWED_VOICE_NAMES as readonly string[]).includes(apiCustom.voiceName)
                  ? apiCustom.voiceName
                  : parsedCustom.voiceName &&
                      (ALLOWED_VOICE_NAMES as readonly string[]).includes(parsedCustom.voiceName)
                    ? parsedCustom.voiceName
                    : 'Kore';
              const nowMs = Date.now();
              const attachedSid = startMeta.callSid || `exo_stream_${nowMs}`;

              matched = {
                callSid: attachedSid,
                ownerSub: 'exotel-stream',
                webhookToken: crypto.randomBytes(24).toString('hex'),
                spreadsheetId: '',
                sheetTab: '',
                rowNumber: apiCustom.rowNumber || parsedCustom.rowNumber || 0,
                customerName: apiCustom.name || parsedCustom.name || 'Customer',
                phone: fallbackPhone,
                company: '',
                language: fallbackLang,
                voiceName: fallbackVoice,
                systemPrompt: getDefaultPromptForLanguage(fallbackLang),
                subdomain:
                  apiCheck.subdomain ||
                  sanitizeExotelSubdomain(cleanEnvValue(process.env.EXOTEL_SUBDOMAIN)) ||
                  'api.exotel.com',
                status: 'Calling',
                startedAt: formatIstTimestamp(new Date(nowMs)),
                endedAt: null,
                durationSeconds: 0,
                summary: '',
                transcript: [],
                sheetSynced: false,
                error: null,
                terminal: false,
                streamConnected: true,
                startedAtMs: nowMs,
                lastPolledExotelAt: nowMs,
              };
              storeCallRecord(matched);
              recordVoicebotEvent(
                'ws_attached_verified',
                `Verified via ${accountSidMatches ? 'account_sid' : 'Exotel API'} CallSid=${attachedSid} Rate=${exotelSampleRate}Hz`
              );
              console.log(
                `[Exotel Voicebot WS] Attached cross-process verified call CallSid=${attachedSid} (verifiedBy=${
                  accountSidMatches ? 'account_sid' : 'exotel_api'
                })`
              );
            }
          }

          if (!matched) {
            connectingLive = false;
            recordVoicebotEvent(
              'ws_rejected_1008',
              `Rejected unverified start (callSid=${startMeta.callSid || 'none'}, accountSid=${startMeta.accountSid || 'none'})`
            );
            console.warn(
              `[Exotel Voicebot WS] Rejected unverified media stream start (callSid=${startMeta.callSid || 'none'}, accountSid=${startMeta.accountSid || 'none'}).`
            );
            exotelWs.close(1008, 'No matching active outbound call session');
            return;
          }

          activeRecord = matched;
          activeRecord.streamConnected = true;
          activeRecord.status = 'Calling';

          recordVoicebotEvent(
            'ws_start',
            `CallSid=${activeRecord.callSid} StreamSid=${streamSid || 'none'} Rate=${exotelSampleRate}Hz`
          );
          console.log(
            `[Exotel Voicebot WS] Stream attached CallSid=${activeRecord.callSid} StreamSid=${streamSid || 'none'} Rate=${exotelSampleRate}Hz`
          );

          if (!process.env.GEMINI_API_KEY) {
            connectingLive = false;
            activeRecord.error = 'GEMINI_API_KEY is missing on the server.';
            recordVoicebotEvent('gemini_missing_key', 'GEMINI_API_KEY is not set');
            exotelWs.close(1011, 'Voice AI unavailable');
            return;
          }

          const customerName = activeRecord.customerName || parsedCustom.name || 'Customer';
          const companyPart = activeRecord.company ? ` from ${activeRecord.company}` : '';
          const language: ConversationLanguage = activeRecord.language || 'Hinglish';
          const voiceName = activeRecord.voiceName || 'Kore';
          const basePrompt =
            activeRecord.systemPrompt || getDefaultPromptForLanguage(language);
          const systemInstruction =
            `${basePrompt}\n\n` +
            `Conversation language: ${language}. You are on a live outbound phone call with ${customerName}${companyPart}. ` +
            `Speak naturally, politely, and concisely like a real Indian outbound calling representative. Wait for the customer to respond after your greeting.`;

          try {
            liveSession = await liveAi.live.connect({
              model: 'gemini-4-live',
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction,
              },
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  const content = message.serverContent;
                  if (!content) return;

                  if (content.inputTranscription?.text) {
                    appendTurn('customer', content.inputTranscription.text);
                  }
                  if (content.outputTranscription?.text) {
                    appendTurn('agent', content.outputTranscription.text);
                  }
                  if (content.interrupted) {
                    pcmChunker.clear();
                    if (exotelWs.readyState === WebSocket.OPEN && streamSid) {
                      exotelWs.send(JSON.stringify({ event: 'clear', stream_sid: streamSid }));
                    }
                  }

                  for (const part of content.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data && exotelWs.readyState === WebSocket.OPEN) {
                      const pcm24k = Buffer.from(part.inlineData.data, 'base64');
                      const pcmExotel = resamplePcm16(pcm24k, 24000, exotelSampleRate);
                      for (const chunk of pcmChunker.push(pcmExotel)) {
                        sendExotelAudioChunk(chunk);
                      }
                    }
                  }

                  if (content.turnComplete) {
                    const tail = pcmChunker.flush();
                    if (tail) {
                      sendExotelAudioChunk(tail);
                    }
                  }
                },
                onerror: (err: unknown) => {
                  const errMsg = err instanceof Error ? err.message : String(err || 'Gemini Live stream error');
                  recordVoicebotEvent('gemini_error', errMsg);
                  console.error('[Exotel Voicebot WS] Gemini error:', errMsg);
                  if (activeRecord) activeRecord.error = errMsg;
                },
                onclose: (evt: unknown) => {
                  const closeEvt = evt as { code?: number; reason?: string } | undefined;
                  const detail = `code=${closeEvt?.code ?? 'unknown'} reason=${closeEvt?.reason || 'none'}`;
                  recordVoicebotEvent('gemini_closed', detail);
                  console.log(`[Exotel Voicebot WS] Gemini Live closed (${detail})`);
                  if (activeRecord && closeEvt?.reason) {
                    activeRecord.error = `Gemini Live closed (${detail})`;
                  }
                  liveSession = null;
                },
              },
            });

            connectingLive = false;
            if (isClosed) {
              try {
                liveSession.close();
              } catch {
                // ignore
              }
              liveSession = null;
              return;
            }

            recordVoicebotEvent('gemini_connected', `Gemini Live connected (${language}, ${voiceName})`);
            console.log(`[Exotel Voicebot WS] Gemini Live connected (${language}, ${voiceName})`);

            // Flush any caller audio frames buffered while Gemini Live was connecting
            while (pendingInboundAudio.length > 0) {
              const queued = pendingInboundAudio.shift();
              if (queued) forwardExotelMediaToGemini(queued);
            }

            liveSession.sendRealtimeInput({
              text: buildLanguageGreetingInstruction(language, customerName),
            });
          } catch (geminiErr) {
            connectingLive = false;
            const errMsg =
              geminiErr instanceof Error ? geminiErr.message : 'Failed to connect Gemini Live';
            recordVoicebotEvent('gemini_connect_failed', errMsg);
            console.error('[Exotel Voicebot WS] Gemini connect failed:', errMsg);
            if (activeRecord) activeRecord.error = errMsg;
            if (exotelWs.readyState === WebSocket.OPEN) {
              exotelWs.close(1011, 'Gemini Live initialization failed');
            }
          }
        } else if (eventType === 'media') {
          const payloadB64 = msg.media?.payload;
          if (typeof payloadB64 === 'string' && payloadB64.length > 0) {
            inboundFrames += 1;
            if (liveSession) {
              forwardExotelMediaToGemini(payloadB64);
            } else if (connectingLive && pendingInboundAudio.length < 40) {
              pendingInboundAudio.push(payloadB64);
            }
          }
        } else if (eventType === 'stop') {
          await cleanup('exotel_stop_event');
        }
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        recordVoicebotEvent('ws_message_error', errMsg);
        console.error('[Exotel Voicebot WS] Message error:', error);
      }
    });

    exotelWs.on('close', (code, reasonBuf) => {
      const reasonText = reasonBuf ? reasonBuf.toString('utf8') : '';
      void cleanup(`ws_close_${code}${reasonText ? `_${reasonText}` : ''}`);
    });
    exotelWs.on('error', (err) => {
      void cleanup(`ws_error_${err?.message || 'unknown'}`);
    });
  });

  // Live Interactive Browser Voice Demo (16kHz mic PCM <-> Gemini Live 24kHz audio)
  voiceDemoWss.on(
    'connection',
    async (clientWs: WebSocket, _req: http.IncomingMessage, record: InternalCallRecord) => {
      let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
      let isClosed = false;
      record.streamConnected = true;
      record.status = 'Calling';

      const sendJson = (payload: Record<string, unknown>) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify(payload));
        }
      };

      const cleanupAndFinalize = async (requestedStatus?: CallStatus) => {
        if (isClosed) return;
        isClosed = true;
        if (liveSession) {
          try {
            liveSession.close();
          } catch {
            // ignore
          }
          liveSession = null;
        }
        if (!record.terminal) {
          await finalizeCallRecord(record, requestedStatus || 'Completed');
        }
        sendJson({
          type: 'finalized',
          historyEntry: toPublicHistoryEntry(record),
        });
      };

      try {
        const companyPart = record.company ? ` from ${record.company}` : '';
        const systemInstruction =
          `${record.systemPrompt}\n\n` +
          `Conversation language: ${record.language}. You are on a live outbound phone call with ${record.customerName}${companyPart}. ` +
          `Speak naturally, politely, and concisely like a real Indian outbound calling representative. Wait for the customer to respond after your greeting.`;

        liveSession = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: record.voiceName || 'Kore' },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (!content) return;

              if (content.inputTranscription?.text) {
                appendTranscriptTurn(record, 'customer', content.inputTranscription.text);
                sendJson({ type: 'transcript', transcript: record.transcript });
              }
              if (content.outputTranscription?.text) {
                appendTranscriptTurn(record, 'agent', content.outputTranscription.text);
                sendJson({ type: 'transcript', transcript: record.transcript });
              }
              if (content.interrupted) {
                sendJson({ type: 'interrupted' });
              }

              for (const part of content.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson({ type: 'audio', data: part.inlineData.data });
                }
              }
            },
            onerror: (err: unknown) => {
              const errMsg = err instanceof Error ? err.message : 'Gemini Live voice stream error';
              console.error('[Voice Demo WS] Gemini error:', errMsg);
              record.error = errMsg;
              sendJson({ type: 'error', message: errMsg });
            },
            onclose: () => {
              if (!isClosed) {
                sendJson({ type: 'status', status: 'ended' });
              }
            },
          },
        });

        sendJson({
          type: 'ready',
          callSid: record.callSid,
          customerName: record.customerName,
          language: record.language,
          voiceName: record.voiceName,
        });

        liveSession.sendRealtimeInput({
          text: buildLanguageGreetingInstruction(record.language, record.customerName),
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Unable to start Gemini Live voice session.';
        record.error = errMsg;
        sendJson({ type: 'error', message: errMsg });
        await cleanupAndFinalize('Failed');
        clientWs.close(1011, 'Voice session initialization failed');
        return;
      }

      clientWs.on('message', async (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            data?: string;
            text?: string;
          };
          if (msg.type === 'audio' && liveSession && typeof msg.data === 'string' && msg.data.length > 0) {
            liveSession.sendRealtimeInput({
              audio: {
                data: msg.data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (msg.type === 'text' && liveSession && typeof msg.text === 'string') {
            const clean = msg.text.trim().slice(0, 600);
            if (clean) {
              appendTranscriptTurn(record, 'customer', clean);
              sendJson({ type: 'transcript', transcript: record.transcript });
              liveSession.sendRealtimeInput({ text: clean });
            }
          } else if (msg.type === 'end') {
            await cleanupAndFinalize('Completed');
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.close(1000, 'Call ended');
            }
          }
        } catch (err) {
          console.error('[Voice Demo WS] Message error:', err);
        }
      });

      clientWs.on('close', () => {
        void cleanupAndFinalize('Completed');
      });
      clientWs.on('error', () => {
        void cleanupAndFinalize('Failed');
      });
    }
  );

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VaaniDial server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
