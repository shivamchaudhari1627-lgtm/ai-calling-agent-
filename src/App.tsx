import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  FileSpreadsheet,
  History,
  Menu,
  MessageSquare,
  Mic,
  PhoneIncoming,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import type {
  AgentConfig,
  BookingsSheetSyncResult,
  CallHistoryEntry,
  EquipmentInterestAnalytics,
  InboundBookingRecord,
  InterestedCustomerRecord,
  InterestedSheetSyncResult,
  ServerCapabilities,
  SheetColumnMap,
  SheetCustomer,
  WhatsAppAutomationConfig,
  WhatsAppStatusResponse,
} from './types/calling';
import {
  extractSpreadsheetId,
  getDefaultPromptForLanguage,
  isLegacyGenericOutboundPrompt,
} from './utils/sheetSchema';
import {
  BOOKINGS_SHEET_TAB_NAME,
  getDefaultInboundGreetingForLanguage,
  getDefaultInboundPromptForLanguage,
} from './utils/inboundBookings';
import {
  computeEquipmentInterestAnalytics,
  INTERESTED_SHEET_TAB_NAME,
} from './utils/interestAnalytics';
import {
  ensureInterestedCustomersSheet,
  ensureSheetsAccessToken,
  draftWhatsAppTemplate,
  fetchInboundServerConfig,
  fetchServerBookings,
  fetchServerCallHistory,
  fetchServerCapabilities,
  fetchWhatsAppStatus,
  getCachedSheetsAccessToken,
  getSignedInUserEmail,
  initGoogleSheetsAuth,
  openRealtimeEventStream,
  pollServerCallStatus,
  recordCallInterestToSheet,
  saveInboundServerConfig,
  saveWhatsAppConfig,
  sendBulkWhatsApp,
  sendSingleWhatsApp,
  signInWithGoogleSheets,
  signOutGoogleSheets,
  stopBulkWhatsApp,
  syncBookingsSheet,
  syncConnectedSheet,
  syncInterestedCustomersSheet,
  triggerInboundBookingDemoCall,
  triggerVerifiedOutboundCall,
  triggerVerifiedVoiceDemoCall,
  updateSheetCallStatus,
} from './services/googleSheetsClient';
import {
  formatAuthErrorMessage,
  INITIAL_AUTH_SESSION_STATE,
  type AuthSessionState,
} from './utils/authSession';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import {
  CallAuthModal,
  type BulkDispatchMode,
  type CallDeliveryChannel,
  type OutboundAuthRequest,
} from './components/CallAuthModal';
import {
  LiveVoiceDemoModal,
  type ActiveVoiceDemoSession,
} from './components/LiveVoiceDemoModal';
import {
  CustomersDashboardView,
  type GroupCallStartOptions,
} from './components/CustomersDashboardView';
import { BookingsView } from './components/BookingsView';
import { InterestAnalyticsView } from './components/InterestAnalyticsView';
import { CallHistoryView } from './components/CallHistoryView';
import { VoiceSettingsView } from './components/VoiceSettingsView';
import { SheetSettingsView } from './components/SheetSettingsView';
import { WhatsAppView } from './components/WhatsAppView';

type NavTab = 'customers' | 'whatsapp' | 'bookings' | 'analytics' | 'history' | 'voice' | 'sheet';

const PREFS_STORAGE_KEY = 'vaanidial_preferences_v2';

const DEFAULT_AGENT_CONFIG: AgentConfig = {
  language: 'Hinglish',
  voiceName: 'Kore',
  systemPrompt: getDefaultPromptForLanguage('Hinglish'),
  inboundGreeting: getDefaultInboundGreetingForLanguage('Hinglish'),
  inboundPrompt: getDefaultInboundPromptForLanguage('Hinglish'),
  gapSeconds: 30,
  respectDndColumn: true,
  autoSyncIntervalSeconds: 15,
};

interface SavedPrefs {
  spreadsheetUrl: string;
  sheetTab: string;
  agentConfig: AgentConfig;
}

function loadPreferences(): SavedPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        spreadsheetUrl: '',
        sheetTab: '',
        agentConfig: DEFAULT_AGENT_CONFIG,
      };
    }
    const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
    const mergedLang = parsed.agentConfig?.language || DEFAULT_AGENT_CONFIG.language;
    const savedOutboundPrompt =
      typeof parsed.agentConfig?.systemPrompt === 'string' ? parsed.agentConfig.systemPrompt : '';
    const resolvedOutboundPrompt =
      !savedOutboundPrompt.trim() || isLegacyGenericOutboundPrompt(savedOutboundPrompt)
        ? getDefaultPromptForLanguage(mergedLang)
        : savedOutboundPrompt;
    return {
      spreadsheetUrl: typeof parsed.spreadsheetUrl === 'string' ? parsed.spreadsheetUrl : '',
      sheetTab: typeof parsed.sheetTab === 'string' ? parsed.sheetTab : '',
      agentConfig: {
        ...DEFAULT_AGENT_CONFIG,
        ...(parsed.agentConfig || {}),
        systemPrompt: resolvedOutboundPrompt,
        inboundGreeting:
          typeof parsed.agentConfig?.inboundGreeting === 'string' &&
          parsed.agentConfig.inboundGreeting.trim()
            ? parsed.agentConfig.inboundGreeting
            : getDefaultInboundGreetingForLanguage(mergedLang),
        inboundPrompt:
          typeof parsed.agentConfig?.inboundPrompt === 'string' &&
          parsed.agentConfig.inboundPrompt.trim()
            ? parsed.agentConfig.inboundPrompt
            : getDefaultInboundPromptForLanguage(mergedLang),
      },
    };
  } catch {
    return {
      spreadsheetUrl: '',
      sheetTab: '',
      agentConfig: DEFAULT_AGENT_CONFIG,
    };
  }
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'whatsapp', label: 'WhatsApp Auto', icon: MessageSquare },
  { id: 'bookings', label: 'Inbound Bookings', icon: PhoneIncoming },
  { id: 'analytics', label: 'Interest Analytics', icon: BarChart3 },
  { id: 'history', label: 'Call History', icon: History },
  { id: 'voice', label: 'Voice & Script', icon: Mic },
  { id: 'sheet', label: 'Sheet Settings', icon: FileSpreadsheet },
];

