import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExponentialJitterDelayMs,
  extractJsonObjectFromText,
  formatReadableGemmaError,
  isEmptyOrMalformedResponseError,
  isQuotaExhaustedError,
  isTransientOrCapacityError,
  pcm16ToWavBuffer,
  sanitizeSpokenTextForTts,
  sanitizeSttTranscript,
  SentenceStreamBuffer,
  splitTextForCoalescedTts,
  stripWavHeaderIfPresent,
  UtteranceEndpointDetector,
} from './gemmaVoicePipeline.ts';

function makePcm16Frame(sampleRate: number, durationMs: number, amplitude: number): Uint8Array {
  const sampleCount = Math.round((sampleRate * durationMs) / 1000);
  const buf = new Uint8Array(sampleCount * 2);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < sampleCount; i += 1) {
    // 440Hz tone so RMS is clean and deterministic
    const val = Math.round(amplitude * 32767 * Math.sin((2 * Math.PI * 440 * i) / sampleRate));
    view.setInt16(i * 2, Math.max(-32768, Math.min(32767, val)), true);
  }
  return buf;
}

test('pcm16ToWavBuffer creates valid 44-byte RIFF/WAVE header and round-trips through stripWavHeaderIfPresent', () => {
  const pcm = makePcm16Frame(16000, 100, 0.25);
  const wav = pcm16ToWavBuffer(pcm, 16000, 1);

  assert.equal(wav.byteLength, 44 + pcm.byteLength);
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav.subarray(8, 12)), 'WAVE');
  assert.equal(String.fromCharCode(...wav.subarray(36, 40)), 'data');

  const stripped = stripWavHeaderIfPresent(wav);
  assert.equal(stripped.sampleRate, 16000);
  assert.equal(stripped.pcmBytes.byteLength, pcm.byteLength);
  assert.deepEqual(stripped.pcmBytes, pcm);

  // Raw PCM without header should pass straight through
  const rawPass = stripWavHeaderIfPresent(pcm);
  assert.equal(rawPass.sampleRate, null);
  assert.equal(rawPass.pcmBytes.byteLength, pcm.byteLength);
});

test('extractJsonObjectFromText parses fenced, thought-prefixed, and plain Gemma 4 JSON outputs', () => {
  const withThoughtAndFence = `<thought>Checking customer equipment request</thought>
Here is the JSON result:
\`\`\`json
{
  "status": "Completed",
  "interested": true,
  "interests": [{ "category": "Cardio Equipment", "equipment": "Commercial Treadmill" }]
}
\`\`\`
Done.`;

  const parsed = extractJsonObjectFromText<{
    status: string;
    interested: boolean;
    interests: Array<{ category: string; equipment: string }>;
  }>(withThoughtAndFence);

  assert.equal(parsed.status, 'Completed');
  assert.equal(parsed.interested, true);
  assert.equal(parsed.interests[0].category, 'Cardio Equipment');
});

test('SentenceStreamBuffer streams complete sentences immediately and sanitizes markdown for TTS', () => {
  const buf = new SentenceStreamBuffer({ minSentenceChars: 14, maxBufferChars: 140 });

  assert.deepEqual(buf.push('Namaste Priya ji, '), []);
  const s1 = buf.push('main VaaniDial se **aapki madad** karne call kar rahi hoon. Kya aapko ');
  assert.equal(s1.length, 1);
  assert.equal(s1[0], 'Namaste Priya ji, main VaaniDial se aapki madad karne call kar rahi hoon.');

  const s2 = buf.push('commercial treadmill ki jankari chahiye? ');
  assert.equal(s2.length, 1);
  assert.equal(s2[0], 'Kya aapko commercial treadmill ki jankari chahiye?');

  const s3 = buf.push('Dhanyavad!');
  assert.deepEqual(s3, ['Dhanyavad!']);
  buf.push('Shukriya aapka');
  assert.equal(buf.flush(), 'Shukriya aapka');
  assert.equal(buf.flush(), null);
  assert.equal(
    sanitizeSpokenTextForTts('<thought>internal</thought> *Hello* [Book now](https://example.com)!'),
    'Hello Book now!'
  );
});

