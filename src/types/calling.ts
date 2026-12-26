export type CallStatus =
  | 'Pending'
  | 'Calling'
  | 'Completed'
  | 'No Answer'
  | 'Busy'
  | 'Failed';

export type ConversationLanguage = 'Hindi' | 'English' | 'Hinglish';

export type MemberGender = 'male' | 'female' | 'unknown';

export type LeadTier = 'hot' | 'warm' | 'cold';

export type LeadSentiment = 'positive' | 'neutral' | 'negative';

export interface LeadScoringResult {
  score: number; // 0-100
  tier: LeadTier;
  reasons: string[]; // max 3 short strings
  nextBestAction: string;
  sentiment: LeadSentiment;
  objections: string[];
  language: string;
  usedFallback?: boolean;
}

export type BulkQueueOrder = 'sheet' | 'smart';

export type RoiDatePreset = 'today' | '7d' | '30d' | 'custom';

export interface WorkspaceSettings {
  callingWindowStartIst: string; // HH:mm in IST, e.g. "09:00"
  callingWindowEndIst: string; // HH:mm in IST, e.g. "21:00"
  enforceCallingWindow: boolean;
  telephonyRatePerMinInr: number;
  geminiCostPerMinInr: number;
  humanHourlyCostInr: number;
  updatedAt?: string;
}

export interface SheetColumnMap {
  nameIndex: number;
  middleNameIndex?: number;
  lastNameIndex?: number;
  phoneIndex: number;
  emailIndex: number;
  companyIndex: number;
  locationIndex: number;
  genderIndex: number;
  statusIndex: number;
  dndIndex: number;
  consentIndex: number;
  summaryIndex: number;
  lastCalledIndex: number;
  durationIndex: number;
  leadTierIndex?: number;
  leadScoreIndex?: number;
  extraColumns: Array<{ index: number; header: string }>;
}

export interface SheetCustomer {
  id: string;
  rowNumber: number; // 1-indexed Google Sheet row (header is 1, data starts at 2)
  name: string;
  phone: string;
  normalizedPhone: string;
  phoneValid: boolean;
  email: string;
  company: string;
  location: string;
  gender: MemberGender;
  genderSource: 'column' | 'salutation' | 'name' | 'notes' | 'unknown';
  status: CallStatus;
  dndBlocked: boolean;
  dndReason: string | null;
  leadTier?: LeadTier;
  leadScore?: number;
  extraFields: Record<string, string>;
  rawRow: string[];
}

export interface CallTranscriptTurn {
  id: string;
  speaker: 'agent' | 'customer';
  text: string;
  timestamp: string;
}

export type InterestLevel = 'High' | 'Medium' | 'Low' | 'None';

export interface EquipmentInterestItem {
  category: string;
  equipment: string;
  notes?: string;
}

export interface CallInterestAnalysis {
  interested: boolean;
  interestLevel: InterestLevel;
  interests: EquipmentInterestItem[];
  summary: string;
}

export interface InterestedCustomerRecord {
  id: string;
  sheetRowNumber: number;
  timestamp: string;
  customerName: string;
  phone: string;
  email: string;
  company: string;
  location: string;
  category: string;
  equipment: string;
  interestLevel: Exclude<InterestLevel, 'None'>;
  summary: string;
  callSid: string;
  sourceRowNumber: number | null;
}

export interface EquipmentCategoryStat {
  category: string;
  interestedCount: number;
  entryCount: number;
  sharePercentage: number;
  customerRatioPercentage: number;
  highIntentCount: number;
  equipments: Array<{
    name: string;
    count: number;
    percentage: number;
  }>;
}

export interface EquipmentInterestAnalytics {
  totalInterestEntries: number;
  uniqueInterestedCustomers: number;
  highIntentCustomers: number;
  highIntentPercentage: number;
  conversionPercentage: number | null;
  totalCategories: number;
  topCategory: {
    category: string;
    sharePercentage: number;
    interestedCount: number;
  } | null;
  categories: EquipmentCategoryStat[];
}

export interface InterestedSheetSyncResult {
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetTab: string;
  sheetGid: number | null;
  sheetExists: boolean;
  records: InterestedCustomerRecord[];
  analytics: EquipmentInterestAnalytics;
  syncedAt: string;
}

