import React, { useMemo, useState } from 'react';
import { Check, Copy, Loader2, Mic, RefreshCw, RotateCcw } from 'lucide-react';
import type {
  AgentConfig,
  ConversationLanguage,
  ExotelDiagnosticsResult,
  ServerCapabilities,
  SheetCustomer,
} from '../types/calling';
import {
  SUPPORTED_LANGUAGES,
  getDefaultPromptForLanguage,
} from '../utils/sheetSchema';
import {
  getDefaultInboundGreetingForLanguage,
  getDefaultInboundPromptForLanguage,
} from '../utils/inboundBookings';
import { verifyExotelConnection } from '../services/googleSheetsClient';

interface VoiceSettingsViewProps {
  config: AgentConfig;
  capabilities: ServerCapabilities | null;
  isGoogleAuthed: boolean;
  customers: SheetCustomer[];
  isSavingInboundConfig?: boolean;
  inboundConfigSavedAt?: string | null;
  onUpdateConfig: (partial: Partial<AgentConfig>) => void;
  onStartOutboundDemo: (customer: SheetCustomer) => void;
  onStartInboundDemo: (callerPhone?: string) => void;
}

const VOICE_PRESETS = [
  { id: 'Kore', label: 'Kore — Clear, warm female (Hindi / Hinglish / English)' },
  { id: 'Aoede', label: 'Aoede — Natural conversational female' },
  { id: 'Zephyr', label: 'Zephyr — Bright neutral, crisp pacing' },
  { id: 'Puck', label: 'Puck — Friendly energetic male' },
  { id: 'Charon', label: 'Charon — Calm formal male' },
];

