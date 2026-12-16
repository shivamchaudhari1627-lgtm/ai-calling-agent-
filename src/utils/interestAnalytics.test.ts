import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInterestedRowMatchKey,
  computeEquipmentInterestAnalytics,
  INTERESTED_SHEET_HEADERS,
  normalizeCategoryName,
  parseInterestedSheetValues,
  sanitizeCallInterestAnalysis,
  selectBackfillablePrimarySheetCustomers,
} from './interestAnalytics.ts';
import type { SheetCustomer } from '../types/calling.ts';

describe('interestAnalytics', () => {
  it('normalizes category names and preserves industry acronyms', () => {
    assert.equal(normalizeCategoryName('cardio_equipment'), 'Cardio Equipment');
    assert.equal(normalizeCategoryName('hvac & cooling'), 'HVAC & Cooling');
    assert.equal(normalizeCategoryName('cnc / power tools'), 'CNC Power Tools');
    assert.equal(normalizeCategoryName('  solar  and  power  '), 'Solar and Power');
    assert.equal(normalizeCategoryName(''), 'General Equipment');
  });

  it('sanitizes and deduplicates structured Gemini call interest analysis', () => {
    const analysis = sanitizeCallInterestAnalysis({
      interested: true,
      interestLevel: 'hot',
      summary: 'Customer wants commercial treadmill and spin bikes.',
      interests: [
        { category: 'cardio equipment', equipment: 'Commercial Treadmill, Spin Bike', notes: '2 units' },
        { category: 'Cardio Equipment', equipment: 'spin bike, Elliptical', notes: 'Need quote' },
        { category: 'strength_equipment', equipment: 'Power Rack' },
      ],
    });

    assert.equal(analysis.interested, true);
    assert.equal(analysis.interestLevel, 'High');
    assert.equal(analysis.interests.length, 2);
    assert.equal(analysis.interests[0].category, 'Cardio Equipment');
    assert.equal(analysis.interests[0].equipment, 'Commercial Treadmill, Spin Bike, Elliptical');
    assert.equal(analysis.interests[0].notes, '2 units · Need quote');
    assert.equal(analysis.interests[1].category, 'Strength Equipment');
    assert.equal(analysis.interests[1].equipment, 'Power Rack');
  });

  it('preserves interested leads even if Gemini omits specific items or flips boolean on concrete items', () => {
    const generalInterest = sanitizeCallInterestAnalysis({
      interested: true,
      interestLevel: 'High',
      summary: 'Customer asked for product catalog and pricing callback.',
      interests: [],
    });
    assert.equal(generalInterest.interested, true);
    assert.equal(generalInterest.interestLevel, 'High');
    assert.equal(generalInterest.interests.length, 1);
    assert.equal(generalInterest.interests[0].category, 'General Equipment');

    const implicitInterested = sanitizeCallInterestAnalysis({
      interested: false,
      interestLevel: 'High',
      summary: 'Customer requested quotation for 5kW Solar Inverter.',
      interests: [{ category: 'Solar & Power', equipment: '5kW Solar Inverter' }],
    });
    assert.equal(implicitInterested.interested, true);
    assert.equal(implicitInterested.interests[0].equipment, '5kW Solar Inverter');

    const trulyNotInterested = sanitizeCallInterestAnalysis({
      interested: false,
      interestLevel: 'None',
      summary: 'Customer declined and asked not to call.',
      interests: [],
    });
    assert.equal(trulyNotInterested.interested, false);
    assert.equal(trulyNotInterested.interestLevel, 'None');
    assert.equal(trulyNotInterested.interests.length, 0);
  });

  it('parses Google Sheet rows (standard and compact custom headers) and computes exact category percentages', () => {
    const rows: string[][] = [
      [...INTERESTED_SHEET_HEADERS],
      [
        '12 Dec 2026, 02:10:00 pm',
        'Aarav Sharma',
        '+919876543210',
        'aarav@fitgym.in',
        'FitGym',
        'Pune',
        'Cardio Equipment',
        'Commercial Treadmill, Spin Bike',
        'High',
        'Wants quote for 2 treadmills and 1 spin bike.',
        'call_1',
        '2',
      ],
      [
        '12 Dec 2026, 02:10:00 pm',
        'Aarav Sharma',
        '+919876543210',
        'aarav@fitgym.in',
        'FitGym',
        'Pune',
        'Strength Equipment',
        'Smith Machine',
        'High',
        'Also needs 1 smith machine.',
        'call_1',
        '2',
      ],
      [
        '12 Dec 2026, 02:25:00 pm',
        'Priya Verma',
        '+919123456789',
        'priya@studio.in',
        'Pulse Studio',
        'Mumbai',
        'Cardio Equipment',
        'Commercial Treadmill',
        'Medium',
        'Interested in treadmill pricing.',
        'call_2',
        '3',
      ],
    ];

    const records = parseInterestedSheetValues(rows);
    assert.equal(records.length, 3);
    assert.equal(records[0].customerName, 'Aarav Sharma');
    assert.equal(records[0].equipment, 'Commercial Treadmill, Spin Bike');
    assert.equal(records[2].equipment, 'Commercial Treadmill');

    const analytics = computeEquipmentInterestAnalytics(records, { totalCustomersInSheet: 10 });
    assert.equal(analytics.uniqueInterestedCustomers, 2);
    assert.equal(analytics.totalInterestEntries, 3);
    assert.equal(analytics.totalCategories, 2);
    assert.equal(analytics.highIntentCustomers, 1);
    assert.equal(analytics.highIntentPercentage, 50);
    assert.equal(analytics.conversionPercentage, 20);

    // 2 unique customers in Cardio + 1 unique customer in Strength = 3 total category selections
    assert.equal(analytics.topCategory?.category, 'Cardio Equipment');
    assert.equal(analytics.topCategory?.sharePercentage, 66.7);
    assert.equal(analytics.categories[0].customerRatioPercentage, 100);
    assert.equal(analytics.categories[1].category, 'Strength Equipment');
    assert.equal(analytics.categories[1].sharePercentage, 33.3);
    assert.equal(analytics.categories[1].customerRatioPercentage, 50);

    // Equipment demand inside Cardio: Commercial Treadmill (2) vs Spin Bike (1)
    assert.equal(analytics.categories[0].equipments[0].name, 'Commercial Treadmill');
    assert.equal(analytics.categories[0].equipments[0].count, 2);
    assert.equal(analytics.categories[0].equipments[0].percentage, 66.7);

    // Compact custom sheet headers should not suffer fallback column collisions
    const compactRows = [
      ['Name', 'Phone', 'Category', 'Equipment'],
      ['Rohan', '+919999888877', 'Solar & Power', '5kW Inverter'],
    ];
    const compactRecords = parseInterestedSheetValues(compactRows);
    assert.equal(compactRecords.length, 1);
    assert.equal(compactRecords[0].customerName, 'Rohan');
    assert.equal(compactRecords[0].email, '');
    assert.equal(compactRecords[0].category, 'Solar & Power');
    assert.equal(compactRecords[0].equipment, '5kW Inverter');
  });

  it('builds deterministic upsert keys across phone formatting differences', () => {
    const k1 = buildInterestedRowMatchKey({ phone: '+91 98765-43210', category: 'cardio equipment' });
    const k2 = buildInterestedRowMatchKey({ phone: '09876543210', category: 'Cardio Equipment' });
    assert.equal(k1, k2);
  });

  it('selects only unrecorded completed primary-sheet rows with real call summaries for backfill', () => {
    const baseCustomer = (
      rowNumber: number,
      name: string,
      phone: string,
      status: SheetCustomer['status'],
      summary: string
    ): SheetCustomer => ({
      id: `row_${rowNumber}`,
      rowNumber,
      name,
      phone,
      normalizedPhone: `+91${phone}`,
      phoneValid: true,
      email: '',
      company: '',
      location: '',
      gender: 'male',
      genderSource: 'name',
      status,
      dndBlocked: false,
      dndReason: null,
      extraFields: {},
      rawRow: [name, phone, status, summary, '12 Dec 2026, 02:30 pm'],
    });

    const customers = [
      baseCustomer(2, 'Rohan', '9876543210', 'Completed', 'Customer wants 2 commercial treadmills and quotation.'),
      baseCustomer(3, 'Already Recorded', '9111222333', 'Completed', 'Interested in HVAC chiller.'),
      baseCustomer(
        4,
        'No Transcript',
        '9444555666',
        'Completed',
        'Call connected via telephony provider (no Voicebot audio transcript captured).'
      ),
      baseCustomer(5, 'Pending Lead', '9555666777', 'Pending', ''),
    ];

    const existing = [
      {
        id: 'interested_row_2',
        sheetRowNumber: 2,
        timestamp: '',
        customerName: 'Already Recorded',
        phone: '+919111222333',
        email: '',
        company: '',
        location: '',
        category: 'HVAC',
        equipment: 'Chiller',
        interestLevel: 'High' as const,
        summary: 'Interested in HVAC chiller.',
        callSid: '',
        sourceRowNumber: 3,
      },
    ];

    const selected = selectBackfillablePrimarySheetCustomers(
      customers,
      { summaryIndex: 3, lastCalledIndex: 4 },
      existing
    );
    assert.equal(selected.length, 1);
    assert.equal(selected[0].customer.rowNumber, 2);
    assert.equal(selected[0].summary, 'Customer wants 2 commercial treadmills and quotation.');
    assert.equal(selected[0].lastCalled, '12 Dec 2026, 02:30 pm');
  });
});
