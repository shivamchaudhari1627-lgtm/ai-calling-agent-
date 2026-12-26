import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type {
  CallHistoryEntry,
  CallInterestAnalysis,
  ConversationLanguage,
  EmailAutomationConfig,
  EmailLogEntry,
  EmailQueueItem,
  EmailSheetSyncInfo,
  InboundBookingDetails,
  InboundBookingRecord,
  InboundUseCaseMode,
  LeadScoringResult,
  WhatsAppAutomationConfig,
  WhatsAppLogEntry,
  WhatsAppQueueItem,
  WhatsAppSheetSyncInfo,
  WorkspaceSettings,
} from '../types/calling.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface PersistedCallRecord extends CallHistoryEntry {
  ownerSub: string;
  webhookToken: string;
  spreadsheetId: string;
  sheetTab: string;
  email: string;
  location: string;
  extraFields?: Record<string, string>;
  subdomain: string;
  callDirection: 'outbound' | 'inbound';
  systemPrompt: string;
  inboundGreeting?: string;
  terminal: boolean;
  streamConnected: boolean;
  streamActive?: boolean;
  startedAtMs: number;
  lastPolledTelephonyAt: number;
  interestedSheetSynced: boolean;
  interestAnalysis: CallInterestAnalysis | null;
  leadScoring?: LeadScoringResult | null;
  whatsappFollowUpSummary?: string;
  dndRequested?: boolean;
  bookingDetails: InboundBookingDetails | null;
  bookingSheetSynced: boolean;
  summaryFallback?: boolean;
  whatsappAutoSent?: boolean;
  emailAutoSent?: boolean;
}

export interface PersistedInboundBooking extends InboundBookingRecord {
  ownerSub?: string;
  syncedSpreadsheetIds: string[];
}

export interface PersistedInboundConfig {
  language: ConversationLanguage;
  voiceName: string;
  inboundEnabled?: boolean;
  inboundBusinessName?: string;
  inboundUseCase?: InboundUseCaseMode;
  inboundCatalogOrMenu?: string;
  inboundGreeting: string;
  inboundPrompt: string;
  updatedAt: string;
}

export interface PersistedDailyQuota {
  dateKey: string;
  count: number;
  updatedAt: string;
}

export interface PersistedDemoRequest {
  id: string;
  name: string;
  business: string;
  phone: string;
  email: string;
  createdAt: string;
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  oAuthClientId?: string;
  apiKey?: string;
}

const WORKSPACES_COLLECTION = 'workspaces';
const CALLS_COLLECTION = 'calls';
const BOOKINGS_COLLECTION = 'inboundBookings';
const WHATSAPP_STORE_COLLECTION = 'whatsappStore';
const DEMO_REQUESTS_COLLECTION = 'demoRequests';

let firestoreDb: Firestore | null = null;
let firestoreEnabled = false;
let firestoreWarningLogged = false;

export function normalizeWorkspaceId(raw?: string | null): string {
  const clean = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_.\-:]/g, '_')
    .slice(0, 128);
  return clean || 'default';
}

function readFirebaseConfig(): FirebaseAppletConfig {
  try {
    const cfgPath = path.resolve(__dirname, '..', '..', 'firebase-applet-config.json');
    return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
  } catch {
    return {};
  }
}

function logFirestoreWarningOnce(context: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Could not load the default credentials') ||
    msg.includes('Unable to detect a Project Id')
  ) {
    firestoreEnabled = false;
  }
  if (firestoreWarningLogged) return;
  firestoreWarningLogged = true;
  console.warn(
    `[Firestore Store] ${context}: ${msg}. Server will continue running with in-memory cache; configure ADC or FIREBASE_SERVICE_ACCOUNT_JSON to enable durable Firestore persistence.`
  );
}

function stripSensitiveCallFields(record: PersistedCallRecord & {
  googleAccessToken?: unknown;
  telephonyAuthHeader?: unknown;
  finalizingPromise?: unknown;
}): Record<string, unknown> {
  const {
    googleAccessToken: _gat,
    telephonyAuthHeader: _tah,
    finalizingPromise: _fp,
    ...rest
  } = record;
  return rest;
}

