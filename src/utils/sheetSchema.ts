import type {
  CallStatus,
  ConversationLanguage,
  SheetColumnMap,
  SheetCustomer,
} from '../types/calling';
import { detectMemberGender } from './memberGrouping.ts';

export const CALL_STATUSES: readonly CallStatus[] = [
  'Pending',
  'Calling',
  'Completed',
  'No Answer',
  'Busy',
  'Failed',
] as const;

export const SUPPORTED_LANGUAGES: readonly ConversationLanguage[] = [
  'Hindi',
  'English',
  'Hinglish',
] as const;

export const ALLOWED_VOICE_NAMES = [
  'Kore',
  'Aoede',
  'Zephyr',
  'Puck',
  'Charon',
] as const;

const SPREADSHEET_ID_REGEX = /^[a-zA-Z0-9-_]{10,120}$/;
const FORMULA_PREFIX_REGEX = /^[\s]*[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula prefixes (=, +, -, @, tab, CR) and caps cell length
 * before writing strings back to Google Sheets so untrusted call text cannot run as formulas.
 */
export function sanitizeSheetCellValue(raw: string, maxLength: number = 2000): string {
  const cleaned = String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .trim();
  if (!cleaned) return '';
  const safe = FORMULA_PREFIX_REGEX.test(cleaned) ? `'${cleaned}` : cleaned;
  return safe.slice(0, maxLength);
}

/**
 * Extracts and validates a Google Spreadsheet ID from a full URL or raw ID.
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const candidate = urlMatch ? urlMatch[1] : trimmed;
  if (!SPREADSHEET_ID_REGEX.test(candidate)) {
    return null;
  }
  return candidate;
}

/**
 * Converts a 0-based column index into Google Sheets A1 column letters (0 -> A, 25 -> Z, 26 -> AA).
 */
export function columnIndexToLetter(index: number): string {
  if (index < 0 || !Number.isInteger(index)) return 'A';
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

/**
 * Normalizes an Indian phone number to +91XXXXXXXXXX when valid.
 */
export function normalizeIndianPhone(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Missing phone number' };
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return { valid: true, normalized: `+91${digits}` };
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    return { valid: true, normalized: `+91${digits.slice(1)}` };
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return { valid: true, normalized: `+${digits}` };
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return {
      valid: true,
      normalized: trimmed.startsWith('+') ? `+${digits}` : `+${digits}`,
    };
  }
  return {
    valid: false,
    normalized: trimmed,
    error: 'Invalid phone number format',
  };
}

/**
 * Normalizes any raw cell value into one of the 6 canonical call statuses.
 */
export function normalizeCallStatus(raw: string | undefined | null): CallStatus {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean || clean === 'pending' || clean === 'new' || clean === 'queued' || clean === 'uncalled') {
    return 'Pending';
  }
  if (clean === 'calling' || clean === 'in-progress' || clean === 'in progress' || clean === 'ringing' || clean === 'dialing') {
    return 'Calling';
  }
  if (clean === 'completed' || clean === 'called' || clean === 'answered' || clean === 'done' || clean === 'interested' || clean === 'not interested') {
    return 'Completed';
  }
  if (clean.includes('no answer') || clean === 'no-answer' || clean === 'unanswered' || clean === 'missed') {
    return 'No Answer';
  }
  if (clean.includes('busy') || clean === 'declined' || clean === 'rejected') {
    return 'Busy';
  }
  if (clean.includes('fail') || clean.includes('error') || clean === 'canceled' || clean === 'cancelled') {
    return 'Failed';
  }
  return 'Pending';
}

function matchHeader(headers: string[], patterns: RegExp[], used: Set<number>): number {
  for (const pattern of patterns) {
    const idx = headers.findIndex((h, i) => !used.has(i) && pattern.test(h.trim().toLowerCase()));
    if (idx !== -1) {
      used.add(idx);
      return idx;
    }
  }
  return -1;
}

/**
 * Maps arbitrary Google Sheet header rows onto canonical customer fields plus all remaining extra columns.
 */
