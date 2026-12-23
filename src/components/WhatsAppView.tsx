import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Loader2,
  MessageSquare,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Square,
  Unlink,
  Users,
} from 'lucide-react';
import type {
  CallHistoryEntry,
  ConversationLanguage,
  InterestedCustomerRecord,
  SheetCustomer,
  WhatsAppAudienceTarget,
  WhatsAppAutomationConfig,
  WhatsAppBroadcastJob,
  WhatsAppStatusResponse,
} from '../types/calling';
import {
  buildAudienceLabel,
  buildDefaultWhatsAppConfig,
  buildSafeWaMeUrl,
  extractCourseHintFromCustomer,
  getDefaultWhatsAppBulkTemplate,
  getDefaultWhatsAppInstantFollowUpTemplate,
  normalizeWhatsAppDigits,
  renderInstantFollowUpMessage,
  renderWhatsAppMessage,
  selectWhatsAppAudience,
  WHATSAPP_LOGS_SHEET_TAB_NAME,
} from '../utils/whatsapp';
import type { ConfirmDialogRequest } from './ui/ConfirmDialog';

interface WhatsAppViewProps {
  customers: SheetCustomer[];
  interestedRecords: InterestedCustomerRecord[];
  callHistory: CallHistoryEntry[];
  connectedSpreadsheetId: string | null;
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
  onStartQrLink: (forceFreshQr?: boolean) => Promise<void>;
  onDisconnectQrLink: () => Promise<void>;
  onSyncSheetLogs: () => Promise<{ inserted: number; updated: number } | null>;
  onSendBulk: (params: {
    recipients: Array<{
      name: string;
      phone: string;
      company?: string;
      location?: string;
      course?: string;
      summary?: string;
      dndBlocked?: boolean;
      extraFields?: Record<string, string>;
    }>;
    audienceLabel?: string;
    messageTemplate: string;
    delayMs?: number;
    spreadsheetId?: string;
    useApprovedTemplate?: boolean;
    templateName?: string;
    templateLanguageCode?: string;
  }) => Promise<{ started: boolean; job: WhatsAppBroadcastJob }>;
  onStopBulk: () => Promise<void>;
  onSendSingle: (params: {
    phone: string;
    customerName: string;
    messageText: string;
    manualDispatch?: boolean;
    templateName?: string;
    templateLanguageCode?: string;
    spreadsheetId?: string;
    dndBlocked?: boolean;
  }) => Promise<{ ok: boolean; error?: string | null }>;
  onPreviewFollowUp?: (params: {
    config?: Partial<WhatsAppAutomationConfig>;
    sampleName?: string;
    sampleSummary?: string;
    sampleBookingTime?: string;
  }) => Promise<{
    preview: string;
    callingWindowStatus?: {
      allowed: boolean;
      nextWindowStartIst: string;
      reason?: string;
    };
  }>;
  onGoogleSignIn: () => void;
  onGoToSheetSettings: () => void;
  onConfirmAction?: (req: ConfirmDialogRequest) => void;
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
  connectedSpreadsheetId,
  connectedSheetTitle,
  isGoogleAuthed,
  defaultLanguage,
  whatsappStatus,
  isLoadingStatus,
  preselectedPhone,
  onClearPreselectedPhone,
  onSaveConfig,
  onDraftTemplate,
  onStartQrLink,
  onDisconnectQrLink,
  onSyncSheetLogs,
  onSendBulk,
  onStopBulk,
  onSendSingle,
  onPreviewFollowUp,
  onGoogleSignIn,
  onGoToSheetSettings,
  onConfirmAction,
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

