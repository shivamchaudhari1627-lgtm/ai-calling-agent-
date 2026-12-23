/**
 * Pure audio resampling & Exotel payload helpers shared by the Express Voicebot bridge
 * and unit tests. Zero external dependencies.
 */

/**
 * Linearly resamples mono 16-bit signed little-endian PCM between sample rates.
 * Used to convert Exotel 8kHz PCM <-> Gemini Live 16kHz input / 24kHz output.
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

const EXOTEL_HOSTNAME_REGEX = /^[a-z0-9-]+\.(?:in\.)?exotel\.com$/;

/**
 * Normalizes and strictly validates an Exotel API subdomain value.
 * Only official Exotel API hostnames (e.g. api.exotel.com, api.in.exotel.com) are allowed
 * so Basic Auth credentials can never be sent to arbitrary, loopback, or internal hosts.
 */
export function sanitizeExotelSubdomain(raw?: string): string | null {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.includes('@') || trimmed.includes(':') && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  const withoutScheme = trimmed.replace(/^https?:\/\//i, '');
  if (withoutScheme.includes('@') || withoutScheme.includes(':')) {
    return null;
  }
  const host = withoutScheme.replace(/\/.*$/, '');
  if (!EXOTEL_HOSTNAME_REGEX.test(host)) {
    return null;
  }
  return host;
}

/**
 * Sanitizes values placed into pipe-delimited Exotel CustomField metadata.
 */
export function sanitizeExotelCustomFieldValue(raw?: string, maxLength: number = 80): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/[|=\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Returns the ordered list of official Exotel API hostnames to try.
 * If EXOTEL_SUBDOMAIN is configured (e.g. api.exotel.com), tries it first and then
 * automatically falls back to the alternate regional cluster (api.in.exotel.com <-> api.exotel.com)
 * so accounts hosted in Mumbai vs Singapore never fail due to a subdomain mismatch.
 */
export function getExotelCandidateSubdomains(configured?: string): string[] {
  const defaults = ['api.in.exotel.com', 'api.exotel.com'];
  const explicit = sanitizeExotelSubdomain(configured);
  if (!explicit) return defaults;
  return [explicit, ...defaults.filter((host) => host !== explicit)];
}

/**
 * Builds the Exotel ExoML Voicebot flow URL matching the selected regional cluster.
 */
export function buildExotelFlowUrl(subdomain: string, sid: string, appId: string): string {
  const cleanSub = sanitizeExotelSubdomain(subdomain) || 'api.in.exotel.com';
  const myHost = cleanSub.includes('.in.exotel.com') ? 'my.in.exotel.com' : 'my.exotel.com';
  return `http://${myHost}/${encodeURIComponent(sid.trim())}/exoml/start_voice/${encodeURIComponent(
    appId.trim()
  )}`;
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
 * Builds ordered, deduplicated HTTP Basic Auth candidates for Exotel:
 * 1. Standard v1: API_KEY:API_TOKEN
 * 2. Legacy Exotel: SID:API_TOKEN
 * 3. Swapped-secret recovery: API_TOKEN:API_KEY
 */
export function getExotelAuthCandidates(params: {
  apiKey?: string;
  apiToken?: string;
  sid?: string;
}): Array<{ mode: 'key_token' | 'sid_token' | 'token_key'; header: string }> {
  const apiKey = cleanEnvValue(params.apiKey);
  const apiToken = cleanEnvValue(params.apiToken);
  const sid = cleanEnvValue(params.sid);

  const rawPairs: Array<{ mode: 'key_token' | 'sid_token' | 'token_key'; user: string; pass: string }> = [
    { mode: 'key_token', user: apiKey, pass: apiToken },
    { mode: 'sid_token', user: sid, pass: apiToken },
    { mode: 'token_key', user: apiToken, pass: apiKey },
  ];

  const seen = new Set<string>();
  const result: Array<{ mode: 'key_token' | 'sid_token' | 'token_key'; header: string }> = [];
  for (const pair of rawPairs) {
    if (!pair.user || !pair.pass) continue;
    const raw = `${pair.user}:${pair.pass}`;
    if (seen.has(raw)) continue;
    seen.add(raw);
    result.push({
      mode: pair.mode,
      header: Buffer.from(raw, 'utf8').toString('base64'),
    });
  }
  return result;
}

/**
 * Returns non-secret format warnings for Exotel credentials (never exposes secret values).
 */
export function inspectExotelCredentialFormat(params: {
  apiKey?: string;
  apiToken?: string;
  sid?: string;
}): string[] {
  const apiKey = cleanEnvValue(params.apiKey);
  const apiToken = cleanEnvValue(params.apiToken);
  const sid = cleanEnvValue(params.sid);
  const warnings: string[] = [];

  if (apiKey && apiToken && apiKey === apiToken) {
    warnings.push('EXOTEL_API_KEY and EXOTEL_API_TOKEN are identical (they must be two different values from Exotel API Settings).');
  }
  if (sid && (sid.includes('http') || sid.includes('/') || sid.includes('@') || /\s/.test(sid))) {
    warnings.push('EXOTEL_SID looks like a URL or email instead of your short Exotel Account SID (e.g. yourcompany1).');
  }
  if (apiKey && /^\d{4}-\d{4}-\d{2}$/.test(apiKey)) {
    warnings.push('EXOTEL_API_KEY looks like a Trial verification PIN instead of the 40-character Exotel API Key.');
  }
  if (apiToken && /^\d{4}-\d{4}-\d{2}$/.test(apiToken)) {
    warnings.push('EXOTEL_API_TOKEN looks like a Trial verification PIN instead of the 40-character Exotel API Token.');
  }
  if (apiKey && apiKey.length < 16) {
    warnings.push(`EXOTEL_API_KEY is unusually short (${apiKey.length} chars; Exotel API keys are normally 40 characters).`);
  }
  if (apiToken && apiToken.length < 16) {
    warnings.push(`EXOTEL_API_TOKEN is unusually short (${apiToken.length} chars; Exotel API tokens are normally 40 characters).`);
  }
  return warnings;
}

/**
 * Formats an Exotel REST API failure into a clear, actionable message for the user
 * while keeping the underlying Exotel reason visible.
 */
export function explainExotelError(params: {
  subdomain: string;
  httpStatus: number;
  rawMessage: string;
  callerId?: string;
  appId?: string;
  formatWarnings?: string[];
}): string {
  const { subdomain, httpStatus, rawMessage, callerId, appId, formatWarnings = [] } = params;
  const cleanMsg = (rawMessage || `HTTP ${httpStatus}`).replace(/\s+/g, ' ').trim().slice(0, 260);
  const lower = cleanMsg.toLowerCase();

  if (httpStatus === 401 || lower.includes('unauthorized') || lower.includes('authentication')) {
    const hint = formatWarnings.length > 0 ? ` Detected issue: ${formatWarnings.join(' ')}` : '';
    return `Exotel authentication failed on both Singapore (api.exotel.com) and Mumbai (api.in.exotel.com) clusters (HTTP ${httpStatus}: ${cleanMsg}).${hint} Open Exotel Dashboard → Settings → API Settings, copy the exact Account SID, API Key, and API Token (create a fresh API key if needed), update EXOTEL_SID, EXOTEL_API_KEY, and EXOTEL_API_TOKEN in Secrets, and retry.`;
  }
  if (
    lower.includes('dnd') ||
    lower.includes('ndnc') ||
    lower.includes('do not disturb') ||
    lower.includes('trai')
  ) {
    return `Exotel blocked this call due to TRAI DND / NDNC restrictions: ${cleanMsg}. On Indian trial/transactional lines, add & verify the recipient's number under Exotel Dashboard → Co-workers & Groups or use a non-DND number.`;
  }
  if (
    lower.includes('kyc') ||
    lower.includes('trial') ||
    lower.includes('sandbox') ||
    lower.includes('verify') ||
    lower.includes('verified') ||
    lower.includes('whitelist')
  ) {
    return `Exotel blocked this call (${subdomain}, HTTP ${httpStatus}): ${cleanMsg} — On a Trial account without KYC, real phone calls only ring numbers verified under Exotel Dashboard (my.exotel.com) → Co-workers & groups (give a missed call to +91-9513885656 or 02249360005). For unverified numbers, use Voice Demo or submit Exotel KYC Docs.`;
  }
  if (lower.includes('callerid') || lower.includes('exophone') || lower.includes('virtual number')) {
    return `Exotel rejected Caller ID (${callerId || 'configured ExoPhone'}): ${cleanMsg}. Confirm EXOTEL_CALLER_ID matches an active ExoPhone in your Exotel account.`;
  }
  if (lower.includes('app') || lower.includes('flow') || lower.includes('url') || httpStatus === 404) {
    return `Exotel could not start Voicebot App ID ${appId || ''} on ${subdomain} (HTTP ${httpStatus}): ${cleanMsg}. Confirm EXOTEL_APP_ID matches your published App Bazaar Voicebot flow ID.`;
  }
  return `Exotel (${subdomain}, HTTP ${httpStatus}): ${cleanMsg}`;
}

/**
 * Formats an Indian phone number into Exotel's preferred dialable format (0XXXXXXXXXX).
 */
export function formatExotelDialNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `0${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `0${digits.slice(2)}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits;
  }
  return phone.trim();
}

/**
 * Parses `row=2|name=Priya Sharma|phone=+919820411209|lang=Hinglish|voice=Kore|customerId=...|sheetId=...` CustomField metadata from Exotel.
 * Safely strips surrounding double/single quotes that Exotel's API sometimes wraps around CustomField.
 */
export function parseExotelCustomField(customField?: string): {
  rowNumber?: number;
  customerId?: string;
  sheetId?: string;
  mode?: 'outbound' | 'inbound';
  name?: string;
  phone?: string;
  language?: 'Hindi' | 'English' | 'Hinglish';
  voiceName?: string;
} {
  const cleaned = cleanEnvValue(customField);
  if (!cleaned) return {};
  const result: {
    rowNumber?: number;
    customerId?: string;
    sheetId?: string;
    mode?: 'outbound' | 'inbound';
    name?: string;
    phone?: string;
    language?: 'Hindi' | 'English' | 'Hinglish';
    voiceName?: string;
  } = {};
  for (const part of cleaned.split('|')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = cleanEnvValue(part.slice(0, eqIdx)).toLowerCase();
    const val = cleanEnvValue(part.slice(eqIdx + 1));
    if (key === 'row' || key === 'rownumber') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 1) result.rowNumber = n;
    } else if ((key === 'customerid' || key === 'id') && val) {
      result.customerId = val;
    } else if ((key === 'sheetid' || key === 'spreadsheetid') && val) {
      result.sheetId = val;
    } else if (key === 'mode' && (val.toLowerCase() === 'outbound' || val.toLowerCase() === 'inbound')) {
      result.mode = val.toLowerCase() as 'outbound' | 'inbound';
    } else if (key === 'name' && val) {
      result.name = val;
    } else if (key === 'phone' && val) {
      result.phone = val;
    } else if (key === 'lang' && (val === 'Hindi' || val === 'English' || val === 'Hinglish')) {
      result.language = val;
    } else if (key === 'voice' && val) {
      result.voiceName = val;
    }
  }
  return result;
}