export function detectSheetColumns(rawHeaders: string[]): SheetColumnMap {
  const headers = rawHeaders.map((h) => (h || '').trim());
  const used = new Set<number>();

  const nameIndex = matchHeader(
    headers,
    [/^customer\s*name$/, /^full\s*name$/, /^lead\s*name$/, /^name$/, /customer.*name/, /\bname\b/],
    used
  );
  const phoneIndex = matchHeader(
    headers,
    [/^phone\s*number$/, /^mobile\s*number$/, /^phone$/, /^mobile$/, /phone|mobile|contact\s*no|whatsapp|tel/],
    used
  );
  const emailIndex = matchHeader(
    headers,
    [/^email\s*address$/, /^email$/, /e-?mail/],
    used
  );
  const companyIndex = matchHeader(
    headers,
    [/^company\s*name$/, /^company$/, /^organization$/, /^business/, /company|org|firm/],
    used
  );
  const locationIndex = matchHeader(
    headers,
    [/^location$/, /^city$/, /^address$/, /^region$/, /^state$/, /location|city|area|place/],
    used
  );
  const genderIndex = matchHeader(
    headers,
    [/^gender$/, /^sex$/, /^male\s*\/\s*female$/, /^m\s*\/\s*f$/, /^salutation$/, /^title$/],
    used
  );
  const statusIndex = matchHeader(
    headers,
    [/^call\s*status$/, /^status$/, /call.*status|dial.*status/],
    used
  );
  const dndIndex = matchHeader(
    headers,
    [/^dnd$/, /^do\s*not\s*call$/, /^do\s*not\s*disturb$/, /dnd|opt[\s-]?out/],
    used
  );
  const consentIndex = matchHeader(
    headers,
    [/^consent$/, /^call\s*consent$/, /consent|permission/],
    used
  );
  const summaryIndex = matchHeader(
    headers,
    [/^call\s*summary$/, /^summary$/, /^call\s*notes$/, /^notes$/],
    used
  );
  const lastCalledIndex = matchHeader(
    headers,
    [/^last\s*called$/, /^call\s*time$/, /^called\s*at$/, /^timestamp$/],
    used
  );
  const durationIndex = matchHeader(
    headers,
    [/^call\s*duration$/, /^duration$/],
    used
  );

  const extraColumns: Array<{ index: number; header: string }> = [];
  headers.forEach((header, index) => {
    if (!used.has(index) && header.length > 0) {
      extraColumns.push({ index, header });
    }
  });

  return {
    nameIndex,
    phoneIndex,
    emailIndex,
    companyIndex,
    locationIndex,
    genderIndex,
    statusIndex,
    dndIndex,
    consentIndex,
    summaryIndex,
    lastCalledIndex,
    durationIndex,
    extraColumns,
  };
}

function evaluateDndAndConsent(
  dndValue: string,
  consentValue: string
): { blocked: boolean; reason: string | null } {
  const dnd = dndValue.trim().toLowerCase();
  if (['yes', 'true', '1', 'y', 'dnd', 'opt-out', 'optout', 'blocked'].includes(dnd)) {
    return { blocked: true, reason: 'Marked DND / Do Not Call in Google Sheet' };
  }

  const consent = consentValue.trim().toLowerCase();
  if (['no', 'false', '0', 'n', 'revoked', 'denied', 'declined'].includes(consent)) {
    return { blocked: true, reason: 'Customer consent marked No in Google Sheet' };
  }

  return { blocked: false, reason: null };
}

/**
 * Parses raw Google Sheets values (`A1:Z`) into strictly typed SheetCustomer records.
 * Never fabricates missing rows or mock customers.
 */
export function parseSheetValuesToCustomers(values: string[][]): {
  headers: string[];
  columnMap: SheetColumnMap;
  customers: SheetCustomer[];
} {
  if (!Array.isArray(values) || values.length === 0) {
    return {
      headers: [],
      columnMap: detectSheetColumns([]),
      customers: [],
    };
  }

  const headers = (values[0] ?? []).map((cell) => String(cell ?? '').trim());
  const columnMap = detectSheetColumns(headers);
  const customers: SheetCustomer[] = [];

  for (let i = 1; i < values.length; i += 1) {
    const row = (values[i] ?? []).map((cell) => String(cell ?? '').trim());
    const hasAnyValue = row.some((cell) => cell.length > 0);
    if (!hasAnyValue) continue;

    const getCell = (idx: number) => (idx >= 0 ? row[idx] ?? '' : '');
    const name = getCell(columnMap.nameIndex);
    const rawPhone = getCell(columnMap.phoneIndex);
    const email = getCell(columnMap.emailIndex);
    const company = getCell(columnMap.companyIndex);
    const location = getCell(columnMap.locationIndex);
    const status = normalizeCallStatus(getCell(columnMap.statusIndex));

    const phoneInfo = normalizeIndianPhone(rawPhone);
    const dndCheck = evaluateDndAndConsent(
      getCell(columnMap.dndIndex),
      getCell(columnMap.consentIndex)
    );

    const extraFields: Record<string, string> = {};
    for (const extra of columnMap.extraColumns) {
      extraFields[extra.header] = row[extra.index] ?? '';
    }

    const genderInfo = detectMemberGender({
      name,
      genderColumnValue: getCell(columnMap.genderIndex),
      extraFields,
    });

    const rowNumber = i + 1;
    customers.push({
      id: `row_${rowNumber}`,
      rowNumber,
      name,
      phone: rawPhone,
      normalizedPhone: phoneInfo.normalized,
      phoneValid: phoneInfo.valid,
      email,
      company,
      location,
      gender: genderInfo.gender,
      genderSource: genderInfo.source,
      status,
      dndBlocked: dndCheck.blocked,
      dndReason: dndCheck.reason,
      extraFields,
      rawRow: row,
    });
  }

  return { headers, columnMap, customers };
}

/**
 * Validates whether a customer row from the latest Google Sheet is eligible for an outbound call.
 */