export type CallDirection = 'outbound' | 'inbound';

export type BookingStatus = 'Confirmed' | 'Pending' | 'Follow-up' | 'Cancelled';

export type InboundUseCaseMode = 'both' | 'reservation' | 'order';

export type InboundRequestType = 'Reservation' | 'Order' | 'Booking';

export interface InboundBookingDetails {
  bookingId: string;
  requestType?: InboundRequestType;
  customerName: string;
  phone: string;
  equipmentItem: string;
  detailsQuantity: string;
  preferredDateTime: string;
  bookingStatus: BookingStatus;
  notes?: string;
  createdAt: string;
}

export interface InboundBookingRecord {
  id: string;
  callSid: string;
  timestamp: string;
  requestType?: InboundRequestType;
  customerName: string;
  phone: string;
  equipmentItem: string;
  detailsQuantity: string;
  preferredDateTime: string;
  bookingStatus: BookingStatus;
  summary: string;
  sheetSynced: boolean;
  sheetRowNumber: number | null;
  source: 'server' | 'sheet' | 'merged';
}

export interface BookingsSheetSyncResult {
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  sheetTab: string;
  sheetGid: number | null;
  sheetExists: boolean;
  bookings: InboundBookingRecord[];
  totalInboundCalls: number;
  confirmedBookings: number;
  syncedToSheetCount: number;
  pendingSyncCount: number;
  syncedNewCount?: number;
  syncedAt: string;
}

export interface CallHistoryEntry {
  callSid: string;
  callDirection?: CallDirection;
  rowNumber: number;
  customerName: string;
  phone: string;
  email?: string;
  company: string;
  language: ConversationLanguage;
  voiceName: string;
  status: CallStatus;
  startedAt: string;
  startedAtMs?: number;
  endedAt: string | null;
  durationSeconds: number;
  summary: string;
  transcript: CallTranscriptTurn[];
  sheetSynced: boolean;
  interestedSheetSynced?: boolean;
  interestAnalysis?: CallInterestAnalysis | null;
  leadScoring?: LeadScoringResult | null;
  whatsappFollowUpSummary?: string;
  dndRequested?: boolean;
  bookingDetails?: InboundBookingDetails | null;
  bookingSheetSynced?: boolean;
  error: string | null;
}

export interface AgentConfig {
  language: ConversationLanguage;
  voiceName: string;
  systemPrompt: string;
  inboundEnabled: boolean;
  inboundBusinessName: string;
  inboundUseCase: InboundUseCaseMode;
  inboundCatalogOrMenu: string;
  inboundGreeting: string;
  inboundPrompt: string;
  gapSeconds: number;
  respectDndColumn: boolean;
  autoSyncIntervalSeconds: number; // 0 = manual only
}

export interface ServerCapabilities {
  geminiConfigured: boolean;
  telephony: {
    provider: 'plivo';
    configured: boolean;
    appId: string;
    callerId: string;
    apiHost: string;
    streamWsUrl: string;
    answerUrl?: string;
    webhookUrl?: string;
    sampleRate: number;
    wsSecretConfigured?: boolean;
    inboundEnabled?: boolean;
  };
  whatsapp?: {
    configured: boolean;
    provider: WhatsAppProviderType;
    senderDisplay: string;
  };
  email?: {
    configured: boolean;
    provider: EmailProviderType;
    senderDisplay: string;
  };
}

export interface SheetSyncResult {
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetTab: string;
  tabs: string[];
  headers: string[];
  columnMap: SheetColumnMap;
  customers: SheetCustomer[];
  syncedAt: string;
}

export interface TelephonyDiagnosticsResult {
  provider: 'plivo';
  configured: boolean;
  reachable: boolean;
  apiHost: string | null;
  callerId: string;
  appId: string;
  httpStatus: number;
  message: string;
  checkedAt: string;
}

export type WhatsAppProviderType =
  | 'whatsapp-web-qr'
  | 'meta-cloud'
  | 'twilio'
  | 'webhook'
  | 'none';

