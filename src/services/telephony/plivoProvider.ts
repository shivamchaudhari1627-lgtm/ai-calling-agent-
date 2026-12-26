/**
 * Plivo Voice API & Bidirectional Audio Streaming (`audio/x-l16`) implementation
 * of the provider-agnostic `TelephonyProvider` interface.
 *
 * REST API:     https://api.plivo.com/v1/Account/{auth_id}/Call/
 * Auth:         HTTP Basic Auth (PLIVO_AUTH_ID:PLIVO_AUTH_TOKEN)
 * Stream XML:   <Response><Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-l16;rate=16000">wss://...</Stream></Response>
 * WS Inbound:   start | media | playedStream | clearedAudio | dtmf | stop
 * WS Outbound:  playAudio | checkpoint | clearAudio
 */

import type { CallStatus, TelephonyDiagnosticsResult } from '../../types/calling.ts';
import {
  cleanEnvValue,
  escapeXml,
  formatE164Phone,
  redactWsSecret,
  sanitizeCustomFieldValue,
  type TelephonySampleRate,
} from '../../utils/telephonyAudio.ts';
import type {
  EncodeAudioFrameParams,
  InitiateOutboundCallParams,
  InitiateOutboundCallResult,
  ParsedMediaStreamFrame,
  StreamAnswerXmlParams,
  StreamStartMetadata,
  TelephonyCallLookupResult,
  TelephonyConfigStatus,
  TelephonyProvider,
  TelephonyWebhookEvent,
} from './types.ts';

export const PLIVO_API_HOST = 'api.plivo.com';

const PLIVO_STREAM_PATHS = new Set([
  '/ws/telephony-stream',
  '/ws/plivo-stream',
  '/plivo/media-stream',
  '/telephony/media-stream',
  '/media-stream',
  '/ws',
  '/',
]);

const TERMINAL_PLIVO_STATUSES = new Set([
  'completed',
  'busy',
  'no-answer',
  'no_answer',
  'noanswer',
  'failed',
  'cancel',
  'canceled',
  'cancelled',
  'rejected',
  'timeout',
  'hangup',
]);

/**
 * Returns non-secret format warnings for Plivo credentials (never logs secret values).
 */
export function inspectPlivoCredentialFormat(params: {
  authId?: string;
  authToken?: string;
  callerId?: string;
}): string[] {
  const authId = cleanEnvValue(params.authId);
  const authToken = cleanEnvValue(params.authToken);
  const callerId = cleanEnvValue(params.callerId);
  const warnings: string[] = [];

  if (authId && authToken && authId === authToken) {
    warnings.push('PLIVO_AUTH_ID and PLIVO_AUTH_TOKEN are identical (they must be two different values from Plivo Console).');
  }
  if (authId && !/^(MA|SA)[A-Z0-9]{10,}$/i.test(authId)) {
    warnings.push('PLIVO_AUTH_ID typically starts with "MA" or "SA" (copy it directly from Plivo Console → Overview).');
  }
  if (authToken && authToken.length < 20) {
    warnings.push(`PLIVO_AUTH_TOKEN is unusually short (${authToken.length} chars; Plivo Auth Tokens are normally 40 characters).`);
  }
  if (callerId && callerId.replace(/\D/g, '').length < 7) {
    warnings.push('PLIVO_CALLER_ID looks too short to be a valid E.164 phone number.');
  }
  return warnings;
}

/**
 * Translates Plivo REST API failures into clear, actionable guidance.
 */
