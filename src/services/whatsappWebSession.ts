/**
 * Server-side WhatsApp Web Multi-Device Socket Session Manager (Baileys + QR Code).
 *
 * - Persists encrypted WhatsApp Web session credentials strictly inside `.vaanidial-data/whatsapp-auth/`
 *   on the backend filesystem (never exposed to browser clients).
 * - Renders scannable QR codes as PNG Data URLs via `qrcode` whenever linking a device.
 * - Verifies recipient registration on WhatsApp (`onWhatsApp`) before dispatching text messages.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import QRCode from 'qrcode';
import { normalizeWhatsAppDigits } from '../utils/whatsapp.ts';
import type { WhatsAppWebSessionSnapshot } from '../types/calling.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AUTH_DIR = path.resolve(__dirname, '..', '..', '.vaanidial-data', 'whatsapp-auth');

type ConnectionListener = (snapshot: WhatsAppWebSessionSnapshot) => void;
const listeners = new Set<ConnectionListener>();

let activeSocket: WASocket | null = null;
let connectingPromise: Promise<WhatsAppWebSessionSnapshot> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let manualDisconnectRequested = false;

let snapshot: WhatsAppWebSessionSnapshot = {
  status: 'unlinked',
  qrDataUrl: null,
  qrUpdatedAt: null,
  connectedPhone: null,
  connectedName: null,
  connectedAt: null,
  lastError: null,
};

const silentLogger = pino({ level: 'silent' });

function emitSnapshot(): void {
  const copy = { ...snapshot };
  for (const listener of listeners) {
    try {
      listener(copy);
    } catch {
      // ignore listener errors
    }
  }
}

export function onWhatsAppWebSnapshot(listener: ConnectionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWhatsAppWebSnapshot(): WhatsAppWebSessionSnapshot {
  return { ...snapshot };
}

export function isWhatsAppWebConnected(): boolean {
  return snapshot.status === 'connected' && Boolean(activeSocket);
}

function clearAuthDirectory(): void {
  try {
    if (fs.existsSync(AUTH_DIR)) {
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    }
  } catch (err) {
    console.warn(
      `[WhatsApp QR] Failed to clear auth directory: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

function hasSavedCredsOnDisk(): boolean {
  try {
    return fs.existsSync(path.join(AUTH_DIR, 'creds.json'));
  } catch {
    return false;
  }
}

function extractPhoneFromJid(jid: string | undefined): string | null {
  if (!jid) return null;
  const raw = jid.split('@')[0]?.split(':')[0] || '';
  const digits = raw.replace(/\D+/g, '');
  return digits ? `+${digits}` : null;
}

async function openWhatsAppSocket(): Promise<WhatsAppWebSessionSnapshot> {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  manualDisconnectRequested = false;

  if (activeSocket && snapshot.status === 'connected') {
    return getWhatsAppWebSnapshot();
  }

  if (connectingPromise) {
    return connectingPromise;
  }

  connectingPromise = (async () => {
    try {
      if (activeSocket) {
        try {
          activeSocket.end(undefined);
        } catch {
          // ignore
        }
        activeSocket = null;
      }

      fs.mkdirSync(AUTH_DIR, { recursive: true });
      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

      let version: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        version = undefined;
      }

      snapshot = {
        ...snapshot,
        status: 'connecting',
        lastError: null,
      };
      emitSnapshot();

      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger: silentLogger as never,
        browser: Browsers.ubuntu('VaaniDial'),
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        connectTimeoutMs: 25_000,
        defaultQueryTimeoutMs: 25_000,
      });

      activeSocket = sock;

      sock.ev.on('creds.update', async () => {
        try {
          await saveCreds();
        } catch (err) {
          console.warn(
            `[WhatsApp QR] saveCreds error: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      });

      sock.ev.on('connection.update', async (update) => {
        if (activeSocket !== sock) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr, {
              width: 280,
              margin: 2,
              color: {
                dark: '#18181B',
                light: '#FFFFFF',
              },
            });
            snapshot = {
              status: 'qr_ready',
              qrDataUrl,
              qrUpdatedAt: new Date().toISOString(),
              connectedPhone: null,
              connectedName: null,
              connectedAt: null,
              lastError: null,
            };
            emitSnapshot();
          } catch (qrErr) {
            snapshot = {
              ...snapshot,
              status: 'error',
              lastError:
                qrErr instanceof Error ? qrErr.message : 'Unable to generate WhatsApp QR image.',
            };
            emitSnapshot();
          }
        }

        if (connection === 'open') {
          const user = sock.user;
          snapshot = {
            status: 'connected',
            qrDataUrl: null,
            qrUpdatedAt: null,
            connectedPhone: extractPhoneFromJid(user?.id),
            connectedName: user?.name?.trim() || 'Linked WhatsApp Device',
            connectedAt: new Date().toISOString(),
            lastError: null,
          };
          console.log(
            `[WhatsApp QR] Connected device: ${snapshot.connectedName} (${snapshot.connectedPhone || 'unknown'})`
          );
          emitSnapshot();
        }

        if (connection === 'close') {
          const errAny = lastDisconnect?.error as Boom | undefined;
          const statusCode = errAny?.output?.statusCode;
          const isLoggedOut =
            statusCode === DisconnectReason.loggedOut || statusCode === 401 || manualDisconnectRequested;

          if (activeSocket === sock) {
            activeSocket = null;
          }

          if (isLoggedOut) {
            clearAuthDirectory();
            snapshot = {
              status: manualDisconnectRequested ? 'unlinked' : 'logged_out',
              qrDataUrl: null,
              qrUpdatedAt: null,
              connectedPhone: null,
              connectedName: null,
              connectedAt: null,
              lastError: manualDisconnectRequested
                ? null
                : 'WhatsApp device was unlinked or logged out. Scan a new QR code to reconnect.',
            };
            emitSnapshot();
            return;
          }

          // Transient stream/restart close (e.g. 515 restartRequired right after QR scan) -> auto-reconnect!
          const reasonMsg =
            errAny?.message || (statusCode ? `Connection closed (${statusCode})` : 'Reconnecting...');
          snapshot = {
            ...snapshot,
            status: 'connecting',
            qrDataUrl: null,
            lastError: statusCode === DisconnectReason.restartRequired ? null : reasonMsg,
          };
          emitSnapshot();

          if (!reconnectTimer && !manualDisconnectRequested) {
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              void openWhatsAppSocket();
            }, 1200);
          }
        }
      });

      return getWhatsAppWebSnapshot();
    } catch (err) {
      snapshot = {
        ...snapshot,
        status: 'error',
        lastError: err instanceof Error ? err.message : 'Unable to start WhatsApp linking session.',
      };
      emitSnapshot();
      return getWhatsAppWebSnapshot();
    } finally {
      connectingPromise = null;
    }
  })();

  return connectingPromise;
}

/**
 * Starts (or resumes) the WhatsApp QR linking flow on demand when the user clicks "Link WhatsApp".
 */