export type WhatsAppWebConnectionStatus =
  | 'unlinked'
  | 'qr_ready'
  | 'connecting'
  | 'connected'
  | 'logged_out'
  | 'error';

export interface WhatsAppWebSessionSnapshot {
  status: WhatsAppWebConnectionStatus;
  qrDataUrl: string | null;
  qrUpdatedAt: string | null;
  connectedPhone: string | null;
  connectedName: string | null;
  connectedAt: string | null;
  lastError: string | null;
}

export type WhatsAppAudienceTarget =
  | 'everyone'
  | 'pending'
  | 'completed'
  | 'missed'
  | 'interested'
  | 'men'
  | 'women';

export type WhatsAppTriggerSource =
  | 'bulk-campaign'
  | 'post-call-completed'
  | 'post-call-missed'
  | 'post-call-interested'
  | 'inbound-booking';

export type WhatsAppDeliveryStatus =
  | 'sent'
  | 'failed'
  | 'skipped'
  | 'not_on_whatsapp'
  | 'manual-link'
  | 'queued';

export type WhatsAppBroadcastItemStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'not_on_whatsapp'
  | 'skipped';

export interface WhatsAppBroadcastJobItem {
  id: string;
  customerName: string;
  phone: string;
  messageText: string;
  status: WhatsAppBroadcastItemStatus;
  providerMessageId: string | null;
  error: string | null;
  updatedAt: string;
}

export interface WhatsAppBroadcastJob {
  jobId: string;
  audienceLabel: string;
  status: 'running' | 'completed' | 'stopped' | 'failed';
  total: number;
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
  sheetSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  sheetSyncMessage: string | null;
  startedAt: string;
  completedAt: string | null;
  items: WhatsAppBroadcastJobItem[];
}

export interface WhatsAppAutomationConfig {
  autoSendAfterCall: boolean;
  sendOnCompleted: boolean;
  sendOnMissed: boolean;
  sendOnInterested: boolean;
  sendOnInboundBooking: boolean;
  respectDndColumn: boolean;
  respectCallingWindow?: boolean;
  includeAiSummary?: boolean;
  includeBookingConfirm?: boolean;
  locationLink?: string;
  paymentLink?: string;
  brochureLink?: string;
  instantFollowUpTemplate?: string;
  delayBetweenMessagesMs: number;
  useApprovedTemplate: boolean;
  templateName: string;
  templateLanguageCode: string;
  bulkTemplateText: string;
  completedCallTemplate: string;
  missedCallTemplate: string;
  bookingConfirmTemplate: string;
  updatedAt?: string;
}

export interface WhatsAppQueueItem {
  id: string;
  workspaceId: string;
  callSid?: string | null;
  customerName: string;
  phone: string;
  trigger: WhatsAppTriggerSource;
  messageText: string;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  scheduledForMs: number;
  scheduledForIst: string;
  createdAt: string;
  processedAt?: string | null;
  error?: string | null;
}

export interface WhatsAppLogEntry {
  id: string;
  timestamp: string;
  customerName: string;
  phone: string;
  trigger: WhatsAppTriggerSource;
  provider: WhatsAppProviderType | 'wa-me';
  status: WhatsAppDeliveryStatus;
  messageText: string;
  providerMessageId: string | null;
  error: string | null;
  callSid?: string | null;
  sheetSynced?: boolean;
  syncedSpreadsheetIds?: string[];
}

export interface WhatsAppSheetSyncInfo {
  spreadsheetId: string | null;
  sheetTab: string;
  sheetGid: number | null;
  sheetExists: boolean;
  syncedCount: number;
  lastSyncedAt: string | null;
}

export interface WhatsAppStatusResponse {
  configured: boolean;
  provider: WhatsAppProviderType;
  senderDisplay: string;
  webSession: WhatsAppWebSessionSnapshot;
  activeJob: WhatsAppBroadcastJob | null;
  sheetInfo?: WhatsAppSheetSyncInfo;
  config: WhatsAppAutomationConfig;
  logs: WhatsAppLogEntry[];
  queuedCount?: number;
  queue?: WhatsAppQueueItem[];
  stats: {
    totalSent: number;
    totalFailed: number;
    postCallSent: number;
  };
}

