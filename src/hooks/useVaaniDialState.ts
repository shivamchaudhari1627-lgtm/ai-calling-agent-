import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgentConfig,
  BookingsSheetSyncResult,
  BulkQueueOrder,
  CallHistoryEntry,
  EmailStatusResponse,
  EquipmentInterestAnalytics,
  InboundBookingRecord,
  InterestedCustomerRecord,
  InterestedSheetSyncResult,
  ServerCapabilities,
  SheetColumnMap,
  SheetCustomer,
  WhatsAppStatusResponse,
  WorkspaceSettings,
} from '../types/calling';
import { buildDefaultWorkspaceSettings } from '../utils/callingWindow';
import { sortCustomersSmartOrder } from '../utils/leadScoring';
import {
  extractSpreadsheetId,
  getDefaultPromptForLanguage,
  isLegacyGenericOutboundPrompt,
} from '../utils/sheetSchema';
import {
  BOOKINGS_SHEET_TAB_NAME,
  DEFAULT_INBOUND_BUSINESS_NAME,
  getDefaultInboundGreetingForLanguage,
  getDefaultInboundPromptForLanguage,
  normalizeInboundUseCaseMode,
  resolveInboundBusinessName,
} from '../utils/inboundBookings';
import {
  computeEquipmentInterestAnalytics,
  INTERESTED_SHEET_TAB_NAME,
} from '../utils/interestAnalytics';
import {
  ensureInterestedCustomersSheet,
  ensureSheetsAccessToken,
  fetchEmailStatus,
  fetchInboundServerConfig,
  fetchServerBookings,
  fetchServerCallHistory,
  fetchServerCapabilities,
  fetchWhatsAppStatus,
  fetchWorkspaceSettings,
  getCachedSheetsAccessToken,
  getSignedInUserEmail,
  initGoogleSheetsAuth,
  openRealtimeEventStream,
  pollServerCallStatus,
  recordCallInterestToSheet,
  saveInboundServerConfig,
  saveWorkspaceSettings,
  signInWithGoogleSheets,
  signOutGoogleSheets,
  syncBookingsSheet,
  syncConnectedSheet,
  syncInterestedCustomersSheet,
  triggerInboundBookingDemoCall,
  triggerVerifiedOutboundCall,
  triggerVerifiedVoiceDemoCall,
  updateSheetCallStatus,
} from '../services/googleSheetsClient';
import {
  formatAuthErrorMessage,
  INITIAL_AUTH_SESSION_STATE,
  type AuthSessionState,
} from '../utils/authSession';
import type {
  BulkDispatchMode,
  CallDeliveryChannel,
  OutboundAuthRequest,
} from '../components/CallAuthModal';
import type { ActiveVoiceDemoSession } from '../components/LiveVoiceDemoModal';
import type { GroupCallStartOptions } from '../components/CustomersDashboardView';
import type { ToastTone } from './useToast';

const PREFS_STORAGE_KEY = 'vaanidial_preferences_v2';

