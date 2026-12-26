import React, { useMemo, useState } from 'react';
import { Check, Copy, Loader2, Mic, RefreshCw, RotateCcw } from 'lucide-react';
import type {
  AgentConfig,
  ConversationLanguage,
  TelephonyDiagnosticsResult,
  InboundUseCaseMode,
  ServerCapabilities,
  SheetCustomer,
} from '../types/calling';
import {
  SUPPORTED_LANGUAGES,
  getDefaultPromptForLanguage,
} from '../utils/sheetSchema';
import {
  formatCallableIndianNumber,
  getDefaultInboundGreetingForLanguage,
  getDefaultInboundPromptForLanguage,
} from '../utils/inboundBookings';
import { verifyTelephonyConnection } from '../services/googleSheetsClient';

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

  const [copiedUrl, setCopiedUrl] = useState<'dynamic' | 'wss' | null>(null);
  const [isTestingTelephony, setIsTestingTelephony] = useState(false);
  const [telephonyDiag, setTelephonyDiag] = useState<TelephonyDiagnosticsResult | null>(null);
  const [telephonyDiagError, setTelephonyDiagError] = useState<string | null>(null);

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

  const handleTestTelephony = async () => {
    setIsTestingTelephony(true);
    setTelephonyDiagError(null);
    try {
      const result = await verifyTelephonyConnection();
      setTelephonyDiag(result);
    } catch (err) {
      setTelephonyDiag(null);
      setTelephonyDiagError(
        err instanceof Error ? err.message : 'Unable to verify Plivo connection.'
      );
    } finally {
      setIsTestingTelephony(false);
    }
  };

  const handleLanguageChange = (language: ConversationLanguage) => {
    const prevOutboundDefault = getDefaultPromptForLanguage(config.language);
    const tplOptions = {
      businessName: config.inboundBusinessName,
      useCase: config.inboundUseCase,
    };
    const prevInboundGreetingDefault = getDefaultInboundGreetingForLanguage(
      config.language,
      tplOptions
    );
    const prevInboundPromptDefault = getDefaultInboundPromptForLanguage(
      config.language,
      tplOptions
    );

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
        ? { inboundGreeting: getDefaultInboundGreetingForLanguage(language, tplOptions) }
        : {}),
      ...(shouldReplaceInboundPrompt
        ? { inboundPrompt: getDefaultInboundPromptForLanguage(language, tplOptions) }
        : {}),
    });
  };

  const handleInboundUseCaseChange = (nextMode: InboundUseCaseMode) => {
    const prevOptions = {
      businessName: config.inboundBusinessName,
      useCase: config.inboundUseCase,
    };
    const nextOptions = {
      businessName: config.inboundBusinessName,
      useCase: nextMode,
    };
    const prevGreetingDefault = getDefaultInboundGreetingForLanguage(
      config.language,
      prevOptions
    );
    const prevPromptDefault = getDefaultInboundPromptForLanguage(config.language, prevOptions);

    const shouldReplaceGreeting =
      !config.inboundGreeting.trim() ||
      config.inboundGreeting.trim() === prevGreetingDefault.trim();
    const shouldReplacePrompt =
      !config.inboundPrompt.trim() ||
      config.inboundPrompt.trim() === prevPromptDefault.trim();

    onUpdateConfig({
      inboundUseCase: nextMode,
      ...(shouldReplaceGreeting
        ? { inboundGreeting: getDefaultInboundGreetingForLanguage(config.language, nextOptions) }
        : {}),
      ...(shouldReplacePrompt
        ? { inboundPrompt: getDefaultInboundPromptForLanguage(config.language, nextOptions) }
        : {}),
    });
  };

  const handleLoadInboundPresetTemplate = () => {
    const options = {
      businessName: config.inboundBusinessName,
      useCase: config.inboundUseCase,
    };
    onUpdateConfig({
      inboundGreeting: getDefaultInboundGreetingForLanguage(config.language, options),
      inboundPrompt: getDefaultInboundPromptForLanguage(config.language, options),
    });
  };

  const handleCopyTelephonyUrl = async (url: string | undefined, kind: 'dynamic' | 'wss') => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(kind);
      window.setTimeout(() => setCopiedUrl(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const geminiReady = Boolean(capabilities?.geminiConfigured);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
          Voice &amp; Script
        </h2>
        <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#C7C7CC]">
          Configure the AI voice model, Outbound &amp; Inbound Booking conversation scripts, live browser voice demos, and Indian telephony compliance rules.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: AI Conversation Configuration */}
        <section className="xl:col-span-7 vd-card p-6 flex flex-col gap-5">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              AI Voice Model &amp; Dual-Mode Scripts
            </h3>
            <p className="mt-1 text-xs text-[#8A8A8E]">
              The same Plivo Audio Stream WebSocket automatically switches between Outbound Campaign Mode and Inbound Booking Mode based on call metadata.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
                Conversation Language
              </span>
              <div className="inline-flex items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8">
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => handleLanguageChange(lang)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      config.language === lang
                        ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                        : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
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
                className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
              >
                Voice Preset
              </label>
              <select
                id="voice-preset-select"
                value={config.voiceName}
                onChange={(e) => onUpdateConfig({ voiceName: e.target.value })}
                className="vd-input w-full text-xs"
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
          <div className="border-t border-black/6 dark:border-white/8 pt-5 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div
                aria-label="Script mode"
                className="inline-flex items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit"
              >
                <button
                  type="button"
                  data-testid="script-tab-outbound"
                  onClick={() => setScriptTab('outbound')}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    scriptTab === 'outbound'
                      ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  Outbound Script
                </button>
                <button
                  type="button"
                  data-testid="script-tab-inbound"
                  onClick={() => setScriptTab('inbound')}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    scriptTab === 'inbound'
                      ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                      : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                  }`}
                >
                  Inbound Booking Script
                </button>
              </div>

              {scriptTab === 'inbound' && isGoogleAuthed && (
                <span className="text-[11px] text-[#8A8A8E]">
                  {isSavingInboundConfig
                    ? 'Syncing to live Plivo server...'
                    : inboundConfigSavedAt
                      ? `Synced for live Plivo calls · ${inboundConfigSavedAt}`
                      : 'Auto-synced to live Plivo calls'}
                </span>
              )}
            </div>

            {scriptTab === 'outbound' ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="agent-script-textarea"
                    className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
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
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#8A8A8E] hover:text-[#F2511F]"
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
                  className="w-full min-h-[200px] rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3.5 py-3 text-sm leading-relaxed text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none"
                />
                <p className="text-[11px] text-[#8A8A8E] leading-relaxed">
                  Automatically uses the verified student name and sheet details from each Google Sheet row (supports <span className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7]">{'{name}'}</span> or <span className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7]">[Student Name]</span> placeholders), asks one question at a time, avoids repetition, and never fabricates university fees or stats.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                      Inbound Line Status
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#8A8A8E]">
                      {config.inboundEnabled
                        ? 'Live callers dialing your Plivo number can book reservations or buy items.'
                        : 'Inbound line is paused. Callers hear a polite callback message.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.inboundEnabled}
                    data-testid="voice-toggle-inbound-enabled"
                    onClick={() => onUpdateConfig({ inboundEnabled: !config.inboundEnabled })}
                    className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-medium transition-colors ${
                      config.inboundEnabled
                        ? 'border-[#0B0B0C] bg-[#0B0B0C] text-white dark:border-white dark:bg-white dark:text-[#0B0B0C]'
                        : 'border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] text-[#3A3A3C] dark:text-[#C7C7CC]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        config.inboundEnabled ? 'bg-emerald-400 dark:bg-emerald-600' : 'bg-[#8A8A8E]'
                      }`}
                    />
                    <span>{config.inboundEnabled ? 'Active' : 'Paused'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="inbound-business-name"
                      className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                    >
                      Business / Brand Name
                    </label>
                    <input
                      id="inbound-business-name"
                      type="text"
                      value={config.inboundBusinessName}
                      onChange={(e) =>
                        onUpdateConfig({ inboundBusinessName: e.target.value })
                      }
                      placeholder="e.g., Vaani Bistro / Vaani Store"
                      className="vd-input w-full text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
                        Inbound Mode Preset
                      </span>
                      <button
                        type="button"
                        onClick={handleLoadInboundPresetTemplate}
                        className="text-[11px] font-medium text-[#8A8A8E] hover:text-[#F2511F]"
                      >
                        Load preset template
                      </button>
                    </div>
                    <div className="inline-flex w-full items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8">
                      {(
                        [
                          { id: 'both', label: 'Both' },
                          { id: 'reservation', label: 'Reservations' },
                          { id: 'order', label: 'Orders' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleInboundUseCaseChange(opt.id)}
                          className={`flex-1 rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            config.inboundUseCase === opt.id
                              ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                              : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="inbound-greeting-input"
                      className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                    >
                      Inbound Greeting (Spoken Immediately on Answer)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({
                          inboundGreeting: getDefaultInboundGreetingForLanguage(config.language, {
                            businessName: config.inboundBusinessName,
                            useCase: config.inboundUseCase,
                          }),
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#8A8A8E] hover:text-[#F2511F]"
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
                    className="vd-input w-full text-sm"
                  />
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="inbound-catalog-textarea"
                    className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                  >
                    Items, Pricing &amp; Reservation Slots (Optional Authoritative Catalog)
                  </label>
                  <textarea
                    id="inbound-catalog-textarea"
                    rows={4}
                    value={config.inboundCatalogOrMenu}
                    onChange={(e) => onUpdateConfig({ inboundCatalogOrMenu: e.target.value })}
                    placeholder={
                      'Examples:\n- Table Reservation: Lunch 12 PM - 3 PM, Dinner 7 PM - 11 PM (2-10 guests)\n- Veg Thali ₹299 | Paneer Tikka ₹349 | Cold Coffee ₹149\n- Commercial Treadmill Pro ₹42,000 (2-day delivery)'
                    }
                    className="w-full min-h-[104px] rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3.5 py-2.5 text-xs leading-relaxed text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none"
                  />
                  <p className="text-[11px] text-[#8A8A8E] leading-relaxed">
                    The AI quotes only prices, menu items, and reservation slots listed here—never fabricating pricing or stock.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="inbound-script-textarea"
                      className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                    >
                      Inbound Reservation &amp; Order Instructions
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({
                          inboundPrompt: getDefaultInboundPromptForLanguage(config.language, {
                            businessName: config.inboundBusinessName,
                            useCase: config.inboundUseCase,
                          }),
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#8A8A8E] hover:text-[#F2511F]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset {config.language} default
                    </button>
                  </div>
                  <textarea
                    id="inbound-script-textarea"
                    rows={6}
                    value={config.inboundPrompt}
                    onChange={(e) => onUpdateConfig({ inboundPrompt: e.target.value })}
                    className="w-full min-h-[150px] rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3.5 py-3 text-sm leading-relaxed text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none"
                  />
                  <p className="text-[11px] text-[#8A8A8E] leading-relaxed">
                    Collects Customer Name, Reservation / Product Item, Quantity / Party Size / Delivery Details, and Preferred Date &amp; Time, invokes <span className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7]">save_inbound_booking</span> on confirmation, and disconnects gracefully.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Live Voice Demo Mode Toggle, Compliance & Plivo Details */}
        <section className="xl:col-span-5 space-y-5">
          {/* Live Voice Demo Card */}
          <div className="vd-card p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Interactive Browser Voice Demo
              </h3>
              <p className="mt-1 text-xs text-[#8A8A8E]">
                Test both Outbound Campaign calls and Inbound Booking calls live with Gemini voice before dialing customers.
              </p>
            </div>

            <div
              aria-label="Voice demo mode"
              className="grid grid-cols-2 gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8"
            >
              <button
                type="button"
                data-testid="demo-mode-outbound"
                onClick={() => setDemoMode('outbound')}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  demoMode === 'outbound'
                    ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                    : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                }`}
              >
                Outbound Call Demo
              </button>
              <button
                type="button"
                data-testid="demo-mode-inbound"
                onClick={() => setDemoMode('inbound')}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  demoMode === 'inbound'
                    ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                    : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                }`}
              >
                Inbound Booking Demo
              </button>
            </div>

            {demoMode === 'outbound' ? (
              <div className="space-y-3">
                {eligibleOutboundDemoCustomers.length === 0 ? (
                  <p className="text-xs text-[#8A8A8E] leading-relaxed">
                    Connect a Google Sheet with at least one valid, non-DND customer row to test the Outbound Call Demo.
                  </p>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="outbound-demo-customer-select"
                        className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                      >
                        Customer Record from Connected Sheet
                      </label>
                      <select
                        id="outbound-demo-customer-select"
                        value={activeOutboundDemoCustomer?.id || ''}
                        onChange={(e) => setSelectedCustomerId(e.target.value)}
                        className="vd-input w-full text-xs"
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
                      className="vd-btn-primary w-full h-11 text-xs"
                    >
                      <Mic className="h-3.5 w-3.5" />
                      <span>Start Outbound Call Demo</span>
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="inbound-demo-phone"
                    className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
                  >
                    Simulated Caller Phone Number
                  </label>
                  <input
                    id="inbound-demo-phone"
                    type="text"
                    value={demoCallerPhone}
                    onChange={(e) => setDemoCallerPhone(e.target.value)}
                    placeholder="+919820012345"
                    className="vd-input w-full font-mono text-xs"
                  />
                </div>
                <button
                  type="button"
                  data-testid="btn-launch-inbound-demo"
                  onClick={() => onStartInboundDemo(demoCallerPhone.trim() || '+919820012345')}
                  disabled={!isGoogleAuthed || !geminiReady}
                  className="vd-btn-primary w-full h-11 text-xs"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>Start Inbound Booking Demo</span>
                </button>
                <p className="text-[11px] text-[#8A8A8E] leading-relaxed">
                  {isGoogleAuthed
                    ? 'Saves confirmed bookings immediately to Inbound Bookings and syncs to your Bookings tab when a sheet is connected.'
                    : 'Sign in with Google first to launch the live Inbound Booking Demo.'}
                </p>
              </div>
            )}
          </div>

          <div className="vd-card p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Pacing &amp; Indian Telecom Compliance
              </h3>
              <p className="mt-1 text-xs text-[#8A8A8E]">
                Applied on both dashboard queueing and backend call verification.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="call-gap-select"
                className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
              >
                Gap Between Bulk Calls
              </label>
              <select
                id="call-gap-select"
                value={config.gapSeconds}
                onChange={(e) =>
                  onUpdateConfig({ gapSeconds: Number(e.target.value) })
                }
                className="vd-input w-full text-xs"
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
                className="mt-0.5 h-4 w-4 rounded border-black/20 accent-[#F2511F]"
              />
              <span className="text-xs text-[#3A3A3C] dark:text-[#C7C7CC] leading-relaxed">
                Enforce DND &amp; Consent columns from the Google Sheet (automatically blocks rows marked DND = Yes or Consent = No).
              </span>
            </label>

            <div className="border-t border-black/6 dark:border-white/8 pt-3 text-xs text-[#8A8A8E] leading-relaxed">
              Duplicate-call protection is always active on the backend: previously called rows require explicit retry authorization before dialing again.
            </div>
          </div>

          <div className="vd-card p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Telephony Provider (Plivo)
                </h3>
                <p className="mt-1 text-xs text-[#8A8A8E]">
                  One bidirectional PCM16 stream powers both Outbound and direct Inbound Plivo calls.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleTestTelephony()}
                disabled={!isGoogleAuthed || isTestingTelephony}
                title={
                  isGoogleAuthed
                    ? 'Verify live Plivo API credentials and account balance without placing a call'
                    : 'Sign in with Google first to test Plivo connectivity'
                }
                className="vd-btn-secondary h-9 px-3.5 text-xs shrink-0"
              >
                {isTestingTelephony ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>{isTestingTelephony ? 'Testing...' : 'Test Plivo'}</span>
              </button>
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#8A8A8E]">Server Telephony Status</dt>
                <dd
                  className={
                    capabilities?.telephony.configured
                      ? 'font-medium text-emerald-600 dark:text-emerald-400'
                      : 'font-medium text-red-600 dark:text-red-400'
                  }
                >
                  {capabilities?.telephony.configured ? 'Configured' : 'Missing Credentials'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#8A8A8E]">Inbound Calling Status</dt>
                <dd
                  className={
                    config.inboundEnabled
                      ? 'font-medium text-emerald-600 dark:text-emerald-400'
                      : 'font-medium text-[#8A8A8E]'
                  }
                >
                  {config.inboundEnabled ? 'Active' : 'Paused'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#8A8A8E]">WebSocket Secret (PLIVO_WS_SECRET)</dt>
                <dd
                  className={
                    capabilities?.telephony.wsSecretConfigured
                      ? 'font-medium text-emerald-600 dark:text-emerald-400'
                      : 'font-medium text-[#F2511F]'
                  }
                >
                  {capabilities
                    ? capabilities.telephony.wsSecretConfigured
                      ? 'Configured'
                      : 'Missing Secret'
                    : 'Sign in to check'}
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
                  {capabilities?.geminiConfigured ? 'Configured' : 'Missing Secret'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#8A8A8E]">Plivo Number (Outbound &amp; Inbound)</dt>
                <dd className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
                  {formatCallableIndianNumber(capabilities?.telephony.callerId).display ||
                    capabilities?.telephony.callerId ||
                    'Sign in to view'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#8A8A8E]">Audio Stream Sample Rate</dt>
                <dd className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
                  {capabilities?.telephony.sampleRate
                    ? `${capabilities.telephony.sampleRate} Hz PCM16`
                    : '16000 Hz PCM16'}
                </dd>
              </div>
            </dl>

            {telephonyDiag && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                  telephonyDiag.reachable
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-red-500/20 bg-red-500/8 text-red-700 dark:text-red-300'
                }`}
              >
                <p className="font-medium">
                  {telephonyDiag.reachable
                    ? `Connected (${telephonyDiag.apiHost})`
                    : `Connection issue (HTTP ${telephonyDiag.httpStatus})`}
                </p>
                <p className="mt-1">{telephonyDiag.message}</p>
              </div>
            )}

            {telephonyDiagError && (
              <div className="rounded-xl border border-red-500/20 bg-red-500/8 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                {telephonyDiagError}
              </div>
            )}

            {capabilities?.telephony.answerUrl && (
              <div className="border-t border-black/6 dark:border-white/8 pt-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
                    Plivo Answer URL (Returns &lt;Stream&gt; XML)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyTelephonyUrl(capabilities.telephony.answerUrl, 'dynamic')
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:text-[#F2511F]"
                  >
                    {copiedUrl === 'dynamic' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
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
                <div className="rounded-xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] px-3 py-2 font-mono text-[11px] text-[#3A3A3C] dark:text-[#C7C7CC] break-all">
                  {capabilities.telephony.answerUrl}
                </div>
              </div>
            )}

            {capabilities?.telephony.streamWsUrl && (
              <div className="border-t border-black/6 dark:border-white/8 pt-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
                    Dual-Mode Audio Stream WebSocket URL
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyTelephonyUrl(capabilities.telephony.streamWsUrl, 'wss')
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:text-[#F2511F]"
                  >
                    {copiedUrl === 'wss' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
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
                <div className="rounded-xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] px-3 py-2 font-mono text-[11px] text-[#3A3A3C] dark:text-[#C7C7CC] break-all">
                  {capabilities.telephony.streamWsUrl}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
