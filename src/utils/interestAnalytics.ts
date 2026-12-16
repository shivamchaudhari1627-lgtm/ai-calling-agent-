import type {
  CallInterestAnalysis,
  EquipmentInterestItem,
  EquipmentInterestAnalytics,
  InterestedCustomerRecord,
  InterestLevel,
  SheetCustomer,
} from '../types/calling';

export const INTERESTED_SHEET_TAB_NAME = 'Interested Customers';

export const INTERESTED_SHEET_HEADERS = [
  'Timestamp',
  'Customer Name',
  'Phone Number',
  'Email',
  'Company',
  'Location',
  'Equipment Category',
  'Specific Equipment',
  'Interest Level',
  'Conversation Summary',
  'Call SID',
  'Source Row',
] as const;

const VALID_INTEREST_LEVELS: readonly InterestLevel[] = ['High', 'Medium', 'Low', 'None'];

const GENERIC_NON_CONVERSATION_SUMMARIES = [
  'no voicebot audio transcript captured',
  'call did not start',
  'call in progress',
  'customer did not answer',
  'customer line was busy',
  'outbound call failed',
  'live voice demo completed.',
];

/**
 * Normalizes equipment category labels into clean, consistent Title Case so
 * minor casing/spacing variations merge into the same analytics bucket.
 */
export function normalizeCategoryName(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[_/|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'General Equipment';

  const acronyms = new Set([
    'ac',
    'dc',
    'cnc',
    'hvac',
    'led',
    'ups',
    'ro',
    'ct',
    'mri',
    'ecg',
    'icu',
    'dj',
    'pa',
    'av',
    'it',
    'pos',
    'cctv',
    'ev',
    'pv',
    'jcb',
  ]);
  const lowercaseWords = new Set(['and', 'of', 'for', 'in', 'or', 'to', 'with', '&']);

  return cleaned
    .split(' ')
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (acronyms.has(lower)) return lower.toUpperCase();
      if (index > 0 && lowercaseWords.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Normalizes specific equipment strings (trimming, deduplicating comma-separated items).
 */
export function normalizeEquipmentList(raw: string): string[] {
  const parts = String(raw || '')
    .split(/[,;]+/)
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(part);
    }
  }
  return unique;
}

export function normalizeInterestLevel(raw: unknown): InterestLevel {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'high' || val === 'hot' || val === 'strong') return 'High';
  if (val === 'medium' || val === 'moderate' || val === 'warm') return 'Medium';
  if (val === 'low' || val === 'mild') return 'Low';
  if (val === 'none' || val === 'not interested' || val === 'no' || val === '') return 'None';
  const match = VALID_INTEREST_LEVELS.find((l) => l.toLowerCase() === val);
  return match || 'Medium';
}

/**
 * Sanitizes and deduplicates structured Gemini interest analysis output, merging
 * duplicate categories into one clean category-wise entry with combined equipment items.
 *
 * Resilient against minor LLM field inconsistencies:
 * - If Gemini returns non-empty equipment interests with a non-"None" intent, marks interested = true.
 * - If Gemini explicitly sets interested = true but omits items, preserves the lead under
 *   "General Equipment" so interested customers are never silently dropped.
 */
