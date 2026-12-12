import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  History,
  Menu,
  Mic,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import type {
  AgentConfig,
  CallHistoryEntry,
  ServerCapabilities,
  SheetColumnMap,
  SheetCustomer,
} from './types/calling';
import {
  extractSpreadsheetId,
  getDefaultPromptForLanguage,
} from './utils/sheetSchema';
import {
  fetchServerCallHistory,
  fetchServerCapabilities,
  getCachedSheetsAccessToken,
  initGoogleSheetsAuth,
  pollServerCallStatus,
  signInWithGoogleSheets,
  signOutGoogleSheets,
  syncConnectedSheet,
  triggerVerifiedOutboundCall,
  triggerVerifiedVoiceDemoCall,
  updateSheetCallStatus,
} from './services/googleSheetsClient';
import {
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
import { CallHistoryView } from './components/CallHistoryView';
import { VoiceSettingsView } from './components/VoiceSettingsView';
import { SheetSettingsView } from './components/SheetSettingsView';

type NavTab = 'customers' | 'history' | 'voice' | 'sheet';

const PREFS_STORAGE_KEY = 'vaanidial_preferences_v2';

const DEFAULT_AGENT_CONFIG: AgentConfig = {
  language: 'Hinglish',
  voiceName: 'Kore',
  systemPrompt: getDefaultPromptForLanguage('Hinglish'),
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
    return {
      spreadsheetUrl: typeof parsed.spreadsheetUrl === 'string' ? parsed.spreadsheetUrl : '',
      sheetTab: typeof parsed.sheetTab === 'string' ? parsed.sheetTab : '',
      agentConfig: {
        ...DEFAULT_AGENT_CONFIG,
        ...(parsed.agentConfig || {}),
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
        });
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    void refreshCapabilities();
    if (googleUserEmail) {
      void fetchCallHistory();
    } else {
      setCallHistory([]);
    }
  }, [googleUserEmail, hasSheetsAccessToken, refreshCapabilities, fetchCallHistory]);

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

  const handleSyncSheet = useCallback(
    async (overrideTab?: string, silent: boolean = false) => {
      if (!googleUserEmail) {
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
        setAvailableTabs(result.tabs);
        setSheetHeaders(result.headers);
        setColumnMap(result.columnMap);
        setCustomers(result.customers);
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
      } catch (err) {
        if (!silent) {
          setSheetError(
            err instanceof Error ? err.message : 'Unable to sync Google Sheet.'
          );
        }
      } finally {
        if (!silent) setIsSyncing(false);
      }
    },
    [googleUserEmail, spreadsheetUrlInput, connectedTab]
  );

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
      if (extractSpreadsheetId(spreadsheetUrlInput)) {
        window.setTimeout(() => {
          void handleSyncSheet();
        }, 150);
      }
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : 'Google Sign-In failed.'
      );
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
  }, []);

  const handleGoogleSignOut = async () => {
    await signOutGoogleSheets();
    setCallHistory([]);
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

  const handleVoiceDemoFinished = useCallback(
    async (finalEntry: CallHistoryEntry, customer: SheetCustomer) => {
      setActiveVoiceDemo(null);
      setCallHistory((prev) => [
        finalEntry,
        ...prev.filter((h) => h.callSid !== finalEntry.callSid),
      ]);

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
        await handleSyncSheet(undefined, true);
        setActiveCallBanner(null);
      }
    },
    [connectedSpreadsheetId, connectedTab, handleSyncSheet]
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
              onUpdateConfig={handleUpdateAgentConfig}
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
