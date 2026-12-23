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
  Mail,
  RefreshCw,
  Save,
  Search,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
  Users,
} from 'lucide-react';
import type {
  CallHistoryEntry,
  ConversationLanguage,
  EmailAudienceTarget,
  EmailAutomationConfig,
  EmailBroadcastJob,
  EmailLogEntry,
  EmailProviderType,
  EmailStatusResponse,
  InterestedCustomerRecord,
  SheetCustomer,
} from '../types/calling';
import {
  buildDefaultEmailConfig,
  buildEmailAudienceLabel,
  buildSafeMailtoUrl,
  EMAIL_LOGS_SHEET_TAB_NAME,
  extractCustomerCourseHint,
  getDefaultEmailBulkBody,
  getDefaultEmailBulkSubject,
  getDefaultEmailCompletedBody,
  getDefaultEmailCompletedSubject,
  normalizeEmailAddress,
  renderEmailSubject,
  renderEmailText,
  renderInstantFollowUpEmail,
  selectEmailAudience,
} from '../utils/email';
import { normalizeWhatsAppDigits } from '../utils/whatsapp';
import type { ConfirmDialogRequest } from './ui/ConfirmDialog';

interface EmailViewProps {
  customers: SheetCustomer[];
  interestedRecords: InterestedCustomerRecord[];
  callHistory: CallHistoryEntry[];
  connectedSpreadsheetId: string | null;
  connectedSheetTitle: string | null;
  isGoogleAuthed: boolean;
  defaultLanguage: ConversationLanguage;
  emailStatus: EmailStatusResponse | null;
  isLoadingStatus: boolean;
  preselectedEmail?: string | null;
  onClearPreselectedEmail?: () => void;
  onSaveConfig: (nextConfig: Partial<EmailAutomationConfig>) => Promise<void>;
  onVerifySmtp: () => Promise<{
    ok: boolean;
    provider: EmailProviderType;
    hostDisplay: string;
    error: string | null;
    snapshot: EmailStatusResponse;
  }>;
  onSendTestEmail: (params: { toEmail?: string; recipientName?: string }) => Promise<{
    ok: boolean;
    entry?: EmailLogEntry;
    error?: string | null;
    snapshot: EmailStatusResponse;
  }>;
  onDraftTemplate: (params: {
    goal: string;
    language: ConversationLanguage;
    triggerType: 'bulk' | 'completed' | 'missed' | 'booking' | 'followup';
  }) => Promise<{ subject: string; message: string }>;
  onSyncSheetLogs: () => Promise<{ inserted: number; updated: number } | null>;
  onSendBulk: (params: {
    recipients: Array<{
      name: string;
      email: string;
      phone?: string;
      company?: string;
      location?: string;
      course?: string;
      summary?: string;
      dndBlocked?: boolean;
      extraFields?: Record<string, string>;
    }>;
    audienceLabel?: string;
    subjectTemplate: string;
    bodyTemplate: string;
    delayMs?: number;
    spreadsheetId?: string;
  }) => Promise<{ started: boolean; job: EmailBroadcastJob }>;
  onStopBulk: () => Promise<void>;
  onSendSingle: (params: {
    toEmail: string;
    customerName: string;
    phone?: string;
    subject: string;
    messageText: string;
    manualDispatch?: boolean;
    spreadsheetId?: string;
    dndBlocked?: boolean;
  }) => Promise<{ ok: boolean; error?: string | null }>;
  onPreviewFollowUp?: (params: {
    config?: Partial<EmailAutomationConfig>;
    sampleName?: string;
    sampleEmail?: string;
    sampleSummary?: string;
    sampleBookingTime?: string;
  }) => Promise<{
    subject: string;
    preview: string;
    html: string;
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

const AUDIENCE_OPTIONS: EmailAudienceTarget[] = [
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
  '{email}',
  '{phone}',
];

const TRIGGER_LABELS: Record<string, string> = {
  'bulk-campaign': 'Bulk Email',
  'post-call-completed': 'Post-Call',
  'post-call-missed': 'Missed Call',
  'post-call-interested': 'Interested Lead',
  'inbound-booking': 'Inbound Booking',
  'test-email': 'SMTP Test',
};

export const EmailView: React.FC<EmailViewProps> = ({
  customers,
  interestedRecords,
  callHistory,
  connectedSpreadsheetId,
  connectedSheetTitle,
  isGoogleAuthed,
  defaultLanguage,
  emailStatus,
  isLoadingStatus,
  preselectedEmail,
  onClearPreselectedEmail,
  onSaveConfig,
  onVerifySmtp,
  onSendTestEmail,
  onDraftTemplate,
  onSyncSheetLogs,
  onSendBulk,
  onStopBulk,
  onSendSingle,
  onPreviewFollowUp,
  onGoogleSignIn,
  onGoToSheetSettings,
  onConfirmAction,
}) => {
  const [audience, setAudience] = useState<EmailAudienceTarget>('everyone');
  const [localConfig, setLocalConfig] = useState<EmailAutomationConfig>(() =>
    emailStatus?.config ?? buildDefaultEmailConfig(defaultLanguage)
  );
  const [draftLanguage, setDraftLanguage] = useState<ConversationLanguage>(defaultLanguage);
  const [draftGoal, setDraftGoal] = useState(
    'Parul University admission counselling follow-up, brochure link, and callback schedule'
  );
  const [isDrafting, setIsDrafting] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configSavedNotice, setConfigSavedNotice] = useState(false);

  const [testEmailAddress, setTestEmailAddress] = useState('');
  const [isVerifyingSmtp, setIsVerifyingSmtp] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [smtpNotice, setSmtpNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [followUpPreviewOpen, setFollowUpPreviewOpen] = useState(false);
  const [previewFormat, setPreviewFormat] = useState<'text' | 'html'>('html');
  const [previewSampleName, setPreviewSampleName] = useState('Aarav Mehta');
  const [previewSampleSummary, setPreviewSampleSummary] = useState(
    'Interested in B.Tech CSE admissions; asked for campus visit and fee brochure.'
  );
  const [previewSampleBookingTime, setPreviewSampleBookingTime] = useState('Tomorrow 4:00 PM');
  const [serverPreview, setServerPreview] = useState<{
    subject: string;
    preview: string;
    html: string;
  } | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  const [isStartingBulk, setIsStartingBulk] = useState(false);
  const [isSyncingLogs, setIsSyncingLogs] = useState(false);
  const [bulkBanner, setBulkBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [manualQueueOpen, setManualQueueOpen] = useState(false);
  const [dispatchedEmails, setDispatchedEmails] = useState<Set<string>>(() => new Set());
  const [logSearch, setLogSearch] = useState('');
  const [logPage, setLogPage] = useState(1);
  const logPageSize = 15;

  useEffect(() => {
    if (emailStatus?.config) {
      setLocalConfig(emailStatus.config);
    }
  }, [emailStatus?.config]);

  useEffect(() => {
    if (preselectedEmail) {
      setManualQueueOpen(true);
    }
  }, [preselectedEmail]);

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
      everyone: selectEmailAudience(customers, 'everyone', opts),
      pending: selectEmailAudience(customers, 'pending', opts),
      completed: selectEmailAudience(customers, 'completed', opts),
      missed: selectEmailAudience(customers, 'missed', opts),
      interested: selectEmailAudience(customers, 'interested', opts),
      men: selectEmailAudience(customers, 'men', opts),
      women: selectEmailAudience(customers, 'women', opts),
    };
  }, [customers, localConfig.respectDndColumn, interestedPhones]);

