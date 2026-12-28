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
  EmailAutomationConfig,
  EmailBroadcastJob,
  EmailLogEntry,
  EmailProviderType,
  EmailSheetSyncInfo,
  EmailStatusResponse,
  EmailTriggerSource,
  TelephonyDiagnosticsResult,
  InboundUseCaseMode,
  InterestedSheetSyncResult,
  SheetSyncResult,
  WhatsAppAutomationConfig,
  WhatsAppBroadcastJob,
  WhatsAppLogEntry,
  WhatsAppProviderType,
  WhatsAppSheetSyncInfo,
  WhatsAppStatusResponse,
  WhatsAppTriggerSource,
  WhatsAppWebSessionSnapshot,
  WorkspaceSettings,
} from '../types/calling';
import {
  buildGoogleProviderCustomParams,
  formatAuthErrorMessage,
  isSheetsTokenFresh,
  resolveAuthSessionFromFirebaseUser,
  type AuthSessionState,
} from '../utils/authSession';

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const env = import.meta.env;
const resolvedFirebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey || '').trim(),
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN || firebaseConfig.authDomain || '').trim(),
  projectId: (env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId || '').trim(),
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket || '').trim(),
  messagingSenderId: (
    env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    firebaseConfig.messagingSenderId ||
    ''
  ).trim(),
  appId: (env.VITE_FIREBASE_APP_ID || firebaseConfig.appId || '').trim(),
};

export const ACTIVE_FIREBASE_PROJECT_ID = resolvedFirebaseConfig.projectId;

