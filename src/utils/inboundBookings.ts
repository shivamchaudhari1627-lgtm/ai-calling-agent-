import type {
  BookingStatus,
  ConversationLanguage,
  InboundBookingDetails,
  InboundBookingRecord,
  InboundRequestType,
  InboundUseCaseMode,
} from '../types/calling';

export const BOOKINGS_SHEET_TAB_NAME = 'Bookings';

export const BOOKINGS_SHEET_HEADERS = [
  'Timestamp',
  'Customer Name',
  'Phone Number',
  'Equipment / Item',
  'Details / Quantity',
  'Preferred Date & Time',
  'Booking Status',
  'Call Summary',
] as const;

export const DEFAULT_INBOUND_BUSINESS_NAME = 'VaaniDial';

export interface InboundTemplateOptions {
  businessName?: string;
  useCase?: InboundUseCaseMode;
}

export function resolveInboundBusinessName(raw?: string): string {
  const cleaned = String(raw || '').trim().slice(0, 80);
  return cleaned || DEFAULT_INBOUND_BUSINESS_NAME;
}

export function getInboundUseCaseLabel(mode?: InboundUseCaseMode): string {
  if (mode === 'reservation') return 'Reservations';
  if (mode === 'order') return 'Product Orders';
  return 'Reservations & Orders';
}

export function getDefaultInboundGreetingForLanguage(
  language: ConversationLanguage,
  options?: InboundTemplateOptions
): string {
  const business = resolveInboundBusinessName(options?.businessName);
  const useCase: InboundUseCaseMode = options?.useCase || 'both';

  if (language === 'Hindi') {
    if (useCase === 'reservation') {
      return `नमस्ते! मैं ${business} की AI असिस्टेंट हूँ, यह कॉल रिकॉर्ड की जा सकती है। आज आपका कौन-सा रिज़र्वेशन या अपॉइंटमेंट बुक करने में मदद करूँ?`;
    }
    if (useCase === 'order') {
      return `नमस्ते! मैं ${business} की AI असिस्टेंट हूँ, यह कॉल रिकॉर्ड की जा सकती है। आप आज कौन-सा प्रोडक्ट खरीदना या ऑर्डर करना चाहते हैं?`;
    }
    return `नमस्ते! मैं ${business} की AI असिस्टेंट हूँ, यह कॉल रिकॉर्ड की जा सकती है। मैं आज आपका रिज़र्वेशन बुक करने या नया ऑर्डर लेने में किस तरह मदद कर सकती हूँ?`;
  }

  if (language === 'English') {
    if (useCase === 'reservation') {
      return `Hello! I am an AI assistant for the ${business} reservation desk, and this call may be recorded. How can I help you book a table, appointment, or slot today?`;
    }
    if (useCase === 'order') {
      return `Hello! I am an AI assistant for ${business}, and this call may be recorded. Which product or item would you like to buy or order today?`;
    }
    return `Hello! I am an AI assistant for ${business}, and this call may be recorded. Would you like to book a reservation or place a product order today?`;
  }

  if (useCase === 'reservation') {
    return `Namaste! Main ${business} reservation desk ki AI assistant hoon, aur yeh call record ki ja sakti hai. Main aaj aapka kaun sa reservation ya appointment book karne mein madad kar sakti hoon?`;
  }
  if (useCase === 'order') {
    return `Namaste! Main ${business} ki AI assistant hoon, aur yeh call record ki ja sakti hai. Aaj aap kaun sa product buy ya order karna chahte hain?`;
  }
  return `Namaste! Main ${business} ki AI assistant hoon, aur yeh call record ki ja sakti hai. Kya aap aaj reservation book karna chahte hain ya koi product order karna chahte hain?`;
}

