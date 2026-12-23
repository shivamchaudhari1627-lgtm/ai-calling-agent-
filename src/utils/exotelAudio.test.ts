import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExotelFlowUrl,
  cleanEnvValue,
  explainExotelError,
  formatExotelDialNumber,
  getExotelAuthCandidates,
  getExotelCandidateSubdomains,
  inspectExotelCredentialFormat,
  parseExotelCustomField,
  resamplePcm16,
  sanitizeExotelCustomFieldValue,
  sanitizeExotelSubdomain,
} from './exotelAudio.ts';

test('resamplePcm16 upsamples 8kHz PCM16 to 16kHz and downsamples 24kHz to 8kHz accurately', () => {
  // 80 samples @ 8kHz (10ms frame) -> 160 samples @ 16kHz (320 bytes)
  const src8k = new Uint8Array(80 * 2);
  const view = new DataView(src8k.buffer);
  for (let i = 0; i < 80; i += 1) {
    view.setInt16(i * 2, Math.round(Math.sin((i / 80) * Math.PI * 2) * 12000), true);
  }

  const up16k = resamplePcm16(src8k, 8000, 16000);
  assert.equal(up16k.byteLength, 160 * 2);

  // 240 samples @ 24kHz (10ms frame) -> 80 samples @ 8kHz (160 bytes)
  const src24k = new Uint8Array(240 * 2);
  const view24 = new DataView(src24k.buffer);
  for (let i = 0; i < 240; i += 1) {
    view24.setInt16(i * 2, 10000, true);
  }
  const down8k = resamplePcm16(src24k, 24000, 8000);
  assert.equal(down8k.byteLength, 80 * 2);
  const downView = new DataView(down8k.buffer);
  assert.equal(downView.getInt16(0, true), 10000);
  assert.equal(downView.getInt16(79 * 2, true), 10000);
});

test('formatExotelDialNumber converts +91 and 10-digit Indian numbers to 0-prefixed Exotel format', () => {
  assert.equal(formatExotelDialNumber('+919820411209'), '09820411209');
  assert.equal(formatExotelDialNumber('9820411209'), '09820411209');
  assert.equal(formatExotelDialNumber('09820411209'), '09820411209');
  assert.equal(formatExotelDialNumber('+91 98204-11209'), '09820411209');
});

