import type {
  CallHistoryEntry,
  CallStatus,
  ConversationLanguage,
  InboundBookingDetails,
  SheetCustomer,
  WhatsAppAudienceTarget,
  WhatsAppAutomationConfig,
  WhatsAppLogEntry,
} from '../types/calling';

export const WHATSAPP_LOGS_SHEET_TAB_NAME = 'WhatsApp Logs';

export const WHATSAPP_LOGS_SHEET_HEADERS = [
  'Log ID',
  'Timestamp (IST)',
  'Customer Name',
  'Phone Number',
  'Trigger',
  'Gateway',
  'Status',
  'Message',
  'WhatsApp Msg ID',
  'Error / Notes',
] as const;

/**
 * Formats an Indian/international phone number into strict WhatsApp E.164 digits
 * without a leading '+' (e.g. "919876543210") for Meta Cloud API & wa.me links.
 */
export function normalizeWhatsAppDigits(rawPhone: string): string {
  const digits = String(rawPhone ?? '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^0[6-9]/.test(digits)) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^91[6-9]/.test(digits)) {
    return digits;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return '';
}

/**
 * Formats a phone number into strict E.164 with '+' prefix ("+919876543210") for Twilio WhatsApp.
 */
export function formatWhatsAppE164(rawPhone: string): string {
  const digits = normalizeWhatsAppDigits(rawPhone);
  return digits ? `+${digits}` : '';
}

export function getDefaultWhatsAppBulkTemplate(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name}, मैं पारुल यूनिवर्सिटी एडमिशन टीम से बात कर रही हूँ। आपके पसंदीदा कोर्स ({course}) की जानकारी और एडमिशन प्रक्रिया के लिए कृपया हमें रिप्लाई करें। धन्यवाद!';
  }
  if (language === 'English') {
    return 'Hello {name}, greetings from Parul University Admissions! We tried connecting with you regarding {course}. Reply here if you would like the official brochure, scholarship details, or a counselling callback.';
  }
  return 'Namaste {name}! Parul University Admissions team ki taraf se message. Aapke interested course ({course}) aur admission details ke liye official brochure chahiye ho toh yahan reply karein. Thank you!';
}

export function getDefaultWhatsAppCompletedTemplate(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name}, आज हमारी बात करने के लिए धन्यवाद! {summary} किसी भी सहायता के लिए आप सीधे इस व्हाट्सएप नंबर पर मैसेज कर सकते हैं।';
  }
  if (language === 'English') {
    return 'Thank you for speaking with us today, {name}! {summary} Feel free to reply on this WhatsApp number anytime if you need more details.';
  }
  return 'Thank you aaj call par baat karne ke liye, {name}! {summary} Agar aapko koi aur detail ya brochure chahiye ho toh aap directly is WhatsApp par reply kar sakte hain.';
}

export function getDefaultWhatsAppMissedTemplate(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name}, हमने अभी आपको कॉल करने की कोशिश की थी लेकिन बात नहीं हो पाई। जब आप फ्री हों तो कृपया यहाँ टाइम बता दें ताकि हम आपको कॉल कर सकें।';
  }
  if (language === 'English') {
    return 'Hi {name}, we tried calling you a moment ago regarding your enquiry. Please reply with a convenient time if you would like us to call you back!';
  }
  return 'Hi {name}, humne abhi aapko call try kiya tha par connect nahi ho paaya. Jab aap free hon toh yahan reply kar dijiye, hum aapko callback kar lenge!';
}

export function getDefaultWhatsAppBookingTemplate(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name}, आपकी बुकिंग कन्फर्म हो गई है! बुकिंग आईडी: {bookingId} · विवरण: {equipment} · समय: {dateTime}. हमारे साथ जुड़ने के लिए धन्यवाद!';
  }
  if (language === 'English') {
    return 'Hi {name}, your booking is confirmed! Booking ID: {bookingId} · Request: {equipment} · Preferred Time: {dateTime}. Thank you for reaching out!';
  }
  return 'Hi {name}, aapki booking confirm ho gayi hai! Booking ID: {bookingId} · Details: {equipment} · Time: {dateTime}. Reach out karne ke liye thank you!';
}

export function getDefaultWhatsAppInstantFollowUpTemplate(
  language: ConversationLanguage = 'Hinglish'
): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name}, आज हमारी बात करने के लिए धन्यवाद! {summary}';
  }
  if (language === 'English') {
    return 'Hi {name}, thank you for speaking with us today! {summary}';
  }
  return 'Namaste {name}, aaj call par baat karne ke liye thank you! {summary}';
}