export function validateCustomerCallEligibility(
  customer: SheetCustomer | undefined,
  options: {
    expectedPhone?: string;
    allowRetry?: boolean;
    respectDndColumn?: boolean;
  } = {}
): { eligible: boolean; requiresRetryAuth: boolean; reason?: string } {
  const { expectedPhone, allowRetry = false, respectDndColumn = true } = options;

  if (!customer) {
    return {
      eligible: false,
      requiresRetryAuth: false,
      reason: 'Customer row no longer exists in the connected Google Sheet.',
    };
  }

  if (!customer.phoneValid || !customer.normalizedPhone) {
    return {
      eligible: false,
      requiresRetryAuth: false,
      reason: 'Customer does not have a valid phone number in the Google Sheet.',
    };
  }

  if (expectedPhone) {
    const expectedNorm = normalizeIndianPhone(expectedPhone);
    if (!expectedNorm.valid || expectedNorm.normalized !== customer.normalizedPhone) {
      return {
        eligible: false,
        requiresRetryAuth: false,
        reason:
          'Phone number mismatch: the number does not match the latest synced Google Sheet row.',
      };
    }
  }

  if (respectDndColumn && customer.dndBlocked) {
    return {
      eligible: false,
      requiresRetryAuth: false,
      reason: customer.dndReason || 'Customer is opted out / DND in Google Sheet.',
    };
  }

  if (customer.status === 'Calling') {
    return {
      eligible: false,
      requiresRetryAuth: false,
      reason: 'A call is already in progress for this customer.',
    };
  }

  if (customer.status !== 'Pending' && !allowRetry) {
    return {
      eligible: false,
      requiresRetryAuth: true,
      reason: `Customer already has status "${customer.status}". Explicit retry authorization is required to prevent duplicate calls.`,
    };
  }

  return { eligible: true, requiresRetryAuth: false };
}

/**
 * Builds the default conversational system prompt for Hindi, English, or Hinglish outbound calls.
 */
export function getDefaultPromptForLanguage(language: ConversationLanguage): string {
  if (language === 'Hindi') {
    return (
      'आप एक विनम्र और पेशेवर हिंदी आउटबाउंड कॉलिंग असिस्टेंट हैं। ' +
      'ग्राहक का नाम लेकर सम्मानपूर्वक नमस्ते कहें, कॉल का उद्देश्य 1-2 छोटे वाक्यों में बताएं, ' +
      'और उनसे पूछें कि क्या वे अभी बात करने के लिए उपलब्ध हैं। ' +
      'अगर ग्राहक व्यस्त हों या कॉल न चाहते हों, तो तुरंत विनम्रता से धन्यवाद कहकर कॉल समाप्त करें।'
    );
  }
  if (language === 'English') {
    return (
      'You are a polite, concise outbound calling assistant speaking clear Indian English. ' +
      'Greet the customer by name, briefly state the purpose of the call in 1-2 sentences, ' +
      'and ask if this is a good time to talk. If the customer asks not to be called or is busy, ' +
      'thank them politely and end the call promptly.'
    );
  }
  return (
    'You are a polite, natural Hinglish outbound calling assistant for Indian customers. ' +
    'Greet the customer warmly by name in conversational Hinglish, share the purpose of the call in 1-2 short sentences, ' +
    'and ask if they have a minute to speak. If they are busy or not interested, thank them politely and wrap up immediately.'
  );
}

/**
 * Determines whether an in-memory active call record has gone stale and should be released
 * so a customer row can never stay permanently locked in the "Calling" state.
 */
export function isActiveCallRecordStale(
  record: {
    terminal: boolean;
    subdomain: string;
    streamConnected: boolean;
    startedAtMs: number;
  },
  nowMs: number = Date.now()
): boolean {
  if (record.terminal) return true;
  const elapsedMs = Math.max(0, nowMs - record.startedAtMs);
  if (record.subdomain === 'voice-demo') {
    // Unattached voice demo ticket expires after 90s; active demo expires after 15m
    if (!record.streamConnected && elapsedMs > 90_000) return true;
    if (elapsedMs > 15 * 60_000) return true;
    return false;
  }
  // Exotel outbound calls have TimeLimit=180s + TimeOut=30s; anything past 6m is stale
  return elapsedMs > 6 * 60_000;
}

/**
 * Reconciles a customer's persisted Google Sheet status against live server call state.
 * - If a live non-stale call is active for this row, overlays "Calling".
 * - If the sheet says "Calling" but NO live call exists on the server, heals it back to "Pending"
 *   and flags `staleCallingCleared: true` so the sheet cell can be cleaned up automatically.
 */
export function reconcileCustomerCallingStatus(
  sheetStatus: CallStatus,
  hasLiveActiveCall: boolean
): { status: CallStatus; staleCallingCleared: boolean } {
  if (hasLiveActiveCall) {
    return { status: 'Calling', staleCallingCleared: false };
  }
  if (sheetStatus === 'Calling') {
    return { status: 'Pending', staleCallingCleared: true };
  }
  return { status: sheetStatus, staleCallingCleared: false };
}

