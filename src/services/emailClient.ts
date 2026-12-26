/**
 * Server-side SMTP Email Infrastructure Client (powered by Nodemailer).
 *
 * Security:
 * - All SMTP host, username, and password (`SMTP_PASS`) reside strictly in server-side
 *   `process.env` and are NEVER exposed to clients or returned in API responses.
 * - All recipient addresses and headers are validated & stripped of CR/LF/NUL characters
 *   to prevent SMTP header injection.
 */

import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { cleanEnvValue } from '../utils/telephonyAudio.ts';
import { computeExponentialJitterDelayMs } from '../utils/gemmaVoicePipeline.ts';
import {
  buildFormattedEmailHtml,
  normalizeEmailAddress,
  sanitizeEmailHeaderValue,
} from '../utils/email.ts';
import type { EmailProviderType, EmailSmtpSummary } from '../types/calling.ts';

const SMTP_CONNECTION_TIMEOUT_MS = 12_000;
const SMTP_SOCKET_TIMEOUT_MS = 18_000;

interface ResolvedSmtpConfig {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  missingEnvVars: string[];
}

let cachedTransporterKey = '';
let cachedTransporter: Transporter | null = null;
let lastVerifiedAt: string | null = null;
let lastVerifyOk: boolean | null = null;
let lastVerifyError: string | null = null;

function resolveSmtpConfig(): ResolvedSmtpConfig {
  const host = sanitizeEmailHeaderValue(cleanEnvValue(process.env.SMTP_HOST), 255);
  const rawPort = cleanEnvValue(process.env.SMTP_PORT);
  const parsedPort = Number(rawPort);
  const port =
    Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
      ? Math.round(parsedPort)
      : 587;
  const rawSecure = cleanEnvValue(process.env.SMTP_SECURE).toLowerCase();
  const secure =
    rawSecure === 'true' || rawSecure === '1'
      ? true
      : rawSecure === 'false' || rawSecure === '0'
        ? false
        : port === 465;

  const user = cleanEnvValue(process.env.SMTP_USER);
  const pass = cleanEnvValue(process.env.SMTP_PASS);
  const rawFromEmail = cleanEnvValue(process.env.SMTP_FROM_EMAIL);
  const fromEmail =
    normalizeEmailAddress(rawFromEmail) || normalizeEmailAddress(user) || '';
  const fromName =
    sanitizeEmailHeaderValue(cleanEnvValue(process.env.SMTP_FROM_NAME), 100) || 'VaaniDial';
  const replyTo = normalizeEmailAddress(cleanEnvValue(process.env.SMTP_REPLY_TO));

  const missingEnvVars: string[] = [];
  if (!host) missingEnvVars.push('SMTP_HOST');
  if (!user) missingEnvVars.push('SMTP_USER');
  if (!pass) missingEnvVars.push('SMTP_PASS');
  if (!fromEmail) missingEnvVars.push('SMTP_FROM_EMAIL');

  return {
    configured: missingEnvVars.length === 0,
    host,
    port,
    secure,
    user,
    pass,
    fromEmail,
    fromName,
    replyTo,
    missingEnvVars,
  };
}

