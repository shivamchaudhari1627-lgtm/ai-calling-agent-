/**
 * Pure authentication session state helpers ensuring a signed-in Google account
 * stays logged in across page reloads and browser restarts until manual sign-out,
 * while keeping OAuth access tokens strictly in memory.
 */

export type AuthSessionStatus = 'initializing' | 'signed_out' | 'signed_in';

export interface AuthSessionState {
  status: AuthSessionStatus;
  uid: string | null;
  email: string | null;
  hasSheetsToken: boolean;
  tokenExpiresAtMs: number | null;
}

export const INITIAL_AUTH_SESSION_STATE: AuthSessionState = {
  status: 'initializing',
  uid: null,
  email: null,
  hasSheetsToken: false,
  tokenExpiresAtMs: null,
};

export const SHEETS_TOKEN_REFRESH_BUFFER_MS = 60_000;

/**
 * Returns true when an in-memory Google Sheets OAuth access token is available
 * and has not entered its pre-expiry refresh window.
 */
export function isSheetsTokenFresh(
  state: Pick<AuthSessionState, 'hasSheetsToken' | 'tokenExpiresAtMs'>,
  nowMs: number = Date.now()
): boolean {
  if (!state.hasSheetsToken) return false;
  if (state.tokenExpiresAtMs === null) return true;
  return state.tokenExpiresAtMs - nowMs > SHEETS_TOKEN_REFRESH_BUFFER_MS;
}

/**
 * Maps Firebase Auth's persisted user state (browserLocalPersistence) into UI auth state.
 * Crucially, a restored Firebase user remains `signed_in` across page reloads even before
 * the in-memory Google Sheets access token is re-acquired, and only becomes `signed_out`
 * when the user explicitly logs out (`user === null`).
 */
export function resolveAuthSessionFromFirebaseUser(
  user: { uid: string; email: string | null } | null,
  tokenState: { hasInMemoryToken: boolean; tokenExpiresAtMs: number | null }
): AuthSessionState {
  if (!user) {
    return {
      status: 'signed_out',
      uid: null,
      email: null,
      hasSheetsToken: false,
      tokenExpiresAtMs: null,
    };
  }

  return {
    status: 'signed_in',
    uid: user.uid,
    email: user.email || 'Google Account',
    hasSheetsToken: tokenState.hasInMemoryToken,
    tokenExpiresAtMs: tokenState.hasInMemoryToken ? tokenState.tokenExpiresAtMs : null,
  };
}

/**
 * Builds OAuth custom parameters for GoogleAuthProvider.
 * When renewing Sheets access for an already signed-in account, passes `login_hint`
 * without forcing the account chooser. When signing in fresh after manual logout,
 * lets the user choose an account cleanly.
 */
export function buildGoogleProviderCustomParams(params: {
  currentUserEmail?: string | null;
  forceAccountSelection?: boolean;
  forceConsent?: boolean;
}): Record<string, string> {
  const cleanEmail = (params.currentUserEmail || '').trim();
  const out: Record<string, string> = {};
  if (cleanEmail && !params.forceAccountSelection) {
    out.login_hint = cleanEmail;
  }
  if (params.forceConsent) {
    out.prompt = 'consent';
  } else if (params.forceAccountSelection) {
    out.prompt = 'select_account';
  }
  return out;
}

/**
 * Translates raw Firebase Auth / Google OAuth error objects into clear,
 * actionable plain-English messages instead of raw SDK strings.
 */
export function formatAuthErrorMessage(err: unknown, fallback = 'Google sign-in failed.'): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const combined = `${code} ${rawMessage}`.toLowerCase();

  if (combined.includes('auth/popup-blocked')) {
    return 'Google sign-in popup was blocked by your browser. Allow popups for this site and click again.';
  }
  if (combined.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing sign-in. Click again to continue.';
  }
  if (combined.includes('auth/cancelled-popup-request')) {
    return 'Another Google sign-in window is already open. Complete or close it and try again.';
  }
  if (combined.includes('auth/unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'this domain';
    return `This domain (${host}) is not authorized in Firebase Authentication. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (combined.includes('auth/operation-not-allowed')) {
    return 'Google Sign-In is not enabled in Firebase Authentication yet. Enable the Google provider under Firebase Console → Authentication → Sign-in method.';
  }
  if (combined.includes('auth/invalid-api-key') || combined.includes('auth/configuration-not-found')) {
    return 'Firebase Authentication configuration is missing or invalid. Check your VITE_FIREBASE_* values in .env or firebase-applet-config.json.';
  }
  if (combined.includes('auth/network-request-failed')) {
    return 'Network error while contacting Google Sign-In. Check your internet connection and try again.';
  }

  return rawMessage.trim() || fallback;
}