export function sanitizeCallInterestAnalysis(raw: {
  interested?: unknown;
  interestLevel?: unknown;
  interests?: unknown;
  summary?: unknown;
}): CallInterestAnalysis {
  const rawItems = Array.isArray(raw.interests) ? raw.interests : [];
  const mergedByCategory = new Map<
    string,
    { category: string; equipments: string[]; notes: string[] }
  >();

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawCat = String(obj.category || '').trim();
    const rawEquip = String(obj.equipment || '').trim();
    const rawNotes = String(obj.notes || '').trim();
    if (!rawCat && !rawEquip) continue;

    const category = normalizeCategoryName(rawCat || 'General Equipment');
    const equipList = normalizeEquipmentList(rawEquip);
    const key = category.toLowerCase();

    const existing = mergedByCategory.get(key) || {
      category,
      equipments: [],
      notes: [],
    };

    for (const eq of equipList) {
      if (!existing.equipments.some((e) => e.toLowerCase() === eq.toLowerCase())) {
        existing.equipments.push(eq);
      }
    }
    if (rawNotes && !existing.notes.includes(rawNotes)) {
      existing.notes.push(rawNotes);
    }
    mergedByCategory.set(key, existing);
  }

  let interests: EquipmentInterestItem[] = Array.from(mergedByCategory.values()).map((entry) => ({
    category: entry.category,
    equipment: entry.equipments.join(', ') || entry.category,
    notes: entry.notes.join(' · ') || undefined,
  }));

  const rawLevel = normalizeInterestLevel(raw.interestLevel);
  const explicitInterested =
    raw.interested === true ||
    (typeof raw.interested === 'string' && raw.interested.trim().toLowerCase() === 'true');
  const explicitNotInterested =
    raw.interested === false ||
    (typeof raw.interested === 'string' && raw.interested.trim().toLowerCase() === 'false');

  let interested = false;
  if (explicitInterested) {
    interested = true;
    if (interests.length === 0) {
      interests = [
        {
          category: 'General Equipment',
          equipment: 'General Equipment Inquiry',
        },
      ];
    }
  } else if (!explicitNotInterested && interests.length > 0 && rawLevel !== 'None') {
    interested = true;
  } else if (explicitNotInterested && interests.length > 0 && (rawLevel === 'High' || rawLevel === 'Medium')) {
    // Handle contradictory model output where concrete equipment + High/Medium intent were returned
    interested = true;
  }

  let interestLevel = rawLevel;
  if (!interested) {
    interestLevel = 'None';
  } else if (interestLevel === 'None') {
    interestLevel = 'Medium';
  }

  return {
    interested,
    interestLevel,
    interests: interested ? interests : [],
    summary: String(raw.summary || '').trim(),
  };
}

/**
 * Builds a deterministic upsert key for matching existing rows in the
 * "Interested Customers" Google Sheet so repeat calls or re-syncs update
 * the customer's category row cleanly instead of creating duplicates.
 */
export function buildInterestedRowMatchKey(params: {
  callSid?: string;
  phone?: string;
  customerName?: string;
  category: string;
}): string {
  const cat = normalizeCategoryName(params.category).toLowerCase();
  const digits = String(params.phone || '').replace(/\D+/g, '').slice(-10);
  if (digits.length >= 7) {
    return `phone:${digits}|cat:${cat}`;
  }
  const sid = String(params.callSid || '').trim().toLowerCase();
  if (sid) {
    return `sid:${sid}|cat:${cat}`;
  }
  const name = String(params.customerName || '').trim().toLowerCase();
  return `name:${name}|cat:${cat}`;
}

/**
 * Parses raw Google Sheets rows from the "Interested Customers" tab into
 * structured InterestedCustomerRecord objects.
 */
export function parseInterestedSheetValues(
  values: string[][]
): InterestedCustomerRecord[] {
  if (!Array.isArray(values) || values.length < 2) return [];

  const rawHeaders = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const usedCols = new Set<number>();
  const hasStandardLayout = rawHeaders.length >= INTERESTED_SHEET_HEADERS.length;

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

  // Match the most distinctive columns first so broad keywords never shadow exact headers
  const colCategory = findCol(
    ['equipment category', 'interest category', 'category', 'segment', 'type'],
    6
  );
  const colEquipment = findCol(
    ['specific equipment', 'equipment name', 'equipment', 'product interest', 'product', 'item', 'interested in'],
    7
  );
  const colLevel = findCol(['interest level', 'intent level', 'intent', 'priority', 'level'], 8);
  const colSummary = findCol(['conversation summary', 'call summary', 'summary', 'notes', 'remarks'], 9);
  const colCallSid = findCol(['call sid', 'callsid', 'call id'], 10);
  const colSourceRow = findCol(['source row', 'sheet row', 'row'], 11);
  const colTimestamp = findCol(['timestamp', 'recorded at', 'date', 'time', 'updated'], 0);
  const colName = findCol(['customer name', 'full name', 'name', 'customer', 'lead'], 1);
  const colPhone = findCol(['phone number', 'phone', 'mobile', 'contact', 'number'], 2);
  const colEmail = findCol(['email', 'e-mail', 'mail'], 3);
  const colCompany = findCol(['company', 'business', 'organization', 'firm'], 4);
  const colLocation = findCol(['location', 'city', 'address', 'state'], 5);

  const records: InterestedCustomerRecord[] = [];
  for (let i = 1; i < values.length; i += 1) {
    const row = values[i] || [];
    const getCell = (idx: number) =>
      idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '';

    const customerName = getCell(colName);
    const phone = getCell(colPhone);
    const rawCategory = getCell(colCategory);
    const rawEquipment = getCell(colEquipment);

    // Skip blank rows
    if (!customerName && !phone && !rawCategory && !rawEquipment) continue;

    const category = normalizeCategoryName(rawCategory || 'General Equipment');
    const equipment = normalizeEquipmentList(rawEquipment).join(', ') || category;
    const interestLevel = normalizeInterestLevel(getCell(colLevel) || 'Medium');
    const sourceRowNum = Number.parseInt(getCell(colSourceRow), 10);

    records.push({
      id: `interested_row_${i + 1}`,
      sheetRowNumber: i + 1,
      timestamp: getCell(colTimestamp),
      customerName: customerName || 'Unnamed Customer',
      phone,
      email: getCell(colEmail),
      company: getCell(colCompany),
      location: getCell(colLocation),
      category,
      equipment,
      interestLevel: interestLevel === 'None' ? 'Medium' : interestLevel,
      summary: getCell(colSummary),
      callSid: getCell(colCallSid),
      sourceRowNumber: Number.isFinite(sourceRowNum) && sourceRowNum > 0 ? sourceRowNum : null,
    });
  }

  return records;
}

