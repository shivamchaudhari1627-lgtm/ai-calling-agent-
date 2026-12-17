import React from 'react';
import { RefreshCw } from 'lucide-react';
import type {
  AgentConfig,
  ServerCapabilities,
  SheetColumnMap,
} from '../types/calling';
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
  onGoogleSignIn,
  onGoogleSignOut,
  onChangeSheetUrl,
  onChangeTab,
  onSyncSheet,
  onDisconnectSheet,
  onUpdateConfig,
}) => {
  const isAuthed = Boolean(googleUserEmail);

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
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
          Sheet Settings
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Manage your Google Sheets authentication, live auto-sync schedule, detected columns, and required backend credentials.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 rounded-lg border border-zinc-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              Google Account & Spreadsheet Link
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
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
            className="space-y-4 border-t border-zinc-100 pt-4"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="settings-sheet-url"
                className="block text-xs font-medium text-zinc-700"
              >
                Google Sheets URL
              </label>
              <input
                id="settings-sheet-url"
                type="text"
                value={spreadsheetUrlInput}
                onChange={(e) => onChangeSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="settings-tab-select"
                  className="block text-xs font-medium text-zinc-700"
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
                  className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 disabled:bg-zinc-50 focus:border-zinc-900 focus:outline-none"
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
                  className="block text-xs font-medium text-zinc-700"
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
                  className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
                >
                  <option value={15}>Every 15 seconds (Recommended)</option>
                  <option value={30}>Every 30 seconds</option>
                  <option value={60}>Every 60 seconds</option>
                  <option value={0}>Manual sync only</option>
                </select>
              </div>
            </div>

            {sheetError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {sheetError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={isSyncing || isGoogleSigningIn}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 transition-colors"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing
                  ? 'Syncing...'
                  : !isAuthed
                    ? 'Sign in & Connect Sheet'
                    : 'Sync Sheet Now'}
              </button>

              {connectedSheetTitle && (
                <button
                  type="button"
                  onClick={onDisconnectSheet}
                  className="rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
                >
                  Disconnect Sheet
                </button>
              )}

              {lastSyncedAt && (
                <span className="text-xs text-zinc-500 tabular-nums">
                  Last synced: {lastSyncedAt}
                </span>
              )}
            </div>
          </form>
        </section>

        <section className="xl:col-span-5 space-y-5">
          <div className="rounded-lg border border-zinc-200 bg-white p-6 space-y-3.5">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-900">
                Detected Sheet Columns
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                Row 1 headers are automatically mapped; extra columns are displayed dynamically in the customer table.
              </p>
            </div>

            {!columnMap ? (
              <div className="text-xs text-zinc-500 py-2">
                Connect a Google Sheet to inspect detected columns. If your sheet does not yet have a <span className="font-mono text-zinc-800">Call Status</span> column, one will be added automatically when the first call updates status.
              </div>
            ) : (
              <dl className="divide-y divide-zinc-100 text-xs">
                {detectedMappings.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-4 py-2"
                  >
                    <dt className="text-zinc-500">{item.label}</dt>
                    <dd className="font-mono text-zinc-900">
                      {item.index >= 0 ? headers[item.index] : 'Not present'}
                    </dd>
                  </div>
                ))}
                {columnMap.extraColumns.length > 0 && (
                  <div className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-zinc-500">Additional Columns</dt>
                    <dd className="font-mono text-zinc-800 text-right">
                      {columnMap.extraColumns.map((c) => c.header).join(', ')}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-6 space-y-3">
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              Integration Readiness
            </h2>
            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-zinc-500">Google Sheets API OAuth</dt>
                <dd className={isAuthed ? 'font-medium text-emerald-700' : 'text-zinc-600'}>
                  {isAuthed ? 'Signed In' : 'Sign-in Required'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-zinc-500">Exotel Telephony Secrets</dt>
                <dd
                  className={
                    capabilities?.exotel.configured
                      ? 'font-medium text-emerald-700'
                      : 'font-medium text-red-700'
                  }
                >
                  {capabilities?.exotel.configured ? 'Ready' : 'Configure in Secrets'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-zinc-500">Gemma 4 AI &amp; STT/TTS</dt>
                <dd
                  className={
                    capabilities?.geminiConfigured
                      ? 'font-medium text-emerald-700'
                      : 'font-medium text-red-700'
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
