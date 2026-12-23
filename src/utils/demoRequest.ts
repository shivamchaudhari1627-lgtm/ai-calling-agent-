export interface DemoRequestInput {
  name: string;
  business: string;
  phone: string;
  email: string;
  website?: string;
}

export interface ValidatedDemoRequest {
  name: string;
  business: string;
  phone: string;
  email: string;
}

export type DemoRequestValidationResult =
  | { ok: true; honeypotTripped: true }
  | { ok: true; honeypotTripped: false; data: ValidatedDemoRequest }
  | { ok: false; error: string };

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED_CHARS_REGEX = /^[+\d()\s-]{7,24}$/;

export function validateDemoRequestPayload(raw: unknown): DemoRequestValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid request body.' };
  }

  const body = raw as Record<string, unknown>;

  // Reject object/array operator injection values on any expected field
  for (const field of ['name', 'business', 'phone', 'email', 'website', 'companyWebsite'] as const) {
    const val = body[field];
    if (val !== undefined && typeof val !== 'string') {
      return { ok: false, error: 'Invalid input type.' };
    }
  }

  const honeypot =
    (typeof body.website === 'string' ? body.website.trim() : '') ||
    (typeof body.companyWebsite === 'string' ? body.companyWebsite.trim() : '');
  if (honeypot.length > 0) {
    return { ok: true, honeypotTripped: true };
  }

  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  const business = typeof body.business === 'string' ? body.business.trim().replace(/\s+/g, ' ') : '';
  const phoneRaw = typeof body.phone === 'string' ? body.phone.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (name.length < 2 || name.length > 100) {
    return { ok: false, error: 'Please enter your full name (2–100 characters).' };
  }

  if (business.length < 2 || business.length > 120) {
    return { ok: false, error: 'Please enter your business name (2–120 characters).' };
  }

  const phoneDigits = phoneRaw.replace(/\D/g, '');
  if (!PHONE_ALLOWED_CHARS_REGEX.test(phoneRaw) || phoneDigits.length < 10 || phoneDigits.length > 15) {
    return { ok: false, error: 'Please enter a valid 10-digit phone number (with or without +91).' };
  }

  if (email.length < 5 || email.length > 160 || !EMAIL_REGEX.test(email)) {
    return { ok: false, error: 'Please enter a valid work email address.' };
  }

  const normalizedPhone =
    phoneDigits.length === 10
      ? `+91${phoneDigits}`
      : phoneDigits.length === 11 && phoneDigits.startsWith('0')
        ? `+91${phoneDigits.slice(1)}`
        : phoneRaw.startsWith('+')
          ? `+${phoneDigits}`
          : `+${phoneDigits}`;

  return {
    ok: true,
    honeypotTripped: false,
    data: {
      name,
      business,
      phone: normalizedPhone,
      email,
    },
  };
}
