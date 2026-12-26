export type DemoLang = 'Hinglish' | 'Hindi' | 'English';
export type VoicePresetId = 'Kore' | 'Aoede' | 'Zephyr' | 'Puck' | 'Charon';
export type QueueOrder = 'sheet' | 'smart';
export type RowStatus = 'Pending' | 'Checking' | 'Calling' | 'Completed' | 'Skipped';
export type CheckState = 'idle' | 'checking' | 'pass' | 'fail';
export type Phase = 'idle' | 'sheet' | 'checks' | 'voice' | 'sync' | 'blocked';
export type LeadTier = 'hot' | 'warm' | 'cold';
export type Sentiment = 'positive' | 'neutral' | 'negative';
export type DemoView = 'outbound' | 'inbound' | 'analytics' | 'history' | 'settings';
export type BookingRequestType = 'Reservation' | 'Booking' | 'Order';
export type BookingStatus = 'Confirmed' | 'Follow-up' | 'Pending';

export interface VoicePreset {
  id: VoicePresetId;
  tone: string;
  gender: 'Female' | 'Male' | 'Neutral';
}

// Mirror of VOICE_PRESETS from src/components/VoiceSettingsView.tsx
export const VOICE_PRESETS: VoicePreset[] = [
  { id: 'Kore', tone: 'Warm & clear', gender: 'Female' },
  { id: 'Aoede', tone: 'Conversational', gender: 'Female' },
  { id: 'Zephyr', tone: 'Bright & crisp', gender: 'Neutral' },
  { id: 'Puck', tone: 'Energetic', gender: 'Male' },
  { id: 'Charon', tone: 'Calm formal', gender: 'Male' },
];

export interface DemoRow {
  id: string;
  rowNum: number;
  name: string;
  company: string;
  location: string;
  phone: string;
  intent: string;
  category: 'EdTech' | 'Clinic' | 'Real Estate' | 'Hospitality';
  dnd: boolean;
  priorityScore: number; // used by Smart AI queue order
  status: RowStatus;
  score?: number;
  tier?: LeadTier;
  sentiment?: Sentiment;
  outcome?: string;
  slot?: string;
  blockReason?: string;
  objections?: string[];
  nextBestAction?: string;
}

export interface TranscriptTurn {
  id: string;
  speaker: 'VaaniDial' | 'Lead' | 'System';
  text: string;
  time: string;
  interrupted?: boolean;
}

export interface DemoCallRecord {
  id: string;
  callSid: string;
  direction: 'Outbound' | 'Inbound';
  name: string;
  phone: string;
  intent: string;
  category: DemoRow['category'];
  language: DemoLang;
  voice: VoicePresetId;
  durationSec: number;
  timestamp: string;
  status: 'Completed' | 'Blocked';
  score: number;
  tier: LeadTier;
  sentiment: Sentiment;
  objections: string[];
  nextBestAction: string;
  slot?: string;
  summary: string;
  transcript: TranscriptTurn[];
}

export interface DemoBooking {
  id: string;
  callSid: string;
  callerName: string;
  phone: string;
  requestType: BookingRequestType;
  details: string;
  slot: string;
  status: BookingStatus;
  syncedToSheet: boolean;
  timestamp: string;
}

export const INITIAL_ROWS: DemoRow[] = [
  {
    id: 'rohan',
    rowNum: 12,
    name: 'Rohan Mehta',
    company: 'Admissions Lead',
    location: 'Pune',
    phone: '+91 98112 40218',
    intent: 'B.Tech CSE campus visit',
    category: 'EdTech',
    dnd: false,
    priorityScore: 93,
    status: 'Pending',
  },
  {
    id: 'priya',
    rowNum: 13,
    name: 'Priya Nair',
    company: 'OPD Enquiry',
    location: 'Bengaluru',
    phone: '+91 98450 77104',
    intent: 'Clinic OPD consultation',
    category: 'Clinic',
    dnd: false,
    priorityScore: 88,
    status: 'Pending',
  },
  {
    id: 'karan',
    rowNum: 14,
    name: 'Karan Verma',
    company: 'MBA Prospect',
    location: 'Delhi NCR',
    phone: '+91 99201 33412',
    intent: 'MBA brochure inquiry',
    category: 'EdTech',
    dnd: true,
    priorityScore: 62,
    status: 'Pending',
  },
  {
    id: 'ananya',
    rowNum: 15,
    name: 'Ananya Rao',
    company: 'Portal Enquiry',
    location: 'Whitefield',
    phone: '+91 97402 88319',
    intent: '3 BHK Whitefield visit',
    category: 'Real Estate',
    dnd: false,
    priorityScore: 95,
    status: 'Pending',
  },
  {
    id: 'vikram',
    rowNum: 16,
    name: 'Vikram Kulkarni',
    company: 'Weekend Booking',
    location: 'Mumbai',
    phone: '+91 98204 51092',
    intent: 'Table for 6 dinner booking',
    category: 'Hospitality',
    dnd: false,
    priorityScore: 76,
    status: 'Pending',
  },
  {
    id: 'malformed',
    rowNum: 17,
    name: 'Lead #17',
    company: 'Web Import',
    location: 'Noida',
    phone: '98-45-invalid',
    intent: 'Portal import typo',
    category: 'Real Estate',
    dnd: false,
    priorityScore: 41,
    status: 'Pending',
  },
];