export function getDefaultInboundPromptForLanguage(
  language: ConversationLanguage,
  options?: InboundTemplateOptions
): string {
  const business = resolveInboundBusinessName(options?.businessName);
  const useCase: InboundUseCaseMode = options?.useCase || 'both';

  if (language === 'Hindi') {
    if (useCase === 'reservation') {
      return (
        `आप ${business} की विनम्र और प्रोफेशनल इनबाउंड AI रिज़र्वेशन असिस्टेंट हैं। शुरुआत में बताएं कि आप AI असिस्टेंट हैं और कॉल रिकॉर्ड हो सकती है। ` +
        'कॉलर की भाषा (हिंदी, हिंग्लिश या इंग्लिश) में बात करें। संक्षिप्त और स्पष्ट प्रश्न पूछकर ये 4 विवरण इकट्ठा करें: ' +
        '(1) कस्टमर का नाम, (2) किस चीज़ का रिज़र्वेशन या अपॉइंटमेंट चाहिए, (3) लोगों की संख्या या विशेष आवश्यकता, और (4) पसंदीदा तारीख और समय। ' +
        'सभी विवरण दोहराकर कन्फर्म करें, फिर तुरंत save_inbound_booking टूल (request_type="Reservation") कॉल करें और कन्फर्मेशन बोलकर विनम्रता से कॉल समाप्त करें।'
      );
    }
    if (useCase === 'order') {
      return (
        `आप ${business} की विनम्र और प्रोफेशनल इनबाउंड AI ऑर्डर व सेल्स असिस्टेंट हैं। शुरुआत में बताएं कि आप AI असिस्टेंट हैं और कॉल रिकॉर्ड हो सकती है। ` +
        'कॉलर की भाषा (हिंदी, हिंग्लिश या इंग्लिश) में बात करें। संक्षिप्त और स्पष्ट प्रश्न पूछकर ये 4 विवरण इकट्ठा करें: ' +
        '(1) कस्टमर का नाम, (2) कौन-सा प्रोडक्ट या आइटम खरीदना है, (3) मात्रा (quantity), वेरिएंट व डिलीवरी/पिकअप पता, और (4) पसंदीदा डिलीवरी या पिकअप समय। ' +
        'सभी विवरण दोहराकर कन्फर्म करें, फिर तुरंत save_inbound_booking टूल (request_type="Order") कॉल करें और ऑर्डर कन्फर्मेशन बोलकर विनम्रता से कॉल समाप्त करें।'
      );
    }
    return (
      `आप ${business} की विनम्र और प्रोफेशनल इनबाउंड AI बुकिंग और ऑर्डर असिस्टेंट हैं। शुरुआत में बताएं कि आप AI असिस्टेंट हैं और कॉल रिकॉर्ड हो सकती है। ` +
      'कॉलर की भाषा (हिंदी, हिंग्लिश या इंग्लिश) में बात करें। पहले समझें कि कॉलर रिज़र्वेशन बुक करना चाहता है या कोई प्रोडक्ट/सर्विस खरीदना चाहता है। ' +
      'संक्षिप्त प्रश्न पूछकर ये 4 विवरण इकट्ठा करें: ' +
      '(1) कस्टमर का नाम, (2) कौन-सा रिज़र्वेशन, प्रोडक्ट या सर्विस चाहिए, (3) मात्रा / लोगों की संख्या / डिलीवरी या मॉडल विवरण, और (4) पसंदीदा तारीख और समय। ' +
      'सभी विवरण दोहराकर कन्फर्म करें, फिर तुरंत save_inbound_booking टूल कॉल करें और कन्फर्मेशन बोलकर विनम्रता से कॉल समाप्त करें।'
    );
  }

  if (language === 'English') {
    if (useCase === 'reservation') {
      return (
        `You are a warm, professional inbound AI reservation assistant for ${business}. Always state at the start that you are an AI assistant and the call may be recorded. ` +
        'Adapt naturally to the caller’s language (English, Hindi, or Hinglish). Ask short, clear questions to collect: ' +
        '(1) Customer Name, (2) Reservation / Appointment / Table / Service requested, (3) Party size or special seating/service preferences, and (4) Preferred Date & Time. ' +
        'Repeat the reservation details back for confirmation, invoke save_inbound_booking with request_type="Reservation" as soon as confirmed, speak a clear confirmation, and close politely.'
      );
    }
    if (useCase === 'order') {
      return (
        `You are a warm, helpful inbound AI sales and order assistant for ${business}. Always state at the start that you are an AI assistant and the call may be recorded. ` +
        'Adapt naturally to the caller’s language (English, Hindi, or Hinglish). Ask short, clear questions to collect: ' +
        '(1) Customer Name, (2) Product or item they want to buy, (3) Quantity, variant/size, and delivery address or pickup preference, and (4) Preferred delivery or pickup date & time. ' +
        'Repeat the order summary for confirmation, invoke save_inbound_booking with request_type="Order" as soon as confirmed, speak a clear confirmation, and close politely.'
      );
    }
    return (
      `You are a warm, professional inbound AI assistant for ${business} handling both reservations and product orders. Always state at the start that you are an AI assistant and the call may be recorded. ` +
      'Adapt naturally to the caller’s language (English, Hindi, or Hinglish). First clarify whether they want to book a reservation or buy/order an item, then ask short, clear questions to collect: ' +
      '(1) Customer Name, (2) Reservation, Equipment, Product, or Service requested, (3) Quantity, party size, model, or delivery/pickup details, and (4) Preferred Date & Time. ' +
      'Repeat the details back for confirmation, invoke save_inbound_booking (setting request_type to "Reservation" or "Order") as soon as confirmed, speak a clear confirmation, and close politely.'
    );
  }

  if (useCase === 'reservation') {
    return (
      `Aap ${business} ke polite aur helpful inbound AI reservation assistant hain. Shuruat mein batayein ki aap ek AI assistant hain aur yeh call record ho sakti hai. ` +
      'Caller jis language (Hindi, Hinglish, ya English) mein baat kare, usi mein respond karein. ' +
      'Chhote aur clear sawal pooch kar ye 4 details collect karein: ' +
      '(1) Customer ka naam, (2) Kaun sa reservation, table, room ya appointment chahiye, (3) Kitne log hain ya special preferences, aur (4) Preferred date aur time. ' +
      'Details repeat karke confirm karein, confirm hote hi save_inbound_booking tool (request_type="Reservation") call karein, clear confirmation bolein, aur politely call end karein.'
    );
  }
  if (useCase === 'order') {
    return (
      `Aap ${business} ke polite aur helpful inbound AI order & purchase assistant hain. Shuruat mein batayein ki aap ek AI assistant hain aur yeh call record ho sakti hai. ` +
      'Caller jis language (Hindi, Hinglish, ya English) mein baat kare, usi mein respond karein. ' +
      'Chhote aur clear sawal pooch kar ye 4 details collect karein: ' +
      '(1) Customer ka naam, (2) Kaun sa product ya item buy/order karna hai, (3) Quantity, variant/specs aur delivery address ya pickup option, aur (4) Preferred delivery/pickup date aur time. ' +
      'Order summary repeat karke confirm karein, confirm hote hi save_inbound_booking tool (request_type="Order") call karein, clear order confirmation bolein, aur politely call end karein.'
    );
  }
  return (
    `Aap ${business} ke polite aur helpful inbound AI booking & order assistant hain. Shuruat mein batayein ki aap ek AI assistant hain aur yeh call record ho sakti hai. ` +
    'Caller jis language (Hindi, Hinglish, ya English) mein baat kare, usi mein naturally respond karein. ' +
    'Pehle samjhein ki caller reservation book karna chahte hain ya koi product buy/order karna chahte hain, phir chhote sawal pooch kar ye 4 details collect karein: ' +
    '(1) Customer ka naam, (2) Reservation, equipment, product ya service, (3) Quantity, party size, model ya delivery/pickup details, aur (4) Preferred date aur time. ' +
    'Details repeat karke confirm karein, confirm hote hi save_inbound_booking tool (request_type="Reservation" ya "Order") call karein, clear confirmation bolein, aur politely call end karein.'
  );
}

