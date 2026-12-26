import React, { useEffect, useState } from 'react';
import { Clock, Loader2, RefreshCw, Save } from 'lucide-react';
import type {
  AgentConfig,
  ServerCapabilities,
  SheetColumnMap,
  WorkspaceSettings,
} from '../types/calling';
import { buildDefaultWorkspaceSettings, evaluateCallingWindow } from '../utils/callingWindow';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SheetSettingsViewProps {
  spreadsheetUrlInput: string;
  connectedSheetTitle: string | null;
  connectedTab: string;
  availableTabs: string[];
  headers: string[];
  columnMap: SheetColumnMap | null;
  lastSyncedAt: string | null;
  googleUserEmail: string | null;
  isGoogleSigningIn: boolean;
  isSyncing: boolean;
  sheetError: string | null;
  agentConfig: AgentConfig;
  capabilities: ServerCapabilities | null;
  workspaceSettings?: WorkspaceSettings;
  isSavingWorkspaceSettings?: boolean;
  onSaveWorkspaceSettings?: (partial: Partial<WorkspaceSettings>) => Promise<unknown>;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onChangeSheetUrl: (val: string) => void;
  onChangeTab: (tab: string) => void;
  onSyncSheet: (overrideTab?: string) => Promise<void>;
  onDisconnectSheet: () => void;
  onUpdateConfig: (partial: Partial<AgentConfig>) => void;
}