export interface ExotelCallModeResult {
  mode: 'outbound' | 'inbound';
  reason: 'explicit_inbound' | 'outbound_metadata' | 'matched_active_outbound_call' | 'inbound_direct_call';
  callerPhone: string;
  hasOutboundMetadata: boolean;
  parsedCustom: ReturnType<typeof parseExotelCustomField>;
}

/**
 * Determines whether an incoming Exotel Media Stream `start` event belongs to an Outbound
 * campaign call or an Inbound customer booking call dialed directly to the ExoPhone.
 */
export function detectExotelCallMode(params: {
  customRaw?: string;
  customParams?: Record<string, unknown>;
  from?: string;
  to?: string;
  hasMatchedOutboundRecord?: boolean;
}): ExotelCallModeResult {
  const parsedCustom = parseExotelCustomField(params.customRaw);
  const extra = params.customParams && typeof params.customParams === 'object' ? params.customParams : {};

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
  if (!parsedCustom.mode) {
    const rawMode = pickParam('mode', 'callDirection', 'call_direction').toLowerCase();
    if (rawMode === 'outbound' || rawMode === 'inbound') {
      parsedCustom.mode = rawMode;
    }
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

const EXOTEL_VOICEBOT_PATHS = new Set([
  '/exotel/media-stream',
  '/ws/exotel-voicebot',
  '/exotel/voicebot',
  '/media-stream',
  '/voicebot',
  '/exotel',
  '/ws',
  '/',
]);

/**
 * Checks whether an incoming WebSocket upgrade path should route to the Exotel Voicebot handler.
 * Normalizes trailing slashes so misconfigured trailing slashes in Exotel App Bazaar never drop calls.
 */
export function isExotelVoicebotPath(pathname: string): boolean {
  const normalized = (pathname || '/').trim().replace(/\/+$/, '') || '/';
  return EXOTEL_VOICEBOT_PATHS.has(normalized.toLowerCase());
}

/**
 * Redacts any `?secret=...` query parameter from a WebSocket URL before logging.
 */
export function redactWsSecret(wsUrl: string): string {
  if (!wsUrl) return '';
  try {
    const parsed = new URL(wsUrl);
    if (parsed.searchParams.has('secret')) {
      parsed.searchParams.set('secret', 'REDACTED');
    }
    return parsed.toString();
  } catch {
    return wsUrl.replace(/([?&]secret=)[^&]+/gi, '$1REDACTED');
  }
}

/**
 * Resolves the public `wss://` Voicebot WebSocket URL to return to Exotel Dynamic URL queries
 * or display in settings. Prefers explicit EXOTEL_VOICEBOT_WS_URL, then the incoming public HTTP host
 * (so externally hosted websites never leak a stale AI Studio preview URL), then APP_URL.
 * When `wsSecret` is provided, automatically appends `?secret=<wsSecret>` so Exotel Dynamic URL mode authenticates.
 */
export function resolveDynamicVoicebotWsUrl(params: {
  configuredWsUrl?: string;
  requestHost?: string;
  appUrl?: string;
  wsSecret?: string;
}): string {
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
  const isAiStudioPreviewHost =
    /^ais-(?:dev|pre)-/i.test(safeHost);

  if (safeHost && !isLocalHost && !isAiStudioPreviewHost) {
    return appendSecret(`wss://${safeHost}/exotel/media-stream`);
  }

  const cleanAppUrl = cleanEnvValue(params.appUrl).replace(/\/+$/, '');
  if (cleanAppUrl) {
    const wsBase = cleanAppUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return appendSecret(`${wsBase}/exotel/media-stream`);
  }

  return safeHost ? appendSecret(`wss://${safeHost}/exotel/media-stream`) : '';
}

/**
 * Extracts normalized metadata from Exotel's WebSocket `start` event regardless of
 * snake_case vs camelCase variations across Exotel Voicebot gateway versions.
 */
export function extractExotelStartMetadata(
  msg: Record<string, any>,
  queryParams?: URLSearchParams
): {
  streamSid: string | null;
  callSid: string;
  accountSid: string;
  from: string;
  to: string;
  sampleRate: 8000 | 16000 | 24000;
  customRaw: string;
  customParams: Record<string, unknown>;
} {
  const start = (msg?.start && typeof msg.start === 'object' ? msg.start : {}) as Record<string, any>;
  const rawCustomParams =
    start.custom_parameters || start.customParameters || msg.custom_parameters || {};
  const customParams: Record<string, unknown> =
    rawCustomParams && typeof rawCustomParams === 'object' ? { ...rawCustomParams } : {};
  if (queryParams) {
    for (const [k, v] of queryParams.entries()) {
      if (!(k in customParams)) customParams[k] = v;
    }
  }

  const streamSid =
    String(
      msg?.stream_sid || msg?.streamSid || start.stream_sid || start.streamSid || ''
    ).trim() || null;
  const callSid = String(
    start.call_sid || start.callSid || msg?.call_sid || msg?.callSid || ''
  ).trim();
  const accountSid = String(
    start.account_sid || start.accountSid || msg?.account_sid || msg?.accountSid || ''
  ).trim();
  const from = String(start.from || msg?.from || '').trim();
  const to = String(start.to || msg?.to || '').trim();

  const rawRate = Number(
    start.media_format?.sample_rate ||
      start.mediaFormat?.sampleRate ||
      msg?.media_format?.sample_rate ||
      msg?.mediaFormat?.sampleRate ||
      queryParams?.get('sample-rate') ||
      queryParams?.get('sample_rate') ||
      8000
  );
  const sampleRate: 8000 | 16000 | 24000 =
    rawRate === 16000 ? 16000 : rawRate === 24000 ? 24000 : 8000;

  const customRaw = String(
    customParams.CustomField ||
      customParams.custom_field ||
      customParams.customField ||
      start.custom_field ||
      start.customField ||
      msg?.custom_field ||
      ''
  ).trim();

  return {
    streamSid,
    callSid,
    accountSid,
    from,
    to,
    sampleRate,
    customRaw,
    customParams,
  };
}

/**
 * Buffers mono 16-bit PCM audio for Exotel Voicebot AgentStream playback.
 * Exotel requires outbound PCM payloads to be clean multiples of 20ms frames
 * (320 bytes at 8kHz, 640 bytes at 16kHz) and specifies 3.2KB (3200 bytes) minimum chunks.
 */
export class ExotelPcmChunker {
  private readonly frameBytes: number;
  private readonly chunkBytes: number;
  private readonly minFlushBytes: number;
  private buffer: Uint8Array = new Uint8Array(0);

  constructor(sampleRate: number = 8000, chunkMs: number = 200) {
    const safeRate = sampleRate === 16000 || sampleRate === 24000 ? sampleRate : 8000;
    // 20ms frame = sampleRate * 0.02 * 2 bytes per Int16 sample (320 bytes @ 8kHz)
    this.frameBytes = Math.round(safeRate * 0.02) * 2;
    const framesPerChunk = Math.max(1, Math.round(chunkMs / 20));
    this.chunkBytes = this.frameBytes * framesPerChunk;
    // Exotel minimum chunk size is 3200 bytes (aligned up to a clean 20ms frame multiple)
    this.minFlushBytes = Math.ceil(3200 / this.frameBytes) * this.frameBytes;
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
   * Flushes any trailing buffered PCM audio on turnComplete, zero-padding to at least 3200 bytes
   * and a clean 20ms frame multiple so Exotel never drops short trailing audio frames.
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
