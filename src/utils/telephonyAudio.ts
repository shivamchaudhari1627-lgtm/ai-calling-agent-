/**
 * Pure, provider-agnostic audio resampling, PCM chunking, XML escaping,
 * and telephony metadata helpers shared by the Express Voice bridge
 * and unit tests. Zero external dependencies.
 */

export type TelephonySampleRate = 8000 | 16000 | 24000;

/**
 * Linearly resamples mono 16-bit signed little-endian PCM between sample rates.
 * Used to convert telephony PCM (8 kHz / 16 kHz) <-> Voice AI 16 kHz input / 24 kHz output.
 */
export function resamplePcm16(
  input: Uint8Array,
  srcRate: number,
  dstRate: number
): Uint8Array {
  if (srcRate <= 0 || dstRate <= 0 || input.byteLength < 2) {
    return new Uint8Array(0);
  }
  if (srcRate === dstRate) {
    return new Uint8Array(input);
  }

  const srcSamples = Math.floor(input.byteLength / 2);
  if (srcSamples === 0) {
    return new Uint8Array(0);
  }

  const srcView = new DataView(input.buffer, input.byteOffset, srcSamples * 2);
  const dstSamples = Math.max(1, Math.round((srcSamples * dstRate) / srcRate));
  const outBytes = new Uint8Array(dstSamples * 2);
  const dstView = new DataView(outBytes.buffer);

  const ratio = dstSamples > 1 ? (srcSamples - 1) / (dstSamples - 1) : 0;

  for (let i = 0; i < dstSamples; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = srcView.getInt16(idx * 2, true);
    const s1 = idx + 1 < srcSamples ? srcView.getInt16((idx + 1) * 2, true) : s0;
    const interpolated = Math.round(s0 * (1 - frac) + s1 * frac);
    const clamped = Math.max(-32768, Math.min(32767, interpolated));
    dstView.setInt16(i * 2, clamped, true);
  }

  return outBytes;
}

/**
 * Trims whitespace and strips accidental wrapping single/double quotes from an env secret.
 */