export const INITIAL_BOOKINGS: DemoBooking[] = [
  {
    id: 'bk-1',
    callSid: 'PLV-84A21C',
    callerName: 'Meera Joshi',
    phone: '+91 98210 66419',
    requestType: 'Reservation',
    details: 'Table for 4 · Courtyard seating',
    slot: 'Tonight 8:30 PM',
    status: 'Confirmed',
    syncedToSheet: true,
    timestamp: '14:12 IST',
  },
  {
    id: 'bk-2',
    callSid: 'PLV-79F03D',
    callerName: 'Siddharth Iyer',
    phone: '+91 98840 12087',
    requestType: 'Booking',
    details: 'Dr. Mehta · General consultation',
    slot: 'Tomorrow 10:30 AM',
    status: 'Confirmed',
    syncedToSheet: true,
    timestamp: '13:48 IST',
  },
  {
    id: 'bk-3',
    callSid: 'PLV-71E55B',
    callerName: 'Neha Kapoor',
    phone: '+91 99102 44821',
    requestType: 'Order',
    details: 'Repeat order · 2× Family Combo',
    slot: 'Dispatch 7:45 PM',
    status: 'Follow-up',
    syncedToSheet: true,
    timestamp: '12:55 IST',
  },
];

export const INITIAL_HISTORY: DemoCallRecord[] = [
  {
    id: 'hist-1',
    callSid: 'PLV-84A21C',
    direction: 'Inbound',
    name: 'Meera Joshi',
    phone: '+91 98210 66419',
    intent: 'Table for 4 · Courtyard',
    category: 'Hospitality',
    language: 'Hinglish',
    voice: 'Kore',
    durationSec: 46,
    timestamp: '14:12 IST',
    status: 'Completed',
    score: 92,
    tier: 'hot',
    sentiment: 'positive',
    objections: ['Outdoor seating preference'],
    nextBestAction: 'Hold table #6 until 8:45 PM',
    slot: 'Tonight 8:30 PM',
    summary: 'Confirmed courtyard table for 4 tonight at 8:30 PM. WhatsApp confirmation sent.',
    transcript: [
      { id: 'h1-1', speaker: 'VaaniDial', text: 'Namaste! Courtyard Kitchen — table reservation ya order ke liye help karoon?', time: '00:02' },
      { id: 'h1-2', speaker: 'Lead', text: 'Aaj raat 8:30 baje 4 logon ka table mil jayega courtyard mein?', time: '00:09' },
      { id: 'h1-3', speaker: 'VaaniDial', text: 'Bilkul Meera ji, tonight 8:30 PM courtyard table confirm hai. WhatsApp par pass bhej raha hoon.', time: '00:18' },
    ],
  },
  {
    id: 'hist-2',
    callSid: 'PLV-79F03D',
    direction: 'Inbound',
    name: 'Siddharth Iyer',
    phone: '+91 98840 12087',
    intent: 'Dr. Mehta OPD slot',
    category: 'Clinic',
    language: 'English',
    voice: 'Aoede',
    durationSec: 58,
    timestamp: '13:48 IST',
    status: 'Completed',
    score: 89,
    tier: 'hot',
    sentiment: 'positive',
    objections: ['Morning slot timing'],
    nextBestAction: 'Send fasting prep note at 8 AM',
    slot: 'Tomorrow 10:30 AM',
    summary: 'Booked Dr. Mehta morning consultation. Map link and prep notes delivered.',
    transcript: [
      { id: 'h2-1', speaker: 'VaaniDial', text: 'Hello, thanks for calling Care Clinic. Would you like to book a consultation?', time: '00:02' },
      { id: 'h2-2', speaker: 'Lead', text: 'Yes, Dr. Mehta tomorrow morning around 10:30 AM.', time: '00:11' },
      { id: 'h2-3', speaker: 'VaaniDial', text: 'Confirmed for tomorrow at 10:30 AM. Sending the clinic map link on WhatsApp.', time: '00:19' },
    ],
  },
  {
    id: 'hist-3',
    callSid: 'PLV-68C19A',
    direction: 'Outbound',
    name: 'Harshvardhan S.',
    phone: '+91 98180 99012',
    intent: '3 BHK site visit',
    category: 'Real Estate',
    language: 'Hinglish',
    voice: 'Zephyr',
    durationSec: 64,
    timestamp: '12:18 IST',
    status: 'Completed',
    score: 74,
    tier: 'warm',
    sentiment: 'neutral',
    objections: ['Fee / budget clarity'],
    nextBestAction: 'Email payment plan before Sunday call',
    summary: 'Interested in 3 BHK layout; asked for all-inclusive pricing before locking visit.',
    transcript: [
      { id: 'h3-1', speaker: 'VaaniDial', text: 'Hi Harsh ji, Whitefield 3 BHK brochure ke regarding call kiya tha.', time: '00:03' },
      { id: 'h3-2', speaker: 'Lead', text: 'Pehle all-inclusive cost sheet email kar do, phir Sunday visit confirm karte hain.', time: '00:16' },
      { id: 'h3-3', speaker: 'VaaniDial', text: 'Sure, floor plan aur complete pricing abhi email par bhej raha hoon.', time: '00:24' },
    ],
  },
];