export default function App() {
  const initialPrefs = useMemo(() => loadPreferences(), []);

  const [activeTab, setActiveTab] = useState<NavTab>('customers');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // User preferences only (NEVER customer records or OAuth tokens)
  const [spreadsheetUrlInput, setSpreadsheetUrlInput] = useState(initialPrefs.spreadsheetUrl);
  const [connectedTab, setConnectedTab] = useState(initialPrefs.sheetTab);
  const [agentConfig, setAgentConfig] = useState<AgentConfig>(initialPrefs.agentConfig);

  // Live Google Sheets state — single source of truth (starts strictly empty)
  const [connectedSpreadsheetId, setConnectedSpreadsheetId] = useState<string | null>(null);
  const [connectedSheetTitle, setConnectedSheetTitle] = useState<string | null>(null);
  const [availableTabs, setAvailableTabs] = useState<string[]>([]);
  const [sheetHeaders, setSheetHeaders] = useState<string[]>([]);
  const [columnMap, setColumnMap] = useState<SheetColumnMap | null>(null);
  const [customers, setCustomers] = useState<SheetCustomer[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  // Google Auth state (persisted across reloads until manual sign-out)
  const [authSession, setAuthSession] = useState<AuthSessionState>(INITIAL_AUTH_SESSION_STATE);
  const googleUserEmail = authSession.email;
  const hasSheetsAccessToken = authSession.hasSheetsToken;
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);

  // Server capabilities & call state
  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(null);
  const [callHistory, setCallHistory] = useState<CallHistoryEntry[]>([]);
  const [isRefreshingHistory, setIsRefreshingHistory] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);
  const [activeCallBanner, setActiveCallBanner] = useState<string | null>(null);

  // Group / bulk calling runner state
  const [bulkRunning, setBulkRunning] = useState(false);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [pendingAuthRequest, setPendingAuthRequest] = useState<OutboundAuthRequest | null>(null);
  const [activeVoiceDemo, setActiveVoiceDemo] = useState<ActiveVoiceDemoSession | null>(null);

  // Live Interested Customers sheet & percentage-based analytics state
  const [interestedRecords, setInterestedRecords] = useState<InterestedCustomerRecord[]>([]);
  const [interestedSheetTab, setInterestedSheetTab] = useState<string>(INTERESTED_SHEET_TAB_NAME);
  const [interestedSheetGid, setInterestedSheetGid] = useState<number | null>(null);
  const [interestedSheetExists, setInterestedSheetExists] = useState(false);
  const [interestedLastSyncedAt, setInterestedLastSyncedAt] = useState<string | null>(null);
  const [isSyncingInterests, setIsSyncingInterests] = useState(false);
  const [interestError, setInterestError] = useState<string | null>(null);

  // Inbound Bookings durable server + Google Sheet "Bookings" tab state
  const [inboundBookings, setInboundBookings] = useState<InboundBookingRecord[]>([]);
  const [totalInboundCalls, setTotalInboundCalls] = useState(0);
  const [confirmedBookingsCount, setConfirmedBookingsCount] = useState(0);
  const [syncedBookingsCount, setSyncedBookingsCount] = useState(0);
  const [pendingBookingSyncCount, setPendingBookingSyncCount] = useState(0);
  const [bookingsSheetTab, setBookingsSheetTab] = useState<string>(BOOKINGS_SHEET_TAB_NAME);
  const [bookingsSheetGid, setBookingsSheetGid] = useState<number | null>(null);
  const [bookingsSheetExists, setBookingsSheetExists] = useState(false);
  const [bookingsLastSyncedAt, setBookingsLastSyncedAt] = useState<string | null>(null);
  const [isSyncingBookings, setIsSyncingBookings] = useState(false);
  const [bookingsError, setBookingsError] = useState<string | null>(null);
  const [isSavingInboundConfig, setIsSavingInboundConfig] = useState(false);
  const [inboundConfigSavedAt, setInboundConfigSavedAt] = useState<string | null>(null);
  const inboundConfigHydratedRef = useRef(false);

  // WhatsApp Auto-Messaging status, templates & logs
  const [whatsappStatus, setWhatsappStatus] = useState<WhatsAppStatusResponse | null>(null);
  const [isLoadingWhatsapp, setIsLoadingWhatsapp] = useState(false);
  const [preselectedWhatsAppPhone, setPreselectedWhatsAppPhone] = useState<string | null>(null);

  // Always derive percentage analytics live from synced sheet rows + live customer list count
  const interestedAnalytics = useMemo<EquipmentInterestAnalytics>(
    () =>
      computeEquipmentInterestAnalytics(interestedRecords, {
        totalCustomersInSheet: customers.length,
      }),
    [interestedRecords, customers.length]
  );

  const customersCountRef = useRef(customers.length);
  customersCountRef.current = customers.length;
  const connectedTabRef = useRef(connectedTab);
  connectedTabRef.current = connectedTab;

  const bulkAbortRef = useRef(false);
  const bulkSessionIdRef = useRef(0);

  // Persist non-sensitive UI preferences (never customer records or tokens)
  useEffect(() => {
    try {
      const payload: SavedPrefs = {
        spreadsheetUrl: spreadsheetUrlInput,
        sheetTab: connectedTab,
        agentConfig,
      };
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [spreadsheetUrlInput, connectedTab, agentConfig]);

  // Load backend health & authenticated user call history
  const fetchCallHistory = useCallback(async () => {
    if (!googleUserEmail) {
      setCallHistory([]);
      return;
    }
    setIsRefreshingHistory(true);
    try {
      const history = await fetchServerCallHistory();
      setCallHistory(history);
    } catch {
      // non-fatal
    } finally {
      setIsRefreshingHistory(false);
    }
  }, [googleUserEmail]);

  const refreshCapabilities = useCallback(async () => {
    try {
      const data = await fetchServerCapabilities();
      if (data && data.exotel) {
        setCapabilities({
          geminiConfigured: Boolean(data.geminiConfigured),
          exotel: data.exotel,
          whatsapp: data.whatsapp,
        });
      }
    } catch {
      // non-fatal
    }
  }, []);

  const handleRefreshWhatsAppStatus = useCallback(async () => {
    if (!googleUserEmail) {
      setWhatsappStatus(null);
      return;
    }
    setIsLoadingWhatsapp(true);
    try {
      const status = await fetchWhatsAppStatus();
      if (status) setWhatsappStatus(status);
    } catch {
      // non-fatal
    } finally {
      setIsLoadingWhatsapp(false);
    }
  }, [googleUserEmail]);

  const applyBookingsResult = useCallback(
    (result: BookingsSheetSyncResult, preserveSheetMeta: boolean = false) => {
      setInboundBookings(result.bookings);
      setTotalInboundCalls(result.totalInboundCalls);
      setConfirmedBookingsCount(result.confirmedBookings);
      setSyncedBookingsCount(result.syncedToSheetCount);
      setPendingBookingSyncCount(result.pendingSyncCount);
      if (!preserveSheetMeta) {
        setBookingsSheetTab(result.sheetTab || BOOKINGS_SHEET_TAB_NAME);
        setBookingsSheetGid(result.sheetGid);
        setBookingsSheetExists(result.sheetExists);
      }
      setBookingsLastSyncedAt(
        new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).format(new Date(result.syncedAt))
      );
    },
    []
  );

  const handleRefreshServerBookings = useCallback(
    async (overrideSpreadsheetId?: string) => {
      if (!googleUserEmail) {
        setInboundBookings([]);
        setTotalInboundCalls(0);
        setConfirmedBookingsCount(0);
        setSyncedBookingsCount(0);
        setPendingBookingSyncCount(0);
        return;
      }
      try {
        const res = await fetchServerBookings(
          overrideSpreadsheetId || connectedSpreadsheetId || undefined
        );
        applyBookingsResult(res, true);
      } catch {
        // non-fatal
      }
    },
    [googleUserEmail, connectedSpreadsheetId, applyBookingsResult]
  );

  const handleSyncBookings = useCallback(
    async (
      overrideSpreadsheetId?: string,
      silent: boolean = false,
      ensureTab: boolean = false
    ) => {
      const targetId = overrideSpreadsheetId || connectedSpreadsheetId;
      if (!targetId) {
        await handleRefreshServerBookings();
        return;
      }
      if (silent && !getCachedSheetsAccessToken()) {
        await handleRefreshServerBookings(targetId);
        return;
      }

      if (!silent) {
        setIsSyncingBookings(true);
        setBookingsError(null);
      }
      try {
        const res = await syncBookingsSheet(targetId, {
          ensureTab,
          interactiveAuthFallback: !silent,
        });
        applyBookingsResult(res, false);
        if (!silent) setBookingsError(null);
      } catch (err) {
        if (!silent) {
          setBookingsError(
            formatAuthErrorMessage(err, 'Unable to sync Inbound Bookings Google Sheet.')
          );
        }
      } finally {
        if (!silent) setIsSyncingBookings(false);
      }
    },
    [connectedSpreadsheetId, applyBookingsResult, handleRefreshServerBookings]
  );

  useEffect(() => {
    void refreshCapabilities();
    if (googleUserEmail) {
      void fetchCallHistory();
      void handleRefreshServerBookings();
      void handleRefreshWhatsAppStatus();
      if (!inboundConfigHydratedRef.current) {
        inboundConfigHydratedRef.current = true;
        void fetchInboundServerConfig().then((srvCfg) => {
          if (!srvCfg) return;
          setAgentConfig((prev) => ({
            ...prev,
            inboundGreeting: srvCfg.inboundGreeting || prev.inboundGreeting,
            inboundPrompt: srvCfg.inboundPrompt || prev.inboundPrompt,
          }));
        });
      }
    } else {
      setCallHistory([]);
      setWhatsappStatus(null);
      inboundConfigHydratedRef.current = false;
    }
  }, [
    googleUserEmail,
    hasSheetsAccessToken,
    refreshCapabilities,
    fetchCallHistory,
    handleRefreshServerBookings,
    handleRefreshWhatsAppStatus,
  ]);

  // Auto-sync editable Inbound Greeting & Booking Instructions to server for direct ExoPhone calls
  useEffect(() => {
    if (!googleUserEmail || !inboundConfigHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      setIsSavingInboundConfig(true);
      void saveInboundServerConfig({
        language: agentConfig.language,
        voiceName: agentConfig.voiceName,
        inboundGreeting: agentConfig.inboundGreeting,
        inboundPrompt: agentConfig.inboundPrompt,
      })
        .then(() => {
          setInboundConfigSavedAt(
            new Intl.DateTimeFormat('en-IN', {
              timeZone: 'Asia/Kolkata',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            }).format(new Date())
          );
        })
        .catch(() => {
          // non-fatal
        })
        .finally(() => {
          setIsSavingInboundConfig(false);
        });
    }, 650);

    return () => window.clearTimeout(timer);
  }, [
    googleUserEmail,
    agentConfig.language,
    agentConfig.voiceName,
    agentConfig.inboundGreeting,
    agentConfig.inboundPrompt,
  ]);

  // Persistent Google Account OAuth listener (stays signed in until manual logout)
  useEffect(() => {
    const unsubscribe = initGoogleSheetsAuth((session) => {
      setAuthSession(session);
    });
    return () => unsubscribe();
  }, []);

  const handleUpdateAgentConfig = useCallback((partial: Partial<AgentConfig>) => {
    setAgentConfig((prev) => ({ ...prev, ...partial }));
  }, []);

  const applyInterestedSheetResult = useCallback((result: InterestedSheetSyncResult) => {
    setInterestedRecords(result.records);
    setInterestedSheetTab(result.sheetTab || INTERESTED_SHEET_TAB_NAME);
    setInterestedSheetGid(result.sheetGid);
    setInterestedSheetExists(result.sheetExists);
    setInterestedLastSyncedAt(
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }).format(new Date(result.syncedAt))
    );
  }, []);

  const handleSyncInterestedSheet = useCallback(
    async (
      overrideSpreadsheetId?: string,
      overrideCustomerCount?: number,
      silent: boolean = false,
      options?: { primarySheetTab?: string; analyzePastCalls?: boolean }
    ) => {
      const targetId = overrideSpreadsheetId || connectedSpreadsheetId;
      if (!targetId) return;
      if (silent && !getCachedSheetsAccessToken()) return;

      if (!silent) {
        setIsSyncingInterests(true);
        setInterestError(null);
      }
      try {
        const res = await syncInterestedCustomersSheet(targetId, {
          primarySheetTab: options?.primarySheetTab ?? (connectedTabRef.current || undefined),
          totalCustomersInSheet:
            typeof overrideCustomerCount === 'number'
              ? overrideCustomerCount
              : customersCountRef.current,
          analyzePastCalls: Boolean(options?.analyzePastCalls),
          interactiveAuthFallback: !silent,
        });
        applyInterestedSheetResult(res);
        if (!silent) setInterestError(null);
      } catch (err) {
        if (!silent) {
          setInterestError(
            formatAuthErrorMessage(err, 'Unable to sync Interested Customers analytics.')
          );
        }
      } finally {
        if (!silent) setIsSyncingInterests(false);
      }
    },
    [connectedSpreadsheetId, applyInterestedSheetResult]
  );

  const handleEnsureInterestedSheet = useCallback(async () => {
    if (!connectedSpreadsheetId) return;
    setIsSyncingInterests(true);
    setInterestError(null);
    try {
      const res = await ensureInterestedCustomersSheet(connectedSpreadsheetId, {
        primarySheetTab: connectedTabRef.current || undefined,
        totalCustomersInSheet: customersCountRef.current,
        interactiveAuthFallback: true,
      });
      applyInterestedSheetResult(res.interestedSheet);
      void fetchCallHistory();
    } catch (err) {
      setInterestError(
        formatAuthErrorMessage(err, 'Unable to initialize Interested Customers sheet.')
      );
    } finally {
      setIsSyncingInterests(false);
    }
  }, [connectedSpreadsheetId, applyInterestedSheetResult, fetchCallHistory]);

  const handleSyncSheet = useCallback(
    async (overrideTab?: string, silent: boolean = false) => {
      const signedInEmail = googleUserEmail || getSignedInUserEmail();
      if (!signedInEmail) {
        if (!silent) {
          setSheetError('Sign in with Google first to sync your Google Sheet.');
        }
        return;
      }

      if (silent && !getCachedSheetsAccessToken()) {
        return;
      }

      const id = extractSpreadsheetId(spreadsheetUrlInput);
      if (!id) {
        if (!silent) {
          setSheetError(
            'Enter a valid Google Sheets URL (e.g. https://docs.google.com/spreadsheets/d/...) or Spreadsheet ID.'
          );
        }
        return;
      }

      if (!silent) {
        setIsSyncing(true);
        setSheetError(null);
      }

      try {
        const result = await syncConnectedSheet(
          id,
          overrideTab !== undefined ? overrideTab : connectedTab || undefined,
          { interactiveAuthFallback: !silent }
        );
        setConnectedSpreadsheetId(result.spreadsheetId);
        setConnectedSheetTitle(result.spreadsheetTitle);
        setConnectedTab(result.sheetTab);
        connectedTabRef.current = result.sheetTab;
        setAvailableTabs(result.tabs);
        setSheetHeaders(result.headers);
        setColumnMap(result.columnMap);
        setCustomers(result.customers);
        customersCountRef.current = result.customers.length;
        setLastSyncedAt(
          new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
          }).format(new Date(result.syncedAt))
        );
        if (!silent) setSheetError(null);
        // Keep Interested Customers analytics and Inbound Bookings synced automatically alongside primary sheet
        void handleSyncInterestedSheet(result.spreadsheetId, result.customers.length, true, {
          primarySheetTab: result.sheetTab,
        });
        void handleSyncBookings(result.spreadsheetId, true, false);
      } catch (err) {
        if (!silent) {
          setSheetError(formatAuthErrorMessage(err, 'Unable to sync Google Sheet.'));
        }
      } finally {
        if (!silent) setIsSyncing(false);
      }
    },
    [
      googleUserEmail,
      spreadsheetUrlInput,
      connectedTab,
      handleSyncInterestedSheet,
      handleSyncBookings,
    ]
  );

  // Real-time SSE listener: updates Interest Analytics, Inbound Bookings & Call History immediately
  useEffect(() => {
    if (!googleUserEmail) return;
    let disposed = false;
    let cleanup: (() => void) | null = null;

    void openRealtimeEventStream((event) => {
      if (disposed) return;
      if (event.type === 'whatsapp_updated') {
        void handleRefreshWhatsAppStatus();
        return;
      }
      if (event.type === 'call_finalized') {
        void handleRefreshWhatsAppStatus();
      }
      void fetchCallHistory();
      const targetSheetId = event.spreadsheetId || connectedSpreadsheetId;

      const isInboundEvent =
        event.type === 'inbound_call_started' ||
        event.type === 'booking_saved' ||
        event.type === 'bookings_updated' ||
        (event.type === 'call_finalized' && event.callDirection === 'inbound');

      if (isInboundEvent) {
        if (targetSheetId && getCachedSheetsAccessToken()) {
          void handleSyncBookings(targetSheetId, true, false);
        } else {
          void handleRefreshServerBookings(targetSheetId || undefined);
        }
        return;
      }

      if (!getCachedSheetsAccessToken()) return;

      if (event.type === 'call_finalized' && event.callSid && event.interested && !event.interestedSheetSynced) {
        void recordCallInterestToSheet(event.callSid, {
          totalCustomersInSheet: customersCountRef.current,
        })
          .then((res) => {
            if (!disposed) {
              applyInterestedSheetResult(res.interestedSheet);
            }
          })
          .catch(() => {
            if (!disposed && targetSheetId) {
              void handleSyncInterestedSheet(targetSheetId, customersCountRef.current, true);
            }
          });
      } else if (targetSheetId) {
        void handleSyncInterestedSheet(targetSheetId, customersCountRef.current, true);
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        cleanup = fn;
      }
    });

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [
    googleUserEmail,
    hasSheetsAccessToken,
    connectedSpreadsheetId,
    fetchCallHistory,
    applyInterestedSheetResult,
    handleSyncInterestedSheet,
    handleSyncBookings,
    handleRefreshServerBookings,
    handleRefreshWhatsAppStatus,
  ]);

  // Automatic periodic sync while a sheet is connected (paused during active bulk batches)
  useEffect(() => {
    if (
      !connectedSpreadsheetId ||
      !googleUserEmail ||
      !hasSheetsAccessToken ||
      bulkRunning ||
      agentConfig.autoSyncIntervalSeconds <= 0
    ) {
      return;
    }

    const intervalMs = agentConfig.autoSyncIntervalSeconds * 1000;
    const timer = window.setInterval(() => {
      void handleSyncSheet(undefined, true);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    connectedSpreadsheetId,
    googleUserEmail,
    hasSheetsAccessToken,
    bulkRunning,
    agentConfig.autoSyncIntervalSeconds,
    handleSyncSheet,
  ]);

  // Auto-load saved worksheet tabs & records automatically once in-memory Sheets token is ready
  useEffect(() => {
    if (!googleUserEmail || !hasSheetsAccessToken) return;
    const extracted = extractSpreadsheetId(spreadsheetUrlInput);
    if (!extracted || extracted === connectedSpreadsheetId) return;

    const timer = window.setTimeout(() => {
      void handleSyncSheet(connectedTab || '', false);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [
    spreadsheetUrlInput,
    connectedTab,
    googleUserEmail,
    hasSheetsAccessToken,
    connectedSpreadsheetId,
    handleSyncSheet,
  ]);

  const handleGoogleSignIn = async () => {
    setIsGoogleSigningIn(true);
    setSheetError(null);
    try {
      await signInWithGoogleSheets({ forceAccountSelection: !googleUserEmail });
      const extracted = extractSpreadsheetId(spreadsheetUrlInput);
      // If the spreadsheet was already linked (e.g. token renewal), refresh immediately;
      // otherwise the auto-load effect will sync automatically once session state updates.
      if (extracted && extracted === connectedSpreadsheetId) {
        await handleSyncSheet(undefined, false);
      }
    } catch (err) {
      setSheetError(formatAuthErrorMessage(err, 'Google Sign-In failed.'));
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const handleDisconnectSheet = useCallback(() => {
    bulkAbortRef.current = true;
    bulkSessionIdRef.current += 1;
    setBulkRunning(false);
    setCooldownRemaining(0);
    setActiveCallBanner(null);
    setConnectedSpreadsheetId(null);
    setConnectedSheetTitle(null);
    setAvailableTabs([]);
    setSheetHeaders([]);
    setColumnMap(null);
    setCustomers([]);
    setLastSyncedAt(null);
    setSheetError(null);
    setCallError(null);
    setInterestedRecords([]);
    setInterestedSheetTab(INTERESTED_SHEET_TAB_NAME);
    setInterestedSheetGid(null);
    setInterestedSheetExists(false);
    setInterestedLastSyncedAt(null);
    setInterestError(null);
    setBookingsSheetGid(null);
    setBookingsSheetExists(false);
    setBookingsError(null);
  }, []);

  const handleGoogleSignOut = async () => {
    await signOutGoogleSheets();
    setCallHistory([]);
    setInboundBookings([]);
    setTotalInboundCalls(0);
    setConfirmedBookingsCount(0);
    setSyncedBookingsCount(0);
    setPendingBookingSyncCount(0);
    setBookingsLastSyncedAt(null);
    setInboundConfigSavedAt(null);
    inboundConfigHydratedRef.current = false;
    handleDisconnectSheet();
  };

  // Executes a single verified outbound call -> polls live status -> writes result back to Google Sheet -> refreshes dashboard
  const executeSingleVerifiedCall = useCallback(
    async (
      customer: SheetCustomer,
      allowRetry: boolean,
      options?: {
        suppressBanner?: boolean;
        suppressAutoSync?: boolean;
        suppressErrorBanner?: boolean;
      }
    ): Promise<{ ok: boolean; status?: SheetCustomer['status']; error?: string }> => {
      const suppressBanner = Boolean(options?.suppressBanner);
      const suppressAutoSync = Boolean(options?.suppressAutoSync);
      const suppressErrorBanner = Boolean(options?.suppressErrorBanner);

      if (!connectedSpreadsheetId || !connectedTab) {
        const msg = 'Connect a Google Sheet before initiating calls.';
        if (!suppressErrorBanner) setCallError(msg);
        return { ok: false, error: msg };
      }

      if (!suppressErrorBanner) setCallError(null);
      if (!suppressBanner) {
        setActiveCallBanner(
          `Verifying Row #${customer.rowNumber} (${customer.name || customer.normalizedPhone}) against live Google Sheet...`
        );
      }

      try {
        const dialRes = await triggerVerifiedOutboundCall({
          spreadsheetId: connectedSpreadsheetId,
          sheetTab: connectedTab,
          rowNumber: customer.rowNumber,
          expectedPhone: customer.normalizedPhone,
          language: agentConfig.language,
          voiceName: agentConfig.voiceName,
          systemPrompt: agentConfig.systemPrompt,
          allowRetry,
          respectDndColumn: agentConfig.respectDndColumn,
        });

        const callSid = dialRes.callSid;
        // Mark row as Calling only after Exotel actually accepted the outbound call
        setCustomers((prev) =>
          prev.map((c) => (c.rowNumber === customer.rowNumber ? { ...c, status: 'Calling' } : c))
        );
        setCallHistory((prev) => [
          dialRes.historyEntry,
          ...prev.filter((h) => h.callSid !== callSid),
        ]);
        if (!suppressBanner) {
          setActiveCallBanner(
            `Calling ${customer.name || customer.normalizedPhone} via Exotel (${agentConfig.language})...`
          );
        }

        // Poll server until Exotel reports terminal outcome
        const startedPollAt = Date.now();
        let finalEntry: CallHistoryEntry = dialRes.historyEntry;

        while (!bulkAbortRef.current && Date.now() - startedPollAt < 4 * 60 * 1000) {
          await new Promise((resolve) => window.setTimeout(resolve, 2500));
          const pollData = await pollServerCallStatus(callSid);
          if (!pollData) continue;
          if (pollData.historyEntry) {
            finalEntry = pollData.historyEntry;
            setCallHistory((prev) => [
              finalEntry,
              ...prev.filter((h) => h.callSid !== callSid),
            ]);
          }
          if (pollData.terminal) {
            break;
          }
          if (!suppressBanner) {
            setActiveCallBanner(
              `Live call: ${customer.name || customer.normalizedPhone} · ${finalEntry.status}${
                pollData.streamConnected ? ' · AI Voice active' : ''
              }`
            );
          }
        }

        // Reflect terminal status in UI immediately even before final sheet sync
        setCustomers((prev) =>
          prev.map((c) =>
            c.rowNumber === customer.rowNumber ? { ...c, status: finalEntry.status } : c
          )
        );

        // Write final status, summary, duration, and timestamp back to Google Sheet
        if (!suppressBanner) {
          setActiveCallBanner(
            `Updating Google Sheet Row #${customer.rowNumber} to "${finalEntry.status}"...`
          );
        }
        try {
          await updateSheetCallStatus({
            spreadsheetId: connectedSpreadsheetId,
            sheetTab: connectedTab,
            rowNumber: customer.rowNumber,
            status: finalEntry.status,
            summary: finalEntry.summary,
            durationSeconds: finalEntry.durationSeconds,
            lastCalled: finalEntry.endedAt || finalEntry.startedAt,
            callSid,
          });
          setCallHistory((prev) =>
            prev.map((h) => (h.callSid === callSid ? { ...h, sheetSynced: true } : h))
          );
        } catch (writeErr) {
          const msg = `Call finished (${finalEntry.status}), but updating Google Sheet failed: ${
            writeErr instanceof Error ? writeErr.message : 'Unknown error'
          }`;
          if (!suppressErrorBanner) setCallError(msg);
        }

        // Always ensure completed call interests are analyzed, written to Interested Customers sheet, and synced live
        const shouldRecordInterest =
          !finalEntry.interestedSheetSynced &&
          (finalEntry.status === 'Completed' ||
            finalEntry.transcript.length > 0 ||
            Boolean(finalEntry.interestAnalysis?.interested));

        if (shouldRecordInterest) {
          try {
            const interestRes = await recordCallInterestToSheet(callSid, {
              totalCustomersInSheet: customersCountRef.current,
            });
            setCallHistory((prev) => [
              interestRes.historyEntry,
              ...prev.filter((h) => h.callSid !== callSid),
            ]);
            applyInterestedSheetResult(interestRes.interestedSheet);
            setInterestError(null);
          } catch (interestErr) {
            if (!suppressErrorBanner) {
              setInterestError(
                formatAuthErrorMessage(
                  interestErr,
                  'Could not update Interested Customers sheet after call.'
                )
              );
            }
            void handleSyncInterestedSheet(connectedSpreadsheetId, customersCountRef.current, true);
          }
        } else {
          void handleSyncInterestedSheet(connectedSpreadsheetId, customersCountRef.current, true);
        }

        if (!suppressAutoSync) {
          await handleSyncSheet(undefined, true);
        }
        if (!suppressBanner) setActiveCallBanner(null);
        return { ok: true, status: finalEntry.status };
      } catch (err) {
        const typedErr = err as Error & { historyEntry?: CallHistoryEntry };
        if (typedErr.historyEntry) {
          setCallHistory((prev) => [
            typedErr.historyEntry!,
            ...prev.filter((h) => h.callSid !== typedErr.historyEntry!.callSid),
          ]);
        }
        const msg = typedErr.message || 'Outbound call failed.';
        if (!suppressErrorBanner) setCallError(msg);
        if (!suppressBanner) setActiveCallBanner(null);
        if (!suppressAutoSync) {
          await handleSyncSheet(undefined, true);
        }
        return { ok: false, error: msg };
      }
    },
    [
      connectedSpreadsheetId,
      connectedTab,
      agentConfig.language,
      agentConfig.voiceName,
      agentConfig.systemPrompt,
      agentConfig.respectDndColumn,
      customers.length,
      applyInterestedSheetResult,
      handleSyncInterestedSheet,
      handleSyncSheet,
    ]
  );

  // Imperative group calling runner supporting Simultaneous (At Once) and Sequential (With Gap) modes
  const runGroupCallingBatch = useCallback(
    async (
      targetCustomers: SheetCustomer[],
      options: {
        groupLabel: string;
        dispatchMode: BulkDispatchMode;
        includePreviouslyCalled: boolean;
      }
    ) => {
      if (targetCustomers.length === 0) return;

      const sessionId = bulkSessionIdRef.current + 1;
      bulkSessionIdRef.current = sessionId;
      bulkAbortRef.current = false;
      setBulkRunning(true);
      setCallError(null);
      setCooldownRemaining(0);

      const isActive = () => !bulkAbortRef.current && bulkSessionIdRef.current === sessionId;
      const total = targetCustomers.length;
      const batchErrors: string[] = [];

      try {
        if (options.dispatchMode === 'simultaneous') {
          const MAX_CONCURRENT = Math.min(5, total);
          let nextIndex = 0;
          let inProgress = 0;
          let completed = 0;
          let failed = 0;

          const updateBatchBanner = () => {
            if (!isActive()) return;
            const remaining = Math.max(0, total - completed - failed - inProgress);
            setActiveCallBanner(
              `Calling ${options.groupLabel} (At Once): ${inProgress} live · ${completed} done${
                failed > 0 ? ` · ${failed} failed` : ''
              }${remaining > 0 ? ` · ${remaining} queued` : ''}`
            );
          };

          updateBatchBanner();

          const worker = async (workerIdx: number) => {
            // Stagger simultaneous launches slightly so Exotel & Sheets API rate limits stay smooth
            if (workerIdx > 0) {
              await new Promise((resolve) => window.setTimeout(resolve, workerIdx * 350));
            }
            while (isActive()) {
              const currentIdx = nextIndex;
              if (currentIdx >= total) break;
              nextIndex += 1;

              const customer = targetCustomers[currentIdx];
              const allowRetry = options.includePreviouslyCalled || customer.status !== 'Pending';
              inProgress += 1;
              updateBatchBanner();

              const result = await executeSingleVerifiedCall(customer, allowRetry, {
                suppressBanner: true,
                suppressAutoSync: true,
                suppressErrorBanner: true,
              });

              inProgress = Math.max(0, inProgress - 1);
              if (result.ok) {
                completed += 1;
              } else {
                failed += 1;
                batchErrors.push(
                  `Row #${customer.rowNumber} (${customer.name || customer.normalizedPhone}): ${
                    result.error || 'Failed'
                  }`
                );
              }
              updateBatchBanner();
            }
          };

          await Promise.all(
            Array.from({ length: MAX_CONCURRENT }, (_, idx) => worker(idx))
          );
        } else {
          for (let i = 0; i < total; i += 1) {
            if (!isActive()) break;
            const customer = targetCustomers[i];
            const allowRetry = options.includePreviouslyCalled || customer.status !== 'Pending';
            setActiveCallBanner(
              `Calling ${options.groupLabel} (${i + 1} of ${total}): ${
                customer.name || customer.normalizedPhone
              }...`
            );

            const result = await executeSingleVerifiedCall(customer, allowRetry, {
              suppressBanner: true,
              suppressAutoSync: true,
              suppressErrorBanner: true,
            });

            if (!result.ok) {
              batchErrors.push(
                `Row #${customer.rowNumber} (${customer.name || customer.normalizedPhone}): ${
                  result.error || 'Failed'
                }`
              );
            }

            if (!isActive()) break;

            if (i < total - 1 && agentConfig.gapSeconds > 0) {
              setActiveCallBanner(
                `Calling ${options.groupLabel}: ${i + 1} of ${total} finished · Waiting ${agentConfig.gapSeconds}s before next call...`
              );
              for (let sec = agentConfig.gapSeconds; sec > 0; sec -= 1) {
                if (!isActive()) break;
                setCooldownRemaining(sec);
                await new Promise((resolve) => window.setTimeout(resolve, 1000));
              }
              setCooldownRemaining(0);
            }
          }
        }
      } finally {
        if (bulkSessionIdRef.current === sessionId) {
          setBulkRunning(false);
          setCooldownRemaining(0);
          setActiveCallBanner(null);
          if (batchErrors.length > 0) {
            const preview = batchErrors.slice(0, 3).join(' | ');
            const extra = batchErrors.length > 3 ? ` (+${batchErrors.length - 3} more)` : '';
            setCallError(
              `${batchErrors.length} of ${total} calls in "${options.groupLabel}" failed: ${preview}${extra}`
            );
          }
          await handleSyncSheet(undefined, true);
        }
      }
    },
    [agentConfig.gapSeconds, executeSingleVerifiedCall, handleSyncSheet]
  );

  const startVerifiedVoiceDemo = useCallback(
    async (customer: SheetCustomer, allowRetry: boolean) => {
      if (!connectedSpreadsheetId || !connectedTab || !connectedSheetTitle) {
        setCallError('Connect a Google Sheet before starting a live voice demo.');
        return;
      }
      setCallError(null);
      try {
        const res = await triggerVerifiedVoiceDemoCall({
          spreadsheetId: connectedSpreadsheetId,
          sheetTab: connectedTab,
          rowNumber: customer.rowNumber,
          expectedPhone: customer.normalizedPhone,
          language: agentConfig.language,
          voiceName: agentConfig.voiceName,
          systemPrompt: agentConfig.systemPrompt,
          allowRetry,
          respectDndColumn: agentConfig.respectDndColumn,
        });
        setCustomers((prev) =>
          prev.map((c) => (c.rowNumber === customer.rowNumber ? { ...c, status: 'Calling' } : c))
        );
        setCallHistory((prev) => [
          res.historyEntry,
          ...prev.filter((h) => h.callSid !== res.callSid),
        ]);
        setActiveVoiceDemo({
          callSid: res.callSid,
          ticket: res.ticket,
          callDirection: 'outbound',
          customer,
          sheetTitle: connectedSheetTitle,
          sheetTab: connectedTab,
          language: agentConfig.language,
          voiceName: agentConfig.voiceName,
          initialEntry: res.historyEntry,
        });
      } catch (err) {
        await handleSyncSheet(undefined, true);
        throw err;
      }
    },
    [
      connectedSpreadsheetId,
      connectedTab,
      connectedSheetTitle,
      agentConfig.language,
      agentConfig.voiceName,
      agentConfig.systemPrompt,
      agentConfig.respectDndColumn,
      handleSyncSheet,
    ]
  );

  const startInboundBookingDemo = useCallback(
    async (callerPhone: string = '+919820012345') => {
      setBookingsError(null);
      setCallError(null);
      try {
        const res = await triggerInboundBookingDemoCall({
          callerPhone,
          callerName: 'Inbound Caller',
          language: agentConfig.language,
          voiceName: agentConfig.voiceName,
          inboundGreeting: agentConfig.inboundGreeting,
          inboundPrompt: agentConfig.inboundPrompt,
          spreadsheetId: connectedSpreadsheetId || undefined,
        });
        setCallHistory((prev) => [
          res.historyEntry,
          ...prev.filter((h) => h.callSid !== res.callSid),
        ]);
        setActiveVoiceDemo({
          callSid: res.callSid,
          ticket: res.ticket,
          callDirection: 'inbound',
          customer: null,
          callerName: res.historyEntry.customerName,
          callerPhone: res.historyEntry.phone,
          sheetTitle: connectedSheetTitle || '',
          sheetTab: bookingsSheetTab || BOOKINGS_SHEET_TAB_NAME,
          language: agentConfig.language,
          voiceName: agentConfig.voiceName,
          initialEntry: res.historyEntry,
        });
      } catch (err) {
        const msg = formatAuthErrorMessage(err, 'Unable to start Inbound Booking Demo.');
        setBookingsError(msg);
        setCallError(msg);
      }
    },
    [
      agentConfig.language,
      agentConfig.voiceName,
      agentConfig.inboundGreeting,
      agentConfig.inboundPrompt,
      connectedSpreadsheetId,
      connectedSheetTitle,
      bookingsSheetTab,
    ]
  );

  const handleVoiceDemoFinished = useCallback(
    async (finalEntry: CallHistoryEntry, customer: SheetCustomer | null) => {
      setActiveVoiceDemo(null);
      setCallHistory((prev) => [
        finalEntry,
        ...prev.filter((h) => h.callSid !== finalEntry.callSid),
      ]);

      if (finalEntry.callDirection === 'inbound' || !customer) {
        void fetchCallHistory();
        if (connectedSpreadsheetId && getCachedSheetsAccessToken()) {
          await handleSyncBookings(connectedSpreadsheetId, true, false);
        } else {
          await handleRefreshServerBookings(connectedSpreadsheetId || undefined);
        }
        return;
      }

      if (connectedSpreadsheetId && connectedTab) {
        setActiveCallBanner(
          `Updating Google Sheet Row #${customer.rowNumber} to "${finalEntry.status}"...`
        );
        try {
          await updateSheetCallStatus({
            spreadsheetId: connectedSpreadsheetId,
            sheetTab: connectedTab,
            rowNumber: customer.rowNumber,
            status: finalEntry.status,
            summary: finalEntry.summary,
            durationSeconds: finalEntry.durationSeconds,
            lastCalled: finalEntry.endedAt || finalEntry.startedAt,
            callSid: finalEntry.callSid,
          });
          setCallHistory((prev) =>
            prev.map((h) =>
              h.callSid === finalEntry.callSid ? { ...h, sheetSynced: true } : h
            )
          );
        } catch (writeErr) {
          setCallError(
            `Live voice demo finished (${finalEntry.status}), but updating Google Sheet failed: ${
              writeErr instanceof Error ? writeErr.message : 'Unknown error'
            }`
          );
        }
        // Always ensure live voice demo interests are analyzed, written to Interested Customers sheet, and synced live
        const shouldRecordDemoInterest =
          !finalEntry.interestedSheetSynced &&
          (finalEntry.status === 'Completed' ||
            finalEntry.transcript.length > 0 ||
            Boolean(finalEntry.interestAnalysis?.interested));

        if (shouldRecordDemoInterest) {
          try {
            const interestRes = await recordCallInterestToSheet(finalEntry.callSid, {
              totalCustomersInSheet: customersCountRef.current,
            });
            setCallHistory((prev) => [
              interestRes.historyEntry,
              ...prev.filter((h) => h.callSid !== finalEntry.callSid),
            ]);
            applyInterestedSheetResult(interestRes.interestedSheet);
            setInterestError(null);
          } catch (interestErr) {
            setInterestError(
              formatAuthErrorMessage(
                interestErr,
                'Could not update Interested Customers sheet after voice demo.'
              )
            );
            void handleSyncInterestedSheet(connectedSpreadsheetId, customersCountRef.current, true);
          }
        } else {
          void handleSyncInterestedSheet(connectedSpreadsheetId, customersCountRef.current, true);
        }

        await handleSyncSheet(undefined, true);
        setActiveCallBanner(null);
      }
    },
    [
      connectedSpreadsheetId,
      connectedTab,
      fetchCallHistory,
      applyInterestedSheetResult,
      handleSyncInterestedSheet,
      handleSyncBookings,
      handleRefreshServerBookings,
      handleSyncSheet,
    ]
  );

  const handleResetStuckStatus = useCallback(
    async (customer: SheetCustomer) => {
      if (!connectedSpreadsheetId || !connectedTab) return;
      setCallError(null);
      setCustomers((prev) =>
        prev.map((c) => (c.rowNumber === customer.rowNumber ? { ...c, status: 'Pending' } : c))
      );
      try {
        await updateSheetCallStatus(
          {
            spreadsheetId: connectedSpreadsheetId,
            sheetTab: connectedTab,
            rowNumber: customer.rowNumber,
            status: 'Pending',
          },
          { interactiveAuthFallback: true }
        );
        setActiveCallBanner(null);
        await handleSyncSheet(undefined, true);
      } catch (err) {
        setCallError(
          `Could not reset Row #${customer.rowNumber}: ${
            err instanceof Error ? err.message : 'Unknown error'
          }`
        );
        await handleSyncSheet(undefined, true);
      }
    },
    [connectedSpreadsheetId, connectedTab, handleSyncSheet]
  );

  const handleRequestSingleCall = (
    customer: SheetCustomer,
    isRetry: boolean,
    defaultChannel: CallDeliveryChannel
  ) => {
    if (!connectedSheetTitle || !connectedTab) return;
    setPendingAuthRequest({
      mode: isRetry ? 'retry' : 'single',
      defaultChannel,
      exotelConfigured: Boolean(capabilities?.exotel.configured),
      geminiConfigured: Boolean(capabilities?.geminiConfigured),
      customers: [customer],
      sheetTitle: connectedSheetTitle,
      sheetTab: connectedTab,
      language: agentConfig.language,
      voiceName: agentConfig.voiceName,
      onConfirm: async (selectedChannel) => {
        bulkAbortRef.current = false;
        if (selectedChannel === 'voice-demo') {
          await startVerifiedVoiceDemo(customer, isRetry);
        } else {
          await executeSingleVerifiedCall(customer, isRetry);
        }
      },
    });
  };

  const handleRequestBulkCalling = (
    eligibleCustomers: SheetCustomer[],
    options: GroupCallStartOptions
  ) => {
    if (!connectedSheetTitle || !connectedTab || eligibleCustomers.length === 0) return;
    setPendingAuthRequest({
      mode: 'bulk',
      defaultChannel: 'phone',
      defaultBulkMode: 'simultaneous',
      groupLabel: options.groupLabel,
      includePreviouslyCalled: options.includePreviouslyCalled,
      exotelConfigured: Boolean(capabilities?.exotel.configured),
      geminiConfigured: Boolean(capabilities?.geminiConfigured),
      customers: eligibleCustomers,
      sheetTitle: connectedSheetTitle,
      sheetTab: connectedTab,
      language: agentConfig.language,
      voiceName: agentConfig.voiceName,
      onConfirm: async (_channel, selectedBulkMode) => {
        // Ensure a fresh Google Sheets OAuth token ONCE inside the click gesture before
        // launching simultaneous workers so parallel calls never collide on auth popups.
        const token = await ensureSheetsAccessToken({ interactive: true });
        if (!token) {
          throw new Error('Google Sheets authorization is required before calling members.');
        }
        void runGroupCallingBatch(eligibleCustomers, {
          groupLabel: options.groupLabel,
          dispatchMode: selectedBulkMode ?? 'simultaneous',
          includePreviouslyCalled: options.includePreviouslyCalled,
        });
      },
    });
  };

  const handleStopBulkCalling = () => {
    bulkAbortRef.current = true;
    bulkSessionIdRef.current += 1;
    setBulkRunning(false);
    setCooldownRemaining(0);
    setActiveCallBanner(null);
  };

  const currentNavLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Customers';

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#18181B] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-zinc-200 bg-white">
        <div className="flex h-14 items-center px-5 border-b border-zinc-200">
          <span className="font-display text-base font-bold tracking-tight text-zinc-900 whitespace-nowrap">
            VaaniDial
          </span>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const badgeCount =
              item.id === 'customers'
                ? customers.length
                : item.id === 'whatsapp'
                  ? whatsappStatus?.stats.totalSent ?? 0
                  : item.id === 'bookings'
                    ? inboundBookings.length
                    : item.id === 'analytics'
                      ? interestedAnalytics.uniqueInterestedCustomers
                      : item.id === 'history'
                        ? callHistory.length
                        : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-zinc-100 text-zinc-900'
                    : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-zinc-900' : 'text-zinc-500'}`} />
                  <span>{item.label}</span>
                </span>
                {badgeCount !== null && badgeCount > 0 && (
                  <span className="font-mono text-xs text-zinc-500 tabular-nums">
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-zinc-200 p-4 space-y-3">
          <GoogleSignInButton
            userEmail={googleUserEmail}
            isLoading={isGoogleSigningIn}
            onSignIn={handleGoogleSignIn}
            onSignOut={handleGoogleSignOut}
          />
          <div className="space-y-1 text-[11px] text-zinc-500">
            <div className="flex items-center justify-between">
              <span>Sheet Source</span>
              <span className="font-medium text-zinc-800 truncate max-w-[120px]">
                {connectedSheetTitle ? 'Connected' : 'Not linked'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Telephony</span>
              <span
                className={
                  capabilities?.exotel.configured
                    ? 'font-medium text-emerald-700'
                    : 'font-medium text-red-700'
                }
              >
                {capabilities?.exotel.configured ? 'Exotel Ready' : 'Not Configured'}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-zinc-950/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex w-64 max-w-[80vw] flex-col bg-white border-r border-zinc-200">
            <div className="flex h-14 items-center justify-between px-4 border-b border-zinc-200">
              <span className="font-display text-base font-bold tracking-tight text-zinc-900">
                VaaniDial
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-md p-2 text-zinc-500 hover:bg-zinc-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav aria-label="Mobile navigation" className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-zinc-100 text-zinc-900'
                        : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-zinc-200 p-4">
              <GoogleSignInButton
                userEmail={googleUserEmail}
                isLoading={isGoogleSigningIn}
                onSignIn={handleGoogleSignIn}
                onSignOut={handleGoogleSignOut}
              />
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left + 1 Primary Action Right */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-zinc-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-md p-2 -ml-2 text-zinc-600 hover:bg-zinc-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline font-medium text-zinc-500 whitespace-nowrap">
                VaaniDial
              </span>
              <span className="hidden sm:inline text-zinc-300" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-zinc-900 truncate whitespace-nowrap">
                {currentNavLabel}
              </span>
            </div>
          </div>

          <div className="shrink-0">
            {connectedSheetTitle ? (
              <button
                type="button"
                onClick={() => void handleSyncSheet()}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? 'Syncing...' : 'Sync Sheet'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('sheet')}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Connect Sheet
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1280px] w-full mx-auto">
          {activeTab === 'customers' && (
            <CustomersDashboardView
              customers={customers}
              columnMap={columnMap}
              spreadsheetUrlInput={spreadsheetUrlInput}
              connectedSheetTitle={connectedSheetTitle}
              connectedTab={connectedTab}
              availableTabs={availableTabs}
              lastSyncedAt={lastSyncedAt}
              isGoogleAuthed={Boolean(googleUserEmail)}
              googleUserEmail={googleUserEmail}
              isGoogleSigningIn={isGoogleSigningIn}
              isSyncing={isSyncing}
              sheetError={sheetError}
              callError={callError}
              activeCallBanner={activeCallBanner}
              bulkRunning={bulkRunning}
              cooldownRemaining={cooldownRemaining}
              agentConfig={agentConfig}
              capabilities={capabilities}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
              onChangeSheetUrl={setSpreadsheetUrlInput}
              onChangeTab={setConnectedTab}
              onSyncSheet={(tab) => handleSyncSheet(tab, false)}
              onCallSingleCustomer={handleRequestSingleCall}
              onStartBulkCalling={handleRequestBulkCalling}
              onStopBulkCalling={handleStopBulkCalling}
              onResetStuckStatus={(customer) => void handleResetStuckStatus(customer)}
              onDismissSheetError={() => setSheetError(null)}
              onDismissCallError={() => setCallError(null)}
              interestAnalytics={interestedAnalytics}
              onOpenInterestAnalytics={() => setActiveTab('analytics')}
              inboundSummary={{
                totalInboundCalls,
                confirmedBookings: confirmedBookingsCount,
                pendingSyncCount: pendingBookingSyncCount,
                recentBookings: inboundBookings,
              }}
              onOpenBookings={() => setActiveTab('bookings')}
              onStartInboundDemo={() => void startInboundBookingDemo()}
              onOpenWhatsAppAll={() => {
                setPreselectedWhatsAppPhone(null);
                setActiveTab('whatsapp');
              }}
              onOpenWhatsAppSingle={(customer) => {
                setPreselectedWhatsAppPhone(customer.normalizedPhone || customer.phone);
                setActiveTab('whatsapp');
              }}
            />
          )}

          {activeTab === 'whatsapp' && (
            <WhatsAppView
              customers={customers}
              interestedRecords={interestedRecords}
              callHistory={callHistory}
              connectedSheetTitle={connectedSheetTitle}
              isGoogleAuthed={Boolean(googleUserEmail)}
              defaultLanguage={agentConfig.language}
              whatsappStatus={whatsappStatus}
              isLoadingStatus={isLoadingWhatsapp}
              preselectedPhone={preselectedWhatsAppPhone}
              onClearPreselectedPhone={() => setPreselectedWhatsAppPhone(null)}
              onSaveConfig={async (nextCfg: Partial<WhatsAppAutomationConfig>) => {
                const updated = await saveWhatsAppConfig(nextCfg);
                setWhatsappStatus(updated);
              }}
              onDraftTemplate={(params) => draftWhatsAppTemplate(params)}
              onSendBulk={async (params) => {
                const res = await sendBulkWhatsApp(params);
                setWhatsappStatus(res.snapshot);
                return res;
              }}
              onStopBulk={() => stopBulkWhatsApp()}
              onSendSingle={async (params) => {
                const res = await sendSingleWhatsApp(params);
                setWhatsappStatus(res.snapshot);
                return res;
              }}
              onGoogleSignIn={handleGoogleSignIn}
              onGoToSheetSettings={() => setActiveTab('sheet')}
            />
          )}

          {activeTab === 'bookings' && (
            <BookingsView
              bookings={inboundBookings}
              totalInboundCalls={totalInboundCalls}
              confirmedBookings={confirmedBookingsCount}
              syncedToSheetCount={syncedBookingsCount}
              pendingSyncCount={pendingBookingSyncCount}
              connectedSpreadsheetId={connectedSpreadsheetId}
              connectedSheetTitle={connectedSheetTitle}
              bookingsSheetTab={bookingsSheetTab}
              bookingsSheetGid={bookingsSheetGid}
              bookingsSheetExists={bookingsSheetExists}
              lastSyncedAt={bookingsLastSyncedAt}
              isSyncing={isSyncingBookings}
              isGoogleAuthed={Boolean(googleUserEmail)}
              geminiConfigured={Boolean(capabilities?.geminiConfigured)}
              exotelCallerId={capabilities?.exotel.callerId || ''}
              error={bookingsError}
              onSyncBookings={(ensureTab) =>
                handleSyncBookings(undefined, false, Boolean(ensureTab))
              }
              onStartInboundDemo={() => void startInboundBookingDemo()}
              onDismissError={() => setBookingsError(null)}
            />
          )}

          {activeTab === 'analytics' && (
            <InterestAnalyticsView
              connectedSpreadsheetId={connectedSpreadsheetId}
              connectedSheetTitle={connectedSheetTitle}
              interestedSheetTab={interestedSheetTab}
              interestedSheetGid={interestedSheetGid}
              interestedSheetExists={interestedSheetExists}
              records={interestedRecords}
              analytics={interestedAnalytics}
              lastSyncedAt={interestedLastSyncedAt}
              isSyncing={isSyncingInterests}
              isGoogleAuthed={Boolean(googleUserEmail)}
              error={interestError}
              onRefresh={() =>
                handleSyncInterestedSheet(undefined, customersCountRef.current, false, {
                  analyzePastCalls: true,
                })
              }
              onEnsureSheet={handleEnsureInterestedSheet}
              onGoToCustomers={() => setActiveTab('customers')}
              onDismissError={() => setInterestError(null)}
            />
          )}

          {activeTab === 'history' && (
            <CallHistoryView
              history={callHistory}
              isRefreshing={isRefreshingHistory}
              onRefresh={() => void fetchCallHistory()}
            />
          )}

          {activeTab === 'voice' && (
            <VoiceSettingsView
              config={agentConfig}
              capabilities={capabilities}
              isGoogleAuthed={Boolean(googleUserEmail)}
              customers={customers}
              isSavingInboundConfig={isSavingInboundConfig}
              inboundConfigSavedAt={inboundConfigSavedAt}
              onUpdateConfig={handleUpdateAgentConfig}
              onStartOutboundDemo={(customer) => {
                const isRetry =
                  customer.status !== 'Pending' && customer.status !== 'Calling';
                handleRequestSingleCall(customer, isRetry, 'voice-demo');
              }}
              onStartInboundDemo={(callerPhone) => void startInboundBookingDemo(callerPhone)}
            />
          )}

          {activeTab === 'sheet' && (
            <SheetSettingsView
              spreadsheetUrlInput={spreadsheetUrlInput}
              connectedSheetTitle={connectedSheetTitle}
              connectedTab={connectedTab}
              availableTabs={availableTabs}
              headers={sheetHeaders}
              columnMap={columnMap}
              lastSyncedAt={lastSyncedAt}
              googleUserEmail={googleUserEmail}
              isGoogleSigningIn={isGoogleSigningIn}
              isSyncing={isSyncing}
              sheetError={sheetError}
              agentConfig={agentConfig}
              capabilities={capabilities}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
              onChangeSheetUrl={setSpreadsheetUrlInput}
              onChangeTab={setConnectedTab}
              onSyncSheet={(tab) => handleSyncSheet(tab, false)}
              onDisconnectSheet={handleDisconnectSheet}
              onUpdateConfig={handleUpdateAgentConfig}
            />
          )}
        </main>
      </div>

      <CallAuthModal
        request={pendingAuthRequest}
        onClose={() => setPendingAuthRequest(null)}
      />

      <LiveVoiceDemoModal
        session={activeVoiceDemo}
        onFinished={handleVoiceDemoFinished}
      />
    </div>
  );
}
