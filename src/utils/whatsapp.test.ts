import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefaultWhatsAppConfig,
  buildSafeWaMeUrl,
  formatWhatsAppE164,
  normalizeWhatsAppDigits,
  renderWhatsAppMessage,
  resolvePostCallWhatsAppTrigger,
  selectWhatsAppAudience,
  validateSafeExternalWebhookUrl,
} from './whatsapp.ts';
import type { SheetCustomer } from '../types/calling.ts';

function makeCustomer(overrides: Partial<SheetCustomer>): SheetCustomer {
  return {
    id: 'c1',
    rowNumber: 2,
    name: 'Aarav Patel',
    phone: '9876543210',
    normalizedPhone: '+919876543210',
    phoneValid: true,
    email: 'aarav@example.com',
    company: 'Parul University',
    location: 'Vadodara',
    gender: 'male',
    genderSource: 'name',
    status: 'Pending',
    dndBlocked: false,
    dndReason: null,
    extraFields: { Course: 'B.Tech CSE' },
    rawRow: [],
    ...overrides,
  };
}

test('normalizeWhatsAppDigits and formatWhatsAppE164 standardize Indian and international numbers', () => {
  assert.equal(normalizeWhatsAppDigits('98765 43210'), '919876543210');
  assert.equal(normalizeWhatsAppDigits('09876543210'), '919876543210');
  assert.equal(normalizeWhatsAppDigits('+91-98765-43210'), '919876543210');
  assert.equal(formatWhatsAppE164('9876543210'), '+919876543210');
  assert.equal(normalizeWhatsAppDigits('123'), '');
});

test('renderWhatsAppMessage substitutes standard and sheet-column placeholders cleanly', () => {
  const rendered = renderWhatsAppMessage(
    'Namaste {name}, thank you for inquiring about {{Course}} in {location}. {summary}',
    {
      name: 'Riya Shah',
      location: 'Surat',
      summary: 'Brochure shared.',
      extraFields: { Course: 'MBA Finance' },
    }
  );
  assert.equal(
    rendered,
    'Namaste Riya Shah, thank you for inquiring about MBA Finance in Surat. Brochure shared.'
  );
});

test('selectWhatsAppAudience filters everyone, missed, interested, and skips DND + duplicate phones', () => {
  const customers: SheetCustomer[] = [
    makeCustomer({ id: '1', rowNumber: 2, name: 'Rohan', phone: '9876543210', normalizedPhone: '+919876543210', status: 'Pending', gender: 'male' }),
    makeCustomer({ id: '2', rowNumber: 3, name: 'Priya', phone: '9876543211', normalizedPhone: '+919876543211', status: 'No Answer', gender: 'female' }),
    makeCustomer({ id: '3', rowNumber: 4, name: 'DND User', phone: '9876543212', normalizedPhone: '+919876543212', dndBlocked: true }),
    makeCustomer({ id: '4', rowNumber: 5, name: 'Duplicate Rohan', phone: '9876543210', normalizedPhone: '+919876543210', status: 'Completed' }),
  ];

  const everyone = selectWhatsAppAudience(customers, 'everyone', { respectDndColumn: true });
  assert.deepEqual(everyone.map((c) => c.name), ['Rohan', 'Priya']);

  const missed = selectWhatsAppAudience(customers, 'missed', { respectDndColumn: true });
  assert.deepEqual(missed.map((c) => c.name), ['Priya']);

  const interested = selectWhatsAppAudience(customers, 'interested', {
    respectDndColumn: true,
    interestedPhones: new Set(['919876543211']),
  });
  assert.deepEqual(interested.map((c) => c.name), ['Priya']);
});

test('resolvePostCallWhatsAppTrigger fires appropriate template for completed, missed, and booking calls', () => {
  const cfg = buildDefaultWhatsAppConfig('Hinglish');
  cfg.autoSendAfterCall = true;

  const missedRes = resolvePostCallWhatsAppTrigger({
    config: cfg,
    status: 'No Answer',
    interested: false,
    summary: '',
    customerName: 'Neha Verma',
    phone: '+919811112222',
  });
  assert.equal(missedRes.shouldSend, true);
  assert.equal(missedRes.trigger, 'post-call-missed');
  assert.match(missedRes.messageText, /Neha Verma/);

  const bookingRes = resolvePostCallWhatsAppTrigger({
    config: cfg,
    status: 'Completed',
    interested: true,
    summary: 'Booked callback.',
    customerName: 'Aman Gupta',
    phone: '+919811113333',
    booking: {
      bookingId: 'BK-101',
      customerName: 'Aman Gupta',
      phone: '+919811113333',
      equipmentItem: 'B.Tech Admission Demo',
      detailsQuantity: '1 student',
      preferredDateTime: 'Tomorrow 4 PM',
      bookingStatus: 'Confirmed',
      createdAt: new Date().toISOString(),
    },
  });
  assert.equal(bookingRes.shouldSend, true);
  assert.equal(bookingRes.trigger, 'inbound-booking');
  assert.match(bookingRes.messageText, /BK-101/);
});

test('buildSafeWaMeUrl and validateSafeExternalWebhookUrl enforce URL safety', () => {
  const url = buildSafeWaMeUrl('9876543210', 'Hello Rahul!');
  assert.equal(url, 'https://wa.me/919876543210?text=Hello%20Rahul!');

  assert.equal(validateSafeExternalWebhookUrl('https://hooks.example.com/wa').valid, true);
  assert.equal(validateSafeExternalWebhookUrl('http://127.0.0.1:8080/wa').valid, false);
  assert.equal(validateSafeExternalWebhookUrl('http://169.254.169.254/latest').valid, false);
  assert.equal(validateSafeExternalWebhookUrl('javascript:alert(1)').valid, false);
});
