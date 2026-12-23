import type {
  ConversationLanguage,
  EmailAudienceTarget,
  EmailAutomationConfig,
  EmailLogEntry,
  InboundBookingDetails,
  SheetCustomer,
  CallStatus,
} from '../types/calling';
import {
  extractCourseHintFromCustomer,
  normalizeWhatsAppDigits,
  renderWhatsAppMessage,
  type WhatsAppRenderContext,
} from './whatsapp.ts';

export const EMAIL_LOGS_SHEET_TAB_NAME = 'Email Logs';

export const EMAIL_LOGS_SHEET_HEADERS = [
  'Log ID',
  'Timestamp (IST)',
  'Customer Name',
  'Email Address',
  'Phone Number',
  'Trigger',
  'Gateway',
  'Status',
  'Subject',
  'Message',
  'Email Msg ID',
  'Error / Notes',
] as const;

const EMAIL_ADDRESS_REGEX = /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/;

/**
 * Strips CR, LF, NUL and control characters to prevent SMTP header / MIME injection.
 */
export function sanitizeEmailHeaderValue(raw: unknown, maxLength: number = 200): string {
  const cleaned = String(raw ?? '')
    .replace(/[\r\n\0\u0001-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, maxLength);
}

/**
 * Normalizes and validates an email address strictly (RFC length cap 254, single address, no CRLF).
 */
export function normalizeEmailAddress(rawEmail: unknown): string {
  const raw = String(rawEmail ?? '').trim();
  if (!raw || raw.length > 254 || /[\r\n\0]/.test(raw)) {
    return '';
  }
  const lowered = raw.toLowerCase();
  if (!EMAIL_ADDRESS_REGEX.test(lowered)) {
    return '';
  }
  const [localPart, domainPart] = lowered.split('@');
  if (!localPart || !domainPart || localPart.length > 64 || domainPart.includes('..')) {
    return '';
  }
  return lowered;
}

export function isValidEmailAddress(rawEmail: unknown): boolean {
  return Boolean(normalizeEmailAddress(rawEmail));
}

/**
 * Escapes HTML special characters to neutralize any untrusted user/sheet string rendered into HTML email.
 */
export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Allows strictly https://, http://, or upi:// links in rendered email action blocks.
 */
export function sanitizeSafeEmailActionHref(rawUrl: unknown): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed || /[\s\r\n<>"]/.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'upi:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function getDefaultEmailBulkSubject(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return '{name}, {company} से आपकी पूछताछ के संबंध में जानकारी';
  }
  if (language === 'English') {
    return '{name}, details and brochure from {company}';
  }
  return '{name}, {company} se aapki enquiry ke details aur brochure';
}

export function getDefaultEmailBulkBody(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name},\n\nहम {company} टीम से संपर्क कर रहे हैं। आपके पसंदीदा प्रोग्राम ({course}) की जानकारी और एडमिशन मार्गदर्शन के लिए कृपया इस ईमेल का जवाब दें।\n\nसादर,\n{company}';
  }
  if (language === 'English') {
    return 'Hello {name},\n\nGreetings from {company}. We wanted to share the details, schedule, and brochure information for {course}. Simply reply to this email if you would like a personalised callback or campus visit.\n\nWarm regards,\n{company}';
  }
  return 'Namaste {name},\n\n{company} team ki taraf se aapko {course} ke details aur next steps share kar rahe hain. Agar aapko brochure, fee details, ya counselling callback chahiye ho toh seedha is email par reply karein.\n\nWarm regards,\n{company}';
}

export function getDefaultEmailCompletedSubject(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'हमारी कॉल के बाद फॉलो-अप — {name}';
  }
  if (language === 'English') {
    return 'Thank you for speaking with us today, {name}';
  }
  return 'Aaj call par baat karne ke liye thank you, {name}';
}

