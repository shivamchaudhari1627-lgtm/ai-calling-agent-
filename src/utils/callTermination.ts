/**
 * Pure conversation-completion detection, PCM playback timing, voice-activity RMS,
 * and configurable inactivity timeout helpers for Telephony Media Stream + Voice AI calls
 * and Browser Live Voice Demo sessions.
 * Supports Hindi (Devanagari), English, and Hinglish without external dependencies.
 */

import type { ConversationLanguage } from '../types/calling';

export const GOODBYE_MARK_NAME = 'goodbye_audio_complete';
export const DEFAULT_INACTIVITY_TIMEOUT_MS = 25_000;
export const MIN_INACTIVITY_TIMEOUT_MS = 8_000;
export const MAX_INACTIVITY_TIMEOUT_MS = 120_000;

/**
 * Parses configurable inactivity timeout from env variables (`CALL_INACTIVITY_TIMEOUT_MS`
 * or `CALL_INACTIVITY_TIMEOUT_SECONDS`), clamping to a safe telephony range [8s, 120s].
 */
export function parseInactivityTimeoutMs(params: {
  timeoutMsRaw?: string;
  timeoutSecondsRaw?: string;
}): number {
  const msVal = Number((params.timeoutMsRaw || '').trim());
  if (Number.isFinite(msVal) && msVal > 0) {
    return Math.max(MIN_INACTIVITY_TIMEOUT_MS, Math.min(MAX_INACTIVITY_TIMEOUT_MS, Math.round(msVal)));
  }
  const secVal = Number((params.timeoutSecondsRaw || '').trim());
  if (Number.isFinite(secVal) && secVal > 0) {
    return Math.max(
      MIN_INACTIVITY_TIMEOUT_MS,
      Math.min(MAX_INACTIVITY_TIMEOUT_MS, Math.round(secVal * 1000))
    );
  }
  return DEFAULT_INACTIVITY_TIMEOUT_MS;
}

/**
 * Computes normalized RMS amplitude [0, 1] of mono 16-bit signed little-endian PCM audio.
 * Used to distinguish real caller speech from continuous PSTN background silence
 * when tracking conversational inactivity.
 */
export function computePcm16Rms(pcmBytes: Uint8Array): number {
  const sampleCount = Math.floor(pcmBytes.byteLength / 2);
  if (sampleCount === 0) return 0;
  const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, sampleCount * 2);
  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sumSquares += sample * sample;
  }
  return Math.min(1, Math.sqrt(sumSquares / sampleCount));
}

/**
 * Computes how long (ms) to wait for the telephony stream to finish playing all buffered
 * closing audio chunks before closing the WebSocket as a fallback if no checkpoint ack arrives.
 */
export function computeGoodbyePlaybackWaitMs(params: {
  playbackDrainEndMs: number;
  nowMs: number;
  safetyTailMs?: number;
  minWaitMs?: number;
  maxWaitMs?: number;
}): number {
  const safetyTail = params.safetyTailMs ?? 1200;
  const minWait = params.minWaitMs ?? 1500;
  const maxWait = params.maxWaitMs ?? 15_000;
  const remainingMs = Math.max(0, params.playbackDrainEndMs - params.nowMs);
  return Math.max(minWait, Math.min(maxWait, Math.round(remainingMs + safetyTail)));
}

/**
 * Reassembles Gemini Live streaming transcription fragments (`inputTranscription` / `outputTranscription`)
 * without breaking subword chunks like `"Good"` + `"bye!"` or `"नम"` + `"स्ते"` into corrupted spaced text.
 */
export function mergeTranscriptionChunk(existing: string, incoming: string): string {
  if (!incoming) return existing;
  if (!existing) return incoming;
  return `${existing}${incoming}`.replace(/[ \t]{2,}/g, ' ');
}

