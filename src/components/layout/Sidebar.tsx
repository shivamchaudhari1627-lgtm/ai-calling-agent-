import React from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  Mail,
  MessageSquare,
  Mic,
  PhoneIncoming,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../ui/BrandLogo';

export type DashboardTab =
  | 'overview'
  | 'history'
  | 'bookings'
  | 'customers'
  | 'analytics'
  | 'whatsapp'
  | 'email'
  | 'voice'
  | 'sheet';

export interface SidebarNavItem {
  id: DashboardTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number | null;
}

export const SIDEBAR_NAV_META: Array<{
  id: DashboardTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'history', label: 'Call History', icon: History },
  { id: 'bookings', label: 'Bookings', icon: PhoneIncoming },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'analytics', label: 'Interest Analytics', icon: BarChart3 },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageSquare },
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'voice', label: 'Voice Settings', icon: Mic },
  { id: 'sheet', label: 'Sheet Settings', icon: FileSpreadsheet },
];

interface SidebarProps {
  activeTab: DashboardTab;
  collapsed: boolean;
  mobileOpen: boolean;
  badges: Partial<Record<DashboardTab, number | null>>;
  onSelectTab: (tab: DashboardTab) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onOpenLanding?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  collapsed,
  mobileOpen,
  badges,
  onSelectTab,
  onToggleCollapse,
  onCloseMobile,
  onOpenLanding,
}) => {
  const renderNavItems = (isCollapsed: boolean, closeDrawerOnClick: boolean) => (
    <nav aria-label="Dashboard navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
      {SIDEBAR_NAV_META.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        const badge = badges[item.id];
        return (
          <button
            key={item.id}
            type="button"
            title={isCollapsed ? item.label : undefined}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => {
              onSelectTab(item.id);
              if (closeDrawerOnClick) onCloseMobile();
            }}
            className={`group relative w-full flex items-center justify-between rounded-[12px] px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
              isActive
                ? 'bg-[#FAF9F7] dark:bg-[#1D1D20] text-[#0B0B0C] dark:text-[#F5F5F7] font-semibold'
                : 'text-[#3A3A3C] dark:text-[#C7C7CC] hover:bg-[#FAF9F7]/70 dark:hover:bg-white/5 hover:text-[#0B0B0C] dark:hover:text-white font-medium'
            }`}
          >
            {/* Soft orange active indicator on left */}
            <span
              aria-hidden="true"
              className={`absolute left-1 top-2 bottom-2 w-1 rounded-full transition-opacity ${
                isActive ? 'bg-[#F2511F] opacity-100' : 'opacity-0'
              }`}
            />

            <span
              className={`flex items-center gap-3 min-w-0 ${
                isCollapsed ? 'mx-auto' : 'pl-2'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 transition-colors ${
                  isActive
                    ? 'text-[#F2511F]'
                    : 'text-[#8A8A8E] group-hover:text-[#0B0B0C] dark:group-hover:text-white'
                }`}
              />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </span>

            {!isCollapsed && badge !== null && badge !== undefined && badge > 0 && (
              <span className="font-mono text-xs text-[#8A8A8E] tabular-nums shrink-0 pl-2">
                {badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 z-30 border-r border-black/6 dark:border-white/8 bg-white dark:bg-[#151517] transition-[width] duration-200 ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-64'
        }`}
      >
        <div className="flex h-16 items-center justify-between px-4 border-b border-black/6 dark:border-white/8">
          <button
            type="button"
            onClick={() => (onOpenLanding ? onOpenLanding() : onSelectTab('overview'))}
            aria-label="VaaniDial home"
            className="text-left focus-visible:outline-none"
          >
            <BrandLogo size="sm" showWordmark={!collapsed} />
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#8A8A8E] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#0B0B0C] dark:hover:text-white transition-colors shrink-0"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {renderNavItems(collapsed, false)}
      </aside>

      {/* Mobile Hamburger Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-white dark:bg-[#151517] border-r border-black/8 dark:border-white/10 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
            <div className="flex h-16 items-center justify-between px-5 border-b border-black/6 dark:border-white/8">
              <button
                type="button"
                onClick={() => {
                  onCloseMobile();
                  if (onOpenLanding) onOpenLanding();
                }}
              >
                <BrandLogo size="sm" showWordmark />
              </button>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="rounded-full p-2 text-[#8A8A8E] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#0B0B0C] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {renderNavItems(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