function ensureWorkspaceRootDoc(db: Firestore, workspaceId: string): void {
  void db
    .collection(WORKSPACES_COLLECTION)
    .doc(workspaceId)
    .set({ workspaceId, updatedAt: new Date().toISOString() }, { merge: true })
    .catch(() => {
      // ignore non-fatal marker write
    });
}

/**
 * Checks synchronously whether Firebase Admin / Google Cloud credentials are available
 * so local development without ADC never triggers an unhandled gRPC auth rejection.
 */
function hasLikelyGoogleCredentials(): boolean {
  if ((process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim()) return true;
  const gac = (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  if (gac && fs.existsSync(gac)) return true;

  // Running on Google Cloud (Cloud Run, App Engine, Cloud Functions, GKE) provides metadata ADC
  if (
    process.env.K_SERVICE ||
    process.env.GAE_ENV ||
    process.env.FUNCTION_TARGET ||
    process.env.GOOGLE_CLOUD_WORKSTATIONS
  ) {
    return true;
  }

  // Standard gcloud ADC file locations
  const candidates = [
    path.join(os.homedir(), '.config', 'gcloud', 'application_default_credentials.json'),
  ];
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'gcloud', 'application_default_credentials.json'));
  }
  return candidates.some((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

export async function initFirestoreStore(): Promise<boolean> {
  const cfg = readFirebaseConfig();
  const projectId = (process.env.FIREBASE_PROJECT_ID || cfg.projectId || '').trim();
  const databaseId = (process.env.FIRESTORE_DATABASE_ID || cfg.firestoreDatabaseId || '').trim();

  if (!projectId) {
    console.warn('[Firestore Store] No projectId found in firebase-applet-config.json; using memory cache only.');
    return false;
  }

  if (!hasLikelyGoogleCredentials()) {
    console.warn(
      '[Firestore Store] No GCP/Firebase credentials detected (FIREBASE_SERVICE_ACCOUNT_JSON or ADC missing). Running with in-memory cache.'
    );
    firestoreDb = null;
    firestoreEnabled = false;
    return false;
  }

  try {
    const rawSaJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
    const app = getApps().length
      ? getApp()
      : rawSaJson
        ? initializeApp({
            credential: cert(JSON.parse(rawSaJson) as Record<string, string>),
            projectId,
          })
        : initializeApp({ projectId });

    const db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // settings() can only be called once before first operation
    }

    // Quick connectivity & IAM permission probe
    await db.collection(WHATSAPP_STORE_COLLECTION).doc('config').get();
    firestoreDb = db;
    firestoreEnabled = true;
    console.log(
      `[Firestore Store] Connected to Firestore project=${projectId} database=${databaseId || '(default)'}`
    );
    return true;
  } catch (err) {
    logFirestoreWarningOnce('Initialization/permission check failed', err);
    firestoreDb = null;
    firestoreEnabled = false;
    return false;
  }
}

export function isFirestoreStoreEnabled(): boolean {
  return firestoreEnabled && firestoreDb !== null;
}

export interface WorkspaceLoadedState {
  workspaceId: string;
  settings?: Partial<WorkspaceSettings>;
  whatsappConfig?: Partial<WhatsAppAutomationConfig>;
  whatsappLogs: WhatsAppLogEntry[];
  whatsappQueue: WhatsAppQueueItem[];
  emailConfig?: Partial<EmailAutomationConfig>;
  emailLogs: EmailLogEntry[];
  emailQueue: EmailQueueItem[];
}

export async function loadStartupStateFromFirestore(maxCalls: number = 500): Promise<{
  calls: PersistedCallRecord[];
  inboundBookings: PersistedInboundBooking[];
  inboundConfig?: Partial<PersistedInboundConfig>;
  whatsappConfig?: Partial<WhatsAppAutomationConfig>;
  whatsappLogs?: WhatsAppLogEntry[];
  whatsappSheetInfo?: Partial<WhatsAppSheetSyncInfo>;
  emailSheetInfo?: Partial<EmailSheetSyncInfo>;
  dailyQuota?: PersistedDailyQuota;
  workspaces: WorkspaceLoadedState[];
}> {
  if (!firestoreEnabled || !firestoreDb) {
    return { calls: [], inboundBookings: [], workspaces: [] };
  }

  const db = firestoreDb;
  const callsBySid = new Map<string, PersistedCallRecord>();

  try {
    // 1. Always reload non-terminal calls first so late telephony webhooks after restart never return 401
    const [activeSnap, recentSnap] = await Promise.all([
      db.collection(CALLS_COLLECTION).where('terminal', '==', false).get(),
      db
        .collection(CALLS_COLLECTION)
        .orderBy('startedAtMs', 'desc')
        .limit(maxCalls)
        .get(),
    ]);

    for (const docSnap of [...activeSnap.docs, ...recentSnap.docs]) {
      const data = docSnap.data() as PersistedCallRecord | undefined;
      if (!data || typeof data.callSid !== 'string' || !data.callSid.trim()) continue;
      if (!callsBySid.has(data.callSid)) {
        callsBySid.set(data.callSid, {
          ...data,
          transcript: Array.isArray(data.transcript) ? data.transcript : [],
          streamActive: false,
        });
      }
    }

    // 2. Load inbound bookings
    const bookingsSnap = await db.collection(BOOKINGS_COLLECTION).limit(500).get();
    const inboundBookings: PersistedInboundBooking[] = [];
    for (const docSnap of bookingsSnap.docs) {
      const data = docSnap.data() as PersistedInboundBooking | undefined;
      if (!data || typeof data.id !== 'string' || !data.id.trim()) continue;
      inboundBookings.push({
        ...data,
        syncedSpreadsheetIds: Array.isArray(data.syncedSpreadsheetIds)
          ? data.syncedSpreadsheetIds
          : [],
      });
    }

    // 3. Load legacy whatsappStore documents (config, logs, sheetInfo, inboundConfig, dailyQuota, emailSheetInfo)
    const [cfgSnap, logsSnap, sheetInfoSnap, emailSheetInfoSnap, inboundCfgSnap, quotaSnap, workspacesSnap] =
      await Promise.all([
        db.collection(WHATSAPP_STORE_COLLECTION).doc('config').get(),
        db.collection(WHATSAPP_STORE_COLLECTION).doc('logs').get(),
        db.collection(WHATSAPP_STORE_COLLECTION).doc('sheetInfo').get(),
        db.collection(WHATSAPP_STORE_COLLECTION).doc('emailSheetInfo').get(),
        db.collection(WHATSAPP_STORE_COLLECTION).doc('inboundConfig').get(),
        db.collection(WHATSAPP_STORE_COLLECTION).doc('dailyQuota').get(),
        db.collection(WORKSPACES_COLLECTION).limit(100).get(),
      ]);

    const workspaces: WorkspaceLoadedState[] = [];
    for (const wsDoc of workspacesSnap.docs) {
      const workspaceId = wsDoc.id;
      const wsRef = db.collection(WORKSPACES_COLLECTION).doc(workspaceId);
      try {
        const [
          wsCfgSnap,
          wsWaSnap,
          wsLogsSnap,
          wsQueueSnap,
          wsEmailSnap,
          wsEmailLogsSnap,
          wsEmailQueueSnap,
        ] = await Promise.all([
          wsRef.collection('settings').doc('config').get(),
          wsRef.collection('settings').doc('whatsapp').get(),
          wsRef.collection('whatsappLogs').orderBy('timestamp', 'desc').limit(200).get(),
          wsRef.collection('whatsappQueue').where('status', '==', 'queued').limit(200).get(),
          wsRef.collection('settings').doc('email').get(),
          wsRef.collection('emailLogs').orderBy('timestamp', 'desc').limit(200).get(),
          wsRef.collection('emailQueue').where('status', '==', 'queued').limit(200).get(),
        ]);

        const wsLogs: WhatsAppLogEntry[] = [];
        for (const d of wsLogsSnap.docs) {
          const entry = d.data() as WhatsAppLogEntry | undefined;
          if (entry && typeof entry.id === 'string' && typeof entry.phone === 'string') {
            wsLogs.push(entry);
          }
        }
        const wsQueue: WhatsAppQueueItem[] = [];
        for (const d of wsQueueSnap.docs) {
          const item = d.data() as WhatsAppQueueItem | undefined;
          if (item && typeof item.id === 'string' && typeof item.phone === 'string') {
            wsQueue.push(item);
          }
        }
        const wsEmailLogs: EmailLogEntry[] = [];
        for (const d of wsEmailLogsSnap.docs) {
          const entry = d.data() as EmailLogEntry | undefined;
          if (entry && typeof entry.id === 'string' && typeof entry.email === 'string') {
            wsEmailLogs.push(entry);
          }
        }
        const wsEmailQueue: EmailQueueItem[] = [];
        for (const d of wsEmailQueueSnap.docs) {
          const item = d.data() as EmailQueueItem | undefined;
          if (item && typeof item.id === 'string' && typeof item.email === 'string') {
            wsEmailQueue.push(item);
          }
        }

        workspaces.push({
          workspaceId,
          settings: wsCfgSnap.exists
            ? (wsCfgSnap.data() as Partial<WorkspaceSettings>)
            : undefined,
          whatsappConfig: wsWaSnap.exists
            ? (wsWaSnap.data() as Partial<WhatsAppAutomationConfig>)
            : undefined,
          whatsappLogs: wsLogs,
          whatsappQueue: wsQueue,
          emailConfig: wsEmailSnap.exists
            ? (wsEmailSnap.data() as Partial<EmailAutomationConfig>)
            : undefined,
          emailLogs: wsEmailLogs,
          emailQueue: wsEmailQueue,
        });
      } catch (wsErr) {
        logFirestoreWarningOnce(`Load workspace ${workspaceId}`, wsErr);
      }
    }

    const logsData = logsSnap.exists ? (logsSnap.data() as { entries?: WhatsAppLogEntry[] }) : undefined;

    console.log(
      `[Firestore Store] Reloaded ${callsBySid.size} call(s) (${activeSnap.size} non-terminal), ${inboundBookings.length} booking(s), ${(logsData?.entries ?? []).length} WhatsApp log(s), ${workspaces.length} workspace(s).`
    );

    return {
      calls: Array.from(callsBySid.values()),
      inboundBookings,
      inboundConfig: inboundCfgSnap.exists
        ? (inboundCfgSnap.data() as Partial<PersistedInboundConfig>)
        : undefined,
      whatsappConfig: cfgSnap.exists
        ? (cfgSnap.data() as Partial<WhatsAppAutomationConfig>)
        : undefined,
      whatsappLogs: Array.isArray(logsData?.entries) ? logsData.entries : undefined,
      whatsappSheetInfo: sheetInfoSnap.exists
        ? (sheetInfoSnap.data() as Partial<WhatsAppSheetSyncInfo>)
        : undefined,
      emailSheetInfo: emailSheetInfoSnap.exists
        ? (emailSheetInfoSnap.data() as Partial<EmailSheetSyncInfo>)
        : undefined,
      dailyQuota: quotaSnap.exists ? (quotaSnap.data() as PersistedDailyQuota) : undefined,
      workspaces,
    };
  } catch (err) {
    logFirestoreWarningOnce('Startup state load failed', err);
    return { calls: [], inboundBookings: [], workspaces: [] };
  }
}

export function persistCallRecordToFirestore(
  record: PersistedCallRecord & {
    googleAccessToken?: unknown;
    telephonyAuthHeader?: unknown;
    finalizingPromise?: unknown;
  }
): void {
  if (!firestoreEnabled || !firestoreDb || !record.callSid) return;
  const db = firestoreDb;
  const payload = stripSensitiveCallFields(record);
  const workspaceId = normalizeWorkspaceId(record.ownerSub);
  ensureWorkspaceRootDoc(db, workspaceId);

  void Promise.all([
    db.collection(CALLS_COLLECTION).doc(record.callSid).set(payload, { merge: true }),
    db
      .collection(WORKSPACES_COLLECTION)
      .doc(workspaceId)
      .collection('calls')
      .doc(record.callSid)
      .set(payload, { merge: true }),
  ]).catch((err) => logFirestoreWarningOnce(`Write call ${record.callSid}`, err));
}

export function persistInboundBookingToFirestore(booking: PersistedInboundBooking): void {
  if (!firestoreEnabled || !firestoreDb || !booking.id) return;
  const db = firestoreDb;
  const workspaceId = normalizeWorkspaceId(booking.ownerSub);
  ensureWorkspaceRootDoc(db, workspaceId);

  void Promise.all([
    db.collection(BOOKINGS_COLLECTION).doc(booking.id).set(booking, { merge: true }),
    db
      .collection(WORKSPACES_COLLECTION)
      .doc(workspaceId)
      .collection('bookings')
      .doc(booking.id)
      .set(booking, { merge: true }),
  ]).catch((err) => logFirestoreWarningOnce(`Write booking ${booking.id}`, err));
}

export function persistInboundConfigToFirestore(config: PersistedInboundConfig): void {
  if (!firestoreEnabled || !firestoreDb) return;
  void firestoreDb
    .collection(WHATSAPP_STORE_COLLECTION)
    .doc('inboundConfig')
    .set(config, { merge: true })
    .catch((err) => logFirestoreWarningOnce('Write inboundConfig', err));
}

export function persistWorkspaceSettingsToFirestore(
  workspaceIdRaw: string,
  settings: WorkspaceSettings
): void {
  if (!firestoreEnabled || !firestoreDb) return;
  const db = firestoreDb;
  const workspaceId = normalizeWorkspaceId(workspaceIdRaw);
  ensureWorkspaceRootDoc(db, workspaceId);
  void db
    .collection(WORKSPACES_COLLECTION)
    .doc(workspaceId)
    .collection('settings')
    .doc('config')
    .set(settings, { merge: true })
    .catch((err) => logFirestoreWarningOnce(`Write workspaceSettings ${workspaceId}`, err));
}

export function persistWorkspaceWhatsAppConfigToFirestore(
  workspaceIdRaw: string,
  config: WhatsAppAutomationConfig
): void {
  if (!firestoreEnabled || !firestoreDb) return;
  const db = firestoreDb;
  const workspaceId = normalizeWorkspaceId(workspaceIdRaw);
  ensureWorkspaceRootDoc(db, workspaceId);
  void db
    .collection(WORKSPACES_COLLECTION)
    .doc(workspaceId)
    .collection('settings')
    .doc('whatsapp')
    .set(config, { merge: true })
    .catch((err) => logFirestoreWarningOnce(`Write workspaceWaConfig ${workspaceId}`, err));
}

export function persistWorkspaceWhatsAppLogToFirestore(
  workspaceIdRaw: string,
  entry: WhatsAppLogEntry
): void {
  if (!firestoreEnabled || !firestoreDb || !entry.id) return;
  const db = firestoreDb;
  const workspaceId = normalizeWorkspaceId(workspaceIdRaw);
  ensureWorkspaceRootDoc(db, workspaceId);
  void db
    .collection(WORKSPACES_COLLECTION)
    .doc(workspaceId)
    .collection('whatsappLogs')
    .doc(entry.id)
    .set(entry, { merge: true })
    .catch((err) => logFirestoreWarningOnce(`Write workspaceWaLog ${entry.id}`, err));
}

export function persistWorkspaceWhatsAppQueueItemToFirestore(item: WhatsAppQueueItem): void {
  if (!firestoreEnabled || !firestoreDb || !item.id) return;
  const db = firestoreDb;
  const workspaceId = normalizeWorkspaceId(item.workspaceId);
  ensureWorkspaceRootDoc(db, workspaceId);
  void db
    .collection(WORKSPACES_COLLECTION)
    .doc(workspaceId)
    .collection('whatsappQueue')
    .doc(item.id)
    .set(item, { merge: true })
    .catch((err) => logFirestoreWarningOnce(`Write whatsappQueue ${item.id}`, err));
}

export function persistWorkspaceEmailConfigToFirestore(
  workspaceIdRaw: string,
  config: EmailAutomationConfig
): void {
  if (!firestoreEnabled || !firestoreDb) return;
  const db = firestoreDb;
  const workspaceId = normalizeWorkspaceId(workspaceIdRaw);
  ensureWorkspaceRootDoc(db, workspaceId);
  void db
    .collection(WORKSPACES_COLLECTION)
    .doc(workspaceId)
    .collection('settings')
    .doc('email')
    .set(config, { merge: true })
    .catch((err) => logFirestoreWarningOnce(`Write workspaceEmailConfig ${workspaceId}`, err));
}

export function persistWorkspaceEmailLogToFirestore(
  workspaceIdRaw: string,
  entry: EmailLogEntry
): void {
  if (!firestoreEnabled || !firestoreDb || !entry.id) return;
  const db = firestoreDb;
  const workspaceId = normalizeWorkspaceId(workspaceIdRaw);
  ensureWorkspaceRootDoc(db, workspaceId);
  void db
    .collection(WORKSPACES_COLLECTION)
    .doc(workspaceId)
    .collection('emailLogs')
    .doc(entry.id)
    .set(entry, { merge: true })
    .catch((err) => logFirestoreWarningOnce(`Write workspaceEmailLog ${entry.id}`, err));
}

export function persistWorkspaceEmailQueueItemToFirestore(item: EmailQueueItem): void {
  if (!firestoreEnabled || !firestoreDb || !item.id) return;
  const db = firestoreDb;
  const workspaceId = normalizeWorkspaceId(item.workspaceId);
  ensureWorkspaceRootDoc(db, workspaceId);
  void db
    .collection(WORKSPACES_COLLECTION)
    .doc(workspaceId)
    .collection('emailQueue')
    .doc(item.id)
    .set(item, { merge: true })
    .catch((err) => logFirestoreWarningOnce(`Write emailQueue ${item.id}`, err));
}

export function persistEmailSheetInfoToFirestore(info: EmailSheetSyncInfo): void {
  if (!firestoreEnabled || !firestoreDb) return;
  void firestoreDb
    .collection(WHATSAPP_STORE_COLLECTION)
    .doc('emailSheetInfo')
    .set(info, { merge: true })
    .catch((err) => logFirestoreWarningOnce('Write emailSheetInfo', err));
}

export function persistWhatsAppStoreToFirestore(params: {
  config: WhatsAppAutomationConfig;
  logs: WhatsAppLogEntry[];
  sheetInfo: WhatsAppSheetSyncInfo;
  workspaceId?: string;
}): void {
  if (!firestoreEnabled || !firestoreDb) return;
  const db = firestoreDb;
  const trimmedLogs = params.logs.slice(0, 400);
  const writes: Array<Promise<unknown>> = [
    db.collection(WHATSAPP_STORE_COLLECTION).doc('config').set(params.config, { merge: true }),
    db.collection(WHATSAPP_STORE_COLLECTION).doc('logs').set({
      entries: trimmedLogs,
      updatedAt: new Date().toISOString(),
    }),
    db
      .collection(WHATSAPP_STORE_COLLECTION)
      .doc('sheetInfo')
      .set(params.sheetInfo, { merge: true }),
  ];

  if (params.workspaceId) {
    const workspaceId = normalizeWorkspaceId(params.workspaceId);
    ensureWorkspaceRootDoc(db, workspaceId);
    writes.push(
      db
        .collection(WORKSPACES_COLLECTION)
        .doc(workspaceId)
        .collection('settings')
        .doc('whatsapp')
        .set(params.config, { merge: true })
    );
  }

  void Promise.all(writes).catch((err) => logFirestoreWarningOnce('Write whatsappStore', err));
}

export function persistDailyQuotaToFirestore(
  quota: PersistedDailyQuota,
  workspaceIdRaw?: string
): void {
  if (!firestoreEnabled || !firestoreDb) return;
  const db = firestoreDb;
  const writes: Array<Promise<unknown>> = [
    db.collection(WHATSAPP_STORE_COLLECTION).doc('dailyQuota').set(quota, { merge: true }),
  ];
  if (workspaceIdRaw) {
    const workspaceId = normalizeWorkspaceId(workspaceIdRaw);
    ensureWorkspaceRootDoc(db, workspaceId);
    writes.push(
      db
        .collection(WORKSPACES_COLLECTION)
        .doc(workspaceId)
        .collection('dailyQuota')
        .doc(quota.dateKey)
        .set(quota, { merge: true })
    );
  }
  void Promise.all(writes).catch((err) => logFirestoreWarningOnce('Write dailyQuota', err));
}

export async function persistDemoRequestToFirestore(
  demo: PersistedDemoRequest
): Promise<boolean> {
  if (!firestoreEnabled || !firestoreDb || !demo.id) return false;
  try {
    await firestoreDb.collection(DEMO_REQUESTS_COLLECTION).doc(demo.id).set(demo);
    return true;
  } catch (err) {
    logFirestoreWarningOnce(`Write demoRequest ${demo.id}`, err);
    return false;
  }
}
