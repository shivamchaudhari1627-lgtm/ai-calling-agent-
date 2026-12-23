import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getIstDateKey,
  InMemoryRateLimiter,
  isEmailAllowed,
  parseAllowedEmails,
  parsePositiveIntEnv,
  timingSafeEqualStrings,
} from './securityGuards.ts';

test('parseAllowedEmails and isEmailAllowed enforce comma-separated allowlist case-insensitively', () => {
  const emptySet = parseAllowedEmails('');
  assert.equal(emptySet.size, 0);
  assert.equal(isEmailAllowed('anyone@gmail.com', emptySet), true);

  const restricted = parseAllowedEmails(' Admin@Parul.ac.in , counselor@parul.ac.in ');
  assert.equal(restricted.size, 2);
  assert.equal(isEmailAllowed('admin@parul.ac.in', restricted), true);
  assert.equal(isEmailAllowed('COUNSELOR@parul.ac.in', restricted), true);
  assert.equal(isEmailAllowed('attacker@gmail.com', restricted), false);
  assert.equal(isEmailAllowed(undefined, restricted), false);
});

test('timingSafeEqualStrings compares secrets accurately regardless of length', () => {
  assert.equal(timingSafeEqualStrings('my-ws-secret-123', 'my-ws-secret-123'), true);
  assert.equal(timingSafeEqualStrings('my-ws-secret-123', 'my-ws-secret-124'), false);
  assert.equal(timingSafeEqualStrings('short', 'much-longer-secret'), false);
});

test('InMemoryRateLimiter caps requests within window and resets after window expires', () => {
  const limiter = new InMemoryRateLimiter();
  const baseTime = 1_700_000_000_000;

  for (let i = 0; i < 5; i += 1) {
    const res = limiter.consume('outbound:user1', 5, 60_000, baseTime + i * 100);
    assert.equal(res.allowed, true);
  }

  const blocked = limiter.consume('outbound:user1', 5, 60_000, baseTime + 1_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 58);

  // Different user is unaffected
  assert.equal(limiter.consume('outbound:user2', 5, 60_000, baseTime + 1_000).allowed, true);

  // Resets after 60s
  const afterWindow = limiter.consume('outbound:user1', 5, 60_000, baseTime + 60_001);
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.remaining, 4);
});

test('parsePositiveIntEnv and getIstDateKey return bounded defaults and YYYY-MM-DD', () => {
  assert.equal(parsePositiveIntEnv(undefined, 200, 1, 10_000), 200);
  assert.equal(parsePositiveIntEnv('bad', 600, 30, 3600), 600);
  assert.equal(parsePositiveIntEnv('"5"', 5, 1, 100), 5);
  assert.equal(parsePositiveIntEnv('99999', 600, 30, 3600), 3600);
  assert.match(getIstDateKey(new Date('2026-12-17T10:00:00Z')), /^\d{4}-\d{2}-\d{2}$/);
});
