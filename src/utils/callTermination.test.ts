import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCallTerminationInstruction,
  buildInactivityClosingInstruction,
  computeGoodbyePlaybackWaitMs,
  computePcm16Rms,
  DEFAULT_INACTIVITY_TIMEOUT_MS,
  detectConversationEndFromTranscript,
  isAgentDecisiveFarewell,
  isAgentPoliteClosing,
  isAgentStillAsking,
  isCustomerDndStopRequest,
  isCustomerExplicitHangupRequest,
  isCustomerFarewellOrCompletion,
  MAX_INACTIVITY_TIMEOUT_MS,
  mergeTranscriptionChunk,
  MIN_INACTIVITY_TIMEOUT_MS,
  parseInactivityTimeoutMs,
} from './callTermination.ts';

test('mergeTranscriptionChunk preserves split English, Hindi, and Hinglish tokens cleanly', () => {
  let hinglish = '';
  for (const part of ['Aapke time ke ', 'liye thank you,', ' have a great day. Bye!']) {
    hinglish = mergeTranscriptionChunk(hinglish, part);
  }
  assert.equal(hinglish.trim(), 'Aapke time ke liye thank you, have a great day. Bye!');

  let splitWord = '';
  for (const part of ['Good', 'bye!']) {
    splitWord = mergeTranscriptionChunk(splitWord, part);
  }
  assert.equal(splitWord.trim(), 'Goodbye!');
  assert.equal(isAgentDecisiveFarewell(splitWord), true);

  let hindi = '';
  for (const part of ['जी ', 'धन्य', 'वाद, ', 'नम', 'स्ते!']) {
    hindi = mergeTranscriptionChunk(hindi, part);
  }
  assert.equal(hindi.trim(), 'जी धन्यवाद, नमस्ते!');
  assert.equal(
    detectConversationEndFromTranscript({
      latestCustomerText: 'जी ठीक है, धन्यवाद',
      latestAgentText: hindi,
      totalCustomerTurns: 1,
    }).shouldEnd,
    true
  );
});

test('parseInactivityTimeoutMs respects ms/seconds overrides and clamps bounds safely', () => {
  assert.equal(parseInactivityTimeoutMs({}), DEFAULT_INACTIVITY_TIMEOUT_MS);
  assert.equal(parseInactivityTimeoutMs({ timeoutMsRaw: '30000' }), 30_000);
  assert.equal(parseInactivityTimeoutMs({ timeoutSecondsRaw: '20' }), 20_000);
  assert.equal(parseInactivityTimeoutMs({ timeoutMsRaw: '1000' }), MIN_INACTIVITY_TIMEOUT_MS);
  assert.equal(parseInactivityTimeoutMs({ timeoutSecondsRaw: '999' }), MAX_INACTIVITY_TIMEOUT_MS);
  assert.equal(parseInactivityTimeoutMs({ timeoutMsRaw: 'invalid' }), DEFAULT_INACTIVITY_TIMEOUT_MS);
});

test('computePcm16Rms distinguishes PSTN silence from active caller voice', () => {
  const silence = new Uint8Array(3200); // all zeros
  assert.equal(computePcm16Rms(silence), 0);

  const speech = new Uint8Array(3200);
  const view = new DataView(speech.buffer);
  for (let i = 0; i < 1600; i += 1) {
    view.setInt16(i * 2, Math.round(Math.sin(i * 0.2) * 8000), true);
  }
  const rms = computePcm16Rms(speech);
  assert.ok(rms > 0.1 && rms < 0.5);
});

test('computeGoodbyePlaybackWaitMs waits for full buffered PCM duration plus safety buffer', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    computeGoodbyePlaybackWaitMs({ playbackDrainEndMs: now + 3500, nowMs: now }),
    4700
  );
  assert.equal(
    computeGoodbyePlaybackWaitMs({ playbackDrainEndMs: now - 500, nowMs: now }),
    1500
  );
  assert.equal(
    computeGoodbyePlaybackWaitMs({ playbackDrainEndMs: now + 30_000, nowMs: now }),
    15_000
  );
});