export function explainPlivoError(params: {
  httpStatus: number;
  rawMessage: string;
  callerId?: string;
  formatWarnings?: string[];
}): string {
  const { httpStatus, rawMessage, callerId, formatWarnings = [] } = params;
  const cleanMsg = (rawMessage || `HTTP ${httpStatus}`).replace(/\s+/g, ' ').trim().slice(0, 260);
  const lower = cleanMsg.toLowerCase();

  if (httpStatus === 401 || lower.includes('unauthorized') || lower.includes('authentication')) {
    const hint = formatWarnings.length > 0 ? ` Detected issue: ${formatWarnings.join(' ')}` : '';
    return `Plivo authentication failed (HTTP ${httpStatus}: ${cleanMsg}).${hint} Open Plivo Console → Overview, copy your exact Auth ID and Auth Token, update PLIVO_AUTH_ID and PLIVO_AUTH_TOKEN in .env, and retry.`;
  }
  if (lower.includes('sandbox') || lower.includes('trial') || lower.includes('verified')) {
    return `Plivo blocked this call (HTTP ${httpStatus}): ${cleanMsg} — On a Plivo trial account, outbound calls can only dial verified Sandbox numbers. Verify the recipient in Plivo Console → Phone Numbers → Sandbox Numbers or upgrade your account.`;
  }
  if (lower.includes('dnd') || lower.includes('ndnc') || lower.includes('blocked')) {
    return `Plivo blocked this call due to carrier/DND restrictions: ${cleanMsg}.`;
  }
  if (lower.includes('from') || lower.includes('caller') || lower.includes('source')) {
    return `Plivo rejected Caller ID (${callerId || 'configured PLIVO_CALLER_ID'}): ${cleanMsg}. Confirm PLIVO_CALLER_ID is an active Plivo number or verified caller ID in E.164 format.`;
  }
  if (lower.includes('insufficient') || lower.includes('credit') || lower.includes('balance') || httpStatus === 402) {
    return `Plivo account has insufficient balance (HTTP ${httpStatus}): ${cleanMsg}. Top up your Plivo wallet in Plivo Console → Billing.`;
  }
  if (lower.includes('answer_url') || lower.includes('invalid url')) {
    return `Plivo rejected answer_url (HTTP ${httpStatus}): ${cleanMsg}. Ensure APP_URL is a publicly reachable HTTPS URL.`;
  }
  return `Plivo (HTTP ${httpStatus}): ${cleanMsg}`;
}

/**
 * Formats key-value call metadata into Plivo `<Stream extraHeaders="...">` format
 * (`key1=val1,key2=val2`). Plivo passes this straight into the WS `start` event as `extra_headers`.
 */
export function serializePlivoExtraHeaders(meta?: Record<string, string>): string {
  if (!meta) return '';
  const pairs: string[] = [];
  for (const [rawKey, rawVal] of Object.entries(meta)) {
    const key = sanitizeCustomFieldValue(rawKey, 32).replace(/\s+/g, '');
    const val = sanitizeCustomFieldValue(rawVal, 80);
    if (!key || !val) continue;
    pairs.push(`${key}=${val}`);
  }
  return pairs.join(',');
}

/**
 * Parses `contentType` such as `audio/x-l16;rate=16000` or numeric `sampleRate`
 * into a supported TelephonySampleRate (8000 | 16000 | 24000).
 */
export function parsePlivoSampleRate(raw?: string | number | null): TelephonySampleRate {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw === 16000 ? 16000 : raw === 24000 ? 24000 : 8000;
  }
  const str = String(raw || '');
  const rateMatch = /rate\s*=\s*(\d+)/i.exec(str);
  const candidate = rateMatch ? Number(rateMatch[1]) : Number(str);
  if (candidate === 16000) return 16000;
  if (candidate === 24000) return 24000;
  return 8000;
}

export class PlivoProvider implements TelephonyProvider {
  readonly id = 'plivo' as const;
  readonly displayName = 'Plivo';
  readonly apiHost = PLIVO_API_HOST;

  getAccountId(): string {
    return cleanEnvValue(process.env.PLIVO_AUTH_ID);
  }

  private getAuthToken(): string {
    return cleanEnvValue(process.env.PLIVO_AUTH_TOKEN);
  }

  getCallerId(): string {
    return formatE164Phone(cleanEnvValue(process.env.PLIVO_CALLER_ID));
  }

  getAppId(): string {
    return cleanEnvValue(process.env.PLIVO_APP_ID);
  }

  getWsSecret(): string {
    return cleanEnvValue(process.env.PLIVO_WS_SECRET || process.env.TELEPHONY_WS_SECRET);
  }

  getDefaultSampleRate(): TelephonySampleRate {
    const raw = cleanEnvValue(process.env.PLIVO_STREAM_SAMPLE_RATE);
    if (!raw) return 16000;
    const parsed = parsePlivoSampleRate(raw);
    return parsed === 24000 ? 16000 : parsed;
  }

  getAuthHeader(): string {
    const authId = this.getAccountId();
    const authToken = this.getAuthToken();
    if (!authId || !authToken) return '';
    return Buffer.from(`${authId}:${authToken}`, 'utf8').toString('base64');
  }

  isConfigured(): boolean {
    return Boolean(this.getAccountId() && this.getAuthToken() && this.getCallerId());
  }

  isStreamPath(pathname: string): boolean {
    const normalized = (pathname || '/').trim().replace(/\/+$/, '') || '/';
    return PLIVO_STREAM_PATHS.has(normalized.toLowerCase());
  }

