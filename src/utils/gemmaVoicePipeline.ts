/**
 * Pure audio framing, VAD utterance endpointing, streaming sentence segmentation,
 * and Gemma 4 JSON/tool-call parsing helpers shared by the STT -> Gemma 4 -> TTS
 * voice pipeline and unit tests. Zero external dependencies.
 */

import { computePcm16Rms } from './callTermination.ts';

/**
 * Wraps mono/stereo 16-bit signed little-endian PCM bytes in a standard 44-byte RIFF/WAVE header.
 */
export function pcm16ToWavBuffer(
  pcmBytes: Uint8Array,
  sampleRate: number = 16000,
  channels: number = 1
): Uint8Array {
  const safeRate = Math.max(8000, Math.round(sampleRate || 16000));
  const safeChannels = Math.max(1, Math.min(2, Math.round(channels || 1)));
  const bitsPerSample = 16;
  const blockAlign = (safeChannels * bitsPerSample) / 8;
  const byteRate = safeRate * blockAlign;
  const dataSize = pcmBytes.byteLength - (pcmBytes.byteLength % 2);

  const out = new Uint8Array(44 + dataSize);
  const view = new DataView(out.buffer);

  // "RIFF"
  out[0] = 0x52;
  out[1] = 0x49;
  out[2] = 0x46;
  out[3] = 0x46;
  view.setUint32(4, 36 + dataSize, true);
  // "WAVE"
  out[8] = 0x57;
  out[9] = 0x41;
  out[10] = 0x56;
  out[11] = 0x45;
  // "fmt "
  out[12] = 0x66;
  out[13] = 0x6d;
  out[14] = 0x74;
  out[15] = 0x20;
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM linear quantization
  view.setUint16(22, safeChannels, true);
  view.setUint32(24, safeRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  // "data"
  out[36] = 0x64;
  out[37] = 0x61;
  out[38] = 0x74;
  out[39] = 0x61;
  view.setUint32(40, dataSize, true);

  if (dataSize > 0) {
    out.set(pcmBytes.subarray(0, dataSize), 44);
  }
  return out;
}

/**
 * Strips a RIFF/WAVE header if present (returning raw PCM16 sample bytes),
 * or returns raw PCM16 bytes unchanged.
 */
export function stripWavHeaderIfPresent(audioBytes: Uint8Array): {
  pcmBytes: Uint8Array;
  sampleRate: number | null;
} {
  if (
    audioBytes.byteLength >= 44 &&
    audioBytes[0] === 0x52 &&
    audioBytes[1] === 0x49 &&
    audioBytes[2] === 0x46 &&
    audioBytes[3] === 0x46 &&
    audioBytes[8] === 0x57 &&
    audioBytes[9] === 0x41 &&
    audioBytes[10] === 0x56 &&
    audioBytes[11] === 0x45
  ) {
    const view = new DataView(audioBytes.buffer, audioBytes.byteOffset, audioBytes.byteLength);
    const sampleRate = view.getUint32(24, true) || null;
    // Locate the 'data' subchunk safely (handles extended fmt headers or metadata chunks)
    let offset = 12;
    while (offset + 8 <= audioBytes.byteLength) {
      const id =
        String.fromCharCode(
          audioBytes[offset],
          audioBytes[offset + 1],
          audioBytes[offset + 2],
          audioBytes[offset + 3]
        );
      const chunkSize = view.getUint32(offset + 4, true);
      if (id === 'data') {
        const start = offset + 8;
        const end = Math.min(audioBytes.byteLength, start + chunkSize);
        const evenLen = Math.max(0, end - start - ((end - start) % 2));
        return {
          pcmBytes: audioBytes.subarray(start, start + evenLen),
          sampleRate,
        };
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    return {
      pcmBytes: audioBytes.subarray(44),
      sampleRate,
    };
  }
  return { pcmBytes: audioBytes, sampleRate: null };
}

/**
 * Cleans Gemma 4 output text before parsing JSON:
 * strips optional `<thought>...</thought>` blocks, markdown code fences, and trailing commentary.
 */
export function extractJsonObjectFromText<T = Record<string, unknown>>(rawText: string): T {
  const withoutThought = String(rawText || '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .trim();

  const fenceMatch = withoutThought.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1] : withoutThought).trim();

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const firstBracket = candidate.indexOf('[');
    let start = -1;
    let end = -1;
    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      start = firstBrace;
      end = candidate.lastIndexOf('}');
    } else if (firstBracket !== -1) {
      start = firstBracket;
      end = candidate.lastIndexOf(']');
    }
    if (start !== -1 && end > start) {
      const sliced = candidate.slice(start, end + 1);
      return JSON.parse(sliced) as T;
    }
    throw new Error('Gemma response did not contain valid JSON.');
  }
}