export type EmailProviderType = 'smtp' | 'none';

export type EmailAudienceTarget =
  | 'everyone'
  | 'pending'
  | 'completed'
  | 'missed'
  | 'interested'
  | 'men'
  | 'women';

export type EmailTriggerSource =
  | 'bulk-campaign'
  | 'post-call-completed'
  | 'post-call-missed'
  | 'post-call-interested'
  | 'inbound-booking'
  | 'test-email';

export type EmailDeliveryStatus =
  | 'sent'
  | 'failed'
  | 'skipped'
  | 'manual-mailto'
  | 'queued';

export type EmailBroadcastItemStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'skipped';

export interface EmailBroadcastJobItem {
  id: string;
  customerName: string;
  email: string;
  phone: string;
  subject: string;
  messageText: string;
  status: EmailBroadcastItemStatus;
  providerMessageId: string | null;
  error: string | null;
  updatedAt: string;
}

export interface EmailBroadcastJob {
  jobId: string;
  audienceLabel: string;
  status: 'running' | 'completed' | 'stopped' | 'failed';
  total: number;
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
  sheetSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  sheetSyncMessage: string | null;
  startedAt: string;
  completedAt: string | null;
  items: EmailBroadcastJobItem[];
}

export interface EmailAutomationConfig {
  autoSendAfterCall: boolean;
  sendOnCompleted: boolean;
  sendOnMissed: boolean;
  sendOnInterested: boolean;
  sendOnInboundBooking: boolean;
  respectDndColumn: boolean;
  respectCallingWindow: boolean;
  includeAiSummary: boolean;
  includeBookingConfirm: boolean;
  senderBrandName: string;
  locationLink: string;
  paymentLink: string;
  brochureLink: string;
  delayBetweenEmailsMs: number;
  bulkSubjectTemplate: string;
  bulkBodyTemplate: string;
  instantFollowUpSubject: string;
  instantFollowUpTemplate: string;
  completedCallSubject: string;
  completedCallTemplate: string;
  missedCallSubject: string;
  missedCallTemplate: string;
  bookingConfirmSubject: string;
  bookingConfirmTemplate: string;
  updatedAt?: string;
}

export interface EmailQueueItem {
  id: string;
  workspaceId: string;
  callSid?: string | null;
  customerName: string;
  email: string;
  phone: string;
  trigger: EmailTriggerSource;
  subject: string;
  messageText: string;
  htmlBody: string;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  scheduledForMs: number;
  scheduledForIst: string;
  createdAt: string;
  processedAt?: string | null;
  error?: string | null;
}

export interface EmailLogEntry {
  id: string;
  timestamp: string;
  customerName: string;
  email: string;
  phone: string;
  trigger: EmailTriggerSource;
  provider: EmailProviderType | 'mailto';
  status: EmailDeliveryStatus;
  subject: string;
  messageText: string;
  providerMessageId: string | null;
  error: string | null;
  callSid?: string | null;
  sheetSynced?: boolean;
  syncedSpreadsheetIds?: string[];
}

export interface EmailSheetSyncInfo {
  spreadsheetId: string | null;
  sheetTab: string;
  sheetGid: number | null;
  sheetExists: boolean;
  syncedCount: number;
  lastSyncedAt: string | null;
}

export interface EmailSmtpSummary {
  configured: boolean;
  hostDisplay: string | null;
  port: number | null;
  secure: boolean;
  fromEmail: string | null;
  fromName: string | null;
  replyTo: string | null;
  missingEnvVars: string[];
  lastVerifiedAt: string | null;
  lastVerifyOk: boolean | null;
  lastVerifyError: string | null;
}

export interface EmailStatusResponse {
  configured: boolean;
  provider: EmailProviderType;
  senderDisplay: string;
  smtp: EmailSmtpSummary;
  activeJob: EmailBroadcastJob | null;
  sheetInfo?: EmailSheetSyncInfo;
  config: EmailAutomationConfig;
  logs: EmailLogEntry[];
  queuedCount?: number;
  queue?: EmailQueueItem[];
  stats: {
    totalSent: number;
    totalFailed: number;
    postCallSent: number;
  };
}




