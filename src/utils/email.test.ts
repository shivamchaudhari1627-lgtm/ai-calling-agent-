import assert from 'node:assert/strict';
import test from 'node:test';
import type { SheetCustomer } from '../types/calling';
import {
  buildDefaultEmailConfig,
  buildEmailLogMatchKey,
  buildFormattedEmailHtml,
  buildSafeMailtoUrl,
  computeJitteredEmailDelayMs,
  escapeHtml,
  isValidEmailAddress,
  normalizeEmailAddress,
  parseEmailLogsSheetValues,
  renderEmailSubject,
  renderEmailText,
  renderInstantFollowUpEmail,
  resolvePostCallEmailTrigger,
  sanitizeEmailHeaderValue,
  sanitizeSafeEmailActionHref,
  selectEmailAudience,
} from './email.ts';

function makeCustomer(overrides: Partial<SheetCustomer> = {}): SheetCustomer {
  return {
    id: 'row-2',
    rowNumber: 2,
    name: 'Aarav Mehta',
    phone: '9876543210',
    normalizedPhone: '+919876543210',
    phoneValid: true,
    email: 'aarav.mehta@example.com',
    company: 'Apex Fitness',
    location: 'Pune',
    gender: 'male',
    genderSource: 'column',
    status: 'Pending',
    dndBlocked: false,
    dndReason: null,
    extraFields: { Course: 'B.Tech CSE' },
    rawRow: [],
    ...overrides,
  };
}

test('normalizeEmailAddress validates strict emails and blocks CRLF injection', () => {
  assert.equal(normalizeEmailAddress('  Aarav@Example.COM '), 'aarav@example.com');
  assert.equal(isValidEmailAddress('aarav@example.com'), true);
  assert.equal(normalizeEmailAddress('bad\r\nBcc: evil@evil.com'), '');
  assert.equal(normalizeEmailAddress('not-an-email'), '');
  assert.equal(normalizeEmailAddress('a@b..com'), '');
  assert.equal(normalizeEmailAddress(''), '');
});

test('sanitizeEmailHeaderValue strips CR/LF and control characters', () => {
  assert.equal(
    sanitizeEmailHeaderValue('Hello\r\nBcc: attacker@evil.com\nNext'),
    'Hello Bcc: attacker@evil.com Next'
  );
});

test('escapeHtml and sanitizeSafeEmailActionHref block XSS and dangerous protocols', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(sanitizeSafeEmailActionHref('javascript:alert(1)'), '');
  assert.equal(sanitizeSafeEmailActionHref('data:text/html,<script>1</script>'), '');
  assert.equal(sanitizeSafeEmailActionHref('https://maps.google.com/?q=Pune'), 'https://maps.google.com/?q=Pune');
  assert.equal(sanitizeSafeEmailActionHref('upi://pay?pa=demo@okaxis'), 'upi://pay?pa=demo@okaxis');
});

test('renderEmailSubject and renderEmailText substitute customer fields cleanly', () => {
  const subject = renderEmailSubject('Follow-up for {name} · {course}', {
    name: 'Priya\r\nBcc:evil',
    course: 'MBA',
  });
  assert.equal(subject, 'Follow-up for Priya Bcc:evil · MBA');

  const body = renderEmailText('Hi {name}, reply to {email} or call {phone}.', {
    name: 'Priya',
    email: 'priya@example.com',
    phone: '+919876543210',
  });
  assert.equal(body, 'Hi Priya, reply to priya@example.com or call +919876543210.');
});

test('buildFormattedEmailHtml escapes untrusted inputs while preserving safe links', () => {
  const html = buildFormattedEmailHtml({
    brandName: 'VaaniDial <Desk>',
    subject: 'Follow-up <test>',
    messageText: 'Hello <img src=x onerror=alert(1)>',
    locationLink: 'javascript:alert(1)',
    brochureLink: 'https://example.com/brochure.pdf',
  });
  assert.equal(html.includes('<img src=x'), false);
  assert.equal(html.includes('&lt;img src=x onerror=alert(1)&gt;'), true);
  assert.equal(html.includes('javascript:alert'), false);
  assert.equal(html.includes('https://example.com/brochure.pdf'), true);
});