test('sanitizeExotelSubdomain enforces official Exotel host allowlist and tries fallback cluster automatically', () => {
  assert.equal(sanitizeExotelSubdomain('https://api.in.exotel.com/'), 'api.in.exotel.com');
  assert.equal(sanitizeExotelSubdomain('  API.EXOTEL.COM  '), 'api.exotel.com');
  assert.equal(sanitizeExotelSubdomain(''), null);

  // Rejects SSRF / internal / arbitrary hosts
  assert.equal(sanitizeExotelSubdomain('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(sanitizeExotelSubdomain('localhost:8080'), null);
  assert.equal(sanitizeExotelSubdomain('127.0.0.1'), null);
  assert.equal(sanitizeExotelSubdomain('evil.example.com'), null);
  assert.equal(sanitizeExotelSubdomain('api.exotel.com@evil.example.com'), null);

  assert.deepEqual(getExotelCandidateSubdomains(undefined), [
    'api.in.exotel.com',
    'api.exotel.com',
  ]);
  assert.deepEqual(getExotelCandidateSubdomains('169.254.169.254'), [
    'api.in.exotel.com',
    'api.exotel.com',
  ]);
  assert.deepEqual(getExotelCandidateSubdomains('api.exotel.com'), [
    'api.exotel.com',
    'api.in.exotel.com',
  ]);
  assert.deepEqual(getExotelCandidateSubdomains('api.in.exotel.com'), [
    'api.in.exotel.com',
    'api.exotel.com',
  ]);
});

test('cleanEnvValue, getExotelAuthCandidates, and inspectExotelCredentialFormat handle quotes and fallback auth modes', () => {
  assert.equal(cleanEnvValue('  "abc123"  '), 'abc123');
  assert.equal(cleanEnvValue("'xyz789'"), 'xyz789');

  const candidates = getExotelAuthCandidates({
    apiKey: '"key_1234567890123456"',
    apiToken: ' tok_1234567890123456 ',
    sid: 'mysid1',
  });
  assert.equal(candidates.length, 3);
  assert.equal(candidates[0].mode, 'key_token');
  assert.equal(
    Buffer.from(candidates[0].header, 'base64').toString('utf8'),
    'key_1234567890123456:tok_1234567890123456'
  );
  assert.equal(candidates[1].mode, 'sid_token');
  assert.equal(candidates[2].mode, 'token_key');

  const warnings = inspectExotelCredentialFormat({
    apiKey: '9209-7163-32',
    apiToken: '9209-7163-32',
    sid: 'https://my.exotel.com/bad',
  });
  assert.ok(warnings.some((w) => /identical/i.test(w)));
  assert.ok(warnings.some((w) => /Trial verification PIN/i.test(w)));
  assert.ok(warnings.some((w) => /URL or email/i.test(w)));
});

test('buildExotelFlowUrl matches Mumbai and Singapore regional ExoML hosts', () => {
  assert.equal(
    buildExotelFlowUrl('api.in.exotel.com', 'mysid1', '1420130'),
    'http://my.in.exotel.com/mysid1/exoml/start_voice/1420130'
  );
  assert.equal(
    buildExotelFlowUrl('api.exotel.com', 'mysid1', '1420130'),
    'http://my.exotel.com/mysid1/exoml/start_voice/1420130'
  );
});

test('explainExotelError formats actionable guidance for Trial, DND, Auth, and App ID errors', () => {
  const dndMsg = explainExotelError({
    subdomain: 'api.in.exotel.com',
    httpStatus: 403,
    rawMessage: 'Call blocked because number is in TRAI DND registry',
  });
  assert.match(dndMsg, /DND/i);
  assert.match(dndMsg, /Co-workers/i);

  const trialMsg = explainExotelError({
    subdomain: 'api.exotel.com',
    httpStatus: 403,
    rawMessage: 'Your account is not yet KYC compliant. This is mandatory before making outbound calls.',
  });
  assert.match(trialMsg, /KYC/i);
  assert.match(trialMsg, /Co-workers/i);
  assert.match(trialMsg, /9513885656/);

  const authMsg = explainExotelError({
    subdomain: 'api.exotel.com',
    httpStatus: 401,
    rawMessage: 'Authentication failed',
    formatWarnings: ['EXOTEL_API_KEY and EXOTEL_API_TOKEN are identical.'],
  });
  assert.match(authMsg, /EXOTEL_API_KEY/i);
  assert.match(authMsg, /identical/i);
});

test('parseExotelCustomField and sanitizeExotelCustomFieldValue handle quote-wrapped Exotel metadata safely', () => {
  const parsed = parseExotelCustomField('"row=4|name=Ananya Nair|phone=+919811294830|lang=Hindi|voice=Aoede"');
  assert.deepEqual(parsed, {
    rowNumber: 4,
    name: 'Ananya Nair',
    phone: '+919811294830',
    language: 'Hindi',
    voiceName: 'Aoede',
  });
  assert.equal(
    sanitizeExotelCustomFieldValue('Alice|row=99|phone=+91000\nInjected'),
    'Alice row 99 phone +91000 Injected'
  );
});

test('isExotelVoicebotPath, resolveDynamicVoicebotWsUrl, and extractExotelStartMetadata prevent pickup hangups', async () => {
  const {
    isExotelVoicebotPath,
    resolveDynamicVoicebotWsUrl,
    extractExotelStartMetadata,
  } = await import('./exotelAudio.ts');

  // Path normalization handles trailing slashes and common Exotel paths
  assert.equal(isExotelVoicebotPath('/exotel/media-stream'), true);
  assert.equal(isExotelVoicebotPath('/exotel/media-stream/'), true);
  assert.equal(isExotelVoicebotPath('/ws/exotel-voicebot/'), true);
  assert.equal(isExotelVoicebotPath('/'), true);
  assert.equal(isExotelVoicebotPath('/ws/voice-demo'), false);

  // Dynamic URL prefers external website host over stale AI Studio preview APP_URL
  assert.equal(
    resolveDynamicVoicebotWsUrl({
      requestHost: 'vaanidial.onrender.com',
      appUrl: 'https://ais-dev-abc.asia-southeast1.run.app',
    }),
    'wss://vaanidial.onrender.com/exotel/media-stream'
  );
  // Explicit EXOTEL_VOICEBOT_WS_URL overrides all
  assert.equal(
    resolveDynamicVoicebotWsUrl({
      configuredWsUrl: 'wss://voice.example.com/exotel/media-stream/',
      requestHost: 'vaanidial.onrender.com',
    }),
    'wss://voice.example.com/exotel/media-stream'
  );

  // Appends ?secret= automatically when wsSecret is provided and redacts it for safe logging
  const { redactWsSecret } = await import('./exotelAudio.ts');
  const securedWs = resolveDynamicVoicebotWsUrl({
    requestHost: 'vaanidial.onrender.com',
    wsSecret: 'super-secret-token',
  });
  assert.equal(securedWs, 'wss://vaanidial.onrender.com/exotel/media-stream?secret=super-secret-token');
  assert.equal(
    redactWsSecret(securedWs),
    'wss://vaanidial.onrender.com/exotel/media-stream?secret=REDACTED'
  );

  // Handles both snake_case and camelCase Exotel start payloads + query sample-rate
  const meta = extractExotelStartMetadata(
    {
      event: 'start',
      streamSid: 'MZ_camel',
      start: {
        callSid: 'CA_123',
        accountSid: 'care69',
        from: '+919209716332',
        to: '09513886363',
        customParameters: { CustomField: 'row=2|name=Shivam|phone=+919209716332' },
      },
    },
    new URLSearchParams('sample-rate=16000')
  );
  assert.equal(meta.streamSid, 'MZ_camel');
  assert.equal(meta.callSid, 'CA_123');
  assert.equal(meta.accountSid, 'care69');
  assert.equal(meta.sampleRate, 16000);
  assert.equal(meta.from, '+919209716332');
});

test('ExotelPcmChunker emits 3200-byte 200ms chunks at 8kHz and zero-pads final flush to >=3200 bytes', async () => {
  const { ExotelPcmChunker } = await import('./exotelAudio.ts');
  const chunker = new ExotelPcmChunker(8000, 200);

  // Push 5000 bytes -> 1 chunk of 3200 bytes, 1800 bytes buffered
  const c1 = chunker.push(new Uint8Array(5000).fill(7));
  assert.equal(c1.length, 1);
  assert.equal(c1[0].byteLength, 3200);
  assert.equal(c1[0].byteLength % 320, 0);

  // Flush 1800 bytes -> zero-padded to 3200 bytes (Exotel minimum chunk size)
  const tail = chunker.flush();
  assert.ok(tail);
  assert.equal(tail.byteLength, 3200);
  assert.equal(tail.byteLength % 320, 0);
  assert.equal(tail[1799], 7);
  assert.equal(tail[1800], 0);

  // Subsequent flush is empty
  assert.equal(chunker.flush(), null);
});

test('detectExotelCallMode routes outbound metadata vs direct inbound customer calls accurately', async () => {
  const { detectExotelCallMode } = await import('./exotelAudio.ts');

  // 1. Outbound call with row/customerId/sheetId in CustomField
  const outByCustom = detectExotelCallMode({
    customRaw: 'row=3|customerId=row-3|sheetId=1AbCdEf|name=Rahul|phone=+919876543210',
    from: '09513886363',
    to: '+919876543210',
  });
  assert.equal(outByCustom.mode, 'outbound');
  assert.equal(outByCustom.hasOutboundMetadata, true);
  assert.equal(outByCustom.parsedCustom.rowNumber, 3);
  assert.equal(outByCustom.parsedCustom.customerId, 'row-3');
  assert.equal(outByCustom.parsedCustom.sheetId, '1AbCdEf');

  // 2. Direct inbound call to ExoPhone (no outbound metadata, no matched outbound record)
  const inboundDirect = detectExotelCallMode({
    customRaw: '',
    from: '+919820411209',
    to: '09513886363',
    hasMatchedOutboundRecord: false,
  });
  assert.equal(inboundDirect.mode, 'inbound');
  assert.equal(inboundDirect.hasOutboundMetadata, false);
  assert.equal(inboundDirect.reason, 'inbound_direct_call');
  assert.equal(inboundDirect.callerPhone, '+919820411209');

  // 3. Outbound call where Exotel stripped CustomField but matched an active outbound record by CallSid/phone
  const outByRecord = detectExotelCallMode({
    customRaw: '',
    from: '09513886363',
    to: '+919876543210',
    hasMatchedOutboundRecord: true,
  });
  assert.equal(outByRecord.mode, 'outbound');
  assert.equal(outByRecord.reason, 'matched_active_outbound_call');

  // 4. Explicit inbound override
  const explicitIn = detectExotelCallMode({
    customRaw: 'mode=inbound',
    from: '+919911223344',
    to: '09513886363',
    hasMatchedOutboundRecord: true,
  });
  assert.equal(explicitIn.mode, 'inbound');
  assert.equal(explicitIn.reason, 'explicit_inbound');
});

