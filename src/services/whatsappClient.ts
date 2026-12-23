/**
 * Server-side WhatsApp Business Messaging Client.
 *
 * Supports:
 * 1. Meta WhatsApp Business Cloud API (`WHATSAPP_ACCESS_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`)
 * 2. Twilio WhatsApp Business API (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` + `TWILIO_WHATSAPP_FROM`)
 * 3. Custom Provider / Exotel WhatsApp Webhook (`WHATSAPP_WEBHOOK_URL` + optional `WHATSAPP_WEBHOOK_TOKEN`)
 *
 * Security: All credentials reside strictly in server-side `process.env` and are never returned to clients.
 * Custom webhooks are checked against loopback/private/link-local SSRF targets before dispatching.
 */

import { cleanEnvValue } from '../utils/exotelAudio.ts';
import { computeExponentialJitterDelayMs } from '../utils/gemmaVoicePipeline.ts';
import {
  formatWhatsAppE164,
  normalizeWhatsAppDigits,
  validateSafeExternalWebhookUrl,
} from '../utils/whatsapp.ts';
import {
  getWhatsAppWebSnapshot,
  isWhatsAppWebConnected,
  sendViaWhatsAppWeb,
} from './whatsappWebSession.ts';
import type { WhatsAppProviderType } from '../types/calling.ts';

const WHATSAPP_REQUEST_TIMEOUT_MS = 12_000;

export interface WhatsAppGatewayStatus {
  configured: boolean;
  provider: WhatsAppProviderType;
  senderDisplay: string;
}

export interface SendWhatsAppMessageParams {
  toPhone: string;
  text: string;
  customerName?: string;
  templateName?: string;
  templateLanguageCode?: string;
  templateParameters?: string[];
}

export interface SendWhatsAppResult {
  ok: boolean;
  notOnWhatsApp?: boolean;
  provider: WhatsAppProviderType;
  providerMessageId: string | null;
  error: string | null;
}

function maskPhoneOrId(raw: string): string {
  const s = cleanEnvValue(raw);
  if (s.length <= 4) return s || 'Configured';
  return `***${s.slice(-4)}`;
}

