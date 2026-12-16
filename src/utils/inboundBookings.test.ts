import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKINGS_SHEET_HEADERS,
  buildBookingMatchKey,
  getDefaultInboundGreetingForLanguage,
  getDefaultInboundPromptForLanguage,
  mergeServerAndSheetBookings,
  parseBookingsSheetValues,
  sanitizeInboundBookingPayload,
} from './inboundBookings.ts';

describe('inboundBookings', () => {
  it('provides language-specific inbound greeting and booking instructions', () => {
    assert.ok(getDefaultInboundGreetingForLanguage('Hindi').includes('नमस्ते'));
    assert.ok(getDefaultInboundGreetingForLanguage('English').includes('VaaniDial'));
    assert.ok(getDefaultInboundGreetingForLanguage('Hinglish').includes('Namaste'));
    assert.ok(getDefaultInboundPromptForLanguage('Hinglish').includes('save_inbound_booking'));
    assert.ok(getDefaultInboundPromptForLanguage('English').includes('save_inbound_booking'));
    assert.ok(getDefaultInboundPromptForLanguage('Hindi').includes('save_inbound_booking'));
  });

  it('sanitizes snake_case and camelCase save_inbound_booking tool payloads', () => {
    const booking = sanitizeInboundBookingPayload({
      customer_name: 'Vikram Patel',
      phone: '+919876543210',
      equipment_item: 'Commercial Treadmill',
      details_quantity: '2 units, heavy-duty AC motor',
      preferred_date_time: 'Tomorrow 11:00 AM',
      booking_status: 'booked',
      notes: 'Deliver to Andheri gym',
    });

    assert.ok(booking);
    assert.equal(booking.customerName, 'Vikram Patel');
    assert.equal(booking.equipmentItem, 'Commercial Treadmill');
    assert.equal(booking.detailsQuantity, '2 units, heavy-duty AC motor');
    assert.equal(booking.preferredDateTime, 'Tomorrow 11:00 AM');
    assert.equal(booking.bookingStatus, 'Confirmed');
    assert.equal(booking.notes, 'Deliver to Andheri gym');

    assert.equal(sanitizeInboundBookingPayload({}), null);
  });

  it('parses Bookings Google Sheet rows accurately with standard and compact headers', () => {
    const rows: string[][] = [
      [...BOOKINGS_SHEET_HEADERS],
      [
        '16 Dec 2026, 02:15:00 pm',
        'Ananya Joshi',
        '+919820112233',
        'Hydraulic Excavator',
        '1 unit · 20-ton model',
        '18 Dec 2026, 10:00 AM',
        'Confirmed',
        'Caller booked 1 excavator for Pune site.',
      ],
    ];

    const parsed = parseBookingsSheetValues(rows);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].customerName, 'Ananya Joshi');
    assert.equal(parsed[0].phone, '+919820112233');
    assert.equal(parsed[0].equipmentItem, 'Hydraulic Excavator');
    assert.equal(parsed[0].detailsQuantity, '1 unit · 20-ton model');
    assert.equal(parsed[0].preferredDateTime, '18 Dec 2026, 10:00 AM');
    assert.equal(parsed[0].bookingStatus, 'Confirmed');
    assert.equal(parsed[0].sheetSynced, true);

    const compact = parseBookingsSheetValues([
      ['Name', 'Phone', 'Equipment', 'Preferred Date'],
      ['Rohan', '9876543210', '5kW Solar Inverter', 'Friday 4 PM'],
    ]);
    assert.equal(compact.length, 1);
    assert.equal(compact[0].customerName, 'Rohan');
    assert.equal(compact[0].equipmentItem, '5kW Solar Inverter');
    assert.equal(compact[0].preferredDateTime, 'Friday 4 PM');
  });

  it('deduplicates and merges server-persisted and Google Sheet bookings cleanly', () => {
    const k1 = buildBookingMatchKey({
      phone: '+91 98201-12233',
      equipmentItem: 'Commercial Treadmill',
      preferredDateTime: 'Tomorrow 11 AM',
    });
    const k2 = buildBookingMatchKey({
      phone: '09820112233',
      equipmentItem: 'commercial treadmill',
      preferredDateTime: 'tomorrow 11 am',
    });
    assert.equal(k1, k2);

    const merged = mergeServerAndSheetBookings(
      [
        {
          id: 'bk_1',
          callSid: 'inb_1',
          timestamp: '16 Dec 2026',
          customerName: 'Ananya',
          phone: '+919820112233',
          equipmentItem: 'Commercial Treadmill',
          detailsQuantity: '2 units',
          preferredDateTime: 'Tomorrow 11 AM',
          bookingStatus: 'Confirmed',
          summary: 'Confirmed booking via inbound call.',
          sheetSynced: false,
          sheetRowNumber: null,
          source: 'server',
        },
        {
          id: 'bk_2',
          callSid: 'inb_2',
          timestamp: '16 Dec 2026',
          customerName: 'Kabir',
          phone: '+919111222333',
          equipmentItem: 'Smith Machine',
          detailsQuantity: '1 unit',
          preferredDateTime: 'Friday 3 PM',
          bookingStatus: 'Pending',
          summary: 'Requested callback for delivery slot.',
          sheetSynced: false,
          sheetRowNumber: null,
          source: 'server',
        },
      ],
      [
        {
          id: 'booking_sheet_row_2',
          callSid: '',
          timestamp: '16 Dec 2026',
          customerName: 'Ananya',
          phone: '+919820112233',
          equipmentItem: 'Commercial Treadmill',
          detailsQuantity: '2 units',
          preferredDateTime: 'Tomorrow 11 AM',
          bookingStatus: 'Confirmed',
          summary: 'Confirmed booking via inbound call.',
          sheetSynced: true,
          sheetRowNumber: 2,
          source: 'sheet',
        },
      ]
    );

    assert.equal(merged.length, 2);
    const ananya = merged.find((b) => b.customerName === 'Ananya');
    const kabir = merged.find((b) => b.customerName === 'Kabir');
    assert.equal(ananya?.sheetSynced, true);
    assert.equal(ananya?.source, 'merged');
    assert.equal(kabir?.sheetSynced, false);
    assert.equal(kabir?.source, 'server');
  });
});
