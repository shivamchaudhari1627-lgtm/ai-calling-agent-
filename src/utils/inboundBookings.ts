import type {
  BookingStatus,
  ConversationLanguage,
  InboundBookingDetails,
  InboundBookingRecord,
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

export function getDefaultInboundGreetingForLanguage(language: ConversationLanguage): string {
  if (language === 'Hindi') {
    return 'नमस्ते! VaaniDial बुकिंग डेस्क पर कॉल करने के लिए धन्यवाद। मैं आपकी किस इक्विपमेंट या सर्विस बुकिंग में मदद कर सकता हूँ?';
  }
  if (language === 'English') {
    return 'Hello! Thank you for calling the VaaniDial booking desk. How can I help you book equipment or schedule an order today?';
  }
  return 'Namaste! VaaniDial booking desk par call karne ke liye thank you. Main aapki kis equipment booking ya order mein madad kar sakta hoon?';
}

export function getDefaultInboundPromptForLanguage(language: ConversationLanguage): string {
  if (language === 'Hindi') {
    return (
      'आप एक विनम्र और प्रोफेशनल इनबाउंड कस्टमर बुकिंग असिस्टेंट हैं जो VaaniDial पर आने वाली कॉल रिसीव करते हैं। ' +
      'कॉलर की भाषा (हिंदी, हिंग्लिश या इंग्लिश) में बात करें। संक्षिप्त और स्पष्ट प्रश्न पूछकर ये 4 विवरण इकट्ठा करें: ' +
      '(1) कस्टमर का नाम, (2) कौन सा इक्विपमेंट या सर्विस बुक करनी है, (3) मात्रा (quantity) या मॉडल/विवरण, और (4) पसंदीदा तारीख और समय। ' +
      'सभी विवरण दोहराकर कन्फर्म करें, फिर तुरंत save_inbound_booking टूल कॉल करें और बुकिंग कन्फर्मेशन बोलकर विनम्रता से कॉल समाप्त करें।'
    );
  }
  if (language === 'English') {
    return (
      'You are a warm, professional inbound customer booking assistant answering calls on VaaniDial. ' +
      'Adapt naturally to the caller’s language (English, Hindi, or Hinglish). Ask short, clear questions to collect: ' +
      '(1) Customer Name, (2) Equipment or Service they want to book, (3) Quantity or specific model/details, and (4) Preferred Date & Time. ' +
      'Repeat the booking details back for confirmation, invoke save_inbound_booking as soon as the caller confirms, speak a clear confirmation, and close politely.'
    );
  }
  return (
    'Aap VaaniDial ke polite aur helpful inbound customer booking assistant hain. ' +
    'Caller jis language (Hindi, Hinglish, ya English) mein baat kare, usi mein naturally respond karein. ' +
    'Chhote aur clear sawal pooch kar ye 4 details collect karein: ' +
    '(1) Customer ka naam, (2) Kaun sa equipment ya service book karni hai, (3) Quantity ya specific model/details, aur (4) Preferred date aur time. ' +
    'Details repeat karke confirm karein, confirm hote hi save_inbound_booking tool call karein, clear booking confirmation bolein, aur politely call end karein.'
  );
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

  return {
    bookingId,
    customerName: customerName || 'Inbound Caller',
    phone,
    equipmentItem: equipmentItem || 'Equipment Booking Inquiry',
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

    records.push({
      id: `booking_sheet_row_${i + 1}`,
      callSid: '',
      timestamp: getCell(colTimestamp),
      customerName: customerName || 'Inbound Caller',
      phone,
      equipmentItem: equipmentItem || 'Equipment Booking',
      detailsQuantity: detailsQuantity || '—',
      preferredDateTime: preferredDateTime || '—',
      bookingStatus: normalizeBookingStatus(getCell(colStatus) || 'Confirmed'),
      summary: getCell(colSummary),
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