  const normalizedPreselected = normalizeEmailAddress(preselectedEmail);

  const selectedRecipients = useMemo(() => {
    const base = audienceCounts[audience];
    if (normalizedPreselected) {
      const matched = customers.filter(
        (c) => normalizeEmailAddress(c.email) === normalizedPreselected
      );
      if (matched.length > 0) return matched;
    }
    return base;
  }, [audienceCounts, audience, normalizedPreselected, customers]);

  const sampleRecipient = selectedRecipients[0] ?? customers[0] ?? null;

  const { previewSubject, previewBody } = useMemo(() => {
    if (!sampleRecipient) {
      const ctx = {
        name: 'Rohan Deshmukh',
        email: 'rohan.deshmukh@example.com',
        phone: '+919876543210',
        company: localConfig.senderBrandName || 'Parul University',
        location: 'Vadodara',
        course: 'B.Tech CSE',
        summary: 'Interested in admission fee and hostel details.',
        locationLink: localConfig.locationLink,
        paymentLink: localConfig.paymentLink,
        brochureLink: localConfig.brochureLink,
      };
      return {
        previewSubject: renderEmailSubject(localConfig.bulkSubjectTemplate, ctx),
        previewBody: renderEmailText(localConfig.bulkBodyTemplate, ctx),
      };
    }
    const digits = normalizeWhatsAppDigits(sampleRecipient.normalizedPhone || sampleRecipient.phone);
    const ctx = {
      name: sampleRecipient.name || 'Customer',
      email: normalizeEmailAddress(sampleRecipient.email) || sampleRecipient.email,
      phone: sampleRecipient.normalizedPhone || sampleRecipient.phone,
      company: sampleRecipient.company || localConfig.senderBrandName || 'VaaniDial',
      location: sampleRecipient.location,
      course: extractCustomerCourseHint(sampleRecipient),
      summary: summaryByPhone.get(digits) || '',
      locationLink: localConfig.locationLink,
      paymentLink: localConfig.paymentLink,
      brochureLink: localConfig.brochureLink,
      extraFields: sampleRecipient.extraFields,
    };
    return {
      previewSubject: renderEmailSubject(localConfig.bulkSubjectTemplate, ctx),
      previewBody: renderEmailText(localConfig.bulkBodyTemplate, ctx),
    };
  }, [
    sampleRecipient,
    localConfig.bulkSubjectTemplate,
    localConfig.bulkBodyTemplate,
    localConfig.senderBrandName,
    localConfig.locationLink,
    localConfig.paymentLink,
    localConfig.brochureLink,
    summaryByPhone,
  ]);

  const smtpSummary = emailStatus?.smtp ?? {
    configured: false,
    hostDisplay: null,
    port: null,
    secure: false,
    fromEmail: null,
    fromName: null,
    replyTo: null,
    missingEnvVars: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'],
    lastVerifiedAt: null,
    lastVerifyOk: null,
    lastVerifyError: null,
  };
  const gatewayConfigured = Boolean(emailStatus?.configured);
  const activeJob = emailStatus?.activeJob ?? null;
  const isJobRunning = activeJob?.status === 'running';
  const sheetInfo = emailStatus?.sheetInfo;
  const logs = emailStatus?.logs ?? [];
  const queueItems = emailStatus?.queue ?? [];
  const queuedCount =
    emailStatus?.queuedCount ?? queueItems.filter((q) => q.status === 'queued').length;
  const stats = emailStatus?.stats ?? { totalSent: 0, totalFailed: 0, postCallSent: 0 };

