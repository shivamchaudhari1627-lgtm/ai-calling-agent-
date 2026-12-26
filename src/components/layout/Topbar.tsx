import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import type {
  EmailStatusResponse,
  ServerCapabilities,
  WhatsAppStatusResponse,
} from '../../types/calling';
import type { ThemeMode } from '../../hooks/useTheme';

interface TopbarProps {
  pageTitle: string;
  userEmail: string | null;
  connectedSheetTitle: string | null;
  capabilities: ServerCapabilities | null;
  whatsappStatus: WhatsAppStatusResponse | null;
  emailStatus?: EmailStatusResponse | null;
  isSyncing: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenMobileNav: () => void;
  onSyncSheet: () => void;
  onConnectSheet: () => void;
  onSignOut: () => void;
  onOpenLanding: () => void;
}

type StatusTone = 'green' | 'amber' | 'red';

function StatusChip({
  label,
  tone,
  title,
}: {
  label: string;
  tone: StatusTone;
  title?: string;
}) {
  const dotColor =
    tone === 'green'
      ? 'bg-emerald-500'
      : tone === 'amber'
        ? 'bg-amber-500'
        : 'bg-red-500';

  return (
    <span
      title={title}
      className="inline-flex items-center gap-1.5 rounded-full border border-black/8 dark:border-white/10 bg-[#FAF9F7] dark:bg-[#1D1D20] px-2.5 py-1 text-[11px] font-medium text-[#3A3A3C] dark:text-[#C7C7CC] whitespace-nowrap shrink-0"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

function getUserInitials(email: string | null): string {
  if (!email) return 'VD';
  const clean = email.split('@')[0] || 'VD';
  const parts = clean.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export const Topbar: React.FC<TopbarProps> = ({
  pageTitle,
  userEmail,
  connectedSheetTitle,
  capabilities,
  whatsappStatus,
  emailStatus,
  isSyncing,
  theme,
  onToggleTheme,
  onOpenMobileNav,
  onSyncSheet,
  onConnectSheet,
  onSignOut,
  onOpenLanding,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [menuOpen]);

  const telephonyTone: StatusTone = capabilities?.telephony.configured ? 'green' : 'amber';
  const geminiTone: StatusTone = capabilities?.geminiConfigured ? 'green' : 'red';
  const sheetTone: StatusTone = connectedSheetTitle ? 'green' : 'amber';
  const whatsappTone: StatusTone = whatsappStatus?.configured
    ? 'green'
    : whatsappStatus?.webSession.status === 'error'
      ? 'red'
      : 'amber';
  const smtpConfigured = Boolean(emailStatus?.configured ?? capabilities?.email?.configured);
  const smtpTone: StatusTone = smtpConfigured
    ? emailStatus?.smtp.lastVerifyOk === false
      ? 'red'
      : 'green'
    : 'amber';

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-black/6 dark:border-white/8 bg-[#FAF9F7]/90 dark:bg-[#0B0B0C]/90 backdrop-blur-md px-4 sm:px-6 lg:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] text-[#0B0B0C] dark:text-[#F5F5F7] shrink-0"
        >
          <Menu className="h-4 w-4" />
        </button>
        <h1 className="font-display text-lg sm:text-xl font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] truncate">
          {pageTitle}
        </h1>
      </div>

      {/* Center/Right Telemetry Status Chips (desktop) */}
      <div className="hidden xl:flex items-center gap-2">
        <StatusChip
          label="Plivo"
          tone={telephonyTone}
          title={capabilities?.telephony.configured ? 'Plivo ready' : 'Plivo not configured'}
        />
        <StatusChip
          label="Gemini"
          tone={geminiTone}
          title={capabilities?.geminiConfigured ? 'Gemini voice & AI ready' : 'Missing GEMINI_API_KEY'}
        />
        <StatusChip
          label="Google Sheet"
          tone={sheetTone}
          title={connectedSheetTitle ? `Linked: ${connectedSheetTitle}` : 'No sheet linked'}
        />
        <StatusChip
          label="WhatsApp"
          tone={whatsappTone}
          title={whatsappStatus?.configured ? 'WhatsApp connected' : 'WhatsApp not linked'}
        />
        <StatusChip
          label="SMTP"
          tone={smtpTone}
          title={
            smtpConfigured
              ? emailStatus?.senderDisplay || capabilities?.email?.senderDisplay || 'SMTP ready'
              : 'SMTP email not configured'
          }
        />
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {connectedSheetTitle ? (
          <button
            type="button"
            onClick={onSyncSheet}
            disabled={isSyncing}
            className="hidden sm:inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[#0B0B0C] dark:bg-white text-white dark:text-[#0B0B0C] text-xs font-medium hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Sheet'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnectSheet}
            className="hidden sm:inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[#0B0B0C] dark:bg-white text-white dark:text-[#0B0B0C] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <span>Connect Sheet</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white transition-colors"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        {/* User Avatar Menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Account menu"
            aria-expanded={menuOpen}
            className="inline-flex items-center gap-2 h-10 pl-1.5 pr-2.5 rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-[#FAF9F7] dark:hover:bg-[#1D1D20] transition-colors"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#0B0B0C] dark:bg-white text-white dark:text-[#0B0B0C] text-[11px] font-semibold">
              {getUserInitials(userEmail)}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-[#8A8A8E]" aria-hidden="true" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-[16px] border border-black/8 dark:border-white/10 bg-white dark:bg-[#151517] p-2 shadow-[0_20px_50px_rgba(0,0,0,0.14)] z-50">
              <div className="px-3 py-2 border-b border-black/6 dark:border-white/8">
                <div className="text-[11px] text-[#8A8A8E]">Signed in as</div>
                <div className="truncate text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] mt-0.5">
                  {userEmail || 'Google Account'}
                </div>
              </div>

              <div className="xl:hidden px-3 py-2.5 border-b border-black/6 dark:border-white/8 flex flex-wrap gap-1.5">
                <StatusChip label="Plivo" tone={telephonyTone} />
                <StatusChip label="Gemini" tone={geminiTone} />
                <StatusChip label="Sheet" tone={sheetTone} />
                <StatusChip label="WhatsApp" tone={whatsappTone} />
                <StatusChip label="SMTP" tone={smtpTone} />
              </div>

              <div className="pt-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenLanding();
                  }}
                  className="w-full flex items-center gap-2 rounded-[10px] px-3 py-2 text-xs font-medium text-[#3A3A3C] dark:text-[#C7C7CC] hover:bg-[#FAF9F7] dark:hover:bg-white/5 hover:text-[#0B0B0C] dark:hover:text-white transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>View Landing Page</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full flex items-center gap-2 rounded-[10px] px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
