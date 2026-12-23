import type { ConversationLanguage } from '../types/calling';
import { buildCallTerminationInstruction } from './callTermination.ts';
import { getDefaultPromptForLanguage } from './sheetSchema.ts';

const PLACEHOLDER_NAMES = new Set([
  'customer',
  'unnamed',
  'unnamed customer',
  'unknown',
  'unknown caller',
  'student',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
  '-',
  '--',
]);

/**
 * Normalizes a student/customer name from Google Sheets and returns '' if it is empty
 * or a generic fallback placeholder so the AI never addresses a student as "Unnamed Customer".
 */
export function resolveVerifiedStudentName(rawName?: string | null): string {
  const cleaned = String(rawName ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (PLACEHOLDER_NAMES.has(cleaned.toLowerCase())) return '';
  return cleaned;
}

export interface StudentSheetProfile {
  name?: string;
  phone?: string;
  email?: string;
  company?: string;
  location?: string;
  extraFields?: Record<string, string>;
}

/**
 * Replaces template placeholders like [Student Name], {{name}}, {student_name}, <Name>, etc.
 * inside user-written counselling instructions with the verified student data from Google Sheets.
 */
export function substituteStudentTemplateVariables(
  prompt: string,
  profile: StudentSheetProfile
): string {
  const raw = String(prompt ?? '');
  if (!raw.trim()) return '';

  const verifiedName = resolveVerifiedStudentName(profile.name) || 'the student';
  const verifiedCity = String(profile.location ?? '').trim();
  const verifiedPhone = String(profile.phone ?? '').trim();
  const verifiedEmail = String(profile.email ?? '').trim();

  let out = raw
    .replace(
      /(?:\{\{|\{|\[|<)\s*(?:student[\s_-]*name|customer[\s_-]*name|candidate[\s_-]*name|applicant[\s_-]*name|full[\s_-]*name|name)\s*(?:\}\}|\}|\]|>)/gi,
      verifiedName
    )
    .replace(
      /(?:\{\{|\{|\[|<)\s*(?:phone(?:\s*number)?|mobile(?:\s*number)?)\s*(?:\}\}|\}|\]|>)/gi,
      verifiedPhone || 'provided number'
    );

  if (verifiedCity) {
    out = out.replace(
      /(?:\{\{|\{|\[|<)\s*(?:city|location|state)\s*(?:\}\}|\}|\]|>)/gi,
      verifiedCity
    );
  }
  if (verifiedEmail) {
    out = out.replace(/(?:\{\{|\{|\[|<)\s*email\s*(?:\}\}|\}|\]|>)/gi, verifiedEmail);
  }

  // Also replace any custom {{ColumnHeader}} / [ColumnHeader] from Google Sheet extra columns
  if (profile.extraFields) {
    for (const [header, value] of Object.entries(profile.extraFields)) {
      const cleanHeader = header.trim();
      const cleanVal = String(value ?? '').trim();
      if (!cleanHeader || !cleanVal) continue;
      const escaped = cleanHeader.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const tokenRegex = new RegExp(
        `(?:\\{\\{|\\{|\\[|<)\\s*${escaped}\\s*(?:\\}\\}|\\}|\\]|>)`,
        'gi'
      );
      out = out.replace(tokenRegex, cleanVal);
    }
  }

  return out;
}

/**
 * Strips accidental outer quotation marks or unspoken stage directions like (smiling)
 * returned by text-based LLMs before TTS or transcript rendering.
 */
export function cleanVoiceModelOutputText(raw: string): string {
  let cleaned = String(raw ?? '').trim();
  if (!cleaned) return '';
  cleaned = cleaned
    .replace(/<thought>[\s\S]*?<\/thought>/gi, ' ')
    .replace(/\((?:smiling|laughs?|chuckles?|pause|pauses?|warmly|politely|hinglish|hindi|english)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function isParulUniversityScript(basePrompt: string): boolean {
  return /parul\s*university|parul|admission|counsell?ing|course|degree|program/i.test(basePrompt);
}

/**
 * Builds the authoritative outbound counselling system instruction sent to Gemma 4,
 * strictly grounding the verified student's name/profile from Google Sheets, the user's
 * custom instructions, one-question-at-a-time pacing, anti-repetition, and zero-hallucination rules.
 */
export function buildOutboundCounsellingSystemInstruction(params: {
  language: ConversationLanguage;
  basePrompt: string;
  student: StudentSheetProfile;
}): string {
  const verifiedName = resolveVerifiedStudentName(params.student.name);
  const rawScript = params.basePrompt.trim() || getDefaultPromptForLanguage(params.language);
  const resolvedScript = substituteStudentTemplateVariables(rawScript, params.student);

  const profileLines: string[] = [];
  if (verifiedName) {
    profileLines.push(`- Verified Student Name: ${verifiedName}`);
  } else {
    profileLines.push(
      '- Verified Student Name: NOT PROVIDED in the Google Sheet (politely ask for their name before using any name; NEVER invent or guess a name).'
    );
  }
  if (params.student.phone?.trim()) {
    profileLines.push(`- Phone Number: ${params.student.phone.trim()}`);
  }
  if (params.student.location?.trim()) {
    profileLines.push(`- City / Location: ${params.student.location.trim()}`);
  }
  if (params.student.company?.trim()) {
    profileLines.push(`- School / Organization: ${params.student.company.trim()}`);
  }
  if (params.student.email?.trim()) {
    profileLines.push(`- Email: ${params.student.email.trim()}`);
  }
  if (params.student.extraFields) {
    for (const [key, val] of Object.entries(params.student.extraFields)) {
      const k = key.trim();
      const v = String(val ?? '').trim();
      if (!k || !v) continue;
      if (/^(?:last\s*called|call\s*summary|summary|notes|call\s*duration|dnd|consent|status|call\s*status)$/i.test(k)) {
        continue;
      }
      profileLines.push(`- ${k}: ${v}`);
    }
  }

  const parulGuidance = isParulUniversityScript(resolvedScript)
    ? `\nPARUL UNIVERSITY COUNSELLING & ACCURACY RULES:\n` +
      `- Act as a polite, helpful Admission Counsellor from Parul University (Vadodara, Gujarat) unless the custom instructions specify another role.\n` +
      `- Recommend relevant Parul University degree/diploma programs ONLY after understanding the student's academic stream, 12th/graduation background, or career interest (for example: Engineering/B.Tech/CS/AI/IT, Management/BBA/MBA, Pharmacy, Nursing/Paramedical, Design, Law, Commerce/Science/Arts).\n` +
      `- ZERO FABRICATION: NEVER invent or guess exact tuition fees, scholarship percentages, cutoff scores, placement packages, hostel fees, or application deadlines if those exact numbers are NOT written in the Custom Instructions below. If the student asks for exact fees or brochure numbers not provided below, politely tell them you will have the admissions team send the official Parul University brochure and exact current fee details on WhatsApp or follow-up callback.\n`
    : '';

  const nameRule = verifiedName
    ? `1. EXACT STUDENT NAME RULE: You are speaking to "${verifiedName}". Greet and address them using "${verifiedName}" accurately. NEVER replace "${verifiedName}" with any other name, and NEVER use placeholder words like "Customer" or "Student Name".`
    : `1. MISSING NAME RULE: The student's name is not in the sheet. Politely ask their name naturally during the opening turn, then use the name they give you. NEVER make up a random name.`;

  return (
    `[VERIFIED STUDENT RECORD FROM GOOGLE SHEET]\n` +
    `${profileLines.join('\n')}\n\n` +
    `[CONVERSATION INSTRUCTIONS TO FOLLOW STRICTLY]\n` +
    `${resolvedScript}\n\n` +
    `[MANDATORY LIVE VOICE CALL RULES — STRICT]\n` +
    `${nameRule}\n` +
    `2. MANDATORY AI & RECORDING DISCLOSURE (TURN 1): Always identify yourself as an AI assistant at the start of the call and briefly mention that the call may be recorded.\n` +
    `3. FOLLOW INSTRUCTIONS EXACTLY: Conduct the call strictly according to [CONVERSATION INSTRUCTIONS TO FOLLOW STRICTLY] above.\n` +
    `4. LANGUAGE ADAPTATION (${params.language} default): Speak naturally, warmly, and clearly in ${params.language} by default, and smoothly adapt to Hindi, English, or Hinglish if the student responds in that language.\n` +
    `5. ONE QUESTION AT A TIME: Ask strictly ONE short question per turn (1–2 brief spoken sentences total). NEVER bundle multiple questions into one response.\n` +
    `6. LISTEN & NO REPETITION: Always respond directly to what the student actually said. Review the earlier conversation turns before replying so you NEVER repeat the same greeting, pitch, or a question the student already answered.\n` +
    `7. NATURAL PLAIN VOICE TEXT: Output only words to be spoken aloud. Do NOT use quotation marks around your reply, markdown formatting, bullet points, asterisks, or stage directions like (smiling).\n` +
    parulGuidance +
    `\n` +
    buildCallTerminationInstruction(params.language)
  );
}

/**
 * Builds the turn-1 opening prompt sent to Gemma 4 right as the call connects.
 */
export function buildOutboundGreetingPrompt(params: {
  language: ConversationLanguage;
  studentName?: string;
  basePrompt?: string;
}): string {
  const verifiedName = resolveVerifiedStudentName(params.studentName);
  const nameInstruction = verifiedName
    ? `Address the student by their exact verified name "${verifiedName}".`
    : `The student's name is not listed in the sheet — greet them politely and ask their name first.`;
  const isParul = isParulUniversityScript(params.basePrompt || '');
  const orgHint = isParul ? 'as a Parul University AI admission assistant ' : 'as an AI assistant ';

  if (params.language === 'Hindi') {
    return (
      `फोन कॉल अभी कनेक्ट हुई है। दिए गए निर्देशों के अनुसार ${orgHint}विनम्र और स्वाभाविक हिंदी में पहला अभिवादन बोलें। ` +
      (verifiedName
        ? `छात्र का नाम "${verifiedName}" साफ़-साफ़ लेकर नमस्ते करें, बताएं कि आप एक AI असिस्टेंट हैं और यह कॉल रिकॉर्ड की जा सकती है,`
        : `बताएं कि आप एक AI असिस्टेंट हैं और यह कॉल रिकॉर्ड की जा सकती है, और छात्र का नाम पूछें क्योंकि शीट में नाम नहीं है`) +
      ` और केवल 1 छोटा प्रश्न पूछें (जैसे क्या अभी बात करने का सही समय है)। इसके बाद छात्र के जवाब की प्रतीक्षा करें। कोई अतिरिक्त कोट्स या बुलेट पॉइंट न लिखें।`
    );
  }
  if (params.language === 'English') {
    return (
      `The outbound phone call just connected. Deliver your opening greeting ${orgHint}in warm, natural Indian English strictly following the Conversation Instructions. ` +
      `${nameInstruction} Clearly state you are an AI assistant and mention the call may be recorded. Keep it to 1–2 concise sentences with ONLY ONE polite opening question (such as whether it is a good time to talk), then wait for their response. Do not wrap your speech in quotation marks.`
    );
  }
  return (
    `Outbound phone call abhi connect hui hai. Diye gaye Conversation Instructions ke hisaab se ${orgHint}natural aur polite Hinglish mein apna opening greeting bolein. ` +
    `${nameInstruction} Clearly batayein ki aap ek AI assistant hain aur yeh call record ki ja sakti hai. Sirf 1–2 chhote sentences bolein aur sirf EK polite sawaal poochein (jaise confirm karna ki kya abhi 1 minute baat ho sakti hai), phir student ke jawab ka intezaar karein. Apne reply ke aage-peeche quotation marks mat lagayein.`
  );
}

/**
 * Deterministic spoken fallback greeting used ONLY if all LLM models suffer an unexpected failure on turn 1.
 */
export function buildOutboundFallbackGreetingText(params: {
  language: ConversationLanguage;
  studentName?: string;
  basePrompt?: string;
}): string {
  const verifiedName = resolveVerifiedStudentName(params.studentName);
  const isParul = isParulUniversityScript(params.basePrompt || '');
  const orgPhraseHi = isParul ? 'Parul University admission desk' : 'admissions team';

  if (params.language === 'Hindi') {
    return verifiedName
      ? `नमस्ते ${verifiedName}, मैं ${orgPhraseHi} की AI असिस्टेंट बात कर रही हूँ, यह कॉल रिकॉर्ड की जा सकती है। क्या अभी आपसे 1 मिनट बात हो सकती है?`
      : `नमस्ते, मैं ${orgPhraseHi} की AI असिस्टेंट बात कर रही हूँ, यह कॉल रिकॉर्ड की जा सकती है। क्या मैं जान सकती हूँ मैं किनसे बात कर रही हूँ?`;
  }
  if (params.language === 'English') {
    return verifiedName
      ? `Hello ${verifiedName}, I am an AI assistant calling from the ${isParul ? 'Parul University admissions team' : 'admissions counselling team'}, and this call may be recorded. Is this a good time for a quick chat?`
      : `Hello, I am an AI assistant calling from the ${isParul ? 'Parul University admissions team' : 'admissions counselling team'}, and this call may be recorded. May I know your good name please?`;
  }
  return verifiedName
    ? `Namaste ${verifiedName}, main ${isParul ? 'Parul University admissions team' : 'admission counselling team'} ki AI assistant bol rahi hoon, yeh call record ki ja sakti hai. Kya abhi aapse 1 minute baat ho sakti hai?`
    : `Namaste, main ${isParul ? 'Parul University admissions team' : 'admission counselling team'} ki AI assistant bol rahi hoon, yeh call record ki ja sakti hai. Kya main aapka shubh naam jaan sakti hoon?`;
}