export function cleanEnvValue(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let val = raw.trim();
  if (
    (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
    (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

/**
 * Escapes special XML characters to prevent XML injection in telephony control responses.
 */
export function escapeXml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Sanitizes values placed into delimited custom call metadata (pipes, commas, semicolons, newlines).
 */
export function sanitizeCustomFieldValue(raw?: string, maxLength: number = 80): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/[|=,;\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Formats an Indian or international phone number into clean E.164 format (`+91XXXXXXXXXX`).
 */
export function formatE164Phone(phone: string): string {
  const trimmed = String(phone || '').trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  if (trimmed.startsWith('+') && digits.length >= 7) {
    return `+${digits}`;
  }
  return digits ? `+${digits}` : trimmed;
}

export interface ParsedCustomField {
  rowNumber?: number;
  customerId?: string;
  sheetId?: string;
  mode?: 'outbound' | 'inbound';
  name?: string;
  phone?: string;
  language?: 'Hindi' | 'English' | 'Hinglish';
  voiceName?: string;
  callSid?: string;
}

/**
 * Parses `row=2|name=Priya Sharma|phone=+919820411209|lang=Hinglish|voice=Kore|...`
 * or comma/semicolon-separated Plivo `extra_headers` (`row=2,name=Priya Sharma;...`).
 */
export function parseCustomField(customField?: string): ParsedCustomField {
  const cleaned = cleanEnvValue(customField);
  if (!cleaned) return {};
  const result: ParsedCustomField = {};
  for (const part of cleaned.split(/[|;,]/)) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = cleanEnvValue(part.slice(0, eqIdx)).toLowerCase();
    const val = cleanEnvValue(part.slice(eqIdx + 1));
    if (!val) continue;
    if (key === 'row' || key === 'rownumber' || key === 'row_number') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 1) result.rowNumber = n;
    } else if (key === 'customerid' || key === 'customer_id' || key === 'id') {
      result.customerId = val;
    } else if (key === 'sheetid' || key === 'sheet_id' || key === 'spreadsheetid' || key === 'spreadsheet_id') {
      result.sheetId = val;
    } else if (key === 'callsid' || key === 'call_sid' || key === 'calluuid' || key === 'call_uuid') {
      result.callSid = val;
    } else if (key === 'mode' && (val.toLowerCase() === 'outbound' || val.toLowerCase() === 'inbound')) {
      result.mode = val.toLowerCase() as 'outbound' | 'inbound';
    } else if (key === 'name') {
      result.name = val;
    } else if (key === 'phone') {
      result.phone = val;
    } else if (key === 'lang' && (val === 'Hindi' || val === 'English' || val === 'Hinglish')) {
      result.language = val;
    } else if (key === 'voice') {
      result.voiceName = val;
    }
  }
  return result;
}

export interface CallModeResult {
  mode: 'outbound' | 'inbound';
  reason:
    | 'explicit_inbound'
    | 'outbound_metadata'
    | 'matched_active_outbound_call'
    | 'inbound_direct_call';
  callerPhone: string;
  hasOutboundMetadata: boolean;
  parsedCustom: ParsedCustomField;
}

/**
 * Determines whether an incoming telephony Media Stream `start` event belongs to an Outbound
 * campaign call or an Inbound customer booking call dialed directly to the virtual number.
 */
export function detectCallMode(params: {
  customRaw?: string;
  customParams?: Record<string, unknown>;
  from?: string;
  to?: string;
  hasMatchedOutboundRecord?: boolean;
}): CallModeResult {
  const parsedCustom = parseCustomField(params.customRaw);
  const extra =
    params.customParams && typeof params.customParams === 'object' ? params.customParams : {};

  const pickParam = (...keys: string[]): string => {
    for (const k of keys) {
      const v = extra[k];
      if (v !== undefined && v !== null && String(v).trim()) {
        return cleanEnvValue(String(v));
      }
    }
    return '';
  };

  if (!parsedCustom.rowNumber) {
    const rawRow = pickParam('rowNumber', 'row_number', 'row');
    const n = Number(rawRow);
    if (Number.isFinite(n) && n >= 1) parsedCustom.rowNumber = n;
  }
  if (!parsedCustom.customerId) {
    const cid = pickParam('customerId', 'customer_id');
    if (cid) parsedCustom.customerId = cid;
  }
  if (!parsedCustom.sheetId) {
    const sid = pickParam('sheetId', 'sheet_id', 'spreadsheetId', 'spreadsheet_id');
    if (sid) parsedCustom.sheetId = sid;
  }
  if (!parsedCustom.callSid) {
    const csid = pickParam('callSid', 'call_sid', 'callUuid', 'call_uuid');
    if (csid) parsedCustom.callSid = csid;
  }
  if (!parsedCustom.mode) {
    const rawMode = pickParam('mode', 'callDirection', 'call_direction').toLowerCase();
    if (rawMode === 'outbound' || rawMode === 'inbound') {
      parsedCustom.mode = rawMode;
    }
  }
  if (!parsedCustom.language) {
    const rawLang = pickParam('lang', 'language');
    if (rawLang === 'Hindi' || rawLang === 'English' || rawLang === 'Hinglish') {
      parsedCustom.language = rawLang;
    }
  }
  if (!parsedCustom.voiceName) {
    const v = pickParam('voice', 'voiceName', 'voice_name');
    if (v) parsedCustom.voiceName = v;
  }

  const cleanFrom = cleanEnvValue(params.from);
  const cleanTo = cleanEnvValue(params.to);

  if (parsedCustom.mode === 'inbound') {
    return {
      mode: 'inbound',
      reason: 'explicit_inbound',
      callerPhone: cleanFrom || parsedCustom.phone || cleanTo || 'Unknown Caller',
      hasOutboundMetadata: false,
      parsedCustom,
    };
  }

  const hasOutboundMetadata = Boolean(
    parsedCustom.mode === 'outbound' ||
      parsedCustom.rowNumber !== undefined ||
      parsedCustom.customerId ||
      parsedCustom.sheetId
  );

  if (hasOutboundMetadata) {
    return {
      mode: 'outbound',
      reason: 'outbound_metadata',
      callerPhone: parsedCustom.phone || cleanFrom || cleanTo || '',
      hasOutboundMetadata: true,
      parsedCustom,
    };
  }

  if (params.hasMatchedOutboundRecord) {
    return {
      mode: 'outbound',
      reason: 'matched_active_outbound_call',
      callerPhone: cleanTo || cleanFrom || '',
      hasOutboundMetadata: false,
      parsedCustom,
    };
  }

  return {
    mode: 'inbound',
    reason: 'inbound_direct_call',
    callerPhone: cleanFrom || cleanTo || 'Unknown Caller',
    hasOutboundMetadata: false,
    parsedCustom,
  };
}

/**
 * Redacts any `?secret=...` or `?token=...` query parameter from a URL before logging.
 */
export function redactWsSecret(wsUrl: string): string {
  if (!wsUrl) return '';
  try {
    const parsed = new URL(wsUrl);
    if (parsed.searchParams.has('secret')) {
      parsed.searchParams.set('secret', 'REDACTED');
    }
    if (parsed.searchParams.has('token')) {
      parsed.searchParams.set('token', 'REDACTED');
    }
    return parsed.toString();
  } catch {
    return wsUrl.replace(/([?&](?:secret|token)=)[^&]+/gi, '$1REDACTED');
  }
}

/**
 * Resolves the public `wss://` Media Stream WebSocket URL for telephony streaming.
 * Prefers explicit configured WS URL, then incoming public HTTP host, then APP_URL.
 * Automatically appends `?secret=<wsSecret>` when provided.
 */
export function resolveDynamicStreamWsUrl(params: {
  configuredWsUrl?: string;
  requestHost?: string;
  appUrl?: string;
  wsSecret?: string;
  defaultPath?: string;
}): string {
  const defaultPath = params.defaultPath || '/ws/telephony-stream';
  const appendSecret = (urlStr: string): string => {
    if (!urlStr) return '';
    const secret = cleanEnvValue(params.wsSecret);
    if (!secret) return urlStr;
    try {
      const parsed = new URL(urlStr);
      parsed.searchParams.set('secret', secret);
      return parsed.toString();
    } catch {
      const sep = urlStr.includes('?') ? '&' : '?';
      return `${urlStr}${sep}secret=${encodeURIComponent(secret)}`;
    }
  };

  const explicitWs = cleanEnvValue(params.configuredWsUrl).replace(/\/+$/, '');
  if (/^wss?:\/\//i.test(explicitWs)) {
    return appendSecret(explicitWs);
  }

  const rawHost = String(params.requestHost || '').split(',')[0].trim();
  const safeHost = rawHost.replace(/[^a-zA-Z0-9.:-]/g, '');
  const isLocalHost =
    !safeHost ||
    safeHost.startsWith('localhost') ||
    safeHost.startsWith('127.0.0.1') ||
    safeHost.startsWith('0.0.0.0');
  const isAiStudioPreviewHost = /^ais-(?:dev|pre)-/i.test(safeHost);

  if (safeHost && !isLocalHost && !isAiStudioPreviewHost) {
    return appendSecret(`wss://${safeHost}${defaultPath}`);
  }

  const cleanAppUrl = cleanEnvValue(params.appUrl).replace(/\/+$/, '');
  if (cleanAppUrl) {
    const wsBase = cleanAppUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return appendSecret(`${wsBase}${defaultPath}`);
  }

  return safeHost ? appendSecret(`wss://${safeHost}${defaultPath}`) : '';
}

/**
 * Buffers mono 16-bit PCM audio into clean 20 ms frame multiples for bidirectional
 * telephony streaming (`playAudio` in Plivo).
 */
export class PcmStreamChunker {
  private readonly frameBytes: number;
  private readonly chunkBytes: number;
  private readonly minFlushBytes: number;
  private buffer: Uint8Array = new Uint8Array(0);

  constructor(sampleRate: number = 16000, chunkMs: number = 100, minFlushBytes: number = 0) {
    const safeRate: TelephonySampleRate =
      sampleRate === 16000 || sampleRate === 24000 ? sampleRate : 8000;
    // 20 ms frame = sampleRate * 0.02 * 2 bytes per Int16 sample (320 B @ 8 kHz, 640 B @ 16 kHz)
    this.frameBytes = Math.round(safeRate * 0.02) * 2;
    const framesPerChunk = Math.max(1, Math.round(chunkMs / 20));
    this.chunkBytes = this.frameBytes * framesPerChunk;
    this.minFlushBytes =
      minFlushBytes > 0
        ? Math.ceil(minFlushBytes / this.frameBytes) * this.frameBytes
        : this.frameBytes;
  }

  push(pcmBytes: Uint8Array): Uint8Array[] {
    if (pcmBytes.byteLength === 0) return [];
    const combined = new Uint8Array(this.buffer.byteLength + pcmBytes.byteLength);
    combined.set(this.buffer, 0);
    combined.set(pcmBytes, this.buffer.byteLength);

    const out: Uint8Array[] = [];
    let offset = 0;
    while (offset + this.chunkBytes <= combined.byteLength) {
      out.push(combined.slice(offset, offset + this.chunkBytes));
      offset += this.chunkBytes;
    }
    this.buffer = combined.slice(offset);
    return out;
  }

  /**
   * Flushes any trailing buffered PCM audio, zero-padding to a clean 20 ms frame multiple.
   */
  flush(): Uint8Array | null {
    if (this.buffer.byteLength === 0) return null;
    const remainder = this.buffer.byteLength % this.frameBytes;
    const frameAligned =
      remainder === 0
        ? this.buffer.byteLength
        : this.buffer.byteLength + (this.frameBytes - remainder);
    const paddedLen = Math.max(this.minFlushBytes, frameAligned);
    const padded = new Uint8Array(paddedLen);
    padded.set(this.buffer, 0);
    this.buffer = new Uint8Array(0);
    return padded;
  }

  clear(): void {
    this.buffer = new Uint8Array(0);
  }
}