test('UtteranceEndpointDetector detects speech onset, triggers barge-in, and endpoints trailing silence', () => {
  const vad = new UtteranceEndpointDetector({
    sampleRate: 16000,
    minSpeechRms: 0.02,
    bargeInSpeechRms: 0.05,
    speechOnsetMs: 80,
    silenceHangoverMs: 300,
    preRollMs: 120,
  });

  const silence = makePcm16Frame(16000, 100, 0.001);
  const loudSpeech = makePcm16Frame(16000, 100, 0.2);

  // Feed ambient pre-roll silence
  assert.equal(vad.feed(silence, { agentSpeaking: false }).speechStarted, false);

  // Barge-in when agent is speaking and caller speaks loudly
  const bargeRes = vad.feed(loudSpeech, { agentSpeaking: true });
  assert.equal(bargeRes.speechStarted, true);
  assert.equal(bargeRes.bargeInTriggered, true);
  assert.equal(bargeRes.speechActive, true);
  assert.equal(bargeRes.utterance, null);

  // Continue speaking briefly
  assert.equal(vad.feed(loudSpeech).utterance, null);

  // Trailing silence (< 300ms) keeps utterance open, >= 300ms endpoints and emits utterance
  assert.equal(vad.feed(silence).utterance, null);
  assert.equal(vad.feed(silence).utterance, null);
  const finalRes = vad.feed(silence);
  assert.ok(finalRes.utterance !== null);
  assert.ok(finalRes.utterance.byteLength > loudSpeech.byteLength * 2);
  assert.equal(finalRes.speechActive, false);
});

test('sanitizeSttTranscript filters background noise tags and keeps Hindi/Hinglish text intact', () => {
  assert.equal(sanitizeSttTranscript('[silence]'), '');
  assert.equal(sanitizeSttTranscript('  [noise] ... '), '');
  assert.equal(sanitizeSttTranscript('Haan ji treadmill ka price batao'), 'Haan ji treadmill ka price batao');
  assert.equal(sanitizeSttTranscript('जी कल सुबह दस बजे'), 'जी कल सुबह दस बजे');
});

test('isTransientOrCapacityError classifies 503 high demand, 429, timeouts, network stalls, and malformed JSON correctly', () => {
  assert.equal(
    isTransientOrCapacityError(new Error('{"error":{"code":503,"message":"high demand","status":"UNAVAILABLE"}}')),
    true
  );
  assert.equal(isTransientOrCapacityError(new Error('HTTP 429 RESOURCE_EXHAUSTED')), true);
  assert.equal(isTransientOrCapacityError(new Error('fetch failed ECONNRESET')), true);
  assert.equal(isTransientOrCapacityError(new Error('Gemma response did not contain valid JSON.')), true);
  assert.equal(isEmptyOrMalformedResponseError(new Error('Gemma endpoint returned empty response.')), true);

  const abortErr = new Error('The operation was aborted');
  abortErr.name = 'AbortError';
  assert.equal(isTransientOrCapacityError(abortErr), true);

  // Non-retryable client auth/validation errors remain false
  assert.equal(isTransientOrCapacityError(new Error('401 Unauthorized API key invalid')), false);
  assert.equal(isTransientOrCapacityError(new Error('400 Bad Request invalid argument')), false);
});

test('computeExponentialJitterDelayMs scales exponentially within jitter bounds and formatReadableGemmaError unwraps envelopes', () => {
  const minAttempt0 = computeExponentialJitterDelayMs(0, { baseDelayMs: 400, maxDelayMs: 5000, randomFn: () => 0 });
  const maxAttempt0 = computeExponentialJitterDelayMs(0, { baseDelayMs: 400, maxDelayMs: 5000, randomFn: () => 1 });
  const midAttempt2 = computeExponentialJitterDelayMs(2, { baseDelayMs: 400, maxDelayMs: 5000, randomFn: () => 0.5 });

  assert.equal(minAttempt0, 280);
  assert.equal(maxAttempt0, 520);
  assert.equal(midAttempt2, 1600);

  const nested = `ApiError: ${JSON.stringify({
    error: {
      code: 503,
      message: JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } }),
    },
  })}`;
  assert.equal(
    formatReadableGemmaError(new Error(nested)),
    'This model is currently experiencing high demand.'
  );
});

test('isQuotaExhaustedError identifies 429 RPM/RPD limits and long retry delays for immediate failover', () => {
  assert.equal(
    isQuotaExhaustedError(
      new Error('429 Rate limit exceeded for model gemini-3.8-flash-lite-tts (limit: 3 requests per minute on Free Tier). Please retry in 34s')
    ),
    true
  );
  assert.equal(
    isQuotaExhaustedError(new Error('You exceeded your current quota, limit: 10 requests per day. Retry in 13h5m1s')),
    true
  );
  assert.equal(isQuotaExhaustedError(new Error('503 UNAVAILABLE: experiencing high demand')), false);
});

test('splitTextForCoalescedTts keeps multi-sentence replies in 1 TTS call and splits overly long text', () => {
  const shortReply =
    'Namaste Priya ji! Main VaaniDial se bol rahi hoon. Kya aap gym equipment dekh rahi hain?';
  assert.deepEqual(splitTextForCoalescedTts(shortReply, 420), [shortReply]);

  const longReply = `${'Aapki commercial treadmill booking confirm ho gayi hai. '.repeat(10)}`;
  const chunks = splitTextForCoalescedTts(longReply, 220);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 220));
});


