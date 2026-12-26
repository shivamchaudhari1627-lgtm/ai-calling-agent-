import React, { useMemo, useState } from 'react';
import type { EmailAutomationConfig, WhatsAppAutomationConfig } from './types/calling';
import {
  disconnectWhatsAppLink,
  draftEmailTemplate,
  draftWhatsAppTemplate,
  previewEmailFollowUp,
  previewWhatsAppFollowUp,
  saveEmailConfig,
  saveWhatsAppConfig,
  sendBulkEmail,
  sendBulkWhatsApp,
  sendSingleEmail,
  sendSingleWhatsApp,
  sendTestEmail,
  startWhatsAppQrLink,
  stopBulkEmail,
  stopBulkWhatsApp,
  syncEmailLogsSheet,
  syncWhatsAppLogsSheet,
  verifyEmailSmtp,
} from './services/googleSheetsClient';
import { useTheme } from './hooks/useTheme';
import { useToast } from './hooks/useToast';
import { useVaaniDialState } from './hooks/useVaaniDialState';
import { Landing } from './pages/Landing';
import { OverviewPage } from './pages/OverviewPage';
import { PageShell } from './components/layout/PageShell';
import type { DashboardTab } from './components/layout/Sidebar';
import { AuthModal } from './components/AuthModal';
import { CallAuthModal } from './components/CallAuthModal';
import { LiveVoiceDemoModal } from './components/LiveVoiceDemoModal';
import { ConfirmDialog, type ConfirmDialogRequest } from './components/ui/ConfirmDialog';
import { ToastContainer } from './components/ui/ToastContainer';
import { CustomersDashboardView } from './components/CustomersDashboardView';
import { BookingsView } from './components/BookingsView';
import { InterestAnalyticsView } from './components/InterestAnalyticsView';
import { CallHistoryView } from './components/CallHistoryView';
import { VoiceSettingsView } from './components/VoiceSettingsView';
import { SheetSettingsView } from './components/SheetSettingsView';
import { WhatsAppView } from './components/WhatsAppView';
import { EmailView } from './components/EmailView';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const { toasts, pushToast, dismissToast } = useToast();
  const state = useVaaniDialState(pushToast);

  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [showPublicLanding, setShowPublicLanding] = useState(false);

  const [confirmRequest, setConfirmRequest] = useState<ConfirmDialogRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const isSignedIn = Boolean(state.googleUserEmail);
  const inLandingView = !isSignedIn || showPublicLanding;

  const sidebarBadges = useMemo<Partial<Record<DashboardTab, number | null>>>(
    () => ({
      overview: null,
      history: state.callHistory.length,
      bookings: state.inboundBookings.length,
      customers: state.customers.length,
      analytics: state.interestedAnalytics.uniqueInterestedCustomers,
      whatsapp: state.whatsappStatus?.stats.totalSent ?? 0,
      email: state.emailStatus?.stats.totalSent ?? 0,
      voice: null,
      sheet: null,
    }),
    [
      state.callHistory.length,
      state.inboundBookings.length,
      state.customers.length,
      state.interestedAnalytics.uniqueInterestedCustomers,
      state.whatsappStatus?.stats.totalSent,
      state.emailStatus?.stats.totalSent,
    ]
  );

  const handleOpenAuthModal = () => {
    state.setAuthModalError(null);
    setAuthModalOpen(true);
  };

  const handleContinueWithGoogle = async () => {
    const ok = await state.handleGoogleSignIn();
    if (ok) {
      setAuthModalOpen(false);
      setShowPublicLanding(false);
    }
  };

  const handleConfirmExecute = async () => {
    if (!confirmRequest) return;
    setConfirmBusy(true);
    try {
      await confirmRequest.onConfirm();
    } finally {
      setConfirmBusy(false);
      setConfirmRequest(null);
    }
  };

  return (
    <>
      {inLandingView ? (
        <Landing
          isSigningIn={state.isGoogleSigningIn}
          isSignedIn={isSignedIn}
          onOpenAuthModal={handleOpenAuthModal}
          onEnterDashboard={() => setShowPublicLanding(false)}
          onNotify={pushToast}
        />
      ) : (
        <PageShell
          activeTab={activeTab}
          collapsed={sidebarCollapsed}
          mobileNavOpen={mobileNavOpen}
          badges={sidebarBadges}
          userEmail={state.googleUserEmail}
          connectedSheetTitle={state.connectedSheetTitle}
          capabilities={state.capabilities}
          whatsappStatus={state.whatsappStatus}
          emailStatus={state.emailStatus}
          isSyncing={state.isSyncing}
          theme={theme}
          onSelectTab={setActiveTab}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onCloseMobileNav={() => setMobileNavOpen(false)}
          onToggleTheme={toggleTheme}
          onSyncSheet={() => void state.handleSyncSheet()}
          onSignOut={() => void state.handleGoogleSignOut()}
          onOpenLanding={() => setShowPublicLanding(true)}
        >
          {activeTab === 'overview' && (
            <OverviewPage
              callHistory={state.callHistory}
              customers={state.customers}
              bookings={state.inboundBookings}
              interestAnalytics={state.interestedAnalytics}
              workspaceSettings={state.workspaceSettings}
              connectedSheetTitle={state.connectedSheetTitle}
              isRefreshingHistory={state.isRefreshingHistory}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersDashboardView
              customers={state.customers}
              callHistory={state.callHistory}
              columnMap={state.columnMap}
              spreadsheetUrlInput={state.spreadsheetUrlInput}
              connectedSheetTitle={state.connectedSheetTitle}
              connectedTab={state.connectedTab}
              availableTabs={state.availableTabs}
              lastSyncedAt={state.lastSyncedAt}
              isGoogleAuthed={isSignedIn}
              googleUserEmail={state.googleUserEmail}
              isGoogleSigningIn={state.isGoogleSigningIn}
              isSyncing={state.isSyncing}
              sheetError={state.sheetError}
              callError={state.callError}
              activeCallBanner={state.activeCallBanner}
              bulkRunning={state.bulkRunning}
              cooldownRemaining={state.cooldownRemaining}
              agentConfig={state.agentConfig}
              capabilities={state.capabilities}
              onGoogleSignIn={() => void state.handleGoogleSignIn()}
              onGoogleSignOut={() => void state.handleGoogleSignOut()}
              onChangeSheetUrl={state.setSpreadsheetUrlInput}
              onChangeTab={state.setConnectedTab}
              onSyncSheet={(tab) => state.handleSyncSheet(tab, false)}
              onCallSingleCustomer={state.handleRequestSingleCall}
              onStartBulkCalling={state.handleRequestBulkCalling}
              onStopBulkCalling={state.handleStopBulkCalling}
              onResetStuckStatus={(customer) => void state.handleResetStuckStatus(customer)}
              onDismissSheetError={() => state.setSheetError(null)}
              onDismissCallError={() => state.setCallError(null)}
              interestAnalytics={state.interestedAnalytics}
              onOpenInterestAnalytics={() => setActiveTab('analytics')}
              inboundSummary={{
                totalInboundCalls: state.totalInboundCalls,
                confirmedBookings: state.confirmedBookingsCount,
                pendingSyncCount: state.pendingBookingSyncCount,
                recentBookings: state.inboundBookings,
              }}
              onOpenBookings={() => setActiveTab('bookings')}
              onStartInboundDemo={() => void state.startInboundBookingDemo()}
              onOpenWhatsAppAll={() => {
                state.setPreselectedWhatsAppPhone(null);
                setActiveTab('whatsapp');
              }}
              onOpenWhatsAppSingle={(customer) => {
                state.setPreselectedWhatsAppPhone(customer.normalizedPhone || customer.phone);
                setActiveTab('whatsapp');
              }}
              onOpenEmailAll={() => {
                state.setPreselectedEmailAddress(null);
                setActiveTab('email');
              }}
              onOpenEmailSingle={(customer) => {
                state.setPreselectedEmailAddress(customer.email);
                setActiveTab('email');
              }}
            />
          )}

          {activeTab === 'whatsapp' && (
            <WhatsAppView
              customers={state.customers}
              interestedRecords={state.interestedRecords}
              callHistory={state.callHistory}
              connectedSpreadsheetId={state.connectedSpreadsheetId}
              connectedSheetTitle={state.connectedSheetTitle}
              isGoogleAuthed={isSignedIn}
              defaultLanguage={state.agentConfig.language}
              whatsappStatus={state.whatsappStatus}
              isLoadingStatus={state.isLoadingWhatsapp}
              preselectedPhone={state.preselectedWhatsAppPhone}
              onClearPreselectedPhone={() => state.setPreselectedWhatsAppPhone(null)}
              onSaveConfig={async (nextCfg: Partial<WhatsAppAutomationConfig>) => {
                const updated = await saveWhatsAppConfig(nextCfg);
                state.setWhatsappStatus(updated);
                pushToast({ tone: 'success', title: 'WhatsApp rules saved' });
              }}
              onDraftTemplate={(params) => draftWhatsAppTemplate(params)}
              onStartQrLink={async (forceFreshQr) => {
                const res = await startWhatsAppQrLink(forceFreshQr);
                state.setWhatsappStatus(res.snapshot);
              }}
              onDisconnectQrLink={async () => {
                const res = await disconnectWhatsAppLink();
                state.setWhatsappStatus(res.snapshot);
                pushToast({ tone: 'info', title: 'WhatsApp device disconnected' });
              }}
              onSyncSheetLogs={async () => {
                if (!state.connectedSpreadsheetId) return null;
                const res = await syncWhatsAppLogsSheet(state.connectedSpreadsheetId);
                state.setWhatsappStatus(res.snapshot);
                pushToast({
                  tone: 'success',
                  title: 'WhatsApp logs synced to Sheet',
                  message: `${res.inserted} added, ${res.updated} updated.`,
                });
                return { inserted: res.inserted, updated: res.updated };
              }}
              onSendBulk={async (params) => {
                const res = await sendBulkWhatsApp(params);
                state.setWhatsappStatus(res.snapshot);
                pushToast({
                  tone: 'success',
                  title: 'WhatsApp broadcast started',
                  message: `Queued ${res.job.total} recipients in background.`,
                });
                return res;
              }}
              onStopBulk={async () => {
                await stopBulkWhatsApp();
                pushToast({ tone: 'info', title: 'WhatsApp broadcast stopped' });
              }}
              onSendSingle={async (params) => {
                const res = await sendSingleWhatsApp(params);
                state.setWhatsappStatus(res.snapshot);
                if (res.ok) {
                  pushToast({
                    tone: 'success',
                    title: 'WhatsApp dispatched',
                    message: `Sent to ${params.customerName || params.phone}.`,
                  });
                }
                return res;
              }}
              onPreviewFollowUp={previewWhatsAppFollowUp}
              onGoogleSignIn={() => void state.handleGoogleSignIn()}
              onGoToSheetSettings={() => setActiveTab('sheet')}
              onConfirmAction={(req) => setConfirmRequest(req)}
            />
          )}

          {activeTab === 'email' && (
            <EmailView
              customers={state.customers}
              interestedRecords={state.interestedRecords}
              callHistory={state.callHistory}
              connectedSpreadsheetId={state.connectedSpreadsheetId}
              connectedSheetTitle={state.connectedSheetTitle}
              isGoogleAuthed={isSignedIn}
              defaultLanguage={state.agentConfig.language}
              emailStatus={state.emailStatus}
              isLoadingStatus={state.isLoadingEmail}
              preselectedEmail={state.preselectedEmailAddress}
              onClearPreselectedEmail={() => state.setPreselectedEmailAddress(null)}
              onSaveConfig={async (nextCfg: Partial<EmailAutomationConfig>) => {
                const updated = await saveEmailConfig(nextCfg);
                state.setEmailStatus(updated);
                pushToast({ tone: 'success', title: 'Email automation rules saved' });
              }}
              onVerifySmtp={async () => {
                const res = await verifyEmailSmtp();
                state.setEmailStatus(res.snapshot);
                pushToast({
                  tone: res.ok ? 'success' : 'error',
                  title: res.ok ? 'SMTP connection verified' : 'SMTP verification failed',
                  message: res.ok ? res.hostDisplay : res.error || undefined,
                });
                return res;
              }}
              onSendTestEmail={async (params) => {
                const res = await sendTestEmail(params);
                state.setEmailStatus(res.snapshot);
                pushToast({
                  tone: res.ok ? 'success' : 'error',
                  title: res.ok ? 'Test email dispatched' : 'Test email failed',
                  message: res.ok
                    ? `Sent to ${res.entry?.email || params.toEmail || 'recipient'}.`
                    : res.error || undefined,
                });
                return res;
              }}
              onDraftTemplate={(params) => draftEmailTemplate(params)}
              onSyncSheetLogs={async () => {
                if (!state.connectedSpreadsheetId) return null;
                const res = await syncEmailLogsSheet(state.connectedSpreadsheetId);
                state.setEmailStatus(res.snapshot);
                pushToast({
                  tone: 'success',
                  title: 'Email logs synced to Sheet',
                  message: `${res.inserted} added, ${res.updated} updated.`,
                });
                return { inserted: res.inserted, updated: res.updated };
              }}
              onSendBulk={async (params) => {
                const res = await sendBulkEmail(params);
                state.setEmailStatus(res.snapshot);
                pushToast({
                  tone: 'success',
                  title: 'Email broadcast started',
                  message: `Queued ${res.job.total} recipients in background.`,
                });
                return res;
              }}
              onStopBulk={async () => {
                await stopBulkEmail();
                pushToast({ tone: 'info', title: 'Email broadcast stopped' });
              }}
              onSendSingle={async (params) => {
                const res = await sendSingleEmail(params);
                state.setEmailStatus(res.snapshot);
                if (res.ok) {
                  pushToast({
                    tone: 'success',
                    title: 'Email dispatched',
                    message: `Sent to ${params.customerName || params.toEmail}.`,
                  });
                }
                return res;
              }}
              onPreviewFollowUp={previewEmailFollowUp}
              onGoogleSignIn={() => void state.handleGoogleSignIn()}
              onGoToSheetSettings={() => setActiveTab('sheet')}
              onConfirmAction={(req) => setConfirmRequest(req)}
            />
          )}

          {activeTab === 'bookings' && (
            <BookingsView
              bookings={state.inboundBookings}
              totalInboundCalls={state.totalInboundCalls}
              confirmedBookings={state.confirmedBookingsCount}
              syncedToSheetCount={state.syncedBookingsCount}
              pendingSyncCount={state.pendingBookingSyncCount}
              connectedSpreadsheetId={state.connectedSpreadsheetId}
              connectedSheetTitle={state.connectedSheetTitle}
              bookingsSheetTab={state.bookingsSheetTab}
              bookingsSheetGid={state.bookingsSheetGid}
              bookingsSheetExists={state.bookingsSheetExists}
              lastSyncedAt={state.bookingsLastSyncedAt}
              isSyncing={state.isSyncingBookings}
              isGoogleAuthed={isSignedIn}
              geminiConfigured={Boolean(state.capabilities?.geminiConfigured)}
              telephonyCallerId={state.capabilities?.telephony.callerId || ''}
              capabilities={state.capabilities}
              agentConfig={state.agentConfig}
              error={state.bookingsError}
              onUpdateConfig={state.handleUpdateAgentConfig}
              onSyncBookings={(ensureTab) =>
                state.handleSyncBookings(undefined, false, Boolean(ensureTab))
              }
              onStartInboundDemo={() => void state.startInboundBookingDemo()}
              onOpenVoiceSettings={() => setActiveTab('voice')}
              onDismissError={() => state.setBookingsError(null)}
            />
          )}

          {activeTab === 'analytics' && (
            <InterestAnalyticsView
              connectedSpreadsheetId={state.connectedSpreadsheetId}
              connectedSheetTitle={state.connectedSheetTitle}
              interestedSheetTab={state.interestedSheetTab}
              interestedSheetGid={state.interestedSheetGid}
              interestedSheetExists={state.interestedSheetExists}
              records={state.interestedRecords}
              analytics={state.interestedAnalytics}
              lastSyncedAt={state.interestedLastSyncedAt}
              isSyncing={state.isSyncingInterests}
              isGoogleAuthed={isSignedIn}
              error={state.interestError}
              onRefresh={() =>
                state.handleSyncInterestedSheet(
                  undefined,
                  state.customersCountRef.current,
                  false,
                  { analyzePastCalls: true }
                )
              }
              onEnsureSheet={state.handleEnsureInterestedSheet}
              onGoToCustomers={() => setActiveTab('customers')}
              onDismissError={() => state.setInterestError(null)}
            />
          )}

          {activeTab === 'history' && (
            <CallHistoryView
              history={state.callHistory}
              isRefreshing={state.isRefreshingHistory}
              onRefresh={() => void state.fetchCallHistory()}
            />
          )}

          {activeTab === 'voice' && (
            <VoiceSettingsView
              config={state.agentConfig}
              capabilities={state.capabilities}
              isGoogleAuthed={isSignedIn}
              customers={state.customers}
              isSavingInboundConfig={state.isSavingInboundConfig}
              inboundConfigSavedAt={state.inboundConfigSavedAt}
              onUpdateConfig={state.handleUpdateAgentConfig}
              onStartOutboundDemo={(customer) => {
                const isRetry =
                  customer.status !== 'Pending' && customer.status !== 'Calling';
                state.handleRequestSingleCall(customer, isRetry, 'voice-demo');
              }}
              onStartInboundDemo={(callerPhone) =>
                void state.startInboundBookingDemo(callerPhone)
              }
            />
          )}

          {activeTab === 'sheet' && (
            <SheetSettingsView
              spreadsheetUrlInput={state.spreadsheetUrlInput}
              connectedSheetTitle={state.connectedSheetTitle}
              connectedTab={state.connectedTab}
              availableTabs={state.availableTabs}
              headers={state.sheetHeaders}
              columnMap={state.columnMap}
              lastSyncedAt={state.lastSyncedAt}
              googleUserEmail={state.googleUserEmail}
              isGoogleSigningIn={state.isGoogleSigningIn}
              isSyncing={state.isSyncing}
              sheetError={state.sheetError}
              agentConfig={state.agentConfig}
              capabilities={state.capabilities}
              workspaceSettings={state.workspaceSettings}
              isSavingWorkspaceSettings={state.isSavingWorkspaceSettings}
              onSaveWorkspaceSettings={state.handleSaveWorkspaceSettings}
              onGoogleSignIn={() => void state.handleGoogleSignIn()}
              onGoogleSignOut={() => void state.handleGoogleSignOut()}
              onChangeSheetUrl={state.setSpreadsheetUrlInput}
              onChangeTab={state.setConnectedTab}
              onSyncSheet={(tab) => state.handleSyncSheet(tab, false)}
              onDisconnectSheet={state.handleDisconnectSheet}
              onUpdateConfig={state.handleUpdateAgentConfig}
            />
          )}
        </PageShell>
      )}

      <AuthModal
        open={authModalOpen}
        isSigningIn={state.isGoogleSigningIn}
        authError={state.authModalError}
        onClose={() => setAuthModalOpen(false)}
        onContinueWithGoogle={() => void handleContinueWithGoogle()}
      />

      <CallAuthModal
        request={state.pendingAuthRequest}
        onClose={() => state.setPendingAuthRequest(null)}
      />

      <LiveVoiceDemoModal
        session={state.activeVoiceDemo}
        onFinished={state.handleVoiceDemoFinished}
      />

      <ConfirmDialog
        request={confirmRequest}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setConfirmRequest(null);
        }}
        onConfirm={() => void handleConfirmExecute()}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