test('detectConversationEndFromTranscript supports English, Hindi, and Hinglish without false positives', () => {
  // Never ends on opening greeting (0 customer turns)
  assert.equal(
    detectConversationEndFromTranscript({
      latestCustomerText: '',
      latestAgentText: 'Namaste Shivam! Thank you for your time. Have a great day.',
      totalCustomerTurns: 0,
    }).shouldEnd,
    false
  );

  // Never ends if agent is still asking a question
  assert.equal(
    detectConversationEndFromTranscript({
      latestCustomerText: 'Okay thanks',
      latestAgentText: 'Thank you for your time! Can I help you with anything else?',
      totalCustomerTurns: 2,
    }).shouldEnd,
    false
  );
  assert.equal(isAgentStillAsking('Kya aap aur kuch jaanna chahte hain?'), true);

  // English farewell
  assert.equal(
    detectConversationEndFromTranscript({
      latestCustomerText: 'Okay great, bye!',
      latestAgentText: 'Thank you for your time, have a great day. Goodbye!',
      totalCustomerTurns: 3,
    }).shouldEnd,
    true
  );

  // Customer strong farewell ("busy, call later") + short polite agent reply without magic words
  assert.equal(
    detectConversationEndFromTranscript({
      latestCustomerText: 'Abhi busy hoon, baad mein call karna',
      latestAgentText: 'Ji bilkul, koi baat nahi. Main baad mein call karungi.',
      totalCustomerTurns: 1,
    }).shouldEnd,
    true
  );

  // Hindi Devanagari completion + polite closing with Namaste
  assert.equal(
    detectConversationEndFromTranscript({
      latestCustomerText: 'जी ठीक है, धन्यवाद',
      latestAgentText: 'जी धन्यवाद, नमस्ते!',
      totalCustomerTurns: 2,
    }).shouldEnd,
    true
  );

  // Decisive agent farewell even when noisy 8kHz PSTN ASR clipped customer's last short word
  assert.equal(
    detectConversationEndFromTranscript({
      latestCustomerText: '',
      latestAgentText: 'Aapke samay ke liye thank you, have a great day, bye!',
      totalCustomerTurns: 2,
    }).shouldEnd,
    true
  );
  assert.equal(isAgentDecisiveFarewell('आपके समय के लिए धन्यवाद, आपका दिन शुभ हो!'), true);

  // Mid-conversation answer should NOT end call
  assert.equal(isCustomerFarewellOrCompletion('Tell me more about the pricing plan'), 'none');
  assert.equal(isAgentPoliteClosing('Our starter plan costs 999 rupees per month.'), false);
  assert.equal(
    detectConversationEndFromTranscript({
      latestCustomerText: 'Tell me about the pricing plan',
      latestAgentText: 'Our starter plan costs 999 rupees per month with full support.',
      totalCustomerTurns: 2,
    }).shouldEnd,
    false
  );
});

test('isCustomerExplicitHangupRequest and sticky explicit hang-up end calls across English, Hinglish, and Hindi', () => {
  for (const phrase of [
    'Please hang up the call',
    'You can hang up now',
    'Disconnect the call',
    'End the call please',
    'Call cut kar do',
    'Call kaat dijiye',
    'Phone rakh do',
    'Band karo call',
    'ठीक है कॉल काट दो',
    'कॉल कट कर दो',
    'फोन बंद कर दीजिए',
    'रख दो अब',
  ]) {
    assert.equal(isCustomerExplicitHangupRequest(phrase), true, `Expected hang-up match for: ${phrase}`);
  }

  // Non-hangup utterances must not false-positive
  assert.equal(isCustomerExplicitHangupRequest('Tell me more about your product'), false);
  assert.equal(isCustomerExplicitHangupRequest('Haan ji boliye'), false);

  // Explicit hangup succeeds even if trailing echo overwrote latestCustomerText or outputTranscription was empty
  assert.deepEqual(
    detectConversationEndFromTranscript({
      latestCustomerText: 'uh',
      latestAgentText: '',
      totalCustomerTurns: 1,
      customerExplicitHangupRequested: true,
      agentAudioSent: true,
    }),
    { shouldEnd: true, reason: 'customer_requested_hangup' }
  );

  // Explicit hangup succeeds even if agent's closing had a rising-intonation question mark
  assert.deepEqual(
    detectConversationEndFromTranscript({
      latestCustomerText: 'Please hang up the call',
      latestAgentText: 'Sure, ending the call now, anything else?',
      totalCustomerTurns: 1,
      customerExplicitHangupRequested: true,
      agentAudioSent: true,
    }),
    { shouldEnd: true, reason: 'customer_requested_hangup' }
  );
});

test('language-specific termination and inactivity instructions preserve Hindi, English, and Hinglish', () => {
  assert.match(buildCallTerminationInstruction('Hindi'), /end_call/);
  assert.match(buildCallTerminationInstruction('English'), /end_call/);
  assert.match(buildCallTerminationInstruction('Hinglish'), /end_call/);
  assert.match(buildInactivityClosingInstruction('Hindi'), /धन्यवाद/);
  assert.match(buildInactivityClosingInstruction('English'), /goodbye/i);
  assert.match(buildInactivityClosingInstruction('Hinglish'), /thank you/i);
});

test('isCustomerDndStopRequest detects opt-out and DND requests across English, Hinglish, and Hindi', () => {
  for (const phrase of [
    'Please stop calling me',
    'Do not call again',
    'Remove my number from your list',
    'Put me on DND',
    'Dobara call mat karna',
    'Mera number hata do',
    'कॉल मत करो',
    'नंबर हटाओ',
  ]) {
    assert.equal(isCustomerDndStopRequest(phrase), true, `Expected DND match for: ${phrase}`);
  }
  assert.equal(isCustomerDndStopRequest('Can you share the B.Tech fees?'), false);
});