const app = getApps().length > 0 ? getApps()[0] : initializeApp(resolvedFirebaseConfig);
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
  forceConsent?: boolean;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  const customParams = buildGoogleProviderCustomParams({
    currentUserEmail: options?.currentUserEmail,
    forceAccountSelection: options?.forceAccountSelection,
    forceConsent: options?.forceConsent,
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
  forceConsent?: boolean;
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
    forceConsent: Boolean(options?.forceConsent),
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

let pendingSheetsConsentPrompt = false;

async function authedBackendFetch<T>(
  endpoint: string,
  payload: Record<string, unknown>,
  options?: { interactiveAuthFallback?: boolean }
): Promise<T> {
  const existingCached = getCachedSheetsAccessToken();
  const forceConsentOnNextInteractive = pendingSheetsConsentPrompt && !existingCached;
  if (forceConsentOnNextInteractive) {
    pendingSheetsConsentPrompt = false;
  }

  let token: string | null = existingCached;
  if (!token && options?.interactiveAuthFallback) {
    // Must invoke signInWithPopup synchronously before any await to prevent browser popup blocking
    const res = await signInWithGoogleSheets({
      forceAccountSelection: false,
      forceConsent: forceConsentOnNextInteractive,
    });
    token = res.accessToken;
  }

  if (!token) {
    throw new Error(
      auth.currentUser
        ? 'Click "Sync Now" to connect Google Sheets access for your signed-in account.'
        : 'Sign in with Google to access and sync your Google Sheet.'
    );
  }

  const firebaseIdToken = auth.currentUser
    ? await auth.currentUser.getIdToken().catch(() => null)
    : null;

  const runRequest = async (bearer: string) => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${bearer}`,
      'Content-Type': 'application/json',
    };
    if (firebaseIdToken) {
      headers['X-Firebase-Id-Token'] = firebaseIdToken;
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  const { res, data } = await runRequest(token);

  const isInsufficientScope =
    Boolean(data?.requiresConsent) ||
    (res.status === 403 &&
      typeof data?.error === 'string' &&
      /insufficient.*scope|insufficient authentication/i.test(data.error));

  if (res.status === 401 || isInsufficientScope) {
    setInMemoryAccessToken(null);
    if (isInsufficientScope) {
      pendingSheetsConsentPrompt = true;
    }
    const fallbackMsg = isInsufficientScope
      ? 'Google Sheets permission was not granted. Click "Sync Now" again and allow Google Sheets access in the popup.'
      : 'Google Sheets session expired. Click "Sync Now" again to reconnect.';
    const err = new Error(data?.error || fallbackMsg) as Error & {
      status?: number;
      requiresRetryAuth?: boolean;
      historyEntry?: CallHistoryEntry;
    };
    err.status = res.status;
    err.requiresRetryAuth = true;
    err.historyEntry = data?.historyEntry;
    throw err;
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
    leadTier?: string;
    leadScore?: number;
    dndBlocked?: boolean;
  },
  options?: { interactiveAuthFallback?: boolean }
): Promise<{ updated: boolean; updatedColumns: string[] }> {
  return authedBackendFetch('/api/sheets/update-status', params, {
    interactiveAuthFallback: options?.interactiveAuthFallback ?? false,
  });
}

export async function fetchServerCapabilities(): Promise<{
  geminiConfigured: boolean;
  telephony: {
    provider: 'plivo';
    configured: boolean;
    appId: string;
    callerId: string;
    apiHost: string;
    streamWsUrl: string;
    answerUrl?: string;
    webhookUrl?: string;
    sampleRate: number;
    wsSecretConfigured?: boolean;
    inboundEnabled?: boolean;
  };
  whatsapp?: {
    configured: boolean;
    provider: WhatsAppProviderType;
    senderDisplay: string;
  };
  email?: {
    configured: boolean;
    provider: EmailProviderType;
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

export async function verifyTelephonyConnection(): Promise<TelephonyDiagnosticsResult> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google first to test your Plivo connection.');
  }
  const res = await fetch('/api/telephony/diagnostics', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Plivo check failed (HTTP ${res.status})`);
  }
  return data as TelephonyDiagnosticsResult;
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
  inboundEnabled?: boolean;
  inboundBusinessName?: string;
  inboundUseCase?: InboundUseCaseMode;
  inboundCatalogOrMenu?: string;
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
  inboundEnabled?: boolean;
  inboundBusinessName?: string;
  inboundUseCase?: InboundUseCaseMode;
  inboundCatalogOrMenu?: string;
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
  inboundBusinessName?: string;
  inboundUseCase?: InboundUseCaseMode;
  inboundCatalogOrMenu?: string;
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
  | 'whatsapp_updated'
  | 'whatsapp_connection'
  | 'whatsapp_job_progress'
  | 'email_updated'
  | 'email_job_progress';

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
  whatsappWebSession?: WhatsAppWebSessionSnapshot;
  whatsappJob?: WhatsAppBroadcastJob;
  emailJob?: EmailBroadcastJob;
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
      if (type === 'whatsapp_connection') {
        onEvent({
          type,
          whatsappWebSession: parsed as unknown as WhatsAppWebSessionSnapshot,
        });
        return;
      }
      if (type === 'whatsapp_job_progress') {
        onEvent({
          type,
          whatsappJob: parsed as unknown as WhatsAppBroadcastJob,
        });
        return;
      }
      if (type === 'email_job_progress') {
        onEvent({
          type,
          emailJob: parsed as unknown as EmailBroadcastJob,
        });
        return;
      }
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
      es.addEventListener('whatsapp_connection', handleNamed('whatsapp_connection') as EventListener);
      es.addEventListener(
        'whatsapp_job_progress',
        handleNamed('whatsapp_job_progress') as EventListener
      );
      es.addEventListener('email_updated', handleNamed('email_updated') as EventListener);
      es.addEventListener(
        'email_job_progress',
        handleNamed('email_job_progress') as EventListener
      );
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

export async function startWhatsAppQrLink(forceFreshQr: boolean = false): Promise<{
  webSession: WhatsAppWebSessionSnapshot;
  snapshot: WhatsAppStatusResponse;
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google first to link your WhatsApp.');
  }
  const res = await fetch('/api/whatsapp/link/start', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ forceFreshQr }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to start WhatsApp QR link (HTTP ${res.status})`);
  }
  return data as {
    webSession: WhatsAppWebSessionSnapshot;
    snapshot: WhatsAppStatusResponse;
  };
}

export async function disconnectWhatsAppLink(): Promise<{
  webSession: WhatsAppWebSessionSnapshot;
  snapshot: WhatsAppStatusResponse;
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google first to disconnect WhatsApp.');
  }
  const res = await fetch('/api/whatsapp/link/disconnect', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to disconnect WhatsApp (HTTP ${res.status})`);
  }
  return data as {
    webSession: WhatsAppWebSessionSnapshot;
    snapshot: WhatsAppStatusResponse;
  };
}

export async function syncWhatsAppLogsSheet(spreadsheetId: string): Promise<
  WhatsAppSheetSyncInfo & {
    inserted: number;
    updated: number;
    snapshot: WhatsAppStatusResponse;
  }