export interface BackfillablePrimaryCustomer {
  customer: SheetCustomer;
  summary: string;
  lastCalled: string;
}

/**
 * Selects completed customers from the primary Google Sheet who have a substantive
 * call summary/notes that has not yet been recorded in the "Interested Customers" tab.
 */
export function selectBackfillablePrimarySheetCustomers(
  customers: SheetCustomer[],
  columnMap: { summaryIndex: number; lastCalledIndex: number } | null | undefined,
  existingInterestedRecords: InterestedCustomerRecord[]
): BackfillablePrimaryCustomer[] {
  const recordedPhones = new Set<string>();
  const recordedSourceRows = new Set<number>();

  for (const rec of existingInterestedRecords) {
    const digits = String(rec.phone || '').replace(/\D+/g, '').slice(-10);
    if (digits.length >= 7) recordedPhones.add(digits);
    if (typeof rec.sourceRowNumber === 'number' && rec.sourceRowNumber > 0) {
      recordedSourceRows.add(rec.sourceRowNumber);
    }
  }

  const getCell = (row: string[] | undefined, idx: number | undefined): string => {
    if (!Array.isArray(row) || typeof idx !== 'number' || idx < 0 || idx >= row.length) return '';
    return String(row[idx] ?? '').trim();
  };

  const results: BackfillablePrimaryCustomer[] = [];
  for (const customer of customers) {
    let summary = getCell(customer.rawRow, columnMap?.summaryIndex);
    if (!summary && customer.extraFields) {
      for (const [key, val] of Object.entries(customer.extraFields)) {
        const lowerKey = key.toLowerCase();
        if (
          (lowerKey.includes('summary') || lowerKey.includes('note') || lowerKey.includes('remark') || lowerKey.includes('interest')) &&
          String(val || '').trim().length >= 12
        ) {
          summary = String(val).trim();
          break;
        }
      }
    }

    if (summary.length < 12) continue;
    const lowerSummary = summary.toLowerCase();
    if (GENERIC_NON_CONVERSATION_SUMMARIES.some((phrase) => lowerSummary.includes(phrase))) {
      continue;
    }
    if (recordedSourceRows.has(customer.rowNumber)) continue;
    const digits = String(customer.normalizedPhone || customer.phone || '')
      .replace(/\D+/g, '')
      .slice(-10);
    if (digits.length >= 7 && recordedPhones.has(digits)) continue;
    if (customer.status !== 'Completed' && !lowerSummary.includes('interest')) continue;

    const lastCalled = getCell(customer.rawRow, columnMap?.lastCalledIndex);
    results.push({ customer, summary, lastCalled });
  }

  return results;
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function getCustomerIdentityKey(rec: InterestedCustomerRecord): string {
  const digits = rec.phone.replace(/\D+/g, '').slice(-10);
  if (digits.length >= 7) return `p:${digits}`;
  if (rec.callSid) return `s:${rec.callSid}`;
  return `n:${rec.customerName.toLowerCase()}|r:${rec.sheetRowNumber}`;
}

/**
 * Computes percentage-based category interest ratios and per-equipment demand
 * metrics from live "Interested Customers" Google Sheet records.
 */
export function computeEquipmentInterestAnalytics(
  records: InterestedCustomerRecord[],
  options?: { totalCustomersInSheet?: number }
): EquipmentInterestAnalytics {
  if (records.length === 0) {
    return {
      totalInterestEntries: 0,
      uniqueInterestedCustomers: 0,
      highIntentCustomers: 0,
      highIntentPercentage: 0,
      conversionPercentage: null,
      totalCategories: 0,
      topCategory: null,
      categories: [],
    };
  }

  const allUniqueCustomers = new Set<string>();
  const highIntentCustomerSet = new Set<string>();

  const categoryBuckets = new Map<
    string,
    {
      category: string;
      entryCount: number;
      customerSet: Set<string>;
      highIntentSet: Set<string>;
      equipmentCounts: Map<string, { displayName: string; count: number }>;
    }
  >();

  for (const rec of records) {
    const custKey = getCustomerIdentityKey(rec);
    allUniqueCustomers.add(custKey);
    if (rec.interestLevel === 'High') {
      highIntentCustomerSet.add(custKey);
    }

    const catName = normalizeCategoryName(rec.category);
    const catKey = catName.toLowerCase();
    let bucket = categoryBuckets.get(catKey);
    if (!bucket) {
      bucket = {
        category: catName,
        entryCount: 0,
        customerSet: new Set<string>(),
        highIntentSet: new Set<string>(),
        equipmentCounts: new Map(),
      };
      categoryBuckets.set(catKey, bucket);
    }

    bucket.entryCount += 1;
    bucket.customerSet.add(custKey);
    if (rec.interestLevel === 'High') {
      bucket.highIntentSet.add(custKey);
    }

    const equipItems = normalizeEquipmentList(rec.equipment);
    const itemsToCount = equipItems.length > 0 ? equipItems : [catName];
    for (const eq of itemsToCount) {
      const eqKey = eq.toLowerCase();
      const existingEq = bucket.equipmentCounts.get(eqKey);
      if (existingEq) {
        existingEq.count += 1;
      } else {
        bucket.equipmentCounts.set(eqKey, { displayName: eq, count: 1 });
      }
    }
  }

  const uniqueInterestedCustomers = allUniqueCustomers.size;
  const totalCategoryCustomerSelections = Array.from(categoryBuckets.values()).reduce(
    (sum, b) => sum + b.customerSet.size,
    0
  );

  const categories = Array.from(categoryBuckets.values())
    .map((bucket) => {
      const interestedCount = bucket.customerSet.size;
      const sharePercentage =
        totalCategoryCustomerSelections > 0
          ? round1((interestedCount / totalCategoryCustomerSelections) * 100)
          : 0;
      const customerRatioPercentage =
        uniqueInterestedCustomers > 0
          ? round1((interestedCount / uniqueInterestedCustomers) * 100)
          : 0;

      const totalEquipmentMentions = Array.from(bucket.equipmentCounts.values()).reduce(
        (sum, item) => sum + item.count,
        0
      );

      const equipments = Array.from(bucket.equipmentCounts.values())
        .map((item) => ({
          name: item.displayName,
          count: item.count,
          percentage:
            totalEquipmentMentions > 0
              ? round1((item.count / totalEquipmentMentions) * 100)
              : 0,
        }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

      return {
        category: bucket.category,
        interestedCount,
        entryCount: bucket.entryCount,
        sharePercentage,
        customerRatioPercentage,
        highIntentCount: bucket.highIntentSet.size,
        equipments,
      };
    })
    .sort(
      (a, b) =>
        b.sharePercentage - a.sharePercentage ||
        b.interestedCount - a.interestedCount ||
        a.category.localeCompare(b.category)
    );

  const totalInSheet = options?.totalCustomersInSheet ?? 0;
  const conversionPercentage =
    totalInSheet > 0
      ? round1(Math.min(100, (uniqueInterestedCustomers / totalInSheet) * 100))
      : null;

  return {
    totalInterestEntries: records.length,
    uniqueInterestedCustomers,
    highIntentCustomers: highIntentCustomerSet.size,
    highIntentPercentage:
      uniqueInterestedCustomers > 0
        ? round1((highIntentCustomerSet.size / uniqueInterestedCustomers) * 100)
        : 0,
    conversionPercentage,
    totalCategories: categories.length,
    topCategory:
      categories.length > 0
        ? {
            category: categories[0].category,
            sharePercentage: categories[0].sharePercentage,
            interestedCount: categories[0].interestedCount,
          }
        : null,
    categories,
  };
}
