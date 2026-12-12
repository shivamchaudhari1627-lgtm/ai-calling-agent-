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
  CallHistoryEntry,
  CallStatus,
  ConversationLanguage,
  ExotelDiagnosticsResult,
  SheetSyncResult,
} from '../types/calling';
import {
  buildGoogleProviderCustomParams,
  isSheetsTokenFresh,
  resolveAuthSessionFromFirebaseUser,
  SHEETS_TOKEN_REFRESH_BUFFER_MS,
  type AuthSessionState,
} from '../utils/authSession';

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Explicitly persist the signed-in Google account in browser local storage / IndexedDB
// so the user stays permanently logged in across reloads & restarts until manual sign-out.
const persistenceReadyPromise = setPersistence(auth, browserLocalPersistence).catch(() => {
  // Non-fatal fallback to Firebase default persistence
});

let isSigningIn = false;
// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedAccessTokenExpiresAtMs: number | null = null;
let silentRefreshPromise: Promise<string | null> | null = null;
let scheduledRefreshTimer: ReturnType<typeof setTimeout> | null = null;

type SessionListener = (session: AuthSessionState) => void;
const sessionListeners = new Set<SessionListener>();

interface GoogleOAuthTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}

interface GoogleIdentityOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    hint?: string;
    callback: (resp: GoogleOAuthTokenResponse) => void;
    error_callback?: (err: { type?: string }) => void;
  }) => {
    requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
  };
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleIdentityOAuth2;
      };
    };
  }
}

let gisLoadPromise: Promise<GoogleIdentityOAuth2 | null> | null = null;

function loadGoogleIdentityOAuth2(): Promise<GoogleIdentityOAuth2 | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve(window.google.accounts.oauth2);
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<GoogleIdentityOAuth2 | null>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      const checkInterval = window.setInterval(() => {
        if (window.google?.accounts?.oauth2) {
          window.clearInterval(checkInterval);
          resolve(window.google.accounts.oauth2);
        }
      }, 100);
      window.setTimeout(() => {
        window.clearInterval(checkInterval);
        resolve(window.google?.accounts?.oauth2 ?? null);
      }, 4000);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(window.google?.accounts?.oauth2 ?? null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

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

function clearScheduledTokenRefresh() {
  if (scheduledRefreshTimer) {
    clearTimeout(scheduledRefreshTimer);
    scheduledRefreshTimer = null;
  }
}

function setInMemoryAccessToken(token: string | null, expiresInSeconds: number = 3500) {
  clearScheduledTokenRefresh();
  cachedAccessToken = token;
  if (!token) {
    cachedAccessTokenExpiresAtMs = null;
    emitSessionUpdate();
    return;
  }

  const ttlMs = Math.max(300_000, Math.round(expiresInSeconds * 1000));
  cachedAccessTokenExpiresAtMs = Date.now() + ttlMs;
  emitSessionUpdate();

  // Proactively renew in memory ~2 minutes before expiry while the user stays logged in
  const refreshDelayMs = Math.max(60_000, ttlMs - Math.max(120_000, SHEETS_TOKEN_REFRESH_BUFFER_MS));
  scheduledRefreshTimer = setTimeout(() => {
    const email = auth.currentUser?.email;
    if (email) {
      void trySilentSheetsTokenRefresh(email);
    }
  }, refreshDelayMs);
}

/**
 * Attempts a silent (zero-popup) in-memory Google Sheets OAuth access token refresh
 * for the currently signed-in account using Google Identity Services.
 * Fails quietly if the browser blocks silent renewal or origin is not GIS-allowlisted.
 */
export async function trySilentSheetsTokenRefresh(emailHint?: string | null): Promise<string | null> {
  const hint = (emailHint || auth.currentUser?.email || '').trim();
  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId?.trim();
  if (!hint || !clientId) return null;

  if (
    cachedAccessToken &&
    isSheetsTokenFresh({
      hasSheetsToken: true,
      tokenExpiresAtMs: cachedAccessTokenExpiresAtMs,
    })
  ) {
    return cachedAccessToken;
  }

  if (silentRefreshPromise) return silentRefreshPromise;

  silentRefreshPromise = (async () => {
    try {
      const oauth2 = await loadGoogleIdentityOAuth2();
      if (!oauth2) return null;

      return await new Promise<string | null>((resolve) => {
        let settled = false;
        const finish = (token: string | null, expiresInSec?: number) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          if (token) {
            setInMemoryAccessToken(token, expiresInSec ?? 3500);
          }
          resolve(token);
        };

        const timer = window.setTimeout(() => finish(null), 5000);

        try {
          const client = oauth2.initTokenClient({
            client_id: clientId,
            scope: SCOPES.join(' '),
            hint,
            callback: (resp) => {
              if (resp && typeof resp.access_token === 'string' && resp.access_token.length > 20) {
                const parsedExp = Number(resp.expires_in);
                finish(
                  resp.access_token,
                  Number.isFinite(parsedExp) && parsedExp > 0 ? parsedExp : 3500
                );
              } else {
                finish(null);
              }
            },
            error_callback: () => finish(null),
          });
          client.requestAccessToken({ prompt: '', hint });
        } catch {
          finish(null);
        }
      });
    } finally {
      silentRefreshPromise = null;
    }
  })();

  return silentRefreshPromise;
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
      clearScheduledTokenRefresh();
      cachedAccessToken = null;
      cachedAccessTokenExpiresAtMs = null;
      emitSessionUpdate();
      return;
    }

    // Keep the user permanently signed in across page reloads and browser restarts
    emitSessionUpdate();

    // Silently restore in-memory Google Sheets token in the background if not yet warm
    if (!cachedAccessToken && !isSigningIn && user.email) {
      void trySilentSheetsTokenRefresh(user.email);
    }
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
  await persistenceReadyPromise;
  try {
    isSigningIn = true;
    const currentEmail = auth.currentUser?.email ?? null;
    const provider = buildConfiguredGoogleProvider({
      currentUserEmail: options?.forceAccountSelection ? null : currentEmail,
      forceAccountSelection: Boolean(options?.forceAccountSelection),
    });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google sign-in completed, but no Google Sheets access token was returned.'
      );
    }
    setInMemoryAccessToken(credential.accessToken, 3500);
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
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
 * Returns a fresh Google Sheets OAuth access token from memory, attempting silent
 * background renewal first and falling back to an interactive login_hint popup only
 * when explicitly requested by a user action.
 */
export async function ensureSheetsAccessToken(options?: {
  interactive?: boolean;
}): Promise<string | null> {
  const existing = getCachedSheetsAccessToken();
  if (existing) return existing;

  const user = auth.currentUser;
  if (user?.email) {
    const silentToken = await trySilentSheetsTokenRefresh(user.email);
    if (silentToken) return silentToken;
  }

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
  clearScheduledTokenRefresh();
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

  // If the 1-hour OAuth access token expired mid-session, silently refresh once and retry transparently
  if (res.status === 401 && data?.requiresRetryAuth && auth.currentUser?.email) {
    setInMemoryAccessToken(null);
    const refreshed = await trySilentSheetsTokenRefresh(auth.currentUser.email);
    if (refreshed) {
      token = refreshed;
      ({ res, data } = await runRequest(token));
    } else if (options?.interactiveAuthFallback) {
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
