import { initializeApp, getApps } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BookingsSheetSyncResult,
  CallDirection,
  CallHistoryEntry,
  CallStatus,
  ConversationLanguage,
  ExotelDiagnosticsResult,
  InterestedSheetSyncResult,
  SheetSyncResult,
  WhatsAppAutomationConfig,
  WhatsAppLogEntry,
  WhatsAppProviderType,
  WhatsAppStatusResponse,
  WhatsAppTriggerSource,
} from '../types/calling';
import {
  buildGoogleProviderCustomParams,
  formatAuthErrorMessage,
  isSheetsTokenFresh,
  resolveAuthSessionFromFirebaseUser,
  type AuthSessionState,
} from '../utils/authSession';

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Explicitly persist the signed-in Google account in browser local storage / IndexedDB
// so the user stays permanently logged in across reloads & restarts until manual sign-out.
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Browser local persistence is already the Firebase Auth web default.
});

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedAccessTokenExpiresAtMs: number | null = null;
let inFlightSignInPromise: Promise<{ user: User; accessToken: string }> | null = null;

export function getSignedInUserEmail(): string | null {
  return auth.currentUser?.email ?? null;
}

type SessionListener = (session: AuthSessionState) => void;
const sessionListeners = new Set<SessionListener>();

function getCurrentSessionSnapshot(): AuthSessionState {
  const user = auth.currentUser;
  const fresh = isSheetsTokenFresh({
    hasSheetsToken: Boolean(cachedAccessToken),
    tokenExpiresAtMs: cachedAccessTokenExpiresAtMs,
  });
  return resolveAuthSessionFromFirebaseUser(
    user ? { uid: user.uid, email: user.email } : null,
    {
      hasInMemoryToken: Boolean(cachedAccessToken) && fresh,
      tokenExpiresAtMs: fresh ? cachedAccessTokenExpiresAtMs : null,
    }
  );
}

function emitSessionUpdate() {
  const snapshot = getCurrentSessionSnapshot();
  for (const listener of sessionListeners) {
    listener(snapshot);
  }
}

function setInMemoryAccessToken(token: string | null, expiresInSeconds: number = 3500) {
  cachedAccessToken = token;
  if (!token) {
    cachedAccessTokenExpiresAtMs = null;
    emitSessionUpdate();
    return;
  }

  const ttlMs = Math.max(300_000, Math.round(expiresInSeconds * 1000));
  cachedAccessTokenExpiresAtMs = Date.now() + ttlMs;
  emitSessionUpdate();
}

function buildConfiguredGoogleProvider(options?: {
  currentUserEmail?: string | null;
  forceAccountSelection?: boolean;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  const customParams = buildGoogleProviderCustomParams({
    currentUserEmail: options?.currentUserEmail,
    forceAccountSelection: options?.forceAccountSelection,
  });
  if (Object.keys(customParams).length > 0) {
    provider.setCustomParameters(customParams);
  }
  return provider;
}

export function initGoogleSheetsAuth(onSessionChange: SessionListener) {
  sessionListeners.add(onSessionChange);

  const unsubscribe = onAuthStateChanged(auth, (user: User | null) => {
    if (!user) {
      cachedAccessToken = null;
      cachedAccessTokenExpiresAtMs = null;
      emitSessionUpdate();
      return;
    }

    // Keep the user permanently signed in across page reloads and browser restarts
    // without launching unprompted popups on page load.
    emitSessionUpdate();
  });

  return () => {
    sessionListeners.delete(onSessionChange);
    unsubscribe();
  };
}

export async function signInWithGoogleSheets(options?: {
  forceAccountSelection?: boolean;
}): Promise<{
  user: User;
  accessToken: string;
}> {
  if (inFlightSignInPromise) {
    return inFlightSignInPromise;
  }

  const currentEmail = auth.currentUser?.email ?? null;
  const provider = buildConfiguredGoogleProvider({
    currentUserEmail: options?.forceAccountSelection ? null : currentEmail,
    forceAccountSelection: Boolean(options?.forceAccountSelection),
  });

  // Invoke signInWithPopup synchronously inside the user click handler
  // (without awaiting anything first) so browsers never block the popup.
  const run = (async () => {
    try {
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error(
          'Google sign-in completed, but no Google Sheets access token was returned. Please try again and allow Google Sheets permission.'
        );
      }
      setInMemoryAccessToken(credential.accessToken, 3500);
      return { user: result.user, accessToken: credential.accessToken };
    } catch (err) {
      throw new Error(formatAuthErrorMessage(err));
    } finally {
      inFlightSignInPromise = null;
    }
  })();

  inFlightSignInPromise = run;
  return run;
}