/**
 * Cleans spoken text for natural Text-to-Speech synthesis (removes markdown, asterisks,
 * internal thought tags, and excessive whitespace while preserving Hindi Devanagari & punctuation).
 */
export function sanitizeSpokenTextForTts(raw: string): string {
  return String(raw || '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Buffers streamed Gemma 4 text tokens and yields complete, speakable sentences immediately
 * so TTS begins speaking sentence 1 before sentence 2 finishes generating.
 */
export class SentenceStreamBuffer {
  private buffer = '';
  private readonly minSentenceChars: number;
  private readonly maxBufferChars: number;

  constructor(options?: { minSentenceChars?: number; maxBufferChars?: number }) {
    this.minSentenceChars = Math.max(8, options?.minSentenceChars ?? 16);
    this.maxBufferChars = Math.max(60, options?.maxBufferChars ?? 220);
  }

  push(chunk: string): string[] {
    if (!chunk) return [];
    this.buffer += chunk;
    const ready: string[] = [];

    // Strip any complete <thought>...</thought> blocks if emitted inline
    this.buffer = this.buffer.replace(/<thought>[\s\S]*?<\/thought>/gi, '');

    // If inside an unclosed <thought> block, hold until closed
    if (/<thought>/i.test(this.buffer) && !/<\/thought>/i.test(this.buffer)) {
      return [];
    }

    while (this.buffer.length > 0) {
      // Split at natural sentence boundaries (. ? ! । \n)
      const match = this.buffer.match(/([.?!।\n]+)(\s+|$)/);
      if (match && match.index !== undefined) {
        const endIdx = match.index + match[1].length;
        const candidate = this.buffer.slice(0, endIdx);
        // Avoid splitting tiny abbreviations like "Dr." or "Rs."
        const cleaned = sanitizeSpokenTextForTts(candidate);
        if (cleaned.length >= this.minSentenceChars || match[1].includes('\n') || match[1].includes('?') || match[1].includes('!')) {
          this.buffer = this.buffer.slice(endIdx).replace(/^\s+/, '');
          if (cleaned) ready.push(cleaned);
          continue;
        }
      }

      // Soft split if a single long clause exceeds maxBufferChars
      if (this.buffer.length >= this.maxBufferChars) {
        const sliceWindow = this.buffer.slice(0, this.maxBufferChars);
        const commaIdx = Math.max(sliceWindow.lastIndexOf(','), sliceWindow.lastIndexOf(';'));
        const spaceIdx = sliceWindow.lastIndexOf(' ');
        const splitAt = commaIdx >= this.minSentenceChars ? commaIdx + 1 : spaceIdx > 0 ? spaceIdx : this.maxBufferChars;
        const part = sanitizeSpokenTextForTts(this.buffer.slice(0, splitAt));
        this.buffer = this.buffer.slice(splitAt).replace(/^\s+/, '');
        if (part) ready.push(part);
        continue;
      }

      break;
    }

    return ready;
  }

  flush(): string | null {
    const cleaned = sanitizeSpokenTextForTts(this.buffer);
    this.buffer = '';
    return cleaned || null;
  }

  clear(): void {
    this.buffer = '';
  }
}

/**
 * Splits a completed agent response into at most 1 TTS chunk for normal turns (<= maxChunkChars)
 * so punctuation like `!` or `?` never triggers multiple redundant TTS quota calls per turn.
 */
export function splitTextForCoalescedTts(rawText: string, maxChunkChars = 420): string[] {
  const cleaned = sanitizeSpokenTextForTts(rawText);
  if (!cleaned) return [];
  const limit = Math.max(120, maxChunkChars);
  if (cleaned.length <= limit) return [cleaned];

  const chunks: string[] = [];
  let remaining = cleaned;
  while (remaining.length > limit) {
    const window = remaining.slice(0, limit);
    const sentenceBreak = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('? '),
      window.lastIndexOf('! '),
      window.lastIndexOf('। ')
    );
    const commaBreak = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '));
    const spaceBreak = window.lastIndexOf(' ');
    const cut =
      sentenceBreak >= Math.floor(limit * 0.4)
        ? sentenceBreak + 1
        : commaBreak >= Math.floor(limit * 0.4)
          ? commaBreak + 1
          : spaceBreak > 0
            ? spaceBreak
            : limit;
    const part = remaining.slice(0, cut).trim();
    if (part) chunks.push(part);
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export interface UtteranceDetectorOptions {
  sampleRate?: number;
  minSpeechRms?: number;
  bargeInSpeechRms?: number;
  speechOnsetMs?: number;
  silenceHangoverMs?: number;
  maxUtteranceMs?: number;
  preRollMs?: number;
}

export interface UtteranceFeedResult {
  utterance: Uint8Array | null;
  speechStarted: boolean;
  bargeInTriggered: boolean;
  speechActive: boolean;
  rms: number;
}

/**
 * Energy + adaptive noise floor Voice Activity Detector & endpointing state machine
 * for 16 kHz mono Int16 PCM streams (works identically for Exotel PSTN and Browser Mic).
 */
export class UtteranceEndpointDetector {
  private readonly sampleRate: number;
  private readonly minSpeechRms: number;
  private readonly bargeInSpeechRms: number;
  private readonly speechOnsetMs: number;
  private readonly silenceHangoverMs: number;
  private readonly maxUtteranceMs: number;
  private readonly preRollMaxBytes: number;

  private noiseFloorRms = 0.008;
  private preRollFrames: Uint8Array[] = [];
  private preRollBytes = 0;
  private candidateFrames: Uint8Array[] = [];
  private candidateSpeechMs = 0;
  private utteranceFrames: Uint8Array[] = [];
  private utteranceBytes = 0;
  private silenceAccumMs = 0;
  private inSpeech = false;

  constructor(options?: UtteranceDetectorOptions) {
    this.sampleRate = options?.sampleRate ?? 16000;
    this.minSpeechRms = options?.minSpeechRms ?? 0.022;
    this.bargeInSpeechRms = options?.bargeInSpeechRms ?? 0.052;
    this.speechOnsetMs = options?.speechOnsetMs ?? 80;
    this.silenceHangoverMs = options?.silenceHangoverMs ?? 680;
    this.maxUtteranceMs = options?.maxUtteranceMs ?? 12_000;
    const preRollMs = options?.preRollMs ?? 280;
    this.preRollMaxBytes = Math.round((this.sampleRate * 2 * preRollMs) / 1000);
  }

  feed(
    pcm16k: Uint8Array,
    options?: { agentSpeaking?: boolean }
  ): UtteranceFeedResult {
    if (!pcm16k || pcm16k.byteLength < 2) {
      return {
        utterance: null,
        speechStarted: false,
        bargeInTriggered: false,
        speechActive: this.inSpeech,
        rms: 0,
      };
    }

    const frameCopy = new Uint8Array(pcm16k);
    const frameMs = (frameCopy.byteLength / (this.sampleRate * 2)) * 1000;
    const rms = computePcm16Rms(frameCopy);

    // Raise onset threshold while agent audio is draining so mild speakerphone/PSTN echo
    // does not false-trigger barge-in, while real human interruption still stops TTS quickly.
    const activeThreshold = options?.agentSpeaking
      ? Math.max(this.bargeInSpeechRms, this.noiseFloorRms * 2.8)
      : Math.max(this.minSpeechRms, this.noiseFloorRms * 2.1);

    const isVoiceFrame = rms >= activeThreshold;
    let speechStarted = false;
    let bargeInTriggered = false;

    if (!this.inSpeech) {
      if (isVoiceFrame) {
        this.candidateFrames.push(frameCopy);
        this.candidateSpeechMs += frameMs;
        if (this.candidateSpeechMs >= this.speechOnsetMs) {
          this.inSpeech = true;
          speechStarted = true;
          bargeInTriggered = Boolean(options?.agentSpeaking);
          this.silenceAccumMs = 0;
          this.utteranceFrames = [...this.preRollFrames, ...this.candidateFrames];
          this.utteranceBytes =
            this.preRollBytes +
            this.candidateFrames.reduce((sum, f) => sum + f.byteLength, 0);
          this.preRollFrames = [];
          this.preRollBytes = 0;
          this.candidateFrames = [];
          this.candidateSpeechMs = 0;
        }
      } else {
        // Adapt ambient noise floor gently during idle silence
        this.noiseFloorRms = this.noiseFloorRms * 0.92 + Math.min(rms, 0.04) * 0.08;
        if (this.candidateFrames.length > 0) {
          for (const f of this.candidateFrames) this.pushPreRoll(f);
          this.candidateFrames = [];
          this.candidateSpeechMs = 0;
        }
        this.pushPreRoll(frameCopy);
      }
      return {
        utterance: null,
        speechStarted,
        bargeInTriggered,
        speechActive: this.inSpeech,
        rms,
      };
    }

    // Currently inside an active spoken utterance
    this.utteranceFrames.push(frameCopy);
    this.utteranceBytes += frameCopy.byteLength;

    const continuationThreshold = Math.max(this.minSpeechRms * 0.78, this.noiseFloorRms * 1.7);
    if (rms >= continuationThreshold) {
      this.silenceAccumMs = 0;
    } else {
      this.silenceAccumMs += frameMs;
    }

    const totalUtteranceMs = (this.utteranceBytes / (this.sampleRate * 2)) * 1000;
    if (this.silenceAccumMs >= this.silenceHangoverMs || totalUtteranceMs >= this.maxUtteranceMs) {
      const completed = this.flush();
      return {
        utterance: completed,
        speechStarted: false,
        bargeInTriggered: false,
        speechActive: false,
        rms,
      };
    }

    return {
      utterance: null,
      speechStarted: false,
      bargeInTriggered: false,
      speechActive: true,
      rms,
    };
  }

  flush(): Uint8Array | null {
    if (!this.inSpeech && this.utteranceFrames.length === 0) {
      return null;
    }
    const merged = new Uint8Array(this.utteranceBytes);
    let offset = 0;
    for (const chunk of this.utteranceFrames) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    this.inSpeech = false;
    this.utteranceFrames = [];
    this.utteranceBytes = 0;
    this.silenceAccumMs = 0;
    this.candidateFrames = [];
    this.candidateSpeechMs = 0;
    return merged.byteLength >= 320 ? merged : null;
  }

  reset(): void {
    this.preRollFrames = [];
    this.preRollBytes = 0;
    this.candidateFrames = [];
    this.candidateSpeechMs = 0;
    this.utteranceFrames = [];
    this.utteranceBytes = 0;
    this.silenceAccumMs = 0;
    this.inSpeech = false;
  }

  private pushPreRoll(frame: Uint8Array): void {
    this.preRollFrames.push(frame);
    this.preRollBytes += frame.byteLength;
    while (this.preRollBytes > this.preRollMaxBytes && this.preRollFrames.length > 1) {
      const removed = this.preRollFrames.shift();
      if (removed) this.preRollBytes -= removed.byteLength;
    }
  }
}

const TRANSCRIPT_NOISE_REGEX =
  /^[\s.,!?'"`*()\[\]\-]+$|^(?:\[?(?:silence|noise|inaudible|music|static|blank_audio|crosstalk)\]?)$/i;

/**
 * Filters empty/noise STT outputs so PSTN static never triggers spurious Gemma 4 turns.
 */
export function sanitizeSttTranscript(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/\[(?:silence|noise|inaudible|music|static|blank_audio)\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || TRANSCRIPT_NOISE_REGEX.test(cleaned)) {
    return '';
  }
  return cleaned;
}

/**
 * Identifies empty or malformed model outputs (truncated JSON, blank stream, parse errors)
 * that warrant an immediate retry or model failover.
 */
export function isEmptyOrMalformedResponseError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /did not contain valid JSON|empty response|empty stream|unexpected end of json|unexpected token|unterminated string in json/i.test(
    msg
  );
}

/**
 * Identifies transient upstream capacity spikes (HTTP 503 high demand, 429, 5xx),
 * network stalls, timeouts, and empty/malformed responses safe for retry/failover.
 */
export function isTransientOrCapacityError(err: unknown): boolean {
  if (isEmptyOrMalformedResponseError(err)) return true;
  const name = err instanceof Error ? err.name : '';
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /\b(408|429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|high demand|overloaded|try again later|ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|socket hang up|fetch failed|UND_ERR_CONNECT_TIMEOUT|UND_ERR_BODY_TIMEOUT|timed out|aborted/i.test(
    msg
  );
}

/**
 * Detects rate/daily quota exhaustion (HTTP 429 with daily cap or multi-second cooldown)
 * where retrying the same model immediately is futile and we should fail over immediately.
 */
export function isQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /RESOURCE_EXHAUSTED|requests per day|requests per minute|rate limit exceeded|quota exceeded|daily limit|retry in (?:\d+[hm]|(?:[1-9]\d|\d{3,})(?:\.\d+)?s)/i.test(
    msg
  );
}

/**
 * Computes exponential backoff with +-30% jitter (capped at maxDelayMs) to avoid thundering herds.
 */
export function computeExponentialJitterDelayMs(
  attempt: number,
  options?: {
    baseDelayMs?: number;
    maxDelayMs?: number;
    randomFn?: () => number;
  }
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const base = Math.max(50, options?.baseDelayMs ?? 450);
  const maxDelay = Math.max(base, options?.maxDelayMs ?? 8000);
  const rand = options?.randomFn ? options.randomFn() : Math.random();
  const clampedRand = Math.max(0, Math.min(1, rand));
  const exp = Math.min(maxDelay, base * Math.pow(2, safeAttempt));
  const jitterFactor = 0.7 + clampedRand * 0.6; // [0.7, 1.3]
  return Math.max(50, Math.min(maxDelay, Math.round(exp * jitterFactor)));
}

/**
 * Unwraps nested Google GenAI / HTTP JSON error envelopes into a concise human-readable message.
 */
export function formatReadableGemmaError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown AI error');
  let text = raw.trim();
  for (let depth = 0; depth < 3; depth += 1) {
    try {
      const parsed = JSON.parse(text) as { error?: { message?: unknown } };
      if (parsed?.error?.message && typeof parsed.error.message === 'string') {
        text = parsed.error.message.trim();
        continue;
      }
    } catch {
      const idx = text.indexOf('{');
      if (idx > 0) {
        try {
          const parsed = JSON.parse(text.slice(idx)) as { error?: { message?: unknown } };
          if (parsed?.error?.message && typeof parsed.error.message === 'string') {
            text = parsed.error.message.trim();
            continue;
          }
        } catch {
          // stop unwrapping
        }
      }
    }
    break;
  }
  return text.slice(0, 280) || 'Temporary AI service error.';
}

