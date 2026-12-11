import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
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

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export function initGoogleSheetsAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInWithGoogleSheets(): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google sign-in completed, but no Google Sheets access token was returned.'
      );
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getCachedSheetsAccessToken(): string | null {
  return cachedAccessToken;
}

export async function signOutGoogleSheets(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

async function authedBackendFetch<T>(
  endpoint: string,
  payload: Record<string, unknown>
): Promise<T> {
  const token = getCachedSheetsAccessToken();
  if (!token) {
    throw new Error('Sign in with Google to access and sync your Google Sheet.');
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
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
  sheetTab?: string
): Promise<SheetSyncResult> {
  return authedBackendFetch<SheetSyncResult>('/api/sheets/sync', {
    spreadsheetId,
    sheetTab,
  });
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
  return authedBackendFetch('/api/calls/outbound', params);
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
  return authedBackendFetch('/api/calls/voice-demo', params);
}

export async function updateSheetCallStatus(params: {
  spreadsheetId: string;
  sheetTab: string;
  rowNumber: number;
  status: CallStatus;
  summary?: string;
  durationSeconds?: number;
  lastCalled?: string;
  callSid?: string;
}): Promise<{ updated: boolean; updatedColumns: string[] }> {
  return authedBackendFetch('/api/sheets/update-status', params);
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
  const token = getCachedSheetsAccessToken();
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
  const token = getCachedSheetsAccessToken();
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
  const token = getCachedSheetsAccessToken();
  if (!token) return null;
  const res = await fetch(`/api/calls/${encodeURIComponent(callSid)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

export async function verifyExotelConnection(): Promise<ExotelDiagnosticsResult> {
  const token = getCachedSheetsAccessToken();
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