> {
  return authedBackendFetch<
    WhatsAppSheetSyncInfo & {
      inserted: number;
      updated: number;
      snapshot: WhatsAppStatusResponse;
    }
  >(
    '/api/sheets/whatsapp-logs/sync',
    { spreadsheetId },
    { interactiveAuthFallback: true }
  );
}

export async function sendSingleWhatsApp(params: {
  phone: string;
  customerName: string;
  messageText: string;
  trigger?: WhatsAppTriggerSource;
  manualDispatch?: boolean;
  templateName?: string;
  templateLanguageCode?: string;
  spreadsheetId?: string;
  dndBlocked?: boolean;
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
    dndBlocked?: boolean;
    extraFields?: Record<string, string>;
  }>;
  audienceLabel?: string;
  messageTemplate: string;
  delayMs?: number;
  spreadsheetId?: string;
  useApprovedTemplate?: boolean;
  templateName?: string;
  templateLanguageCode?: string;
}): Promise<{
  started: boolean;
  job: WhatsAppBroadcastJob;
  snapshot: WhatsAppStatusResponse;
}> {
  let token: string | null = null;
  if (params.spreadsheetId && !getCachedSheetsAccessToken()) {
    token = await ensureSheetsAccessToken({ interactive: true }).catch(() => null);
  }
  if (!token) {
    token = await getIdentityBearerToken();
  }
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
    started: boolean;
    job: WhatsAppBroadcastJob;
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

export async function fetchWorkspaceSettings(): Promise<{
  settings: WorkspaceSettings;
  callingWindowStatus?: {
    allowed: boolean;
    enforced: boolean;
    startIst: string;
    endIst: string;
    currentIstClock: string;
    nextWindowStartIst: string;
    reason?: string;
  };
} | null> {
  const token = await getIdentityBearerToken();
  if (!token) return null;
  const res = await fetch('/api/workspace/settings', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as {
    settings: WorkspaceSettings;
    callingWindowStatus?: {
      allowed: boolean;
      enforced: boolean;
      startIst: string;
      endIst: string;
      currentIstClock: string;
      nextWindowStartIst: string;
      reason?: string;
    };
  } | null;
}

export async function saveWorkspaceSettings(
  payload: Partial<WorkspaceSettings>
): Promise<{ settings: WorkspaceSettings }> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to save workspace settings.');
  }
  const res = await fetch('/api/workspace/settings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to save workspace settings (HTTP ${res.status})`);
  }
  return data as { settings: WorkspaceSettings };
}

export async function previewWhatsAppFollowUp(params: {
  config?: Partial<WhatsAppAutomationConfig>;
  sampleName?: string;
  sampleSummary?: string;
  sampleBookingTime?: string;
}): Promise<{
  preview: string;
  callingWindowStatus?: {
    allowed: boolean;
    nextWindowStartIst: string;
    reason?: string;
  };
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to preview WhatsApp follow-up.');
  }
  const res = await fetch('/api/whatsapp/preview-followup', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to render preview (HTTP ${res.status})`);
  }
  return data as {
    preview: string;
    callingWindowStatus?: {
      allowed: boolean;
      nextWindowStartIst: string;
      reason?: string;
    };
  };
}

export async function fetchEmailStatus(): Promise<EmailStatusResponse | null> {
  const token = await getIdentityBearerToken();
  if (!token) return null;
  const res = await fetch('/api/email/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as EmailStatusResponse | null;
}

export async function saveEmailConfig(
  payload: Partial<EmailAutomationConfig>
): Promise<EmailStatusResponse> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to save SMTP email automation settings.');
  }
  const res = await fetch('/api/email/config', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to save email settings (HTTP ${res.status})`);
  }
  return data as EmailStatusResponse;
}

export async function verifyEmailSmtp(): Promise<{
  ok: boolean;
  provider: EmailProviderType;
  hostDisplay: string;
  error: string | null;
  snapshot: EmailStatusResponse;
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to verify SMTP connection.');
  }
  const res = await fetch('/api/email/verify', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data?.snapshot) {
    throw new Error(data?.error || `SMTP verify failed (HTTP ${res.status})`);
  }
  return data as {
    ok: boolean;
    provider: EmailProviderType;
    hostDisplay: string;
    error: string | null;
    snapshot: EmailStatusResponse;
  };
}

