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
}): Record<string, string> {
  const cleanEmail = (params.currentUserEmail || '').trim();
  if (cleanEmail && !params.forceAccountSelection) {
    return { login_hint: cleanEmail };
  }
  if (params.forceAccountSelection) {
    return { prompt: 'select_account' };
  }
  return {};
}
