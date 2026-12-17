import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { Type } from '@google/genai';
import type { FunctionDeclaration } from '@google/genai';
import {
  generateGemmaJson,
  getGemmaRuntimeConfig,
} from './src/services/gemmaClient.ts';
import { GemmaVoiceSession } from './src/services/gemmaVoiceSession.ts';
import {
  getWhatsAppGatewayStatus,
  sendWhatsAppMessage,
} from './src/services/whatsappClient.ts';
import { computeExponentialJitterDelayMs } from './src/utils/gemmaVoicePipeline.ts';
import {
  buildExotelFlowUrl,
  cleanEnvValue,
  detectExotelCallMode,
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
  buildCallTerminationInstruction,
  buildInactivityClosingInstruction,
  computeGoodbyePlaybackWaitMs,
  computePcm16Rms,
  detectConversationEndFromTranscript,
  GOODBYE_MARK_NAME,
  isCustomerExplicitHangupRequest,
  mergeTranscriptionChunk,
  parseInactivityTimeoutMs,
} from './src/utils/callTermination.ts';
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
import {
  buildInterestedRowMatchKey,
  computeEquipmentInterestAnalytics,
  INTERESTED_SHEET_HEADERS,
  INTERESTED_SHEET_TAB_NAME,
  normalizeEquipmentList,
  parseInterestedSheetValues,
  sanitizeCallInterestAnalysis,
  selectBackfillablePrimarySheetCustomers,
} from './src/utils/interestAnalytics.ts';
import {
  BOOKINGS_SHEET_HEADERS,
  BOOKINGS_SHEET_TAB_NAME,
  buildBookingMatchKey,
  getDefaultInboundGreetingForLanguage,
  getDefaultInboundPromptForLanguage,
  mergeServerAndSheetBookings,
  normalizeBookingStatus,
  parseBookingsSheetValues,
  sanitizeInboundBookingPayload,
} from './src/utils/inboundBookings.ts';
import {
  buildOutboundCounsellingSystemInstruction,
  buildOutboundFallbackGreetingText,
  buildOutboundGreetingPrompt,
  resolveVerifiedStudentName,
} from './src/utils/counsellingPrompt.ts';
import {
  buildDefaultWhatsAppConfig,
  normalizeWhatsAppDigits,
  renderWhatsAppMessage,
  resolvePostCallWhatsAppTrigger,
} from './src/utils/whatsapp.ts';
import type {
  BookingStatus,
  BookingsSheetSyncResult,
  CallDirection,
  CallHistoryEntry,
  CallInterestAnalysis,
  CallStatus,
  CallTranscriptTurn,
  ConversationLanguage,
  InboundBookingDetails,
  InboundBookingRecord,
  InterestedSheetSyncResult,
  SheetCustomer,
  WhatsAppAutomationConfig,
  WhatsAppLogEntry,
  WhatsAppStatusResponse,
  WhatsAppTriggerSource,
} from './src/types/calling.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// All LLM & Voice (STT -> Gemma 4 -> TTS) operations run through src/services/gemmaClient.ts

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

const CALL_INACTIVITY_TIMEOUT_MS = parseInactivityTimeoutMs({
  timeoutMsRaw: process.env.CALL_INACTIVITY_TIMEOUT_MS || process.env.EXOTEL_INACTIVITY_TIMEOUT_MS,
  timeoutSecondsRaw:
    process.env.CALL_INACTIVITY_TIMEOUT_SECONDS || process.env.EXOTEL_INACTIVITY_TIMEOUT_SECONDS,
});

const VOICE_ACTIVITY_RMS_THRESHOLD = 0.025;

const END_CALL_TOOL: FunctionDeclaration = {
  name: 'end_call',
  description:
    'Cleanly disconnects the active phone call AFTER a short polite closing message has been spoken. Invoke ONLY when the customer says goodbye, confirms completion, says they are busy or not interested, or asks to hang up. Never invoke during the opening greeting or while the customer still has questions.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: {
        type: Type.STRING,
        description:
          'Short machine-readable reason such as customer_goodbye, conversation_completed, customer_busy, or not_interested.',
      },
      closing_spoken: {
        type: Type.BOOLEAN,
        description:
          'Set to true if you already spoke the polite closing message in this turn; false if you still need to speak the closing message before disconnecting.',
      },
    },
    required: ['reason'],
  },
};

const SAVE_INBOUND_BOOKING_TOOL: FunctionDeclaration = {
  name: 'save_inbound_booking',
  description:
    'Saves a confirmed customer equipment or service booking during an inbound call. Invoke this tool as soon as the caller confirms their name, equipment/service item, quantity/details, and preferred date & time. After saving, speak a warm, clear confirmation of the booking details before closing the call.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      customer_name: {
        type: Type.STRING,
        description: 'Full name of the calling customer.',
      },
      equipment_item: {
        type: Type.STRING,
        description: 'Equipment, product, or service the customer wants to book.',
      },
      details_or_quantity: {
        type: Type.STRING,
        description: 'Quantity, model, specifications, rental/purchase notes, or special requirements.',
      },
      preferred_date_time: {
        type: Type.STRING,
        description: 'Preferred booking, delivery, demo, or callback date and time.',
      },
      booking_status: {
        type: Type.STRING,
        enum: ['Confirmed', 'Pending Confirmation', 'Callback Scheduled'],
        description: 'Booking status once details are confirmed with the caller.',
      },
      call_summary: {
        type: Type.STRING,
        description: 'Brief 1-sentence English summary of the booking request.',
      },
    },
    required: ['customer_name', 'equipment_item', 'preferred_date_time'],
  },
};

interface VerifiedGoogleUser {
  sub: string;
  email?: string;
}

interface InternalCallRecord extends CallHistoryEntry {
  ownerSub: string;
  webhookToken: string;
  spreadsheetId: string;
  sheetTab: string;
  email: string;
  location: string;
  extraFields?: Record<string, string>;
  subdomain: string;
  callDirection: CallDirection;
  exotelAuthHeader?: string;
  googleAccessToken?: string;
  systemPrompt: string;
  inboundGreeting?: string;
  terminal: boolean;
  streamConnected: boolean;
  streamActive?: boolean;
  startedAtMs: number;
  lastPolledExotelAt: number;
  interestedSheetSynced: boolean;
  interestAnalysis: CallInterestAnalysis | null;
  bookingDetails: InboundBookingDetails | null;
  bookingSheetSynced: boolean;
  summaryFallback?: boolean;
  whatsappAutoSent?: boolean;
  finalizingPromise?: Promise<void> | null;
}

interface PersistedInboundConfig {
  language: ConversationLanguage;
  voiceName: string;
  inboundGreeting: string;
  inboundPrompt: string;
  updatedAt: string;
}

interface StoredInboundBooking extends InboundBookingRecord {
  syncedSpreadsheetIds: string[];
}

const DATA_DIR = path.resolve(__dirname, '.vaanidial-data');
const INBOUND_STORE_PATH = path.join(DATA_DIR, 'inbound-store.json');
const WHATSAPP_STORE_PATH = path.join(DATA_DIR, 'whatsapp-store.json');

let inboundAgentConfig: PersistedInboundConfig = {
  language: 'Hinglish',
  voiceName: 'Kore',
  inboundGreeting: getDefaultInboundGreetingForLanguage('Hinglish'),
  inboundPrompt: getDefaultInboundPromptForLanguage('Hinglish'),
  updatedAt: new Date().toISOString(),
};

let whatsappAutoConfig: WhatsAppAutomationConfig = buildDefaultWhatsAppConfig('Hinglish');
const whatsappLogs: WhatsAppLogEntry[] = [];
const activeWhatsappBatches = new Map<string, AbortController>();

const callRecords = new Map<string, InternalCallRecord>();
const inboundBookingsById = new Map<string, StoredInboundBooking>();
const activeCallBySheetRow = new Map<string, string>(); // `${spreadsheetId}:${sheetTab}:${rowNumber}` -> callSid
const verifiedTokenCache = new Map<string, { user: VerifiedGoogleUser; expiresAt: number }>();
const pendingVoiceDemoTickets = new Map<string, { callSid: string; expiresAt: number }>();
const pendingSseTickets = new Map<string, { ownerSub: string; expiresAt: number }>();
const sseClientsByOwner = new Map<string, Set<express.Response>>();

