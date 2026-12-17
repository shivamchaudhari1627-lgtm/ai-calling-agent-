import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquare,
  Save,
  Send,
  Sparkles,
  Square,
  Users,
} from 'lucide-react';
import type {
  CallHistoryEntry,
  ConversationLanguage,
  InterestedCustomerRecord,
  SheetCustomer,
  WhatsAppAudienceTarget,
  WhatsAppAutomationConfig,
  WhatsAppStatusResponse,
} from '../types/calling';
import {
  buildAudienceLabel,
  buildDefaultWhatsAppConfig,
  buildSafeWaMeUrl,
  extractCourseHintFromCustomer,
  getDefaultWhatsAppBulkTemplate,
  normalizeWhatsAppDigits,
  renderWhatsAppMessage,
  selectWhatsAppAudience,
} from '../utils/whatsapp';

interface WhatsAppViewProps {
  customers: SheetCustomer[];
  interestedRecords: InterestedCustomerRecord[];
  callHistory: CallHistoryEntry[];
  connectedSheetTitle: string | null;
  isGoogleAuthed: boolean;
  defaultLanguage: ConversationLanguage;
  whatsappStatus: WhatsAppStatusResponse | null;
  isLoadingStatus: boolean;
  preselectedPhone?: string | null;
  onClearPreselectedPhone?: () => void;
  onSaveConfig: (nextConfig: Partial<WhatsAppAutomationConfig>) => Promise<void>;
  onDraftTemplate: (params: {
    goal: string;
    language: ConversationLanguage;
    triggerType: 'bulk' | 'completed' | 'missed' | 'booking';
  }) => Promise<string>;
  onSendBulk: (params: {
    recipients: Array<{
      name: string;
      phone: string;
      company?: string;
      location?: string;
      course?: string;
      summary?: string;
      extraFields?: Record<string, string>;
    }>;
    messageTemplate: string;
    delayMs?: number;
    useApprovedTemplate?: boolean;
    templateName?: string;
    templateLanguageCode?: string;
  }) => Promise<{ sentCount: number; failedCount: number; skippedCount: number; aborted: boolean }>;
  onStopBulk: () => Promise<void>;
  onSendSingle: (params: {
    phone: string;
    customerName: string;
    messageText: string;
    manualDispatch?: boolean;
    templateName?: string;
    templateLanguageCode?: string;
  }) => Promise<{ ok: boolean; error?: string | null }>;
  onGoogleSignIn: () => void;
  onGoToSheetSettings: () => void;
}

const AUDIENCE_OPTIONS: WhatsAppAudienceTarget[] = [
  'everyone',
  'pending',
  'completed',
  'missed',
  'interested',
  'men',
  'women',
];

const PLACEHOLDER_TOKENS = [
  '{name}',
  '{course}',
  '{summary}',
  '{company}',
  '{location}',
  '{phone}',
];

const TRIGGER_LABELS: Record<string, string> = {
  'bulk-campaign': 'Bulk Auto',
  'post-call-completed': 'Post-Call',
  'post-call-missed': 'Missed Call',
  'post-call-interested': 'Interested Lead',
  'inbound-booking': 'Inbound Booking',
};