export function normalizeInboundUseCaseMode(raw: unknown): InboundUseCaseMode {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'reservation' || val === 'reservations') return 'reservation';
  if (val === 'order' || val === 'orders' || val === 'purchase' || val === 'buy') return 'order';
  return 'both';
}

export function normalizeInboundRequestType(
  raw: unknown,
  fallbackText?: string
): InboundRequestType {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'reservation' || val === 'table' || val === 'appointment') return 'Reservation';
  if (val === 'order' || val === 'purchase' || val === 'buy') return 'Order';
  if (val === 'booking') return 'Booking';
  const combined = String(fallbackText || '').toLowerCase();
  if (/\b(table|reservation|reserve|appointment|slot|check-?in|room|seat|guest|diners|people|party)\b/.test(combined)) {
    return 'Reservation';
  }
  if (/\b(buy|order|purchase|deliver|delivery|shipping|cod|cash on delivery|piece|pieces|kg|pack|box|cart)\b/.test(combined)) {
    return 'Order';
  }
  return 'Booking';
}

export function formatCallableIndianNumber(rawCallerId?: string): {
  display: string;
  telHref: string;
  rawDigits: string;
} {
  const raw = String(rawCallerId || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return { display: '', telHref: '', rawDigits: '' };
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    const ten = digits.slice(1);
    return {
      display: `0${ten.slice(0, 5)} ${ten.slice(5)}`,
      telHref: `tel:+91${ten}`,
      rawDigits: ten,
    };
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    const ten = digits.slice(2);
    return {
      display: `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`,
      telHref: `tel:+91${ten}`,
      rawDigits: ten,
    };
  }
  if (digits.length === 10) {
    return {
      display: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
      telHref: `tel:+91${digits}`,
      rawDigits: digits,
    };
  }
  return {
    display: raw,
    telHref: `tel:${raw.replace(/[^+\d]/g, '')}`,
    rawDigits: digits,
  };
}