export async function sendTestEmail(params: {
  toEmail?: string;
  recipientName?: string;
}): Promise<{
  ok: boolean;
  entry?: EmailLogEntry;
  error?: string | null;
  snapshot: EmailStatusResponse;
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to send a test SMTP email.');
  }
  const res = await fetch('/api/email/test', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data?.snapshot) {
    throw new Error(data?.error || `Test email failed (HTTP ${res.status})`);
  }
  return data as {
    ok: boolean;
    entry?: EmailLogEntry;
    error?: string | null;
    snapshot: EmailStatusResponse;
  };
}

export async function draftEmailTemplate(params: {
  goal: string;
  language: ConversationLanguage;
  triggerType: 'bulk' | 'completed' | 'missed' | 'booking' | 'followup';
}): Promise<{ subject: string; message: string }> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to generate an email draft.');
  }
  const res = await fetch('/api/email/draft', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to draft email template (HTTP ${res.status})`);
  }
  return {
    subject: String(data.subject || ''),
    message: String(data.message || ''),
  };
}

export async function syncEmailLogsSheet(spreadsheetId: string): Promise<
  EmailSheetSyncInfo & {
    inserted: number;
    updated: number;
    snapshot: EmailStatusResponse;
  }
> {
  return authedBackendFetch<
    EmailSheetSyncInfo & {
      inserted: number;
      updated: number;
      snapshot: EmailStatusResponse;
    }
  >(
    '/api/sheets/email-logs/sync',
    { spreadsheetId },
    { interactiveAuthFallback: true }
  );
}

export async function sendSingleEmail(params: {
  toEmail: string;
  customerName: string;
  phone?: string;
  subject: string;
  messageText: string;
  trigger?: EmailTriggerSource;
  manualDispatch?: boolean;
  spreadsheetId?: string;
  dndBlocked?: boolean;
}): Promise<{
  ok: boolean;
  entry: EmailLogEntry;
  error?: string | null;
  snapshot: EmailStatusResponse;
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to send emails.');
  }
  const res = await fetch('/api/email/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data?.entry) {
    throw new Error(data?.error || `Email send failed (HTTP ${res.status})`);
  }
  return data as {
    ok: boolean;
    entry: EmailLogEntry;
    error?: string | null;
    snapshot: EmailStatusResponse;
  };
}

export async function sendBulkEmail(params: {
  recipients: Array<{
    name: string;
    email: string;
    phone?: string;
    company?: string;
    location?: string;
    course?: string;
    summary?: string;
    dndBlocked?: boolean;
    extraFields?: Record<string, string>;
  }>;
  audienceLabel?: string;
  subjectTemplate: string;
  bodyTemplate: string;
  delayMs?: number;
  spreadsheetId?: string;
}): Promise<{
  started: boolean;
  job: EmailBroadcastJob;
  snapshot: EmailStatusResponse;
}> {
  let token: string | null = null;
  if (params.spreadsheetId && !getCachedSheetsAccessToken()) {
    token = await ensureSheetsAccessToken({ interactive: true }).catch(() => null);
  }
  if (!token) {
    token = await getIdentityBearerToken();
  }
  if (!token) {
    throw new Error('Sign in with Google to send bulk emails.');
  }
  const res = await fetch('/api/email/bulk-send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Bulk email failed (HTTP ${res.status})`);
  }
  return data as {
    started: boolean;
    job: EmailBroadcastJob;
    snapshot: EmailStatusResponse;
  };
}

export async function stopBulkEmail(): Promise<void> {
  const token = await getIdentityBearerToken();
  if (!token) return;
  await fetch('/api/email/bulk-stop', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

export async function previewEmailFollowUp(params: {
  config?: Partial<EmailAutomationConfig>;
  sampleName?: string;
  sampleEmail?: string;
  sampleSummary?: string;
  sampleBookingTime?: string;
}): Promise<{
  subject: string;
  preview: string;
  html: string;
  callingWindowStatus?: {
    allowed: boolean;
    nextWindowStartIst: string;
    reason?: string;
  };
}> {
  const token = await getIdentityBearerToken();
  if (!token) {
    throw new Error('Sign in with Google to preview email follow-up.');
  }
  const res = await fetch('/api/email/preview-followup', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Unable to render email preview (HTTP ${res.status})`);
  }
  return data as {
    subject: string;
    preview: string;
    html: string;
    callingWindowStatus?: {
      allowed: boolean;
      nextWindowStartIst: string;
      reason?: string;
    };
  };
}


