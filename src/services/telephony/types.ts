import type { CallStatus, TelephonyDiagnosticsResult } from '../../types/calling.ts';
import type { TelephonySampleRate } from '../../utils/telephonyAudio.ts';

export type TelephonyProviderId = 'plivo';

export interface TelephonyConfigStatus {
  provider: TelephonyProviderId;
  configured: boolean;
  appId: string;
  callerId: string;
  apiHost: string;
  streamWsUrl: string;
  answerUrl?: string;
  webhookUrl?: string;
  sampleRate: TelephonySampleRate;
  wsSecretConfigured: boolean;
  inboundEnabled: boolean;
}

export interface InitiateOutboundCallParams {
  toPhone: string;
  fromPhone: string;
  answerUrl: string;
  hangupUrl?: string;
  ringUrl?: string;
  timeoutSeconds?: number;
  timeLimitSeconds?: number;
  customMetadata?: Record<string, string>;
}

export interface InitiateOutboundCallResult {
  ok: boolean;
  callSid: string;
  apiHost: string;
  authHeader: string;
  httpStatus: number;
  errorMessage?: string;
  raw?: Record<string, unknown>;
}

export interface TelephonyWebhookEvent {
  callSid: string;
  rawStatus: string;
  mappedStatus: CallStatus;
  isTerminal: boolean;
  durationSeconds: number;
  direction?: 'inbound' | 'outbound';
  from?: string;
  to?: string;
  hangupCause?: string;
  token: string;
}

export interface TelephonyCallLookupResult {
  found: boolean;
  rawStatus?: string;
  mappedStatus?: CallStatus;
  isTerminal?: boolean;
  durationSeconds?: number;
  from?: string;
  to?: string;
  direction?: 'inbound' | 'outbound';
  customField?: string;
  apiHost?: string;
}

export interface StreamStartMetadata {
  streamId: string | null;
  callSid: string;
  accountId: string;
  from: string;
  to: string;
  sampleRate: TelephonySampleRate;
  customRaw: string;
  customParams: Record<string, unknown>;
}

export type ParsedMediaStreamFrame =
  | { type: 'connected' }
  | { type: 'start'; metadata: StreamStartMetadata }
  | { type: 'media'; payloadB64: string; track?: string }
  | { type: 'mark_played'; name: string; streamId?: string }
  | { type: 'cleared'; streamId?: string }
  | { type: 'dtmf'; digit: string }
  | { type: 'stop' }
  | { type: 'unknown'; event: string };

export interface EncodeAudioFrameParams {
  pcmChunk: Uint8Array;
  sampleRate: TelephonySampleRate;
  streamId?: string | null;
  sequenceNumber?: number;
  timestampMs?: number;
}

export interface StreamAnswerXmlParams {
  wsUrl: string;
  sampleRate: TelephonySampleRate;
  extraHeaders?: string;
  contentType?: string;
}

export interface TelephonyProvider {
  readonly id: TelephonyProviderId;
  readonly displayName: string;
  readonly apiHost: string;

  getAccountId(): string;
  getCallerId(): string;
  getAppId(): string;
  getWsSecret(): string;
  getDefaultSampleRate(): TelephonySampleRate;
  isConfigured(): boolean;
  getConfigStatus(params: {
    includeDetails: boolean;
    inboundEnabled: boolean;
    streamWsUrl: string;
    publicOrigin: string;
  }): TelephonyConfigStatus;
  getAuthHeader(): string;
  isStreamPath(pathname: string): boolean;

  initiateOutboundCall(params: InitiateOutboundCallParams): Promise<InitiateOutboundCallResult>;
  fetchCallStatus(callSid: string, authHeaderOverride?: string): Promise<TelephonyCallLookupResult>;
  hangupCall(callSid: string, authHeaderOverride?: string): Promise<boolean>;
  runDiagnostics(params: {
    publicOrigin: string;
    streamWsUrl: string;
    recentEventsSummary: string;
  }): Promise<TelephonyDiagnosticsResult>;

  mapStatusToCallStatus(rawStatus: string): CallStatus;
  isTerminalStatus(rawStatus: string): boolean;
  parseWebhookEvent(payload: Record<string, unknown>, queryToken: string): TelephonyWebhookEvent;
  buildStreamAnswerXml(params: StreamAnswerXmlParams): string;

  parseMediaStreamFrame(
    msg: Record<string, unknown>,
    queryParams?: URLSearchParams
  ): ParsedMediaStreamFrame;
  encodeAudioFrame(params: EncodeAudioFrameParams): string;
  encodeCheckpointFrame(streamId: string, name: string): string;
  encodeClearAudioFrame(streamId: string): string;
}