export function getDefaultEmailCompletedBody(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name},\n\nआज हमारी बात करने के लिए धन्यवाद!\n\n{summary}\n\nकिसी भी अतिरिक्त जानकारी के लिए आप सीधे इस ईमेल पर जवाब दे सकते हैं।\n\nसादर,\n{company}';
  }
  if (language === 'English') {
    return 'Hi {name},\n\nThank you for speaking with us today!\n\n{summary}\n\nFeel free to reply directly to this email if you have any questions.\n\nBest regards,\n{company}';
  }
  return 'Namaste {name},\n\nAaj call par baat karne ke liye thank you!\n\n{summary}\n\nAgar aapko koi aur detail ya brochure chahiye ho toh aap directly is email par reply kar sakte hain.\n\nWarm regards,\n{company}';
}

export function getDefaultEmailMissedSubject(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'हमने आपको कॉल करने की कोशिश की थी — {name}';
  }
  if (language === 'English') {
    return 'We tried calling you earlier — {name}';
  }
  return 'Humne aapko call try kiya tha — {name}';
}

export function getDefaultEmailMissedBody(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name},\n\nहमने अभी आपको आपकी पूछताछ के संबंध में कॉल करने की कोशिश की थी लेकिन बात नहीं हो पाई। कृपया हमें अपना सुविधाजनक समय ईमेल करें ताकि हम आपको वापस कॉल कर सकें।\n\nसादर,\n{company}';
  }
  if (language === 'English') {
    return 'Hi {name},\n\nWe tried reaching you on the phone a short while ago regarding your enquiry, but could not connect. Please reply with a convenient time if you would like us to call you back.\n\nBest regards,\n{company}';
  }
  return 'Hi {name},\n\nHumne abhi aapko call try kiya tha par connect nahi ho paaya. Jab aap free hon toh please apna convenient time reply kar dijiye, hum aapko callback kar lenge.\n\nWarm regards,\n{company}';
}

export function getDefaultEmailBookingSubject(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'बुकिंग कन्फर्मेशन ({bookingId}) — {name}';
  }
  if (language === 'English') {
    return 'Booking Confirmed ({bookingId}) — {equipment}';
  }
  return 'Aapki Booking Confirm ho gayi hai ({bookingId})';
}

export function getDefaultEmailBookingBody(language: ConversationLanguage = 'Hinglish'): string {
  if (language === 'Hindi') {
    return 'नमस्ते {name},\n\nआपकी बुकिंग कन्फर्म हो गई है!\nबुकिंग आईडी: {bookingId}\nविवरण: {equipment}\nसमय: {dateTime}\n\nहमारे साथ जुड़ने के लिए धन्यवाद!\n{company}';
  }
  if (language === 'English') {
    return 'Hi {name},\n\nYour booking is confirmed!\nBooking ID: {bookingId}\nRequest: {equipment}\nPreferred Time: {dateTime}\n\nThank you for reaching out to us!\n{company}';
  }
  return 'Hi {name},\n\nAapki booking confirm ho gayi hai!\nBooking ID: {bookingId}\nDetails: {equipment}\nPreferred Time: {dateTime}\n\nConnect karne ke liye thank you!\n{company}';
}

export function buildDefaultEmailConfig(
  language: ConversationLanguage = 'Hinglish'
): EmailAutomationConfig {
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
    senderBrandName: 'VaaniDial',
    locationLink: '',
    paymentLink: '',
    brochureLink: '',
    delayBetweenEmailsMs: 2000,
    bulkSubjectTemplate: getDefaultEmailBulkSubject(language),
    bulkBodyTemplate: getDefaultEmailBulkBody(language),
    instantFollowUpSubject: getDefaultEmailCompletedSubject(language),
    instantFollowUpTemplate: getDefaultEmailCompletedBody(language),
    completedCallSubject: getDefaultEmailCompletedSubject(language),
    completedCallTemplate: getDefaultEmailCompletedBody(language),
    missedCallSubject: getDefaultEmailMissedSubject(language),
    missedCallTemplate: getDefaultEmailMissedBody(language),
    bookingConfirmSubject: getDefaultEmailBookingSubject(language),
    bookingConfirmTemplate: getDefaultEmailBookingBody(language),
    updatedAt: new Date().toISOString(),
  };
}

export function computeJitteredEmailDelayMs(
  baseDelayMs: number,
  randomFactor: number = Math.random()
): number {
  const safeBase = Math.max(500, Math.min(10_000, Math.round(Number(baseDelayMs) || 2000)));
  const clampedRand = Math.max(0, Math.min(1, randomFactor));
  return safeBase + Math.round(clampedRand * 900);
}