export function getCachedSheetsAccessToken(): string | null {
  if (
    cachedAccessToken &&
    !isSheetsTokenFresh({
      hasSheetsToken: true,
      tokenExpiresAtMs: cachedAccessTokenExpiresAtMs,
    })
  ) {
    return null;
  }
  return cachedAccessToken;
}

/**
 * Returns a fresh Google Sheets OAuth access token from memory, or invokes Firebase
 * GoogleAuthProvider immediately on an explicit user click gesture (using login_hint
 * for the already-signed-in account) to avoid popup blockers and GIS origin_mismatch errors.
 */
export async function ensureSheetsAccessToken(options?: {
  interactive?: boolean;
}): Promise<string | null> {
  const existing = getCachedSheetsAccessToken();
  if (existing) return existing;

  if (options?.interactive) {
    const res = await signInWithGoogleSheets({ forceAccountSelection: false });
    return res.accessToken;
  }

  return null;
}

/**
 * Returns a bearer token suitable for identity-authenticated server endpoints
 * (prefers in-memory Google OAuth access token, falling back seamlessly to the
 * permanently persisted Firebase Auth ID token so Call History, Diagnostics,
 * and server health remain authenticated across page reloads).
 */
async function getIdentityBearerToken(): Promise<string | null> {
  const sheetsToken = getCachedSheetsAccessToken();
  if (sheetsToken) return sheetsToken;
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export async function signOutGoogleSheets(): Promise<void> {
  cachedAccessToken = null;
  cachedAccessTokenExpiresAtMs = null;
  await auth.signOut();
  emitSessionUpdate();
}

async function authedBackendFetch<T>(
  endpoint: string,
  payload: Record<string, unknown>,
  options?: { interactiveAuthFallback?: boolean }
): Promise<T> {
  let token = await ensureSheetsAccessToken({
    interactive: Boolean(options?.interactiveAuthFallback),
  });
  if (!token) {
    throw new Error(
      auth.currentUser
        ? 'Click "Sync Sheet" to resume Google Sheets access for your signed-in account.'
        : 'Sign in with Google to access and sync your Google Sheet.'
    );
  }

  const runRequest = async (bearer: string) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let { res, data } = await runRequest(token);

  // If the 1-hour OAuth access token expired mid-session, clear cache immediately and
  // renew via Firebase OAuth on explicit user action.
  if (res.status === 401) {
    setInMemoryAccessToken(null);
    if (options?.interactiveAuthFallback && auth.currentUser?.email) {
      const reauthed = await signInWithGoogleSheets({ forceAccountSelection: false });
      token = reauthed.accessToken;
      ({ res, data } = await runRequest(token));
    }
  }

  if (!res.ok) {
    const err = new Error(
      data?.error || `Request failed (HTTP ${res.status})`
    ) as Error & { status?: number; requiresRetryAuth?: boolean; historyEntry?: CallHistoryEntry };
    err.status = res.status;
    err.requiresRetryAuth = Boolean(data?.requiresRetryAuth);
    err.historyEntry = data?.historyEntry;
    throw err;
  }
  return data as T;
}

export async function syncConnectedSheet(
  spreadsheetId: string,
  sheetTab?: string,
  options?: { interactiveAuthFallback?: boolean }
): Promise<SheetSyncResult> {
  return authedBackendFetch<SheetSyncResult>(
    '/api/sheets/sync',
    {
      spreadsheetId,
      sheetTab,
    },
    options
  );
}

export async function triggerVerifiedOutboundCall(params: {
  spreadsheetId: string;
  sheetTab: string;
  rowNumber: number;
  expectedPhone: string;
  language: ConversationLanguage;
  voiceName: string;
  systemPrompt: string;
  allowRetry: boolean;
  respectDndColumn: boolean;
}): Promise<{
  callSid: string;
  status: CallStatus;
  subdomain: string;
  historyEntry: CallHistoryEntry;
}> {
  return authedBackendFetch('/api/calls/outbound', params, { interactiveAuthFallback: true });
}

export async function triggerVerifiedVoiceDemoCall(params: {
  spreadsheetId: string;
  sheetTab: string;
  rowNumber: number;
  expectedPhone: string;
  language: ConversationLanguage;
  voiceName: string;
  systemPrompt: string;
  allowRetry: boolean;
  respectDndColumn: boolean;
}): Promise<{
  callSid: string;
  ticket: string;
  status: CallStatus;
  historyEntry: CallHistoryEntry;
}> {
  return authedBackendFetch('/api/calls/voice-demo', params, { interactiveAuthFallback: true });
}

export async function updateSheetCallStatus(
  params: {
    spreadsheetId: string;
    sheetTab: string;
    rowNumber: number;
    status: CallStatus;
    summary?: string;
    durationSeconds?: number;
    lastCalled?: string;
    callSid?: string;
  },
  options?: { interactiveAuthFallback?: boolean }
): Promise<{ updated: boolean; updatedColumns: string[] }> {
  return authedBackendFetch('/api/sheets/update-status', params, {
    interactiveAuthFallback: options?.interactiveAuthFallback ?? false,
  });
}

export async function fetchServerCapabilities(): Promise<{
  geminiConfigured: boolean;
  exotel: {
    configured: boolean;
    appId: string;
    callerId: string;
    subdomain: string;
    voicebotWsUrl: string;
  };
  whatsapp?: {
    configured: boolean;
    provider: WhatsAppProviderType;
    senderDisplay: string;
  };
}> {
  const token = await getIdentityBearerToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch('/api/health', { headers });
  if (!res.ok) {
    throw new Error(`Unable to fetch server status (HTTP ${res.status})`);
  }
  return res.json();
}

export async function fetchServerCallHistory(): Promise<CallHistoryEntry[]> {
  const token = await getIdentityBearerToken();
  if (!token) {
    return [];
  }
  const res = await fetch('/api/calls/history', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Unable to load call history (HTTP ${res.status})`);
  }
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data.history) ? (data.history as CallHistoryEntry[]) : [];
}

export async function pollServerCallStatus(callSid: string): Promise<{
  terminal: boolean;
  streamConnected: boolean;
  historyEntry?: CallHistoryEntry;
} | null> {
  const token = await getIdentityBearerToken();
  if (!token) return null;
  const res = await fetch(`/api/calls/${encodeURIComponent(callSid)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

export async function verifyExotelConnection(): Promise<ExotelDiagnosticsResult> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google first to test your Exotel connection.');
  }
  const res = await fetch('/api/exotel/diagnostics', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Exotel check failed (HTTP ${res.status})`);
  }
  return data as ExotelDiagnosticsResult;
}

export async function syncInterestedCustomersSheet(
  spreadsheetId: string,
  options?: {
    primarySheetTab?: string;
    totalCustomersInSheet?: number;
    analyzePastCalls?: boolean;
    interactiveAuthFallback?: boolean;
  }
): Promise<InterestedSheetSyncResult> {
  return authedBackendFetch<InterestedSheetSyncResult>(
    '/api/sheets/interested/sync',
    {
      spreadsheetId,
      primarySheetTab: options?.primarySheetTab,
      totalCustomersInSheet: options?.totalCustomersInSheet,
      analyzePastCalls: Boolean(options?.analyzePastCalls),
    },
    { interactiveAuthFallback: Boolean(options?.interactiveAuthFallback) }
  );
}

export async function recordCallInterestToSheet(
  callSid: string,
  options?: { totalCustomersInSheet?: number; interactiveAuthFallback?: boolean }
): Promise<{
  recorded: boolean;
  sheetTab: string;
  sheetGid: number | null;
  inserted: number;
  updated: number;
  historyEntry: CallHistoryEntry;
  interestedSheet: InterestedSheetSyncResult;
}> {
  return authedBackendFetch(
    '/api/sheets/interested/record',
    {
      callSid,
      totalCustomersInSheet: options?.totalCustomersInSheet,
    },
    { interactiveAuthFallback: Boolean(options?.interactiveAuthFallback) }
  );
}

export async function ensureInterestedCustomersSheet(
  spreadsheetId: string,
  options?: {
    primarySheetTab?: string;
    totalCustomersInSheet?: number;
    interactiveAuthFallback?: boolean;
  }
): Promise<{
  syncedCallsCount: number;
  interestedSheet: InterestedSheetSyncResult;
}> {
  return authedBackendFetch(
    '/api/sheets/interested/ensure',
    {
      spreadsheetId,
      primarySheetTab: options?.primarySheetTab,
      totalCustomersInSheet: options?.totalCustomersInSheet,
    },
    { interactiveAuthFallback: options?.interactiveAuthFallback ?? true }
  );
}

export interface InboundServerConfig {
  language: ConversationLanguage;
  voiceName: string;
  inboundGreeting: string;
  inboundPrompt: string;
  updatedAt?: string;
}

export async function fetchInboundServerConfig(): Promise<InboundServerConfig | null> {
  const token = await getIdentityBearerToken();
  if (!token) return null;
  const res = await fetch('/api/config/inbound', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as { config?: InboundServerConfig };
  return data.config ?? null;
}

export async function saveInboundServerConfig(payload: {
  language: ConversationLanguage;
  voiceName: string;
  inboundGreeting: string;
  inboundPrompt: string;
}): Promise<InboundServerConfig> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to save inbound agent configuration.');
  }
  const res = await fetch('/api/config/inbound', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to save inbound config (HTTP ${res.status})`);
  }
  return data.config as InboundServerConfig;
}

export async function fetchServerBookings(
  spreadsheetId?: string
): Promise<BookingsSheetSyncResult> {
  const token = await getIdentityBearerToken();
  if (!token) {
    return {
      spreadsheetId: spreadsheetId || null,
      spreadsheetTitle: null,
      sheetTab: 'Bookings',
      sheetGid: null,
      sheetExists: false,
      bookings: [],
      totalInboundCalls: 0,
      confirmedBookings: 0,
      syncedToSheetCount: 0,
      pendingSyncCount: 0,
      syncedAt: new Date().toISOString(),
    };
  }
  const query = spreadsheetId ? `?spreadsheetId=${encodeURIComponent(spreadsheetId)}` : '';
  const res = await fetch(`/api/bookings${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to fetch inbound bookings (HTTP ${res.status})`);
  }
  return data as BookingsSheetSyncResult;
}