const DEFAULT_AGENT_CONFIG: AgentConfig = {
  language: 'Hinglish',
  voiceName: 'Kore',
  systemPrompt: getDefaultPromptForLanguage('Hinglish'),
  inboundEnabled: true,
  inboundBusinessName: DEFAULT_INBOUND_BUSINESS_NAME,
  inboundUseCase: 'both',
  inboundCatalogOrMenu: '',
  inboundGreeting: getDefaultInboundGreetingForLanguage('Hinglish', {
    businessName: DEFAULT_INBOUND_BUSINESS_NAME,
    useCase: 'both',
  }),
  inboundPrompt: getDefaultInboundPromptForLanguage('Hinglish', {
    businessName: DEFAULT_INBOUND_BUSINESS_NAME,
    useCase: 'both',
  }),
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
    const inboundBusinessName = resolveInboundBusinessName(
      typeof parsed.agentConfig?.inboundBusinessName === 'string'
        ? parsed.agentConfig.inboundBusinessName
        : undefined
    );
    const inboundUseCase = normalizeInboundUseCaseMode(parsed.agentConfig?.inboundUseCase);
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
        inboundEnabled:
          typeof parsed.agentConfig?.inboundEnabled === 'boolean'
            ? parsed.agentConfig.inboundEnabled
            : true,
        inboundBusinessName,
        inboundUseCase,
        inboundCatalogOrMenu:
          typeof parsed.agentConfig?.inboundCatalogOrMenu === 'string'
            ? parsed.agentConfig.inboundCatalogOrMenu
            : '',
        inboundGreeting:
          typeof parsed.agentConfig?.inboundGreeting === 'string' &&
          parsed.agentConfig.inboundGreeting.trim()
            ? parsed.agentConfig.inboundGreeting
            : getDefaultInboundGreetingForLanguage(mergedLang, {
                businessName: inboundBusinessName,
                useCase: inboundUseCase,
              }),
        inboundPrompt:
          typeof parsed.agentConfig?.inboundPrompt === 'string' &&
          parsed.agentConfig.inboundPrompt.trim()
            ? parsed.agentConfig.inboundPrompt
            : getDefaultInboundPromptForLanguage(mergedLang, {
                businessName: inboundBusinessName,
                useCase: inboundUseCase,
              }),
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

export function useVaaniDialState(
  onToast?: (input: { tone?: ToastTone; title: string; message?: string }) => void
) {
  const initialPrefs = useMemo(() => loadPreferences(), []);

  // User preferences only (NEVER customer records or OAuth tokens)
  const [spreadsheetUrlInput, setSpreadsheetUrlInput] = useState(initialPrefs.spreadsheetUrl);
  const [connectedTab, setConnectedTab] = useState(initialPrefs.sheetTab);
  const [agentConfig, setAgentConfig] = useState<AgentConfig>(initialPrefs.agentConfig);

  // Live Google Sheets state — single source of truth
  const [connectedSpreadsheetId, setConnectedSpreadsheetId] = useState<string | null>(null);
  const [connectedSheetTitle, setConnectedSheetTitle] = useState<string | null>(null);
  const [availableTabs, setAvailableTabs] = useState<string[]>([]);
  const [sheetHeaders, setSheetHeaders] = useState<string[]>([]);
  const [columnMap, setColumnMap] = useState<SheetColumnMap | null>(null);
  const [customers, setCustomers] = useState<SheetCustomer[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  // Google Auth state
  const [authSession, setAuthSession] = useState<AuthSessionState>(INITIAL_AUTH_SESSION_STATE);
  const googleUserEmail = authSession.email;
  const hasSheetsAccessToken = authSession.hasSheetsToken;
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
  const [authModalError, setAuthModalError] = useState<string | null>(null);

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

  // SMTP Email Auto-Messaging & Broadcast status, templates & logs
  const [emailStatus, setEmailStatus] = useState<EmailStatusResponse | null>(null);
  const [isLoadingEmail, setIsLoadingEmail] = useState(false);
  const [preselectedEmailAddress, setPreselectedEmailAddress] = useState<string | null>(null);

  // Workspace settings (IST calling window & ROI cost rates)
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(() =>
    buildDefaultWorkspaceSettings()
  );
  const [isSavingWorkspaceSettings, setIsSavingWorkspaceSettings] = useState(false);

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
  const isSyncingRef = useRef(false);

  const bulkAbortRef = useRef(false);
  const bulkSessionIdRef = useRef(0);

  // Persist non-sensitive UI preferences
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
      if (data && data.telephony) {
        setCapabilities({
          geminiConfigured: Boolean(data.geminiConfigured),
          telephony: data.telephony,
          whatsapp: data.whatsapp,
          email: data.email,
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

  const handleRefreshEmailStatus = useCallback(async () => {
    if (!googleUserEmail) {
      setEmailStatus(null);
      return;
    }
    setIsLoadingEmail(true);
    try {
      const status = await fetchEmailStatus();
      if (status) setEmailStatus(status);
    } catch {
      // non-fatal
    } finally {
      setIsLoadingEmail(false);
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
        if (!silent) {
          setBookingsError(null);
          onToast?.({ tone: 'success', title: 'Bookings synced' });
        }
      } catch (err) {
        if (!silent) {
          const msg = formatAuthErrorMessage(err, 'Unable to sync Inbound Bookings Google Sheet.');
          setBookingsError(msg);
          onToast?.({ tone: 'error', title: 'Bookings sync failed', message: msg });
        }
      } finally {
        if (!silent) setIsSyncingBookings(false);
      }
    },
    [connectedSpreadsheetId, applyBookingsResult, handleRefreshServerBookings, onToast]
  );

  useEffect(() => {
    void refreshCapabilities();
    if (googleUserEmail) {
      void fetchCallHistory();
      void handleRefreshServerBookings();
      void handleRefreshWhatsAppStatus();
      void handleRefreshEmailStatus();
      void fetchWorkspaceSettings().then((res) => {
        if (res?.settings) {
          setWorkspaceSettings(res.settings);
        }
      });
      if (!inboundConfigHydratedRef.current) {
        inboundConfigHydratedRef.current = true;
        void fetchInboundServerConfig().then((srvCfg) => {
          if (!srvCfg) return;
          setAgentConfig((prev) => ({
            ...prev,
            inboundEnabled:
              typeof srvCfg.inboundEnabled === 'boolean'
                ? srvCfg.inboundEnabled
                : prev.inboundEnabled,
            inboundBusinessName:
              typeof srvCfg.inboundBusinessName === 'string' && srvCfg.inboundBusinessName.trim()
                ? srvCfg.inboundBusinessName
                : prev.inboundBusinessName,
            inboundUseCase: srvCfg.inboundUseCase
              ? normalizeInboundUseCaseMode(srvCfg.inboundUseCase)
              : prev.inboundUseCase,
            inboundCatalogOrMenu:
              typeof srvCfg.inboundCatalogOrMenu === 'string'
                ? srvCfg.inboundCatalogOrMenu
                : prev.inboundCatalogOrMenu,
            inboundGreeting: srvCfg.inboundGreeting || prev.inboundGreeting,
            inboundPrompt: srvCfg.inboundPrompt || prev.inboundPrompt,
          }));
        });
      }
    } else {
      setCallHistory([]);
      setWhatsappStatus(null);
      setEmailStatus(null);
      setWorkspaceSettings(buildDefaultWorkspaceSettings());
      inboundConfigHydratedRef.current = false;
    }
  }, [
    googleUserEmail,
    hasSheetsAccessToken,
    refreshCapabilities,
    fetchCallHistory,
    handleRefreshServerBookings,
    handleRefreshWhatsAppStatus,
    handleRefreshEmailStatus,
  ]);

  // Auto-sync editable Inbound Greeting & Booking Instructions to server
  useEffect(() => {
    if (!googleUserEmail || !inboundConfigHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      setIsSavingInboundConfig(true);
      void saveInboundServerConfig({
        language: agentConfig.language,
        voiceName: agentConfig.voiceName,
        inboundEnabled: agentConfig.inboundEnabled,
        inboundBusinessName: agentConfig.inboundBusinessName,
        inboundUseCase: agentConfig.inboundUseCase,
        inboundCatalogOrMenu: agentConfig.inboundCatalogOrMenu,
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
    agentConfig.inboundEnabled,
    agentConfig.inboundBusinessName,
    agentConfig.inboundUseCase,
    agentConfig.inboundCatalogOrMenu,
    agentConfig.inboundGreeting,
    agentConfig.inboundPrompt,
  ]);

  // Persistent Google Account OAuth listener
  useEffect(() => {
    const unsubscribe = initGoogleSheetsAuth((session) => {
      setAuthSession(session);
    });
    return () => unsubscribe();
  }, []);

  const handleChangeSheetUrl = useCallback((val: string) => {
    setSpreadsheetUrlInput(val);
    setSheetError(null);
  }, []);

  const handleUpdateAgentConfig = useCallback((partial: Partial<AgentConfig>) => {
    setAgentConfig((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleSaveWorkspaceSettings = useCallback(
    async (partial: Partial<WorkspaceSettings>) => {
      setIsSavingWorkspaceSettings(true);
      try {
        const res = await saveWorkspaceSettings(partial);
        setWorkspaceSettings(res.settings);
        onToast?.({ tone: 'success', title: 'Workspace settings saved' });
        return res.settings;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to save workspace settings.';
        onToast?.({ tone: 'error', title: 'Save failed', message: msg });
        throw err;
      } finally {
        setIsSavingWorkspaceSettings(false);
      }
    },
    [onToast]
  );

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
        if (!silent) {
          setInterestError(null);
          onToast?.({ tone: 'success', title: 'Interest analytics updated' });
        }
      } catch (err) {
        if (!silent) {
          const msg = formatAuthErrorMessage(
            err,
            'Unable to sync Interested Customers analytics.'
          );
          setInterestError(msg);
          onToast?.({ tone: 'error', title: 'Analytics sync failed', message: msg });
        }
      } finally {
        if (!silent) setIsSyncingInterests(false);
      }
    },
    [connectedSpreadsheetId, applyInterestedSheetResult, onToast]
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
      onToast?.({ tone: 'success', title: 'Interested Customers sheet initialized' });
    } catch (err) {
      const msg = formatAuthErrorMessage(err, 'Unable to initialize Interested Customers sheet.');
      setInterestError(msg);
      onToast?.({ tone: 'error', title: 'Sheet initialization failed', message: msg });
    } finally {
      setIsSyncingInterests(false);
    }
  }, [connectedSpreadsheetId, applyInterestedSheetResult, fetchCallHistory, onToast]);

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

      if (isSyncingRef.current) {
        return;
      }

      if (!silent) {
        isSyncingRef.current = true;
        setIsSyncing(true);
        setSheetError(null);
      } else {
        isSyncingRef.current = true;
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
        if (!silent) {
          setSheetError(null);
          onToast?.({
            tone: 'success',
            title: 'Google Sheet synced',
            message: `${result.customers.length} rows loaded from "${result.spreadsheetTitle}".`,
          });
        }
        void handleSyncInterestedSheet(result.spreadsheetId, result.customers.length, true, {
          primarySheetTab: result.sheetTab,
        });
        void handleSyncBookings(result.spreadsheetId, true, false);
      } catch (err) {
        if (!silent) {
          const msg = formatAuthErrorMessage(err, 'Unable to sync Google Sheet.');
          setSheetError(msg);
          onToast?.({ tone: 'error', title: 'Sheet sync failed', message: msg });
        }
      } finally {
        isSyncingRef.current = false;
        if (!silent) setIsSyncing(false);
      }
    },
    [
      googleUserEmail,
      spreadsheetUrlInput,
      connectedTab,
      handleSyncInterestedSheet,
      handleSyncBookings,
      onToast,
    ]
  );

  // Real-time SSE listener
  useEffect(() => {
    if (!googleUserEmail) return;
    let disposed = false;
    let cleanup: (() => void) | null = null;

    void openRealtimeEventStream((event) => {
      if (disposed) return;
      if (event.type === 'whatsapp_connection' && event.whatsappWebSession) {
        const nextWeb = event.whatsappWebSession;
        setWhatsappStatus((prev) =>
          prev
            ? {
                ...prev,
                webSession: nextWeb,
                configured: nextWeb.status === 'connected' ? true : prev.configured,
                provider: nextWeb.status === 'connected' ? 'whatsapp-web-qr' : prev.provider,
                senderDisplay:
                  nextWeb.status === 'connected'
                    ? nextWeb.connectedPhone || nextWeb.connectedName || 'WhatsApp Web'
                    : prev.senderDisplay,
              }
            : prev
        );
        if (nextWeb.status === 'connected' || nextWeb.status === 'logged_out') {
          void handleRefreshWhatsAppStatus();
        }
        return;
      }
      if (event.type === 'whatsapp_job_progress' && event.whatsappJob) {
        const nextJob = event.whatsappJob;
        setWhatsappStatus((prev) => (prev ? { ...prev, activeJob: nextJob } : prev));
        return;
      }
      if (event.type === 'whatsapp_updated') {
        void handleRefreshWhatsAppStatus();
        return;
      }
      if (event.type === 'email_job_progress' && event.emailJob) {
        const nextEmailJob = event.emailJob;
        setEmailStatus((prev) => (prev ? { ...prev, activeJob: nextEmailJob } : prev));
        return;
      }
      if (event.type === 'email_updated') {
        void handleRefreshEmailStatus();
        return;
      }
      if (event.type === 'call_finalized') {
        void handleRefreshWhatsAppStatus();
        void handleRefreshEmailStatus();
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

      if (
        event.type === 'call_finalized' &&
        event.callSid &&
        event.interested &&
        !event.interestedSheetSynced
      ) {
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
    handleRefreshEmailStatus,
  ]);

  // Periodic background sheet sync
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

  // Auto-load saved sheet on sign-in
  useEffect(() => {
    if (!googleUserEmail || !hasSheetsAccessToken || isSyncingRef.current) return;
    const extracted = extractSpreadsheetId(spreadsheetUrlInput);
    if (!extracted || extracted === connectedSpreadsheetId) return;

    const timer = window.setTimeout(() => {
      if (isSyncingRef.current) return;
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

  const handleGoogleSignIn = useCallback(async () => {
    setIsGoogleSigningIn(true);
    setSheetError(null);
    setAuthModalError(null);
    try {
      await signInWithGoogleSheets({ forceAccountSelection: !googleUserEmail });
      const extracted = extractSpreadsheetId(spreadsheetUrlInput);
      if (extracted && extracted === connectedSpreadsheetId) {
        await handleSyncSheet(undefined, false);
      }
      onToast?.({ tone: 'success', title: 'Signed in with Google' });
      return true;
    } catch (err) {
      const msg = formatAuthErrorMessage(err, 'Google Sign-In failed.');
      setSheetError(msg);
      setAuthModalError(msg);
      onToast?.({ tone: 'error', title: 'Google Sign-In failed', message: msg });
      return false;
    } finally {
      setIsGoogleSigningIn(false);
    }
  }, [googleUserEmail, spreadsheetUrlInput, connectedSpreadsheetId, handleSyncSheet, onToast]);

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

  const handleGoogleSignOut = useCallback(async () => {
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
    onToast?.({ tone: 'info', title: 'Signed out' });
  }, [handleDisconnectSheet, onToast]);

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
        setCustomers((prev) =>
          prev.map((c) => (c.rowNumber === customer.rowNumber ? { ...c, status: 'Calling' } : c))
        );
        setCallHistory((prev) => [
          dialRes.historyEntry,
          ...prev.filter((h) => h.callSid !== callSid),
        ]);
        if (!suppressBanner) {
          setActiveCallBanner(
            `Calling ${customer.name || customer.normalizedPhone} via Plivo (${agentConfig.language})...`
          );
        }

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
          if (pollData.terminal) break;
          if (!suppressBanner) {
            setActiveCallBanner(
              `Live call: ${customer.name || customer.normalizedPhone} · ${finalEntry.status}${
                pollData.streamConnected ? ' · AI Voice active' : ''
              }`
            );
          }
        }

        setCustomers((prev) =>
          prev.map((c) =>
            c.rowNumber === customer.rowNumber ? { ...c, status: finalEntry.status } : c
          )
        );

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
            leadTier: finalEntry.leadScoring?.tier,
            leadScore: finalEntry.leadScoring?.score,
            dndBlocked: Boolean(finalEntry.dndRequested),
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
        if (!suppressErrorBanner) {
          setCallError(msg);
          onToast?.({ tone: 'error', title: 'Outbound call failed', message: msg });
        }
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
      applyInterestedSheetResult,
      handleSyncInterestedSheet,
      handleSyncSheet,
      onToast,
    ]
  );

  const runGroupCallingBatch = useCallback(
    async (
      targetCustomers: SheetCustomer[],
      options: {
        groupLabel: string;
        dispatchMode: BulkDispatchMode;
        queueOrder?: BulkQueueOrder;
        includePreviouslyCalled: boolean;
      }
    ) => {
      if (targetCustomers.length === 0) return;

      const prioritizedCustomers =
        options.queueOrder === 'smart'
          ? sortCustomersSmartOrder(targetCustomers, callHistory)
          : targetCustomers;

      const sessionId = bulkSessionIdRef.current + 1;
      bulkSessionIdRef.current = sessionId;
      bulkAbortRef.current = false;
      setBulkRunning(true);
      setCallError(null);
      setCooldownRemaining(0);

      const isActive = () => !bulkAbortRef.current && bulkSessionIdRef.current === sessionId;
      const total = prioritizedCustomers.length;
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
            if (workerIdx > 0) {
              await new Promise((resolve) => window.setTimeout(resolve, workerIdx * 350));
            }
            while (isActive()) {
              const currentIdx = nextIndex;
              if (currentIdx >= total) break;
              nextIndex += 1;

              const customer = prioritizedCustomers[currentIdx];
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

          await Promise.all(Array.from({ length: MAX_CONCURRENT }, (_, idx) => worker(idx)));
        } else {
          for (let i = 0; i < total; i += 1) {
            if (!isActive()) break;
            const customer = prioritizedCustomers[i];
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
            const msg = `${batchErrors.length} of ${total} calls in "${options.groupLabel}" failed: ${preview}${extra}`;
            setCallError(msg);
            onToast?.({ tone: 'warning', title: 'Batch finished with errors', message: msg });
          } else {
            onToast?.({
              tone: 'success',
              title: 'Calling batch finished',
              message: `Processed ${total} customers in "${options.groupLabel}".`,
            });
          }
          await handleSyncSheet(undefined, true);
        }
      }
    },
    [agentConfig.gapSeconds, callHistory, executeSingleVerifiedCall, handleSyncSheet, onToast]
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
          inboundBusinessName: agentConfig.inboundBusinessName,
          inboundUseCase: agentConfig.inboundUseCase,
          inboundCatalogOrMenu: agentConfig.inboundCatalogOrMenu,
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
        onToast?.({ tone: 'error', title: 'Inbound demo failed', message: msg });
      }
    },
    [
      agentConfig.language,
      agentConfig.voiceName,
      agentConfig.inboundBusinessName,
      agentConfig.inboundUseCase,
      agentConfig.inboundCatalogOrMenu,
      agentConfig.inboundGreeting,
      agentConfig.inboundPrompt,
      connectedSpreadsheetId,
      connectedSheetTitle,
      bookingsSheetTab,
      onToast,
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
            leadTier: finalEntry.leadScoring?.tier,
            leadScore: finalEntry.leadScoring?.score,
            dndBlocked: Boolean(finalEntry.dndRequested),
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
        onToast?.({
          tone: 'info',
          title: `Row #${customer.rowNumber} reset to Pending`,
        });
      } catch (err) {
        const msg = `Could not reset Row #${customer.rowNumber}: ${
          err instanceof Error ? err.message : 'Unknown error'
        }`;
        setCallError(msg);
        onToast?.({ tone: 'error', title: 'Reset failed', message: msg });
        await handleSyncSheet(undefined, true);
      }
    },
    [connectedSpreadsheetId, connectedTab, handleSyncSheet, onToast]
  );

  const handleRequestSingleCall = useCallback(
    (customer: SheetCustomer, isRetry: boolean, defaultChannel: CallDeliveryChannel) => {
      if (!connectedSheetTitle || !connectedTab) return;
      setPendingAuthRequest({
        mode: isRetry ? 'retry' : 'single',
        defaultChannel,
        telephonyConfigured: Boolean(capabilities?.telephony.configured),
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
    },
    [
      connectedSheetTitle,
      connectedTab,
      capabilities,
      agentConfig.language,
      agentConfig.voiceName,
      startVerifiedVoiceDemo,
      executeSingleVerifiedCall,
    ]
  );

  const handleRequestBulkCalling = useCallback(
    (eligibleCustomers: SheetCustomer[], options: GroupCallStartOptions) => {
      if (!connectedSheetTitle || !connectedTab || eligibleCustomers.length === 0) return;
      setPendingAuthRequest({
        mode: 'bulk',
        defaultChannel: 'phone',
        defaultBulkMode: 'simultaneous',
        defaultQueueOrder: 'smart',
        groupLabel: options.groupLabel,
        includePreviouslyCalled: options.includePreviouslyCalled,
        telephonyConfigured: Boolean(capabilities?.telephony.configured),
        geminiConfigured: Boolean(capabilities?.geminiConfigured),
        customers: eligibleCustomers,
        callHistory,
        sheetTitle: connectedSheetTitle,
        sheetTab: connectedTab,
        language: agentConfig.language,
        voiceName: agentConfig.voiceName,
        onConfirm: async (_channel, selectedBulkMode, selectedQueueOrder) => {
          const token = await ensureSheetsAccessToken({ interactive: true });
          if (!token) {
            throw new Error('Google Sheets authorization is required before calling members.');
          }
          void runGroupCallingBatch(eligibleCustomers, {
            groupLabel: options.groupLabel,
            dispatchMode: selectedBulkMode ?? 'simultaneous',
            queueOrder: selectedQueueOrder ?? 'smart',
            includePreviouslyCalled: options.includePreviouslyCalled,
          });
        },
      });
    },
    [
      connectedSheetTitle,
      connectedTab,
      capabilities,
      callHistory,
      agentConfig.language,
      agentConfig.voiceName,
      runGroupCallingBatch,
    ]
  );

  const handleStopBulkCalling = useCallback(() => {
    bulkAbortRef.current = true;
    bulkSessionIdRef.current += 1;
    setBulkRunning(false);
    setCooldownRemaining(0);
    setActiveCallBanner(null);
    onToast?.({ tone: 'info', title: 'Group calling stopped' });
  }, [onToast]);

  return {
    spreadsheetUrlInput,
    setSpreadsheetUrlInput: handleChangeSheetUrl,
    connectedTab,
    setConnectedTab,
    agentConfig,
    handleUpdateAgentConfig,
    connectedSpreadsheetId,
    connectedSheetTitle,
    availableTabs,
    sheetHeaders,
    columnMap,
    customers,
    lastSyncedAt,
    isSyncing,
    sheetError,
    setSheetError,
    googleUserEmail,
    isGoogleSigningIn,
    authModalError,
    setAuthModalError,
    capabilities,
    callHistory,
    isRefreshingHistory,
    callError,
    setCallError,
    activeCallBanner,
    bulkRunning,
    cooldownRemaining,
    pendingAuthRequest,
    setPendingAuthRequest,
    activeVoiceDemo,
    interestedRecords,
    interestedSheetTab,
    interestedSheetGid,
    interestedSheetExists,
    interestedLastSyncedAt,
    isSyncingInterests,
    interestError,
    setInterestError,
    interestedAnalytics,
    inboundBookings,
    totalInboundCalls,
    confirmedBookingsCount,
    syncedBookingsCount,
    pendingBookingSyncCount,
    bookingsSheetTab,
    bookingsSheetGid,
    bookingsSheetExists,
    bookingsLastSyncedAt,
    isSyncingBookings,
    bookingsError,
    setBookingsError,
    isSavingInboundConfig,
    inboundConfigSavedAt,
    whatsappStatus,
    setWhatsappStatus,
    isLoadingWhatsapp,
    preselectedWhatsAppPhone,
    setPreselectedWhatsAppPhone,
    emailStatus,
    setEmailStatus,
    isLoadingEmail,
    preselectedEmailAddress,
    setPreselectedEmailAddress,
    handleRefreshEmailStatus,
    workspaceSettings,
    isSavingWorkspaceSettings,
    handleSaveWorkspaceSettings,
    fetchCallHistory,
    handleSyncBookings,
    handleSyncInterestedSheet,
    handleEnsureInterestedSheet,
    handleSyncSheet,
    handleGoogleSignIn,
    handleDisconnectSheet,
    handleGoogleSignOut,
    startInboundBookingDemo,
    handleVoiceDemoFinished,
    handleResetStuckStatus,
    handleRequestSingleCall,
    handleRequestBulkCalling,
    handleStopBulkCalling,
    customersCountRef,
  };
}