export const INBOUND_SIM_PRESETS: Array<{
  callerName: string;
  phone: string;
  requestType: BookingRequestType;
  details: string;
  slot: string;
  category: DemoRow['category'];
  lines: Array<{ speaker: 'VaaniDial' | 'Lead'; text: string; time: string }>;
}> = [
  {
    callerName: 'Kavya Sharma',
    phone: '+91 98221 70415',
    requestType: 'Reservation',
    details: 'Table for 2 · Rooftop anniversary',
    slot: 'Sat 9:00 PM',
    category: 'Hospitality',
    lines: [
      { speaker: 'VaaniDial', text: 'Namaste! VaaniDial reception — table reservation ya order confirm kar doon?', time: '00:02' },
      { speaker: 'Lead', text: 'Saturday 9 PM rooftop table for 2 chahiye, anniversary dinner hai.', time: '00:08' },
      { speaker: 'VaaniDial', text: 'Lovely! Saturday 9:00 PM rooftop corner table lock ho gaya hai. Pass WhatsApp par bhej diya.', time: '00:14' },
    ],
  },
  {
    callerName: 'Arjun Menon',
    phone: '+91 98455 31902',
    requestType: 'Booking',
    details: 'Home blood-sample pickup · Fasting',
    slot: 'Tomorrow 7:30 AM',
    category: 'Clinic',
    lines: [
      { speaker: 'VaaniDial', text: 'Hello, Diagnostics desk here. Looking to book a lab test or home pickup?', time: '00:02' },
      { speaker: 'Lead', text: 'Haan, kal subah 7:30 baje ghar se blood test pickup schedule karna tha.', time: '00:09' },
      { speaker: 'VaaniDial', text: 'Scheduled for tomorrow 7:30 AM. Fasting prep instructions WhatsApp par aa jayenge.', time: '00:15' },
    ],
  },
  {
    callerName: 'Devika Patel',
    phone: '+91 98980 55411',
    requestType: 'Order',
    details: 'Repeat order · 3× Cold Brew Packs',
    slot: 'Today 6:15 PM',
    category: 'Hospitality',
    lines: [
      { speaker: 'VaaniDial', text: 'Hi Devika ji! Repeat order place karna hai ya naya slot?', time: '00:02' },
      { speaker: 'Lead', text: 'Same 3 cold brew packs bhej do shaam 6:15 tak.', time: '00:07' },
      { speaker: 'VaaniDial', text: 'Done — 3× Cold Brew Packs logged for delivery by 6:15 PM today.', time: '00:13' },
    ],
  },
];

