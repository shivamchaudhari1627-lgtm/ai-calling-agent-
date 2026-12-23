import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackLeadScoring,
  normalizeLeadScore,
  normalizeLeadTier,
  sortCustomersSmartOrder,
  validateLeadScoringPayload,
} from './leadScoring.ts';
import type { CallHistoryEntry, SheetCustomer } from '../types/calling.ts';

function makeCustomer(overrides: Partial<SheetCustomer>): SheetCustomer {
  return {
    id: 'row_2',
    rowNumber: 2,
    name: 'Test Customer',
    phone: '9876543210',
    normalizedPhone: '+919876543210',
    phoneValid: true,
    email: '',
    company: '',
    location: '',
    gender: 'unknown',
    genderSource: 'unknown',
    status: 'Pending',
    dndBlocked: false,
    dndReason: null,
    extraFields: {},
    rawRow: [],
    ...overrides,
  };
}

test('validateLeadScoringPayload strictly validates and clamps schema fields', () => {
  const ok = validateLeadScoringPayload(
    {
      score: 88.6,
      tier: 'HOT',
      reasons: ['Asked for fee structure', 'Requested campus tour', 'Confirmed stream', 'Ignored 4th'],
      nextBestAction: 'Send brochure & schedule counselling slot',
      sentiment: 'POSITIVE',
      objections: ['Hostel distance'],
      language: 'Hinglish',
    },
    'Hinglish'
  );
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.value.score, 89);
    assert.equal(ok.value.tier, 'hot');
    assert.equal(ok.value.sentiment, 'positive');
    assert.equal(ok.value.reasons.length, 3);
    assert.deepEqual(ok.value.objections, ['Hostel distance']);
  }

  assert.equal(validateLeadScoringPayload(null).valid, false);
  assert.equal(validateLeadScoringPayload({ score: 'bad', tier: 'hot' }).valid, false);
  assert.equal(
    validateLeadScoringPayload({
      score: 80,
      tier: 'invalid_tier',
      reasons: ['x'],
      nextBestAction: 'Follow up',
      sentiment: 'neutral',
      objections: [],
      language: 'English',
    }).valid,
    false
  );
  assert.equal(
    validateLeadScoringPayload({
      score: 50,
      tier: 'warm',
      reasons: [],
      nextBestAction: 'Follow up',
      sentiment: 'neutral',
      objections: [],
      language: 'English',
    }).valid,
    false
  );
});

test('buildFallbackLeadScoring returns safe deterministic warm score', () => {
  const fb = buildFallbackLeadScoring('Hindi');
  assert.equal(fb.tier, 'warm');
  assert.equal(fb.score, 50);
  assert.deepEqual(fb.reasons, ['analysis unavailable']);
  assert.equal(fb.language, 'Hindi');
  assert.equal(fb.usedFallback, true);
});

test('sortCustomersSmartOrder prioritizes Hot -> Warm -> Cold -> Unscored using sheet & call history', () => {
  const customers: SheetCustomer[] = [
    makeCustomer({ id: 'r2', rowNumber: 2, name: 'Unscored Row 2', normalizedPhone: '+919800000001' }),
    makeCustomer({ id: 'r3', rowNumber: 3, name: 'Cold Row 3', normalizedPhone: '+919800000002', leadTier: 'cold', leadScore: 20 }),
    makeCustomer({ id: 'r4', rowNumber: 4, name: 'Hot Row 4', normalizedPhone: '+919800000003', leadTier: 'hot', leadScore: 92 }),
    makeCustomer({ id: 'r5', rowNumber: 5, name: 'Warm via Call Row 5', normalizedPhone: '+919800000004' }),
    makeCustomer({ id: 'r6', rowNumber: 6, name: 'Hot Lower Score Row 6', normalizedPhone: '+919800000005', leadTier: 'hot', leadScore: 78 }),
  ];

  const history: CallHistoryEntry[] = [
    {
      callSid: 'c_warm',
      rowNumber: 5,
      customerName: 'Warm via Call Row 5',
      phone: '+919800000004',
      company: '',
      language: 'Hinglish',
      voiceName: 'Kore',
      status: 'Completed',
      startedAt: '17 Dec 2026, 10:00 AM',
      endedAt: '17 Dec 2026, 10:02 AM',
      durationSeconds: 120,
      summary: 'Warm lead.',
      transcript: [],
      sheetSynced: true,
      leadScoring: {
        score: 58,
        tier: 'warm',
        reasons: ['Needs time'],
        nextBestAction: 'Call tomorrow',
        sentiment: 'neutral',
        objections: [],
        language: 'Hinglish',
      },
      error: null,
    },
  ];

  const sorted = sortCustomersSmartOrder(customers, history);
  assert.deepEqual(
    sorted.map((c) => c.name),
    [
      'Hot Row 4',
      'Hot Lower Score Row 6',
      'Warm via Call Row 5',
      'Cold Row 3',
      'Unscored Row 2',
    ]
  );

  assert.equal(normalizeLeadTier('HOT'), 'hot');
  assert.equal(normalizeLeadScore('85/100'), undefined);
  assert.equal(normalizeLeadScore('85'), 85);
});
