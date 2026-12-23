import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultWorkspaceSettings,
  evaluateCallingWindow,
  normalizeHhMm,
} from './callingWindow.ts';

test('evaluateCallingWindow enforces IST hours and computes next opening window accurately', () => {
  const settings = buildDefaultWorkspaceSettings();
  assert.equal(settings.callingWindowStartIst, '09:00');
  assert.equal(settings.callingWindowEndIst, '21:00');
  assert.equal(settings.enforceCallingWindow, true);

  // 2026-12-17 04:00 UTC == 09:30 IST -> inside window
  const insideMs = Date.UTC(2026, 11, 17, 4, 0, 0);
  const insideRes = evaluateCallingWindow(settings, insideMs);
  assert.equal(insideRes.allowed, true);

  // 2026-12-17 16:30 UTC == 22:00 IST -> outside window; next opens Dec 18 09:00 IST (03:30 UTC)
  const nightMs = Date.UTC(2026, 11, 17, 16, 30, 0);
  const nightRes = evaluateCallingWindow(settings, nightMs);
  assert.equal(nightRes.allowed, false);
  assert.equal(nightRes.nextWindowStartMs, Date.UTC(2026, 11, 18, 3, 30, 0));
  assert.match(nightRes.reason || '', /09:00–21:00 IST/);

  // 2026-12-17 02:30 UTC == 08:00 IST -> outside window; next opens SAME day Dec 17 09:00 IST (03:30 UTC)
  const earlyMs = Date.UTC(2026, 11, 17, 2, 30, 0);
  const earlyRes = evaluateCallingWindow(settings, earlyMs);
  assert.equal(earlyRes.allowed, false);
  assert.equal(earlyRes.nextWindowStartMs, Date.UTC(2026, 11, 17, 3, 30, 0));

  // Disabled enforcement permits calls anytime
  const bypassed = evaluateCallingWindow({ ...settings, enforceCallingWindow: false }, nightMs);
  assert.equal(bypassed.allowed, true);

  assert.equal(normalizeHhMm('9:5', '09:00'), '09:00');
  assert.equal(normalizeHhMm('9:05', '09:00'), '09:05');
});