export const VoiceSettingsView: React.FC<VoiceSettingsViewProps> = ({
  config,
  capabilities,
  isGoogleAuthed,
  customers,
  isSavingInboundConfig = false,
  inboundConfigSavedAt = null,
  onUpdateConfig,
  onStartOutboundDemo,
  onStartInboundDemo,
}) => {
  const [scriptTab, setScriptTab] = useState<'outbound' | 'inbound'>('outbound');
  const [demoMode, setDemoMode] = useState<'outbound' | 'inbound'>('inbound');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [demoCallerPhone, setDemoCallerPhone] = useState<string>('+919820012345');

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isTestingExotel, setIsTestingExotel] = useState(false);
  const [exotelDiag, setExotelDiag] = useState<ExotelDiagnosticsResult | null>(null);
  const [exotelDiagError, setExotelDiagError] = useState<string | null>(null);

  const eligibleOutboundDemoCustomers = useMemo(
    () =>
      customers.filter(
        (c) =>
          c.phoneValid &&
          !(config.respectDndColumn && c.dndBlocked) &&
          c.status !== 'Calling'
      ),
    [customers, config.respectDndColumn]
  );

  const activeOutboundDemoCustomer = useMemo(() => {
    if (eligibleOutboundDemoCustomers.length === 0) return null;
    const found = eligibleOutboundDemoCustomers.find((c) => c.id === selectedCustomerId);
    return found || eligibleOutboundDemoCustomers[0];
  }, [eligibleOutboundDemoCustomers, selectedCustomerId]);

  const handleTestExotel = async () => {
    setIsTestingExotel(true);
    setExotelDiagError(null);
    try {
      const result = await verifyExotelConnection();
      setExotelDiag(result);
    } catch (err) {
      setExotelDiag(null);
      setExotelDiagError(
        err instanceof Error ? err.message : 'Unable to verify Exotel connection.'
      );
    } finally {
      setIsTestingExotel(false);
    }
  };

  const handleLanguageChange = (language: ConversationLanguage) => {
    const prevOutboundDefault = getDefaultPromptForLanguage(config.language);
    const prevInboundGreetingDefault = getDefaultInboundGreetingForLanguage(config.language);
    const prevInboundPromptDefault = getDefaultInboundPromptForLanguage(config.language);

    const shouldReplaceOutbound =
      !config.systemPrompt.trim() || config.systemPrompt.trim() === prevOutboundDefault.trim();
    const shouldReplaceInboundGreeting =
      !config.inboundGreeting.trim() ||
      config.inboundGreeting.trim() === prevInboundGreetingDefault.trim();
    const shouldReplaceInboundPrompt =
      !config.inboundPrompt.trim() ||
      config.inboundPrompt.trim() === prevInboundPromptDefault.trim();

    onUpdateConfig({
      language,
      ...(shouldReplaceOutbound
        ? { systemPrompt: getDefaultPromptForLanguage(language) }
        : {}),
      ...(shouldReplaceInboundGreeting
        ? { inboundGreeting: getDefaultInboundGreetingForLanguage(language) }
        : {}),
      ...(shouldReplaceInboundPrompt
        ? { inboundPrompt: getDefaultInboundPromptForLanguage(language) }
        : {}),
    });
  };

  const handleCopyWsUrl = async () => {
    const url = capabilities?.exotel.voicebotWsUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const geminiReady = Boolean(capabilities?.geminiConfigured);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
          Voice &amp; Script
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Configure the AI voice model, Outbound &amp; Inbound Booking conversation scripts, live browser voice demos, and Indian telephony compliance rules.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: AI Conversation Configuration (Outbound + Inbound) */}
        <section className="xl:col-span-7 rounded-lg border border-zinc-200 bg-white p-6 flex flex-col gap-5">
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              AI Voice Model &amp; Dual-Mode Scripts
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              The same Exotel Voicebot WebSocket automatically switches between Outbound Campaign Mode and Inbound Booking Mode based on call metadata.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="block text-xs font-medium text-zinc-700">
                Conversation Language
              </span>
              <div className="inline-flex items-center gap-1 rounded-md bg-zinc-100 p-1">
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => handleLanguageChange(lang)}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      config.language === lang
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="voice-preset-select"
                className="block text-xs font-medium text-zinc-700"
              >
                Voice Preset
              </label>
              <select
                id="voice-preset-select"
                value={config.voiceName}
                onChange={(e) => onUpdateConfig({ voiceName: e.target.value })}
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
              >
                {VOICE_PRESETS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Outbound vs Inbound Script Switcher */}
          <div className="border-t border-zinc-100 pt-4 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div
                aria-label="Script mode"
                className="inline-flex items-center gap-1 rounded-md bg-zinc-100 p-1 w-fit"
              >
                <button
                  type="button"
                  data-testid="script-tab-outbound"
                  onClick={() => setScriptTab('outbound')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    scriptTab === 'outbound'
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  Outbound Script
                </button>
                <button
                  type="button"
                  data-testid="script-tab-inbound"
                  onClick={() => setScriptTab('inbound')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    scriptTab === 'inbound'
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  Inbound Booking Script
                </button>
              </div>

              {scriptTab === 'inbound' && isGoogleAuthed && (
                <span className="text-[11px] text-zinc-500">
                  {isSavingInboundConfig
                    ? 'Syncing to live ExoPhone server...'
                    : inboundConfigSavedAt
                      ? `Synced for live ExoPhone calls · ${inboundConfigSavedAt}`
                      : 'Auto-synced to live ExoPhone calls'}
                </span>
              )}
            </div>

            {scriptTab === 'outbound' ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="agent-script-textarea"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    Outbound Conversation Instructions
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateConfig({
                        systemPrompt: getDefaultPromptForLanguage(config.language),
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Parul {config.language} default
                  </button>
                </div>
                <textarea
                  id="agent-script-textarea"
                  rows={9}
                  value={config.systemPrompt}
                  onChange={(e) => onUpdateConfig({ systemPrompt: e.target.value })}
                  className="w-full min-h-[200px] rounded-md border border-zinc-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-zinc-800 focus:border-zinc-900 focus:outline-none"
                />
                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  Automatically uses the verified student name and sheet details from each Google Sheet row (supports <span className="font-mono text-zinc-700">{'{name}'}</span> or <span className="font-mono text-zinc-700">[Student Name]</span> placeholders), asks one question at a time, avoids repetition, and never fabricates university fees or stats.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="inbound-greeting-input"
                      className="block text-xs font-medium text-zinc-700"
                    >
                      Inbound Greeting (Spoken Immediately on Answer)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({
                          inboundGreeting: getDefaultInboundGreetingForLanguage(config.language),
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset greeting
                    </button>
                  </div>
                  <input
                    id="inbound-greeting-input"
                    type="text"
                    value={config.inboundGreeting}
                    onChange={(e) => onUpdateConfig({ inboundGreeting: e.target.value })}
                    className="w-full rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="inbound-script-textarea"
                      className="block text-xs font-medium text-zinc-700"
                    >
                      Inbound Booking Instructions
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({
                          inboundPrompt: getDefaultInboundPromptForLanguage(config.language),
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset {config.language} default
                    </button>
                  </div>
                  <textarea
                    id="inbound-script-textarea"
                    rows={7}
                    value={config.inboundPrompt}
                    onChange={(e) => onUpdateConfig({ inboundPrompt: e.target.value })}
                    className="w-full min-h-[168px] rounded-md border border-zinc-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-zinc-800 focus:border-zinc-900 focus:outline-none"
                  />
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    Collects Customer Name, Equipment / Service, Quantity / Details, and Preferred Date &amp; Time, invokes <span className="font-mono text-zinc-700">save_inbound_booking</span> on confirmation, speaks a confirmation, and triggers graceful auto-disconnect.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Live Voice Demo Mode Toggle, Compliance & Exotel Details */}
        <section className="xl:col-span-5 space-y-5">
          {/* Live Voice Demo Card (Outbound Call Demo | Inbound Booking Demo) */}
          <div className="rounded-lg border border-zinc-200 bg-white p-6 space-y-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-900">
                Interactive Browser Voice Demo
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                Test both Outbound Campaign calls and Inbound Booking calls live with Gemma 4 voice before dialing customers.
              </p>
            </div>

            <div
              aria-label="Voice demo mode"
              className="grid grid-cols-2 gap-1 rounded-md bg-zinc-100 p-1"
            >
              <button
                type="button"
                data-testid="demo-mode-outbound"
                onClick={() => setDemoMode('outbound')}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  demoMode === 'outbound'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Outbound Call Demo
              </button>
              <button
                type="button"
                data-testid="demo-mode-inbound"
                onClick={() => setDemoMode('inbound')}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  demoMode === 'inbound'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Inbound Booking Demo
              </button>
            </div>

            {demoMode === 'outbound' ? (
              <div className="space-y-3">
                {eligibleOutboundDemoCustomers.length === 0 ? (
                  <p className="text-xs text-zinc-500 leading-relaxed">
                    Connect a Google Sheet with at least one valid, non-DND customer row to test the Outbound Call Demo.
                  </p>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="outbound-demo-customer-select"
                        className="block text-xs font-medium text-zinc-700"
                      >
                        Customer Record from Connected Sheet
                      </label>
                      <select
                        id="outbound-demo-customer-select"
                        value={activeOutboundDemoCustomer?.id || ''}
                        onChange={(e) => setSelectedCustomerId(e.target.value)}
                        className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
                      >
                        {eligibleOutboundDemoCustomers.map((c) => (
                          <option key={c.id} value={c.id}>
                            Row #{c.rowNumber} · {c.name || 'Unnamed'} ({c.normalizedPhone})
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      data-testid="btn-launch-outbound-demo"
                      onClick={() => {
                        if (activeOutboundDemoCustomer) {
                          onStartOutboundDemo(activeOutboundDemoCustomer);
                        }
                      }}
                      disabled={!isGoogleAuthed || !geminiReady || !activeOutboundDemoCustomer}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 transition-colors"
                    >
                      <Mic className="h-3.5 w-3.5" />
                      Start Outbound Call Demo
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="inbound-demo-phone"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    Simulated Caller Phone Number
                  </label>
                  <input
                    id="inbound-demo-phone"
                    type="text"
                    value={demoCallerPhone}
                    onChange={(e) => setDemoCallerPhone(e.target.value)}
                    placeholder="+919820012345"
                    className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  data-testid="btn-launch-inbound-demo"
                  onClick={() => onStartInboundDemo(demoCallerPhone.trim() || '+919820012345')}
                  disabled={!isGoogleAuthed || !geminiReady}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 transition-colors"
                >
                  <Mic className="h-3.5 w-3.5" />
                  Start Inbound Booking Demo
                </button>
                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  {isGoogleAuthed
                    ? 'Saves confirmed bookings immediately to Inbound Bookings and syncs to your Bookings tab when a sheet is connected.'
                    : 'Sign in with Google first to launch the live Inbound Booking Demo.'}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-6 space-y-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-900">
                Pacing &amp; Indian Telecom Compliance
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                Applied on both dashboard queueing and backend call verification.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="call-gap-select"
                className="block text-xs font-medium text-zinc-700"
              >
                Gap Between Bulk Calls
              </label>
              <select
                id="call-gap-select"
                value={config.gapSeconds}
                onChange={(e) =>
                  onUpdateConfig({ gapSeconds: Number(e.target.value) })
                }
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
              >
                <option value={15}>15 seconds</option>
                <option value={30}>30 seconds (Recommended)</option>
                <option value={45}>45 seconds</option>
                <option value={60}>60 seconds</option>
              </select>
            </div>

            <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={config.respectDndColumn}
                onChange={(e) =>
                  onUpdateConfig({ respectDndColumn: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 accent-zinc-900"
              />
              <span className="text-xs text-zinc-700 leading-relaxed">
                Enforce DND &amp; Consent columns from the Google Sheet (automatically blocks rows marked DND = Yes or Consent = No).
              </span>
            </label>

            <div className="border-t border-zinc-100 pt-3 text-xs text-zinc-500 leading-relaxed">
              Duplicate-call protection is always active on the backend: previously called rows require explicit retry authorization before dialing again.
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-zinc-900">
                  Indian Telephony Provider (Exotel)
                </h2>
                <p className="mt-1 text-xs text-zinc-500">
                  One endpoint powers both Outbound and direct Inbound ExoPhone calls.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleTestExotel()}
                disabled={!isGoogleAuthed || isTestingExotel}
                title={
                  isGoogleAuthed
                    ? 'Verify live Exotel API credentials and regional cluster without placing a call'
                    : 'Sign in with Google first to test Exotel connectivity'
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {isTestingExotel ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {isTestingExotel ? 'Testing...' : 'Test Exotel'}
              </button>
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-zinc-500">Server Telephony Status</dt>
                <dd
                  className={
                    capabilities?.exotel.configured
                      ? 'font-medium text-emerald-700'
                      : 'font-medium text-red-700'
                  }
                >
                  {capabilities?.exotel.configured ? 'Configured' : 'Missing Secrets'}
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
                  {capabilities?.geminiConfigured ? 'Configured' : 'Missing Secret'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-zinc-500">ExoPhone (Outbound &amp; Inbound)</dt>
                <dd className="font-mono text-zinc-900 tabular-nums">
                  {capabilities?.exotel.callerId || 'Sign in to view'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-zinc-500">Exotel Voicebot App ID</dt>
                <dd className="font-mono text-zinc-900 tabular-nums">
                  {capabilities?.exotel.appId || 'Sign in to view'}
                </dd>
              </div>
            </dl>

            {exotelDiag && (
              <div
                className={`rounded-md border px-3 py-2.5 text-xs leading-relaxed ${
                  exotelDiag.reachable
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                <p className="font-medium">
                  {exotelDiag.reachable
                    ? `Connected (${exotelDiag.workingSubdomain})`
                    : `Connection issue (HTTP ${exotelDiag.httpStatus})`}
                </p>
                <p className="mt-1">{exotelDiag.message}</p>
              </div>
            )}

            {exotelDiagError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                {exotelDiagError}
              </div>
            )}

            {capabilities?.exotel.voicebotWsUrl && (
              <div className="border-t border-zinc-100 pt-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-700">
                    Dual-Mode Voicebot WebSocket URL
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyWsUrl}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-[11px] text-zinc-700 break-all">
                  {capabilities.exotel.voicebotWsUrl}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