export async function syncBookingsSheet(
  spreadsheetId: string,
  options?: { ensureTab?: boolean; interactiveAuthFallback?: boolean }
): Promise<BookingsSheetSyncResult> {
  return authedBackendFetch<BookingsSheetSyncResult>(
    '/api/sheets/bookings/sync',
    {
      spreadsheetId,
      ensureTab: Boolean(options?.ensureTab),
    },
    { interactiveAuthFallback: Boolean(options?.interactiveAuthFallback) }
  );
}

export async function triggerInboundBookingDemoCall(params: {
  callerPhone?: string;
  callerName?: string;
  language: ConversationLanguage;
  voiceName: string;
  inboundGreeting: string;
  inboundPrompt: string;
  spreadsheetId?: string;
}): Promise<{
  callSid: string;
  ticket: string;
  status: CallStatus;
  historyEntry: CallHistoryEntry;
}> {
  // Prefer cached Google Sheets OAuth token so connected spreadsheets auto-sync Bookings on call end,
  // while falling back seamlessly to Firebase ID token so Inbound Demo works even without a linked sheet.
  const token = getCachedSheetsAccessToken() || (await getIdentityBearerToken());
  if (!token) {
    throw new Error('Sign in with Google first to test the Inbound Booking Demo.');
  }
  const res = await fetch('/api/calls/inbound-demo', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to start Inbound Booking Demo (HTTP ${res.status})`);
  }
  return data as {
    callSid: string;
    ticket: string;
    status: CallStatus;
    historyEntry: CallHistoryEntry;
  };
}

export type RealtimeServerEventType =
  | 'call_finalized'
  | 'interest_updated'
  | 'inbound_call_started'
  | 'booking_saved'
  | 'bookings_updated'
  | 'whatsapp_updated';

export interface RealtimeServerEvent {
  type: RealtimeServerEventType;
  callSid?: string;
  callDirection?: CallDirection;
  spreadsheetId?: string;
  interested?: boolean;
  interestedSheetSynced?: boolean;
  bookingCaptured?: boolean;
  bookingSheetSynced?: boolean;
  categories?: string[];
  at?: string;
}

export async function openRealtimeEventStream(
  onEvent: (event: RealtimeServerEvent) => void
): Promise<() => void> {
  let closed = false;
  let activeEs: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let retryDelayMs = 2000;

  const scheduleReconnect = () => {
    if (closed) return;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    const waitMs = retryDelayMs;
    retryDelayMs = Math.min(30_000, retryDelayMs * 2);
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      void connect();
    }, waitMs);
  };

  const handleNamed = (type: RealtimeServerEventType) => (e: MessageEvent) => {
    try {
      const parsed = JSON.parse(String(e.data || '{}')) as Record<string, unknown>;
      onEvent({
        type,
        callSid: typeof parsed.callSid === 'string' ? parsed.callSid : undefined,
        callDirection:
          parsed.callDirection === 'inbound' || parsed.callDirection === 'outbound'
            ? parsed.callDirection
            : undefined,
        spreadsheetId: typeof parsed.spreadsheetId === 'string' ? parsed.spreadsheetId : undefined,
        interested: typeof parsed.interested === 'boolean' ? parsed.interested : undefined,
        interestedSheetSynced:
          typeof parsed.interestedSheetSynced === 'boolean'
            ? parsed.interestedSheetSynced
            : undefined,
        bookingCaptured:
          typeof parsed.bookingCaptured === 'boolean' ? parsed.bookingCaptured : undefined,
        bookingSheetSynced:
          typeof parsed.bookingSheetSynced === 'boolean' ? parsed.bookingSheetSynced : undefined,
        categories: Array.isArray(parsed.categories)
          ? (parsed.categories as string[])
          : undefined,
        at: typeof parsed.at === 'string' ? parsed.at : undefined,
      });
    } catch {
      onEvent({ type });
    }
  };

  const connect = async () => {
    if (closed) return;
    const token = await getIdentityBearerToken();
    if (!token || closed) {
      scheduleReconnect();
      return;
    }

    try {
      const ticketRes = await fetch('/api/events/ticket', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!ticketRes.ok || closed) {
        scheduleReconnect();
        return;
      }
      const { ticket } = (await ticketRes.json().catch(() => ({}))) as { ticket?: string };
      if (!ticket || closed) {
        scheduleReconnect();
        return;
      }

      if (activeEs) {
        activeEs.close();
        activeEs = null;
      }

      const es = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}`);
      activeEs = es;

      es.addEventListener('connected', () => {
        retryDelayMs = 2000;
      });
      es.addEventListener('call_finalized', handleNamed('call_finalized') as EventListener);
      es.addEventListener('interest_updated', handleNamed('interest_updated') as EventListener);
      es.addEventListener(
        'inbound_call_started',
        handleNamed('inbound_call_started') as EventListener
      );
      es.addEventListener('booking_saved', handleNamed('booking_saved') as EventListener);
      es.addEventListener('bookings_updated', handleNamed('bookings_updated') as EventListener);
      es.addEventListener('whatsapp_updated', handleNamed('whatsapp_updated') as EventListener);
      es.onerror = () => {
        es.close();
        if (activeEs === es) activeEs = null;
        scheduleReconnect();
      };
    } catch {
      scheduleReconnect();
    }
  };

  await connect();

  return () => {
    closed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (activeEs) {
      activeEs.close();
      activeEs = null;
    }
  };
}