export async function startWhatsAppWebLink(options?: {
  forceFreshQr?: boolean;
}): Promise<WhatsAppWebSessionSnapshot> {
  if (options?.forceFreshQr) {
    manualDisconnectRequested = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (activeSocket) {
      try {
        activeSocket.end(undefined);
      } catch {
        // ignore
      }
      activeSocket = null;
    }
    clearAuthDirectory();
    snapshot = {
      status: 'unlinked',
      qrDataUrl: null,
      qrUpdatedAt: null,
      connectedPhone: null,
      connectedName: null,
      connectedAt: null,
      lastError: null,
    };
  }
  return openWhatsAppSocket();
}

/**
 * Restores a previously scanned WhatsApp session automatically on server startup if credentials exist.
 */
export async function restoreWhatsAppWebIfLinked(): Promise<void> {
  if (!hasSavedCredsOnDisk()) return;
  await openWhatsAppSocket();
}

/**
 * Cleanly logs out and removes the linked WhatsApp device session from the server.
 */
export async function disconnectWhatsAppWebLink(): Promise<WhatsAppWebSessionSnapshot> {
  manualDisconnectRequested = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (activeSocket) {
    try {
      await activeSocket.logout().catch(() => {});
    } catch {
      // ignore
    }
    try {
      activeSocket.end(undefined);
    } catch {
      // ignore
    }
    activeSocket = null;
  }
  clearAuthDirectory();
  snapshot = {
    status: 'unlinked',
    qrDataUrl: null,
    qrUpdatedAt: null,
    connectedPhone: null,
    connectedName: null,
    connectedAt: null,
    lastError: null,
  };
  emitSnapshot();
  return getWhatsAppWebSnapshot();
}

/**
 * Sends a text message directly from the linked WhatsApp Web session after confirming
 * the target phone number exists on WhatsApp.
 */
export async function sendViaWhatsAppWeb(params: {
  toPhone: string;
  text: string;
}): Promise<{
  ok: boolean;
  notOnWhatsApp?: boolean;
  providerMessageId: string | null;
  error: string | null;
}> {
  if (!activeSocket || snapshot.status !== 'connected') {
    return {
      ok: false,
      providerMessageId: null,
      error: 'WhatsApp device is not linked. Scan the QR code in WhatsApp Auto first.',
    };
  }

  const digits = normalizeWhatsAppDigits(params.toPhone);
  if (!digits) {
    return {
      ok: false,
      providerMessageId: null,
      error: 'Invalid phone number.',
    };
  }

  const safeText = String(params.text ?? '').trim().slice(0, 4096);
  if (!safeText) {
    return {
      ok: false,
      providerMessageId: null,
      error: 'Message text cannot be empty.',
    };
  }

  try {
    let targetJid = `${digits}@s.whatsapp.net`;
    try {
      const lookup = await activeSocket.onWhatsApp(targetJid);
      const first = Array.isArray(lookup) ? lookup[0] : undefined;
      if (first && first.exists === false) {
        return {
          ok: false,
          notOnWhatsApp: true,
          providerMessageId: null,
          error: 'Phone number is not registered on WhatsApp.',
        };
      }
      if (first?.jid) {
        targetJid = first.jid;
      }
    } catch {
      // If onWhatsApp lookup fails transiently, continue attempting send to digits@s.whatsapp.net
    }

    const sent = await activeSocket.sendMessage(targetJid, { text: safeText });
    return {
      ok: true,
      providerMessageId: sent?.key?.id ?? null,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      providerMessageId: null,
      error: err instanceof Error ? err.message : 'Failed to send message via WhatsApp Web.',
    };
  }
}