  const [followUpPreviewOpen, setFollowUpPreviewOpen] = useState(false);
  const [previewSampleName, setPreviewSampleName] = useState('Aarav Mehta');
  const [previewSampleSummary, setPreviewSampleSummary] = useState(
    'Interested in B.Tech CSE admissions; asked for campus visit and fee brochure.'
  );
  const [previewSampleBookingTime, setPreviewSampleBookingTime] = useState('Tomorrow 4:00 PM');
  const [serverPreviewText, setServerPreviewText] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  const [isLinkingQr, setIsLinkingQr] = useState(false);
  const [isDisconnectingQr, setIsDisconnectingQr] = useState(false);
  const [isStartingBulk, setIsStartingBulk] = useState(false);
  const [isSyncingLogs, setIsSyncingLogs] = useState(false);
  const [bulkBanner, setBulkBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [manualQueueOpen, setManualQueueOpen] = useState(false);
  const [dispatchedPhones, setDispatchedPhones] = useState<Set<string>>(() => new Set());
  const [logSearch, setLogSearch] = useState('');
  const [logPage, setLogPage] = useState(1);
  const logPageSize = 15;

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

  const webSession = whatsappStatus?.webSession ?? {
    status: 'unlinked' as const,
    qrDataUrl: null,
    qrUpdatedAt: null,
    connectedPhone: null,
    connectedName: null,
    connectedAt: null,
    lastError: null,
  };
  const gatewayConfigured = Boolean(whatsappStatus?.configured);
  const activeJob = whatsappStatus?.activeJob ?? null;
  const isJobRunning = activeJob?.status === 'running';
  const sheetInfo = whatsappStatus?.sheetInfo;
  const logs = whatsappStatus?.logs ?? [];
  const queueItems = whatsappStatus?.queue ?? [];
  const queuedCount =
    whatsappStatus?.queuedCount ?? queueItems.filter((q) => q.status === 'queued').length;
  const stats = whatsappStatus?.stats ?? { totalSent: 0, totalFailed: 0, postCallSent: 0 };

  const localInstantFollowUpPreview = useMemo(
    () =>
      renderInstantFollowUpMessage({
        template:
          localConfig.instantFollowUpTemplate ||
          getDefaultWhatsAppInstantFollowUpTemplate(defaultLanguage),
        name: previewSampleName,
        summary: localConfig.includeAiSummary !== false ? previewSampleSummary : '',
        booking:
          localConfig.includeBookingConfirm !== false && previewSampleBookingTime.trim()
            ? {
                bookingId: 'BK-DEMO',
                customerName: previewSampleName,
                phone: '+919876543210',
                equipmentItem: 'Consultation / Demo',
                detailsQuantity: '1',
                preferredDateTime: previewSampleBookingTime,
                bookingStatus: 'Confirmed',
                createdAt: new Date().toISOString(),
              }
            : null,
        includeBookingConfirm: localConfig.includeBookingConfirm !== false,
        locationLink: localConfig.locationLink,
        paymentLink: localConfig.paymentLink,
        brochureLink: localConfig.brochureLink,
      }),
    [
      localConfig.instantFollowUpTemplate,
      localConfig.includeAiSummary,
      localConfig.includeBookingConfirm,
      localConfig.locationLink,
      localConfig.paymentLink,
      localConfig.brochureLink,
      defaultLanguage,
      previewSampleName,
      previewSampleSummary,
      previewSampleBookingTime,
    ]
  );

  const handleOpenFollowUpPreview = async () => {
    setFollowUpPreviewOpen((prev) => !prev);
    if (!onPreviewFollowUp || followUpPreviewOpen) return;
    setIsLoadingPreview(true);
    try {
      const res = await onPreviewFollowUp({
        config: localConfig,
        sampleName: previewSampleName,
        sampleSummary: previewSampleSummary,
        sampleBookingTime: previewSampleBookingTime,
      });
      setServerPreviewText(res.preview);
    } catch {
      setServerPreviewText(null);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleRefreshFollowUpPreview = async () => {
    if (!onPreviewFollowUp) return;
    setIsLoadingPreview(true);
    try {
      const res = await onPreviewFollowUp({
        config: localConfig,
        sampleName: previewSampleName,
        sampleSummary: previewSampleSummary,
        sampleBookingTime: previewSampleBookingTime,
      });
      setServerPreviewText(res.preview);
    } catch {
      setServerPreviewText(null);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.customerName.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        l.messageText.toLowerCase().includes(q)
    );
  }, [logs, logSearch]);

  const totalLogPages = Math.max(1, Math.ceil(filteredLogs.length / logPageSize));
  const safeLogPage = Math.min(logPage, totalLogPages);
  const pagedLogs = filteredLogs.slice(
    (safeLogPage - 1) * logPageSize,
    safeLogPage * logPageSize
  );

  const progressPct =
    activeJob && activeJob.total > 0
      ? Math.min(100, Math.round((activeJob.processed / activeJob.total) * 100))
      : 0;

  const sheetTabUrl =
    connectedSpreadsheetId && sheetInfo?.sheetGid !== null && sheetInfo?.sheetGid !== undefined
      ? `https://docs.google.com/spreadsheets/d/${connectedSpreadsheetId}/edit#gid=${sheetInfo.sheetGid}`
      : connectedSpreadsheetId
        ? `https://docs.google.com/spreadsheets/d/${connectedSpreadsheetId}/edit`
        : null;

  const handleLinkQrClick = async (forceFresh: boolean = false) => {
    if (!isGoogleAuthed) {
      onGoogleSignIn();
      return;
    }
    setErrorMsg(null);
    setIsLinkingQr(true);
    try {
      await onStartQrLink(forceFresh);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start WhatsApp QR session.');
    } finally {
      setIsLinkingQr(false);
    }
  };

  const handleDisconnectClick = async () => {
    setErrorMsg(null);
    setIsDisconnectingQr(true);
    try {
      await onDisconnectQrLink();
      setBulkBanner('WhatsApp device disconnected from this server.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to disconnect WhatsApp.');
    } finally {
      setIsDisconnectingQr(false);
    }
  };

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

  const executeBulkSend = async () => {
    setIsStartingBulk(true);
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
          dndBlocked: Boolean(c.dndBlocked),
          extraFields: c.extraFields,
        };
      });
      const res = await onSendBulk({
        recipients: payloadRecipients,
        audienceLabel: preselectedPhone ? 'Single Lead' : buildAudienceLabel(audience),
        messageTemplate: localConfig.bulkTemplateText,
        delayMs: localConfig.delayBetweenMessagesMs,
        spreadsheetId: connectedSpreadsheetId || undefined,
        useApprovedTemplate: localConfig.useApprovedTemplate,
        templateName: localConfig.templateName,
        templateLanguageCode: localConfig.templateLanguageCode,
      });
      setBulkBanner(
        `Started background broadcast to ${res.job.total} recipients. Track live status in the progress table below.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Automated WhatsApp broadcast failed.');
    } finally {
      setIsStartingBulk(false);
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

    if (!gatewayConfigured) {
      setErrorMsg(
        'Scan the WhatsApp QR code below first to send directly from this web app, or open the manual wa.me queue.'
      );
      return;
    }

    if (onConfirmAction) {
      const targetLabel = preselectedPhone ? '1 lead' : `${selectedRecipients.length} recipients`;
      onConfirmAction({
        title: 'Confirm WhatsApp Broadcast',
        description: `Send personalized WhatsApp messages in the background to ${targetLabel} (${
          preselectedPhone ? 'Single Lead' : buildAudienceLabel(audience)
        }) using ${Math.round(localConfig.delayBetweenMessagesMs / 100) / 10}s spacing? Delivery status will be logged to your Google Sheet.`,
        confirmLabel: `Send to ${selectedRecipients.length}`,
        onConfirm: executeBulkSend,
      });
      return;
    }

    await executeBulkSend();
  };

  const handleManualSyncSheet = async () => {
    if (!isGoogleAuthed) {
      onGoogleSignIn();
      return;
    }
    if (!connectedSpreadsheetId) {
      onGoToSheetSettings();
      return;
    }
    setErrorMsg(null);
    setIsSyncingLogs(true);
    try {
      const res = await onSyncSheetLogs();
      if (res) {
        setBulkBanner(
          `Synced "${WHATSAPP_LOGS_SHEET_TAB_NAME}" tab in Google Sheets (${res.inserted} added, ${res.updated} updated).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync WhatsApp Logs to Sheet.');
    } finally {
      setIsSyncingLogs(false);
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
        spreadsheetId: connectedSpreadsheetId || undefined,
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

  const providerLabel = gatewayConfigured
    ? whatsappStatus?.provider === 'whatsapp-web-qr'
      ? 'WhatsApp Web QR'
      : whatsappStatus?.provider === 'meta-cloud'
        ? 'Meta Cloud API'
        : whatsappStatus?.provider === 'twilio'
          ? 'Twilio WhatsApp'
          : 'Custom Webhook'
    : 'Not Linked';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
            WhatsApp Auto-Messenger
          </h2>
          <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#C7C7CC]">
            Link your WhatsApp via QR code inside the app to broadcast messages in the background and log every delivery in Google Sheets.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isJobRunning ? (
            <button
              type="button"
              onClick={() => void onStopBulk()}
              className="inline-flex h-11 items-center gap-1.5 rounded-full bg-red-600 px-5 text-xs font-medium text-white hover:bg-red-700 transition-colors whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Broadcast
            </button>
          ) : (
            <button
              type="button"
              data-testid="btn-whatsapp-send-all"
              onClick={() => void handleLaunchBulkSend()}
              disabled={selectedRecipients.length === 0 || isLoadingStatus || isStartingBulk}
              className="vd-btn-primary h-11 px-5 text-xs"
            >
              {isStartingBulk ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>
                {gatewayConfigured
                  ? `Send Broadcast (${selectedRecipients.length})`
                  : `Link QR to Broadcast (${selectedRecipients.length})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Column KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">WhatsApp Sent</div>
          <div className="mt-3 font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {stats.totalSent}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E] tabular-nums">
            {stats.postCallSent} automatic post-call
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Selected Audience</div>
          <div className="mt-3 font-display text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
            {selectedRecipients.length}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E]">
            {preselectedPhone ? 'Single lead selected' : buildAudienceLabel(audience)}
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Auto After Call</div>
          <div
            className={`mt-3 font-display text-2xl font-semibold ${
              localConfig.autoSendAfterCall
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#8A8A8E]'
            }`}
          >
            {localConfig.autoSendAfterCall ? 'Enabled' : 'Manual Only'}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E]">
            {localConfig.autoSendAfterCall
              ? 'Triggers automatically on call end'
              : 'Enable below for post-call follow-up'}
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Delivery Gateway</div>
          <div
            className={`mt-3 font-display text-xl font-semibold truncate ${
              gatewayConfigured
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#F2511F]'
            }`}
            title={whatsappStatus?.senderDisplay || 'Not connected'}
          >
            {providerLabel}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E] truncate">
            {webSession.status === 'connected'
              ? webSession.connectedPhone || webSession.connectedName
              : whatsappStatus?.senderDisplay || 'Scan QR below to send directly'}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {bulkBanner && (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{bulkBanner}</span>
        </div>
      )}

      {/* WhatsApp QR Device Linking Card */}
      <section className="vd-card p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-xl">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-[#F2511F] shrink-0" />
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Direct WhatsApp Device Link (QR Scan)
              </h3>
              {webSession.status === 'connected' && (
                <span className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Connected
                </span>
              )}
              {webSession.status === 'connecting' && (
                <span className="inline-flex items-center rounded-full border border-[#F2511F]/25 bg-[#F2511F]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#F2511F]">
                  Connecting...
                </span>
              )}
            </div>

            {webSession.status === 'connected' ? (
              <div className="space-y-1.5 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                <p>
                  Linked account:{' '}
                  <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                    {webSession.connectedName || 'WhatsApp Business / Mobile'}
                  </span>
                  {webSession.connectedPhone && (
                    <span className="font-mono text-[#8A8A8E]"> · {webSession.connectedPhone}</span>
                  )}
                </p>
                <p className="text-[#8A8A8E]">
                  Direct broadcasts and automatic post-call WhatsApp messages are dispatched straight from your linked number in the background.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                <p>
                  Scan a QR code with your phone to send WhatsApp broadcasts directly from this app without opening external windows or buying third-party API plans.
                </p>
                <p className="text-[#8A8A8E]">
                  On WhatsApp Mobile:{' '}
                  <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                    Settings / Menu → Linked Devices → Link a Device
                  </span>
                  .
                </p>
              </div>
            )}

            {webSession.lastError && (
              <p className="text-xs text-red-600 dark:text-red-400 pt-1">{webSession.lastError}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-2">
              {webSession.status === 'connected' ? (
                <button
                  type="button"
                  onClick={() => void handleDisconnectClick()}
                  disabled={isDisconnectingQr}
                  className="vd-btn-secondary h-10 px-4 text-xs"
                >
                  {isDisconnectingQr ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Unlink className="h-3.5 w-3.5" />
                  )}
                  <span>Disconnect Device</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="btn-whatsapp-link-qr"
                    onClick={() => void handleLinkQrClick(false)}
                    disabled={isLinkingQr}
                    className="vd-btn-primary h-10 px-4 text-xs"
                  >
                    {isLinkingQr || webSession.status === 'connecting' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Smartphone className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {webSession.status === 'qr_ready' ? 'Refresh QR Code' : 'Link WhatsApp (QR Code)'}
                    </span>
                  </button>
                  {webSession.status === 'qr_ready' && (
                    <button
                      type="button"
                      onClick={() => void handleLinkQrClick(true)}
                      disabled={isLinkingQr}
                      className="vd-btn-secondary h-10 px-4 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Reset Pairing</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {webSession.status === 'qr_ready' && webSession.qrDataUrl && (
            <div className="flex flex-col items-center gap-2 shrink-0">
              <img
                src={webSession.qrDataUrl}
                alt="WhatsApp Link QR Code"
                className="h-44 w-44 rounded-2xl border border-black/8 bg-white p-2"
              />
              <span className="text-[11px] text-[#8A8A8E]">
                Scan in WhatsApp Linked Devices
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Live Background Broadcast Progress Table */}
      {activeJob && (
        <section className="vd-card p-6 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Live Broadcast Progress
                </h3>
                <span className="text-xs text-[#8A8A8E]">· {activeJob.audienceLabel}</span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    activeJob.status === 'running'
                      ? 'border-[#F2511F]/25 bg-[#F2511F]/12 text-[#F2511F]'
                      : activeJob.status === 'completed'
                        ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : activeJob.status === 'stopped'
                          ? 'border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                          : 'border-red-500/25 bg-red-500/12 text-red-700 dark:text-red-300'
                  }`}
                >
                  {activeJob.status === 'running'
                    ? 'Sending in background'
                    : activeJob.status === 'completed'
                      ? 'Completed'
                      : activeJob.status === 'stopped'
                        ? 'Stopped'
                        : 'Failed'}
                </span>
              </div>
              <div className="font-mono text-xs text-[#8A8A8E] tabular-nums">
                {activeJob.processed}/{activeJob.total} processed · {activeJob.sent} sent ·{' '}
                {activeJob.failed} failed · {activeJob.skipped} skipped
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeJob.status === 'running' && (
                <button
                  type="button"
                  onClick={() => void onStopBulk()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-red-600 px-4 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap"
                >
                  <Square className="h-3 w-3" />
                  Stop Broadcast
                </button>
              )}
              {sheetTabUrl && activeJob.sheetSyncStatus === 'synced' && (
                <a
                  href={sheetTabUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vd-btn-secondary h-9 px-3.5 text-xs"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Open &ldquo;{WHATSAPP_LOGS_SHEET_TAB_NAME}&rdquo;</span>
                </a>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-2 w-full rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#F2511F] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            {activeJob.sheetSyncMessage && (
              <div
                className={`text-xs ${
                  activeJob.sheetSyncStatus === 'error'
                    ? 'text-red-600 dark:text-red-400'
                    : activeJob.sheetSyncStatus === 'synced'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[#8A8A8E]'
                }`}
              >
                {activeJob.sheetSyncMessage}
              </div>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto rounded-2xl border border-black/6 dark:border-white/8">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-[#FAF9F7] dark:bg-[#1D1D20] border-b border-black/6 dark:border-white/8">
                <tr className="text-xs font-medium text-[#8A8A8E]">
                  <th className="py-2.5 pl-4 pr-3 whitespace-nowrap">Recipient</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Phone</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Personalized Text</th>
                  <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">Delivery Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6 dark:divide-white/8 text-xs">
                {activeJob.items.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[#FAF9F7]/70 dark:hover:bg-white/3 transition-colors"
                  >
                    <td className="py-2.5 pl-4 pr-3 font-medium text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-nowrap">
                      {item.customerName}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#8A8A8E] tabular-nums whitespace-nowrap">
                      {item.phone}
                    </td>
                    <td
                      className="py-2.5 px-3 text-[#3A3A3C] dark:text-[#C7C7CC] max-w-xs truncate"
                      title={item.messageText}
                    >
                      {item.messageText}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                      {item.status === 'sent' ? (
                        <span className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          Sent
                        </span>
                      ) : item.status === 'sending' ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#F2511F]/25 bg-[#F2511F]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#F2511F]">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Sending...
                        </span>
                      ) : item.status === 'not_on_whatsapp' ? (
                        <span className="inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          Not on WhatsApp
                        </span>
                      ) : item.status === 'skipped' ? (
                        <span
                          className="inline-flex items-center rounded-full border border-black/8 dark:border-white/10 bg-black/5 dark:bg-white/10 px-2.5 py-0.5 text-[11px] text-[#8A8A8E]"
                          title={item.error || 'Skipped'}
                        >
                          Skipped{item.error ? ` · ${item.error}` : ''}
                        </span>
                      ) : item.status === 'failed' ? (
                        <span
                          className="inline-flex items-center rounded-full border border-red-500/25 bg-red-500/12 px-2.5 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-300"
                          title={item.error || 'Failed'}
                        >
                          Failed{item.error ? ` · ${item.error.slice(0, 32)}` : ''}
                        </span>
                      ) : (
                        <span className="text-[#8A8A8E]">Queued</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Bulk WhatsApp Campaign Composer */}
      <section className="vd-card p-6 space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#F2511F] shrink-0" />
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Bulk WhatsApp Broadcast
            </h3>
            {connectedSheetTitle && (
              <span className="text-xs text-[#8A8A8E]">· Synced from {connectedSheetTitle}</span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {preselectedPhone && onClearPreselectedPhone && (
              <button
                type="button"
                onClick={onClearPreselectedPhone}
                className="text-xs font-medium text-[#F2511F] hover:underline whitespace-nowrap"
              >
                Switch to Group ({audienceCounts[audience].length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setManualQueueOpen((prev) => !prev)}
              className="text-xs text-[#8A8A8E] hover:text-[#0B0B0C] dark:hover:text-white whitespace-nowrap"
            >
              {manualQueueOpen ? 'Hide wa.me Fallback' : 'Manual wa.me Queue'}
            </button>
          </div>
        </div>

        {!connectedSheetTitle && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] px-4 py-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
            <span>
              Connect your Google Sheet first to load all student / customer phone numbers for bulk WhatsApp sending.
            </span>
            <button
              type="button"
              onClick={onGoToSheetSettings}
              className="vd-btn-secondary h-9 px-3.5 text-xs self-start sm:self-auto"
            >
              Connect Sheet
            </button>
          </div>
        )}

        {/* Audience Selector */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
            Target Audience
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit">
            {AUDIENCE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onClearPreselectedPhone?.();
                  setAudience(opt);
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  !preselectedPhone && audience === opt
                    ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                    : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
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
              <label
                htmlFor="wa-bulk-message"
                className="text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
              >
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
                className="text-xs text-[#8A8A8E] hover:text-[#F2511F] whitespace-nowrap"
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
              className="w-full rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3.5 py-2.5 text-sm text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[#8A8A8E] mr-1">Insert variable:</span>
              {PLACEHOLDER_TOKENS.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => insertPlaceholder(tok)}
                  className="rounded-full border border-black/8 dark:border-white/12 bg-[#FAF9F7] dark:bg-[#1D1D20] px-2.5 py-0.5 font-mono text-[11px] text-[#3A3A3C] dark:text-[#C7C7CC] hover:border-[#F2511F]/40 transition-colors"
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
                className="vd-input flex-1 text-xs"
              />
              <select
                value={draftLanguage}
                onChange={(e) => setDraftLanguage(e.target.value as ConversationLanguage)}
                aria-label="Draft language"
                className="vd-input text-xs"
              >
                <option value="Hinglish">Hinglish</option>
                <option value="Hindi">Hindi</option>
                <option value="English">English</option>
              </select>
              <button
                type="button"
                onClick={() => void handleGenerateDraft()}
                disabled={isDrafting}
                className="vd-btn-secondary h-12 px-4 text-xs"
              >
                {isDrafting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#F2511F]" />
                )}
                <span>Draft with Gemini</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-4 space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#8A8A8E]">
                <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Live Personalized Preview
                </span>
                <span className="truncate max-w-[160px]">
                  {sampleRecipient ? sampleRecipient.name || sampleRecipient.phone : 'Sample Lead'}
                </span>
              </div>
              <div className="rounded-xl border border-black/6 dark:border-white/8 bg-white dark:bg-[#151517] p-3.5 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] leading-relaxed whitespace-pre-wrap">
                {previewText}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-black/6 dark:border-white/8 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#3A3A3C] dark:text-[#C7C7CC]">
                  Delay between sends (+jitter)
                </span>
                <select
                  value={localConfig.delayBetweenMessagesMs}
                  onChange={(e) =>
                    setLocalConfig((prev) => ({
                      ...prev,
                      delayBetweenMessagesMs: Number(e.target.value),
                    }))
                  }
                  className="rounded-lg border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-2.5 py-1.5 font-mono text-xs text-[#0B0B0C] dark:text-[#F5F5F7]"
                >
                  <option value={1500}>1.5s</option>
                  <option value={2500}>2.5s (Recommended)</option>
                  <option value={4000}>4.0s</option>
                  <option value={6000}>6.0s</option>
                </select>
              </div>

              <label className="flex items-center gap-2 text-[#3A3A3C] dark:text-[#C7C7CC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={localConfig.respectDndColumn}
                  onChange={(e) =>
                    setLocalConfig((prev) => ({ ...prev, respectDndColumn: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
                />
                <span>Skip DND-marked numbers automatically</span>
              </label>

              {whatsappStatus?.provider === 'meta-cloud' && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-[#3A3A3C] dark:text-[#C7C7CC] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localConfig.useApprovedTemplate}
                      onChange={(e) =>
                        setLocalConfig((prev) => ({
                          ...prev,
                          useApprovedTemplate: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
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
                        className="col-span-2 rounded-lg border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-2.5 py-1.5 font-mono text-xs"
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
                        className="rounded-lg border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-2.5 py-1.5 font-mono text-xs"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Optional Manual 1-Click wa.me Queue */}
        {manualQueueOpen && selectedRecipients.length > 0 && (
          <div className="border-t border-black/6 dark:border-white/8 pt-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Manual Individual Dispatch Queue
                </h4>
                <p className="text-xs text-[#8A8A8E] mt-0.5">
                  Send to one student directly via linked WhatsApp or open in WhatsApp app.
                </p>
              </div>
              <span className="font-mono text-xs text-[#8A8A8E] tabular-nums shrink-0">
                {dispatchedPhones.size}/{selectedRecipients.length} opened
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-black/6 dark:divide-white/8 rounded-2xl border border-black/6 dark:border-white/8">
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
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 text-xs bg-white dark:bg-[#151517] hover:bg-[#FAF9F7] dark:hover:bg-white/3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7] truncate">
                          {cust.name || 'Customer'}
                        </span>
                        <span className="text-[#8A8A8E]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-[#8A8A8E] tabular-nums">
                          {cust.normalizedPhone || cust.phone}
                        </span>
                      </div>
                      <p className="text-[#8A8A8E] truncate">{msg}</p>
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
                              spreadsheetId: connectedSpreadsheetId || undefined,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] px-3 py-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] whitespace-nowrap"
                        >
                          <Send className="h-3 w-3" />
                          Send Direct
                        </button>
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => void handleMarkManualDispatched(cust, msg)}
                          className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            isDone
                              ? 'border border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[#0B0B0C] dark:bg-white text-white dark:text-[#0B0B0C]'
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
                              wa.me Link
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
      <section className="vd-card p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Automatic Post-Call WhatsApp Follow-Up
            </h3>
            <p className="text-xs text-[#8A8A8E] mt-0.5">
              Automatically send a WhatsApp follow-up from your linked WhatsApp device right after each AI voice call finishes.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={localConfig.autoSendAfterCall}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, autoSendAfterCall: e.target.checked }))
                }
                className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
              />
              <span>Auto-send after call ends</span>
            </label>

            <button
              type="button"
              onClick={() => void handleSaveRules()}
              disabled={isSavingConfig}
              className="vd-btn-primary h-10 px-4 text-xs"
            >
              {isSavingConfig ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : configSavedNotice ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{configSavedNotice ? 'Saved' : 'Save Auto-Rules'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={localConfig.sendOnCompleted}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, sendOnCompleted: e.target.checked }))
              }
              className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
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
              className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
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
              className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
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
              className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
            />
            <span>Inbound Booking Confirmed</span>
          </label>
        </div>

        {/* Enriched Instant Follow-Up Blocks & Links */}
        <div className="rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Enriched Instant Follow-Up Blocks &amp; Calling-Window Guard
              </h4>
              <p className="text-[11px] text-[#8A8A8E] mt-0.5">
                Supports {'{name}'}, {'{summary}'}, {'{bookingTime}'}, {'{location}'}, {'{paymentLink}'}, and {'{brochureLink}'}. Outside IST calling hours, follow-ups queue safely until morning.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {queuedCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <Clock className="h-3 w-3" />
                  {queuedCount} queued for next IST window
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleOpenFollowUpPreview()}
                data-testid="btn-whatsapp-preview-followup"
                className="vd-btn-secondary h-9 px-3.5 text-xs"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{followUpPreviewOpen ? 'Hide Preview' : 'Preview Follow-Up'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={localConfig.includeAiSummary !== false}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, includeAiSummary: e.target.checked }))
                }
                className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
              />
              <span>Include AI call summary (customer language)</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={localConfig.includeBookingConfirm !== false}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, includeBookingConfirm: e.target.checked }))
                }
                className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
              />
              <span>Include booking confirmation block</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={localConfig.respectCallingWindow !== false}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, respectCallingWindow: e.target.checked }))
                }
                className="h-4 w-4 rounded border-black/20 accent-[#F2511F]"
              />
              <span>Queue outside IST calling window</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="wa-location-link"
                className="block text-[11px] font-medium text-[#8A8A8E]"
              >
                Location / Maps Link ({'{location}'})
              </label>
              <input
                id="wa-location-link"
                type="text"
                value={localConfig.locationLink ?? ''}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, locationLink: e.target.value }))
                }
                placeholder="https://maps.google.com/..."
                className="vd-input w-full h-10 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="wa-payment-link"
                className="block text-[11px] font-medium text-[#8A8A8E]"
              >
                UPI / Payment Link ({'{paymentLink}'})
              </label>
              <input
                id="wa-payment-link"
                type="text"
                value={localConfig.paymentLink ?? ''}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, paymentLink: e.target.value }))
                }
                placeholder="https://rzp.io/... or upi://..."
                className="vd-input w-full h-10 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="wa-brochure-link"
                className="block text-[11px] font-medium text-[#8A8A8E]"
              >
                Brochure / Catalog URL ({'{brochureLink}'})
              </label>
              <input
                id="wa-brochure-link"
                type="text"
                value={localConfig.brochureLink ?? ''}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, brochureLink: e.target.value }))
                }
                placeholder="https://example.com/brochure.pdf"
                className="vd-input w-full h-10 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="wa-instant-followup-tpl"
                className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
              >
                Instant Post-Call Follow-Up Template
              </label>
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                {[
                  '{name}',
                  '{summary}',
                  '{bookingTime}',
                  '{location}',
                  '{paymentLink}',
                  '{brochureLink}',
                ].map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() =>
                      setLocalConfig((prev) => {
                        const base =
                          prev.instantFollowUpTemplate ??
                          getDefaultWhatsAppInstantFollowUpTemplate(defaultLanguage);
                        return {
                          ...prev,
                          instantFollowUpTemplate: `${base}${base.endsWith(' ') || !base ? '' : ' '}${tok}`,
                        };
                      })
                    }
                    className="rounded-full border border-black/8 dark:border-white/12 bg-white dark:bg-[#151517] px-2 py-0.5 font-mono text-[10px] text-[#3A3A3C] dark:text-[#C7C7CC] hover:border-[#F2511F]/40"
                  >
                    {tok}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              id="wa-instant-followup-tpl"
              rows={3}
              value={
                localConfig.instantFollowUpTemplate ??
                getDefaultWhatsAppInstantFollowUpTemplate(defaultLanguage)
              }
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, instantFollowUpTemplate: e.target.value }))
              }
              className="w-full rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3 py-2 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none leading-relaxed"
            />
          </div>

          {followUpPreviewOpen && (
            <div className="rounded-xl border border-black/8 dark:border-white/10 bg-white dark:bg-[#151517] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Post-Call Follow-Up Message Preview
                </span>
                {onPreviewFollowUp && (
                  <button
                    type="button"
                    onClick={() => void handleRefreshFollowUpPreview()}
                    disabled={isLoadingPreview}
                    className="text-xs font-medium text-[#F2511F] hover:underline"
                  >
                    {isLoadingPreview ? 'Rendering...' : 'Refresh Server Preview'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                <input
                  type="text"
                  value={previewSampleName}
                  onChange={(e) => {
                    setPreviewSampleName(e.target.value);
                    setServerPreviewText(null);
                  }}
                  placeholder="Sample customer name"
                  className="vd-input h-9 text-xs"
                />
                <input
                  type="text"
                  value={previewSampleBookingTime}
                  onChange={(e) => {
                    setPreviewSampleBookingTime(e.target.value);
                    setServerPreviewText(null);
                  }}
                  placeholder="Sample booking time"
                  className="vd-input h-9 text-xs"
                />
                <input
                  type="text"
                  value={previewSampleSummary}
                  onChange={(e) => {
                    setPreviewSampleSummary(e.target.value);
                    setServerPreviewText(null);
                  }}
                  placeholder="Sample AI call summary"
                  className="vd-input h-9 text-xs"
                />
              </div>

              <div className="rounded-lg border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-3 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-pre-wrap leading-relaxed">
                {serverPreviewText || localInstantFollowUpPreview}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
          <div className="space-y-1.5">
            <label
              htmlFor="wa-completed-tpl"
              className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
            >
              Completed / Interested Call Template
            </label>
            <textarea
              id="wa-completed-tpl"
              rows={3}
              value={localConfig.completedCallTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, completedCallTemplate: e.target.value }))
              }
              className="w-full rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3 py-2 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none leading-relaxed"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="wa-missed-tpl"
              className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
            >
              Missed / No Answer Template
            </label>
            <textarea
              id="wa-missed-tpl"
              rows={3}
              value={localConfig.missedCallTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, missedCallTemplate: e.target.value }))
              }
              className="w-full rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3 py-2 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none leading-relaxed"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="wa-booking-tpl"
              className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
            >
              Inbound Booking Confirmation Template
            </label>
            <textarea
              id="wa-booking-tpl"
              rows={3}
              value={localConfig.bookingConfirmTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, bookingConfirmTemplate: e.target.value }))
              }
              className="w-full rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3 py-2 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none leading-relaxed"
            />
          </div>
        </div>
      </section>

      {/* Queued Outside Calling Window Section */}
      {queueItems.length > 0 && (
        <section className="vd-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-black/6 dark:border-white/8 px-6 py-4">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-600" />
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Queued Follow-Ups (Calling Window Guard)
              </h3>
              <span className="text-xs text-[#8A8A8E] tabular-nums">
                · {queuedCount} pending delivery
              </span>
            </div>
          </div>
          <div className="overflow-x-auto max-h-60">
            <table className="w-full border-collapse text-left">
              <thead className="bg-[#FAF9F7] dark:bg-[#1D1D20] border-b border-black/6 dark:border-white/8">
                <tr className="text-xs font-medium text-[#8A8A8E]">
                  <th className="py-2.5 pl-6 pr-3 whitespace-nowrap">Recipient</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Phone</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Scheduled (IST)</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Message</th>
                  <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6 dark:divide-white/8 text-xs">
                {queueItems.slice(0, 20).map((qItem) => (
                  <tr key={qItem.id}>
                    <td className="py-2.5 pl-6 pr-3 font-medium text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-nowrap">
                      {qItem.customerName}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums whitespace-nowrap">
                      {qItem.phone}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#8A8A8E] whitespace-nowrap">
                      {qItem.scheduledForIst}
                    </td>
                    <td
                      className="py-2.5 px-3 text-[#3A3A3C] dark:text-[#C7C7CC] max-w-xs truncate"
                      title={qItem.messageText}
                    >
                      {qItem.messageText}
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">
                      <span className="inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300 capitalize">
                        {qItem.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Delivery Logs Table */}
      <section className="vd-card overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/6 dark:border-white/8 px-6 py-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#F2511F]" />
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              WhatsApp Delivery Log
            </h3>
            <span className="text-xs text-[#8A8A8E] tabular-nums">· {logs.length} recent</span>
            {sheetInfo?.lastSyncedAt && (
              <span className="text-xs text-[#8A8A8E] hidden md:inline">
                · Sheet synced {sheetInfo.lastSyncedAt}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative w-full sm:w-52">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8A8A8E]" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setLogPage(1);
                }}
                aria-label="Search WhatsApp delivery logs"
                placeholder="Search logs..."
                className="vd-input h-10 w-full pl-9 pr-3 text-xs"
              />
            </div>

            {sheetTabUrl && sheetInfo?.sheetExists && (
              <a
                href={sheetTabUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="vd-btn-secondary h-10 px-3.5 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Sheet Tab</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => void handleManualSyncSheet()}
              disabled={isSyncingLogs}
              className="vd-btn-secondary h-10 px-3.5 text-xs"
            >
              {isSyncingLogs ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              <span>Sync Sheet Logs</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[520px]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#FAF9F7] dark:bg-[#1D1D20] border-b border-black/6 dark:border-white/8">
              <tr className="text-xs font-medium text-[#8A8A8E]">
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">Time (IST)</th>
                <th className="py-3 px-3 whitespace-nowrap">Recipient</th>
                <th className="py-3 px-3 whitespace-nowrap">Phone</th>
                <th className="py-3 px-3 whitespace-nowrap">Trigger</th>
                <th className="py-3 px-3 whitespace-nowrap">Message</th>
                <th className="py-3 px-3 whitespace-nowrap">Sheet</th>
                <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6 dark:divide-white/8 text-xs">
              {pagedLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-[#8A8A8E]">
                    {logs.length === 0
                      ? 'No WhatsApp messages dispatched yet. Link your WhatsApp QR code above and click "Send Broadcast" to begin.'
                      : 'No delivery logs match your search.'}
                  </td>
                </tr>
              ) : (
                pagedLogs.map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-[#FAF9F7]/70 dark:hover:bg-white/3 transition-colors"
                  >
                    <td className="py-3.5 pl-6 pr-3 font-mono text-[#8A8A8E] tabular-nums whitespace-nowrap">
                      {entry.timestamp}
                    </td>
                    <td className="py-3.5 px-3 font-medium text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-nowrap">
                      {entry.customerName}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums whitespace-nowrap">
                      {entry.phone}
                    </td>
                    <td className="py-3.5 px-3 text-[#8A8A8E] whitespace-nowrap">
                      {TRIGGER_LABELS[entry.trigger] || entry.trigger}
                    </td>
                    <td
                      className="py-3.5 px-3 text-[#3A3A3C] dark:text-[#C7C7CC] max-w-sm truncate"
                      title={entry.messageText}
                    >
                      {entry.messageText}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      {entry.sheetSynced ? (
                        <span className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          Synced
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-black/8 dark:border-white/10 bg-black/5 dark:bg-white/10 px-2.5 py-0.5 text-[11px] text-[#8A8A8E]">
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                      {entry.status === 'sent' ? (
                        <span className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          Sent{entry.providerMessageId ? ` · ${entry.providerMessageId.slice(-8)}` : ''}
                        </span>
                      ) : entry.status === 'queued' ? (
                        <span className="inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          Queued (Outside IST Window)
                        </span>
                      ) : entry.status === 'not_on_whatsapp' ? (
                        <span className="inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          Not on WhatsApp
                        </span>
                      ) : entry.status === 'manual-link' ? (
                        <span className="inline-flex items-center rounded-full border border-black/8 dark:border-white/10 bg-black/5 dark:bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
                          Opened in wa.me
                        </span>
                      ) : entry.status === 'skipped' ? (
                        <span
                          className="inline-flex items-center rounded-full border border-black/8 dark:border-white/10 bg-black/5 dark:bg-white/10 px-2.5 py-0.5 text-[11px] text-[#8A8A8E]"
                          title={entry.error || 'Skipped'}
                        >
                          Skipped{entry.error ? ` · ${entry.error.slice(0, 32)}` : ''}
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center rounded-full border border-red-500/25 bg-red-500/12 px-2.5 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-300"
                          title={entry.error || 'Failed'}
                        >
                          Failed{entry.error ? ` · ${entry.error.slice(0, 32)}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {filteredLogs.length > logPageSize && (
          <div className="flex items-center justify-between border-t border-black/6 dark:border-white/8 px-6 py-3 text-xs text-[#8A8A8E]">
            <span className="tabular-nums">
              Page {safeLogPage} of {totalLogPages} · {filteredLogs.length} logs
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeLogPage <= 1}
                onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={safeLogPage >= totalLogPages}
                onClick={() => setLogPage((p) => Math.min(totalLogPages, p + 1))}
                aria-label="Next page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