export async function fetchWhatsAppStatus(): Promise<WhatsAppStatusResponse | null> {
  const token = await getIdentityBearerToken();
  if (!token) return null;
  const res = await fetch('/api/whatsapp/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as WhatsAppStatusResponse | null;
}

export async function saveWhatsAppConfig(
  payload: Partial<WhatsAppAutomationConfig>
): Promise<WhatsAppStatusResponse> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to save WhatsApp automation settings.');
  }
  const res = await fetch('/api/whatsapp/config', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to save WhatsApp settings (HTTP ${res.status})`);
  }
  return data as WhatsAppStatusResponse;
}

export async function draftWhatsAppTemplate(params: {
  goal: string;
  language: ConversationLanguage;
  triggerType: 'bulk' | 'completed' | 'missed' | 'booking';
}): Promise<string> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to generate a WhatsApp message draft.');
  }
  const res = await fetch('/api/whatsapp/draft', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to draft template (HTTP ${res.status})`);
  }
  return String(data.message || '');
}

export async function sendSingleWhatsApp(params: {
  phone: string;
  customerName: string;
  messageText: string;
  trigger?: WhatsAppTriggerSource;
  manualDispatch?: boolean;
  templateName?: string;
  templateLanguageCode?: string;
}): Promise<{
  ok: boolean;
  entry: WhatsAppLogEntry;
  error?: string | null;
  snapshot: WhatsAppStatusResponse;
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to send WhatsApp messages.');
  }
  const res = await fetch('/api/whatsapp/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data?.entry) {
    throw new Error(data?.error || `WhatsApp send failed (HTTP ${res.status})`);
  }
  return data as {
    ok: boolean;
    entry: WhatsAppLogEntry;
    error?: string | null;
    snapshot: WhatsAppStatusResponse;
  };
}

export async function sendBulkWhatsApp(params: {
  recipients: Array<{
    name: string;
    phone: string;
    company?: string;
    location?: string;
    course?: string;
    summary?: string;
    extraFields?: Record<string, string>;
  }>;
  messageTemplate: string;
  delayMs?: number;
  useApprovedTemplate?: boolean;
  templateName?: string;
  templateLanguageCode?: string;
}): Promise<{
  aborted: boolean;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  logs: WhatsAppLogEntry[];
  snapshot: WhatsAppStatusResponse;
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to send bulk WhatsApp messages.');
  }
  const res = await fetch('/api/whatsapp/bulk-send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Bulk WhatsApp failed (HTTP ${res.status})`);
  }
  return data as {
    aborted: boolean;
    sentCount: number;
    failedCount: number;
    skippedCount: number;
    logs: WhatsAppLogEntry[];
    snapshot: WhatsAppStatusResponse;
  };
}

export async function stopBulkWhatsApp(): Promise<void> {
  const token = await getIdentityBearerToken();
  if (!token) return;
  await fetch('/api/whatsapp/bulk-stop', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