  getConfigStatus(params: {
    includeDetails: boolean;
    inboundEnabled: boolean;
    streamWsUrl: string;
    publicOrigin: string;
  }): TelephonyConfigStatus {
    const configured = this.isConfigured();
    const base: TelephonyConfigStatus = {
      provider: this.id,
      configured,
      appId: '',
      callerId: '',
      apiHost: '',
      streamWsUrl: '',
      answerUrl: '',
      webhookUrl: '',
      sampleRate: this.getDefaultSampleRate(),
      wsSecretConfigured: Boolean(this.getWsSecret()),
      inboundEnabled: params.inboundEnabled,
    };
    if (!params.includeDetails) {
      return base;
    }
    return {
      ...base,
      appId: this.getAppId(),
      callerId: this.getCallerId(),
      apiHost: this.apiHost,
      streamWsUrl: params.streamWsUrl,
      answerUrl: params.publicOrigin ? `${params.publicOrigin}/api/telephony/answer` : '',
      webhookUrl: params.publicOrigin ? `${params.publicOrigin}/api/telephony/webhook` : '',
    };
  }

  mapStatusToCallStatus(rawStatus: string): CallStatus {
    const s = String(rawStatus || '').trim().toLowerCase();
    if (s === 'completed' || s === 'hangup') return 'Completed';
    if (s === 'busy') return 'Busy';
    if (s === 'no-answer' || s === 'no_answer' || s === 'noanswer' || s === 'timeout') {
      return 'No Answer';
    }
    if (s === 'failed' || s === 'cancel' || s === 'canceled' || s === 'cancelled' || s === 'rejected') {
      return 'Failed';
    }
    return 'Calling';
  }

  isTerminalStatus(rawStatus: string): boolean {
    return TERMINAL_PLIVO_STATUSES.has(String(rawStatus || '').trim().toLowerCase());
  }