export const WhatsAppView: React.FC<WhatsAppViewProps> = ({
  customers,
  interestedRecords,
  callHistory,
  connectedSheetTitle,
  isGoogleAuthed,
  defaultLanguage,
  whatsappStatus,
  isLoadingStatus,
  preselectedPhone,
  onClearPreselectedPhone,
  onSaveConfig,
  onDraftTemplate,
  onSendBulk,
  onStopBulk,
  onSendSingle,
  onGoogleSignIn,
  onGoToSheetSettings,
}) => {
  const [audience, setAudience] = useState<WhatsAppAudienceTarget>('everyone');
  const [localConfig, setLocalConfig] = useState<WhatsAppAutomationConfig>(() =>
    whatsappStatus?.config ?? buildDefaultWhatsAppConfig(defaultLanguage)
  );
  const [draftLanguage, setDraftLanguage] = useState<ConversationLanguage>(defaultLanguage);
  const [draftGoal, setDraftGoal] = useState(
    'Parul University admission counselling follow-up and official brochure link'
  );
  const [isDrafting, setIsDrafting] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configSavedNotice, setConfigSavedNotice] = useState(false);

  const [isBulkSending, setIsBulkSending] = useState(false);
  const [bulkBanner, setBulkBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // When server gateway is not set, build an interactive 1-click wa.me batch dispatch queue
  const [manualQueueOpen, setManualQueueOpen] = useState(false);
  const [dispatchedPhones, setDispatchedPhones] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (whatsappStatus?.config) {
      setLocalConfig(whatsappStatus.config);
    }
  }, [whatsappStatus?.config]);

  useEffect(() => {
    if (preselectedPhone) {
      setManualQueueOpen(true);
    }
  }, [preselectedPhone]);

  const interestedPhones = useMemo(() => {
    const set = new Set<string>();
    for (const r of interestedRecords) {
      const d = normalizeWhatsAppDigits(r.phone);
      if (d) set.add(d);
    }
    for (const h of callHistory) {
      if (h.interestAnalysis?.interested) {
        const d = normalizeWhatsAppDigits(h.phone);
        if (d) set.add(d);
      }
    }
    return set;
  }, [interestedRecords, callHistory]);

  const summaryByPhone = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of callHistory) {
      const d = normalizeWhatsAppDigits(h.phone);
      if (d && h.summary && !map.has(d)) {
        map.set(d, h.summary);
      }
    }
    return map;
  }, [callHistory]);

  const audienceCounts = useMemo(() => {
    const opts = {
      respectDndColumn: localConfig.respectDndColumn,
      interestedPhones,
    };
    return {
      everyone: selectWhatsAppAudience(customers, 'everyone', opts),
      pending: selectWhatsAppAudience(customers, 'pending', opts),
      completed: selectWhatsAppAudience(customers, 'completed', opts),
      missed: selectWhatsAppAudience(customers, 'missed', opts),
      interested: selectWhatsAppAudience(customers, 'interested', opts),
      men: selectWhatsAppAudience(customers, 'men', opts),
      women: selectWhatsAppAudience(customers, 'women', opts),
    };
  }, [customers, localConfig.respectDndColumn, interestedPhones]);

  const selectedRecipients = useMemo(() => {
    const base = audienceCounts[audience];
    if (preselectedPhone) {
      const targetDigits = normalizeWhatsAppDigits(preselectedPhone);
      const matched = customers.filter(
        (c) => normalizeWhatsAppDigits(c.normalizedPhone || c.phone) === targetDigits
      );
      if (matched.length > 0) return matched;
    }
    return base;
  }, [audienceCounts, audience, preselectedPhone, customers]);

  const sampleRecipient = selectedRecipients[0] ?? customers[0] ?? null;

  const previewText = useMemo(() => {
    if (!sampleRecipient) {
      return renderWhatsAppMessage(localConfig.bulkTemplateText, {
        name: 'Rohan Deshmukh',
        phone: '+919876543210',
        company: 'Parul University',
        location: 'Vadodara',
        course: 'B.Tech CSE',
        summary: 'Interested in admission fee and hostel details.',
      });
    }
    const digits = normalizeWhatsAppDigits(sampleRecipient.normalizedPhone || sampleRecipient.phone);
    return renderWhatsAppMessage(localConfig.bulkTemplateText, {
      name: sampleRecipient.name,
      phone: sampleRecipient.normalizedPhone || sampleRecipient.phone,
      company: sampleRecipient.company,
      location: sampleRecipient.location,
      course: extractCourseHintFromCustomer(sampleRecipient),
      summary: summaryByPhone.get(digits) || '',
      extraFields: sampleRecipient.extraFields,
    });
  }, [sampleRecipient, localConfig.bulkTemplateText, summaryByPhone]);

  const gatewayConfigured = Boolean(whatsappStatus?.configured);
  const logs = whatsappStatus?.logs ?? [];
  const stats = whatsappStatus?.stats ?? { totalSent: 0, totalFailed: 0, postCallSent: 0 };

  const handleSaveRules = async () => {
    setErrorMsg(null);
    setIsSavingConfig(true);
    try {
      await onSaveConfig(localConfig);
      setConfigSavedNotice(true);
      window.setTimeout(() => setConfigSavedNotice(false), 2500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save WhatsApp rules.');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleGenerateDraft = async () => {
    if (!isGoogleAuthed) {
      onGoogleSignIn();
      return;
    }
    setErrorMsg(null);
    setIsDrafting(true);
    try {
      const msg = await onDraftTemplate({
        goal: draftGoal,
        language: draftLanguage,
        triggerType: 'bulk',
      });
      if (msg.trim()) {
        setLocalConfig((prev) => ({ ...prev, bulkTemplateText: msg.trim() }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not draft WhatsApp message.');
    } finally {
      setIsDrafting(false);
    }
  };

  const handleLaunchBulkSend = async () => {
    setErrorMsg(null);
    setBulkBanner(null);

    if (!isGoogleAuthed) {
      onGoogleSignIn();
      return;
    }
    if (selectedRecipients.length === 0) {
      setErrorMsg('No valid non-DND recipients match the selected audience.');
      return;
    }

    // If no Cloud API / Twilio / Webhook is configured yet on server, open the built-in wa.me queue
    if (!gatewayConfigured) {
      setManualQueueOpen(true);
      setBulkBanner(
        `Prepared ${selectedRecipients.length} personalized WhatsApp messages in the 1-click wa.me queue below.`
      );
      return;
    }

    setIsBulkSending(true);
    try {
      await onSaveConfig(localConfig);
      const payloadRecipients = selectedRecipients.map((c) => {
        const digits = normalizeWhatsAppDigits(c.normalizedPhone || c.phone);
        return {
          name: c.name || 'Customer',
          phone: c.normalizedPhone || c.phone,
          company: c.company,
          location: c.location,
          course: extractCourseHintFromCustomer(c),
          summary: summaryByPhone.get(digits) || '',
          extraFields: c.extraFields,
        };
      });
      const res = await onSendBulk({
        recipients: payloadRecipients,
        messageTemplate: localConfig.bulkTemplateText,
        delayMs: localConfig.delayBetweenMessagesMs,
        useApprovedTemplate: localConfig.useApprovedTemplate,
        templateName: localConfig.templateName,
        templateLanguageCode: localConfig.templateLanguageCode,
      });
      setBulkBanner(
        res.aborted
          ? `Stopped batch after sending ${res.sentCount} messages (${res.failedCount} failed).`
          : `WhatsApp batch complete: ${res.sentCount} sent · ${res.failedCount} failed · ${res.skippedCount} skipped.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Automated WhatsApp broadcast failed.');
    } finally {
      setIsBulkSending(false);
    }
  };

  const handleMarkManualDispatched = async (customer: SheetCustomer, text: string) => {
    const digits = normalizeWhatsAppDigits(customer.normalizedPhone || customer.phone);
    setDispatchedPhones((prev) => new Set([...prev, digits]));
    try {
      await onSendSingle({
        phone: customer.normalizedPhone || customer.phone,
        customerName: customer.name || 'Customer',
        messageText: text,
        manualDispatch: true,
      });
    } catch {
      // non-fatal when logging manual link click
    }
  };

  const insertPlaceholder = (token: string) => {
    setLocalConfig((prev) => ({
      ...prev,
      bulkTemplateText: `${prev.bulkTemplateText}${prev.bulkTemplateText.endsWith(' ') ? '' : ' '}${token}`,
    }));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            WhatsApp Auto-Messenger
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Send personalized WhatsApp messages to all Google Sheet leads at once or trigger automatic follow-ups after every call ends.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isBulkSending ? (
            <button
              type="button"
              onClick={() => void onStopBulk()}
              className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Sending
            </button>
          ) : (
            <button
              type="button"
              data-testid="btn-whatsapp-send-all"
              onClick={() => void handleLaunchBulkSend()}
              disabled={selectedRecipients.length === 0 || isLoadingStatus}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              {gatewayConfigured
                ? `Auto Message All (${selectedRecipients.length})`
                : `Prepare WhatsApp All (${selectedRecipients.length})`}
            </button>
          )}
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-zinc-200 rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-r border-zinc-200 lg:border-b-0">
          <div className="text-xs text-zinc-500">WhatsApp Sent</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {stats.totalSent}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 tabular-nums">
            {stats.postCallSent} automatic post-call
          </div>
        </div>

        <div className="px-5 py-4 border-b border-zinc-200 lg:border-b-0 lg:border-r">
          <div className="text-xs text-zinc-500">Selected Audience</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {selectedRecipients.length}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500">
            {preselectedPhone ? 'Single lead selected' : buildAudienceLabel(audience)}
          </div>
        </div>

        <div className="px-5 py-4 border-r border-zinc-200">
          <div className="text-xs text-zinc-500">Auto After Call</div>
          <div
            className={`mt-1 text-lg font-semibold ${
              localConfig.autoSendAfterCall ? 'text-emerald-700' : 'text-zinc-600'
            }`}
          >
            {localConfig.autoSendAfterCall ? 'Enabled' : 'Manual Only'}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500">
            {localConfig.autoSendAfterCall
              ? 'Triggers automatically on call end'
              : 'Enable below for post-call follow-up'}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs text-zinc-500">Delivery Gateway</div>
          <div
            className={`mt-1 text-sm font-semibold truncate ${
              gatewayConfigured ? 'text-emerald-700' : 'text-amber-700'
            }`}
            title={whatsappStatus?.senderDisplay || 'Not connected'}
          >
            {gatewayConfigured
              ? whatsappStatus?.provider === 'meta-cloud'
                ? 'Meta Cloud API'
                : whatsappStatus?.provider === 'twilio'
                  ? 'Twilio WhatsApp'
                  : 'Custom Webhook'
              : 'wa.me Quick Queue'}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 truncate">
            {whatsappStatus?.senderDisplay || 'Add API key for background send'}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
        >
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {bulkBanner && (
        <div className="flex items-center gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>{bulkBanner}</span>
        </div>
      )}

      {/* Bulk WhatsApp Campaign Composer */}
      <section className="rounded-lg border border-zinc-200 bg-white p-5 space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-zinc-500 shrink-0" />
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              Bulk WhatsApp Broadcast
            </h2>
            {connectedSheetTitle && (
              <span className="text-xs text-zinc-500">· Synced from {connectedSheetTitle}</span>
            )}
          </div>

          {preselectedPhone && onClearPreselectedPhone && (
            <button
              type="button"
              onClick={onClearPreselectedPhone}
              className="text-xs font-medium text-zinc-700 hover:text-zinc-900 underline whitespace-nowrap"
            >
              Switch back to Group Audience ({audienceCounts[audience].length})
            </button>
          )}
        </div>

        {!connectedSheetTitle && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-md border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-600">
            <span>
              Connect your Google Sheet first to load all student / customer phone numbers for bulk WhatsApp sending.
            </span>
            <button
              type="button"
              onClick={onGoToSheetSettings}
              className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-medium text-zinc-900 hover:bg-zinc-100 whitespace-nowrap self-start sm:self-auto"
            >
              Connect Sheet
            </button>
          </div>
        )}

        {/* Audience Selector */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-zinc-700">Target Audience</div>
          <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-zinc-100 p-1 w-fit">
            {AUDIENCE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onClearPreselectedPhone?.();
                  setAudience(opt);
                }}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  !preselectedPhone && audience === opt
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {buildAudienceLabel(opt)} ({audienceCounts[opt].length})
              </button>
            ))}
          </div>
        </div>

        {/* Message Template + Gemini AI Assistant + Live Preview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="wa-bulk-message" className="text-xs font-medium text-zinc-700">
                WhatsApp Message Template
              </label>
              <button
                type="button"
                onClick={() =>
                  setLocalConfig((prev) => ({
                    ...prev,
                    bulkTemplateText: getDefaultWhatsAppBulkTemplate(draftLanguage),
                  }))
                }
                className="text-xs text-zinc-500 hover:text-zinc-900 whitespace-nowrap"
              >
                Reset to {draftLanguage} Default
              </button>
            </div>

            <textarea
              id="wa-bulk-message"
              rows={4}
              value={localConfig.bulkTemplateText}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, bulkTemplateText: e.target.value }))
              }
              placeholder="Write your personalized WhatsApp message using {name}, {course}, {summary}..."
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-zinc-500 mr-1">Insert variable:</span>
              {PLACEHOLDER_TOKENS.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => insertPlaceholder(tok)}
                  className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] text-zinc-700 hover:bg-zinc-100 hover:border-zinc-300 transition-colors"
                >
                  {tok}
                </button>
              ))}
            </div>

            {/* Gemini AI Template Drafter */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
              <input
                type="text"
                value={draftGoal}
                onChange={(e) => setDraftGoal(e.target.value)}
                aria-label="WhatsApp template goal"
                placeholder="Describe what you want to say (e.g. Parul University scholarship reminder)"
                className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
              />
              <select
                value={draftLanguage}
                onChange={(e) => setDraftLanguage(e.target.value as ConversationLanguage)}
                aria-label="Draft language"
                className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
              >
                <option value="Hinglish">Hinglish</option>
                <option value="Hindi">Hindi</option>
                <option value="English">English</option>
              </select>
              <button
                type="button"
                onClick={() => void handleGenerateDraft()}
                disabled={isDrafting}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap"
              >
                {isDrafting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-zinc-600" />
                )}
                Draft with Gemini
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between rounded-md border border-zinc-200 bg-zinc-50/70 p-4 space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span className="font-medium text-zinc-700">Live Personalized Preview</span>
                <span className="truncate max-w-[160px]">
                  {sampleRecipient ? sampleRecipient.name || sampleRecipient.phone : 'Sample Lead'}
                </span>
              </div>
              <div className="rounded-md border border-zinc-200 bg-white p-3.5 text-xs text-zinc-800 leading-relaxed whitespace-pre-wrap">
                {previewText}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-zinc-200/80 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-600">Delay between auto sends</span>
                <select
                  value={localConfig.delayBetweenMessagesMs}
                  onChange={(e) =>
                    setLocalConfig((prev) => ({
                      ...prev,
                      delayBetweenMessagesMs: Number(e.target.value),
                    }))
                  }
                  className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs text-zinc-900"
                >
                  <option value={600}>0.6s</option>
                  <option value={1200}>1.2s (Recommended)</option>
                  <option value={2500}>2.5s</option>
                  <option value={5000}>5.0s</option>
                </select>
              </div>

              <label className="flex items-center gap-2 text-zinc-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={localConfig.respectDndColumn}
                  onChange={(e) =>
                    setLocalConfig((prev) => ({ ...prev, respectDndColumn: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900"
                />
                <span>Skip DND-marked numbers automatically</span>
              </label>

              {whatsappStatus?.provider === 'meta-cloud' && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localConfig.useApprovedTemplate}
                      onChange={(e) =>
                        setLocalConfig((prev) => ({
                          ...prev,
                          useApprovedTemplate: e.target.checked,
                        }))
                      }
                      className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900"
                    />
                    <span>Send as Meta Approved Template (outside 24h window)</span>
                  </label>
                  {localConfig.useApprovedTemplate && (
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={localConfig.templateName}
                        onChange={(e) =>
                          setLocalConfig((prev) => ({ ...prev, templateName: e.target.value }))
                        }
                        placeholder="template_name"
                        className="col-span-2 rounded border border-zinc-300 bg-white px-2.5 py-1 font-mono text-xs text-zinc-900"
                      />
                      <input
                        type="text"
                        value={localConfig.templateLanguageCode}
                        onChange={(e) =>
                          setLocalConfig((prev) => ({
                            ...prev,
                            templateLanguageCode: e.target.value,
                          }))
                        }
                        placeholder="en / hi"
                        className="rounded border border-zinc-300 bg-white px-2.5 py-1 font-mono text-xs text-zinc-900"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Built-in 1-Click wa.me Queue (shown when no Cloud API token is configured or manually opened) */}
        {(manualQueueOpen || (!gatewayConfigured && selectedRecipients.length > 0)) && (
          <div className="border-t border-zinc-200 pt-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-900">
                  {gatewayConfigured
                    ? 'Direct WhatsApp Queue'
                    : '1-Click WhatsApp Queue (Zero-Setup wa.me Dispatch)'}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {gatewayConfigured
                    ? 'Open any individual customer directly in WhatsApp with pre-filled text, or use "Auto Message All" above for server-side dispatch.'
                    : 'To run unattended background broadcasts & post-call auto-WhatsApp, add WHATSAPP_ACCESS_TOKEN + WHATSAPP_PHONE_NUMBER_ID (Meta Cloud API) or Twilio credentials in Secrets. Right now you can message every selected lead in one click below.'}
                </p>
              </div>
              <span className="font-mono text-xs text-zinc-600 tabular-nums shrink-0">
                {dispatchedPhones.size}/{selectedRecipients.length} opened
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-zinc-100 rounded-md border border-zinc-200">
              {selectedRecipients.slice(0, 100).map((cust) => {
                const digits = normalizeWhatsAppDigits(cust.normalizedPhone || cust.phone);
                const msg = renderWhatsAppMessage(localConfig.bulkTemplateText, {
                  name: cust.name,
                  phone: cust.normalizedPhone || cust.phone,
                  company: cust.company,
                  location: cust.location,
                  course: extractCourseHintFromCustomer(cust),
                  summary: summaryByPhone.get(digits) || '',
                  extraFields: cust.extraFields,
                });
                const waUrl = buildSafeWaMeUrl(cust.normalizedPhone || cust.phone, msg);
                const isDone = dispatchedPhones.has(digits);

                return (
                  <div
                    key={cust.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 text-xs bg-white hover:bg-zinc-50/70"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-900 truncate">
                          {cust.name || 'Customer'}
                        </span>
                        <span className="text-zinc-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-zinc-600 tabular-nums">
                          {cust.normalizedPhone || cust.phone}
                        </span>
                      </div>
                      <p className="text-zinc-500 truncate">{msg}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {gatewayConfigured && (
                        <button
                          type="button"
                          onClick={() =>
                            void onSendSingle({
                              phone: cust.normalizedPhone || cust.phone,
                              customerName: cust.name || 'Customer',
                              messageText: msg,
                              templateName: localConfig.useApprovedTemplate
                                ? localConfig.templateName
                                : undefined,
                              templateLanguageCode: localConfig.templateLanguageCode,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-100 whitespace-nowrap"
                        >
                          <Send className="h-3 w-3" />
                          Auto Send
                        </button>
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => void handleMarkManualDispatched(cust, msg)}
                          className={`inline-flex items-center gap-1 rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            isDone
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'bg-zinc-900 text-white hover:bg-zinc-800'
                          }`}
                        >
                          {isDone ? (
                            <>
                              <Check className="h-3 w-3" />
                              Opened
                            </>
                          ) : (
                            <>
                              <ExternalLink className="h-3 w-3" />
                              Send on WhatsApp
                            </>
                          )}
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Post-Call Automatic WhatsApp Rules */}
      <section className="rounded-lg border border-zinc-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              Automatic Post-Call WhatsApp Follow-Up
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Automatically send a WhatsApp follow-up from the backend immediately after an AI voice call finishes (requires Meta Cloud API, Twilio WhatsApp, or Webhook configured on server).
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-800 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={localConfig.autoSendAfterCall}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, autoSendAfterCall: e.target.checked }))
                }
                className="h-4 w-4 rounded border-zinc-300 text-zinc-900"
              />
              <span>Auto-send after call ends</span>
            </label>

            <button
              type="button"
              onClick={() => void handleSaveRules()}
              disabled={isSavingConfig}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
            >
              {isSavingConfig ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : configSavedNotice ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {configSavedNotice ? 'Saved' : 'Save Auto-Rules'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-zinc-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={localConfig.sendOnCompleted}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, sendOnCompleted: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900"
            />
            <span>Completed Calls</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={localConfig.sendOnInterested}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, sendOnInterested: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900"
            />
            <span>Interested Leads</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={localConfig.sendOnMissed}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, sendOnMissed: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900"
            />
            <span>Missed / No Answer Calls</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={localConfig.sendOnInboundBooking}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, sendOnInboundBooking: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900"
            />
            <span>Inbound Booking Confirmed</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
          <div className="space-y-1.5">
            <label htmlFor="wa-completed-tpl" className="block text-xs font-medium text-zinc-700">
              Completed / Interested Call Template
            </label>
            <textarea
              id="wa-completed-tpl"
              rows={3}
              value={localConfig.completedCallTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, completedCallTemplate: e.target.value }))
              }
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none leading-relaxed"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="wa-missed-tpl" className="block text-xs font-medium text-zinc-700">
              Missed / No Answer Template
            </label>
            <textarea
              id="wa-missed-tpl"
              rows={3}
              value={localConfig.missedCallTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, missedCallTemplate: e.target.value }))
              }
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none leading-relaxed"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="wa-booking-tpl" className="block text-xs font-medium text-zinc-700">
              Inbound Booking Confirmation Template
            </label>
            <textarea
              id="wa-booking-tpl"
              rows={3}
              value={localConfig.bookingConfirmTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, bookingConfirmTemplate: e.target.value }))
              }
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none leading-relaxed"
            />
          </div>
        </div>
      </section>

      {/* Delivery Logs Table */}
      <section className="rounded-lg border border-zinc-200 bg-white">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-zinc-500" />
            <h2 className="font-display text-sm font-semibold text-zinc-900">
              WhatsApp Delivery Log
            </h2>
            <span className="text-xs text-zinc-500 tabular-nums">· {logs.length} recent</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500">
                <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Time (IST)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Recipient</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Phone</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Trigger</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Message</th>
                <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-zinc-500">
                    No WhatsApp messages dispatched yet. Click &ldquo;Auto Message All&rdquo; or &ldquo;Send on WhatsApp&rdquo; above to begin.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-zinc-50/70">
                    <td className="py-3 pl-5 pr-3 font-mono text-zinc-500 tabular-nums whitespace-nowrap">
                      {entry.timestamp}
                    </td>
                    <td className="py-3 px-3 font-medium text-zinc-900 whitespace-nowrap">
                      {entry.customerName}
                    </td>
                    <td className="py-3 px-3 font-mono text-zinc-700 tabular-nums whitespace-nowrap">
                      {entry.phone}
                    </td>
                    <td className="py-3 px-3 text-zinc-600 whitespace-nowrap">
                      {TRIGGER_LABELS[entry.trigger] || entry.trigger}
                    </td>
                    <td className="py-3 px-3 text-zinc-700 max-w-sm truncate" title={entry.messageText}>
                      {entry.messageText}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      {entry.status === 'sent' ? (
                        <span className="font-medium text-emerald-700">
                          Sent{entry.providerMessageId ? ` · ${entry.providerMessageId.slice(-8)}` : ''}
                        </span>
                      ) : entry.status === 'manual-link' ? (
                        <span className="font-medium text-zinc-700">Opened in wa.me</span>
                      ) : (
                        <span className="font-medium text-red-700" title={entry.error || 'Failed'}>
                          Failed{entry.error ? ` · ${entry.error.slice(0, 36)}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
