import React, { useState } from 'react';
import { Check, Copy, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import type {
  AgentConfig,
  ConversationLanguage,
  ExotelDiagnosticsResult,
  ServerCapabilities,
} from '../types/calling';
import {
  SUPPORTED_LANGUAGES,
  getDefaultPromptForLanguage,
} from '../utils/sheetSchema';
import { verifyExotelConnection } from '../services/googleSheetsClient';

interface VoiceSettingsViewProps {
  config: AgentConfig;
  capabilities: ServerCapabilities | null;
  isGoogleAuthed: boolean;
  onUpdateConfig: (partial: Partial<AgentConfig>) => void;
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
  onUpdateConfig,
}) => {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isTestingExotel, setIsTestingExotel] = useState(false);
  const [exotelDiag, setExotelDiag] = useState<ExotelDiagnosticsResult | null>(null);
  const [exotelDiagError, setExotelDiagError] = useState<string | null>(null);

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
    const prevDefault = getDefaultPromptForLanguage(config.language);
    const shouldReplacePrompt =
      !config.systemPrompt.trim() || config.systemPrompt.trim() === prevDefault.trim();
    onUpdateConfig({
      language,
      ...(shouldReplacePrompt
        ? { systemPrompt: getDefaultPromptForLanguage(language) }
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
          Voice & Script
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Configure the AI voice model, Hindi / English / Hinglish conversation script, call pacing, and Indian telephony compliance rules.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: AI Conversation Configuration */}
        <section className="xl:col-span-7 rounded-lg border border-zinc-200 bg-white p-6 flex flex-col gap-5">
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              AI Voice Model & Language
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              Audio streams directly between Exotel Voicebot (8 kHz PCM) and Gemini Live API.
            </p>
          </div>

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
                  className={`rounded px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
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

          <div className="flex-1 flex flex-col gap-2">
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
                Reset {config.language} default
              </button>
            </div>
            <textarea
              id="agent-script-textarea"
              rows={8}
              value={config.systemPrompt}
              onChange={(e) => onUpdateConfig({ systemPrompt: e.target.value })}
              className="w-full flex-1 min-h-[180px] rounded-md border border-zinc-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-zinc-800 focus:border-zinc-900 focus:outline-none"
            />
          </div>
        </section>

        {/* Right: Compliance, Pacing & Indian Telephony Details */}
        <section className="xl:col-span-5 space-y-5">
          <div className="rounded-lg border border-zinc-200 bg-white p-6 space-y-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-900">
                Pacing & Indian Telecom Compliance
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
                Enforce DND & Consent columns from the Google Sheet (automatically blocks rows marked DND = Yes or Consent = No).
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
                  Credentials stay strictly on the server in environment secrets.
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
                <dt className="text-zinc-500">Gemini Voice AI Key</dt>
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
                <dt className="text-zinc-500">Exotel Caller ID</dt>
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
                    Exotel Voicebot Applet WebSocket URL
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