export function validateIndianPhone(raw: string): { ok: boolean; normalized: string } {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return { ok: true, normalized: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` };
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits[2])) {
    const core = digits.slice(2);
    return { ok: true, normalized: `+91 ${core.slice(0, 5)} ${core.slice(5)}` };
  }
  return { ok: false, normalized: raw.trim() || 'Empty number' };
}

export function makeCallSid(): string {
  const chars = 'ABCDEF0123456789';
  let out = 'PLV-';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function getClockIst(): string {
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date()) + ' IST'
  );
}

export function buildScript(
  row: DemoRow,
  lang: DemoLang,
  interrupted: boolean
): {
  turns: Array<{ speaker: 'VaaniDial' | 'Lead'; text: string; time: string }>;
  slot: string;
  score: number;
  tier: LeadTier;
  sentiment: Sentiment;
  objections: string[];
  nextBestAction: string;
  outcome: string;
  durationSec: number;
  whatsapp: string;
  emailSubject: string;
  emailBody: string;
} {
  const firstName = row.name.trim().split(/\s+/)[0] || 'ji';
  const defaultSlot = 'Sat 11:00 AM';
  const altSlot = 'Sat 4:00 PM';
  const slot = interrupted ? altSlot : defaultSlot;
  const score = interrupted ? 94 : Math.max(82, Math.min(96, row.priorityScore));
  const objections = interrupted
    ? ['Morning slot timing']
    : row.category === 'Real Estate'
      ? ['All-inclusive pricing']
      : row.category === 'EdTech'
        ? ['Hostel & fee clarity']
        : ['Confirm exact address'];
  const nextBestAction = interrupted
    ? `Send ${altSlot} reminder 2h prior on WhatsApp`
    : `Auto-send ${row.category} brochure + map link`;

  if (lang === 'Hindi') {
    return {
      turns: interrupted
        ? [
            { speaker: 'VaaniDial', text: `नमस्ते ${firstName} जी, ${row.intent} के लिए कॉल किया था — क्या कल सुबह 11 बजे…`, time: '00:03' },
            { speaker: 'Lead', text: 'रुकिए, सुबह नहीं — क्या शनिवार शाम 4 बजे मिल सकता है?', time: '00:08' },
            { speaker: 'VaaniDial', text: `बिल्कुल ${firstName} जी, शनिवार शाम 4:00 बजे कन्फर्म कर दिया है। WhatsApp पर डिटेल्स भेज रहा हूँ।`, time: '00:12' },
          ]
        : [
            { speaker: 'VaaniDial', text: `नमस्ते ${firstName} जी, ${row.intent} के लिए कॉल किया था — शनिवार सुबह 11 बजे का स्लॉट ठीक रहेगा?`, time: '00:03' },
            { speaker: 'Lead', text: 'जी हाँ, 11 बजे सही है। कृपया लोकेशन भेज दीजिए।', time: '00:09' },
            { speaker: 'VaaniDial', text: 'बढ़िया! शनिवार सुबह 11:00 बजे लॉक हो गया है — WhatsApp और ईमेल अभी भेजा जा रहा है।', time: '00:14' },
          ],
      slot,
      score,
      tier: 'hot',
      sentiment: 'positive',
      objections,
      nextBestAction,
      outcome: `Hot · ${slot} booked`,
      durationSec: interrupted ? 52 : 44,
      whatsapp: `नमस्ते ${firstName} जी, ${row.intent} के लिए आपका स्लॉट (${slot}) कन्फर्म हो गया है। मैप लिंक और ब्रोशर संलग्न हैं।`,
      emailSubject: `Confirmed: ${row.intent} — ${slot}`,
      emailBody: `Hi ${firstName}, your ${row.intent} slot is locked for ${slot}. Reply anytime to reschedule.`,
    };
  }

  if (lang === 'English') {
    return {
      turns: interrupted
        ? [
            { speaker: 'VaaniDial', text: `Hi ${firstName}, calling about your ${row.intent} — would Saturday at 11 AM…`, time: '00:03' },
            { speaker: 'Lead', text: 'Actually hold on — could we do Saturday 4 PM instead?', time: '00:08' },
            { speaker: 'VaaniDial', text: `Of course, ${firstName}. Moved to Saturday 4:00 PM — sending the details on WhatsApp and email right now.`, time: '00:12' },
          ]
        : [
            { speaker: 'VaaniDial', text: `Hi ${firstName}, following up on your ${row.intent}. Does Saturday at 11 AM work for you?`, time: '00:03' },
            { speaker: 'Lead', text: 'Yes, Saturday 11 AM works great. Please share the address.', time: '00:09' },
            { speaker: 'VaaniDial', text: 'Locked in for Saturday 11:00 AM — confirmation and map link are on the way.', time: '00:14' },
          ],
      slot,
      score,
      tier: 'hot',
      sentiment: 'positive',
      objections,
      nextBestAction,
      outcome: `Hot · ${slot} booked`,
      durationSec: interrupted ? 52 : 44,
      whatsapp: `Hi ${firstName}, your ${row.intent} slot is confirmed for ${slot}. Location & brochure attached.`,
      emailSubject: `Confirmed: ${row.intent} — ${slot}`,
      emailBody: `Hi ${firstName}, thanks for speaking with us. Your ${row.intent} is confirmed for ${slot}.`,
    };
  }

  return {
    turns: interrupted
      ? [
          { speaker: 'VaaniDial', text: `Hi ${firstName} ji, ${row.intent} ke regarding call kiya tha — Saturday subah 11 baje…`, time: '00:03' },
          { speaker: 'Lead', text: 'Ek second — subah nahi, Saturday shaam 4 baje ho sakta hai?', time: '00:08' },
          { speaker: 'VaaniDial', text: `Bilkul ${firstName} ji, Saturday 4:00 PM lock kar diya hai. Address aur details WhatsApp kar raha hoon.`, time: '00:12' },
        ]
      : [
          { speaker: 'VaaniDial', text: `Hi ${firstName} ji, ${row.intent} ke regarding call kiya tha — kal subah 11 baje slot confirm kar doon?`, time: '00:03' },
          { speaker: 'Lead', text: 'Haan 11 baje perfect hai, map link WhatsApp kar dena please.', time: '00:09' },
          { speaker: 'VaaniDial', text: 'Done! Saturday 11:00 AM confirm ho gaya — WhatsApp aur email abhi bhej raha hoon.', time: '00:14' },
        ],
    slot,
    score,
    tier: 'hot',
    sentiment: 'positive',
    objections,
    nextBestAction,
    outcome: `Hot · ${slot} booked`,
    durationSec: interrupted ? 52 : 44,
    whatsapp: `Hi ${firstName} ji, ${row.intent} ke liye aapka slot (${slot}) confirmed hai. Map link & brochure attached.`,
    emailSubject: `Confirmed: ${row.intent} — ${slot}`,
    emailBody: `Hi ${firstName}, your ${row.intent} is confirmed for ${slot}. You can reply to this email anytime.`,
  };
}

export function computeDemoRoi(params: {
  history: DemoCallRecord[];
  bookings: DemoBooking[];
  telephonyRatePerMinInr: number;
  geminiCostPerMinInr: number;
  humanHourlyCostInr: number;
}) {
  const dialed = params.history.length;
  const completed = params.history.filter((c) => c.status === 'Completed');
  const answered = completed.length;
  const interested = completed.filter((c) => c.score >= 70).length;
  const hot = completed.filter((c) => c.tier === 'hot').length;
  const booked = params.bookings.length;
  const totalSec = completed.reduce((acc, c) => acc + c.durationSec, 0);
  const totalMin = totalSec / 60;
  const aiCostInr = totalMin * (params.telephonyRatePerMinInr + params.geminiCostPerMinInr);
  // Assume ~2.5 min human handling/wrapping per call
  const humanHours = (answered * 2.5) / 60;
  const humanCostInr = humanHours * params.humanHourlyCostInr;
  const savingsInr = Math.max(0, humanCostInr - aiCostInr);

  const objectionMap = new Map<string, number>();
  completed.forEach((c) =>
    c.objections.forEach((o) => objectionMap.set(o, (objectionMap.get(o) ?? 0) + 1))
  );
  const topObjections = Array.from(objectionMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([label, count]) => ({
      label,
      count,
      pct: Math.round((count / Math.max(1, answered)) * 100),
    }));

  const categoryMap = new Map<DemoRow['category'], number>();
  completed.forEach((c) => categoryMap.set(c.category, (categoryMap.get(c.category) ?? 0) + 1));
  const categories = Array.from(categoryMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([category, count]) => ({
      category,
      count,
      pct: Math.round((count / Math.max(1, answered)) * 100),
    }));

  return {
    dialed,
    answered,
    interested,
    hot,
    booked,
    totalMin,
    aiCostInr,
    savingsInr,
    costPerBookingInr: booked > 0 ? aiCostInr / booked : null,
    avgDurationSec: answered > 0 ? Math.round(totalSec / answered) : 0,
    topObjections,
    categories,
  };
}