export function getWhatsAppGatewayStatus(): WhatsAppGatewayStatus {
  if (isWhatsAppWebConnected()) {
    const web = getWhatsAppWebSnapshot();
    const label = [web.connectedName, web.connectedPhone].filter(Boolean).join(' · ');
    return {
      configured: true,
      provider: 'whatsapp-web-qr',
      senderDisplay: label || 'Linked WhatsApp Device',
    };
  }

  const metaToken = cleanEnvValue(process.env.WHATSAPP_ACCESS_TOKEN);
  const metaPhoneId = cleanEnvValue(process.env.WHATSAPP_PHONE_NUMBER_ID);
  if (metaToken && metaPhoneId) {
    return {
      configured: true,
      provider: 'meta-cloud',
      senderDisplay: `Meta Cloud ID ${maskPhoneOrId(metaPhoneId)}`,
    };
  }

  const twilioSid = cleanEnvValue(process.env.TWILIO_ACCOUNT_SID);
  const twilioAuth = cleanEnvValue(process.env.TWILIO_AUTH_TOKEN);
  const twilioFrom = cleanEnvValue(process.env.TWILIO_WHATSAPP_FROM);
  if (twilioSid && twilioAuth && twilioFrom) {
    return {
      configured: true,
      provider: 'twilio',
      senderDisplay: `Twilio ${twilioFrom.replace(/^whatsapp:/i, '')}`,
    };
  }

  const webhookUrl = cleanEnvValue(process.env.WHATSAPP_WEBHOOK_URL);
  if (webhookUrl && validateSafeExternalWebhookUrl(webhookUrl).valid) {
    try {
      const host = new URL(webhookUrl).hostname;
      return {
        configured: true,
        provider: 'webhook',
        senderDisplay: `Webhook (${host})`,
      };
    } catch {
      return {
        configured: true,
        provider: 'webhook',
        senderDisplay: 'Custom Webhook',
      };
    }
  }

  return {
    configured: false,
    provider: 'none',
    senderDisplay: 'Scan QR Code to Link WhatsApp',
  };
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status === 408 || status >= 500;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = WHATSAPP_REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function sendWhatsAppMessage(
  params: SendWhatsAppMessageParams
): Promise<SendWhatsAppResult> {
  const gateway = getWhatsAppGatewayStatus();
  const waDigits = normalizeWhatsAppDigits(params.toPhone);
  if (!waDigits) {
    return {
      ok: false,
      provider: gateway.provider,
      providerMessageId: null,
      error: 'Invalid or unsupported phone number for WhatsApp.',
    };
  }

  const safeText = String(params.text ?? '').trim().slice(0, 4096);
  if (!safeText && !params.templateName) {
    return {
      ok: false,
      provider: gateway.provider,
      providerMessageId: null,
      error: 'WhatsApp message text cannot be empty.',
    };
  }

  if (!gateway.configured || gateway.provider === 'none') {
    return {
      ok: false,
      provider: 'none',
      providerMessageId: null,
      error:
        'WhatsApp is not linked yet. Click "Link WhatsApp (QR)" and scan with your phone first.',
    };
  }

  // 0. Linked In-App WhatsApp Web QR Session
  if (gateway.provider === 'whatsapp-web-qr') {
    const webRes = await sendViaWhatsAppWeb({
      toPhone: waDigits,
      text: safeText,
    });
    return {
      ok: webRes.ok,
      notOnWhatsApp: webRes.notOnWhatsApp,
      provider: 'whatsapp-web-qr',
      providerMessageId: webRes.providerMessageId,
      error: webRes.error,
    };
  }

  // 1. Meta WhatsApp Business Cloud API
  if (gateway.provider === 'meta-cloud') {
    const token = cleanEnvValue(process.env.WHATSAPP_ACCESS_TOKEN);
    const phoneId = cleanEnvValue(process.env.WHATSAPP_PHONE_NUMBER_ID);
    const apiVersion = cleanEnvValue(process.env.WHATSAPP_API_VERSION) || 'v21.0';
    const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneId)}/messages`;

    const useTemplate = Boolean(params.templateName?.trim());
    const payload = useTemplate
      ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: waDigits,
          type: 'template',
          template: {
            name: params.templateName!.trim(),
            language: {
              code: params.templateLanguageCode?.trim() || 'en',
            },
            ...(params.templateParameters && params.templateParameters.length > 0
              ? {
                  components: [
                    {
                      type: 'body',
                      parameters: params.templateParameters.map((val) => ({
                        type: 'text',
                        text: String(val ?? '').slice(0, 500),
                      })),
                    },
                  ],
                }
              : {}),
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: waDigits,
          type: 'text',
          text: {
            preview_url: false,
            body: safeText,
          },
        };

    let lastErr = 'Meta WhatsApp API request failed.';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => ({}))) as {
          messages?: Array<{ id?: string }>;
          error?: { message?: string; code?: number };
        };
        if (res.ok) {
          return {
            ok: true,
            provider: 'meta-cloud',
            providerMessageId: data.messages?.[0]?.id ?? null,
            error: null,
          };
        }
        lastErr =
          data.error?.message || `Meta WhatsApp API HTTP ${res.status}`;
        if (!isRetryableHttpStatus(res.status) || attempt === 1) break;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'Network error sending WhatsApp';
        if (attempt === 1) break;
      }
      await new Promise((r) =>
        setTimeout(r, computeExponentialJitterDelayMs(attempt, { baseDelayMs: 400, maxDelayMs: 1400 }))
      );
    }

    return {
      ok: false,
      provider: 'meta-cloud',
      providerMessageId: null,
      error: lastErr,
    };
  }

  // 2. Twilio WhatsApp Business API
  if (gateway.provider === 'twilio') {
    const sid = cleanEnvValue(process.env.TWILIO_ACCOUNT_SID);
    const authToken = cleanEnvValue(process.env.TWILIO_AUTH_TOKEN);
    const rawFrom = cleanEnvValue(process.env.TWILIO_WHATSAPP_FROM);
    const fromNormalized = rawFrom.startsWith('whatsapp:')
      ? rawFrom
      : `whatsapp:${formatWhatsAppE164(rawFrom) || rawFrom}`;
    const toNormalized = `whatsapp:${formatWhatsAppE164(waDigits)}`;
    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
    const basicAuth = Buffer.from(`${sid}:${authToken}`, 'utf8').toString('base64');

    let lastErr = 'Twilio WhatsApp request failed.';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const bodyParams = new URLSearchParams({
          From: fromNormalized,
          To: toNormalized,
          Body: safeText,
        });
        const res = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: bodyParams.toString(),
        });
        const data = (await res.json().catch(() => ({}))) as {
          sid?: string;
          message?: string;
        };
        if (res.ok) {
          return {
            ok: true,
            provider: 'twilio',
            providerMessageId: data.sid ?? null,
            error: null,
          };
        }
        lastErr = data.message || `Twilio WhatsApp HTTP ${res.status}`;
        if (!isRetryableHttpStatus(res.status) || attempt === 1) break;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'Network error sending Twilio WhatsApp';
        if (attempt === 1) break;
      }
      await new Promise((r) =>
        setTimeout(r, computeExponentialJitterDelayMs(attempt, { baseDelayMs: 400, maxDelayMs: 1400 }))
      );
    }

    return {
      ok: false,
      provider: 'twilio',
      providerMessageId: null,
      error: lastErr,
    };
  }

  // 3. Custom WhatsApp Provider / Exotel Webhook
  const webhookUrl = cleanEnvValue(process.env.WHATSAPP_WEBHOOK_URL);
  const webhookValidation = validateSafeExternalWebhookUrl(webhookUrl);
  if (!webhookValidation.valid) {
    return {
      ok: false,
      provider: 'webhook',
      providerMessageId: null,
      error: webhookValidation.reason || 'Invalid WhatsApp webhook URL.',
    };
  }

  const webhookToken = cleanEnvValue(process.env.WHATSAPP_WEBHOOK_TOKEN);
  let lastErr = 'WhatsApp webhook request failed.';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (webhookToken) {
        headers.Authorization = `Bearer ${webhookToken}`;
      }
      const res = await fetchWithTimeout(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: formatWhatsAppE164(waDigits),
          digits: waDigits,
          customerName: String(params.customerName ?? '').slice(0, 140),
          message: safeText,
          templateName: params.templateName || undefined,
          templateLanguageCode: params.templateLanguageCode || undefined,
          templateParameters: params.templateParameters || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        messageId?: string;
        error?: string;
      };
      if (res.ok) {
        return {
          ok: true,
          provider: 'webhook',
          providerMessageId: data.messageId || data.id || null,
          error: null,
        };
      }
      lastErr = data.error || `WhatsApp webhook HTTP ${res.status}`;
      if (!isRetryableHttpStatus(res.status) || attempt === 1) break;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'Network error calling WhatsApp webhook';
      if (attempt === 1) break;
    }
    await new Promise((r) =>
      setTimeout(r, computeExponentialJitterDelayMs(attempt, { baseDelayMs: 400, maxDelayMs: 1400 }))
    );
  }

  return {
    ok: false,
    provider: 'webhook',
    providerMessageId: null,
    error: lastErr,
  };
}
