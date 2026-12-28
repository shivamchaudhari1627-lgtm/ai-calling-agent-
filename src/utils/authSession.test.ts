import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleProviderCustomParams,
  formatAuthErrorMessage,
  isSheetsTokenFresh,
  resolveAuthSessionFromFirebaseUser,
  SHEETS_TOKEN_REFRESH_BUFFER_MS,
} from './authSession.ts';

test('resolveAuthSessionFromFirebaseUser keeps user permanently signed in across reloads even without in-memory Sheets token', () => {
  const restoredAfterReload = resolveAuthSessionFromFirebaseUser(
    { uid: 'uid_123', email: 'shivamchaudhari1627@gmail.com' },
    { hasInMemoryToken: false, tokenExpiresAtMs: null }
  );

  assert.equal(restoredAfterReload.status, 'signed_in');
  assert.equal(restoredAfterReload.email, 'shivamchaudhari1627@gmail.com');
  assert.equal(restoredAfterReload.hasSheetsToken, false);
  assert.equal(restoredAfterReload.tokenExpiresAtMs, null);
});

test('resolveAuthSessionFromFirebaseUser transitions to signed_out only when Firebase user is null (manual logout)', () => {
  const loggedOut = resolveAuthSessionFromFirebaseUser(null, {
    hasInMemoryToken: true,
    tokenExpiresAtMs: Date.now() + 3_600_000,
  });

  assert.equal(loggedOut.status, 'signed_out');
  assert.equal(loggedOut.uid, null);
  assert.equal(loggedOut.email, null);
  assert.equal(loggedOut.hasSheetsToken, false);
});

test('isSheetsTokenFresh enforces pre-expiry refresh buffer accurately', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    isSheetsTokenFresh({ hasSheetsToken: false, tokenExpiresAtMs: now + 3_600_000 }, now),
    false
  );
  assert.equal(
    isSheetsTokenFresh(
      { hasSheetsToken: true, tokenExpiresAtMs: now + SHEETS_TOKEN_REFRESH_BUFFER_MS + 10_000 },
      now
    ),
    true
  );
  assert.equal(
    isSheetsTokenFresh(
      { hasSheetsToken: true, tokenExpiresAtMs: now + SHEETS_TOKEN_REFRESH_BUFFER_MS - 1_000 },
      now
    ),
    false
  );
});

test('buildGoogleProviderCustomParams uses login_hint for logged-in account renewal and account chooser only on fresh sign-in', () => {
  assert.deepEqual(
    buildGoogleProviderCustomParams({ currentUserEmail: 'shivamchaudhari1627@gmail.com' }),
    { login_hint: 'shivamchaudhari1627@gmail.com' }
  );
  assert.deepEqual(buildGoogleProviderCustomParams({ forceAccountSelection: true }), {
    prompt: 'select_account',
  });
  assert.deepEqual(buildGoogleProviderCustomParams({}), {});
});

test('formatAuthErrorMessage translates Firebase Auth error codes cleanly', () => {
  assert.match(
    formatAuthErrorMessage(new Error('Firebase: Error (auth/popup-blocked).')),
    /popup was blocked/i
  );
  assert.match(
    formatAuthErrorMessage({ code: 'auth/popup-closed-by-user', message: 'closed' }),
    /closed before completing/i
  );
  assert.match(
    formatAuthErrorMessage(new Error('Firebase: Error (auth/cancelled-popup-request).')),
    /already open/i
  );
  assert.match(
    formatAuthErrorMessage(new Error('Firebase: Error (auth/unauthorized-domain).')),
    /Authorized domains/i
  );
  assert.match(
    formatAuthErrorMessage(new Error('Firebase: Error (auth/operation-not-allowed).')),
    /not enabled in Firebase Authentication/i
  );
  assert.match(
    formatAuthErrorMessage(new Error('Firebase: Error (auth/invalid-api-key).')),
    /configuration is missing or invalid/i
  );
  assert.equal(
    formatAuthErrorMessage(new Error('Enter a valid Google Sheets URL.')),
    'Enter a valid Google Sheets URL.'
  );
});
