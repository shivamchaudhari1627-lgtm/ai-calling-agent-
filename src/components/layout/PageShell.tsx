import React from 'react';
import type {
  EmailStatusResponse,
  ServerCapabilities,
  WhatsAppStatusResponse,
} from '../../types/calling';
import type { ThemeMode } from '../../hooks/useTheme';
import { Sidebar, SIDEBAR_NAV_META, type DashboardTab } from './Sidebar';
import { Topbar } from './Topbar';

interface PageShellProps {
  activeTab: DashboardTab;
  collapsed: boolean;
  mobileNavOpen: boolean;
  badges: Partial<Record<DashboardTab, number | null>>;
  userEmail: string | null;
  connectedSheetTitle: string | null;
  capabilities: ServerCapabilities | null;
  whatsappStatus: WhatsAppStatusResponse | null;
  emailStatus?: EmailStatusResponse | null;
  isSyncing: boolean;
  theme: ThemeMode;
  onSelectTab: (tab: DashboardTab) => void;
  onToggleCollapse: () => void;
  onOpenMobileNav: () => void;
  onCloseMobileNav: () => void;
  onToggleTheme: () => void;
  onSyncSheet: () => void;
  onSignOut: () => void;
  onOpenLanding: () => void;
  children: React.ReactNode;
}

export const PageShell: React.FC<PageShellProps> = ({
  activeTab,
  collapsed,
  mobileNavOpen,
  badges,
  userEmail,
  connectedSheetTitle,
  capabilities,
  whatsappStatus,
  emailStatus,
  isSyncing,
  theme,
  onSelectTab,
  onToggleCollapse,
  onOpenMobileNav,
  onCloseMobileNav,
  onToggleTheme,
  onSyncSheet,
  onSignOut,
  onOpenLanding,
  children,
}) => {
  const pageTitle =
    SIDEBAR_NAV_META.find((item) => item.id === activeTab)?.label ?? 'Overview';

  return (
    <div className="min-h-screen bg-[#FAF9F7] dark:bg-[#0B0B0C] text-[#0B0B0C] dark:text-[#F5F5F7] flex overflow-x-clip">
      <Sidebar
        activeTab={activeTab}
        collapsed={collapsed}
        mobileOpen={mobileNavOpen}
        badges={badges}
        onSelectTab={onSelectTab}
        onToggleCollapse={onToggleCollapse}
        onCloseMobile={onCloseMobileNav}
        onOpenLanding={onOpenLanding}
      />

      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          collapsed ? 'lg:pl-[76px]' : 'lg:pl-64'
        }`}
      >
        <Topbar
          pageTitle={pageTitle}
          userEmail={userEmail}
          connectedSheetTitle={connectedSheetTitle}
          capabilities={capabilities}
          whatsappStatus={whatsappStatus}
          emailStatus={emailStatus}
          isSyncing={isSyncing}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onOpenMobileNav={onOpenMobileNav}
          onSyncSheet={onSyncSheet}
          onConnectSheet={() => onSelectTab('sheet')}
          onSignOut={onSignOut}
          onOpenLanding={onOpenLanding}
        />

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