function loadInboundStore(): void {
  try {
    if (!fs.existsSync(INBOUND_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(INBOUND_STORE_PATH, 'utf8')) as {
      config?: Partial<PersistedInboundConfig>;
      bookings?: StoredInboundBooking[];
      inboundCalls?: CallHistoryEntry[];
    };

    if (raw.config && typeof raw.config === 'object') {
      const lang: ConversationLanguage =
        raw.config.language === 'Hindi' ||
        raw.config.language === 'English' ||
        raw.config.language === 'Hinglish'
          ? raw.config.language
          : 'Hinglish';
      const voice =
        typeof raw.config.voiceName === 'string' &&
        (ALLOWED_VOICE_NAMES as readonly string[]).includes(raw.config.voiceName)
          ? raw.config.voiceName
          : 'Kore';
      inboundAgentConfig = {
        language: lang,
        voiceName: voice,
        inboundGreeting:
          typeof raw.config.inboundGreeting === 'string' && raw.config.inboundGreeting.trim()
            ? raw.config.inboundGreeting.trim().slice(0, 600)
            : getDefaultInboundGreetingForLanguage(lang),
        inboundPrompt:
          typeof raw.config.inboundPrompt === 'string' && raw.config.inboundPrompt.trim()
            ? raw.config.inboundPrompt.trim().slice(0, 4000)
            : getDefaultInboundPromptForLanguage(lang),
        updatedAt:
          typeof raw.config.updatedAt === 'string' ? raw.config.updatedAt : new Date().toISOString(),
      };
    }

    if (Array.isArray(raw.bookings)) {
      for (const b of raw.bookings) {
        if (!b || typeof b.id !== 'string' || !b.id.trim()) continue;
        inboundBookingsById.set(b.id, {
          ...b,
          syncedSpreadsheetIds: Array.isArray(b.syncedSpreadsheetIds) ? b.syncedSpreadsheetIds : [],
        });
      }
    }

    if (Array.isArray(raw.inboundCalls)) {
      for (const entry of raw.inboundCalls) {
        if (!entry || typeof entry.callSid !== 'string' || !entry.callSid.trim()) continue;
        if (callRecords.has(entry.callSid)) continue;
        const parsedStart = Date.parse(entry.startedAt);
        callRecords.set(entry.callSid, {
          ...entry,
          ownerSub: 'inbound-persisted',
          webhookToken: crypto.randomBytes(16).toString('hex'),
          spreadsheetId: '',
          sheetTab: '',
          email: '',
          location: '',
          subdomain: 'exotel-inbound',
          callDirection: 'inbound',
          systemPrompt: inboundAgentConfig.inboundPrompt,
          inboundGreeting: inboundAgentConfig.inboundGreeting,
          terminal: true,
          streamConnected: true,
          streamActive: false,
          startedAtMs: Number.isFinite(parsedStart) ? parsedStart : Date.now(),
          lastPolledExotelAt: Date.now(),
          interestedSheetSynced: Boolean(entry.interestedSheetSynced),
          interestAnalysis: entry.interestAnalysis ?? null,
          bookingDetails: entry.bookingDetails ?? null,
          bookingSheetSynced: Boolean(entry.bookingSheetSynced),
        });
      }
    }
  } catch (err) {
    console.warn(
      `[Inbound Store] Could not load persisted inbound store (starting clean): ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

function saveInboundStore(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const persistedInboundCalls = Array.from(callRecords.values())
      .filter((r) => r.callDirection === 'inbound')
      .sort((a, b) => b.startedAtMs - a.startedAtMs)
      .slice(0, 200)
      .map(toPublicHistoryEntry);

    const payload = {
      config: inboundAgentConfig,
      bookings: Array.from(inboundBookingsById.values()).slice(0, 500),
      inboundCalls: persistedInboundCalls,
    };
    const tmpPath = `${INBOUND_STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, INBOUND_STORE_PATH);
  } catch (err) {
    console.warn(
      `[Inbound Store] Could not persist inbound store: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

function loadWhatsAppStore(): void {
  try {
    if (!fs.existsSync(WHATSAPP_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(WHATSAPP_STORE_PATH, 'utf8')) as {
      config?: Partial<WhatsAppAutomationConfig>;
      logs?: WhatsAppLogEntry[];
    };
    const defaults = buildDefaultWhatsAppConfig(inboundAgentConfig.language);
    if (raw.config && typeof raw.config === 'object') {
      whatsappAutoConfig = {
        autoSendAfterCall: Boolean(raw.config.autoSendAfterCall),
        sendOnCompleted: raw.config.sendOnCompleted ?? defaults.sendOnCompleted,
        sendOnMissed: raw.config.sendOnMissed ?? defaults.sendOnMissed,
        sendOnInterested: raw.config.sendOnInterested ?? defaults.sendOnInterested,
        sendOnInboundBooking: raw.config.sendOnInboundBooking ?? defaults.sendOnInboundBooking,
        respectDndColumn: raw.config.respectDndColumn ?? defaults.respectDndColumn,
        delayBetweenMessagesMs:
          typeof raw.config.delayBetweenMessagesMs === 'number' &&
          Number.isFinite(raw.config.delayBetweenMessagesMs)
            ? Math.max(300, Math.min(10000, Math.round(raw.config.delayBetweenMessagesMs)))
            : defaults.delayBetweenMessagesMs,
        useApprovedTemplate: Boolean(raw.config.useApprovedTemplate),
        templateName:
          typeof raw.config.templateName === 'string'
            ? raw.config.templateName.trim().slice(0, 120)
            : '',
        templateLanguageCode:
          typeof raw.config.templateLanguageCode === 'string' && raw.config.templateLanguageCode.trim()
            ? raw.config.templateLanguageCode.trim().slice(0, 16)
            : defaults.templateLanguageCode,
        bulkTemplateText:
          typeof raw.config.bulkTemplateText === 'string' && raw.config.bulkTemplateText.trim()
            ? raw.config.bulkTemplateText.trim().slice(0, 2000)
            : defaults.bulkTemplateText,
        completedCallTemplate:
          typeof raw.config.completedCallTemplate === 'string' && raw.config.completedCallTemplate.trim()
            ? raw.config.completedCallTemplate.trim().slice(0, 2000)
            : defaults.completedCallTemplate,
        missedCallTemplate:
          typeof raw.config.missedCallTemplate === 'string' && raw.config.missedCallTemplate.trim()
            ? raw.config.missedCallTemplate.trim().slice(0, 2000)
            : defaults.missedCallTemplate,
        bookingConfirmTemplate:
          typeof raw.config.bookingConfirmTemplate === 'string' && raw.config.bookingConfirmTemplate.trim()
            ? raw.config.bookingConfirmTemplate.trim().slice(0, 2000)
            : defaults.bookingConfirmTemplate,
        updatedAt:
          typeof raw.config.updatedAt === 'string' ? raw.config.updatedAt : defaults.updatedAt,
      };
    }
    if (Array.isArray(raw.logs)) {
      for (const entry of raw.logs.slice(0, 400)) {
        if (!entry || typeof entry.id !== 'string' || typeof entry.phone !== 'string') continue;
        whatsappLogs.push(entry);
      }
    }
  } catch (err) {
    console.warn(
      `[WhatsApp Store] Could not load persisted WhatsApp store: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

function saveWhatsAppStore(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${WHATSAPP_STORE_PATH}.tmp`;
    fs.writeFileSync(
      tmpPath,
      JSON.stringify(
        {
          config: whatsappAutoConfig,
          logs: whatsappLogs.slice(0, 400),
        },
        null,
        2
      ),
      'utf8'
    );
    fs.renameSync(tmpPath, WHATSAPP_STORE_PATH);
  } catch (err) {
    console.warn(
      `[WhatsApp Store] Could not persist WhatsApp store: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

function recordWhatsAppLog(entry: WhatsAppLogEntry): void {
  whatsappLogs.unshift(entry);
  if (whatsappLogs.length > 400) {
    whatsappLogs.length = 400;
  }
  saveWhatsAppStore();
}

function buildWhatsAppStatusSnapshot(): WhatsAppStatusResponse {
  const gw = getWhatsAppGatewayStatus();
  let totalSent = 0;
  let totalFailed = 0;
  let postCallSent = 0;
  for (const log of whatsappLogs) {
    if (log.status === 'sent' || log.status === 'manual-link') {
      totalSent += 1;
      if (log.trigger !== 'bulk-campaign') postCallSent += 1;
    } else if (log.status === 'failed') {
      totalFailed += 1;
    }
  }
  return {
    configured: gw.configured,
    provider: gw.provider,
    senderDisplay: gw.senderDisplay,
    config: whatsappAutoConfig,
    logs: whatsappLogs.slice(0, 150),
    stats: {
      totalSent,
      totalFailed,
      postCallSent,
    },
  };
}

function broadcastOwnerEvent(
  ownerSub: string,
  eventName: string,
  payload: Record<string, unknown>
): void {
  const clients = sseClientsByOwner.get(ownerSub);
  if (!clients || clients.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const clientRes of clients) {
    try {
      clientRes.write(serialized);
    } catch {
      clients.delete(clientRes);
    }
  }
}

function broadcastAllOwnersEvent(
  eventName: string,
  payload: Record<string, unknown>
): void {
  for (const ownerSub of sseClientsByOwner.keys()) {
    broadcastOwnerEvent(ownerSub, eventName, payload);
  }
}

function getInboundCallCount(): number {
  return Array.from(callRecords.values()).filter((r) => r.callDirection === 'inbound').length;
}

function recordOrUpdateInboundBooking(params: {
  record: InternalCallRecord;
  details: InboundBookingDetails;
  callSummary?: string;
}): StoredInboundBooking {
  const { record, details } = params;
  const bookingId = `booking_${record.callSid}`;
  const existing = inboundBookingsById.get(bookingId);
  const nowIst = existing?.timestamp || record.startedAt || formatIstTimestamp();
  const resolvedName =
    details.customerName && details.customerName !== 'Inbound Caller'
      ? details.customerName
      : record.customerName && record.customerName !== 'Inbound Caller'
        ? record.customerName
        : 'Inbound Caller';

  const summary = (
    params.callSummary ||
    details.notes ||
    record.summary ||
    existing?.summary ||
    `Inbound booking for ${details.equipmentItem}${details.preferredDateTime ? ` (${details.preferredDateTime})` : ''}.`
  )
    .trim()
    .slice(0, 1200);

  const normalizedDetails: InboundBookingDetails = {
    bookingId: details.bookingId || bookingId,
    customerName: resolvedName,
    phone: details.phone || record.phone,
    equipmentItem: details.equipmentItem,
    detailsQuantity: details.detailsQuantity,
    preferredDateTime: details.preferredDateTime,
    bookingStatus: normalizeBookingStatus(details.bookingStatus),
    notes: summary,
    createdAt: details.createdAt || existing?.timestamp || new Date().toISOString(),
  };

  record.bookingDetails = normalizedDetails;
  if (resolvedName && resolvedName !== 'Inbound Caller') {
    record.customerName = resolvedName;
  }

  const stored: StoredInboundBooking = {
    id: bookingId,
    callSid: record.callSid,
    timestamp: nowIst,
    customerName: normalizedDetails.customerName,
    phone: record.phone,
    equipmentItem: normalizedDetails.equipmentItem,
    detailsQuantity: normalizedDetails.detailsQuantity,
    preferredDateTime: normalizedDetails.preferredDateTime,
    bookingStatus: normalizedDetails.bookingStatus,
    summary,
    sheetSynced: existing ? existing.sheetSynced : false,
    sheetRowNumber: existing?.sheetRowNumber ?? null,
    source: 'server',
    syncedSpreadsheetIds: existing?.syncedSpreadsheetIds ?? [],
  };

  inboundBookingsById.set(bookingId, stored);
  saveInboundStore();

  broadcastAllOwnersEvent('booking_saved', {
    bookingId: stored.id,
    callSid: record.callSid,
    customerName: stored.customerName,
    equipmentItem: stored.equipmentItem,
    bookingStatus: stored.bookingStatus,
    at: new Date().toISOString(),
  });

  console.log(
    `[Inbound Booking] Saved bookingId=${stored.id} customer="${stored.customerName}" phone=${stored.phone} item="${stored.equipmentItem}" slot="${stored.preferredDateTime}" status=${stored.bookingStatus}`
  );

  return stored;
}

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
  text: string,
  options?: { exactFragment?: boolean }
): void {
  if (!text || !text.trim()) return;
  const prev = record.transcript[record.transcript.length - 1];
  if (prev && prev.speaker === speaker) {
    prev.text = options?.exactFragment
      ? mergeTranscriptionChunk(prev.text, text).trimStart()
      : `${prev.text} ${text.trim()}`.replace(/\s+/g, ' ').trim();
  } else {
    const turn: CallTranscriptTurn = {
      id: `turn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      speaker,
      text: options?.exactFragment ? text.trimStart() : text.trim(),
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

const FIREBASE_WEB_API_KEY: string = (() => {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: unknown };
    return typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
  } catch {
    return '';
  }
})();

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

  // Fallback for permanently persisted Firebase Auth ID tokens (used for non-Sheets endpoints across reloads)
  if (!verifiedSub && FIREBASE_WEB_API_KEY && accessToken.split('.').length === 3) {
    try {
      const fbRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: accessToken }),
        }
      );
      if (fbRes.ok) {
        const fbData = (await fbRes.json().catch(() => ({}))) as {
          users?: Array<{
            localId?: unknown;
            email?: unknown;
            providerUserInfo?: Array<{ providerId?: unknown; rawId?: unknown }>;
          }>;
        };
        const fbUser = Array.isArray(fbData.users) ? fbData.users[0] : undefined;
        const googleProvider = fbUser?.providerUserInfo?.find((p) => p.providerId === 'google.com');
        const candidateSub =
          typeof googleProvider?.rawId === 'string' && googleProvider.rawId.trim()
            ? googleProvider.rawId.trim()
            : typeof fbUser?.localId === 'string' && fbUser.localId.trim()
              ? fbUser.localId.trim()
              : '';
        if (candidateSub) {
          verifiedSub = candidateSub;
          verifiedEmail = typeof fbUser?.email === 'string' ? fbUser.email : undefined;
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
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const startMs = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...(init.headers || {}),
        },
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        return body as T;
      }

      const msg =
        body?.error?.message ||
        `Google Sheets API rejected the request (HTTP ${res.status}).`;
      const err = new Error(msg) as Error & { statusCode?: number };
      err.statusCode = res.status;

      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < 2) {
        const delayMs = computeExponentialJitterDelayMs(attempt, {
          baseDelayMs: 450,
          maxDelayMs: 2500,
        });
        console.warn(
          `[Google Sheets] Transient HTTP ${res.status} (attempt=${attempt + 1}/3 latencyMs=${Date.now() - startMs}), retrying in ${delayMs}ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    } catch (err) {
      lastErr = err;
      const statusCode = (err as { statusCode?: number }).statusCode;
      const nonRetryableClient = typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500 && statusCode !== 429;
      if (nonRetryableClient || attempt >= 2) {
        throw err;
      }
      const delayMs = computeExponentialJitterDelayMs(attempt, {
        baseDelayMs: 450,
        maxDelayMs: 2500,
      });
      console.warn(
        `[Google Sheets] Network/timeout error (attempt=${attempt + 1}/3 latencyMs=${Date.now() - startMs}), retrying in ${delayMs}ms: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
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

async function ensureInterestedSheetTab(
  spreadsheetId: string,
  accessToken: string,
  desiredTabName: string = INTERESTED_SHEET_TAB_NAME
): Promise<{ spreadsheetTitle: string; sheetTab: string; sheetGid: number | null; created: boolean }> {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets.properties(sheetId,title)`;

  const meta = await fetchGoogleSheetsJson<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(metaUrl, accessToken);

  const spreadsheetTitle = meta.properties?.title || 'Untitled Google Sheet';
  const existingSheet = (meta.sheets ?? []).find(
    (s) => (s.properties?.title || '').trim().toLowerCase() === desiredTabName.toLowerCase()
  );

  let sheetTab = existingSheet?.properties?.title || desiredTabName;
  let sheetGid: number | null =
    typeof existingSheet?.properties?.sheetId === 'number'
      ? existingSheet.properties.sheetId
      : null;
  let created = false;

  if (!existingSheet) {
    const addRes = await fetchGoogleSheetsJson<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: desiredTabName,
                  gridProperties: { frozenRowCount: 1 },
                },
              },
            },
          ],
        }),
      }
    );
    const addedProps = addRes.replies?.[0]?.addSheet?.properties;
    sheetTab = addedProps?.title || desiredTabName;
    sheetGid = typeof addedProps?.sheetId === 'number' ? addedProps.sheetId : null;
    created = true;
  }

  // Ensure row 1 headers exist
  const headerRange = encodeURIComponent(`${escapeSheetTab(sheetTab)}!A1:L1`);
  const headerData = await fetchGoogleSheetsJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${headerRange}`,
    accessToken
  );
  const existingHeaders = (headerData.values?.[0] ?? []).map((h) => String(h ?? '').trim());
  if (existingHeaders.filter(Boolean).length === 0) {
    await fetchGoogleSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${headerRange}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({
          range: `${escapeSheetTab(sheetTab)}!A1:L1`,
          majorDimension: 'ROWS',
          values: [[...INTERESTED_SHEET_HEADERS]],
        }),
      }
    );
  }

  return { spreadsheetTitle, sheetTab, sheetGid, created };
}

async function upsertInterestedCustomerInSheet(params: {
  spreadsheetId: string;
  accessToken: string;
  customerName: string;
  phone: string;
  email: string;
  company: string;
  location: string;
  callSid: string;
  sourceRowNumber: number;
  timestamp: string;
  analysis: CallInterestAnalysis;
}): Promise<{ sheetTab: string; sheetGid: number | null; inserted: number; updated: number }> {
  const { analysis } = params;
  if (!analysis.interested || analysis.interests.length === 0) {
    return { sheetTab: INTERESTED_SHEET_TAB_NAME, sheetGid: null, inserted: 0, updated: 0 };
  }

  const ensured = await ensureInterestedSheetTab(params.spreadsheetId, params.accessToken);
  const readRange = encodeURIComponent(`${escapeSheetTab(ensured.sheetTab)}!A1:Z2000`);
  const existingData = await fetchGoogleSheetsJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      params.spreadsheetId
    )}/values/${readRange}`,
    params.accessToken
  );

  const existingRecords = parseInterestedSheetValues(existingData.values ?? []);
  const rowIndexByKey = new Map<string, { rowNumber: number; existingEquipment: string }>();
  for (const rec of existingRecords) {
    const key = buildInterestedRowMatchKey({
      phone: rec.phone,
      callSid: rec.callSid,
      customerName: rec.customerName,
      category: rec.category,
    });
    rowIndexByKey.set(key, {
      rowNumber: rec.sheetRowNumber,
      existingEquipment: rec.equipment,
    });
  }

  const rowUpdates: Array<{ range: string; values: string[][] }> = [];
  const rowsToAppend: string[][] = [];

  for (const item of analysis.interests) {
    const matchKey = buildInterestedRowMatchKey({
      phone: params.phone,
      callSid: params.callSid,
      customerName: params.customerName,
      category: item.category,
    });
    const existingMatch = rowIndexByKey.get(matchKey);

    const combinedEquipments = existingMatch
      ? normalizeEquipmentList(`${existingMatch.existingEquipment}, ${item.equipment}`).join(', ')
      : item.equipment;

    const summaryText = item.notes
      ? `${analysis.summary} (${item.notes})`.trim()
      : analysis.summary;

    const rowValues: string[] = [
      sanitizeSheetCellValue(params.timestamp, 100),
      sanitizeSheetCellValue(params.customerName || 'Unnamed Customer', 160),
      sanitizeSheetCellValue(params.phone, 40),
      sanitizeSheetCellValue(params.email, 160),
      sanitizeSheetCellValue(params.company, 160),
      sanitizeSheetCellValue(params.location, 160),
      sanitizeSheetCellValue(item.category, 120),
      sanitizeSheetCellValue(combinedEquipments || item.category, 300),
      sanitizeSheetCellValue(analysis.interestLevel === 'None' ? 'Medium' : analysis.interestLevel, 30),
      sanitizeSheetCellValue(summaryText, 1200),
      sanitizeSheetCellValue(params.callSid, 120),
      String(params.sourceRowNumber),
    ];

    if (existingMatch) {
      rowUpdates.push({
        range: `${escapeSheetTab(ensured.sheetTab)}!A${existingMatch.rowNumber}:L${existingMatch.rowNumber}`,
        values: [rowValues],
      });
    } else {
      rowsToAppend.push(rowValues);
    }
  }

  if (rowUpdates.length > 0) {
    await fetchGoogleSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        params.spreadsheetId
      )}/values:batchUpdate`,
      params.accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: rowUpdates,
        }),
      }
    );
  }

  if (rowsToAppend.length > 0) {
    const appendRange = encodeURIComponent(`${escapeSheetTab(ensured.sheetTab)}!A:L`);
    await fetchGoogleSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        params.spreadsheetId
      )}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      params.accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          majorDimension: 'ROWS',
          values: rowsToAppend,
        }),
      }
    );
  }

  console.log(
    `[Interested Sheet] Auto-synced "${ensured.sheetTab}" for ${params.customerName} (${params.callSid}): inserted=${rowsToAppend.length}, updated=${rowUpdates.length}`
  );

  return {
    sheetTab: ensured.sheetTab,
    sheetGid: ensured.sheetGid,
    inserted: rowsToAppend.length,
    updated: rowUpdates.length,
  };
}

async function fetchInterestedSheetAnalytics(params: {
  spreadsheetId: string;
  accessToken: string;
  totalCustomersInSheet?: number;
}): Promise<InterestedSheetSyncResult> {
  const spreadsheetId = extractSpreadsheetId(params.spreadsheetId);
  if (!spreadsheetId) {
    const err = new Error('Enter a valid Google Sheets URL or Spreadsheet ID.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets.properties(sheetId,title)`;
  const meta = await fetchGoogleSheetsJson<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(metaUrl, params.accessToken);

  const spreadsheetTitle = meta.properties?.title || 'Untitled Google Sheet';
  const targetSheet = (meta.sheets ?? []).find(
    (s) =>
      (s.properties?.title || '').trim().toLowerCase() ===
      INTERESTED_SHEET_TAB_NAME.toLowerCase()
  );

  if (!targetSheet || !targetSheet.properties?.title) {
    return {
      spreadsheetId,
      spreadsheetTitle,
      sheetTab: INTERESTED_SHEET_TAB_NAME,
      sheetGid: null,
      sheetExists: false,
      records: [],
      analytics: computeEquipmentInterestAnalytics([], {
        totalCustomersInSheet: params.totalCustomersInSheet,
      }),
      syncedAt: new Date().toISOString(),
    };
  }

  const sheetTab = targetSheet.properties.title;
  const sheetGid =
    typeof targetSheet.properties.sheetId === 'number'
      ? targetSheet.properties.sheetId
      : null;

  const range = encodeURIComponent(`${escapeSheetTab(sheetTab)}!A1:Z2000`);
  const data = await fetchGoogleSheetsJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}`,
    params.accessToken
  );

  const records = parseInterestedSheetValues(data.values ?? []);
  const analytics = computeEquipmentInterestAnalytics(records, {
    totalCustomersInSheet: params.totalCustomersInSheet,
  });

  return {
    spreadsheetId,
    spreadsheetTitle,
    sheetTab,
    sheetGid,
    sheetExists: true,
    records,
    analytics,
    syncedAt: new Date().toISOString(),
  };
}

async function ensureBookingsSheetTab(
  spreadsheetId: string,
  accessToken: string,
  desiredTabName: string = BOOKINGS_SHEET_TAB_NAME
): Promise<{ spreadsheetTitle: string; sheetTab: string; sheetGid: number | null; created: boolean }> {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets.properties(sheetId,title)`;

  const meta = await fetchGoogleSheetsJson<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(metaUrl, accessToken);

  const spreadsheetTitle = meta.properties?.title || 'Untitled Google Sheet';
  const existingSheet = (meta.sheets ?? []).find(
    (s) => (s.properties?.title || '').trim().toLowerCase() === desiredTabName.toLowerCase()
  );

  let sheetTab = existingSheet?.properties?.title || desiredTabName;
  let sheetGid: number | null =
    typeof existingSheet?.properties?.sheetId === 'number'
      ? existingSheet.properties.sheetId
      : null;
  let created = false;

  if (!existingSheet) {
    const addRes = await fetchGoogleSheetsJson<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: desiredTabName,
                  gridProperties: { frozenRowCount: 1 },
                },
              },
            },
          ],
        }),
      }
    );
    const addedProps = addRes.replies?.[0]?.addSheet?.properties;
    sheetTab = addedProps?.title || desiredTabName;
    sheetGid = typeof addedProps?.sheetId === 'number' ? addedProps.sheetId : null;
    created = true;
  }

  const headerRange = encodeURIComponent(`${escapeSheetTab(sheetTab)}!A1:H1`);
  const headerData = await fetchGoogleSheetsJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${headerRange}`,
    accessToken
  );
  const existingHeaders = (headerData.values?.[0] ?? []).map((h) => String(h ?? '').trim());
  if (existingHeaders.filter(Boolean).length === 0) {
    await fetchGoogleSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${headerRange}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({
          range: `${escapeSheetTab(sheetTab)}!A1:H1`,
          majorDimension: 'ROWS',
          values: [[...BOOKINGS_SHEET_HEADERS]],
        }),
      }
    );
  }

  return { spreadsheetTitle, sheetTab, sheetGid, created };
}

async function upsertBookingsInSheet(params: {
  spreadsheetId: string;
  accessToken: string;
  bookings: StoredInboundBooking[];
}): Promise<{ sheetTab: string; sheetGid: number | null; inserted: number; updated: number }> {
  if (params.bookings.length === 0) {
    return { sheetTab: BOOKINGS_SHEET_TAB_NAME, sheetGid: null, inserted: 0, updated: 0 };
  }

  const ensured = await ensureBookingsSheetTab(params.spreadsheetId, params.accessToken);
  const readRange = encodeURIComponent(`${escapeSheetTab(ensured.sheetTab)}!A1:Z2000`);
  const existingData = await fetchGoogleSheetsJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      params.spreadsheetId
    )}/values/${readRange}`,
    params.accessToken
  );

  const existingRecords = parseBookingsSheetValues(existingData.values ?? []);
  const rowNumberByKey = new Map<string, number>();
  for (const rec of existingRecords) {
    if (rec.sheetRowNumber) {
      rowNumberByKey.set(buildBookingMatchKey(rec), rec.sheetRowNumber);
    }
  }

  const rowUpdates: Array<{ range: string; values: string[][] }> = [];
  const rowsToAppend: string[][] = [];

  for (const booking of params.bookings) {
    const key = buildBookingMatchKey(booking);
    const existingRow = rowNumberByKey.get(key);
    const rowValues: string[] = [
      sanitizeSheetCellValue(booking.timestamp, 100),
      sanitizeSheetCellValue(booking.customerName || 'Inbound Caller', 160),
      sanitizeSheetCellValue(booking.phone, 40),
      sanitizeSheetCellValue(booking.equipmentItem, 220),
      sanitizeSheetCellValue(booking.detailsQuantity, 300),
      sanitizeSheetCellValue(booking.preferredDateTime, 160),
      sanitizeSheetCellValue(booking.bookingStatus, 60),
      sanitizeSheetCellValue(booking.summary, 1200),
    ];

    if (existingRow) {
      rowUpdates.push({
        range: `${escapeSheetTab(ensured.sheetTab)}!A${existingRow}:H${existingRow}`,
        values: [rowValues],
      });
    } else {
      rowsToAppend.push(rowValues);
    }
  }

  if (rowUpdates.length > 0) {
    await fetchGoogleSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        params.spreadsheetId
      )}/values:batchUpdate`,
      params.accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: rowUpdates,
        }),
      }
    );
  }

  if (rowsToAppend.length > 0) {
    const appendRange = encodeURIComponent(`${escapeSheetTab(ensured.sheetTab)}!A:H`);
    await fetchGoogleSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        params.spreadsheetId
      )}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      params.accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          majorDimension: 'ROWS',
          values: rowsToAppend,
        }),
      }
    );
  }

  for (const booking of params.bookings) {
    if (!booking.syncedSpreadsheetIds.includes(params.spreadsheetId)) {
      booking.syncedSpreadsheetIds.push(params.spreadsheetId);
    }
    booking.sheetSynced = true;
    const callRec = booking.callSid ? callRecords.get(booking.callSid) : undefined;
    if (callRec) {
      callRec.bookingSheetSynced = true;
    }
  }
  saveInboundStore();

  console.log(
    `[Bookings Sheet] Synced "${ensured.sheetTab}" (spreadsheet=${params.spreadsheetId}): inserted=${rowsToAppend.length}, updated=${rowUpdates.length}`
  );

  return {
    sheetTab: ensured.sheetTab,
    sheetGid: ensured.sheetGid,
    inserted: rowsToAppend.length,
    updated: rowUpdates.length,
  };
}

async function fetchBookingsSheetSync(params: {
  spreadsheetId: string;
  accessToken: string;
  ensureTab?: boolean;
}): Promise<BookingsSheetSyncResult> {
  const spreadsheetId = extractSpreadsheetId(params.spreadsheetId);
  if (!spreadsheetId) {
    const err = new Error('Enter a valid Google Sheets URL or Spreadsheet ID.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const allServerBookings = Array.from(inboundBookingsById.values());
  const unsyncedForSheet = allServerBookings.filter(
    (b) => !b.syncedSpreadsheetIds.includes(spreadsheetId)
  );

  let syncedNewCount = 0;
  if (unsyncedForSheet.length > 0) {
    const upsertRes = await upsertBookingsInSheet({
      spreadsheetId,
      accessToken: params.accessToken,
      bookings: unsyncedForSheet,
    });
    syncedNewCount = upsertRes.inserted + upsertRes.updated;
  } else if (params.ensureTab) {
    await ensureBookingsSheetTab(spreadsheetId, params.accessToken);
  }

  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets.properties(sheetId,title)`;
  const meta = await fetchGoogleSheetsJson<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(metaUrl, params.accessToken);

  const spreadsheetTitle = meta.properties?.title || 'Untitled Google Sheet';
  const targetSheet = (meta.sheets ?? []).find(
    (s) =>
      (s.properties?.title || '').trim().toLowerCase() ===
      BOOKINGS_SHEET_TAB_NAME.toLowerCase()
  );

  let sheetBookings: InboundBookingRecord[] = [];
  let sheetTab = BOOKINGS_SHEET_TAB_NAME;
  let sheetGid: number | null = null;
  let sheetExists = false;

  if (targetSheet && targetSheet.properties?.title) {
    sheetExists = true;
    sheetTab = targetSheet.properties.title;
    sheetGid =
      typeof targetSheet.properties.sheetId === 'number'
        ? targetSheet.properties.sheetId
        : null;
    const range = encodeURIComponent(`${escapeSheetTab(sheetTab)}!A1:Z2000`);
    const data = await fetchGoogleSheetsJson<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${range}`,
      params.accessToken
    );
    sheetBookings = parseBookingsSheetValues(data.values ?? []);
  }

  const serverPublicBookings: InboundBookingRecord[] = Array.from(inboundBookingsById.values()).map(
    ({ syncedSpreadsheetIds, ...rest }) => ({
      ...rest,
      sheetSynced: syncedSpreadsheetIds.includes(spreadsheetId),
    })
  );

  const merged = mergeServerAndSheetBookings(serverPublicBookings, sheetBookings);
  const confirmedBookings = merged.filter((b) => b.bookingStatus === 'Confirmed').length;
  const syncedToSheetCount = merged.filter((b) => b.sheetSynced).length;
  const pendingSyncCount = merged.filter((b) => !b.sheetSynced).length;

  return {
    spreadsheetId,
    spreadsheetTitle,
    sheetTab,
    sheetGid,
    sheetExists,
    bookings: merged,
    totalInboundCalls: Math.max(getInboundCallCount(), merged.length),
    confirmedBookings,
    syncedToSheetCount,
    pendingSyncCount,
    syncedNewCount,
    syncedAt: new Date().toISOString(),
  };
}

async function summarizeCallTranscript(record: InternalCallRecord): Promise<{
  status: CallStatus;
  summary: string;
  interestAnalysis: CallInterestAnalysis;
  usedFallback?: boolean;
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
    const summary = defaultNotes[record.status] || 'Call finished.';
    return {
      status: record.status,
      summary,
      interestAnalysis: {
        interested: false,
        interestLevel: 'None',
        interests: [],
        summary,
      },
    };
  }

  if (!getGemmaRuntimeConfig().llmConfigured) {
    const summary = `Conversation recorded (${record.transcript.length} turns).`;
    return {
      status: record.status === 'Calling' ? 'Completed' : record.status,
      summary,
      interestAnalysis: {
        interested: false,
        interestLevel: 'None',
        interests: [],
        summary,
      },
      usedFallback: true,
    };
  }

  const transcriptText = record.transcript
    .map((t) => `${t.speaker === 'agent' ? 'AI Agent' : 'Customer'}: ${t.text}`)
    .join('\n');

  if (record.callDirection === 'inbound') {
    const inboundPrompt = `Analyze this inbound customer booking phone call (which may be in English, Hindi, or Hinglish) and extract:
1. Final call status ("Completed", "No Answer", "Busy", "Failed").
2. Concise 1-2 sentence English summary of what the caller requested and whether a booking was confirmed.
3. Structured booking details if the caller provided an equipment/service booking or callback request.

Caller Phone: ${record.phone}
Caller Name (if known): ${record.customerName}
Language: ${record.language}
Existing Saved Booking Tool Payload: ${record.bookingDetails ? JSON.stringify(record.bookingDetails) : 'None'}

Transcript:
${transcriptText}

Rules:
- Set bookingCaptured = true if the caller asked to book equipment/service or schedule an order/demo/callback, OR if an existing saved booking payload is already present.
- Extract customerName, equipmentItem, detailsOrQuantity, preferredDateTime, and bookingStatus ("Confirmed" if caller confirmed details, "Callback Scheduled" if they asked for a callback, "Pending Confirmation" if partial details were shared before hangup).`;

    const inboundSchema = {
      type: Type.OBJECT,
      properties: {
        status: {
          type: Type.STRING,
          enum: ['Completed', 'No Answer', 'Busy', 'Failed'],
        },
        summary: { type: Type.STRING },
        bookingCaptured: { type: Type.BOOLEAN },
        customerName: { type: Type.STRING },
        equipmentItem: { type: Type.STRING },
        detailsOrQuantity: { type: Type.STRING },
        preferredDateTime: { type: Type.STRING },
        bookingStatus: {
          type: Type.STRING,
          enum: ['Confirmed', 'Pending Confirmation', 'Callback Scheduled'],
        },
      },
      required: ['status', 'summary', 'bookingCaptured'],
    };

    const analysisStartMs = Date.now();
    try {
      const parsed = await generateGemmaJson<{
        status?: CallStatus;
        summary?: string;
        bookingCaptured?: boolean;
        customerName?: string;
        equipmentItem?: string;
        detailsOrQuantity?: string;
        preferredDateTime?: string;
        bookingStatus?: BookingStatus;
      }>({
        prompt: inboundPrompt,
        schema: inboundSchema,
        contextLabel: `inbound_analysis_${record.callSid}`,
      });
      console.log(
        `[Call Analysis] direction=inbound callSid=${record.callSid} latencyMs=${Date.now() - analysisStartMs} bookingCaptured=${Boolean(parsed.bookingCaptured || record.bookingDetails)} fallbackTriggered=false`
      );

      const summary = (parsed.summary || '').trim() || 'Inbound call completed.';
      if (record.bookingDetails) {
        // Enrich already tool-saved booking with final call summary
        recordOrUpdateInboundBooking({
          record,
          details: record.bookingDetails,
          callSummary: summary,
        });
      } else if (parsed.bookingCaptured && parsed.equipmentItem && parsed.equipmentItem.trim()) {
        // Fallback extraction if caller hung up before tool execution
        const extracted = sanitizeInboundBookingPayload({
          customerName: parsed.customerName || record.customerName,
          phone: record.phone,
          equipmentItem: parsed.equipmentItem,
          detailsQuantity: parsed.detailsOrQuantity,
          preferredDateTime: parsed.preferredDateTime,
          bookingStatus: parsed.bookingStatus || 'Pending',
          notes: summary,
        });
        if (extracted) {
          recordOrUpdateInboundBooking({
            record,
            details: extracted,
            callSummary: summary,
          });
        }
      }

      return {
        status: parsed.status && CALL_STATUSES.includes(parsed.status) ? parsed.status : 'Completed',
        summary,
        interestAnalysis: {
          interested: false,
          interestLevel: 'None',
          interests: [],
          summary,
        },
        usedFallback: false,
      };
    } catch (err) {
      const fallbackSummary = record.bookingDetails
        ? `Inbound booking (${record.bookingDetails.bookingStatus}): ${record.bookingDetails.equipmentItem} for ${record.bookingDetails.customerName}${record.bookingDetails.preferredDateTime ? ` on ${record.bookingDetails.preferredDateTime}` : ''}.`
        : `Inbound call completed (${record.transcript.length} turns).`;
      console.warn(
        `[Inbound Call Analysis] Fallback used for callSid=${record.callSid}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      return {
        status: record.status === 'Calling' ? 'Completed' : record.status,
        summary: fallbackSummary,
        interestAnalysis: {
          interested: false,
          interestLevel: 'None',
          interests: [],
          summary: fallbackSummary,
        },
        usedFallback: true,
      };
    }
  }

  const prompt = `Analyze this entire outbound sales, admission counselling, or support phone conversation (which may be in English, Hindi, or Hinglish) and extract:
1. Final call status.
2. Concise 1-2 sentence English summary (mention student/customer interest, recommended courses or items, and next steps if discussed).
3. Whether the customer/student expressed genuine interest in any equipment/products/machines OR academic courses/programs, and if so, categorize every specific item or course they showed interest in.

Customer / Student: ${record.customerName} (${record.company || 'N/A'})
Language: ${record.language}
Telephony Status: ${record.status}

Transcript:
${transcriptText}

Rules:
- status must be one of: "Completed", "No Answer", "Busy", "Failed".
- Set interested = true if the customer/student showed genuine interest — including asking for pricing, fees, brochure, cutoff, scholarship, demo, counselling, admission details, purchase, WhatsApp/email details, callback, OR agreeing/saying yes ("haan", "chahiye", "details bhejo", "interested hoon", "send info") to courses/programs or equipment/products discussed during the call.
- If the caller explicitly declined, said not interested, wrong number, or only said busy without interest, set interested = false, interestLevel = "None", and interests = [].
- IMPORTANT: Whenever interested = true, ALWAYS return at least one item in "interests". Look at BOTH what the caller asked for AND what specific course/program or equipment/product the AI Agent discussed that the caller expressed interest in.
- Group each item under a clean, consistent Title Case category (for example, for university admissions: "Engineering & Technology", "Management & Commerce", "Computer Applications", "Medical & Pharmacy", "Design & Arts", "Law", "Nursing & Paramedical", "Applied Sciences"; or for equipment: "Cardio Equipment", "Strength Equipment", "Free Weights", "Heavy Machinery", "Construction Equipment", "Medical Equipment", "Kitchen Equipment", "Solar & Power", "Agricultural Machinery", "Audio & Lighting", "Power Tools", "IT & Networking", "CCTV & Security").
- Put the exact specific course or equipment name(s) in "equipment" (e.g. "B.Tech Computer Science, B.Tech AI", "MBA Finance", "Commercial Treadmill").
- Put brief requirement details (12th stream, preferred intake, quantity, budget, timeline) in "notes" if mentioned, otherwise empty string.
- Set interestLevel to "High" (ready to apply/buy / wants brochure, fee structure, quote, or demo / shared requirements), "Medium" (curious / wants details or callback), "Low" (mild interest / future consideration), or "None" (not interested).`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      status: {
        type: Type.STRING,
        enum: ['Completed', 'No Answer', 'Busy', 'Failed'],
      },
      summary: { type: Type.STRING },
      interested: { type: Type.BOOLEAN },
      interestLevel: {
        type: Type.STRING,
        enum: ['High', 'Medium', 'Low', 'None'],
      },
      interests: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING },
            equipment: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
          required: ['category', 'equipment'],
        },
      },
    },
    required: ['status', 'summary', 'interested', 'interestLevel', 'interests'],
  };

  const analysisStartMs = Date.now();
  try {
    const parsed = await generateGemmaJson<{
      status?: CallStatus;
      summary?: string;
      interested?: boolean;
      interestLevel?: string;
      interests?: Array<{ category?: string; equipment?: string; notes?: string }>;
    }>({
      prompt,
      schema: responseSchema,
      contextLabel: `outbound_analysis_${record.callSid}`,
    });

    const summary = (parsed.summary || '').trim() || 'Call completed.';
    const interestAnalysis = sanitizeCallInterestAnalysis({
      interested: parsed.interested,
      interestLevel: parsed.interestLevel,
      interests: parsed.interests,
      summary,
    });

    console.log(
      `[Call Analysis] direction=outbound callSid=${record.callSid} latencyMs=${Date.now() - analysisStartMs} interested=${interestAnalysis.interested} level=${interestAnalysis.interestLevel} categories=${interestAnalysis.interests.map((i) => `${i.category}:${i.equipment}`).join('; ') || 'none'} fallbackTriggered=false`
    );

    return {
      status: parsed.status && CALL_STATUSES.includes(parsed.status) ? parsed.status : 'Completed',
      summary,
      interestAnalysis,
      usedFallback: false,
    };
  } catch (err) {
    console.warn(
      `[Call Analysis] direction=outbound callSid=${record.callSid} latencyMs=${Date.now() - analysisStartMs} fallbackTriggered=true reason=${JSON.stringify(
        err instanceof Error ? err.message : String(err)
      )}`
    );

    const customerTurns = record.transcript
      .filter((t) => t.speaker === 'customer' && t.text.trim().length > 0)
      .map((t) => t.text.trim());
    const lastCustomerSnippet =
      customerTurns.length > 0
        ? ` Caller shared: "${customerTurns.slice(-2).join(' / ').slice(0, 180)}".`
        : '';
    const summary = `Call completed with ${record.customerName || 'Caller'} (${record.transcript.length} turns).${lastCustomerSnippet}`;
    return {
      status: record.status === 'Calling' ? 'Completed' : record.status,
      summary,
      interestAnalysis: {
        interested: false,
        interestLevel: 'None',
        interests: [],
        summary,
      },
      usedFallback: true,
    };
  }
}

