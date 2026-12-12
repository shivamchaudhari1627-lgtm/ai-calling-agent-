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

export interface CallHistoryEntry {
  callSid: string;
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
  error: string | null;
}

export interface AgentConfig {
  language: ConversationLanguage;
  voiceName: string;
  systemPrompt: string;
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
