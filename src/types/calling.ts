export type CallStatus =
  | 'Pending'
  | 'Calling'
  | 'Completed'
  | 'No Answer'
  | 'Busy'
  | 'Failed';

export type ConversationLanguage = 'Hindi' | 'English' | 'Hinglish';

export type MemberGender = 'male' | 'female' | 'unknown';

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

export interface InboundBookingDetails {
  bookingId: string;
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
  company: string;
  language: ConversationLanguage;
  voiceName: string;
  status: CallStatus;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  summary: string;
  transcript: CallTranscriptTurn[];
  sheetSynced: boolean;
  interestedSheetSynced?: boolean;
  interestAnalysis?: CallInterestAnalysis | null;
  bookingDetails?: InboundBookingDetails | null;
  bookingSheetSynced?: boolean;
  error: string | null;
}

export interface AgentConfig {
  language: ConversationLanguage;
  voiceName: string;
  systemPrompt: string;
  inboundGreeting: string;
  inboundPrompt: string;
  gapSeconds: number;
  respectDndColumn: boolean;
  autoSyncIntervalSeconds: number; // 0 = manual only
}

export interface ServerCapabilities {
  geminiConfigured: boolean;
  exotel: {
    configured: boolean;
    appId: string;
    callerId: string;
    subdomain: string;
    voicebotWsUrl: string;
  };
  whatsapp?: {
    configured: boolean;
    provider: WhatsAppProviderType;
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

export interface ExotelDiagnosticsResult {
  configured: boolean;
  reachable: boolean;
  workingSubdomain: string | null;
  testedSubdomains: string[];
  callerId: string;
  appId: string;
  httpStatus: number;
  message: string;
  checkedAt: string;
}

export type WhatsAppProviderType = 'meta-cloud' | 'twilio' | 'webhook' | 'none';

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

export type WhatsAppDeliveryStatus = 'sent' | 'failed' | 'skipped' | 'manual-link';

export interface WhatsAppAutomationConfig {
  autoSendAfterCall: boolean;
  sendOnCompleted: boolean;
  sendOnMissed: boolean;
  sendOnInterested: boolean;
  sendOnInboundBooking: boolean;
  respectDndColumn: boolean;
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
}

export interface WhatsAppStatusResponse {
  configured: boolean;
  provider: WhatsAppProviderType;
  senderDisplay: string;
  config: WhatsAppAutomationConfig;
  logs: WhatsAppLogEntry[];
  stats: {
    totalSent: number;
    totalFailed: number;
    postCallSent: number;
  };
}