export const SheetSettingsView: React.FC<SheetSettingsViewProps> = ({
  spreadsheetUrlInput,
  connectedSheetTitle,
  connectedTab,
  availableTabs,
  headers,
  columnMap,
  lastSyncedAt,
  googleUserEmail,
  isGoogleSigningIn,
  isSyncing,
  sheetError,
  agentConfig,
  capabilities,
  workspaceSettings,
  isSavingWorkspaceSettings = false,
  onSaveWorkspaceSettings,
  onGoogleSignIn,
  onGoogleSignOut,
  onChangeSheetUrl,
  onChangeTab,
  onSyncSheet,
  onDisconnectSheet,
  onUpdateConfig,
}) => {
  const isAuthed = Boolean(googleUserEmail);
  const [localWs, setLocalWs] = useState<WorkspaceSettings>(
    () => workspaceSettings ?? buildDefaultWorkspaceSettings()
  );

  useEffect(() => {
    if (workspaceSettings) {
      setLocalWs(workspaceSettings);
    }
  }, [workspaceSettings]);

  const windowEval = evaluateCallingWindow(localWs);

  const detectedMappings = columnMap
    ? [
        { label: 'Customer Name', index: columnMap.nameIndex },
        { label: 'Gender / Group', index: columnMap.genderIndex },
        { label: 'Phone Number', index: columnMap.phoneIndex },
        { label: 'Email', index: columnMap.emailIndex },
        { label: 'Company Name', index: columnMap.companyIndex },
        { label: 'Location', index: columnMap.locationIndex },
        { label: 'Call Status', index: columnMap.statusIndex },
        { label: 'DND / Opt-Out', index: columnMap.dndIndex },
        { label: 'Call Summary (Write-back)', index: columnMap.summaryIndex },
        { label: 'Lead Tier (Write-back)', index: columnMap.leadTierIndex ?? -1 },
        { label: 'Lead Score (Write-back)', index: columnMap.leadScoreIndex ?? -1 },
        { label: 'Last Called', index: columnMap.lastCalledIndex },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
          Sheet Settings
        </h2>
        <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#C7C7CC]">
          Manage your Google Sheets authentication, live auto-sync schedule, detected columns, and required backend credentials.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 vd-card p-6 space-y-5">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Google Account &amp; Spreadsheet Link
            </h3>
            <p className="mt-1 text-xs text-[#8A8A8E]">
              Your OAuth token is held strictly in browser memory and forwarded to the server only to verify and update rows in your sheet.
            </p>
          </div>

          <div className="max-w-sm">
            <GoogleSignInButton
              userEmail={googleUserEmail}
              isLoading={isGoogleSigningIn}
              onSignIn={onGoogleSignIn}
              onSignOut={onGoogleSignOut}
            />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!isAuthed) {
                onGoogleSignIn();
                return;
              }
              void onSyncSheet();
            }}
            className="space-y-4 border-t border-black/6 dark:border-white/8 pt-5"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="settings-sheet-url"
                className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
              >
                Google Sheets URL
              </label>
              <input
                id="settings-sheet-url"
                type="text"
                value={spreadsheetUrlInput}
                onChange={(e) => onChangeSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="vd-input w-full font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="settings-tab-select"
                  className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                >
                  Worksheet Tab
                </label>
                <select
                  id="settings-tab-select"
                  value={availableTabs.length > 0 ? connectedTab : ''}
                  disabled={isSyncing}
                  onChange={(e) => {
                    const nextTab = e.target.value;
                    onChangeTab(nextTab);
                    if (isAuthed && nextTab) {
                      void onSyncSheet(nextTab);
                    }
                  }}
                  className="vd-input w-full text-xs disabled:opacity-60"
                >
                  {availableTabs.length === 0 ? (
                    <option value="">
                      {isAuthed
                        ? 'Auto-detect first tab (click Sync Sheet)'
                        : 'Auto-detect first tab (sign in to load tabs)'}
                    </option>
                  ) : (
                    availableTabs.map((tab) => (
                      <option key={tab} value={tab}>
                        {tab}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="settings-sync-interval"
                  className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                >
                  Automatic Sheet Sync
                </label>
                <select
                  id="settings-sync-interval"
                  value={agentConfig.autoSyncIntervalSeconds}
                  onChange={(e) =>
                    onUpdateConfig({
                      autoSyncIntervalSeconds: Number(e.target.value),
                    })
                  }
                  className="vd-input w-full text-xs"
                >
                  <option value={15}>Every 15 seconds (Recommended)</option>
                  <option value={30}>Every 30 seconds</option>
                  <option value={60}>Every 60 seconds</option>
                  <option value={0}>Manual sync only</option>
                </select>
              </div>
            </div>

            {sheetError && (
              <div className="rounded-xl border border-red-500/20 bg-red-500/8 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                {sheetError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={isSyncing || isGoogleSigningIn}
                className="vd-btn-primary h-11 px-5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>
                  {isSyncing
                    ? 'Syncing...'
                    : !isAuthed
                      ? 'Sign in & Connect Sheet'
                      : 'Sync Sheet Now'}
                </span>
              </button>

              {connectedSheetTitle && (
                <button
                  type="button"
                  onClick={onDisconnectSheet}
                  className="vd-btn-secondary h-11 px-4 text-xs"
                >
                  Disconnect Sheet
                </button>
              )}

              {lastSyncedAt && (
                <span className="text-xs text-[#8A8A8E] tabular-nums">
                  Last synced: {lastSyncedAt}
                </span>
              )}
            </div>
          </form>

          {onSaveWorkspaceSettings && (
            <div className="border-t border-black/6 dark:border-white/8 pt-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#F2511F] shrink-0" />
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                      Calling Window (IST) &amp; ROI Cost Rates
                    </h3>
                    <p className="text-xs text-[#8A8A8E]">
                      Guards outbound calls &amp; automated follow-ups against late-night dialing, and configures ROI cost assumptions.
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium shrink-0 ${
                    windowEval.allowed
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {windowEval.allowed ? 'Inside Window' : 'Outside Window'} ({windowEval.currentIstClock})
                </span>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={localWs.enforceCallingWindow}
                  onChange={(e) =>
                    setLocalWs((prev) => ({ ...prev, enforceCallingWindow: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
                />
                <span>Enforce permitted IST calling window for outbound dialing &amp; WhatsApp queue</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="ws-start-ist"
                    className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                  >
                    Calling Start (IST)
                  </label>
                  <input
                    id="ws-start-ist"
                    type="time"
                    value={localWs.callingWindowStartIst}
                    onChange={(e) =>
                      setLocalWs((prev) => ({ ...prev, callingWindowStartIst: e.target.value }))
                    }
                    className="vd-input w-full font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="ws-end-ist"
                    className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                  >
                    Calling End (IST)
                  </label>
                  <input
                    id="ws-end-ist"
                    type="time"
                    value={localWs.callingWindowEndIst}
                    onChange={(e) =>
                      setLocalWs((prev) => ({ ...prev, callingWindowEndIst: e.target.value }))
                    }
                    className="vd-input w-full font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="ws-telephony-rate"
                    className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                  >
                    Plivo (₹ / min)
                  </label>
                  <input
                    id="ws-telephony-rate"
                    type="number"
                    min={0}
                    step="0.05"
                    value={localWs.telephonyRatePerMinInr}
                    onChange={(e) =>
                      setLocalWs((prev) => ({
                        ...prev,
                        telephonyRatePerMinInr: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="vd-input w-full font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="ws-gemini-rate"
                    className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                  >
                    Gemini Voice (₹ / min)
                  </label>
                  <input
                    id="ws-gemini-rate"
                    type="number"
                    min={0}
                    step="0.05"
                    value={localWs.geminiCostPerMinInr}
                    onChange={(e) =>
                      setLocalWs((prev) => ({
                        ...prev,
                        geminiCostPerMinInr: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="vd-input w-full font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="ws-human-rate"
                    className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                  >
                    Staff Baseline (₹ / hr)
                  </label>
                  <input
                    id="ws-human-rate"
                    type="number"
                    min={0}
                    step="10"
                    value={localWs.humanHourlyCostInr}
                    onChange={(e) =>
                      setLocalWs((prev) => ({
                        ...prev,
                        humanHourlyCostInr: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="vd-input w-full font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  disabled={!isAuthed || isSavingWorkspaceSettings}
                  onClick={() => void onSaveWorkspaceSettings(localWs)}
                  className="vd-btn-primary h-10 px-4 text-xs"
                >
                  {isSavingWorkspaceSettings ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>Save Workspace Settings</span>
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="xl:col-span-5 space-y-5">
          <div className="vd-card p-6 space-y-3.5">
            <div>
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Detected Sheet Columns
              </h3>
              <p className="mt-1 text-xs text-[#8A8A8E]">
                Row 1 headers are automatically mapped; extra columns are displayed dynamically in the customer table.
              </p>
            </div>

            {!columnMap ? (
              <div className="text-xs text-[#8A8A8E] py-2 leading-relaxed">
                Connect a Google Sheet to inspect detected columns. If your sheet does not yet have a{' '}
                <span className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7]">Call Status</span> column, one will be added automatically when the first call updates status.
              </div>
            ) : (
              <dl className="divide-y divide-black/6 dark:divide-white/8 text-xs">
                {detectedMappings.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-4 py-2.5"
                  >
                    <dt className="text-[#8A8A8E]">{item.label}</dt>
                    <dd className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7]">
                      {item.index >= 0 ? headers[item.index] : 'Not present'}
                    </dd>
                  </div>
                ))}
                {columnMap.extraColumns.length > 0 && (
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#8A8A8E]">Additional Columns</dt>
                    <dd className="font-mono text-[#3A3A3C] dark:text-[#C7C7CC] text-right">
                      {columnMap.extraColumns.map((c) => c.header).join(', ')}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          <div className="vd-card p-6 space-y-3">
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Integration Readiness
            </h3>
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#8A8A8E]">Google Sheets API OAuth</dt>
                <dd
                  className={
                    isAuthed
                      ? 'font-medium text-emerald-600 dark:text-emerald-400'
                      : 'text-[#8A8A8E]'
                  }
                >
                  {isAuthed ? 'Signed In' : 'Sign-in Required'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#8A8A8E]">Plivo Telephony Credentials</dt>
                <dd
                  className={
                    capabilities?.telephony.configured
                      ? 'font-medium text-emerald-600 dark:text-emerald-400'
                      : 'font-medium text-red-600 dark:text-red-400'
                  }
                >
                  {capabilities?.telephony.configured ? 'Ready' : 'Configure in .env'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#8A8A8E]">Gemini AI &amp; Voice</dt>
                <dd
                  className={
                    capabilities?.geminiConfigured
                      ? 'font-medium text-emerald-600 dark:text-emerald-400'
                      : 'font-medium text-red-600 dark:text-red-400'
                  }
                >
                  {capabilities?.geminiConfigured ? 'Ready' : 'Configure GEMINI_API_KEY'}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </div>
    </div>
  );
};