export interface EmailRenderContext extends WhatsAppRenderContext {
  email?: string;
}

export function renderEmailSubject(template: string, ctx: EmailRenderContext): string {
  const rendered = renderWhatsAppMessage(template, ctx).replace(/\{email\}/gi, ctx.email || '');
  return sanitizeEmailHeaderValue(rendered, 180) || 'Follow-up from VaaniDial';
}

export function renderEmailText(template: string, ctx: EmailRenderContext): string {
  return renderWhatsAppMessage(template, ctx).replace(/\{email\}/gi, ctx.email || '');
}

/**
 * Generates an XSS-safe, clean editorial HTML email body matching the plain-text message,
 * optional booking confirmation block, and validated HTTPS action links.
 */
export function buildFormattedEmailHtml(params: {
  brandName?: string;
  subject: string;
  messageText: string;
  booking?: InboundBookingDetails | null;
  includeBookingConfirm?: boolean;
  locationLink?: string;
  paymentLink?: string;
  brochureLink?: string;
}): string {
  const safeBrand = escapeHtml(sanitizeEmailHeaderValue(params.brandName || 'VaaniDial', 80));
  const safeSubject = escapeHtml(sanitizeEmailHeaderValue(params.subject, 180));

  const paragraphs = String(params.messageText ?? '')
    .trim()
    .split(/\n{2,}/)
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="margin:0 0 14px 0;color:#27272A;font-size:15px;line-height:1.6;">${escapeHtml(
          block
        ).replace(/\n/g, '<br/>')}</p>`
    )
    .join('');

  const showBooking = Boolean(params.booking && params.includeBookingConfirm !== false);
  const bookingHtml = showBooking && params.booking
    ? `<div style="margin:18px 0;padding:16px 18px;border:1px solid #E4E4E7;border-radius:12px;background:#FAF9F7;">
        <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:#F2511F;margin-bottom:6px;">Booking Confirmation · ${escapeHtml(
          params.booking.bookingId
        )}</div>
        <div style="font-size:14px;font-weight:600;color:#0B0B0C;margin-bottom:4px;">${escapeHtml(
          params.booking.equipmentItem
        )}</div>
        <div style="font-size:13px;color:#3A3A3C;">Preferred Time: ${escapeHtml(
          params.booking.preferredDateTime
        )} · Status: ${escapeHtml(params.booking.bookingStatus)}</div>
      </div>`
    : '';

  const links: Array<{ label: string; href: string }> = [];
  const safeLoc = sanitizeSafeEmailActionHref(params.locationLink);
  const safePay = sanitizeSafeEmailActionHref(params.paymentLink);
  const safeBrochure = sanitizeSafeEmailActionHref(params.brochureLink);
  if (safeLoc) links.push({ label: 'View Location', href: safeLoc });
  if (safePay) links.push({ label: 'Complete Payment', href: safePay });
  if (safeBrochure) links.push({ label: 'Open Brochure / Catalog', href: safeBrochure });

  const linksHtml =
    links.length > 0
      ? `<div style="margin:20px 0 8px 0;">${links
          .map(
            (item) =>
              `<a href="${escapeHtml(
                item.href
              )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin:0 8px 8px 0;padding:10px 18px;border-radius:999px;background:#0B0B0C;color:#FFFFFF;font-size:13px;font-weight:500;text-decoration:none;">${escapeHtml(
                item.label
              )}</a>`
          )
          .join('')}</div>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeSubject}</title>
</head>
<body style="margin:0;padding:24px 12px;background:#FAF9F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #EAEAE6;border-radius:16px;padding:28px 28px 22px 28px;">
    <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#8A8A8E;margin-bottom:18px;">${safeBrand}</div>
    ${paragraphs}
    ${bookingHtml}
    ${linksHtml}
    <div style="margin-top:24px;padding-top:14px;border-top:1px solid #F0EFEA;font-size:12px;color:#8A8A8E;">
      Sent automatically by ${safeBrand}. Simply reply to this email if you need any further assistance.
    </div>
  </div>