  const localInstantFollowUpPreview = useMemo(
    () =>
      renderInstantFollowUpEmail({
        subjectTemplate:
          localConfig.instantFollowUpSubject || getDefaultEmailCompletedSubject(defaultLanguage),
        bodyTemplate:
          localConfig.instantFollowUpTemplate || getDefaultEmailCompletedBody(defaultLanguage),
        brandName: localConfig.senderBrandName || 'VaaniDial',
        name: previewSampleName,
        email: 'aarav.mehta@example.com',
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
      localConfig.instantFollowUpSubject,
      localConfig.instantFollowUpTemplate,
      localConfig.senderBrandName,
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
      setServerPreview({ subject: res.subject, preview: res.preview, html: res.html });
    } catch {
      setServerPreview(null);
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
      setServerPreview({ subject: res.subject, preview: res.preview, html: res.html });
    } catch {
      setServerPreview(null);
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
        l.email.toLowerCase().includes(q) ||
        l.subject.toLowerCase().includes(q) ||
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

  const handleVerifySmtpClick = async () => {
    if (!isGoogleAuthed) {
      onGoogleSignIn();
      return;
    }
    setErrorMsg(null);
    setSmtpNotice(null);
    setIsVerifyingSmtp(true);
    try {
      const res = await onVerifySmtp();
      setSmtpNotice({
        ok: res.ok,
        message: res.ok
          ? `SMTP connection verified (${res.hostDisplay}). Ready to dispatch follow-up & bulk emails.`
          : res.error || 'SMTP verification failed.',
      });
    } catch (err) {
      setSmtpNotice({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to verify SMTP connection.',
      });
    } finally {
      setIsVerifyingSmtp(false);
    }
  };

  const handleSendTestEmailClick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGoogleAuthed) {
      onGoogleSignIn();
      return;
    }
    setErrorMsg(null);
    setSmtpNotice(null);
    setIsSendingTest(true);
    try {
      const res = await onSendTestEmail({
        toEmail: testEmailAddress.trim() || undefined,
      });
      setSmtpNotice({
        ok: res.ok,
        message: res.ok
          ? `Test email delivered to ${res.entry?.email || testEmailAddress || 'your inbox'}.`
          : res.error || 'Test email delivery failed.',
      });
    } catch (err) {
      setSmtpNotice({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to send test email.',
      });
    } finally {
      setIsSendingTest(false);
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save email rules.');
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
      const drafted = await onDraftTemplate({
        goal: draftGoal,
        language: draftLanguage,
        triggerType: 'bulk',
      });
      setLocalConfig((prev) => ({
        ...prev,
        bulkSubjectTemplate: drafted.subject.trim() || prev.bulkSubjectTemplate,
        bulkBodyTemplate: drafted.message.trim() || prev.bulkBodyTemplate,
      }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not draft email template.');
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
          email: normalizeEmailAddress(c.email) || c.email,
          phone: c.normalizedPhone || c.phone,
          company: c.company,
          location: c.location,
          course: extractCustomerCourseHint(c),
          summary: summaryByPhone.get(digits) || '',
          dndBlocked: Boolean(c.dndBlocked),
          extraFields: c.extraFields,
        };
      });
      const res = await onSendBulk({
        recipients: payloadRecipients,
        audienceLabel: normalizedPreselected ? 'Single Lead' : buildEmailAudienceLabel(audience),
        subjectTemplate: localConfig.bulkSubjectTemplate,
        bodyTemplate: localConfig.bulkBodyTemplate,
        delayMs: localConfig.delayBetweenEmailsMs,
        spreadsheetId: connectedSpreadsheetId || undefined,
      });
      setBulkBanner(
        `Started background email broadcast to ${res.job.total} recipients. Track delivery status below.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Automated email broadcast failed.');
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
      setErrorMsg('No valid non-DND customer email addresses match the selected audience.');
      return;
    }
    if (!gatewayConfigured) {
      setErrorMsg(
        'Configure SMTP environment variables on the server first to send direct broadcasts, or use the manual mailto queue below.'
      );
      return;
    }

    if (onConfirmAction) {
      const targetLabel = normalizedPreselected
        ? '1 lead'
        : `${selectedRecipients.length} recipients`;
      onConfirmAction({
        title: 'Confirm Email Broadcast',
        description: `Send personalized SMTP emails in the background to ${targetLabel} (${
          normalizedPreselected ? 'Single Lead' : buildEmailAudienceLabel(audience)
        }) using ${Math.round(localConfig.delayBetweenEmailsMs / 100) / 10}s spacing? Delivery status will be logged to your Google Sheet.`,
        confirmLabel: `Send ${selectedRecipients.length} Emails`,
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
          `Synced "${EMAIL_LOGS_SHEET_TAB_NAME}" tab in Google Sheets (${res.inserted} added, ${res.updated} updated).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync Email Logs to Sheet.');
    } finally {
      setIsSyncingLogs(false);
    }
  };

  const handleMarkManualDispatched = async (
    customer: SheetCustomer,
    subject: string,
    text: string
  ) => {
    const cleanEmail = normalizeEmailAddress(customer.email);
    if (!cleanEmail) return;
    setDispatchedEmails((prev) => new Set([...prev, cleanEmail]));
    try {
      await onSendSingle({
        toEmail: cleanEmail,
        customerName: customer.name || 'Customer',
        phone: customer.normalizedPhone || customer.phone,
        subject,
        messageText: text,
        manualDispatch: true,
        spreadsheetId: connectedSpreadsheetId || undefined,
      });
    } catch {
      // non-fatal when logging manual mailto click
    }
  };

  const insertPlaceholder = (token: string) => {
    setLocalConfig((prev) => ({
      ...prev,
      bulkBodyTemplate: `${prev.bulkBodyTemplate}${
        prev.bulkBodyTemplate.endsWith(' ') || !prev.bulkBodyTemplate ? '' : ' '
      }${token}`,
    }));
  };

  const activePreviewSubject =
    serverPreview?.subject || localInstantFollowUpPreview.subject;
  const activePreviewText = serverPreview?.preview || localInstantFollowUpPreview.text;
  const activePreviewHtml = serverPreview?.html || localInstantFollowUpPreview.html;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
            Email Auto-Messenger
          </h2>
          <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#C7C7CC]">
            Send automatic post-call follow-up emails and targeted broadcasts over SMTP instead of or alongside WhatsApp.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isJobRunning ? (
            <button
              type="button"
              onClick={() => void onStopBulk()}
              className="inline-flex h-11 items-center gap-1.5 rounded-full bg-red-600 px-5 text-xs font-medium text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop Broadcast</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="btn-email-send-all"
              onClick={() => void handleLaunchBulkSend()}
              disabled={selectedRecipients.length === 0 || isLoadingStatus || isStartingBulk}
              className="vd-btn-primary h-11 px-5 text-xs whitespace-nowrap shrink-0"
            >
              {isStartingBulk ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>
                {gatewayConfigured
                  ? `Send Email Broadcast (${selectedRecipients.length})`
                  : `Configure SMTP to Send (${selectedRecipients.length})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Column KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">Emails Sent</div>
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
          <div className="mt-1.5 text-xs text-[#8A8A8E] truncate">
            {normalizedPreselected ? normalizedPreselected : buildEmailAudienceLabel(audience)}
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
              ? 'Emails fire automatically after calls'
              : 'Enable below for post-call emails'}
          </div>
        </div>

        <div className="vd-card p-5">
          <div className="text-xs font-medium text-[#8A8A8E]">SMTP Gateway</div>
          <div
            className={`mt-3 font-display text-xl font-semibold truncate ${
              gatewayConfigured
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#F2511F]'
            }`}
            title={smtpSummary.hostDisplay || 'Not configured'}
          >
            {gatewayConfigured ? smtpSummary.hostDisplay || 'SMTP Ready' : 'Not Configured'}
          </div>
          <div className="mt-1.5 text-xs text-[#8A8A8E] truncate tabular-nums">
            {gatewayConfigured
              ? emailStatus?.senderDisplay || smtpSummary.fromEmail
              : `Missing ${smtpSummary.missingEnvVars.join(', ')}`}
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

      {/* SMTP Gateway Verification & Test Dispatch Card */}
      <section className="vd-card p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <Server className="h-4 w-4 text-[#F2511F] shrink-0" />
              <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                SMTP Server &amp; Delivery Verification
              </h3>
              <span
                className={`text-xs font-medium ${
                  gatewayConfigured
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-[#F2511F]'
                }`}
              >
                · {gatewayConfigured ? 'Configured' : 'Setup Needed'}
              </span>
            </div>

            {gatewayConfigured ? (
              <div className="space-y-1 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                <p className="tabular-nums">
                  Relay:{' '}
                  <span className="font-mono font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                    {smtpSummary.hostDisplay}:{smtpSummary.port ?? 587}
                  </span>{' '}
                  · Transport:{' '}
                  <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                    {smtpSummary.secure ? 'TLS / SSL' : 'STARTTLS'}
                  </span>
                  {smtpSummary.fromEmail && (
                    <>
                      {' '}
                      · Sender:{' '}
                      <span className="font-mono text-[#0B0B0C] dark:text-[#F5F5F7]">
                        {smtpSummary.fromEmail}
                      </span>
                    </>
                  )}
                </p>
                {smtpSummary.lastVerifiedAt && (
                  <p className="text-[#8A8A8E] tabular-nums">
                    Last check: {smtpSummary.lastVerifyOk ? 'Passed' : 'Failed'} ({smtpSummary.lastVerifiedAt})
                    {smtpSummary.lastVerifyError ? ` · ${smtpSummary.lastVerifyError}` : ''}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1.5 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
                <p>
                  Configure SMTP credentials in your server <code className="font-mono">.env</code> file to enable automatic post-call emails and background broadcasts. Passwords are read exclusively on the server and never stored in browser state.
                </p>
                <p className="font-mono text-[11px] text-[#8A8A8E]">
                  Required env vars: {smtpSummary.missingEnvVars.join(', ')} (optional: SMTP_PORT, SMTP_SECURE, SMTP_FROM_EMAIL, SMTP_FROM_NAME, SMTP_REPLY_TO)
                </p>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => void handleSendTestEmailClick(e)}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0"
          >
            <button
              type="button"
              data-testid="btn-email-verify-smtp"
              onClick={() => void handleVerifySmtpClick()}
              disabled={isVerifyingSmtp || !gatewayConfigured}
              className="vd-btn-secondary h-10 px-4 text-xs whitespace-nowrap shrink-0"
            >
              {isVerifyingSmtp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              <span>Verify SMTP</span>
            </button>

            <input
              type="email"
              value={testEmailAddress}
              onChange={(e) => setTestEmailAddress(e.target.value)}
              aria-label="Test email recipient"
              placeholder="you@company.com (optional)"
              className="vd-input h-10 w-full sm:w-56 text-xs"
            />

            <button
              type="submit"
              data-testid="btn-email-send-test"
              disabled={isSendingTest || !gatewayConfigured}
              className="vd-btn-primary h-10 px-4 text-xs whitespace-nowrap shrink-0"
            >
              {isSendingTest ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Mail className="h-3.5 w-3.5" />
              )}
              <span>Send Test Email</span>
            </button>
          </form>
        </div>

        {smtpNotice && (
          <div
            role={smtpNotice.ok ? 'status' : 'alert'}
            className={`flex items-start gap-2 rounded-xl border px-4 py-2.5 text-xs ${
              smtpNotice.ok
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-red-500/20 bg-red-500/8 text-red-700 dark:text-red-300'
            }`}
          >
            {smtpNotice.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{smtpNotice.message}</span>
          </div>
        )}
      </section>

      {/* Live Background Broadcast Progress Table */}
      {activeJob && (
        <section className="vd-card p-6 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Live Email Broadcast Progress
                </h3>
                <span className="text-xs text-[#8A8A8E]">· {activeJob.audienceLabel}</span>
                <span
                  className={`text-xs font-medium ${
                    activeJob.status === 'running'
                      ? 'text-[#F2511F]'
                      : activeJob.status === 'completed'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : activeJob.status === 'stopped'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  ·{' '}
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
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-red-600 px-4 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                >
                  <Square className="h-3 w-3" />
                  <span>Stop Broadcast</span>
                </button>
              )}
              {sheetTabUrl && activeJob.sheetSyncStatus === 'synced' && (
                <a
                  href={sheetTabUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vd-btn-secondary h-9 px-3.5 text-xs whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Open &ldquo;{EMAIL_LOGS_SHEET_TAB_NAME}&rdquo;</span>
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
                  <th className="py-2.5 px-3 whitespace-nowrap">Email Address</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Subject</th>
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
                    <td className="py-2.5 px-3 font-mono text-[#8A8A8E] whitespace-nowrap">
                      {item.email}
                    </td>
                    <td
                      className="py-2.5 px-3 text-[#3A3A3C] dark:text-[#C7C7CC] max-w-xs truncate"
                      title={item.subject}
                    >
                      {item.subject}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                      {item.status === 'sent' ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-300">
                          Sent
                        </span>
                      ) : item.status === 'sending' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[#F2511F]">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Sending...
                        </span>
                      ) : item.status === 'skipped' ? (
                        <span className="text-[#8A8A8E]" title={item.error || 'Skipped'}>
                          Skipped{item.error ? ` · ${item.error}` : ''}
                        </span>
                      ) : item.status === 'failed' ? (
                        <span
                          className="font-medium text-red-700 dark:text-red-300"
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

      {/* Bulk Email Campaign Composer */}
      <section className="vd-card p-6 space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#F2511F] shrink-0" />
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Bulk &amp; Direct Email Broadcast
            </h3>
            {connectedSheetTitle && (
              <span className="text-xs text-[#8A8A8E]">· Synced from {connectedSheetTitle}</span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {normalizedPreselected && onClearPreselectedEmail && (
              <button
                type="button"
                onClick={onClearPreselectedEmail}
                className="text-xs font-medium text-[#F2511F] hover:underline whitespace-nowrap shrink-0"
              >
                Switch to Group ({audienceCounts[audience].length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setManualQueueOpen((prev) => !prev)}
              className="text-xs text-[#8A8A8E] hover:text-[#0B0B0C] dark:hover:text-white whitespace-nowrap shrink-0"
            >
              {manualQueueOpen ? 'Hide Manual Queue' : 'Individual & mailto: Queue'}
            </button>
          </div>
        </div>

        {!connectedSheetTitle && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] px-4 py-3 text-xs text-[#3A3A3C] dark:text-[#C7C7CC]">
            <span>
              Connect your Google Sheet first to load customer email addresses for targeted broadcasts and follow-ups.
            </span>
            <button
              type="button"
              onClick={onGoToSheetSettings}
              className="vd-btn-secondary h-9 px-3.5 text-xs self-start sm:self-auto whitespace-nowrap shrink-0"
            >
              Connect Sheet
            </button>
          </div>
        )}

        {/* Audience Selector */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
            Target Audience (valid non-DND emails)
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#FAF9F7] dark:bg-[#1D1D20] p-1 border border-black/6 dark:border-white/8 w-fit">
            {AUDIENCE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onClearPreselectedEmail?.();
                  setAudience(opt);
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  !normalizedPreselected && audience === opt
                    ? 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                    : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white'
                }`}
              >
                {buildEmailAudienceLabel(opt)} ({audienceCounts[opt].length})
              </button>
            ))}
          </div>
        </div>

        {/* Subject + Body Template + Gemini AI Draft + Live Preview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="email-bulk-subject"
                className="text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
              >
                Email Subject Line
              </label>
              <button
                type="button"
                onClick={() =>
                  setLocalConfig((prev) => ({
                    ...prev,
                    bulkSubjectTemplate: getDefaultEmailBulkSubject(draftLanguage),
                    bulkBodyTemplate: getDefaultEmailBulkBody(draftLanguage),
                  }))
                }
                className="text-xs text-[#8A8A8E] hover:text-[#F2511F] whitespace-nowrap shrink-0"
              >
                Reset to {draftLanguage} Default
              </button>
            </div>

            <input
              id="email-bulk-subject"
              type="text"
              value={localConfig.bulkSubjectTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, bulkSubjectTemplate: e.target.value }))
              }
              placeholder="Write a concise email subject using {name}, {company}..."
              className="vd-input w-full text-sm"
            />

            <label
              htmlFor="email-bulk-body"
              className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
            >
              Email Message Body
            </label>
            <textarea
              id="email-bulk-body"
              rows={5}
              value={localConfig.bulkBodyTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, bulkBodyTemplate: e.target.value }))
              }
              placeholder="Write your personalized email body using {name}, {course}, {summary}..."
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

            {/* Gemini AI Email Drafter */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
              <input
                type="text"
                value={draftGoal}
                onChange={(e) => setDraftGoal(e.target.value)}
                aria-label="Email template goal"
                placeholder="Describe what you want to say (e.g. admission callback & brochure)"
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
                className="vd-btn-secondary h-12 px-4 text-xs whitespace-nowrap shrink-0"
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
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[#8A8A8E]">
                <span className="font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Live Personalized Preview
                </span>
                <span className="truncate max-w-[180px]">
                  {sampleRecipient
                    ? sampleRecipient.name || sampleRecipient.email
                    : 'Sample Lead'}
                </span>
              </div>
              <div className="rounded-xl border border-black/6 dark:border-white/8 bg-white dark:bg-[#151517] p-3.5 space-y-2">
                <div className="text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] border-b border-black/6 dark:border-white/8 pb-2">
                  Subject: {previewSubject}
                </div>
                <div className="text-xs text-[#3A3A3C] dark:text-[#C7C7CC] leading-relaxed whitespace-pre-wrap">
                  {previewBody}
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-black/6 dark:border-white/8 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#3A3A3C] dark:text-[#C7C7CC]">
                  Delay between emails (+jitter)
                </span>
                <select
                  value={localConfig.delayBetweenEmailsMs}
                  onChange={(e) =>
                    setLocalConfig((prev) => ({
                      ...prev,
                      delayBetweenEmailsMs: Number(e.target.value),
                    }))
                  }
                  className="rounded-lg border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-2.5 py-1.5 font-mono text-xs text-[#0B0B0C] dark:text-[#F5F5F7]"
                >
                  <option value={1000}>1.0s</option>
                  <option value={2000}>2.0s (Recommended)</option>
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
                <span>Skip DND-marked leads automatically</span>
              </label>
            </div>
          </div>
        </div>

        {/* Manual Individual / mailto Dispatch Queue */}
        {manualQueueOpen && selectedRecipients.length > 0 && (
          <div className="border-t border-black/6 dark:border-white/8 pt-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                  Individual &amp; mailto: Dispatch Queue
                </h4>
                <p className="text-xs text-[#8A8A8E] mt-0.5">
                  Send to one customer directly over SMTP or open in your default mail client.
                </p>
              </div>
              <span className="font-mono text-xs text-[#8A8A8E] tabular-nums shrink-0">
                {dispatchedEmails.size}/{selectedRecipients.length} opened
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-black/6 dark:divide-white/8 rounded-2xl border border-black/6 dark:border-white/8">
              {selectedRecipients.slice(0, 100).map((cust) => {
                const cleanEmail = normalizeEmailAddress(cust.email);
                const digits = normalizeWhatsAppDigits(cust.normalizedPhone || cust.phone);
                const ctx = {
                  name: cust.name || 'Customer',
                  email: cleanEmail || cust.email,
                  phone: cust.normalizedPhone || cust.phone,
                  company: cust.company || localConfig.senderBrandName || 'VaaniDial',
                  location: cust.location,
                  course: extractCustomerCourseHint(cust),
                  summary: summaryByPhone.get(digits) || '',
                  locationLink: localConfig.locationLink,
                  paymentLink: localConfig.paymentLink,
                  brochureLink: localConfig.brochureLink,
                  extraFields: cust.extraFields,
                };
                const subj = renderEmailSubject(localConfig.bulkSubjectTemplate, ctx);
                const bodyText = renderEmailText(localConfig.bulkBodyTemplate, ctx);
                const mailtoUrl = buildSafeMailtoUrl(cleanEmail, subj, bodyText);
                const isDone = dispatchedEmails.has(cleanEmail);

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
                        <span className="font-mono text-[#8A8A8E] truncate">
                          {cleanEmail || cust.email}
                        </span>
                      </div>
                      <p className="text-[#8A8A8E] truncate">{subj}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {gatewayConfigured && cleanEmail && (
                        <button
                          type="button"
                          onClick={() =>
                            void onSendSingle({
                              toEmail: cleanEmail,
                              customerName: cust.name || 'Customer',
                              phone: cust.normalizedPhone || cust.phone,
                              subject: subj,
                              messageText: bodyText,
                              spreadsheetId: connectedSpreadsheetId || undefined,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] px-3 py-1 text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] whitespace-nowrap shrink-0"
                        >
                          <Send className="h-3 w-3" />
                          <span>Send Direct</span>
                        </button>
                      )}
                      {mailtoUrl && (
                        <a
                          href={mailtoUrl}
                          onClick={() => void handleMarkManualDispatched(cust, subj, bodyText)}
                          className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isDone
                              ? 'border border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[#0B0B0C] dark:bg-white text-white dark:text-[#0B0B0C]'
                          }`}
                        >
                          {isDone ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>Opened</span>
                            </>
                          ) : (
                            <>
                              <ExternalLink className="h-3 w-3" />
                              <span>mailto:</span>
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

      {/* Post-Call Automatic Email Follow-Up Rules */}
      <section className="vd-card p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Automatic Post-Call Email Follow-Up
            </h3>
            <p className="text-xs text-[#8A8A8E] mt-0.5">
              Automatically dispatch formatted SMTP follow-up emails right after AI calls conclude or capture a booking.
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
              className="vd-btn-primary h-10 px-4 text-xs whitespace-nowrap shrink-0"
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

        {/* Enriched Instant Follow-Up & Calling Window Guard */}
        <div className="rounded-2xl border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
                Enriched Instant Follow-Up Email &amp; Calling-Window Guard
              </h4>
              <p className="text-[11px] text-[#8A8A8E] mt-0.5">
                Supports {'{name}'}, {'{summary}'}, {'{bookingTime}'}, {'{location}'}, {'{paymentLink}'}, and {'{brochureLink}'}. Outside IST calling hours, follow-ups queue safely until morning.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {queuedCount > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300 tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  <span>{queuedCount} queued for IST window</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleOpenFollowUpPreview()}
                data-testid="btn-email-preview-followup"
                className="vd-btn-secondary h-9 px-3.5 text-xs whitespace-nowrap shrink-0"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{followUpPreviewOpen ? 'Hide Preview' : 'Preview Follow-Up Email'}</span>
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
              <span>Include booking confirmation card</span>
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

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="email-brand-name"
                className="block text-[11px] font-medium text-[#8A8A8E]"
              >
                Sender Brand Name ({'{company}'})
              </label>
              <input
                id="email-brand-name"
                type="text"
                value={localConfig.senderBrandName ?? ''}
                onChange={(e) =>
                  setLocalConfig((prev) => ({ ...prev, senderBrandName: e.target.value }))
                }
                placeholder="VaaniDial / Business Name"
                className="vd-input w-full h-10 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="email-location-link"
                className="block text-[11px] font-medium text-[#8A8A8E]"
              >
                Location / Maps Link ({'{location}'})
              </label>
              <input
                id="email-location-link"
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
                htmlFor="email-payment-link"
                className="block text-[11px] font-medium text-[#8A8A8E]"
              >
                UPI / Payment Link ({'{paymentLink}'})
              </label>
              <input
                id="email-payment-link"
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
                htmlFor="email-brochure-link"
                className="block text-[11px] font-medium text-[#8A8A8E]"
              >
                Brochure / Catalog URL ({'{brochureLink}'})
              </label>
              <input
                id="email-brochure-link"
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

          <div className="space-y-2">
            <label
              htmlFor="email-instant-followup-subject"
              className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
            >
              Instant Post-Call Subject Template
            </label>
            <input
              id="email-instant-followup-subject"
              type="text"
              value={
                localConfig.instantFollowUpSubject ??
                getDefaultEmailCompletedSubject(defaultLanguage)
              }
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, instantFollowUpSubject: e.target.value }))
              }
              className="vd-input w-full h-10 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="email-instant-followup-tpl"
                className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
              >
                Instant Post-Call Body Template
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
                          getDefaultEmailCompletedBody(defaultLanguage);
                        return {
                          ...prev,
                          instantFollowUpTemplate: `${base}${
                            base.endsWith(' ') || !base ? '' : ' '
                          }${tok}`,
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
              id="email-instant-followup-tpl"
              rows={3}
              value={
                localConfig.instantFollowUpTemplate ??
                getDefaultEmailCompletedBody(defaultLanguage)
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
                  Post-Call Follow-Up Email Preview
                </span>
                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center rounded-lg bg-[#FAF9F7] dark:bg-[#1D1D20] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPreviewFormat('html')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                        previewFormat === 'html'
                          ? 'bg-white dark:bg-[#151517] text-[#0B0B0C] dark:text-[#F5F5F7] shadow-xs'
                          : 'text-[#8A8A8E]'
                      }`}
                    >
                      HTML Email
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFormat('text')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                        previewFormat === 'text'
                          ? 'bg-white dark:bg-[#151517] text-[#0B0B0C] dark:text-[#F5F5F7] shadow-xs'
                          : 'text-[#8A8A8E]'
                      }`}
                    >
                      Plain Text
                    </button>
                  </div>
                  {onPreviewFollowUp && (
                    <button
                      type="button"
                      onClick={() => void handleRefreshFollowUpPreview()}
                      disabled={isLoadingPreview}
                      className="text-xs font-medium text-[#F2511F] hover:underline whitespace-nowrap"
                    >
                      {isLoadingPreview ? 'Rendering...' : 'Refresh Server Preview'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                <input
                  type="text"
                  value={previewSampleName}
                  onChange={(e) => {
                    setPreviewSampleName(e.target.value);
                    setServerPreview(null);
                  }}
                  placeholder="Sample customer name"
                  className="vd-input h-9 text-xs"
                />
                <input
                  type="text"
                  value={previewSampleBookingTime}
                  onChange={(e) => {
                    setPreviewSampleBookingTime(e.target.value);
                    setServerPreview(null);
                  }}
                  placeholder="Sample booking time"
                  className="vd-input h-9 text-xs"
                />
                <input
                  type="text"
                  value={previewSampleSummary}
                  onChange={(e) => {
                    setPreviewSampleSummary(e.target.value);
                    setServerPreview(null);
                  }}
                  placeholder="Sample AI call summary"
                  className="vd-input h-9 text-xs"
                />
              </div>

              <div className="text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                Subject: <span className="font-normal">{activePreviewSubject}</span>
              </div>

              {previewFormat === 'html' ? (
                <iframe
                  title="Post-Call Follow-Up HTML Email Preview"
                  sandbox=""
                  srcDoc={activePreviewHtml}
                  className="h-80 w-full rounded-lg border border-black/8 dark:border-white/10 bg-[#FAF9F7]"
                />
              ) : (
                <div className="rounded-lg border border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] p-3 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-pre-wrap leading-relaxed">
                  {activePreviewText}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
          <div className="space-y-2">
            <label
              htmlFor="email-completed-subject"
              className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
            >
              Completed / Interested Call Template
            </label>
            <input
              id="email-completed-subject"
              type="text"
              value={localConfig.completedCallSubject}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, completedCallSubject: e.target.value }))
              }
              placeholder="Subject"
              className="vd-input w-full h-9 text-xs"
            />
            <textarea
              id="email-completed-tpl"
              rows={3}
              value={localConfig.completedCallTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, completedCallTemplate: e.target.value }))
              }
              className="w-full rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3 py-2 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none leading-relaxed"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="email-missed-subject"
              className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
            >
              Missed / No Answer Template
            </label>
            <input
              id="email-missed-subject"
              type="text"
              value={localConfig.missedCallSubject}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, missedCallSubject: e.target.value }))
              }
              placeholder="Subject"
              className="vd-input w-full h-9 text-xs"
            />
            <textarea
              id="email-missed-tpl"
              rows={3}
              value={localConfig.missedCallTemplate}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, missedCallTemplate: e.target.value }))
              }
              className="w-full rounded-[12px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] px-3 py-2 text-xs text-[#0B0B0C] dark:text-[#F5F5F7] focus:border-[#F2511F] focus:outline-none leading-relaxed"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="email-booking-subject"
              className="block text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC]"
            >
              Inbound Booking Confirmation Template
            </label>
            <input
              id="email-booking-subject"
              type="text"
              value={localConfig.bookingConfirmSubject}
              onChange={(e) =>
                setLocalConfig((prev) => ({ ...prev, bookingConfirmSubject: e.target.value }))
              }
              placeholder="Subject"
              className="vd-input w-full h-9 text-xs"
            />
            <textarea
              id="email-booking-tpl"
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
                Queued Follow-Up Emails (Calling Window Guard)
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
                  <th className="py-2.5 px-3 whitespace-nowrap">Email Address</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Scheduled (IST)</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Subject</th>
                  <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6 dark:divide-white/8 text-xs">
                {queueItems.slice(0, 20).map((qItem) => (
                  <tr key={qItem.id}>
                    <td className="py-2.5 pl-6 pr-3 font-medium text-[#0B0B0C] dark:text-[#F5F5F7] whitespace-nowrap">
                      {qItem.customerName}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#3A3A3C] dark:text-[#C7C7CC] whitespace-nowrap">
                      {qItem.email}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#8A8A8E] tabular-nums whitespace-nowrap">
                      {qItem.scheduledForIst}
                    </td>
                    <td
                      className="py-2.5 px-3 text-[#3A3A3C] dark:text-[#C7C7CC] max-w-xs truncate"
                      title={qItem.subject}
                    >
                      {qItem.subject}
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap capitalize font-medium text-amber-700 dark:text-amber-300">
                      {qItem.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Email Delivery Logs Table */}
      <section className="vd-card overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/6 dark:border-white/8 px-6 py-4">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-[#F2511F]" />
            <h3 className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]">
              Email Delivery Log
            </h3>
            <span className="text-xs text-[#8A8A8E] tabular-nums">· {logs.length} recent</span>
            {sheetInfo?.lastSyncedAt && (
              <span className="text-xs text-[#8A8A8E] hidden md:inline tabular-nums">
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
                aria-label="Search email delivery logs"
                placeholder="Search logs..."
                className="vd-input h-10 w-full pl-9 pr-3 text-xs"
              />
            </div>

            {sheetTabUrl && sheetInfo?.sheetExists && (
              <a
                href={sheetTabUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="vd-btn-secondary h-10 px-3.5 text-xs whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Sheet Tab</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => void handleManualSyncSheet()}
              disabled={isSyncingLogs}
              className="vd-btn-secondary h-10 px-3.5 text-xs whitespace-nowrap shrink-0"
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
                <th className="py-3 px-3 whitespace-nowrap">Email</th>
                <th className="py-3 px-3 whitespace-nowrap">Trigger</th>
                <th className="py-3 px-3 whitespace-nowrap">Subject</th>
                <th className="py-3 px-3 whitespace-nowrap">Sheet</th>
                <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6 dark:divide-white/8 text-xs">
              {pagedLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-[#8A8A8E]">
                    {logs.length === 0
                      ? 'No emails dispatched yet. Verify SMTP above and click "Send Test Email" or "Send Email Broadcast" to begin.'
                      : 'No email logs match your search.'}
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
                    <td className="py-3.5 px-3 font-mono text-[#3A3A3C] dark:text-[#C7C7CC] whitespace-nowrap">
                      {entry.email}
                    </td>
                    <td className="py-3.5 px-3 text-[#8A8A8E] whitespace-nowrap">
                      {TRIGGER_LABELS[entry.trigger] || entry.trigger}
                    </td>
                    <td
                      className="py-3.5 px-3 text-[#3A3A3C] dark:text-[#C7C7CC] max-w-sm truncate"
                      title={`${entry.subject}\n\n${entry.messageText}`}
                    >
                      {entry.subject}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      {entry.sheetSynced ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-300">
                          Synced
                        </span>
                      ) : (
                        <span className="text-[#8A8A8E]">Pending</span>
                      )}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                      {entry.status === 'sent' ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-300">
                          Sent{entry.providerMessageId ? ` · ${entry.providerMessageId.slice(-8)}` : ''}
                        </span>
                      ) : entry.status === 'queued' ? (
                        <span className="font-medium text-amber-700 dark:text-amber-300">
                          Queued (Outside IST Window)
                        </span>
                      ) : entry.status === 'manual-mailto' ? (
                        <span className="font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
                          Opened in mailto:
                        </span>
                      ) : entry.status === 'skipped' ? (
                        <span className="text-[#8A8A8E]" title={entry.error || 'Skipped'}>
                          Skipped{entry.error ? ` · ${entry.error.slice(0, 32)}` : ''}
                        </span>
                      ) : (
                        <span
                          className="font-medium text-red-700 dark:text-red-300"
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