/**
 * Analyzes completed primary-sheet call summaries in a single fast Gemini batch call
 * so previously completed calls (or calls finalized before a server restart) automatically
 * populate the "Interested Customers" Google Sheet tab and dashboard percentages.
 */
async function backfillInterestedFromPrimarySheet(params: {
  spreadsheetId: string;
  primarySheetTab: string;
  accessToken: string;
  existingInterestedRecords: Awaited<ReturnType<typeof fetchInterestedSheetAnalytics>>['records'];
}): Promise<number> {
  if (!getGemmaRuntimeConfig().llmConfigured || !params.primarySheetTab) return 0;

  let livePrimary;
  try {
    livePrimary = await syncLiveGoogleSheet(
      params.spreadsheetId,
      params.primarySheetTab,
      params.accessToken
    );
  } catch {
    return 0;
  }

  const candidates = selectBackfillablePrimarySheetCustomers(
    livePrimary.customers,
    livePrimary.columnMap,
    params.existingInterestedRecords
  ).slice(0, 30);

  if (candidates.length === 0) return 0;

  let totalSyncedCount = 0;
  const BATCH_SIZE = 10;

  for (let offset = 0; offset < candidates.length; offset += BATCH_SIZE) {
    const batch = candidates.slice(offset, offset + BATCH_SIZE);
    const batchIdx = Math.floor(offset / BATCH_SIZE) + 1;
    const customerPayload = batch.map((entry) => ({
      rowNumber: entry.customer.rowNumber,
      customerName: entry.customer.name || 'Unnamed Customer',
      company: entry.customer.company || '',
      summary: entry.summary,
    }));

    const batchStartMs = Date.now();
    try {
      const backfillPrompt = `Analyze these completed outbound call summaries (English, Hindi, or Hinglish) and extract structured equipment interests ONLY for customers who expressed genuine interest in buying, pricing, quotes, demos, details, or specific equipment/products.

Customers:
${JSON.stringify(customerPayload, null, 2)}

Rules:
- Return one entry per customer rowNumber from the input list.
- Set interested = true ONLY if the call summary indicates genuine customer interest in equipment/products/services.
- Whenever interested = true, return at least one item in "interests" with a clean Title Case "category" (e.g., "Cardio Equipment", "Strength Equipment", "Heavy Machinery", "Solar & Power", "Medical Equipment", "Kitchen Equipment", "Construction Equipment", "CCTV & Security", etc.) and specific "equipment" name(s).
- If the customer declined, was not interested, busy, or no product interest is mentioned, set interested = false, interestLevel = "None", and interests = [].`;

      const backfillSchema = {
        type: Type.OBJECT,
        properties: {
          results: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                rowNumber: { type: Type.INTEGER },
                interested: { type: Type.BOOLEAN },
                interestLevel: {
                  type: Type.STRING,
                  enum: ['High', 'Medium', 'Low', 'None'],
                },
                interests: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      category: { type: Type.STRING },
                      equipment: { type: Type.STRING },
                      notes: { type: Type.STRING },
                    },
                    required: ['category', 'equipment'],
                  },
                },
              },
              required: ['rowNumber', 'interested', 'interestLevel', 'interests'],
            },
          },
        },
        required: ['results'],
      };

      const parsed = await generateGemmaJson<{
        results?: Array<{
          rowNumber?: number;
          interested?: boolean;
          interestLevel?: string;
          interests?: Array<{ category?: string; equipment?: string; notes?: string }>;
        }>;
      }>({
        prompt: backfillPrompt,
        schema: backfillSchema,
        contextLabel: `backfill_batch_${batchIdx}`,
      });

      const byRow = new Map<number, (typeof batch)[number]>();
      for (const entry of batch) {
        byRow.set(entry.customer.rowNumber, entry);
      }

      let batchSynced = 0;
      for (const item of parsed.results ?? []) {
        const rowNum = Number(item.rowNumber);
        const entry = byRow.get(rowNum);
        if (!entry) continue;
        const { customer, summary, lastCalled } = entry;

        const analysis = sanitizeCallInterestAnalysis({
          interested: item.interested,
          interestLevel: item.interestLevel,
          interests: item.interests,
          summary,
        });

        if (!analysis.interested || analysis.interests.length === 0) continue;

        await upsertInterestedCustomerInSheet({
          spreadsheetId: params.spreadsheetId,
          accessToken: params.accessToken,
          customerName: customer.name || 'Unnamed Customer',
          phone: customer.normalizedPhone || customer.phone,
          email: customer.email || '',
          company: customer.company || '',
          location: customer.location || '',
          callSid: `sheet_row_${customer.rowNumber}`,
          sourceRowNumber: customer.rowNumber,
          timestamp: lastCalled || formatIstTimestamp(),
          analysis,
        });
        batchSynced += 1;
      }

      totalSyncedCount += batchSynced;
      console.log(
        `[Interested Sheet Backfill] batch=${batchIdx} size=${batch.length} synced=${batchSynced} latencyMs=${Date.now() - batchStartMs} tab="${params.primarySheetTab}"`
      );
    } catch (err) {
      console.warn(
        `[Interested Sheet Backfill] batch=${batchIdx} skipped gracefully (latencyMs=${Date.now() - batchStartMs}): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  return totalSyncedCount;
}

/**
 * Flushes any finalized-but-unsynced call records belonging to this user & spreadsheet
 * into the "Interested Customers" Google Sheet tab (re-analyzing any record whose initial
 * analysis failed or hit a fallback). Isolated per-record so a single transient error
 * never blocks other records or breaks the analytics sync endpoint.
 */
async function flushUnsyncedCallRecordsToSheet(params: {
  ownerSub: string;
  spreadsheetId: string;
  accessToken: string;
}): Promise<number> {
  let syncedCount = 0;
  for (const rec of callRecords.values()) {
    if (
      rec.ownerSub !== params.ownerSub ||
      rec.spreadsheetId !== params.spreadsheetId ||
      rec.transcript.length === 0 ||
      rec.interestedSheetSynced
    ) {
      continue;
    }

    try {
      if (rec.finalizingPromise) {
        await rec.finalizingPromise;
      }
      if (!rec.terminal || rec.interestedSheetSynced) {
        continue;
      }

      if (!rec.interestAnalysis || rec.summaryFallback) {
        const analysisRes = await summarizeCallTranscript(rec);
        rec.interestAnalysis = analysisRes.interestAnalysis;
        rec.summary = analysisRes.summary || rec.summary;
        rec.summaryFallback = Boolean(analysisRes.usedFallback);
      }

      if (rec.interestAnalysis?.interested && rec.interestAnalysis.interests.length > 0) {
        await upsertInterestedCustomerInSheet({
          spreadsheetId: params.spreadsheetId,
          accessToken: params.accessToken,
          customerName: rec.customerName,
          phone: rec.phone,
          email: rec.email,
          company: rec.company,
          location: rec.location,
          callSid: rec.callSid,
          sourceRowNumber: rec.rowNumber,
          timestamp: rec.endedAt || formatIstTimestamp(),
          analysis: rec.interestAnalysis,
        });
        rec.interestedSheetSynced = true;
        syncedCount += 1;
      }
    } catch (flushErr) {
      console.warn(
        `[Interested Sheet] Flush deferred for callSid=${rec.callSid}: ${
          flushErr instanceof Error ? flushErr.message : String(flushErr)
        }`
      );
    }
  }
  return syncedCount;
}

function toPublicHistoryEntry(rec: InternalCallRecord): CallHistoryEntry {
  return {
    callSid: rec.callSid,
    callDirection: rec.callDirection || 'outbound',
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
    interestedSheetSynced: rec.interestedSheetSynced,
    interestAnalysis: rec.interestAnalysis,
    bookingDetails: rec.bookingDetails ?? null,
    bookingSheetSynced: rec.bookingSheetSynced,
    error: rec.error,
  };
}

async function finalizeCallRecord(rec: InternalCallRecord, finalStatus?: CallStatus): Promise<void> {
  if (rec.finalizingPromise) {
    await rec.finalizingPromise;
    return;
  }
  if (rec.terminal && rec.summary && rec.interestAnalysis !== null && !rec.summaryFallback) {
    return;
  }

  const run = (async () => {
    try {
      if (finalStatus) {
        rec.status = finalStatus;
      } else if (rec.status === 'Calling') {
        rec.status = rec.transcript.length > 0 ? 'Completed' : 'No Answer';
      }
      rec.endedAt = rec.endedAt || formatIstTimestamp();
      if (rec.durationSeconds <= 0) {
        rec.durationSeconds = Math.max(0, Math.round((Date.now() - rec.startedAtMs) / 1000));
      }

      if (rec.spreadsheetId && rec.sheetTab && rec.rowNumber > 0) {
        const rowKey = makeRowKey(rec.spreadsheetId, rec.sheetTab, rec.rowNumber);
        if (activeCallBySheetRow.get(rowKey) === rec.callSid) {
          activeCallBySheetRow.delete(rowKey);
        }
      }

      const result = await summarizeCallTranscript(rec);
      rec.status = result.status;
      rec.summary = result.summary;
      rec.interestAnalysis = result.interestAnalysis;
      rec.summaryFallback = Boolean(result.usedFallback);

      if (rec.callDirection === 'inbound') {
        // Persist inbound call & any captured booking durably even when no browser dashboard is open
        const storedBooking = inboundBookingsById.get(`booking_${rec.callSid}`);
        if (storedBooking && rec.summary) {
          storedBooking.summary = rec.summary;
        }
        saveInboundStore();

        if (
          storedBooking &&
          rec.googleAccessToken &&
          rec.spreadsheetId &&
          !storedBooking.syncedSpreadsheetIds.includes(rec.spreadsheetId)
        ) {
          try {
            await upsertBookingsInSheet({
              spreadsheetId: rec.spreadsheetId,
              accessToken: rec.googleAccessToken,
              bookings: [storedBooking],
            });
            rec.bookingSheetSynced = true;
          } catch (sheetErr) {
            console.warn(
              `[Bookings Sheet] Auto-write on call end deferred for ${rec.callSid}: ${
                sheetErr instanceof Error ? sheetErr.message : String(sheetErr)
              }`
            );
          }
        }
      } else if (
        // Automatically create/update the "Interested Customers" Google Sheet immediately on outbound call end
        rec.interestAnalysis.interested &&
        rec.interestAnalysis.interests.length > 0 &&
        rec.googleAccessToken &&
        rec.spreadsheetId &&
        !rec.interestedSheetSynced
      ) {
        try {
          await upsertInterestedCustomerInSheet({
            spreadsheetId: rec.spreadsheetId,
            accessToken: rec.googleAccessToken,
            customerName: rec.customerName,
            phone: rec.phone,
            email: rec.email,
            company: rec.company,
            location: rec.location,
            callSid: rec.callSid,
            sourceRowNumber: rec.rowNumber,
            timestamp: rec.endedAt || formatIstTimestamp(),
            analysis: rec.interestAnalysis,
          });
          rec.interestedSheetSynced = true;
        } catch (sheetErr) {
          console.warn(
            `[Interested Sheet] Auto-write on call end deferred for ${rec.callSid}: ${
              sheetErr instanceof Error ? sheetErr.message : String(sheetErr)
            }`
          );
        }
      }

      // Mark terminal ONLY after analysis & sheet sync attempt finish so polling clients
      // never exit early with empty summary / null interestAnalysis.
      rec.terminal = true;
      if (rec.callDirection === 'inbound') {
        saveInboundStore();
      }

      // Automatic Post-Call WhatsApp Follow-Up (if enabled and server gateway configured)
      if (!rec.whatsappAutoSent) {
        const autoTrigger = resolvePostCallWhatsAppTrigger({
          config: whatsappAutoConfig,
          status: rec.status,
          interested: Boolean(rec.interestAnalysis?.interested),
          booking: rec.bookingDetails,
          summary: rec.summary,
          customerName: rec.customerName,
          phone: rec.phone,
          company: rec.company,
          extraFields: rec.extraFields,
        });
        if (autoTrigger.shouldSend && autoTrigger.trigger && getWhatsAppGatewayStatus().configured) {
          rec.whatsappAutoSent = true;
          try {
            const waResult = await sendWhatsAppMessage({
              toPhone: rec.phone,
              text: autoTrigger.messageText,
              customerName: rec.customerName,
              templateName: whatsappAutoConfig.useApprovedTemplate
                ? whatsappAutoConfig.templateName
                : undefined,
              templateLanguageCode: whatsappAutoConfig.templateLanguageCode,
              templateParameters: whatsappAutoConfig.useApprovedTemplate
                ? [rec.customerName || 'Customer', rec.summary || 'Admission enquiry']
                : undefined,
            });
            recordWhatsAppLog({
              id: `wa_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
              timestamp: formatIstTimestamp(),
              customerName: rec.customerName || 'Caller',
              phone: rec.phone,
              trigger: autoTrigger.trigger,
              provider: waResult.provider,
              status: waResult.ok ? 'sent' : 'failed',
              messageText: autoTrigger.messageText,
              providerMessageId: waResult.providerMessageId,
              error: waResult.error,
              callSid: rec.callSid,
            });
            const waEventPayload = {
              callSid: rec.callSid,
              trigger: autoTrigger.trigger,
              ok: waResult.ok,
              at: new Date().toISOString(),
            };
            if (rec.callDirection === 'inbound') {
              broadcastAllOwnersEvent('whatsapp_updated', waEventPayload);
            } else {
              broadcastOwnerEvent(rec.ownerSub, 'whatsapp_updated', waEventPayload);
            }
          } catch (waErr) {
            console.warn(
              `[WhatsApp Post-Call] Auto-send failed for ${rec.callSid}: ${
                waErr instanceof Error ? waErr.message : String(waErr)
              }`
            );
          }
        }
      }

      // Push instant real-time update to open dashboard tabs
      const finalizedPayload = {
        callSid: rec.callSid,
        callDirection: rec.callDirection,
        spreadsheetId: rec.spreadsheetId,
        status: rec.status,
        interested: Boolean(rec.interestAnalysis?.interested),
        interestedSheetSynced: rec.interestedSheetSynced,
        bookingCaptured: Boolean(rec.bookingDetails),
        bookingSheetSynced: rec.bookingSheetSynced,
        categories: (rec.interestAnalysis?.interests || []).map((i) => i.category),
        at: new Date().toISOString(),
      };
      if (rec.callDirection === 'inbound') {
        broadcastAllOwnersEvent('call_finalized', finalizedPayload);
      } else {
        broadcastOwnerEvent(rec.ownerSub, 'call_finalized', finalizedPayload);
      }
    } finally {
      // Never retain OAuth tokens in memory after call finalization
      rec.googleAccessToken = undefined;
      rec.finalizingPromise = null;
    }
  })();

  rec.finalizingPromise = run;
  await run;
}