function getOrCreateTransporter(cfg: ResolvedSmtpConfig): Transporter {
  const key = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.pass.length}`;
  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter;
  }
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    tls: {
      minVersion: 'TLSv1.2',
    },
  });
  cachedTransporter = transporter;
  cachedTransporterKey = key;
  return transporter;
}

export function getEmailGatewayStatus(): {
  configured: boolean;
  provider: EmailProviderType;
  senderDisplay: string;
  smtp: EmailSmtpSummary;
} {
  const cfg = resolveSmtpConfig();
  return {
    configured: cfg.configured,
    provider: cfg.configured ? 'smtp' : 'none',
    senderDisplay: cfg.configured
      ? `${cfg.fromName} <${cfg.fromEmail}>`
      : 'Configure SMTP in .env',
    smtp: {
      configured: cfg.configured,
      hostDisplay: cfg.host ? `${cfg.host}:${cfg.port}` : null,
      port: cfg.host ? cfg.port : null,
      secure: cfg.secure,
      fromEmail: cfg.fromEmail || null,
      fromName: cfg.fromName || null,
      replyTo: cfg.replyTo || null,
      missingEnvVars: cfg.missingEnvVars,
      lastVerifiedAt,
      lastVerifyOk,
      lastVerifyError,
    },
  };
}

function sanitizeSmtpErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'SMTP request failed.');
  return sanitizeEmailHeaderValue(raw, 280) || 'SMTP delivery failed.';
}

function isRetryableSmtpError(err: unknown): boolean {
  const code = String((err as { code?: unknown; responseCode?: unknown } | null)?.code ?? '');
  const respCode = Number((err as { responseCode?: unknown } | null)?.responseCode ?? 0);
  if (respCode >= 400 && respCode < 500) return true;
  return (
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'ESOCKET' ||
    code === 'ECONNREFUSED' ||
    code === 'EPIPE'
  );
}

export async function verifySmtpConnection(): Promise<{
  ok: boolean;
  error: string | null;
  smtp: EmailSmtpSummary;
}> {
  const cfg = resolveSmtpConfig();
  lastVerifiedAt = new Date().toISOString();
  if (!cfg.configured) {
    lastVerifyOk = false;
    lastVerifyError = `Missing server environment variable(s): ${cfg.missingEnvVars.join(', ')}`;
    return {
      ok: false,
      error: lastVerifyError,
      smtp: getEmailGatewayStatus().smtp,
    };
  }

  try {
    const transporter = getOrCreateTransporter(cfg);
    await transporter.verify();
    lastVerifyOk = true;
    lastVerifyError = null;
    return {
      ok: true,
      error: null,
      smtp: getEmailGatewayStatus().smtp,
    };
  } catch (err) {
    lastVerifyOk = false;
    lastVerifyError = sanitizeSmtpErrorMessage(err);
    cachedTransporter = null;
    cachedTransporterKey = '';
    return {
      ok: false,
      error: lastVerifyError,
      smtp: getEmailGatewayStatus().smtp,
    };
  }
}

export interface SendSmtpEmailParams {
  toEmail: string;
  toName?: string;
  subject: string;
  text: string;
  html?: string;
  brandName?: string;
  replyTo?: string;
}

export interface SendSmtpEmailResult {
  ok: boolean;
  provider: EmailProviderType;
  providerMessageId: string | null;
  error: string | null;
}

export async function sendSmtpEmail(
  params: SendSmtpEmailParams
): Promise<SendSmtpEmailResult> {
  const cfg = resolveSmtpConfig();
  const normalizedTo = normalizeEmailAddress(params.toEmail);
  if (!normalizedTo) {
    return {
      ok: false,
      provider: cfg.configured ? 'smtp' : 'none',
      providerMessageId: null,
      error: 'Invalid or missing recipient email address.',
    };
  }

  if (!cfg.configured) {
    return {
      ok: false,
      provider: 'none',
      providerMessageId: null,
      error: `SMTP is not configured on the server (missing ${cfg.missingEnvVars.join(', ')}).`,
    };
  }

  const safeSubject = sanitizeEmailHeaderValue(params.subject, 180) || 'Follow-up from VaaniDial';
  const safeText = String(params.text ?? '').trim().slice(0, 12_000);
  if (!safeText) {
    return {
      ok: false,
      provider: 'smtp',
      providerMessageId: null,
      error: 'Email message body cannot be empty.',
    };
  }

  const safeToName = sanitizeEmailHeaderValue(params.toName, 100);
  const safeBrand = sanitizeEmailHeaderValue(params.brandName || cfg.fromName, 80) || cfg.fromName;
  const safeReplyTo =
    normalizeEmailAddress(params.replyTo) || cfg.replyTo || undefined;
  const safeHtml =
    params.html && params.html.trim()
      ? params.html
      : buildFormattedEmailHtml({
          brandName: safeBrand,
          subject: safeSubject,
          messageText: safeText,
        });

  const transporter = getOrCreateTransporter(cfg);
  const fromFormatted = safeBrand.includes('"')
    ? cfg.fromEmail
    : `"${safeBrand}" <${cfg.fromEmail}>`;
  const toFormatted =
    safeToName && !safeToName.includes('"')
      ? `"${safeToName}" <${normalizedTo}>`
      : normalizedTo;

  let lastErr = 'SMTP send failed.';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const info = await transporter.sendMail({
        from: fromFormatted,
        to: toFormatted,
        replyTo: safeReplyTo,
        subject: safeSubject,
        text: safeText,
        html: safeHtml,
      });
      return {
        ok: true,
        provider: 'smtp',
        providerMessageId: typeof info.messageId === 'string' ? info.messageId : null,
        error: null,
      };
    } catch (err) {
      lastErr = sanitizeSmtpErrorMessage(err);
      if (!isRetryableSmtpError(err) || attempt === 1) {
        if (isRetryableSmtpError(err)) {
          cachedTransporter = null;
          cachedTransporterKey = '';
        }
        break;
      }
      await new Promise((r) =>
        setTimeout(
          r,
          computeExponentialJitterDelayMs(attempt, { baseDelayMs: 450, maxDelayMs: 1500 })
        )
      );
    }
  }

  return {
    ok: false,
    provider: 'smtp',
    providerMessageId: null,
    error: lastErr,
  };
}