// Direct customer requests to stop calling / opt out / mark Do Not Disturb (DND)
const CUSTOMER_DND_STOP_PATTERNS: RegExp[] = [
  /\b(stop\s+calling(?:\s+me)?|don'?t\s+call(?:\s+me)?(?:\s+again)?|do\s+not\s+call(?:\s+me)?(?:\s+again)?|never\s+call(?:\s+me)?\s+again)\b/i,
  /\b(remove\s+(?:my\s+)?(?:number|contact)|delete\s+(?:my\s+)?number|take\s+me\s+off\s+(?:your\s+|the\s+)?list|put\s+me\s+on\s+dnd|add\s+me\s+to\s+dnd|opt\s*out|unsubscribe)\b/i,
  /\b((?:dobara|phir\s+se|wapas|aage\s+se)\s+call\s+mat\s+(?:karna|karo|kijiye)|call\s+mat\s+(?:karna|karo|kijiye)|phone\s+mat\s+(?:karna|karo|kijiye)|number\s+(?:hatao|hata\s+do|delete\s+kar\s+do|remove\s+kar\s+do))\b/i,
  /(कॉल\s*मत\s*(?:करना|करो|कीजिए)|फोन\s*मत\s*(?:करना|करो|कीजिए)|दोबारा\s*कॉल\s*मत|नंबर\s*(?:हटाओ|हटा\s*दो|डिलीट)|डीएनडी|लिस्ट\s*से\s*हटा)/u,
];

// Direct customer commands telling the agent to hang up / cut / disconnect the call immediately
const CUSTOMER_EXPLICIT_HANGUP_PATTERNS: RegExp[] = [
  ...CUSTOMER_DND_STOP_PATTERNS,
  /\b(hang\s*up(?:\s+(?:the\s+)?(?:call|phone))?|please\s+hang\s*up|you\s+can\s+hang\s*up)\b/i,
  /\b(end\s+(?:the\s+)?call|end\s+it|disconnect(?:\s+(?:the\s+)?(?:call|phone|now))?|drop\s+(?:the\s+)?call|terminate\s+(?:the\s+)?call|close\s+(?:the\s+)?call)\b/i,
  /\b(cut\s+(?:the\s+)?(?:call|phone)|put\s+(?:the\s+)?phone\s+down)\b/i,
  /\b(call\s+(?:kat|kaat|cut|band|end|disconnect|rakh)\s*(?:kar|karo|do|dijiye|de)?|phone\s+(?:rakh|rakho|rakhta|rakhti|kaat|kat|cut|band)\s*(?:kar|karo|do|dijiye|de)?)\b/i,
  /\b((?:kaat|kat|rakh)\s*(?:do|dijiye|de)|rakho|(?:cut|band|disconnect|end|hang\s*up)\s+kar\s*(?:do|dijiye|de|o)?|(?:cut|band)\s+karo)\b/i,
  /(कॉल\s*(?:काट|कट|बंद|रख|खत्म|समाप्त|एंड|डिस्कनेक्ट)|फोन\s*(?:काट|कट|बंद|रख)|(?:काट|रख)\s*(?:दो|दीजिए|दे)|रखो|रखता\s*हूँ|रखती\s*हूँ|(?:कट|बंद|डिस्कनेक्ट|एंड)\s*कर\s*(?:दो|दीजिए|दे|ो)|(?:कट|बंद)\s*करो|हैंग\s*अप)/u,
];

// Customer intent patterns indicating genuine farewell, busy/not-interested opt-out, or completion
const CUSTOMER_STRONG_FAREWELL_PATTERNS: RegExp[] = [
  ...CUSTOMER_EXPLICIT_HANGUP_PATTERNS,
  /\b(bye|bye\s*bye|goodbye|good\s*bye|see\s+you|take\s+care|have\s+a\s+(?:good|great|nice)\s+(?:day|evening|night))\b/i,
  /\b(good\s*night|alvida|khuda\s*hafiz|allah\s*hafiz)\b/i,
  /\b(rakhta\s+h[uo]o?n|rakhti\s+h[uo]o?n|chalo\s+(?:bye|theek\s+hai)|chaliye\s+(?:bye|theek\s+hai)|theek\s+hai\s+bye|ok\s+bye|okay\s+bye|accha\s+bye|achha\s+bye|thanks?\s+bye|thank\s+you\s+bye)\b/i,
  /\b(not\s+interested|don'?t\s+call|do\s+not\s+call|remove\s+my\s+number|wrong\s+number|nahi\s+chahiye|nahin\s+chahiye)\b/i,
  /\b(i'?m\s+busy|busy\s+right\s+now|call\s+(?:me\s+)?later|abhi\s+busy|baad\s+mein\s+(?:call|baat)|time\s+nahi|abhi\s+time\s+nahi)\b/i,
  /\b(that'?s\s+all|nothing\s+else|no\s+more\s+questions|bas\s+itna\s+hi|aur\s+kuch\s+nahi|bas\s+ho\s+gaya|all\s+done|we'?re\s+done)\b/i,
  /(अलविदा|बाय|गुड\s*बाय|अभी\s*व्यस्त|बाद\s*में\s*(?:कॉल|बात)|दिलचस्पी\s*नहीं|नहीं\s*चाहिए|इतना\s*ही\s*था|और\s*कुछ\s*नहीं|हो\s*गया)/u,
];

// Mild customer completion acknowledgments (trigger end when paired with a clear agent closing)
const ACK_TOKEN =
  '(?:ok|okay|thanks|thank\\s+you|thx|done|got\\s+it|understood|sure|fine|no|nope|nahi|nahin|ji|haan|theek\\s+hai|thik\\s+hai|shukriya|dhanyavad|dhanyawad|accha|achha|namaste|जी|हाँ|ठीक\\s*है|धन्यवाद|शुक्रिया|नहीं|अच्छा|नमस्ते)';
const CUSTOMER_COMPLETION_ACK_PATTERNS: RegExp[] = [
  new RegExp(`^\\s*${ACK_TOKEN}(?:[\\s,!।.]+${ACK_TOKEN}){0,3}[.!?,।\\s]*$`, 'iu'),
];

// Strong decisive agent farewells (clearly terminate the call after >=1 customer turn even if PSTN ASR clipped customer's last word)
const AGENT_DECISIVE_FAREWELL_PATTERNS: RegExp[] = [
  /\b(goodbye|good\s*bye|bye\s*bye|bye[!.,]?|have\s+a\s+(?:wonderful|great|good|nice|lovely|pleasant)\s+(?:day|evening|night|time|ahead|one)|take\s+care)\b/i,
  /\b(ending\s+the\s+call|disconnecting\s+now|hanging\s+up\s+now|talk\s+to\s+you\s+later|speak\s+with\s+you\s+later|will\s+call\s+you\s+later)\b/i,
  /\b(aapka\s+din\s+shubh\s+ho|din\s+shubh\s+ho|phir\s+baat\s+hogi|baad\s+mein\s+baat\s+karte|alvida|apna\s+khayal\s+rakhiye|khayal\s+rakhna)\b/i,
  /(आपका\s*दिन\s*शुभ\s*हो|दिन\s*शुभ\s*हो|शुभ\s*दिन|कॉल\s*(?:समाप्त|बंद|काट)|अलविदा|बाय|फिर\s*बात\s*होगी|फिर\s*मिलेंगे|अपना\s*ख्याल\s*रखिए|ध्यान\s*रखिए)/u,
];

// Broader polite agent closings (when paired with customer farewell or completion acknowledgment)
const AGENT_POLITE_CLOSING_PATTERNS: RegExp[] = [
  ...AGENT_DECISIVE_FAREWELL_PATTERNS,
  /\b(thank\s+you\s+for\s+your\s+time|thanks\s+for\s+your\s+time|thank\s+you\s+so\s+much|thanks\s+a\s+lot|namaste)\b/i,
  /\b(samay\s+dene\s+ke\s+liye\s+(?:dhanyavad|dhanyawad|shukriya|thank\s+you)|baat\s+karne\s+ke\s+liye\s+(?:dhanyavad|dhanyawad|shukriya|thank\s+you)|dhanyavad|dhanyawad|shukriya)\b/i,
  /(समय\s*देने\s*के\s*लिए\s*धन्यवाद|बात\s*करने\s*के\s*लिए\s*धन्यवाद|धन्यवाद|शुक्रिया|नमस्ते)/u,
];

// Guard against cutting off when the agent just asked an open question
const AGENT_STILL_ASKING_PATTERNS: RegExp[] = [
  /\?\s*$/,
  /\b(anything\s+else|can\s+i\s+help|would\s+you\s+like|good\s+time\s+to\s+talk|may\s+i\s+know|please\s+let\s+me\s+know|do\s+you\s+have\s+any)\b/i,
  /\b(kya\s+aap|kya\s+main|aur\s+koi\s+madad|aur\s+kuch\s+puchna|baat\s+kar\s+sakte)\b/i,
  /(क्या\s*आप|क्या\s*मैं|और\s*कोई\s*मदद|और\s*कुछ\s*जानना|उपलब्ध\s*हैं)/u,
];

export function isAgentStillAsking(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return false;
  return AGENT_STILL_ASKING_PATTERNS.some((re) => re.test(clean));
}

export function isCustomerDndStopRequest(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return false;
  return CUSTOMER_DND_STOP_PATTERNS.some((re) => re.test(clean));
}

export function isCustomerExplicitHangupRequest(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return false;
  return CUSTOMER_EXPLICIT_HANGUP_PATTERNS.some((re) => re.test(clean));
}

export function isCustomerFarewellOrCompletion(text: string): 'strong' | 'ack' | 'none' {
  const clean = (text || '').trim();
  if (!clean) return 'none';
  if (CUSTOMER_STRONG_FAREWELL_PATTERNS.some((re) => re.test(clean))) {
    return 'strong';
  }
  if (CUSTOMER_COMPLETION_ACK_PATTERNS.some((re) => re.test(clean))) {
    return 'ack';
  }
  return 'none';
}

export function isAgentPoliteClosing(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean || isAgentStillAsking(clean)) return false;
  return AGENT_POLITE_CLOSING_PATTERNS.some((re) => re.test(clean));
}

export function isAgentDecisiveFarewell(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean || isAgentStillAsking(clean)) return false;
  return AGENT_DECISIVE_FAREWELL_PATTERNS.some((re) => re.test(clean));
}

/**
 * Fallback multilingual transcript detector: confirms when the conversation has
 * genuinely progressed (at least 1 customer turn) AND the AI just finished delivering
 * a polite closing response, OR when the customer explicitly instructed the agent to hang up or mark DND.
 */
export function detectConversationEndFromTranscript(params: {
  latestCustomerText: string;
  latestAgentText: string;
  totalCustomerTurns: number;
  customerExplicitHangupRequested?: boolean;
  customerDndRequested?: boolean;
  agentAudioSent?: boolean;
}): { shouldEnd: boolean; reason: string | null } {
  const agentText = (params.latestAgentText || '').trim();
  const dndRequested =
    Boolean(params.customerDndRequested) || isCustomerDndStopRequest(params.latestCustomerText);
  if (dndRequested && (params.agentAudioSent || agentText.length > 0)) {
    return { shouldEnd: true, reason: 'customer_dnd_request' };
  }

  const explicitHangup =
    Boolean(params.customerExplicitHangupRequested) ||
    isCustomerExplicitHangupRequest(params.latestCustomerText);

  // 0. Receiver explicitly commanded the agent to hang up / cut the call / disconnect:
  // Always honor immediately after the agent finishes its brief closing turn (even if outputTranscription was missing or ended with '?').
  if (explicitHangup && (params.agentAudioSent || agentText.length > 0)) {
    return { shouldEnd: true, reason: 'customer_requested_hangup' };
  }

  if (params.totalCustomerTurns < 1) {
    return { shouldEnd: false, reason: null };
  }

  if (!agentText || isAgentStillAsking(agentText)) {
    return { shouldEnd: false, reason: null };
  }

  const customerIntent = isCustomerFarewellOrCompletion(params.latestCustomerText);

  // 1. Customer gave an explicit farewell / opt-out / "busy, call later" AND agent replied without asking a question
  if (customerIntent === 'strong') {
    return { shouldEnd: true, reason: 'customer_farewell_and_agent_closing' };
  }

  // 2. Customer gave a completion acknowledgment ("okay thanks", "जी ठीक है, धन्यवाद") AND agent gave a polite closing
  if (customerIntent === 'ack' && isAgentPoliteClosing(agentText)) {
    return { shouldEnd: true, reason: 'customer_completion_ack_and_agent_closing' };
  }

  // 3. Agent delivered a decisive standalone farewell ("Have a great day, goodbye!", "आपका दिन शुभ हो!") after >=1 customer turn
  if (isAgentDecisiveFarewell(agentText)) {
    return { shouldEnd: true, reason: 'agent_decisive_farewell' };
  }

  return { shouldEnd: false, reason: null };
}

/**
 * Builds the additional system instruction block teaching the Live voice model
 * to finish naturally, mark DND immediately when requested, and invoke `end_call`.
 */
export function buildCallTerminationInstruction(language: ConversationLanguage): string {
  const sampleClosing =
    language === 'Hindi'
      ? '"आपके समय के लिए धन्यवाद, आपका दिन शुभ हो। नमस्ते!"'
      : language === 'English'
        ? '"Thank you for your time, have a great day. Goodbye!"'
        : '"Aapke time ke liye thank you, have a great day. Bye!"';

  return (
    `Call disconnection & DND compliance rules (strict): ` +
    `1) Never end the call during your opening greeting or while the customer still has questions. ` +
    `2) If the customer asks you to stop calling, remove their number, or put them on Do Not Disturb (DND), apologize politely in ONE short sentence, confirm you will mark them DND and not call again, and immediately invoke \`end_call\` with \`reason: "customer_dnd_request"\` and \`mark_dnd: true\`. ` +
    `3) The moment the customer tells you to hang up, cut the call, disconnect, or end the call (e.g., "hang up", "end the call", "call kaat do", "phone rakh do", "band karo", "bye"), ` +
    `OR confirms the conversation is complete, OR says they are busy/not interested: ` +
    `immediately speak ONE short polite closing sentence in ${language} (for example: ${sampleClosing}) with NO follow-up questions, ` +
    `and immediately invoke the \`end_call\` tool so the phone line disconnects automatically right after your closing audio finishes playing.`
  );
}

/**
 * Builds a polite closing prompt sent to Gemini Live when the inactivity fallback triggers.
 */
export function buildInactivityClosingInstruction(language: ConversationLanguage): string {
  if (language === 'Hindi') {
    return 'ग्राहक काफी देर से कुछ नहीं बोल रहे हैं। कृपया एक छोटे और विनम्र वाक्य में कहें कि हम कॉल समाप्त कर रहे हैं और फिर कभी बात करेंगे, जैसे "लगता है आप अभी व्यस्त हैं, समय देने के लिए धन्यवाद। नमस्ते!" इसके बाद कोई सवाल न पूछें।';
  }
  if (language === 'English') {
    return 'The customer has been silent for a while. Please say one brief, polite closing sentence such as "It seems you may be busy right now. Thank you for your time, goodbye!" Do not ask any further questions.';
  }
  return 'Customer kaafi der se kuch nahi bol rahe hain. Kripya ek short aur polite closing line boliye jaise "Lagta hai aap abhi busy hain, aapke time ke liye thank you. Have a great day, bye!" Iske baad koi question mat puchiye.';
}
