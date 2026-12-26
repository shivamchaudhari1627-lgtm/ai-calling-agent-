import test from 'node:test';
import assert from 'node:assert/strict';
import {
  explainPlivoError,
  inspectPlivoCredentialFormat,
  parsePlivoSampleRate,
  PlivoProvider,
  serializePlivoExtraHeaders,
} from './plivoProvider.ts';

test('PlivoProvider builds valid bidirectional PCM16 <Stream> XML with escaped attributes', () => {
  const provider = new PlivoProvider();
  const xml = provider.buildStreamAnswerXml({
    wsUrl: 'wss://app.example.com/ws/telephony-stream?secret=abc&mode=live',
    sampleRate: 16000,
    extraHeaders: 'row=2,name=O"Brien & Co',
  });

  assert.match(xml, /<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<Stream bidirectional="true" keepCallAlive="true" contentType="audio\/x-l16;rate=16000"/);
  assert.match(xml, /extraHeaders="row=2,name=O&quot;Brien &amp; Co"/);
  assert.match(xml, /wss:\/\/app\.example\.com\/ws\/telephony-stream\?secret=abc&amp;mode=live/);
  assert.match(xml, /<\/Stream>/);
});

test('PlivoProvider parses inbound start, media, playedStream, clearedAudio, dtmf, and stop events', () => {
  const provider = new PlivoProvider();

  const start = provider.parseMediaStreamFrame({
    event: 'start',
    start: {
      callId: 'call-uuid-123',
      streamId: 'stream-uuid-456',
      accountId: 'MAXXXXXXXXXXXXXXXXXX',
      mediaFormat: { encoding: 'audio/x-l16', sampleRate: 16000 },
    },
    extra_headers: 'row=5,phone=+919820411209,mode=outbound',
  });
  assert.equal(start.type, 'start');
  if (start.type === 'start') {
    assert.equal(start.metadata.callSid, 'call-uuid-123');
    assert.equal(start.metadata.streamId, 'stream-uuid-456');
    assert.equal(start.metadata.accountId, 'MAXXXXXXXXXXXXXXXXXX');
    assert.equal(start.metadata.sampleRate, 16000);
    assert.equal(start.metadata.customRaw, 'row=5,phone=+919820411209,mode=outbound');
  }

  const media = provider.parseMediaStreamFrame({
    event: 'media',
    media: { payload: 'AAAA', track: 'inbound' },
  });
  assert.deepEqual(media, { type: 'media', payloadB64: 'AAAA', track: 'inbound' });

  const played = provider.parseMediaStreamFrame({
    event: 'playedStream',
    streamId: 'stream-uuid-456',
    name: 'goodbye_audio_end',
  });
  assert.deepEqual(played, {
    type: 'mark_played',
    name: 'goodbye_audio_end',
    streamId: 'stream-uuid-456',
  });

  const cleared = provider.parseMediaStreamFrame({
    event: 'clearedAudio',
    streamId: 'stream-uuid-456',
  });
  assert.deepEqual(cleared, { type: 'cleared', streamId: 'stream-uuid-456' });

  const dtmf = provider.parseMediaStreamFrame({
    event: 'dtmf',
    dtmf: { digit: '5' },
  });
  assert.deepEqual(dtmf, { type: 'dtmf', digit: '5' });

  assert.deepEqual(provider.parseMediaStreamFrame({ event: 'stop' }), { type: 'stop' });
});

test('PlivoProvider encodes playAudio, checkpoint, and clearAudio frames accurately', () => {
  const provider = new PlivoProvider();
  const pcm = new Uint8Array([1, 2, 3, 4]);

  const audioJson = JSON.parse(
    provider.encodeAudioFrame({ pcmChunk: pcm, sampleRate: 16000 })
  );
  assert.deepEqual(audioJson, {
    event: 'playAudio',
    media: {
      contentType: 'audio/x-l16',
      sampleRate: 16000,
      payload: Buffer.from(pcm).toString('base64'),
    },
  });

  const cpJson = JSON.parse(provider.encodeCheckpointFrame('stream-1', 'cp-end'));
  assert.deepEqual(cpJson, { event: 'checkpoint', streamId: 'stream-1', name: 'cp-end' });

  const clearJson = JSON.parse(provider.encodeClearAudioFrame('stream-1'));
  assert.deepEqual(clearJson, { event: 'clearAudio', streamId: 'stream-1' });
});

test('PlivoProvider maps statuses and parses hangup webhooks cleanly', () => {
  const provider = new PlivoProvider();

  assert.equal(provider.mapStatusToCallStatus('completed'), 'Completed');
  assert.equal(provider.mapStatusToCallStatus('busy'), 'Busy');
  assert.equal(provider.mapStatusToCallStatus('no-answer'), 'No Answer');
  assert.equal(provider.mapStatusToCallStatus('failed'), 'Failed');
  assert.equal(provider.mapStatusToCallStatus('canceled'), 'Failed');
  assert.equal(provider.mapStatusToCallStatus('in-progress'), 'Calling');

  assert.equal(provider.isTerminalStatus('completed'), true);
  assert.equal(provider.isTerminalStatus('ringing'), false);

  const hook = provider.parseWebhookEvent(
    {
      CallUUID: 'uuid-999',
      CallStatus: 'completed',
      Duration: '47',
      Direction: 'outbound',
      From: '+918040001234',
      To: '+919820411209',
      HangupCause: 'NORMAL_CLEARING',
    },
    'tok-abc'
  );
  assert.equal(hook.callSid, 'uuid-999');
  assert.equal(hook.mappedStatus, 'Completed');
  assert.equal(hook.isTerminal, true);
  assert.equal(hook.durationSeconds, 47);
  assert.equal(hook.direction, 'outbound');
  assert.equal(hook.hangupCause, 'NORMAL_CLEARING');
  assert.equal(hook.token, 'tok-abc');
});

test('Plivo helpers handle sample rate parsing, extraHeaders, credential checks, and errors', () => {
  assert.equal(parsePlivoSampleRate('audio/x-l16;rate=16000'), 16000);
  assert.equal(parsePlivoSampleRate('audio/x-l16;rate=8000'), 8000);
  assert.equal(parsePlivoSampleRate(16000), 16000);
  assert.equal(parsePlivoSampleRate('unknown'), 8000);

  assert.equal(
    serializePlivoExtraHeaders({ mode: 'outbound', name: 'Asha, Sharma', empty: '' }),
    'mode=outbound,name=Asha Sharma'
  );

  const warnings = inspectPlivoCredentialFormat({
    authId: 'bad',
    authToken: 'bad',
    callerId: '123',
  });
  assert.ok(warnings.length >= 3);

  const authMsg = explainPlivoError({
    httpStatus: 401,
    rawMessage: 'unauthorized',
    formatWarnings: ['PLIVO_AUTH_ID looks invalid.'],
  });
  assert.match(authMsg, /PLIVO_AUTH_ID/i);

  const balanceMsg = explainPlivoError({
    httpStatus: 402,
    rawMessage: 'insufficient credits',
  });
  assert.match(balanceMsg, /Billing/i);
});

test('PlivoProvider stream path matcher handles trailing slashes and rejects demo path', () => {
  const provider = new PlivoProvider();
  assert.equal(provider.isStreamPath('/ws/telephony-stream'), true);
  assert.equal(provider.isStreamPath('/ws/telephony-stream/'), true);
  assert.equal(provider.isStreamPath('/ws/plivo-stream'), true);
  assert.equal(provider.isStreamPath('/ws/voice-demo'), false);
});