export function buildDefaultWhatsAppConfig(
  language: ConversationLanguage = 'Hinglish'
): WhatsAppAutomationConfig {
  return {
    autoSendAfterCall: false,
    sendOnCompleted: true,
    sendOnMissed: true,
    sendOnInterested: true,
    sendOnInboundBooking: true,
    respectDndColumn: true,
    respectCallingWindow: true,
    includeAiSummary: true,
    includeBookingConfirm: true,
    locationLink: '',
    paymentLink: '',
    brochureLink: '',
    instantFollowUpTemplate: getDefaultWhatsAppInstantFollowUpTemplate(language),
    delayBetweenMessagesMs: 2500,
    useApprovedTemplate: false,
    templateName: '',
    templateLanguageCode: language === 'Hindi' ? 'hi' : 'en',
    bulkTemplateText: getDefaultWhatsAppBulkTemplate(language),
    completedCallTemplate: getDefaultWhatsAppCompletedTemplate(language),
    missedCallTemplate: getDefaultWhatsAppMissedTemplate(language),
    bookingConfirmTemplate: getDefaultWhatsAppBookingTemplate(language),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Adds randomized anti-spam jitter (up to +1400ms) on top of configured inter-message delay
 * so linked-device broadcasts pace naturally.
 */
export function computeJitteredWhatsAppDelayMs(
  baseDelayMs: number,
  randomFactor: number = Math.random()
): number {
  const safeBase = Math.max(800, Math.min(10_000, Math.round(Number(baseDelayMs) || 2500)));
  const clampedRand = Math.max(0, Math.min(1, randomFactor));
  return safeBase + Math.round(clampedRand * 1400);
}

export interface WhatsAppRenderContext {
  name?: string;
  phone?: string;
  company?: string;
  location?: string;
  course?: string;
  summary?: string;
  bookingId?: string;
  equipment?: string;
  dateTime?: string;
  bookingTime?: string;
  locationLink?: string;
  paymentLink?: string;
  brochureLink?: string;
  extraFields?: Record<string, string>;
}

/**
 * Resolves placeholders like {name}, [Student Name], {{Course}}, {summary}, {bookingId},
 * {bookingTime}, {location}, {paymentLink}, {brochureLink} cleanly.
 */
export function renderWhatsAppMessage(template: string, ctx: WhatsAppRenderContext): string {
  const safeName = String(ctx.name ?? '').trim() || 'there';
  const extraEntries = Object.entries(ctx.extraFields ?? {});
  const findExtra = (keys: string[]): string => {
    for (const [k, v] of extraEntries) {
      const lower = k.toLowerCase();
      if (keys.some((needle) => lower.includes(needle)) && v.trim()) {
        return v.trim();
      }
    }
    return '';
  };

  const resolvedCourse =
    String(ctx.course ?? '').trim() ||
    findExtra(['course', 'program', 'interest', 'stream', 'branch']) ||
    'your preferred program';
  const resolvedCompany = String(ctx.company ?? '').trim() || 'Parul University';
  const resolvedLocationLink = String(ctx.locationLink ?? '').trim();
  const resolvedLocation = String(ctx.location ?? '').trim() || resolvedLocationLink;
  const resolvedSummary = String(ctx.summary ?? '').trim();
  const resolvedBookingId = String(ctx.bookingId ?? '').trim() || 'CONFIRMED';
  const resolvedEquipment = String(ctx.equipment ?? '').trim() || 'Consultation';
  const resolvedDateTime = String(ctx.bookingTime ?? ctx.dateTime ?? '').trim() || 'As scheduled';
  const resolvedPaymentLink = String(ctx.paymentLink ?? '').trim();
  const resolvedBrochureLink = String(ctx.brochureLink ?? '').trim();

  let out = String(template ?? '').trim();
  if (!out) {
    return `Hello ${safeName}, thank you for connecting with us!`;
  }

  // Replace column-level {{Header Name}} placeholders if present in extraFields
  out = out.replace(/\{\{([^}]+)\}\}/g, (match, rawKey) => {
    const key = String(rawKey).trim().toLowerCase();
    if (key === 'name' || key === 'student name' || key === 'customer name') return safeName;
    if (key === 'phone' || key === 'mobile') return String(ctx.phone ?? '').trim();
    if (key === 'course' || key === 'program') return resolvedCourse;
    if (key === 'company' || key === 'university') return resolvedCompany;
    if (key === 'location' || key === 'city') return resolvedLocation;
    if (key === 'summary') return resolvedSummary;
    if (key === 'bookingtime' || key === 'booking time') return resolvedDateTime;
    if (key === 'paymentlink' || key === 'payment link') return resolvedPaymentLink;
    if (key === 'brochurelink' || key === 'brochure link') return resolvedBrochureLink;
    for (const [colName, colVal] of extraEntries) {
      if (colName.trim().toLowerCase() === key && colVal.trim()) {
        return colVal.trim();
      }
    }
    return match;
  });

  const replacements: Array<[RegExp, string]> = [
    [/\{name\}|\{customer_name\}|\{student_name\}|\[Student Name\]|\[Customer Name\]/gi, safeName],
    [/\{phone\}|\{mobile\}/gi, String(ctx.phone ?? '').trim()],
    [/\{company\}|\{university\}/gi, resolvedCompany],
    [/\{location\}|\{city\}/gi, resolvedLocation],
    [/\{locationLink\}|\{location_link\}/gi, resolvedLocationLink],
    [/\{paymentLink\}|\{payment_link\}/gi, resolvedPaymentLink],
    [/\{brochureLink\}|\{brochure_link\}/gi, resolvedBrochureLink],
    [/\{course\}|\{program\}/gi, resolvedCourse],
    [/\{summary\}/gi, resolvedSummary],
    [/\{bookingId\}|\{booking_id\}/gi, resolvedBookingId],
    [/\{equipment\}|\{item\}/gi, resolvedEquipment],
    [/\{bookingTime\}|\{booking_time\}|\{dateTime\}|\{preferred_date_time\}/gi, resolvedDateTime],
  ];

  for (const [pattern, value] of replacements) {
    out = out.replace(pattern, value);
  }

  return out.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Renders an enriched post-call WhatsApp follow-up message combining the template
 * (with {name}, {summary}, {bookingTime}, {location}, {paymentLink}, {brochureLink})
 * and any enabled structured blocks (booking confirmation, location link, UPI/payment link, brochure link)
 * not already embedded in the template text.
 */
export function renderInstantFollowUpMessage(params: {
  template: string;
  name: string;
  summary?: string;
  phone?: string;
  company?: string;
  extraFields?: Record<string, string>;
  booking?: InboundBookingDetails | null;
  includeBookingConfirm?: boolean;
  locationLink?: string;
  paymentLink?: string;
  brochureLink?: string;
}): string {
  const rawTpl = String(params.template ?? '').trim();
  const hasToken = (re: RegExp) => re.test(rawTpl);

  const locationLink = String(params.locationLink ?? '').trim();
  const paymentLink = String(params.paymentLink ?? '').trim();
  const brochureLink = String(params.brochureLink ?? '').trim();
  const bookingTime = params.booking?.preferredDateTime?.trim() || '';

  const renderedBase = renderWhatsAppMessage(rawTpl, {
    name: params.name,
    phone: params.phone,
    company: params.company,
    summary: params.summary,
    bookingId: params.booking?.bookingId,
    equipment: params.booking?.equipmentItem,
    dateTime: bookingTime,
    bookingTime,
    locationLink,
    paymentLink,
    brochureLink,
    extraFields: params.extraFields,
  });

  const blocks: string[] = [renderedBase];

  if (
    params.booking &&
    params.includeBookingConfirm !== false &&
    !hasToken(/\{bookingId\}|\{booking_id\}|\{bookingTime\}|\{booking_time\}|\{dateTime\}/i)
  ) {
    blocks.push(
      `Booking Confirmed (${params.booking.bookingId}): ${params.booking.equipmentItem} · ${params.booking.preferredDateTime}`
    );
  }
  if (locationLink && !hasToken(/\{location\}|\{locationLink\}|\{location_link\}/i)) {
    blocks.push(`Location: ${locationLink}`);
  }
  if (paymentLink && !hasToken(/\{paymentLink\}|\{payment_link\}/i)) {
    blocks.push(`Payment / UPI: ${paymentLink}`);
  }
  if (brochureLink && !hasToken(/\{brochureLink\}|\{brochure_link\}/i)) {
    blocks.push(`Brochure: ${brochureLink}`);
  }

  return blocks.filter(Boolean).join('\n').trim();
}

/**
 * Selects eligible SheetCustomer recipients for bulk automated WhatsApp sending
 * with DND, valid phone, status/gender/interest filtering, and deduplication by phone.
 */
export function selectWhatsAppAudience(
  customers: SheetCustomer[],
  target: WhatsAppAudienceTarget,
  options?: {
    respectDndColumn?: boolean;
    interestedPhones?: Set<string>;
  }
): SheetCustomer[] {
  const respectDnd = options?.respectDndColumn ?? true;
  const interestedPhones = options?.interestedPhones ?? new Set<string>();
  const seenPhones = new Set<string>();
  const selected: SheetCustomer[] = [];

  for (const c of customers) {
    if (respectDnd && c.dndBlocked) continue;
    const waDigits = normalizeWhatsAppDigits(c.normalizedPhone || c.phone);
    if (!waDigits || !c.phoneValid) continue;

    let matches = true;
    if (target === 'pending') {
      matches = c.status === 'Pending';
    } else if (target === 'completed') {
      matches = c.status === 'Completed';
    } else if (target === 'missed') {
      matches = c.status === 'No Answer' || c.status === 'Busy' || c.status === 'Failed';
    } else if (target === 'interested') {
      matches = interestedPhones.has(waDigits) || interestedPhones.has(c.normalizedPhone);
    } else if (target === 'men') {
      matches = c.gender === 'male';
    } else if (target === 'women') {
      matches = c.gender === 'female';
    }

    if (!matches) continue;
    if (seenPhones.has(waDigits)) continue;
    seenPhones.add(waDigits);
    selected.push(c);
  }

  return selected;
}

/**
 * Generates a strictly validated official Click-to-Chat WhatsApp URL (`https://wa.me/...`).
 * Returns null if the phone number cannot be normalized cleanly.
 */
export function buildSafeWaMeUrl(rawPhone: string, messageText: string): string | null {
  const digits = normalizeWhatsAppDigits(rawPhone);
  if (!digits) return null;
  const trimmed = String(messageText ?? '').trim().slice(0, 1800);
  if (!trimmed) {
    return `https://wa.me/${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(trimmed)}`;
}

/**
 * Decides whether a finished call should trigger an automatic post-call WhatsApp message
 * and selects the right template context with optional customer-language AI summary and link blocks.
 */
export function resolvePostCallWhatsAppTrigger(params: {
  config: WhatsAppAutomationConfig;
  status: CallStatus;
  interested: boolean;
  booking?: InboundBookingDetails | null;
  summary: string;
  customerSummary?: string;
  customerName: string;
  phone: string;
  company?: string;
  extraFields?: Record<string, string>;
}): {
  shouldSend: boolean;
  trigger:
    | 'inbound-booking'
    | 'post-call-interested'
    | 'post-call-completed'
    | 'post-call-missed'
    | null;
  messageText: string;
} {
  if (!params.config.autoSendAfterCall) {
    return { shouldSend: false, trigger: null, messageText: '' };
  }
  const waDigits = normalizeWhatsAppDigits(params.phone);
  if (!waDigits) {
    return { shouldSend: false, trigger: null, messageText: '' };
  }

  const effectiveSummary =
    params.config.includeAiSummary !== false
      ? String(params.customerSummary || params.summary || '').trim()
      : '';
  const includeBookingConfirm = params.config.includeBookingConfirm !== false;
  const locationLink = String(params.config.locationLink ?? '').trim();
  const paymentLink = String(params.config.paymentLink ?? '').trim();
  const brochureLink = String(params.config.brochureLink ?? '').trim();

  if (params.booking && params.config.sendOnInboundBooking) {
    return {
      shouldSend: true,
      trigger: 'inbound-booking',
      messageText: renderInstantFollowUpMessage({
        template: params.config.bookingConfirmTemplate,
        name: params.booking.customerName || params.customerName,
        phone: params.phone,
        summary: effectiveSummary,
        booking: params.booking,
        includeBookingConfirm,
        locationLink,
        paymentLink,
        brochureLink,
      }),
    };
  }

  const completedTpl =
    (params.config.instantFollowUpTemplate || '').trim() || params.config.completedCallTemplate;

  if (params.interested && params.config.sendOnInterested) {
    return {
      shouldSend: true,
      trigger: 'post-call-interested',
      messageText: renderInstantFollowUpMessage({
        template: completedTpl,
        name: params.customerName,
        phone: params.phone,
        company: params.company,
        summary: effectiveSummary,
        extraFields: params.extraFields,
        booking: params.booking,
        includeBookingConfirm,
        locationLink,
        paymentLink,
        brochureLink,
      }),
    };
  }

  if (params.status === 'Completed' && params.config.sendOnCompleted) {
    return {
      shouldSend: true,
      trigger: 'post-call-completed',
      messageText: renderInstantFollowUpMessage({
        template: completedTpl,
        name: params.customerName,
        phone: params.phone,
        company: params.company,
        summary: effectiveSummary,
        extraFields: params.extraFields,
        booking: params.booking,
        includeBookingConfirm,
        locationLink,
        paymentLink,
        brochureLink,
      }),
    };
  }

  if (
    (params.status === 'No Answer' || params.status === 'Busy' || params.status === 'Failed') &&
    params.config.sendOnMissed
  ) {
    return {
      shouldSend: true,
      trigger: 'post-call-missed',
      messageText: renderWhatsAppMessage(params.config.missedCallTemplate, {
        name: params.customerName,
        phone: params.phone,
        company: params.company,
        locationLink,
        paymentLink,
        brochureLink,
        extraFields: params.extraFields,
      }),
    };
  }

  return { shouldSend: false, trigger: null, messageText: '' };
}

/**
 * Validates user/env-supplied webhook URL to prevent SSRF against loopback, private, or link-local hosts.
 */
export function validateSafeExternalWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return { valid: false, reason: 'Webhook URL is empty.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Webhook URL is not a valid URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Webhook URL must use https:// or http://.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return {
      valid: false,
      reason: 'Webhook URL cannot point to loopback, private, or link-local addresses.',
    };
  }
  return { valid: true };
}

export function extractCourseHintFromCustomer(customer: SheetCustomer): string {
  for (const [k, v] of Object.entries(customer.extraFields ?? {})) {
    if (/course|program|branch|stream|interest|equipment|product/i.test(k) && v.trim()) {
      return v.trim();
    }
  }
  return '';
}

export function buildAudienceLabel(target: WhatsAppAudienceTarget): string {
  switch (target) {
    case 'everyone':
      return 'Everyone';
    case 'pending':
      return 'Pending Only';
    case 'completed':
      return 'Completed Calls';
    case 'missed':
      return 'Missed / No Answer';
    case 'interested':
      return 'Interested Leads';
    case 'men':
      return 'All Men';
    case 'women':
      return 'All Women';
  }
}

export function sanitizePostCallHistoryForLog(entry: CallHistoryEntry): WhatsAppRenderContext {
  return {
    name: entry.customerName,
    phone: entry.phone,
    company: entry.company,
    summary: entry.summary,
  };
}

export function buildWhatsAppLogMatchKey(entry: Pick<WhatsAppLogEntry, 'id' | 'phone' | 'timestamp'>): string {
  const cleanId = String(entry.id ?? '').trim();
  if (cleanId) return cleanId.toLowerCase();
  const digits = normalizeWhatsAppDigits(entry.phone);
  return `${digits}::${String(entry.timestamp ?? '').trim()}`;
}

export interface ParsedWhatsAppSheetRow {
  sheetRowNumber: number;
  logId: string;
  timestamp: string;
  customerName: string;
  phone: string;
  status: string;
}

export function parseWhatsAppLogsSheetValues(rows: string[][]): ParsedWhatsAppSheetRow[] {
  if (!Array.isArray(rows) || rows.length <= 1) return [];
  const header = rows[0].map((cell) => String(cell ?? '').trim().toLowerCase());
  const idIdx = Math.max(0, header.findIndex((h) => h.includes('log id') || h === 'id'));
  const tsIdx = header.findIndex((h) => h.includes('time'));
  const nameIdx = header.findIndex((h) => h.includes('name'));
  const phoneIdx = header.findIndex((h) => h.includes('phone') || h.includes('mobile'));
  const statusIdx = header.findIndex((h) => h.includes('status'));

  const out: ParsedWhatsAppSheetRow[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i] ?? [];
    const logId = String(r[idIdx] ?? '').trim();
    const phone = phoneIdx >= 0 ? String(r[phoneIdx] ?? '').trim() : '';
    const timestamp = tsIdx >= 0 ? String(r[tsIdx] ?? '').trim() : '';
    const customerName = nameIdx >= 0 ? String(r[nameIdx] ?? '').trim() : '';
    const status = statusIdx >= 0 ? String(r[statusIdx] ?? '').trim() : '';
    if (!logId && !phone) continue;
    out.push({
      sheetRowNumber: i + 1,
      logId,
      timestamp,
      customerName,
      phone,
      status,
    });
  }
  return out;
}

