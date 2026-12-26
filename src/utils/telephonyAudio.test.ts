import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanEnvValue,
  detectCallMode,
  escapeXml,
  formatE164Phone,
  parseCustomField,
  PcmStreamChunker,
  redactWsSecret,
  resamplePcm16,
  resolveDynamicStreamWsUrl,
  sanitizeCustomFieldValue,
} from './telephonyAudio.ts';

test('resamplePcm16 resamples 8kHz <-> 16kHz <-> 24kHz cleanly and handles edge cases', () => {
  assert.equal(resamplePcm16(new Uint8Array(0), 8000, 16000).byteLength, 0);
  assert.equal(resamplePcm16(new Uint8Array(4), 0, 16000).byteLength, 0);

  const src = new Uint8Array(160 * 2); // 10ms @ 16kHz
  const view = new DataView(src.buffer);
  for (let i = 0; i < 160; i += 1) {
    view.setInt16(i * 2, Math.round(Math.sin((2 * Math.PI * i) / 40) * 10000), true);
  }
  const same = resamplePcm16(src, 16000, 16000);
  assert.equal(same.byteLength, src.byteLength);

  const up24 = resamplePcm16(src, 16000, 24000);
  assert.equal(up24.byteLength, 240 * 2);

  const down8 = resamplePcm16(src, 16000, 8000);
  assert.equal(down8.byteLength, 80 * 2);
});

test('formatE164Phone converts Indian 10-digit, 0-prefixed, and +91 formats to E.164', () => {
  assert.equal(formatE164Phone('9820411209'), '+919820411209');
  assert.equal(formatE164Phone('09820411209'), '+919820411209');
  assert.equal(formatE164Phone('+91 98204-11209'), '+919820411209');
  assert.equal(formatE164Phone('919820411209'), '+919820411209');
  assert.equal(formatE164Phone('+14155551234'), '+14155551234');
});

test('escapeXml protects Plivo <Stream> XML from injection characters', () => {
  assert.equal(
    escapeXml('a&b<c>d"e\'f'),
    'a&amp;b&lt;c&gt;d&quot;e&apos;f'
  );
});

test('cleanEnvValue strips wrapping quotes and whitespace', () => {
  assert.equal(cleanEnvValue('  "abc123"  '), 'abc123');
  assert.equal(cleanEnvValue("'xyz'"), 'xyz');
  assert.equal(cleanEnvValue(''), '');
});

test('parseCustomField and sanitizeCustomFieldValue handle pipe, comma, and semicolon metadata', () => {
  const parsed = parseCustomField(
    'row=4,name=Ananya Nair;phone=+919811294830|lang=Hindi|voice=Aoede|mode=outbound'
  );
  assert.equal(parsed.rowNumber, 4);
  assert.equal(parsed.name, 'Ananya Nair');
  assert.equal(parsed.phone, '+919811294830');
  assert.equal(parsed.language, 'Hindi');
  assert.equal(parsed.voiceName, 'Aoede');
  assert.equal(parsed.mode, 'outbound');

  assert.equal(
    sanitizeCustomFieldValue('Alice|row=99,evil=1;phone=+91000\nInjected'),
    'Alice row 99 evil 1 phone +91000 Injected'
  );
});

test('detectCallMode routes outbound metadata vs direct inbound customer calls accurately', () => {
  const outByCustom = detectCallMode({
    customRaw: 'row=3,name=Raj,phone=+919820012345,mode=outbound',
    from: '+918040001234',
    to: '+919820012345',
  });
  assert.equal(outByCustom.mode, 'outbound');
  assert.equal(outByCustom.reason, 'outbound_metadata');

  const inboundDirect = detectCallMode({
    from: '+919811122233',
    to: '+918040001234',
  });
  assert.equal(inboundDirect.mode, 'inbound');
  assert.equal(inboundDirect.reason, 'inbound_direct_call');
  assert.equal(inboundDirect.callerPhone, '+919811122233');

  const explicitIn = detectCallMode({
    customRaw: 'mode=inbound',
    from: '+919811122233',
    to: '+918040001234',
  });
  assert.equal(explicitIn.mode, 'inbound');
  assert.equal(explicitIn.reason, 'explicit_inbound');
});

test('resolveDynamicStreamWsUrl and redactWsSecret protect WebSocket secrets', () => {
  const wsUrl = resolveDynamicStreamWsUrl({
    requestHost: 'vaanidial.onrender.com',
    appUrl: 'https://fallback.example.com',
    wsSecret: 'super-secret-token',
  });
  assert.equal(
    wsUrl,
    'wss://vaanidial.onrender.com/ws/telephony-stream?secret=super-secret-token'
  );
  assert.equal(
    redactWsSecret(wsUrl),
    'wss://vaanidial.onrender.com/ws/telephony-stream?secret=REDACTED'
  );

  const explicit = resolveDynamicStreamWsUrl({
    configuredWsUrl: 'wss://voice.example.com/custom-stream/',
    requestHost: 'vaanidial.onrender.com',
  });
  assert.equal(explicit, 'wss://voice.example.com/custom-stream');
});

test('PcmStreamChunker emits exact 20ms-aligned chunks at 16kHz and zero-pads flush', () => {
  const chunker = new PcmStreamChunker(16000, 100); // 100ms @ 16kHz = 3200 bytes
  const input = new Uint8Array(7000);
  const chunks = chunker.push(input);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].byteLength, 3200);
  assert.equal(chunks[1].byteLength, 3200);

  // Remaining 600 bytes -> padded to clean 20ms frame multiple (640 bytes @ 16kHz)
  const tail = chunker.flush();
  assert.ok(tail);
  assert.equal(tail.byteLength, 640);
  assert.equal(chunker.flush(), null);
});