async function pollExotelCallStatus(rec: InternalCallRecord): Promise<void> {
  if (rec.finalizingPromise) {
    await rec.finalizingPromise;
    return;
  }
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
      // If the Exotel Voicebot media stream is still closing/flushing final transcript turns,
      // avoid finalizing prematurely unless the call has exceeded 3.5 minutes.
      if (rec.streamActive && Date.now() - rec.startedAtMs < 210_000) {
        return;
      }
      await finalizeCallRecord(rec, mapped);
    }
  } catch {
    // non-fatal poll failure
  }
}


function buildInboundBookingSystemInstruction(params: {
  language: ConversationLanguage;
  inboundPrompt: string;
  callerPhone: string;
}): string {
  const basePrompt =
    params.inboundPrompt.trim() || getDefaultInboundPromptForLanguage(params.language);
  return (
    `${basePrompt}\n\n` +
    `CALL MODE: INBOUND CUSTOMER BOOKING CALL.\n` +
    `Caller Phone Number (captured automatically): ${params.callerPhone || 'Unknown'}.\n` +
    `Default language: ${params.language}. Automatically match the caller's spoken language (Hindi, Hinglish, or English) naturally.\n` +
    `BOOKING COLLECTION CHECKLIST (ask politely, one or two questions at a time):\n` +
    `1. Customer Name\n` +
    `2. Equipment or Service they want to book\n` +
    `3. Quantity, specific model, or requirement details\n` +
    `4. Preferred Date & Time\n\n` +
    `TOOL RULE (MANDATORY):\n` +
    `- Once you have the details and the customer confirms them, IMMEDIATELY call the "save_inbound_booking" tool.\n` +
    `- After "save_inbound_booking" succeeds, clearly confirm the booked item, quantity/details, and preferred date & time in the customer's language.\n` +
    `- Once the customer confirms they do not need anything else (or says thanks/bye), speak a brief polite goodbye and immediately call "end_call".\n\n` +
    buildCallTerminationInstruction(params.language)
  );
}

function buildInboundGreetingInstruction(params: {
  language: ConversationLanguage;
  inboundGreeting?: string;
}): string {
  const greetingText = (
    params.inboundGreeting?.trim() || getDefaultInboundGreetingForLanguage(params.language)
  ).slice(0, 500);
  return `An inbound customer call just connected to our booking line. Greet the caller warmly right now using this opening greeting (adapted naturally in voice): "${greetingText}" Then wait for the caller to respond.`;
}