</body>
</html>`;
}

/**
 * Renders an enriched follow-up email (subject, plain text, and HTML) combining
 * template text, AI summary, optional booking card, and verified external links.
 */
export function renderInstantFollowUpEmail(params: {
  subjectTemplate: string;
  bodyTemplate: string;
  brandName?: string;
  name: string;
  email?: string;
  summary?: string;
  phone?: string;
  company?: string;
  extraFields?: Record<string, string>;
  booking?: InboundBookingDetails | null;
  includeBookingConfirm?: boolean;
  locationLink?: string;
  paymentLink?: string;
  brochureLink?: string;
}): { subject: string; text: string; html: string } {
  const rawBody = String(params.bodyTemplate ?? '').trim();
  const hasToken = (re: RegExp) => re.test(rawBody);

  const locationLink = sanitizeSafeEmailActionHref(params.locationLink);
  const paymentLink = sanitizeSafeEmailActionHref(params.paymentLink);
  const brochureLink = sanitizeSafeEmailActionHref(params.brochureLink);
  const bookingTime = params.booking?.preferredDateTime?.trim() || '';

  const renderCtx: EmailRenderContext = {
    name: params.name,
    email: params.email,
    phone: params.phone,
    company: params.company || params.brandName,
    summary: params.summary,
    bookingId: params.booking?.bookingId,
    equipment: params.booking?.equipmentItem,
    dateTime: bookingTime,
    bookingTime,
    locationLink,
    paymentLink,
    brochureLink,
    extraFields: params.extraFields,
  };

  const subject = renderEmailSubject(params.subjectTemplate, renderCtx);
  const renderedBase = renderEmailText(rawBody, renderCtx);

  const plainBlocks: string[] = [renderedBase];
  if (
    params.booking &&
    params.includeBookingConfirm !== false &&
    !hasToken(/\{bookingId\}|\{booking_id\}|\{bookingTime\}|\{booking_time\}|\{dateTime\}/i)
  ) {
    plainBlocks.push(
      `Booking Confirmed (${params.booking.bookingId}): ${params.booking.equipmentItem} · ${params.booking.preferredDateTime}`
    );
  }
  if (locationLink && !hasToken(/\{location\}|\{locationLink\}|\{location_link\}/i)) {
    plainBlocks.push(`Location: ${locationLink}`);
  }
  if (paymentLink && !hasToken(/\{paymentLink\}|\{payment_link\}/i)) {
    plainBlocks.push(`Payment / UPI: ${paymentLink}`);
  }
  if (brochureLink && !hasToken(/\{brochureLink\}|\{brochure_link\}/i)) {
    plainBlocks.push(`Brochure: ${brochureLink}`);
  }

  const text = plainBlocks.filter(Boolean).join('\n\n').trim();
  const html = buildFormattedEmailHtml({
    brandName: params.brandName || params.company || 'VaaniDial',
    subject,
    messageText: renderedBase,
    booking: params.booking,
    includeBookingConfirm: params.includeBookingConfirm,
    locationLink,
    paymentLink,
    brochureLink,
  });

  return { subject, text, html };
}

/**
 * Selects eligible SheetCustomer recipients for bulk automated Email sending
 * with DND protection, strict email validation, status/gender/interest filtering, and deduplication by email.
 */
export function selectEmailAudience(
  customers: SheetCustomer[],
  target: EmailAudienceTarget,
  options?: {
    respectDndColumn?: boolean;
    interestedPhones?: Set<string>;
  }
): SheetCustomer[] {
  const respectDnd = options?.respectDndColumn ?? true;
  const interestedPhones = options?.interestedPhones ?? new Set<string>();
  const seenEmails = new Set<string>();
  const selected: SheetCustomer[] = [];

  for (const c of customers) {
    if (respectDnd && c.dndBlocked) continue;
    const normalizedEmail = normalizeEmailAddress(c.email);
    if (!normalizedEmail) continue;

    const waDigits = normalizeWhatsAppDigits(c.normalizedPhone || c.phone);

    let matches = true;
    if (target === 'pending') {
      matches = c.status === 'Pending';
    } else if (target === 'completed') {
      matches = c.status === 'Completed';
    } else if (target === 'missed') {
      matches = c.status === 'No Answer' || c.status === 'Busy' || c.status === 'Failed';
    } else if (target === 'interested') {
      matches = Boolean(
        (waDigits && interestedPhones.has(waDigits)) ||
          (c.normalizedPhone && interestedPhones.has(c.normalizedPhone))
      );
    } else if (target === 'men') {
      matches = c.gender === 'male';
    } else if (target === 'women') {
      matches = c.gender === 'female';
    }

    if (!matches) continue;
    if (seenEmails.has(normalizedEmail)) continue;
    seenEmails.add(normalizedEmail);
    selected.push(c);
  }

  return selected;
}

/**
 * Decides whether a finished call should trigger an automatic post-call follow-up email.
 */
export function resolvePostCallEmailTrigger(params: {
  config: EmailAutomationConfig;
  status: CallStatus;
  interested: boolean;
  booking?: InboundBookingDetails | null;
  summary: string;
  customerSummary?: string;
  customerName: string;
  email: string;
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
  normalizedEmail: string;
  subject: string;
  messageText: string;
  htmlBody: string;
} {
  const normalizedEmail = normalizeEmailAddress(params.email);
  if (!params.config.autoSendAfterCall || !normalizedEmail) {
    return {
      shouldSend: false,
      trigger: null,
      normalizedEmail: '',
      subject: '',
      messageText: '',
      htmlBody: '',
    };
  }

  const effectiveSummary =
    params.config.includeAiSummary !== false
      ? String(params.customerSummary || params.summary || '').trim()
      : '';
  const includeBookingConfirm = params.config.includeBookingConfirm !== false;
  const brandName = params.config.senderBrandName || params.company || 'VaaniDial';

  if (params.booking && params.config.sendOnInboundBooking) {
    const rendered = renderInstantFollowUpEmail({
      subjectTemplate: params.config.bookingConfirmSubject,
      bodyTemplate: params.config.bookingConfirmTemplate,
      brandName,
      name: params.booking.customerName || params.customerName,
      email: normalizedEmail,
      phone: params.phone,
      company: params.company,
      summary: effectiveSummary,
      booking: params.booking,
      includeBookingConfirm,
      locationLink: params.config.locationLink,
      paymentLink: params.config.paymentLink,
      brochureLink: params.config.brochureLink,
    });
    return {
      shouldSend: true,
      trigger: 'inbound-booking',
      normalizedEmail,
      subject: rendered.subject,
      messageText: rendered.text,
      htmlBody: rendered.html,
    };
  }

  const completedSubj =
    (params.config.instantFollowUpSubject || '').trim() || params.config.completedCallSubject;
  const completedTpl =
    (params.config.instantFollowUpTemplate || '').trim() || params.config.completedCallTemplate;

  if (params.interested && params.config.sendOnInterested) {
    const rendered = renderInstantFollowUpEmail({
      subjectTemplate: completedSubj,
      bodyTemplate: completedTpl,
      brandName,
      name: params.customerName,
      email: normalizedEmail,
      phone: params.phone,
      company: params.company,
      summary: effectiveSummary,
      extraFields: params.extraFields,
      booking: params.booking,
      includeBookingConfirm,
      locationLink: params.config.locationLink,
      paymentLink: params.config.paymentLink,
      brochureLink: params.config.brochureLink,
    });
    return {
      shouldSend: true,
      trigger: 'post-call-interested',
      normalizedEmail,
      subject: rendered.subject,
      messageText: rendered.text,
      htmlBody: rendered.html,
    };
  }

  if (params.status === 'Completed' && params.config.sendOnCompleted) {
    const rendered = renderInstantFollowUpEmail({
      subjectTemplate: completedSubj,
      bodyTemplate: completedTpl,
      brandName,
      name: params.customerName,
      email: normalizedEmail,
      phone: params.phone,
      company: params.company,
      summary: effectiveSummary,
      extraFields: params.extraFields,
      booking: params.booking,
      includeBookingConfirm,
      locationLink: params.config.locationLink,
      paymentLink: params.config.paymentLink,
      brochureLink: params.config.brochureLink,
    });
    return {
      shouldSend: true,
      trigger: 'post-call-completed',
      normalizedEmail,
      subject: rendered.subject,
      messageText: rendered.text,
      htmlBody: rendered.html,
    };
  }

  if (
    (params.status === 'No Answer' || params.status === 'Busy' || params.status === 'Failed') &&
    params.config.sendOnMissed
  ) {
    const rendered = renderInstantFollowUpEmail({
      subjectTemplate: params.config.missedCallSubject,
      bodyTemplate: params.config.missedCallTemplate,
      brandName,
      name: params.customerName,
      email: normalizedEmail,
      phone: params.phone,
      company: params.company,
      extraFields: params.extraFields,
      includeBookingConfirm: false,
      locationLink: params.config.locationLink,
      paymentLink: params.config.paymentLink,
      brochureLink: params.config.brochureLink,
    });
    return {
      shouldSend: true,
      trigger: 'post-call-missed',
      normalizedEmail,
      subject: rendered.subject,
      messageText: rendered.text,
      htmlBody: rendered.html,
    };
  }

  return {
    shouldSend: false,
    trigger: null,
    normalizedEmail: '',
    subject: '',
    messageText: '',
    htmlBody: '',
  };
}

export function buildSafeMailtoUrl(
  rawEmail: string,
  subject: string,
  bodyText: string
): string | null {
  const email = normalizeEmailAddress(rawEmail);
  if (!email) return null;
  const safeSubj = sanitizeEmailHeaderValue(subject, 160);
  const safeBody = String(bodyText ?? '').trim().slice(0, 1800);
  const params = new URLSearchParams();
  if (safeSubj) params.set('subject', safeSubj);
  if (safeBody) params.set('body', safeBody);
  const query = params.toString();
  return query ? `mailto:${email}?${query}` : `mailto:${email}`;
}

export function buildEmailAudienceLabel(target: EmailAudienceTarget): string {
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

export function buildEmailLogMatchKey(
  entry: Pick<EmailLogEntry, 'id' | 'email' | 'timestamp'>
): string {
  const cleanId = String(entry.id ?? '').trim();
  if (cleanId) return cleanId.toLowerCase();
  return `${normalizeEmailAddress(entry.email)}::${String(entry.timestamp ?? '').trim()}`;
}

export interface ParsedEmailSheetRow {
  sheetRowNumber: number;
  logId: string;
  timestamp: string;
  customerName: string;
  email: string;
  phone: string;
  status: string;
}

export function parseEmailLogsSheetValues(rows: string[][]): ParsedEmailSheetRow[] {
  if (!Array.isArray(rows) || rows.length <= 1) return [];
  const header = rows[0].map((cell) => String(cell ?? '').trim().toLowerCase());
  const idIdx = Math.max(0, header.findIndex((h) => h.includes('log id') || h === 'id'));
  const tsIdx = header.findIndex((h) => h.includes('time'));
  const nameIdx = header.findIndex((h) => h.includes('name'));
  const emailIdx = header.findIndex((h) => h.includes('email'));
  const phoneIdx = header.findIndex((h) => h.includes('phone') || h.includes('mobile'));
  const statusIdx = header.findIndex((h) => h.includes('status'));

  const out: ParsedEmailSheetRow[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i] ?? [];
    const logId = String(r[idIdx] ?? '').trim();
    const email = emailIdx >= 0 ? String(r[emailIdx] ?? '').trim() : '';
    const phone = phoneIdx >= 0 ? String(r[phoneIdx] ?? '').trim() : '';
    const timestamp = tsIdx >= 0 ? String(r[tsIdx] ?? '').trim() : '';
    const customerName = nameIdx >= 0 ? String(r[nameIdx] ?? '').trim() : '';
    const status = statusIdx >= 0 ? String(r[statusIdx] ?? '').trim() : '';
    if (!logId && !email) continue;
    out.push({
      sheetRowNumber: i + 1,
      logId,
      timestamp,
      customerName,
      email,
      phone,
      status,
    });
  }
  return out;
}

export function extractCustomerCourseHint(customer: SheetCustomer): string {
  return extractCourseHintFromCustomer(customer);
}