test('selectEmailAudience filters DND, invalid emails, targets, and duplicates', () => {
  const list: SheetCustomer[] = [
    makeCustomer({ id: '1', email: 'one@example.com', status: 'Pending', gender: 'male' }),
    makeCustomer({ id: '2', email: 'ONE@EXAMPLE.COM', status: 'Completed', gender: 'male' }),
    makeCustomer({ id: '3', email: 'two@example.com', status: 'Completed', gender: 'female', dndBlocked: true }),
    makeCustomer({ id: '4', email: 'invalid-email', status: 'Pending', gender: 'female' }),
    makeCustomer({ id: '5', email: 'three@example.com', status: 'No Answer', gender: 'female', normalizedPhone: '+919811112222' }),
  ];

  const all = selectEmailAudience(list, 'everyone');
  assert.deepEqual(
    all.map((c) => c.id),
    ['1', '5']
  );

  const missed = selectEmailAudience(list, 'missed');
  assert.deepEqual(
    missed.map((c) => c.id),
    ['5']
  );

  const interested = selectEmailAudience(list, 'interested', {
    interestedPhones: new Set(['919811112222']),
  });
  assert.deepEqual(
    interested.map((c) => c.id),
    ['5']
  );
});

test('resolvePostCallEmailTrigger handles disabled, invalid email, completed, missed, and booking', () => {
  const cfg = buildDefaultEmailConfig('English');

  const disabled = resolvePostCallEmailTrigger({
    config: cfg,
    status: 'Completed',
    interested: false,
    summary: 'Asked for quote',
    customerName: 'Aarav',
    email: 'aarav@example.com',
    phone: '+919876543210',
  });
  assert.equal(disabled.shouldSend, false);

  cfg.autoSendAfterCall = true;
  cfg.brochureLink = 'https://example.com/catalog.pdf';

  const noEmail = resolvePostCallEmailTrigger({
    config: cfg,
    status: 'Completed',
    interested: false,
    summary: 'Asked for quote',
    customerName: 'Aarav',
    email: '',
    phone: '+919876543210',
  });
  assert.equal(noEmail.shouldSend, false);

  const completed = resolvePostCallEmailTrigger({
    config: cfg,
    status: 'Completed',
    interested: false,
    summary: 'Asked for pricing',
    customerName: 'Aarav',
    email: 'aarav@example.com',
    phone: '+919876543210',
    company: 'Parul University',
  });
  assert.equal(completed.shouldSend, true);
  assert.equal(completed.trigger, 'post-call-completed');
  assert.equal(completed.normalizedEmail, 'aarav@example.com');
  assert.equal(completed.messageText.includes('https://example.com/catalog.pdf'), true);

  const booking = resolvePostCallEmailTrigger({
    config: cfg,
    status: 'Completed',
    interested: true,
    booking: {
      bookingId: 'BK-99',
      customerName: 'Neha',
      phone: '+919876543210',
      equipmentItem: 'Table for 4',
      detailsQuantity: '4 guests',
      preferredDateTime: 'Friday 8 PM',
      bookingStatus: 'Confirmed',
      createdAt: '2026-12-19T10:00:00Z',
    },
    summary: 'Booked table',
    customerName: 'Neha',
    email: 'neha@example.com',
    phone: '+919876543210',
  });
  assert.equal(booking.shouldSend, true);
  assert.equal(booking.trigger, 'inbound-booking');
  assert.equal(booking.subject.includes('BK-99'), true);
});

test('renderInstantFollowUpEmail returns subject, text, and html', () => {
  const res = renderInstantFollowUpEmail({
    subjectTemplate: 'Thanks {name}',
    bodyTemplate: 'Hi {name}, {summary}',
    name: 'Riya',
    email: 'riya@example.com',
    summary: 'Interested in MBA',
    paymentLink: 'https://rzp.io/l/test',
  });
  assert.equal(res.subject, 'Thanks Riya');
  assert.equal(res.text.includes('https://rzp.io/l/test'), true);
  assert.equal(res.html.includes('Complete Payment'), true);
});

test('buildSafeMailtoUrl, computeJitteredEmailDelayMs, and parseEmailLogsSheetValues work properly', () => {
  assert.equal(
    buildSafeMailtoUrl('riya@example.com', 'Hello', 'Test message')?.startsWith('mailto:riya@example.com?'),
    true
  );
  assert.equal(buildSafeMailtoUrl('bad-email', 'Hello', 'Test'), null);
  assert.equal(computeJitteredEmailDelayMs(2000, 0), 2000);
  assert.equal(computeJitteredEmailDelayMs(2000, 1), 2900);

  const parsed = parseEmailLogsSheetValues([
    ['Log ID', 'Timestamp (IST)', 'Customer Name', 'Email Address', 'Phone Number', 'Status'],
    ['em_1', '19 Dec 10:00 am', 'Riya', 'riya@example.com', '+919876543210', 'sent'],
  ]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].sheetRowNumber, 2);
  assert.equal(buildEmailLogMatchKey({ id: 'em_1', email: 'riya@example.com', timestamp: '' }), 'em_1');
});