async function startServer() {
  loadInboundStore();
  loadWhatsAppStore();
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
    const gemmaCfg = getGemmaRuntimeConfig();
    const waGateway = getWhatsAppGatewayStatus();
    res.json({
      status: 'ok',
      geminiConfigured: gemmaCfg.voiceConfigured,
      aiEngine: {
        llmProvider: gemmaCfg.provider,
        analysisModel: gemmaCfg.analysisModel,
        voiceModel: gemmaCfg.voiceModel,
        sttModel: gemmaCfg.sttModel,
        ttsModel: gemmaCfg.ttsModel,
        voicePipeline: gemmaCfg.provider === 'hosted-gemini' ? 'STT -> Gemini -> TTS' : 'STT -> Gemma 4 -> TTS',
        configured: gemmaCfg.voiceConfigured,
      },
      autoDisconnect: true,
      inactivityTimeoutMs: CALL_INACTIVITY_TIMEOUT_MS,
      exotel: getExotelConfigStatus(Boolean(verifiedUser), req),
      whatsapp: waGateway,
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
                : ` No Exotel Voicebot WebSocket connections received by this server yet — make sure Exotel App ID ${exotelCfg.appId} has a Voicebot Applet pointing to ${resolvedWsUrl || 'wss://<your-domain>/exotel/media-stream'} followed by a Hangup Applet in Next.`;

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
      res.status(status).json({
        error: message,
        ...(status === 401 ? { requiresRetryAuth: true } : {}),
      });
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
      res.status(code).json({
        error: message,
        ...(code === 401 ? { requiresRetryAuth: true } : {}),
      });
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
        requiresRetryAuth: true,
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
        ? systemPrompt.trim().slice(0, 12000)
        : getDefaultPromptForLanguage(safeLang);

    const verifiedStudentName = resolveVerifiedStudentName(verifiedCustomer.name);
    const webhookToken = crypto.randomBytes(24).toString('hex');
    const safeCustomName = sanitizeExotelCustomFieldValue(verifiedStudentName, 60);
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
        CustomField: `row=${verifiedCustomer.rowNumber}|customerId=${sanitizeExotelCustomFieldValue(verifiedCustomer.id, 40)}|sheetId=${sanitizeExotelCustomFieldValue(spreadsheetId, 60)}|name=${safeCustomName}|phone=${safeCustomPhone}|lang=${safeLang}|voice=${safeVoiceName}`,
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
              callDirection: 'outbound',
              ownerSub: verifiedUser.sub,
              webhookToken,
              spreadsheetId,
              sheetTab: liveSheet.sheetTab,
              rowNumber: verifiedCustomer.rowNumber,
              customerName: verifiedStudentName || 'Unnamed Customer',
              phone: verifiedCustomer.normalizedPhone,
              email: verifiedCustomer.email || '',
              company: verifiedCustomer.company || '',
              location: verifiedCustomer.location || '',
              extraFields: verifiedCustomer.extraFields,
              language: safeLang,
              voiceName: safeVoiceName,
              systemPrompt: resolvedPrompt,
              subdomain,
              exotelAuthHeader: authCandidate.header,
              googleAccessToken: accessToken,
              status: 'Calling',
              startedAt: formatIstTimestamp(new Date(nowMs)),
              endedAt: null,
              durationSeconds: 0,
              summary: '',
              transcript: [],
              sheetSynced: false,
              interestedSheetSynced: false,
              interestAnalysis: null,
              bookingDetails: null,
              bookingSheetSynced: false,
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
      callDirection: 'outbound',
      ownerSub: verifiedUser.sub,
      webhookToken,
      spreadsheetId,
      sheetTab: liveSheet.sheetTab,
      rowNumber: verifiedCustomer.rowNumber,
      customerName: verifiedStudentName || 'Unnamed Customer',
      phone: verifiedCustomer.normalizedPhone,
      email: verifiedCustomer.email || '',
      company: verifiedCustomer.company || '',
      location: verifiedCustomer.location || '',
      extraFields: verifiedCustomer.extraFields,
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
      interestedSheetSynced: false,
      interestAnalysis: {
        interested: false,
        interestLevel: 'None',
        interests: [],
        summary: lastErrorMessage,
      },
      bookingDetails: null,
      bookingSheetSynced: false,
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
        requiresRetryAuth: true,
      });
      return;
    }

    if (!getGemmaRuntimeConfig().voiceConfigured) {
      res.status(503).json({
        error: 'Gemma 4 voice engine (GEMINI_API_KEY or GEMMA_API_URL + STT/TTS) is not configured on the server.',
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
        ? systemPrompt.trim().slice(0, 12000)
        : getDefaultPromptForLanguage(safeLang);

    const verifiedStudentName = resolveVerifiedStudentName(verifiedCustomer.name);
    const nowMs = Date.now();
    const callSid = `demo_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const ticket = crypto.randomBytes(24).toString('hex');

    const record: InternalCallRecord = {
      callSid,
      callDirection: 'outbound',
      ownerSub: verifiedUser.sub,
      webhookToken: crypto.randomBytes(24).toString('hex'),
      spreadsheetId,
      sheetTab: liveSheet.sheetTab,
      rowNumber: verifiedCustomer.rowNumber,
      customerName: verifiedStudentName || 'Unnamed Customer',
      phone: verifiedCustomer.normalizedPhone,
      email: verifiedCustomer.email || '',
      company: verifiedCustomer.company || '',
      location: verifiedCustomer.location || '',
      extraFields: verifiedCustomer.extraFields,
      language: safeLang,
      voiceName: safeVoiceName,
      systemPrompt: resolvedPrompt,
      subdomain: 'voice-demo',
      googleAccessToken: accessToken,
      status: 'Calling',
      startedAt: formatIstTimestamp(new Date(nowMs)),
      endedAt: null,
      durationSeconds: 0,
      summary: '',
      transcript: [],
      sheetSynced: false,
      interestedSheetSynced: false,
      interestAnalysis: null,
      bookingDetails: null,
      bookingSheetSynced: false,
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

  // Live Interactive Browser Inbound Booking Demo (no spreadsheet required; auto-syncs Bookings tab if linked)
  app.post('/api/calls/inbound-demo', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!accessToken || !verifiedUser) {
      res.status(401).json({
        error: 'Google sign-in is required to test Inbound Booking Demo.',
        requiresRetryAuth: true,
      });
      return;
    }

    if (!getGemmaRuntimeConfig().voiceConfigured) {
      res.status(503).json({
        error: 'Gemma 4 voice engine (GEMINI_API_KEY or GEMMA_API_URL + STT/TTS) is not configured on the server.',
      });
      return;
    }

    const {
      callerPhone = '+919820012345',
      callerName = 'Inbound Caller',
      language = inboundAgentConfig.language,
      voiceName = inboundAgentConfig.voiceName,
      inboundGreeting,
      inboundPrompt,
      spreadsheetId: rawSpreadsheetId = '',
    } = req.body ?? {};

    const safeLang: ConversationLanguage =
      language === 'Hindi' || language === 'English' || language === 'Hinglish'
        ? language
        : inboundAgentConfig.language;
    const safeVoiceName =
      typeof voiceName === 'string' &&
      (ALLOWED_VOICE_NAMES as readonly string[]).includes(voiceName)
        ? voiceName
        : inboundAgentConfig.voiceName;
    const resolvedGreeting =
      typeof inboundGreeting === 'string' && inboundGreeting.trim()
        ? inboundGreeting.trim().slice(0, 600)
        : inboundAgentConfig.inboundGreeting || getDefaultInboundGreetingForLanguage(safeLang);
    const resolvedPrompt =
      typeof inboundPrompt === 'string' && inboundPrompt.trim()
        ? inboundPrompt.trim().slice(0, 4000)
        : inboundAgentConfig.inboundPrompt || getDefaultInboundPromptForLanguage(safeLang);

    const parsedPhone = normalizeIndianPhone(String(callerPhone || '+919820012345'));
    const resolvedPhone = parsedPhone.valid
      ? parsedPhone.normalized
      : String(callerPhone || '+919820012345').trim().slice(0, 24) || '+919820012345';
    const resolvedName = String(callerName || 'Inbound Caller').trim().slice(0, 80) || 'Inbound Caller';
    const spreadsheetId = rawSpreadsheetId ? extractSpreadsheetId(String(rawSpreadsheetId)) || '' : '';

    const nowMs = Date.now();
    const callSid = `inbound_demo_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const ticket = crypto.randomBytes(24).toString('hex');

    const record: InternalCallRecord = {
      callSid,
      callDirection: 'inbound',
      ownerSub: verifiedUser.sub,
      webhookToken: crypto.randomBytes(24).toString('hex'),
      spreadsheetId,
      sheetTab: BOOKINGS_SHEET_TAB_NAME,
      rowNumber: 0,
      customerName: resolvedName,
      phone: resolvedPhone,
      email: '',
      company: '',
      location: '',
      language: safeLang,
      voiceName: safeVoiceName,
      systemPrompt: resolvedPrompt,
      inboundGreeting: resolvedGreeting,
      subdomain: 'voice-demo',
      googleAccessToken: accessToken,
      status: 'Calling',
      startedAt: formatIstTimestamp(new Date(nowMs)),
      endedAt: null,
      durationSeconds: 0,
      summary: '',
      transcript: [],
      sheetSynced: false,
      interestedSheetSynced: false,
      interestAnalysis: null,
      bookingDetails: null,
      bookingSheetSynced: false,
      error: null,
      terminal: false,
      streamConnected: false,
      startedAtMs: nowMs,
      lastPolledExotelAt: nowMs,
    };

    storeCallRecord(record);
    saveInboundStore();

    for (const [k, v] of pendingVoiceDemoTickets.entries()) {
      if (v.expiresAt <= nowMs) pendingVoiceDemoTickets.delete(k);
    }
    pendingVoiceDemoTickets.set(ticket, { callSid, expiresAt: nowMs + 90_000 });

    console.log(
      `[Inbound Demo] Created session CallSid=${callSid} CallerPhone=${resolvedPhone} Lang=${safeLang}`
    );

    res.json({
      callSid,
      ticket,
      status: 'Calling',
      historyEntry: toPublicHistoryEntry(record),
    });
  });

  // Read & persist server-side Inbound Greeting & Booking Instructions (used automatically on direct ExoPhone calls)
  app.get('/api/config/inbound', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to read inbound configuration.' });
      return;
    }
    res.json({ config: inboundAgentConfig });
  });

  app.post('/api/config/inbound', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to update inbound configuration.' });
      return;
    }

    const { language, voiceName, inboundGreeting, inboundPrompt } = req.body ?? {};
    const safeLang: ConversationLanguage =
      language === 'Hindi' || language === 'English' || language === 'Hinglish'
        ? language
        : inboundAgentConfig.language;
    const safeVoice =
      typeof voiceName === 'string' &&
      (ALLOWED_VOICE_NAMES as readonly string[]).includes(voiceName)
        ? voiceName
        : inboundAgentConfig.voiceName;

    inboundAgentConfig = {
      language: safeLang,
      voiceName: safeVoice,
      inboundGreeting:
        typeof inboundGreeting === 'string' && inboundGreeting.trim()
          ? inboundGreeting.trim().slice(0, 600)
          : getDefaultInboundGreetingForLanguage(safeLang),
      inboundPrompt:
        typeof inboundPrompt === 'string' && inboundPrompt.trim()
          ? inboundPrompt.trim().slice(0, 4000)
          : getDefaultInboundPromptForLanguage(safeLang),
      updatedAt: new Date().toISOString(),
    };
    saveInboundStore();
    res.json({ saved: true, config: inboundAgentConfig });
  });

  // WhatsApp Gateway Status, Auto-Messaging Rules & Delivery Logs
  app.get('/api/whatsapp/status', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to view WhatsApp automation status.' });
      return;
    }
    res.json(buildWhatsAppStatusSnapshot());
  });

  app.post('/api/whatsapp/config', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to save WhatsApp settings.' });
      return;
    }

    const body = (req.body ?? {}) as Partial<WhatsAppAutomationConfig>;
    whatsappAutoConfig = {
      autoSendAfterCall: Boolean(body.autoSendAfterCall ?? whatsappAutoConfig.autoSendAfterCall),
      sendOnCompleted: body.sendOnCompleted ?? whatsappAutoConfig.sendOnCompleted,
      sendOnMissed: body.sendOnMissed ?? whatsappAutoConfig.sendOnMissed,
      sendOnInterested: body.sendOnInterested ?? whatsappAutoConfig.sendOnInterested,
      sendOnInboundBooking: body.sendOnInboundBooking ?? whatsappAutoConfig.sendOnInboundBooking,
      respectDndColumn: body.respectDndColumn ?? whatsappAutoConfig.respectDndColumn,
      delayBetweenMessagesMs:
        typeof body.delayBetweenMessagesMs === 'number' && Number.isFinite(body.delayBetweenMessagesMs)
          ? Math.max(300, Math.min(10000, Math.round(body.delayBetweenMessagesMs)))
          : whatsappAutoConfig.delayBetweenMessagesMs,
      useApprovedTemplate: Boolean(body.useApprovedTemplate ?? whatsappAutoConfig.useApprovedTemplate),
      templateName:
        typeof body.templateName === 'string'
          ? body.templateName.trim().slice(0, 120)
          : whatsappAutoConfig.templateName,
      templateLanguageCode:
        typeof body.templateLanguageCode === 'string' && body.templateLanguageCode.trim()
          ? body.templateLanguageCode.trim().slice(0, 16)
          : whatsappAutoConfig.templateLanguageCode,
      bulkTemplateText:
        typeof body.bulkTemplateText === 'string' && body.bulkTemplateText.trim()
          ? body.bulkTemplateText.trim().slice(0, 2000)
          : whatsappAutoConfig.bulkTemplateText,
      completedCallTemplate:
        typeof body.completedCallTemplate === 'string' && body.completedCallTemplate.trim()
          ? body.completedCallTemplate.trim().slice(0, 2000)
          : whatsappAutoConfig.completedCallTemplate,
      missedCallTemplate:
        typeof body.missedCallTemplate === 'string' && body.missedCallTemplate.trim()
          ? body.missedCallTemplate.trim().slice(0, 2000)
          : whatsappAutoConfig.missedCallTemplate,
      bookingConfirmTemplate:
        typeof body.bookingConfirmTemplate === 'string' && body.bookingConfirmTemplate.trim()
          ? body.bookingConfirmTemplate.trim().slice(0, 2000)
          : whatsappAutoConfig.bookingConfirmTemplate,
      updatedAt: new Date().toISOString(),
    };
    saveWhatsAppStore();
    res.json({ saved: true, ...buildWhatsAppStatusSnapshot() });
  });

  app.post('/api/whatsapp/draft', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to generate WhatsApp templates.' });
      return;
    }

    const { goal, language, triggerType } = (req.body ?? {}) as {
      goal?: string;
      language?: ConversationLanguage;
      triggerType?: 'bulk' | 'completed' | 'missed' | 'booking';
    };
    const safeLang: ConversationLanguage =
      language === 'Hindi' || language === 'English' || language === 'Hinglish'
        ? language
        : 'Hinglish';
    const safeGoal = String(goal || 'Parul University admission counselling brochure and callback follow-up').trim().slice(0, 400);

    try {
      const drafted = await generateGemmaJson<{ message: string }>({
        prompt: `Write a crisp, warm, natural WhatsApp message in ${safeLang} for this goal: "${safeGoal}" (scenario: ${triggerType || 'bulk'}).
Rules:
- Keep it concise (2-4 short sentences, ideal for WhatsApp, no excessive emojis or spammy formatting).
- Include the placeholder {name} to personalize for the student/customer.
- If helpful for the scenario, you may use {course} (for course interest) or {summary} (for call summary) or {bookingId} / {dateTime} (for bookings).
- Never invent fake fee numbers or guarantees.
Return JSON: {"message": "..."}`,
        schema: {
          type: Type.OBJECT,
          properties: {
            message: { type: Type.STRING },
          },
          required: ['message'],
        },
        contextLabel: 'whatsapp_template_draft',
      });
      res.json({ message: String(drafted.message || '').trim() });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Could not draft WhatsApp message.',
      });
    }
  });

  app.post('/api/whatsapp/send', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to send WhatsApp messages.' });
      return;
    }

    const {
      phone,
      customerName,
      messageText,
      trigger = 'bulk-campaign',
      manualDispatch = false,
      templateName,
      templateLanguageCode,
    } = (req.body ?? {}) as {
      phone?: string;
      customerName?: string;
      messageText?: string;
      trigger?: WhatsAppTriggerSource;
      manualDispatch?: boolean;
      templateName?: string;
      templateLanguageCode?: string;
    };

    const digits = normalizeWhatsAppDigits(String(phone || ''));
    if (!digits) {
      res.status(400).json({ error: 'Valid phone number is required for WhatsApp delivery.' });
      return;
    }
    const safeText = String(messageText || '').trim().slice(0, 2000);
    if (!safeText) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }
    const safeName = String(customerName || 'Customer').trim().slice(0, 120);

    if (manualDispatch) {
      const logEntry: WhatsAppLogEntry = {
        id: `wa_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        timestamp: formatIstTimestamp(),
        customerName: safeName,
        phone: `+${digits}`,
        trigger,
        provider: 'wa-me',
        status: 'manual-link',
        messageText: safeText,
        providerMessageId: null,
        error: null,
      };
      recordWhatsAppLog(logEntry);
      broadcastOwnerEvent(verifiedUser.sub, 'whatsapp_updated', {
        id: logEntry.id,
        at: new Date().toISOString(),
      });
      res.json({ ok: true, entry: logEntry, snapshot: buildWhatsAppStatusSnapshot() });
      return;
    }

    const result = await sendWhatsAppMessage({
      toPhone: digits,
      text: safeText,
      customerName: safeName,
      templateName: typeof templateName === 'string' ? templateName.trim() : undefined,
      templateLanguageCode:
        typeof templateLanguageCode === 'string' ? templateLanguageCode.trim() : undefined,
      templateParameters: templateName ? [safeName] : undefined,
    });

    const logEntry: WhatsAppLogEntry = {
      id: `wa_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      timestamp: formatIstTimestamp(),
      customerName: safeName,
      phone: `+${digits}`,
      trigger,
      provider: result.provider,
      status: result.ok ? 'sent' : 'failed',
      messageText: safeText,
      providerMessageId: result.providerMessageId,
      error: result.error,
    };
    recordWhatsAppLog(logEntry);
    broadcastOwnerEvent(verifiedUser.sub, 'whatsapp_updated', {
      id: logEntry.id,
      ok: result.ok,
      at: new Date().toISOString(),
    });

    res.status(result.ok ? 200 : 422).json({
      ok: result.ok,
      entry: logEntry,
      error: result.error,
      snapshot: buildWhatsAppStatusSnapshot(),
    });
  });

  app.post('/api/whatsapp/bulk-send', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to send bulk WhatsApp messages.' });
      return;
    }

    const gateway = getWhatsAppGatewayStatus();
    if (!gateway.configured) {
      res.status(400).json({
        error:
          'No automated WhatsApp Business API gateway is configured on the server. Add Meta Cloud API, Twilio WhatsApp, or Webhook credentials in Secrets, or use the Built-In wa.me Queue in the dashboard.',
      });
      return;
    }

    const {
      recipients,
      messageTemplate,
      delayMs,
      useApprovedTemplate,
      templateName,
      templateLanguageCode,
    } = (req.body ?? {}) as {
      recipients?: Array<{
        name?: string;
        phone?: string;
        company?: string;
        location?: string;
        course?: string;
        summary?: string;
        extraFields?: Record<string, string>;
      }>;
      messageTemplate?: string;
      delayMs?: number;
      useApprovedTemplate?: boolean;
      templateName?: string;
      templateLanguageCode?: string;
    };

    if (!Array.isArray(recipients) || recipients.length === 0) {
      res.status(400).json({ error: 'No recipients selected for WhatsApp broadcast.' });
      return;
    }

    const cappedRecipients = recipients.slice(0, 500);
    const templateText = String(messageTemplate || whatsappAutoConfig.bulkTemplateText).trim().slice(0, 2000);
    const safeDelayMs = Math.max(300, Math.min(10_000, Number(delayMs ?? whatsappAutoConfig.delayBetweenMessagesMs) || 1200));

    const prevController = activeWhatsappBatches.get(verifiedUser.sub);
    if (prevController) prevController.abort();
    const controller = new AbortController();
    activeWhatsappBatches.set(verifiedUser.sub, controller);

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    const seenPhones = new Set<string>();
    const createdLogs: WhatsAppLogEntry[] = [];

    try {
      for (let i = 0; i < cappedRecipients.length; i += 1) {
        if (controller.signal.aborted) break;
        const r = cappedRecipients[i];
        const digits = normalizeWhatsAppDigits(String(r.phone || ''));
        if (!digits || seenPhones.has(digits)) {
          skippedCount += 1;
          continue;
        }
        seenPhones.add(digits);

        const safeName = String(r.name || 'Customer').trim().slice(0, 120) || 'Customer';
        const personalized = renderWhatsAppMessage(templateText, {
          name: safeName,
          phone: `+${digits}`,
          company: r.company,
          location: r.location,
          course: r.course,
          summary: r.summary,
          extraFields: r.extraFields,
        });

        const sendRes = await sendWhatsAppMessage({
          toPhone: digits,
          text: personalized,
          customerName: safeName,
          templateName: useApprovedTemplate && templateName ? templateName.trim() : undefined,
          templateLanguageCode: templateLanguageCode?.trim() || 'en',
          templateParameters: useApprovedTemplate && templateName ? [safeName] : undefined,
        });

        if (sendRes.ok) sentCount += 1;
        else failedCount += 1;

        const entry: WhatsAppLogEntry = {
          id: `wa_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          timestamp: formatIstTimestamp(),
          customerName: safeName,
          phone: `+${digits}`,
          trigger: 'bulk-campaign',
          provider: sendRes.provider,
          status: sendRes.ok ? 'sent' : 'failed',
          messageText: personalized,
          providerMessageId: sendRes.providerMessageId,
          error: sendRes.error,
        };
        recordWhatsAppLog(entry);
        createdLogs.push(entry);

        if (i + 1 < cappedRecipients.length && !controller.signal.aborted) {
          await new Promise((rWait) => setTimeout(rWait, safeDelayMs));
        }
      }
    } finally {
      if (activeWhatsappBatches.get(verifiedUser.sub) === controller) {
        activeWhatsappBatches.delete(verifiedUser.sub);
      }
      broadcastOwnerEvent(verifiedUser.sub, 'whatsapp_updated', {
        sentCount,
        failedCount,
        at: new Date().toISOString(),
      });
    }

    res.json({
      aborted: controller.signal.aborted,
      sentCount,
      failedCount,
      skippedCount,
      logs: createdLogs,
      snapshot: buildWhatsAppStatusSnapshot(),
    });
  });

  app.post('/api/whatsapp/bulk-stop', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required.' });
      return;
    }
    const ctrl = activeWhatsappBatches.get(verifiedUser.sub);
    if (ctrl) {
      ctrl.abort();
      activeWhatsappBatches.delete(verifiedUser.sub);
    }
    res.json({ stopped: true });
  });

  // Fetch durable server-side inbound bookings (works even when Google Sheet is not yet connected)
  app.get('/api/bookings', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to view inbound bookings.' });
      return;
    }

    const spreadsheetIdParam =
      typeof req.query.spreadsheetId === 'string'
        ? extractSpreadsheetId(req.query.spreadsheetId) || ''
        : '';

    const bookings: InboundBookingRecord[] = Array.from(inboundBookingsById.values())
      .map(({ syncedSpreadsheetIds, ...rest }) => ({
        ...rest,
        sheetSynced: spreadsheetIdParam
          ? syncedSpreadsheetIds.includes(spreadsheetIdParam)
          : syncedSpreadsheetIds.length > 0,
      }))
      .reverse();

    const confirmedBookings = bookings.filter((b) => b.bookingStatus === 'Confirmed').length;
    const syncedToSheetCount = bookings.filter((b) => b.sheetSynced).length;
    const pendingSyncCount = bookings.filter((b) => !b.sheetSynced).length;

    res.json({
      spreadsheetId: spreadsheetIdParam || null,
      spreadsheetTitle: null,
      sheetTab: BOOKINGS_SHEET_TAB_NAME,
      sheetGid: null,
      sheetExists: false,
      bookings,
      totalInboundCalls: Math.max(getInboundCallCount(), bookings.length),
      confirmedBookings,
      syncedToSheetCount,
      pendingSyncCount,
      syncedAt: new Date().toISOString(),
    });
  });

  // Sync durable server bookings into the connected Google Spreadsheet's "Bookings" tab & merge live sheet rows
  app.post('/api/sheets/bookings/sync', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!accessToken || !verifiedUser) {
      res.status(401).json({
        error: 'Google sign-in is required to sync the Bookings Google Sheet.',
        requiresRetryAuth: true,
      });
      return;
    }

    const { spreadsheetId: rawSpreadsheetId, ensureTab = false } = req.body ?? {};
    const spreadsheetId = extractSpreadsheetId(String(rawSpreadsheetId || ''));
    if (!spreadsheetId) {
      res.status(400).json({ error: 'Valid Google Sheet URL or Spreadsheet ID is required.' });
      return;
    }

    try {
      const result = await fetchBookingsSheetSync({
        spreadsheetId,
        accessToken,
        ensureTab: Boolean(ensureTab),
      });
      if (result.syncedNewCount && result.syncedNewCount > 0) {
        broadcastAllOwnersEvent('bookings_updated', {
          spreadsheetId,
          syncedNewCount: result.syncedNewCount,
          at: new Date().toISOString(),
        });
      }
      res.json(result);
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode || 502;
      const message =
        error instanceof Error ? error.message : 'Failed to sync Bookings Google Sheet.';
      res.status(status).json({
        error: message,
        ...(status === 401 ? { requiresRetryAuth: true } : {}),
      });
    }
  });

  app.get('/api/calls/history', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required to view call history.' });
      return;
    }

    const entries = Array.from(callRecords.values())
      .filter((rec) => rec.ownerSub === verifiedUser.sub || rec.callDirection === 'inbound')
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
    if (!rec || (rec.ownerSub !== verifiedUser.sub && rec.callDirection !== 'inbound')) {
      res.status(404).json({ error: 'Call record not found.' });
      return;
    }

    if (rec.finalizingPromise) {
      await rec.finalizingPromise;
    } else {
      await pollExotelCallStatus(rec);
    }

    res.json({
      terminal: rec.terminal,
      streamConnected: rec.streamConnected,
      historyEntry: toPublicHistoryEntry(rec),
    });
  });

  // Issue a short-lived single-use ticket for real-time SSE updates (never puts Bearer tokens in URLs)
  app.post('/api/events/ticket', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!verifiedUser) {
      res.status(401).json({ error: 'Google sign-in is required for live updates.' });
      return;
    }

    const nowMs = Date.now();
    for (const [k, v] of pendingSseTickets.entries()) {
      if (v.expiresAt <= nowMs) pendingSseTickets.delete(k);
    }
    const ticket = crypto.randomBytes(24).toString('hex');
    pendingSseTickets.set(ticket, { ownerSub: verifiedUser.sub, expiresAt: nowMs + 60_000 });
    res.json({ ticket });
  });

  // Real-time Server-Sent Events stream pushing instant call finalization & interest analytics updates
  app.get('/api/events', (req, res) => {
    const ticket = String(req.query.ticket || '').trim();
    const ticketData = ticket ? pendingSseTickets.get(ticket) : undefined;
    if (!ticketData || ticketData.expiresAt <= Date.now()) {
      if (ticket) pendingSseTickets.delete(ticket);
      res.status(401).json({ error: 'Invalid or expired live-stream ticket.' });
      return;
    }
    pendingSseTickets.delete(ticket);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const ownerSub = ticketData.ownerSub;
    let clientSet = sseClientsByOwner.get(ownerSub);
    if (!clientSet) {
      clientSet = new Set();
      sseClientsByOwner.set(ownerSub, clientSet);
    }
    clientSet.add(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      clientSet?.delete(res);
      if (clientSet && clientSet.size === 0) {
        sseClientsByOwner.delete(ownerSub);
      }
    });
  });

  // Fetch live Interested Customers Google Sheet rows, flush any pending completed calls,
  // optionally analyze past completed primary-sheet summaries, and compute percentage analytics
  app.post('/api/sheets/interested/sync', async (req, res) => {
    const accessToken = extractBearerToken(req);
    if (!accessToken) {
      res.status(401).json({
        error: 'Google sign-in is required to read your Interested Customers sheet.',
        requiresRetryAuth: true,
      });
      return;
    }

    const {
      spreadsheetId: rawSpreadsheetId,
      primarySheetTab,
      totalCustomersInSheet,
      analyzePastCalls = false,
    } = req.body ?? {};
    const spreadsheetId = extractSpreadsheetId(String(rawSpreadsheetId || ''));
    if (!spreadsheetId) {
      res.status(400).json({ error: 'Google Sheet URL or Spreadsheet ID is required.' });
      return;
    }

    const cleanPrimaryTab =
      typeof primarySheetTab === 'string' ? primarySheetTab.replace(/[\r\n]/g, '').trim() : '';

    try {
      const verifiedUser = await verifyGoogleAccessToken(accessToken);
      if (verifiedUser) {
        await flushUnsyncedCallRecordsToSheet({
          ownerSub: verifiedUser.sub,
          spreadsheetId,
          accessToken,
        });
      }

      let result = await fetchInterestedSheetAnalytics({
        spreadsheetId,
        accessToken,
        totalCustomersInSheet:
          typeof totalCustomersInSheet === 'number' && Number.isFinite(totalCustomersInSheet)
            ? totalCustomersInSheet
            : undefined,
      });

      // Automatically backfill from completed primary-sheet call summaries when explicitly requested
      // OR when the Interested Customers sheet currently has 0 rows and a primary tab is linked.
      if (cleanPrimaryTab && (Boolean(analyzePastCalls) || result.records.length === 0)) {
        const backfilled = await backfillInterestedFromPrimarySheet({
          spreadsheetId,
          primarySheetTab: cleanPrimaryTab,
          accessToken,
          existingInterestedRecords: result.records,
        });
        if (backfilled > 0) {
          result = await fetchInterestedSheetAnalytics({
            spreadsheetId,
            accessToken,
            totalCustomersInSheet:
              typeof totalCustomersInSheet === 'number' && Number.isFinite(totalCustomersInSheet)
                ? totalCustomersInSheet
                : undefined,
          });
          if (verifiedUser) {
            broadcastOwnerEvent(verifiedUser.sub, 'interest_updated', {
              spreadsheetId,
              backfilled,
              at: new Date().toISOString(),
            });
          }
        }
      }

      res.json(result);
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode || 502;
      const message =
        error instanceof Error ? error.message : 'Failed to sync Interested Customers sheet.';
      res.status(status).json({
        error: message,
        ...(status === 401 ? { requiresRetryAuth: true } : {}),
      });
    }
  });

  // Record a finalized call's extracted interests into the Interested Customers Google Sheet (guaranteed post-call sync)
  app.post('/api/sheets/interested/record', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!accessToken || !verifiedUser) {
      res.status(401).json({
        error: 'Google sign-in is required to update the Interested Customers sheet.',
        requiresRetryAuth: true,
      });
      return;
    }

    const { callSid, totalCustomersInSheet } = req.body ?? {};
    if (!callSid || typeof callSid !== 'string') {
      res.status(400).json({ error: 'callSid is required.' });
      return;
    }

    const rec = callRecords.get(callSid);
    if (!rec || rec.ownerSub !== verifiedUser.sub) {
      res.status(404).json({ error: 'Call record not found.' });
      return;
    }

    try {
      if (rec.finalizingPromise) {
        await rec.finalizingPromise;
      }

      if (!rec.interestAnalysis || rec.summaryFallback) {
        rec.googleAccessToken = accessToken;
        if (!rec.terminal) {
          await finalizeCallRecord(rec);
        } else {
          const analysisRes = await summarizeCallTranscript(rec);
          rec.interestAnalysis = analysisRes.interestAnalysis;
          rec.summary = analysisRes.summary || rec.summary;
          rec.summaryFallback = Boolean(analysisRes.usedFallback);
          rec.googleAccessToken = undefined;
        }
      }

      let writeSummary = {
        sheetTab: INTERESTED_SHEET_TAB_NAME,
        sheetGid: null as number | null,
        inserted: 0,
        updated: 0,
      };
      if (
        rec.interestAnalysis?.interested &&
        rec.interestAnalysis.interests.length > 0 &&
        !rec.interestedSheetSynced
      ) {
        writeSummary = await upsertInterestedCustomerInSheet({
          spreadsheetId: rec.spreadsheetId,
          accessToken,
          customerName: rec.customerName,
          phone: rec.phone,
          email: rec.email,
          company: rec.company,
          location: rec.location,
          callSid: rec.callSid,
          sourceRowNumber: rec.rowNumber,
          timestamp: rec.endedAt || formatIstTimestamp(),
          analysis: rec.interestAnalysis,
        });
        rec.interestedSheetSynced = true;
      }

      const analyticsResult = await fetchInterestedSheetAnalytics({
        spreadsheetId: rec.spreadsheetId,
        accessToken,
        totalCustomersInSheet:
          typeof totalCustomersInSheet === 'number' && Number.isFinite(totalCustomersInSheet)
            ? totalCustomersInSheet
            : undefined,
      });

      broadcastOwnerEvent(verifiedUser.sub, 'interest_updated', {
        callSid: rec.callSid,
        spreadsheetId: rec.spreadsheetId,
        at: new Date().toISOString(),
      });

      res.json({
        recorded: Boolean(rec.interestedSheetSynced),
        ...writeSummary,
        historyEntry: toPublicHistoryEntry(rec),
        interestedSheet: analyticsResult,
      });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode || 502;
      const message =
        error instanceof Error ? error.message : 'Failed to update Interested Customers sheet.';
      res.status(status).json({
        error: message,
        ...(status === 401 ? { requiresRetryAuth: true } : {}),
      });
    }
  });

  // Ensure the Interested Customers tab exists & sync any unsynced interested calls + past primary-sheet summaries
  app.post('/api/sheets/interested/ensure', async (req, res) => {
    const accessToken = extractBearerToken(req);
    const verifiedUser = accessToken ? await verifyGoogleAccessToken(accessToken) : null;
    if (!accessToken || !verifiedUser) {
      res.status(401).json({
        error: 'Google sign-in is required to create or sync the Interested Customers sheet.',
        requiresRetryAuth: true,
      });
      return;
    }

    const { spreadsheetId: rawSpreadsheetId, primarySheetTab, totalCustomersInSheet } = req.body ?? {};
    const spreadsheetId = extractSpreadsheetId(String(rawSpreadsheetId || ''));
    if (!spreadsheetId) {
      res.status(400).json({ error: 'Valid Google Sheet URL or Spreadsheet ID is required.' });
      return;
    }

    const cleanPrimaryTab =
      typeof primarySheetTab === 'string' ? primarySheetTab.replace(/[\r\n]/g, '').trim() : '';

    try {
      await ensureInterestedSheetTab(spreadsheetId, accessToken);

      let syncedCount = await flushUnsyncedCallRecordsToSheet({
        ownerSub: verifiedUser.sub,
        spreadsheetId,
        accessToken,
      });

      let interestedSheet = await fetchInterestedSheetAnalytics({
        spreadsheetId,
        accessToken,
        totalCustomersInSheet:
          typeof totalCustomersInSheet === 'number' && Number.isFinite(totalCustomersInSheet)
            ? totalCustomersInSheet
            : undefined,
      });

      if (cleanPrimaryTab) {
        const backfilled = await backfillInterestedFromPrimarySheet({
          spreadsheetId,
          primarySheetTab: cleanPrimaryTab,
          accessToken,
          existingInterestedRecords: interestedSheet.records,
        });
        if (backfilled > 0) {
          syncedCount += backfilled;
          interestedSheet = await fetchInterestedSheetAnalytics({
            spreadsheetId,
            accessToken,
            totalCustomersInSheet:
              typeof totalCustomersInSheet === 'number' && Number.isFinite(totalCustomersInSheet)
                ? totalCustomersInSheet
                : undefined,
          });
        }
      }

      broadcastOwnerEvent(verifiedUser.sub, 'interest_updated', {
        spreadsheetId,
        syncedCount,
        at: new Date().toISOString(),
      });

      res.json({
        syncedCallsCount: syncedCount,
        interestedSheet,
      });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode || 502;
      const message =
        error instanceof Error ? error.message : 'Failed to initialize Interested Customers sheet.';
      res.status(status).json({
        error: message,
        ...(status === 401 ? { requiresRetryAuth: true } : {}),
      });
    }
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
      const wasTerminal = rec.terminal;
      await finalizeCallRecord(rec, mapped);
      if (!wasTerminal) {
        console.log(
          `[Exotel Lifecycle] call_ended callSid=${callSid} source=exotel_webhook status=${rec.status} durationSeconds=${rec.durationSeconds} turns=${rec.transcript.length}`
        );
        recordVoicebotEvent(
          'call_ended',
          `callSid=${callSid} status=${rec.status} duration=${rec.durationSeconds}s (webhook)`
        );
      }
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

  // Exotel Voicebot Applet (8kHz/16kHz PCM16) <-> STT -> Gemma 4 -> TTS (Hindi / English / Hinglish)
  exotelWss.on('connection', (exotelWs: WebSocket, request: http.IncomingMessage) => {
    const reqUrl = new URL(request?.url || '/exotel/media-stream', 'http://localhost');
    let liveSession: GemmaVoiceSession | null = null;
    let connectingLive = false;
    let streamSid: string | null = null;
    let activeRecord: InternalCallRecord | null = null;
    let activeLanguage: ConversationLanguage = 'Hinglish';
    let exotelSampleRate: 8000 | 16000 | 24000 = 8000;
    let pcmChunker = new ExotelPcmChunker(8000, 200);
    let outboundSeq = 0;
    let outboundDurationMs = 0;
    let inboundFrames = 0;
    let outboundChunks = 0;
    const pendingInboundAudio: string[] = [];
    let isClosed = false;

    // Graceful call-termination & playback synchronization state
    type EndCallPhase = 'active' | 'awaiting_goodbye_turn' | 'waiting_playback_completion' | 'closing';
    let endCallPhase: EndCallPhase = 'active';
    let endCallReason = '';
    let endCallDetectedAtMs = 0;
    let playbackDrainEndMs = 0;
    let lastActivityAtMs = Date.now();
    let agentAudioSentInCurrentTurn = false;
    let lastTurnSentAgentAudioAtMs = 0;
    let customerAudioActivityFrames = 0;
    let customerSpeechTurns = 0;
    let latestCustomerText = '';
    let latestAgentText = '';
    let currentTurnCustomerText = '';
    let currentTurnAgentText = '';
    let conversationEndLogged = false;
    let goodbyeAudioCompletedLogged = false;
    let wsCloseInitiated = false;
    let customerExplicitHangupRequested = false;

    let playbackFallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let goodbyeSafetyTimer: ReturnType<typeof setTimeout> | null = null;
    let markCloseCushionTimer: ReturnType<typeof setTimeout> | null = null;
    let forceTerminateTimer: ReturnType<typeof setTimeout> | null = null;
    let hangupFallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTerminationTimers = () => {
      if (playbackFallbackTimer) {
        clearTimeout(playbackFallbackTimer);
        playbackFallbackTimer = null;
      }
      if (goodbyeSafetyTimer) {
        clearTimeout(goodbyeSafetyTimer);
        goodbyeSafetyTimer = null;
      }
      if (markCloseCushionTimer) {
        clearTimeout(markCloseCushionTimer);
        markCloseCushionTimer = null;
      }
      if (forceTerminateTimer) {
        clearTimeout(forceTerminateTimer);
        forceTerminateTimer = null;
      }
      if (hangupFallbackTimer) {
        clearTimeout(hangupFallbackTimer);
        hangupFallbackTimer = null;
      }
    };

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

    const logConversationEnd = (reason: string, source: string) => {
      if (conversationEndLogged) return;
      conversationEndLogged = true;
      endCallReason = reason;
      endCallDetectedAtMs = Date.now();
      const sidLabel = activeRecord?.callSid || 'unknown';
      console.log(
        `[Exotel Lifecycle] conversation_end callSid=${sidLabel} source=${source} reason=${reason} language=${activeLanguage}`
      );
      recordVoicebotEvent(
        'conversation_end',
        `callSid=${sidLabel} source=${source} reason=${reason}`
      );
    };

    const closeExotelSocketCleanly = (reason: string) => {
      if (wsCloseInitiated || isClosed) return;
      wsCloseInitiated = true;
      endCallPhase = 'closing';
      clearTerminationTimers();
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
      if (exotelWs.readyState === WebSocket.OPEN || exotelWs.readyState === WebSocket.CONNECTING) {
        try {
          exotelWs.close(1000, reason.slice(0, 100) || 'Conversation completed');
          // Ensure reverse proxies (e.g. Render) never stall waiting for a remote close handshake
          forceTerminateTimer = setTimeout(() => {
            if (exotelWs.readyState !== WebSocket.CLOSED) {
              try {
                exotelWs.terminate();
              } catch {
                // ignore
              }
            }
            void cleanup(`server_close_forced_${reason}`);
          }, 1500);
        } catch {
          void cleanup(`server_close_error_${reason}`);
        }
      } else {
        void cleanup(`server_close_${reason}`);
      }
    };

    const onGoodbyeAudioCompleted = (source: 'exotel_mark' | 'playback_timer' | 'safety_timeout') => {
      if (goodbyeAudioCompletedLogged || isClosed) return;
      goodbyeAudioCompletedLogged = true;
      clearTerminationTimers();
      const waitedMs = endCallDetectedAtMs > 0 ? Math.max(0, Date.now() - endCallDetectedAtMs) : 0;
      const sidLabel = activeRecord?.callSid || 'unknown';
      console.log(
        `[Exotel Lifecycle] goodbye_audio_completed callSid=${sidLabel} source=${source} reason=${endCallReason || 'completed'} waitedMs=${waitedMs}`
      );
      recordVoicebotEvent(
        'goodbye_audio_completed',
        `callSid=${sidLabel} source=${source} waited=${waitedMs}ms`
      );
      // Closing the AgentStream WebSocket cleanly exits the Voicebot applet and advances Exotel Flow to Hangup
      closeExotelSocketCleanly(endCallReason || 'conversation_completed');
    };

    const sendExotelMarkEvent = (markName: string) => {
      if (exotelWs.readyState !== WebSocket.OPEN) return;
      outboundSeq += 1;
      try {
        exotelWs.send(
          JSON.stringify({
            event: 'mark',
            sequence_number: String(outboundSeq),
            stream_sid: streamSid || activeRecord?.callSid || 'stream',
            mark: { name: markName },
          })
        );
      } catch {
        // fallback timer will still close cleanly
      }
    };

    const beginWaitingForGoodbyePlayback = (reason: string) => {
      if (
        endCallPhase === 'waiting_playback_completion' ||
        endCallPhase === 'closing' ||
        isClosed
      ) {
        return;
      }
      endCallPhase = 'waiting_playback_completion';
      if (!endCallReason) endCallReason = reason;
      if (goodbyeSafetyTimer) {
        clearTimeout(goodbyeSafetyTimer);
        goodbyeSafetyTimer = null;
      }

      // Flush any trailing buffered closing PCM audio before marking playback end
      const tail = pcmChunker.flush();
      if (tail) {
        sendExotelAudioChunk(tail);
      }

      // Ask Exotel AgentStream to notify us when all queued closing audio finishes playing
      sendExotelMarkEvent(GOODBYE_MARK_NAME);

      const waitMs = computeGoodbyePlaybackWaitMs({
        playbackDrainEndMs,
        nowMs: Date.now(),
      });
      console.log(
        `[Exotel Lifecycle] Waiting for closing audio playback (mark=${GOODBYE_MARK_NAME}, fallbackWaitMs=${waitMs})`
      );
      playbackFallbackTimer = setTimeout(() => {
        onGoodbyeAudioCompleted('playback_timer');
      }, waitMs);
    };

    // Configurable inactivity timeout fallback (tracks real speech/turn activity, not silent PSTN frames)
    const inactivityCheckTimer = setInterval(() => {
      if (isClosed || !activeRecord || endCallPhase !== 'active') return;
      const nowMs = Date.now();
      const effectiveLastActivity = Math.max(lastActivityAtMs, playbackDrainEndMs);
      if (nowMs - effectiveLastActivity < CALL_INACTIVITY_TIMEOUT_MS) return;

      logConversationEnd('inactivity_timeout', 'inactivity_timer');
      if (liveSession) {
        endCallPhase = 'awaiting_goodbye_turn';
        agentAudioSentInCurrentTurn = false;
        currentTurnAgentText = '';
        try {
          liveSession.requestInactivityClosing(buildInactivityClosingInstruction(activeLanguage));
        } catch {
          onGoodbyeAudioCompleted('safety_timeout');
          return;
        }
        // Hard safety cutoff in case TTS/Gemma does not complete cleanly
        goodbyeSafetyTimer = setTimeout(() => {
          if (agentAudioSentInCurrentTurn) {
            beginWaitingForGoodbyePlayback('inactivity_timeout');
          } else {
            onGoodbyeAudioCompleted('safety_timeout');
          }
        }, 8_000);
      } else {
        onGoodbyeAudioCompleted('safety_timeout');
      }
    }, 2_000);

    const appendTurn = (speaker: 'agent' | 'customer', text: string, exactFragment = false) => {
      if (!activeRecord) return;
      appendTranscriptTurn(activeRecord, speaker, text, { exactFragment });
    };

    const sendExotelAudioChunk = (pcmChunk: Uint8Array) => {
      if (exotelWs.readyState !== WebSocket.OPEN || pcmChunk.byteLength === 0) return;
      outboundSeq += 1;
      outboundChunks += 1;
      const nowMs = Date.now();
      const chunkMs = Math.round((pcmChunk.byteLength / (exotelSampleRate * 2)) * 1000);
      outboundDurationMs += chunkMs;
      playbackDrainEndMs = Math.max(nowMs, playbackDrainEndMs) + chunkMs;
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

    const forwardExotelMediaToGemma = (payloadB64: string) => {
      if (!liveSession || !payloadB64 || endCallPhase !== 'active') {
        return;
      }
      const pcmIn = Buffer.from(payloadB64, 'base64');
      if (pcmIn.byteLength < 2) return;
      // Track real caller voice activity (ignore silent PSTN frames for inactivity timeout)
      if (computePcm16Rms(pcmIn) >= VOICE_ACTIVITY_RMS_THRESHOLD) {
        const nowMs = Date.now();
        lastActivityAtMs = nowMs;
        if (nowMs >= playbackDrainEndMs - 200) {
          customerAudioActivityFrames += 1;
        }
      }
      const pcm16k = resamplePcm16(pcmIn, exotelSampleRate, 16000);
      if (pcm16k.byteLength < 2) return;
      liveSession.pushAudio16k(pcm16k);
    };

    const cleanup = async (reason?: string) => {
      if (isClosed) return;
      isClosed = true;
      endCallPhase = 'closing';
      clearInterval(pingTimer);
      clearInterval(inactivityCheckTimer);
      clearTerminationTimers();
      pendingInboundAudio.length = 0;
      pcmChunker.clear();

      const sidLabel = activeRecord?.callSid || 'unknown';
      const closeDetail = `${reason || 'ended'} (inFrames=${inboundFrames}, outChunks=${outboundChunks})`;
      recordVoicebotEvent('websocket_closed', `callSid=${sidLabel} ${closeDetail}`);
      console.log(`[Exotel Lifecycle] websocket_closed callSid=${sidLabel} ${closeDetail}`);

      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
      if (activeRecord) {
        activeRecord.streamActive = false;
      }
      if (activeRecord && !activeRecord.terminal) {
        const finalStatus: CallStatus =
          activeRecord.transcript.length > 0 || outboundChunks > 0 ? 'Completed' : 'No Answer';
        await finalizeCallRecord(activeRecord, finalStatus);
        console.log(
          `[Exotel Lifecycle] call_ended callSid=${activeRecord.callSid} status=${activeRecord.status} reason=${endCallReason || reason || 'ended'} durationSeconds=${activeRecord.durationSeconds} turns=${activeRecord.transcript.length}`
        );
        recordVoicebotEvent(
          'call_ended',
          `callSid=${activeRecord.callSid} status=${activeRecord.status} duration=${activeRecord.durationSeconds}s turns=${activeRecord.transcript.length}`
        );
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

        if (eventType === 'mark') {
          const markName = String(msg.mark?.name || msg.name || '').trim();
          if (
            markName === GOODBYE_MARK_NAME &&
            endCallPhase === 'waiting_playback_completion' &&
            !goodbyeAudioCompletedLogged
          ) {
            if (playbackFallbackTimer) {
              clearTimeout(playbackFallbackTimer);
              playbackFallbackTimer = null;
            }
            // Brief 250ms telephony DAC flush cushion after Exotel confirms playback completion
            markCloseCushionTimer = setTimeout(() => {
              onGoodbyeAudioCompleted('exotel_mark');
            }, 250);
          }
          return;
        }

        if (eventType === 'clear') {
          if (endCallPhase !== 'waiting_playback_completion' && endCallPhase !== 'closing') {
            pcmChunker.clear();
            playbackDrainEndMs = Date.now();
          }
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
          lastActivityAtMs = Date.now();

          const parsedCustom = parseExotelCustomField(startMeta.customRaw);
          const normFrom = startMeta.from ? normalizeIndianPhone(startMeta.from).normalized : '';
          const normTo = startMeta.to ? normalizeIndianPhone(startMeta.to).normalized : '';
          const exoDigits = getExotelCallerId().replace(/\D/g, '').slice(-10);
          const toDigits = String(startMeta.to || '').replace(/\D/g, '').slice(-10);
          const fromDigits = String(startMeta.from || '').replace(/\D/g, '').slice(-10);
          const matchesConfiguredExoPhone = Boolean(
            exoDigits && (toDigits === exoDigits || fromDigits === exoDigits)
          );

          const isLocalOutboundCandidate = (
            r: InternalCallRecord | undefined
          ): r is InternalCallRecord =>
            Boolean(r && !r.terminal && r.subdomain !== 'voice-demo' && r.callDirection !== 'inbound');
          const isUnattachedOutboundCandidate = (
            r: InternalCallRecord | undefined
          ): r is InternalCallRecord => Boolean(isLocalOutboundCandidate(r) && !r.streamConnected);

          // Match an existing active outbound call strictly by CallSid, custom row+phone, or customer phone number
          // (never hijack an unrelated outbound call when an inbound customer dials our ExoPhone directly!)
          let matchedOutbound: InternalCallRecord | null = null;
          if (startMeta.callSid && isLocalOutboundCandidate(callRecords.get(startMeta.callSid))) {
            matchedOutbound = callRecords.get(startMeta.callSid)!;
          } else if (parsedCustom.rowNumber && parsedCustom.phone) {
            matchedOutbound =
              Array.from(callRecords.values()).find(
                (r) =>
                  isUnattachedOutboundCandidate(r) &&
                  r.rowNumber === parsedCustom.rowNumber &&
                  r.phone === parsedCustom.phone
              ) ?? null;
          } else if (normFrom || normTo) {
            const nowMs = Date.now();
            matchedOutbound =
              Array.from(callRecords.values())
                .filter(
                  (r) =>
                    isUnattachedOutboundCandidate(r) &&
                    nowMs - r.startedAtMs <= 3 * 60_000 &&
                    ((normFrom && r.phone === normFrom && fromDigits !== exoDigits) ||
                      (normTo && r.phone === normTo && toDigits !== exoDigits))
                )
                .sort((a, b) => b.startedAtMs - a.startedAtMs)[0] ?? null;
          }

          let modeDetection = detectExotelCallMode({
            customRaw: startMeta.customRaw,
            customParams: startMeta.customParams,
            from: startMeta.from,
            to: startMeta.to,
            hasMatchedOutboundRecord: Boolean(matchedOutbound),
          });

          // Only fall back to most-recent unattached outbound call when outbound metadata was explicitly present
          if (!matchedOutbound && modeDetection.hasOutboundMetadata) {
            const nowMs = Date.now();
            matchedOutbound =
              Array.from(callRecords.values())
                .filter((r) => isUnattachedOutboundCandidate(r) && nowMs - r.startedAtMs <= 180_000)
                .sort((a, b) => b.startedAtMs - a.startedAtMs)[0] ?? null;
          }

          let matched: InternalCallRecord | null = matchedOutbound;

          // Cross-server / restart resilience & Direct Inbound Call handling:
          // Verify Exotel legitimacy via account_sid, Exotel REST API CallSid lookup, or configured ExoPhone match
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

            if (accountSidMatches || apiCheck.valid || matchesConfiguredExoPhone) {
              const combinedCustomRaw = apiCheck.customField || startMeta.customRaw;
              modeDetection = detectExotelCallMode({
                customRaw: combinedCustomRaw,
                customParams: startMeta.customParams,
                from: apiCheck.from || startMeta.from,
                to: apiCheck.to || startMeta.to,
                hasMatchedOutboundRecord: false,
              });
              const apiCustom = modeDetection.parsedCustom;
              const nowMs = Date.now();
              const attachedSid = startMeta.callSid || `exo_${modeDetection.mode}_${nowMs}`;
              const rawCallerPhone =
                modeDetection.mode === 'inbound'
                  ? apiCheck.from || startMeta.from || modeDetection.callerPhone || 'Unknown Caller'
                  : apiCustom.phone || normFrom || normTo || startMeta.from || 'Unknown';
              const parsedCaller = normalizeIndianPhone(rawCallerPhone);
              const resolvedPhone = parsedCaller.valid
                ? parsedCaller.normalized
                : rawCallerPhone.trim() || 'Unknown Caller';

              const isInboundCall = modeDetection.mode === 'inbound';
              const resolvedLang: ConversationLanguage = isInboundCall
                ? inboundAgentConfig.language
                : apiCustom.language || parsedCustom.language || 'Hinglish';
              const resolvedVoice = isInboundCall
                ? inboundAgentConfig.voiceName
                : apiCustom.voiceName &&
                    (ALLOWED_VOICE_NAMES as readonly string[]).includes(apiCustom.voiceName)
                  ? apiCustom.voiceName
                  : parsedCustom.voiceName &&
                      (ALLOWED_VOICE_NAMES as readonly string[]).includes(parsedCustom.voiceName)
                    ? parsedCustom.voiceName
                    : 'Kore';

              const attachedRecord: InternalCallRecord = {
                callSid: attachedSid,
                callDirection: isInboundCall ? 'inbound' : 'outbound',
                ownerSub: isInboundCall ? 'inbound-exotel' : 'exotel-stream',
                webhookToken: crypto.randomBytes(24).toString('hex'),
                spreadsheetId: apiCustom.sheetId || '',
                sheetTab: isInboundCall ? BOOKINGS_SHEET_TAB_NAME : '',
                rowNumber: isInboundCall ? 0 : apiCustom.rowNumber || parsedCustom.rowNumber || 0,
                customerName: isInboundCall
                  ? 'Inbound Caller'
                  : resolveVerifiedStudentName(apiCustom.name || parsedCustom.name) || 'Unnamed Customer',
                phone: resolvedPhone,
                email: '',
                company: '',
                location: '',
                language: resolvedLang,
                voiceName: resolvedVoice,
                systemPrompt: isInboundCall
                  ? inboundAgentConfig.inboundPrompt
                  : getDefaultPromptForLanguage(resolvedLang),
                inboundGreeting: isInboundCall ? inboundAgentConfig.inboundGreeting : undefined,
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
                interestedSheetSynced: false,
                interestAnalysis: null,
                bookingDetails: null,
                bookingSheetSynced: false,
                error: null,
                terminal: false,
                streamConnected: true,
                startedAtMs: nowMs,
                lastPolledExotelAt: nowMs,
              };
              matched = attachedRecord;
              storeCallRecord(attachedRecord);
              if (isInboundCall) {
                saveInboundStore();
                broadcastAllOwnersEvent('inbound_call_started', {
                  callSid: attachedSid,
                  phone: resolvedPhone,
                  startedAt: attachedRecord.startedAt,
                  at: new Date().toISOString(),
                });
              }
              const verifiedBy = accountSidMatches
                ? 'account_sid'
                : apiCheck.valid
                  ? 'exotel_api'
                  : 'exophone_match';
              recordVoicebotEvent(
                isInboundCall ? 'inbound_call_attached' : 'ws_attached_verified',
                `Mode=${modeDetection.mode} (${modeDetection.reason}) via ${verifiedBy} CallSid=${attachedSid} Phone=${resolvedPhone} Rate=${exotelSampleRate}Hz`
              );
              console.log(
                `[Exotel Voicebot WS] Attached ${modeDetection.mode.toUpperCase()} call CallSid=${attachedSid} Phone=${resolvedPhone} Reason=${modeDetection.reason} (verifiedBy=${verifiedBy})`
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
            exotelWs.close(1008, 'No matching verified Exotel call session');
            return;
          }

          activeRecord = matched;
          activeRecord.streamConnected = true;
          activeRecord.streamActive = true;
          activeRecord.status = 'Calling';

          const isInboundCall = activeRecord.callDirection === 'inbound';
          recordVoicebotEvent(
            'ws_start',
            `Mode=${activeRecord.callDirection} CallSid=${activeRecord.callSid} StreamSid=${streamSid || 'none'} Rate=${exotelSampleRate}Hz`
          );
          console.log(
            `[Exotel Voicebot WS] Stream attached Mode=${activeRecord.callDirection.toUpperCase()} CallSid=${activeRecord.callSid} StreamSid=${streamSid || 'none'} Rate=${exotelSampleRate}Hz InactivityTimeout=${CALL_INACTIVITY_TIMEOUT_MS}ms`
          );

          const gemmaCfg = getGemmaRuntimeConfig();
          if (!gemmaCfg.voiceConfigured) {
            connectingLive = false;
            activeRecord.error = 'Gemma 4 voice engine credentials are missing on the server.';
            recordVoicebotEvent('gemma_missing_key', 'Gemma 4 STT/LLM/TTS config missing');
            exotelWs.close(1011, 'Voice AI unavailable');
            return;
          }

          const customerName =
            resolveVerifiedStudentName(activeRecord.customerName) ||
            resolveVerifiedStudentName(parsedCustom.name);
          const language: ConversationLanguage = activeRecord.language || 'Hinglish';
          activeLanguage = language;
          const voiceName = activeRecord.voiceName || 'Kore';
          const basePrompt =
            activeRecord.systemPrompt ||
            (isInboundCall
              ? getDefaultInboundPromptForLanguage(language)
              : getDefaultPromptForLanguage(language));
          const systemInstruction = isInboundCall
            ? buildInboundBookingSystemInstruction({
                language,
                inboundPrompt: basePrompt,
                callerPhone: activeRecord.phone,
              })
            : buildOutboundCounsellingSystemInstruction({
                language,
                basePrompt,
                student: {
                  name: customerName,
                  phone: activeRecord.phone,
                  email: activeRecord.email,
                  company: activeRecord.company,
                  location: activeRecord.location,
                  extraFields: activeRecord.extraFields,
                },
              });

          const liveTools: FunctionDeclaration[] = isInboundCall
            ? [SAVE_INBOUND_BOOKING_TOOL, END_CALL_TOOL]
            : [END_CALL_TOOL];

          try {
            liveSession = new GemmaVoiceSession({
              language,
              voiceName,
              systemInstruction,
              tools: liveTools,
              callbacks: {
                isPlaybackActive: () => Date.now() < playbackDrainEndMs - 100,
                onSpeechActivity: () => {
                  const nowMs = Date.now();
                  lastActivityAtMs = nowMs;
                  if (nowMs >= playbackDrainEndMs - 200) {
                    customerAudioActivityFrames += 1;
                  }
                },
                onCustomerTranscript: (rawChunk) => {
                  if (!rawChunk.trim()) return;
                  lastActivityAtMs = Date.now();
                  appendTurn('customer', rawChunk, false);
                  currentTurnCustomerText = rawChunk.trim();
                  latestCustomerText = currentTurnCustomerText;
                  customerSpeechTurns += 1;
                  customerAudioActivityFrames = 0;
                  if (currentTurnAgentText) {
                    currentTurnAgentText = '';
                  }
                  if (
                    endCallPhase === 'active' &&
                    !customerExplicitHangupRequested &&
                    isCustomerExplicitHangupRequest(currentTurnCustomerText)
                  ) {
                    customerExplicitHangupRequested = true;
                    const sidLabel = activeRecord?.callSid || 'unknown';
                    console.log(
                      `[Exotel Lifecycle] explicit_hangup_request_detected callSid=${sidLabel} text=${JSON.stringify(currentTurnCustomerText.slice(0, 120))}`
                    );
                    recordVoicebotEvent(
                      'explicit_hangup_detected',
                      `callSid=${sidLabel} text=${currentTurnCustomerText.slice(0, 80)}`
                    );
                    if (hangupFallbackTimer) {
                      clearTimeout(hangupFallbackTimer);
                    }
                    hangupFallbackTimer = setTimeout(() => {
                      if (
                        isClosed ||
                        endCallPhase === 'waiting_playback_completion' ||
                        endCallPhase === 'closing'
                      ) {
                        return;
                      }
                      logConversationEnd('customer_requested_hangup', 'explicit_hangup_timeout');
                      if (agentAudioSentInCurrentTurn || playbackDrainEndMs > Date.now()) {
                        beginWaitingForGoodbyePlayback('customer_requested_hangup');
                      } else {
                        onGoodbyeAudioCompleted('safety_timeout');
                      }
                    }, 9_000);
                  }
                },
                onAgentTranscriptDelta: (rawChunk) => {
                  if (!rawChunk) return;
                  appendTurn('agent', rawChunk, true);
                  currentTurnAgentText = mergeTranscriptionChunk(currentTurnAgentText, rawChunk);
                  latestAgentText = currentTurnAgentText.trim();
                },
                onInterrupted: () => {
                  if (
                    endCallPhase === 'active' &&
                    !(customerExplicitHangupRequested && agentAudioSentInCurrentTurn)
                  ) {
                    pcmChunker.clear();
                    playbackDrainEndMs = Date.now();
                    agentAudioSentInCurrentTurn = false;
                    if (exotelWs.readyState === WebSocket.OPEN && streamSid) {
                      exotelWs.send(JSON.stringify({ event: 'clear', stream_sid: streamSid }));
                    }
                  }
                },
                onAudio24kChunk: (pcm24k) => {
                  if (
                    exotelWs.readyState === WebSocket.OPEN &&
                    endCallPhase !== 'waiting_playback_completion' &&
                    endCallPhase !== 'closing'
                  ) {
                    agentAudioSentInCurrentTurn = true;
                    const pcmExotel = resamplePcm16(pcm24k, 24000, exotelSampleRate);
                    for (const chunk of pcmChunker.push(pcmExotel)) {
                      sendExotelAudioChunk(chunk);
                    }
                  }
                },
                onToolCall: (name, rawArgs) => {
                  if (name === 'save_inbound_booking' && activeRecord) {
                    try {
                      const bookingDetails = sanitizeInboundBookingPayload({
                        ...rawArgs,
                        customerName:
                          rawArgs.customer_name || rawArgs.customerName || activeRecord.customerName,
                        phone: activeRecord.phone,
                      });
                      if (!bookingDetails) {
                        return { response: { status: 'ignored', message: 'Missing required booking fields.' } };
                      }
                      const savedBooking = recordOrUpdateInboundBooking({
                        record: activeRecord,
                        details: bookingDetails,
                        callSummary:
                          typeof rawArgs.call_summary === 'string' && rawArgs.call_summary.trim()
                            ? rawArgs.call_summary.trim()
                            : undefined,
                      });
                      lastActivityAtMs = Date.now();
                      recordVoicebotEvent(
                        'inbound_booking_saved',
                        `callSid=${activeRecord.callSid} customer=${savedBooking.customerName} item=${savedBooking.equipmentItem}`
                      );
                      return {
                        response: {
                          status: 'saved',
                          booking_id: savedBooking.id,
                          customer_name: savedBooking.customerName,
                          equipment_item: savedBooking.equipmentItem,
                          details_or_quantity: savedBooking.detailsQuantity,
                          preferred_date_time: savedBooking.preferredDateTime,
                          booking_status: savedBooking.bookingStatus,
                          message:
                            'Booking has been saved successfully. Speak a clear, warm confirmation repeating the booked item and date/time in the customer’s language, and ask if they need anything else.',
                        },
                      };
                    } catch (bookingErr) {
                      console.warn(
                        `[Exotel Voicebot WS] save_inbound_booking tool error for ${activeRecord.callSid}: ${
                          bookingErr instanceof Error ? bookingErr.message : String(bookingErr)
                        }`
                      );
                      return {
                        response: {
                          status: 'retry_details',
                          message: 'Could not save booking yet. Politely re-confirm name, equipment, and date/time.',
                        },
                      };
                    }
                  }

                  if (name === 'end_call') {
                    const reason =
                      typeof rawArgs.reason === 'string' && rawArgs.reason.trim()
                        ? rawArgs.reason.trim().slice(0, 64)
                        : 'conversation_completed';
                    logConversationEnd(reason, 'tool_call');
                    if (endCallPhase === 'active') {
                      endCallPhase = 'awaiting_goodbye_turn';
                    }
                    if (agentAudioSentInCurrentTurn || currentTurnAgentText.trim().length > 0) {
                      return {
                        response: {
                          status: 'closing_after_audio',
                          message: 'Closing sentence already provided. Do not add more words.',
                        },
                      };
                    }
                    return {
                      response: {
                        status: 'speak_closing_now',
                        message: `Speak ONE short polite closing sentence in ${language} now, then stop. Do not ask any questions.`,
                      },
                    };
                  }

                  return { response: { status: 'unknown_tool' } };
                },
                onTurnComplete: ({ agentAudioSent }) => {
                  const tail = pcmChunker.flush();
                  if (
                    tail &&
                    endCallPhase !== 'waiting_playback_completion' &&
                    endCallPhase !== 'closing'
                  ) {
                    sendExotelAudioChunk(tail);
                  }

                  if (endCallPhase === 'awaiting_goodbye_turn') {
                    if (agentAudioSent || agentAudioSentInCurrentTurn) {
                      beginWaitingForGoodbyePlayback(endCallReason || 'conversation_completed');
                    } else {
                      onGoodbyeAudioCompleted('safety_timeout');
                    }
                    return;
                  }

                  if (endCallPhase === 'active') {
                    const transcriptCheck = detectConversationEndFromTranscript({
                      latestCustomerText,
                      latestAgentText,
                      totalCustomerTurns: customerSpeechTurns,
                      customerExplicitHangupRequested,
                      agentAudioSent: agentAudioSent || agentAudioSentInCurrentTurn,
                    });
                    if (transcriptCheck.shouldEnd && transcriptCheck.reason) {
                      logConversationEnd(
                        transcriptCheck.reason,
                        customerExplicitHangupRequested
                          ? 'explicit_hangup_detector'
                          : 'transcript_detector'
                      );
                      beginWaitingForGoodbyePlayback(transcriptCheck.reason);
                      return;
                    }
                    lastActivityAtMs = Math.max(Date.now(), playbackDrainEndMs);
                    if (agentAudioSent || agentAudioSentInCurrentTurn) {
                      lastTurnSentAgentAudioAtMs = Date.now();
                    }
                    agentAudioSentInCurrentTurn = false;
                    currentTurnAgentText = '';
                  }
                },
                onWarning: (warnMsg) => {
                  recordVoicebotEvent('gemma_voice_warning', warnMsg);
                  console.warn('[Exotel Voicebot WS] Audio pipeline degraded:', warnMsg);
                },
                onError: (errMsg) => {
                  recordVoicebotEvent('gemma_voice_error', errMsg);
                  console.error('[Exotel Voicebot WS] Gemma Voice error:', errMsg);
                  if (activeRecord) activeRecord.error = errMsg;
                },
              },
            });

            connectingLive = false;
            if (isClosed) {
              liveSession.close();
              liveSession = null;
              return;
            }

            recordVoicebotEvent(
              'gemma_voice_connected',
              `Gemma 4 (${gemmaCfg.voiceModel}) + STT (${gemmaCfg.sttModel}) + TTS (${gemmaCfg.ttsModel}) ready (${language}, ${voiceName})`
            );
            console.log(
              `[Exotel Voicebot WS] Gemma 4 Voice pipeline connected (${gemmaCfg.voiceModel} / ${language} / ${voiceName})`
            );

            // Flush any caller audio frames buffered while pipeline initialized
            while (pendingInboundAudio.length > 0) {
              const queued = pendingInboundAudio.shift();
              if (queued) forwardExotelMediaToGemma(queued);
            }

            const exotelFallbackGreeting = isInboundCall
              ? (activeRecord.inboundGreeting?.trim() || getDefaultInboundGreetingForLanguage(language))
              : buildOutboundFallbackGreetingText({
                  language,
                  studentName: customerName,
                  basePrompt,
                });

            liveSession.start(
              isInboundCall
                ? buildInboundGreetingInstruction({
                    language,
                    inboundGreeting: activeRecord.inboundGreeting,
                  })
                : buildOutboundGreetingPrompt({
                    language,
                    studentName: customerName,
                    basePrompt,
                  }),
              exotelFallbackGreeting
            );
          } catch (voiceErr) {
            connectingLive = false;
            const errMsg =
              voiceErr instanceof Error ? voiceErr.message : 'Failed to initialize Gemma 4 Voice pipeline';
            recordVoicebotEvent('gemma_connect_failed', errMsg);
            console.error('[Exotel Voicebot WS] Gemma connect failed:', errMsg);
            if (activeRecord) activeRecord.error = errMsg;
            if (exotelWs.readyState === WebSocket.OPEN) {
              exotelWs.close(1011, 'Gemma 4 voice initialization failed');
            }
          }
        } else if (eventType === 'media') {
          const payloadB64 = msg.media?.payload;
          if (typeof payloadB64 === 'string' && payloadB64.length > 0) {
            inboundFrames += 1;
            if (liveSession) {
              forwardExotelMediaToGemma(payloadB64);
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

  // Live Interactive Browser Voice Demo (16kHz mic PCM <-> STT -> Gemma 4 -> TTS 24kHz audio)
  voiceDemoWss.on(
    'connection',
    async (clientWs: WebSocket, _req: http.IncomingMessage, record: InternalCallRecord) => {
      let liveSession: GemmaVoiceSession | null = null;
      let isClosed = false;
      record.streamConnected = true;
      record.streamActive = true;
      record.status = 'Calling';

      // Automatic call-ending & playback synchronization state (mirrors Exotel lifecycle)
      type DemoEndPhase = 'active' | 'awaiting_goodbye_turn' | 'waiting_playback_completion' | 'closing';
      let endPhase: DemoEndPhase = 'active';
      let endReason = '';
      let endDetectedAtMs = 0;
      let playbackDrainEndMs = 0;
      let lastActivityAtMs = Date.now();
      let agentAudioSentInCurrentTurn = false;
      let lastTurnSentAgentAudioAtMs = 0;
      let customerAudioActivityFrames = 0;
      let customerSpeechTurns = 0;
      let latestCustomerText = '';
      let latestAgentText = '';
      let currentTurnCustomerText = '';
      let currentTurnAgentText = '';
      let conversationEndLogged = false;
      let goodbyeCompletedLogged = false;
      let customerExplicitHangupRequested = false;

      let playbackFallbackTimer: ReturnType<typeof setTimeout> | null = null;
      let goodbyeSafetyTimer: ReturnType<typeof setTimeout> | null = null;
      let hangupFallbackTimer: ReturnType<typeof setTimeout> | null = null;

      const clearDemoTimers = () => {
        if (playbackFallbackTimer) {
          clearTimeout(playbackFallbackTimer);
          playbackFallbackTimer = null;
        }
        if (goodbyeSafetyTimer) {
          clearTimeout(goodbyeSafetyTimer);
          goodbyeSafetyTimer = null;
        }
        if (hangupFallbackTimer) {
          clearTimeout(hangupFallbackTimer);
          hangupFallbackTimer = null;
        }
      };

      const sendJson = (payload: Record<string, unknown>) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify(payload));
        }
      };

      const logDemoConversationEnd = (reason: string, source: string) => {
        if (conversationEndLogged) return;
        conversationEndLogged = true;
        endReason = reason;
        endDetectedAtMs = Date.now();
        console.log(
          `[Voice Demo Lifecycle] conversation_end callSid=${record.callSid} source=${source} reason=${reason} language=${record.language}`
        );
      };

      const cleanupAndFinalize = async (requestedStatus?: CallStatus, closeReason?: string) => {
        if (isClosed) return;
        isClosed = true;
        endPhase = 'closing';
        clearInterval(inactivityCheckTimer);
        clearDemoTimers();
        if (liveSession) {
          try {
            liveSession.close();
          } catch {
            // ignore
          }
          liveSession = null;
        }
        record.streamActive = false;
        if (!record.terminal) {
          await finalizeCallRecord(record, requestedStatus || 'Completed');
        }
        sendJson({
          type: 'finalized',
          historyEntry: toPublicHistoryEntry(record),
        });
        console.log(
          `[Voice Demo Lifecycle] call_ended callSid=${record.callSid} status=${record.status} reason=${endReason || closeReason || 'ended'} durationSeconds=${record.durationSeconds} turns=${record.transcript.length}`
        );
        if (clientWs.readyState === WebSocket.OPEN) {
          try {
            clientWs.close(1000, (closeReason || endReason || 'Call ended').slice(0, 100));
          } catch {
            // ignore
          }
        }
      };

      const completeDemoGoodbyeAndDisconnect = async (
        source: 'client_playback_complete' | 'playback_timer' | 'safety_timeout'
      ) => {
        if (goodbyeCompletedLogged || isClosed) return;
        goodbyeCompletedLogged = true;
        clearDemoTimers();
        const waitedMs = endDetectedAtMs > 0 ? Math.max(0, Date.now() - endDetectedAtMs) : 0;
        console.log(
          `[Voice Demo Lifecycle] goodbye_audio_completed callSid=${record.callSid} source=${source} reason=${endReason || 'completed'} waitedMs=${waitedMs}`
        );
        await cleanupAndFinalize('Completed', endReason || 'conversation_completed');
      };

      const beginDemoPlaybackWait = (reason: string) => {
        if (endPhase === 'waiting_playback_completion' || endPhase === 'closing' || isClosed) return;
        endPhase = 'waiting_playback_completion';
        if (!endReason) endReason = reason;
        if (goodbyeSafetyTimer) {
          clearTimeout(goodbyeSafetyTimer);
          goodbyeSafetyTimer = null;
        }
        const waitMs = computeGoodbyePlaybackWaitMs({
          playbackDrainEndMs,
          nowMs: Date.now(),
          safetyTailMs: 1400,
        });
        sendJson({ type: 'ending', reason: endReason });
        playbackFallbackTimer = setTimeout(() => {
          void completeDemoGoodbyeAndDisconnect('playback_timer');
        }, waitMs);
      };

      const inactivityCheckTimer = setInterval(() => {
        if (isClosed || endPhase !== 'active') return;
        const nowMs = Date.now();
        const effectiveLastActivity = Math.max(lastActivityAtMs, playbackDrainEndMs);
        if (nowMs - effectiveLastActivity < CALL_INACTIVITY_TIMEOUT_MS) return;

        logDemoConversationEnd('inactivity_timeout', 'inactivity_timer');
        if (liveSession) {
          endPhase = 'awaiting_goodbye_turn';
          agentAudioSentInCurrentTurn = false;
          currentTurnAgentText = '';
          try {
            liveSession.requestInactivityClosing(buildInactivityClosingInstruction(record.language));
          } catch {
            void completeDemoGoodbyeAndDisconnect('safety_timeout');
            return;
          }
          goodbyeSafetyTimer = setTimeout(() => {
            if (agentAudioSentInCurrentTurn) {
              beginDemoPlaybackWait('inactivity_timeout');
            } else {
              void completeDemoGoodbyeAndDisconnect('safety_timeout');
            }
          }, 8_000);
        } else {
          void completeDemoGoodbyeAndDisconnect('safety_timeout');
        }
      }, 2_000);

      try {
        const gemmaCfg = getGemmaRuntimeConfig();
        if (!gemmaCfg.voiceConfigured) {
          throw new Error('Gemma 4 voice engine is not configured on the server.');
        }

        const isInboundDemo = record.callDirection === 'inbound';
        const verifiedDemoStudentName = resolveVerifiedStudentName(record.customerName);
        const systemInstruction = isInboundDemo
          ? buildInboundBookingSystemInstruction({
              language: record.language,
              inboundPrompt: record.systemPrompt,
              callerPhone: record.phone,
            })
          : buildOutboundCounsellingSystemInstruction({
              language: record.language,
              basePrompt: record.systemPrompt,
              student: {
                name: verifiedDemoStudentName,
                phone: record.phone,
                email: record.email,
                company: record.company,
                location: record.location,
                extraFields: record.extraFields,
              },
            });

        const demoTools: FunctionDeclaration[] = isInboundDemo
          ? [SAVE_INBOUND_BOOKING_TOOL, END_CALL_TOOL]
          : [END_CALL_TOOL];

        liveSession = new GemmaVoiceSession({
          language: record.language,
          voiceName: record.voiceName || 'Kore',
          systemInstruction,
          tools: demoTools,
          callbacks: {
            isPlaybackActive: () => Date.now() < playbackDrainEndMs - 100,
            onSpeechActivity: () => {
              const nowMs = Date.now();
              lastActivityAtMs = nowMs;
              if (nowMs >= playbackDrainEndMs - 200) {
                customerAudioActivityFrames += 1;
              }
            },
            onCustomerTranscript: (rawChunk) => {
              if (!rawChunk.trim()) return;
              lastActivityAtMs = Date.now();
              appendTranscriptTurn(record, 'customer', rawChunk, { exactFragment: false });
              currentTurnCustomerText = rawChunk.trim();
              latestCustomerText = currentTurnCustomerText;
              customerSpeechTurns += 1;
              customerAudioActivityFrames = 0;
              if (currentTurnAgentText) {
                currentTurnAgentText = '';
              }
              sendJson({ type: 'transcript', transcript: record.transcript });
              if (
                endPhase === 'active' &&
                !customerExplicitHangupRequested &&
                isCustomerExplicitHangupRequest(currentTurnCustomerText)
              ) {
                customerExplicitHangupRequested = true;
                if (hangupFallbackTimer) clearTimeout(hangupFallbackTimer);
                hangupFallbackTimer = setTimeout(() => {
                  if (
                    isClosed ||
                    endPhase === 'waiting_playback_completion' ||
                    endPhase === 'closing'
                  ) {
                    return;
                  }
                  logDemoConversationEnd('customer_requested_hangup', 'explicit_hangup_timeout');
                  if (agentAudioSentInCurrentTurn || playbackDrainEndMs > Date.now()) {
                    beginDemoPlaybackWait('customer_requested_hangup');
                  } else {
                    void completeDemoGoodbyeAndDisconnect('safety_timeout');
                  }
                }, 9_000);
              }
            },
            onAgentTranscriptDelta: (rawChunk) => {
              if (!rawChunk) return;
              appendTranscriptTurn(record, 'agent', rawChunk, { exactFragment: true });
              currentTurnAgentText = mergeTranscriptionChunk(currentTurnAgentText, rawChunk);
              latestAgentText = currentTurnAgentText.trim();
              sendJson({ type: 'transcript', transcript: record.transcript });
            },
            onInterrupted: () => {
              if (
                endPhase === 'active' &&
                !(customerExplicitHangupRequested && agentAudioSentInCurrentTurn)
              ) {
                playbackDrainEndMs = Date.now();
                agentAudioSentInCurrentTurn = false;
                sendJson({ type: 'interrupted' });
              }
            },
            onAudio24kChunk: (pcm24k) => {
              if (endPhase !== 'waiting_playback_completion' && endPhase !== 'closing') {
                agentAudioSentInCurrentTurn = true;
                const chunkMs = Math.round((pcm24k.byteLength / (24000 * 2)) * 1000);
                playbackDrainEndMs = Math.max(Date.now(), playbackDrainEndMs) + chunkMs;
                sendJson({ type: 'audio', data: Buffer.from(pcm24k).toString('base64') });
              }
            },
            onToolCall: (name, rawArgs) => {
              if (name === 'save_inbound_booking') {
                try {
                  const bookingDetails = sanitizeInboundBookingPayload({
                    ...rawArgs,
                    customerName:
                      rawArgs.customer_name || rawArgs.customerName || record.customerName,
                    phone: record.phone,
                  });
                  if (!bookingDetails) {
                    return { response: { status: 'ignored', message: 'Missing required booking fields.' } };
                  }
                  const savedBooking = recordOrUpdateInboundBooking({
                    record,
                    details: bookingDetails,
                    callSummary:
                      typeof rawArgs.call_summary === 'string' && rawArgs.call_summary.trim()
                        ? rawArgs.call_summary.trim()
                        : undefined,
                  });
                  lastActivityAtMs = Date.now();
                  sendJson({
                    type: 'booking_saved',
                    booking: savedBooking,
                  });
                  return {
                    response: {
                      status: 'saved',
                      booking_id: savedBooking.id,
                      customer_name: savedBooking.customerName,
                      equipment_item: savedBooking.equipmentItem,
                      details_or_quantity: savedBooking.detailsQuantity,
                      preferred_date_time: savedBooking.preferredDateTime,
                      booking_status: savedBooking.bookingStatus,
                      message:
                        'Booking has been saved successfully. Speak a clear, warm confirmation repeating the booked item and date/time in the customer’s language, and ask if they need anything else.',
                    },
                  };
                } catch (bookingErr) {
                  console.warn(
                    `[Voice Demo WS] save_inbound_booking tool error for ${record.callSid}: ${
                      bookingErr instanceof Error ? bookingErr.message : String(bookingErr)
                    }`
                  );
                  return {
                    response: {
                      status: 'retry_details',
                      message: 'Could not save booking yet. Politely re-confirm name, equipment, and date/time.',
                    },
                  };
                }
              }

              if (name === 'end_call') {
                const reason =
                  typeof rawArgs.reason === 'string' && rawArgs.reason.trim()
                    ? rawArgs.reason.trim().slice(0, 64)
                    : 'conversation_completed';
                logDemoConversationEnd(reason, 'tool_call');
                if (endPhase === 'active') {
                  endPhase = 'awaiting_goodbye_turn';
                }
                if (agentAudioSentInCurrentTurn || currentTurnAgentText.trim().length > 0) {
                  return {
                    response: {
                      status: 'closing_after_audio',
                      message: 'Closing sentence already provided. Do not add more words.',
                    },
                  };
                }
                return {
                  response: {
                    status: 'speak_closing_now',
                    message: `Speak ONE short polite closing sentence in ${record.language} now, then stop. Do not ask any questions.`,
                  },
                };
              }

              return { response: { status: 'unknown_tool' } };
            },
            onTurnComplete: ({ agentText, agentAudioSent }) => {
              const hasCloudAudio = agentAudioSent || agentAudioSentInCurrentTurn;
              let sentBrowserTtsFallback = false;
              if (!hasCloudAudio && agentText.trim()) {
                sentBrowserTtsFallback = true;
                sendJson({
                  type: 'tts_fallback',
                  text: agentText.trim(),
                  language: record.language,
                });
              }

              if (endPhase === 'awaiting_goodbye_turn') {
                if (hasCloudAudio) {
                  beginDemoPlaybackWait(endReason || 'conversation_completed');
                } else if (sentBrowserTtsFallback) {
                  playbackDrainEndMs = Math.max(Date.now() + 2600, playbackDrainEndMs);
                  beginDemoPlaybackWait(endReason || 'conversation_completed');
                } else {
                  void completeDemoGoodbyeAndDisconnect('safety_timeout');
                }
                return;
              }

              if (endPhase === 'active') {
                const transcriptCheck = detectConversationEndFromTranscript({
                  latestCustomerText,
                  latestAgentText,
                  totalCustomerTurns: customerSpeechTurns,
                  customerExplicitHangupRequested,
                  agentAudioSent: hasCloudAudio,
                });
                if (transcriptCheck.shouldEnd && transcriptCheck.reason) {
                  logDemoConversationEnd(
                    transcriptCheck.reason,
                    customerExplicitHangupRequested
                      ? 'explicit_hangup_detector'
                      : 'transcript_detector'
                  );
                  if (sentBrowserTtsFallback) {
                    playbackDrainEndMs = Math.max(Date.now() + 2600, playbackDrainEndMs);
                  }
                  beginDemoPlaybackWait(transcriptCheck.reason);
                  return;
                }
                lastActivityAtMs = Math.max(Date.now(), playbackDrainEndMs);
                if (hasCloudAudio) {
                  lastTurnSentAgentAudioAtMs = Date.now();
                }
                agentAudioSentInCurrentTurn = false;
                currentTurnAgentText = '';
              }
            },
            onWarning: (warnMsg) => {
              console.warn('[Voice Demo WS] Audio pipeline degraded (continuing with text/browser speech):', warnMsg);
            },
            onError: (errMsg) => {
              console.error('[Voice Demo WS] Gemma Voice error:', errMsg);
              if (endPhase === 'active') {
                record.error = errMsg;
                sendJson({ type: 'error', message: errMsg });
              }
            },
          },
        });

        sendJson({
          type: 'ready',
          callSid: record.callSid,
          callDirection: record.callDirection,
          customerName: record.customerName,
          language: record.language,
          voiceName: record.voiceName,
        });

        const demoFallbackGreeting = isInboundDemo
          ? (record.inboundGreeting?.trim() || getDefaultInboundGreetingForLanguage(record.language))
          : buildOutboundFallbackGreetingText({
              language: record.language,
              studentName: verifiedDemoStudentName,
              basePrompt: record.systemPrompt,
            });

        liveSession.start(
          isInboundDemo
            ? buildInboundGreetingInstruction({
                language: record.language,
                inboundGreeting: record.inboundGreeting,
              })
            : buildOutboundGreetingPrompt({
                language: record.language,
                studentName: verifiedDemoStudentName,
                basePrompt: record.systemPrompt,
              }),
          demoFallbackGreeting
        );
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Unable to start Gemma 4 voice session.';
        record.error = errMsg;
        sendJson({ type: 'error', message: errMsg });
        await cleanupAndFinalize('Failed', 'init_failed');
        return;
      }

      clientWs.on('message', async (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            data?: string;
            text?: string;
          };
          if (
            msg.type === 'audio' &&
            liveSession &&
            typeof msg.data === 'string' &&
            msg.data.length > 0 &&
            endPhase === 'active'
          ) {
            const pcmBuf = Buffer.from(msg.data, 'base64');
            if (computePcm16Rms(pcmBuf) >= VOICE_ACTIVITY_RMS_THRESHOLD) {
              const nowMs = Date.now();
              lastActivityAtMs = nowMs;
              if (nowMs >= playbackDrainEndMs - 200) {
                customerAudioActivityFrames += 1;
              }
            }
            liveSession.pushAudio16k(pcmBuf);
          } else if (
            msg.type === 'text' &&
            liveSession &&
            typeof msg.text === 'string' &&
            endPhase === 'active'
          ) {
            const clean = msg.text.trim().slice(0, 600);
            if (clean) {
              lastActivityAtMs = Date.now();
              currentTurnCustomerText = `${currentTurnCustomerText} ${clean}`.trim();
              latestCustomerText = currentTurnCustomerText;
              customerSpeechTurns += 1;
              appendTranscriptTurn(record, 'customer', clean);
              sendJson({ type: 'transcript', transcript: record.transcript });
              liveSession.pushTextTurn(clean);
            }
          } else if (msg.type === 'playback_complete') {
            if (endPhase === 'waiting_playback_completion') {
              await completeDemoGoodbyeAndDisconnect('client_playback_complete');
            }
          } else if (msg.type === 'end') {
            await cleanupAndFinalize('Completed', 'user_ended');
          }
        } catch (err) {
          console.error('[Voice Demo WS] Message error:', err);
        }
      });

      clientWs.on('close', (code) => {
        console.log(`[Voice Demo Lifecycle] websocket_closed callSid=${record.callSid} code=${code}`);
        void cleanupAndFinalize('Completed', `ws_close_${code}`);
      });
      clientWs.on('error', () => {
        void cleanupAndFinalize('Failed', 'ws_error');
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