  buildStreamAnswerXml(params: StreamAnswerXmlParams): string {
    const sampleRate: TelephonySampleRate =
      params.sampleRate === 8000 ? 8000 : 16000;
    const contentType = params.contentType || `audio/x-l16;rate=${sampleRate}`;
    const extraAttr =
      params.extraHeaders && params.extraHeaders.trim()
        ? ` extraHeaders="${escapeXml(params.extraHeaders.trim())}"`
        : '';
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Response>',
      `  <Stream bidirectional="true" keepCallAlive="true" contentType="${escapeXml(contentType)}"${extraAttr}>${escapeXml(params.wsUrl)}</Stream>`,
      '</Response>',
    ].join('\n');
  }

  async initiateOutboundCall(
    params: InitiateOutboundCallParams
  ): Promise<InitiateOutboundCallResult> {
    const authId = this.getAccountId();
    const authHeader = this.getAuthHeader();
    if (!authId || !authHeader) {
      return {
        ok: false,
        callSid: '',
        apiHost: this.apiHost,
        authHeader: '',
        httpStatus: 503,
        errorMessage: 'Plivo credentials (PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, PLIVO_CALLER_ID) are missing on the server.',
      };
    }

    const from = formatE164Phone(params.fromPhone || this.getCallerId());
    const to = formatE164Phone(params.toPhone);
    const endpoint = `https://${this.apiHost}/v1/Account/${encodeURIComponent(authId)}/Call/`;
    const formatWarnings = inspectPlivoCredentialFormat({
      authId,
      authToken: this.getAuthToken(),
      callerId: from,
    });

    const payload: Record<string, unknown> = {
      from,
      to,
      answer_url: params.answerUrl,
      answer_method: 'POST',
    };
    if (params.hangupUrl) {
      payload.hangup_url = params.hangupUrl;
      payload.hangup_method = 'POST';
    }
    if (params.ringUrl) {
      payload.ring_url = params.ringUrl;
      payload.ring_method = 'POST';
    }
    if (typeof params.timeoutSeconds === 'number' && params.timeoutSeconds > 0) {
      payload.ring_timeout = Math.min(120, Math.max(15, Math.round(params.timeoutSeconds)));
    }
    if (typeof params.timeLimitSeconds === 'number' && params.timeLimitSeconds > 0) {
      payload.time_limit = Math.min(14400, Math.max(30, Math.round(params.timeLimitSeconds)));
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const rawText = await res.text();
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        body = {};
      }

      if (res.ok) {
        const requestUuid = String(body.request_uuid || body.call_uuid || `plivo_${Date.now()}`);
        return {
          ok: true,
          callSid: requestUuid,
          apiHost: this.apiHost,
          authHeader,
          httpStatus: res.status,
          raw: body,
        };
      }

      const rawMsg = String(body.error || body.message || rawText.slice(0, 220) || `HTTP ${res.status}`);
      return {
        ok: false,
        callSid: '',
        apiHost: this.apiHost,
        authHeader,
        httpStatus: res.status,
        errorMessage: explainPlivoError({
          httpStatus: res.status,
          rawMessage: rawMsg,
          callerId: from,
          formatWarnings,
        }),
        raw: body,
      };
    } catch (err) {
      return {
        ok: false,
        callSid: '',
        apiHost: this.apiHost,
        authHeader,
        httpStatus: 502,
        errorMessage: `Plivo (${this.apiHost}) network error: ${
          err instanceof Error ? err.message : 'Connection failed'
        }`,
      };
    }
  }

  async fetchCallStatus(
    callSid: string,
    authHeaderOverride?: string
  ): Promise<TelephonyCallLookupResult> {
    if (!callSid) return { found: false };
    const authId = this.getAccountId();
    const authHeader = authHeaderOverride || this.getAuthHeader();
    if (!authId || !authHeader) return { found: false };

    try {
      const endpoint = `https://${this.apiHost}/v1/Account/${encodeURIComponent(
        authId
      )}/Call/${encodeURIComponent(callSid)}/`;
      const res = await fetch(endpoint, {
        method: 'GET',
        headers: { Authorization: `Basic ${authHeader}` },
      });
      if (!res.ok) return { found: false };

      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const rawStatus = String(body.call_status || body.call_state || '').trim().toLowerCase();
      const rawDuration = Number(body.call_duration ?? body.bill_duration ?? 0);
      const rawDirection = String(body.call_direction || '').trim().toLowerCase();
      return {
        found: true,
        rawStatus,
        mappedStatus: rawStatus ? this.mapStatusToCallStatus(rawStatus) : undefined,
        isTerminal: rawStatus ? this.isTerminalStatus(rawStatus) : false,
        durationSeconds: Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0,
        from: body.from_number ? String(body.from_number) : undefined,
        to: body.to_number ? String(body.to_number) : undefined,
        direction: rawDirection === 'inbound' ? 'inbound' : rawDirection === 'outbound' ? 'outbound' : undefined,
        apiHost: this.apiHost,
      };
    } catch {
      return { found: false };
    }
  }

  async hangupCall(callSid: string, authHeaderOverride?: string): Promise<boolean> {
    if (!callSid) return false;
    const authId = this.getAccountId();
    const authHeader = authHeaderOverride || this.getAuthHeader();
    if (!authId || !authHeader) return false;
    try {
      const endpoint = `https://${this.apiHost}/v1/Account/${encodeURIComponent(
        authId
      )}/Call/${encodeURIComponent(callSid)}/`;
      const res = await fetch(endpoint, {
        method: 'DELETE',
        headers: { Authorization: `Basic ${authHeader}` },
      });
      return res.ok || res.status === 204 || res.status === 404;
    } catch {
      return false;
    }
  }

  async runDiagnostics(params: {
    publicOrigin: string;
    streamWsUrl: string;
    recentEventsSummary: string;
  }): Promise<TelephonyDiagnosticsResult> {
    const checkedAt = new Date().toISOString();
    const callerId = this.getCallerId();
    const appId = this.getAppId();

    if (!this.isConfigured()) {
      return {
        provider: this.id,
        configured: false,
        reachable: false,
        apiHost: null,
        callerId,
        appId,
        httpStatus: 503,
        message:
          'Plivo credentials (PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, PLIVO_CALLER_ID) are missing in server environment (.env).',
        checkedAt,
      };
    }

    const authId = this.getAccountId();
    const authHeader = this.getAuthHeader();
    const formatWarnings = inspectPlivoCredentialFormat({
      authId,
      authToken: this.getAuthToken(),
      callerId,
    });

    try {
      const accRes = await fetch(
        `https://${this.apiHost}/v1/Account/${encodeURIComponent(authId)}/`,
        {
          method: 'GET',
          headers: { Authorization: `Basic ${authHeader}` },
        }
      );
      const rawText = await accRes.text();
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        body = {};
      }

      if (!accRes.ok) {
        const rawMsg = String(body.error || body.message || rawText.slice(0, 220) || `HTTP ${accRes.status}`);
        return {
          provider: this.id,
          configured: true,
          reachable: false,
          apiHost: this.apiHost,
          callerId,
          appId,
          httpStatus: accRes.status,
          message: explainPlivoError({
            httpStatus: accRes.status,
            rawMessage: rawMsg,
            callerId,
            formatWarnings,
          }),
          checkedAt,
        };
      }

      const accountType = String(body.account_type || '');
      const cashCredits = body.cash_credits !== undefined ? String(body.cash_credits) : '';
      const enabled = body.enabled !== false;
      const summaryParts = [
        `Host: ${this.apiHost}`,
        accountType ? `Account: ${accountType}` : '',
        cashCredits ? `Credits: $${cashCredits}` : '',
        `Sample Rate: ${this.getDefaultSampleRate()} Hz PCM16`,
      ].filter(Boolean);

      if (!enabled) {
        return {
          provider: this.id,
          configured: true,
          reachable: false,
          apiHost: this.apiHost,
          callerId,
          appId,
          httpStatus: 403,
          message: `Plivo credentials are valid (${summaryParts.join(' · ')}), but the account is currently disabled in Plivo Console.`,
          checkedAt,
        };
      }

      let reachabilityNote = '';
      if (params.publicOrigin) {
        try {
          const pubRes = await fetch(`${params.publicOrigin}/healthz`, {
            method: 'GET',
            redirect: 'manual',
          });
          const loc = pubRes.headers.get('location') || '';
          if (pubRes.status === 302 || pubRes.status === 401 || pubRes.status === 403 || loc.includes('login')) {
            reachabilityNote =
              ' Note: Your public URL appears to redirect or require auth, so Plivo cannot fetch /api/telephony/answer or open the WebSocket stream.';
          }
        } catch {
          // non-fatal
        }
      }

      const redactedWs = redactWsSecret(params.streamWsUrl);
      const traceNote = params.recentEventsSummary
        ? ` ${params.recentEventsSummary}`
        : ` No Plivo audio streams received yet — configure your Plivo Application Answer URL to ${params.publicOrigin || 'https://<your-domain>'}/api/telephony/answer (WS: ${redactedWs || 'wss://<your-domain>/ws/telephony-stream?secret=<PLIVO_WS_SECRET>'}).`;

      return {
        provider: this.id,
        configured: true,
        reachable: true,
        apiHost: this.apiHost,
        callerId,
        appId,
        httpStatus: accRes.status,
        message: `Plivo verified (${summaryParts.join(' · ')}). Ready to dial with Caller ID ${callerId}.${reachabilityNote}${traceNote}`,
        checkedAt,
      };
    } catch (err) {
      return {
        provider: this.id,
        configured: true,
        reachable: false,
        apiHost: this.apiHost,
        callerId,
        appId,
        httpStatus: 502,
        message: `Plivo (${this.apiHost}) network error: ${
          err instanceof Error ? err.message : 'Connection failed'
        }`,
        checkedAt,
      };
    }
  }

  parseWebhookEvent(
    payload: Record<string, unknown>,
    queryToken: string
  ): TelephonyWebhookEvent {
    const callSid = String(
      payload.CallUUID ||
        payload.RequestUUID ||
        payload.call_uuid ||
        payload.callUuid ||
        payload.CallSid ||
        ''
    ).trim();
    const rawStatus = String(
      payload.CallStatus ||
        payload.Status ||
        payload.Event ||
        payload.status ||
        'completed'
    )
      .trim()
      .toLowerCase();
    const rawDuration = Number(
      payload.Duration ?? payload.BillDuration ?? payload.duration ?? 0
    );
    const rawDir = String(payload.Direction || payload.direction || '').trim().toLowerCase();
    const direction =
      rawDir === 'inbound' ? 'inbound' : rawDir === 'outbound' ? 'outbound' : undefined;
    const from = payload.From ? String(payload.From).trim() : undefined;
    const to = payload.To ? String(payload.To).trim() : undefined;
    const hangupCause = payload.HangupCause
      ? String(payload.HangupCause).trim()
      : payload.HangupCauseName
        ? String(payload.HangupCauseName).trim()
        : undefined;

    return {
      callSid,
      rawStatus,
      mappedStatus: this.mapStatusToCallStatus(rawStatus),
      isTerminal: this.isTerminalStatus(rawStatus),
      durationSeconds:
        Number.isFinite(rawDuration) && rawDuration > 0
          ? Math.min(86400, Math.round(rawDuration))
          : 0,
      direction,
      from,
      to,
      hangupCause,
      token: String(queryToken || payload.token || '').trim(),
    };
  }

  parseMediaStreamFrame(
    msg: Record<string, unknown>,
    queryParams?: URLSearchParams
  ): ParsedMediaStreamFrame {
    const eventType = String(msg.event || '').trim().toLowerCase();

    if (eventType === 'connected') {
      return { type: 'connected' };
    }

    if (eventType === 'start') {
      const start =
        msg.start && typeof msg.start === 'object'
          ? (msg.start as Record<string, unknown>)
          : {};
      const mediaFormat =
        start.mediaFormat && typeof start.mediaFormat === 'object'
          ? (start.mediaFormat as Record<string, unknown>)
          : start.media_format && typeof start.media_format === 'object'
            ? (start.media_format as Record<string, unknown>)
            : {};

      const customParams: Record<string, unknown> = {};
      if (queryParams) {
        for (const [k, v] of queryParams.entries()) {
          if (k !== 'secret') customParams[k] = v;
        }
      }

      const rawExtraHeaders = String(
        msg.extra_headers ||
          msg.extraHeaders ||
          start.extra_headers ||
          start.extraHeaders ||
          ''
      ).trim();

      const streamId =
        String(start.streamId || start.stream_id || msg.streamId || msg.stream_id || '').trim() ||
        null;
      const callSid = String(
        start.callId || start.call_id || start.callUuid || msg.callId || msg.call_id || ''
      ).trim();
      const accountId = String(
        start.accountId || start.account_id || msg.accountId || msg.account_id || ''
      ).trim();
      const from = String(start.from || msg.from || customParams.from || '').trim();
      const to = String(start.to || msg.to || customParams.to || '').trim();

      const rawRate =
        (mediaFormat.sampleRate as number | string | undefined) ??
        (mediaFormat.sample_rate as number | string | undefined) ??
        queryParams?.get('sampleRate') ??
        queryParams?.get('sample_rate') ??
        this.getDefaultSampleRate();
      const sampleRate = parsePlivoSampleRate(rawRate);

      const metadata: StreamStartMetadata = {
        streamId,
        callSid,
        accountId,
        from,
        to,
        sampleRate,
        customRaw: rawExtraHeaders,
        customParams,
      };
      return { type: 'start', metadata };
    }

    if (eventType === 'media') {
      const media =
        msg.media && typeof msg.media === 'object'
          ? (msg.media as Record<string, unknown>)
          : {};
      const payloadB64 = typeof media.payload === 'string' ? media.payload : '';
      return {
        type: 'media',
        payloadB64,
        track: typeof media.track === 'string' ? media.track : undefined,
      };
    }

    if (eventType === 'playedstream' || eventType === 'mark') {
      const markObj =
        msg.mark && typeof msg.mark === 'object'
          ? (msg.mark as Record<string, unknown>)
          : {};
      return {
        type: 'mark_played',
        name: String(msg.name || markObj.name || '').trim(),
        streamId: String(msg.streamId || msg.stream_id || '').trim() || undefined,
      };
    }

    if (eventType === 'clearedaudio' || eventType === 'clear') {
      return {
        type: 'cleared',
        streamId: String(msg.streamId || msg.stream_id || '').trim() || undefined,
      };
    }

    if (eventType === 'dtmf') {
      const dtmf =
        msg.dtmf && typeof msg.dtmf === 'object'
          ? (msg.dtmf as Record<string, unknown>)
          : {};
      return {
        type: 'dtmf',
        digit: String(dtmf.digit || msg.digit || '').trim(),
      };
    }

    if (eventType === 'stop') {
      return { type: 'stop' };
    }

    return { type: 'unknown', event: eventType };
  }

  encodeAudioFrame(params: EncodeAudioFrameParams): string {
    return JSON.stringify({
      event: 'playAudio',
      media: {
        contentType: 'audio/x-l16',
        sampleRate: params.sampleRate,
        payload: Buffer.from(params.pcmChunk).toString('base64'),
      },
    });
  }

  encodeCheckpointFrame(streamId: string, name: string): string {
    return JSON.stringify({
      event: 'checkpoint',
      streamId,
      name,
    });
  }

  encodeClearAudioFrame(streamId: string): string {
    return JSON.stringify({
      event: 'clearAudio',
      streamId,
    });
  }
}
