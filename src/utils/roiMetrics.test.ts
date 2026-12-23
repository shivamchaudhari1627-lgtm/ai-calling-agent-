import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoiCsvExport, computeRoiDashboardData } from './roiMetrics.ts';
import { buildDefaultWorkspaceSettings } from './callingWindow.ts';
import type { CallHistoryEntry, InboundBookingRecord } from '../types/calling.ts';

test('computeRoiDashboardData calculates real ROI metrics, funnel, objections, and formula-safe CSV', () => {
  const settings = buildDefaultWorkspaceSettings();
  const nowMs = Date.UTC(2026, 11, 17, 10, 0, 0); // 15:30 IST on Dec 17, 2026

  const calls: CallHistoryEntry[] = [
    {
      callSid: 'c1',
      rowNumber: 2,
      customerName: 'Aarav',
      phone: '+919876543210',
      company: 'Acme',
      language: 'Hinglish',
      voiceName: 'Kore',
      status: 'Completed',
      startedAt: '17 Dec 2026, 10:00 AM',
      startedAtMs: nowMs - 3600_000,
      endedAt: '17 Dec 2026, 10:02 AM',
      durationSeconds: 120,
      summary: 'Interested in B.Tech CSE',
      transcript: [{ id: 't1', speaker: 'customer', text: 'Send fee structure', timestamp: '10:00 AM' }],
      sheetSynced: true,
      interestAnalysis: {
        interested: true,
        interestLevel: 'High',
        interests: [{ category: 'Engineering', equipment: 'B.Tech CSE' }],
        summary: 'Interested',
      },
      leadScoring: {
        score: 90,
        tier: 'hot',
        reasons: ['Requested fees'],
        nextBestAction: 'Send brochure',
        sentiment: 'positive',
        objections: ['Fee too high', '=SUM(A1:A2)'],
        language: 'Hinglish',
      },
      error: null,
    },
    {
      callSid: 'c2',
      rowNumber: 3,
      customerName: 'Neha',
      phone: '+919876543211',
      company: 'Beta',
      language: 'English',
      voiceName: 'Kore',
      status: 'No Answer',
      startedAt: '16 Dec 2026, 03:00 PM',
      startedAtMs: nowMs - 24 * 3600_000,
      endedAt: '16 Dec 2026, 03:00 PM',
      durationSeconds: 0,
      summary: 'No answer',
      transcript: [],
      sheetSynced: true,
      leadScoring: {
        score: 25,
        tier: 'cold',
        reasons: ['Unanswered'],
        nextBestAction: 'WhatsApp follow up',
        sentiment: 'neutral',
        objections: [],
        language: 'English',
      },
      error: null,
    },
  ];

  const bookings: InboundBookingRecord[] = [
    {
      id: 'b1',
      callSid: 'c1',
      timestamp: '17 Dec 2026, 10:02 AM',
      customerName: 'Aarav',
      phone: '+919876543210',
      equipmentItem: 'B.Tech Counselling',
      detailsQuantity: '1 student',
      preferredDateTime: 'Tomorrow 4 PM',
      bookingStatus: 'Confirmed',
      summary: 'Booked slot',
      sheetSynced: true,
      sheetRowNumber: 2,
      source: 'server',
    },
  ];

  const roi7d = computeRoiDashboardData({
    callHistory: calls,
    bookings,
    settings,
    preset: '7d',
    nowMs,
  });

  assert.equal(roi7d.callsMade, 2);
  assert.equal(roi7d.answeredCalls, 1);
  assert.equal(roi7d.answeredPct, 50);
  assert.equal(roi7d.interestedLeads, 1);
  assert.equal(roi7d.hotLeads, 1);
  assert.equal(roi7d.bookingsCount, 1);
  assert.equal(roi7d.totalMinutes, 2);
  // (1.2 + 0.5) * 2 min = 3.4 INR
  assert.equal(roi7d.estimatedCostInr, 3.4);
  assert.equal(roi7d.costPerLeadInr, 3.4);
  assert.equal(roi7d.costPerBookingInr, 3.4);
  assert.equal(roi7d.dailySeries.length, 7);
  assert.equal(roi7d.topObjections[0].count, 1);

  const csv = buildRoiCsvExport(roi7d);
  assert.match(csv, /"Calls Made","2"/);
  assert.match(csv, /'=SUM\(A1:A2\)/);

  const emptyRoi = computeRoiDashboardData({
    callHistory: [],
    bookings: [],
    settings,
    preset: 'today',
    nowMs,
  });
  assert.equal(emptyRoi.callsMade, 0);
  assert.equal(emptyRoi.costPerLeadInr, null);
  assert.equal(emptyRoi.costPerBookingInr, null);
});