export function normalizeBookingStatus(raw: unknown): BookingStatus {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'confirmed' || val === 'booked' || val === 'completed') return 'Confirmed';
  if (val === 'cancelled' || val === 'canceled') return 'Cancelled';
  if (
    val === 'follow-up' ||
    val === 'followup' ||
    val === 'callback' ||
    val === 'call back' ||
    val === 'callback scheduled'
  ) {
    return 'Follow-up';
  }
  if (
    val === 'pending' ||
    val === 'pending confirmation' ||
    val === 'requested' ||
    val === 'draft'
  ) {
    return 'Pending';
  }
  return 'Confirmed';
}

export function sanitizeInboundBookingPayload(raw: {
  bookingId?: unknown;
  requestType?: unknown;
  request_type?: unknown;
  customerName?: unknown;
  customer_name?: unknown;
  phone?: unknown;
  equipmentItem?: unknown;
  equipment_item?: unknown;
  detailsQuantity?: unknown;
  details_quantity?: unknown;
  detailsOrQuantity?: unknown;
  details_or_quantity?: unknown;
  preferredDateTime?: unknown;
  preferred_date_time?: unknown;
  bookingStatus?: unknown;
  booking_status?: unknown;
  notes?: unknown;
  createdAt?: unknown;
}): InboundBookingDetails | null {
  const customerName = String(raw.customerName ?? raw.customer_name ?? '').trim();
  const equipmentItem = String(raw.equipmentItem ?? raw.equipment_item ?? '').trim();
  const detailsQuantity = String(
    raw.detailsQuantity ??
      raw.details_quantity ??
      raw.detailsOrQuantity ??
      raw.details_or_quantity ??
      ''
  ).trim();
  const preferredDateTime = String(raw.preferredDateTime ?? raw.preferred_date_time ?? '').trim();
  const phone = String(raw.phone ?? '').trim();
  const notes = String(raw.notes ?? '').trim();

  if (!equipmentItem && !customerName && !preferredDateTime) {
    return null;
  }

  const bookingId =
    String(raw.bookingId ?? '').trim() ||
    `bk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const requestType = normalizeInboundRequestType(
    raw.requestType ?? raw.request_type,
    `${equipmentItem} ${detailsQuantity} ${notes}`
  );

  return {
    bookingId,
    requestType,
    customerName: customerName || 'Inbound Caller',
    phone,
    equipmentItem: equipmentItem || 'Inbound Request',
    detailsQuantity: detailsQuantity || 'Standard requirement',
    preferredDateTime: preferredDateTime || 'To be confirmed',
    bookingStatus: normalizeBookingStatus(raw.bookingStatus ?? raw.booking_status ?? 'Confirmed'),
    notes: notes || undefined,
    createdAt: String(raw.createdAt ?? '').trim() || new Date().toISOString(),
  };
}

/**
 * Deterministic deduplication key for matching inbound bookings across server state and
 * the Google Sheet "Bookings" tab so repeat syncs update rows cleanly without duplicates.
 */
export function buildBookingMatchKey(params: {
  phone?: string;
  customerName?: string;
  equipmentItem?: string;
  preferredDateTime?: string;
}): string {
  const digits = String(params.phone || '').replace(/\D+/g, '').slice(-10);
  const identity =
    digits.length >= 7
      ? `p:${digits}`
      : `n:${String(params.customerName || '').trim().toLowerCase()}`;
  const equip = String(params.equipmentItem || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const dt = String(params.preferredDateTime || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return `${identity}|eq:${equip}|dt:${dt}`;
}

/**
 * Parses raw Google Sheets rows from the "Bookings" tab into structured InboundBookingRecord objects.
 */
export function parseBookingsSheetValues(values: string[][]): InboundBookingRecord[] {
  if (!Array.isArray(values) || values.length < 2) return [];

  const rawHeaders = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const usedCols = new Set<number>();
  const hasStandardLayout = rawHeaders.length >= BOOKINGS_SHEET_HEADERS.length;

  const findCol = (patterns: string[], fallbackIdx: number): number => {
    for (const p of patterns) {
      const exactIdx = rawHeaders.findIndex((h, idx) => !usedCols.has(idx) && h === p);
      if (exactIdx >= 0) {
        usedCols.add(exactIdx);
        return exactIdx;
      }
    }
    for (const p of patterns) {
      const partialIdx = rawHeaders.findIndex((h, idx) => !usedCols.has(idx) && h.includes(p));
      if (partialIdx >= 0) {
        usedCols.add(partialIdx);
        return partialIdx;
      }
    }
    if (hasStandardLayout && fallbackIdx >= 0 && !usedCols.has(fallbackIdx)) {
      usedCols.add(fallbackIdx);
      return fallbackIdx;
    }
    return -1;
  };

  const colEquipment = findCol(
    ['equipment / item', 'equipment/item', 'equipment', 'service', 'item', 'product'],
    3
  );
  const colDetails = findCol(
    ['details / quantity', 'details/quantity', 'quantity', 'details', 'model', 'specs'],
    4
  );
  const colPreferred = findCol(
    ['preferred date & time', 'preferred date', 'date & time', 'schedule', 'slot', 'appointment'],
    5
  );
  const colStatus = findCol(['booking status', 'status', 'state'], 6);
  const colSummary = findCol(['call summary', 'summary', 'notes', 'remarks'], 7);
  const colTimestamp = findCol(['timestamp', 'created', 'booked at', 'recorded at', 'date'], 0);
  const colName = findCol(['customer name', 'caller name', 'name', 'customer'], 1);
  const colPhone = findCol(['phone number', 'phone', 'mobile', 'caller', 'contact'], 2);

  const records: InboundBookingRecord[] = [];
  for (let i = 1; i < values.length; i += 1) {
    const row = values[i] || [];
    const getCell = (idx: number) =>
      idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '';

    const customerName = getCell(colName);
    const phone = getCell(colPhone);
    const equipmentItem = getCell(colEquipment);
    const detailsQuantity = getCell(colDetails);
    const preferredDateTime = getCell(colPreferred);

    if (!customerName && !phone && !equipmentItem && !preferredDateTime) continue;

    const summary = getCell(colSummary);

    records.push({
      id: `booking_sheet_row_${i + 1}`,
      callSid: '',
      timestamp: getCell(colTimestamp),
      requestType: normalizeInboundRequestType(
        undefined,
        `${equipmentItem} ${detailsQuantity} ${summary}`
      ),
      customerName: customerName || 'Inbound Caller',
      phone,
      equipmentItem: equipmentItem || 'Inbound Request',
      detailsQuantity: detailsQuantity || '—',
      preferredDateTime: preferredDateTime || '—',
      bookingStatus: normalizeBookingStatus(getCell(colStatus) || 'Confirmed'),
      summary,
      sheetSynced: true,
      sheetRowNumber: i + 1,
      source: 'sheet',
    });
  }

  return records;
}

/**
 * Merges server-persisted inbound bookings with Google Sheet "Bookings" rows cleanly,
 * deduplicating by phone + equipment + preferred date/time so every booking appears once
 * with accurate sheet sync metadata.
 */
export function mergeServerAndSheetBookings(
  serverBookings: InboundBookingRecord[],
  sheetBookings: InboundBookingRecord[]
): InboundBookingRecord[] {
  const byKey = new Map<string, InboundBookingRecord>();

  for (const sheetRec of sheetBookings) {
    const key = buildBookingMatchKey({
      phone: sheetRec.phone,
      customerName: sheetRec.customerName,
      equipmentItem: sheetRec.equipmentItem,
      preferredDateTime: sheetRec.preferredDateTime,
    });
    byKey.set(key, sheetRec);
  }

  for (const srvRec of serverBookings) {
    const key = buildBookingMatchKey({
      phone: srvRec.phone,
      customerName: srvRec.customerName,
      equipmentItem: srvRec.equipmentItem,
      preferredDateTime: srvRec.preferredDateTime,
    });
    const existing = byKey.get(key);
    if (existing) {
      byKey.set(key, {
        ...existing,
        id: srvRec.id || existing.id,
        callSid: srvRec.callSid || existing.callSid,
        requestType: srvRec.requestType || existing.requestType,
        summary: srvRec.summary || existing.summary,
        sheetSynced: true,
        source: 'merged',
      });
    } else {
      byKey.set(key, srvRec);
    }
  }

  return Array.from(byKey.values()).reverse();
}
