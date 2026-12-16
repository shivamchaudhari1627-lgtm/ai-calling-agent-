import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck,
  ExternalLink,
  Mic,
  PhoneIncoming,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { BookingStatus, InboundBookingRecord } from '../types/calling';
import { BOOKINGS_SHEET_TAB_NAME } from '../utils/inboundBookings';

interface BookingsViewProps {
  bookings: InboundBookingRecord[];
  totalInboundCalls: number;
  confirmedBookings: number;
  syncedToSheetCount: number;
  pendingSyncCount: number;
  connectedSpreadsheetId: string | null;
  connectedSheetTitle: string | null;
  bookingsSheetTab: string;
  bookingsSheetGid: number | null;
  bookingsSheetExists: boolean;
  lastSyncedAt: string | null;
  isSyncing: boolean;
  isGoogleAuthed: boolean;
  geminiConfigured: boolean;
  exotelCallerId: string;
  error: string | null;
  onSyncBookings: (ensureTab?: boolean) => Promise<void>;
  onStartInboundDemo: () => void;
  onDismissError: () => void;
}

const BOOKING_STATUS_FILTERS: ReadonlyArray<'ALL' | BookingStatus> = [
  'ALL',
  'Confirmed',
  'Follow-up',
  'Pending',
  'Cancelled',
];

const BOOKING_STATUS_STYLE: Record<BookingStatus, string> = {
  Confirmed: 'text-emerald-700 font-semibold',
  'Follow-up': 'text-zinc-900 font-medium',
  Pending: 'text-amber-700 font-medium',
  Cancelled: 'text-red-700 font-medium',
};

export const BookingsView: React.FC<BookingsViewProps> = ({
  bookings,
  totalInboundCalls,
  confirmedBookings,
  syncedToSheetCount,
  pendingSyncCount,
  connectedSpreadsheetId,
  connectedSheetTitle,
  bookingsSheetTab,
  bookingsSheetGid,
  bookingsSheetExists,
  lastSyncedAt,
  isSyncing,
  isGoogleAuthed,
  geminiConfigured,
  exotelCallerId,
  error,
  onSyncBookings,
  onStartInboundDemo,
  onDismissError,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const sheetExternalUrl = useMemo(() => {
    if (!connectedSpreadsheetId) return null;
    const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      connectedSpreadsheetId
    )}/edit`;
    return bookingsSheetGid !== null ? `${base}#gid=${bookingsSheetGid}` : base;
  }, [connectedSpreadsheetId, bookingsSheetGid]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((item) => {
      if (statusFilter !== 'ALL' && item.bookingStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        item.customerName.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.equipmentItem.toLowerCase().includes(q) ||
        item.detailsQuantity.toLowerCase().includes(q) ||
        item.preferredDateTime.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q)
      );
    });
  }, [bookings, statusFilter, searchQuery]);

  const isSheetConnected = Boolean(connectedSpreadsheetId && connectedSheetTitle);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Inbound Bookings
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            {isSheetConnected
              ? `Direct ExoPhone customer bookings stored on server and synced automatically to "${connectedSheetTitle}" · ${bookingsSheetTab || BOOKINGS_SHEET_TAB_NAME} tab.`
              : 'Direct ExoPhone customer bookings are captured automatically—even when this dashboard is closed—and sync to your Bookings tab once a Google Sheet is connected.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sheetExternalUrl && bookingsSheetExists && (
            <a
              href={sheetExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Bookings Sheet
            </a>
          )}

          {isSheetConnected && (
            <button
              type="button"
              onClick={() => void onSyncBookings(!bookingsSheetExists)}
              disabled={isSyncing || !isGoogleAuthed}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing
                ? 'Syncing...'
                : bookingsSheetExists
                  ? 'Sync Bookings Sheet'
                  : 'Create Bookings Tab'}
            </button>
          )}

          <button
            type="button"
            data-testid="btn-start-inbound-demo"
            onClick={onStartInboundDemo}
            disabled={!isGoogleAuthed || !geminiConfigured}
            title={
              !isGoogleAuthed
                ? 'Sign in with Google first to test the Inbound Booking Demo'
                : !geminiConfigured
                  ? 'GEMINI_API_KEY is required on the server'
                  : 'Simulate an inbound customer booking call in your browser'
            }
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Mic className="h-3.5 w-3.5" />
            Test Inbound Demo
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss bookings error"
            className="rounded p-0.5 text-red-500 hover:bg-red-100 hover:text-red-700 transition-colors shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-zinc-200 rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-r border-zinc-200 lg:border-b-0">
          <div className="text-xs text-zinc-500">Total Inbound Calls</div>
          <div
            data-testid="kpi-inbound-calls"
            className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums"
          >
            {totalInboundCalls}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 truncate">
            {exotelCallerId ? `ExoPhone ${exotelCallerId}` : 'Direct Voicebot stream'}
          </div>
        </div>

        <div className="px-5 py-4 border-b border-zinc-200 lg:border-b-0 lg:border-r">
          <div className="text-xs text-zinc-500">Confirmed Bookings</div>
          <div
            data-testid="kpi-confirmed-bookings"
            className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums"
          >
            {confirmedBookings}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 tabular-nums">
            {bookings.length} total captured
          </div>
        </div>

        <div className="px-5 py-4 border-r border-zinc-200">
          <div className="text-xs text-zinc-500">Synced to Sheet</div>
          <div
            data-testid="kpi-synced-bookings"
            className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums"
          >
            {syncedToSheetCount}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 truncate">
            {isSheetConnected
              ? `${bookingsSheetTab || BOOKINGS_SHEET_TAB_NAME} tab`
              : 'Connect sheet to sync'}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs text-zinc-500">Pending Sheet Sync</div>
          <div
            data-testid="kpi-pending-bookings"
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              pendingSyncCount > 0 ? 'text-amber-700' : 'text-zinc-900'
            }`}
          >
            {pendingSyncCount}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500 tabular-nums">
            {lastSyncedAt ? `Updated ${lastSyncedAt}` : 'Saved durably on server'}
          </div>
        </div>
      </div>

      {/* Live Bookings Table */}
      <section className="rounded-lg border border-zinc-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-zinc-100 p-1 w-fit">
            {BOOKING_STATUS_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === status
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {status === 'ALL' ? `All (${bookings.length})` : status}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search inbound bookings"
              placeholder="Search customer, phone, item..."
              className="w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500">
                <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Timestamp</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Customer Name</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Phone Number</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Equipment / Item</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Details / Quantity</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Preferred Date &amp; Time</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Booking Status</th>
                <th className="py-2.5 pl-3 pr-5 whitespace-nowrap">Call Summary</th>
              </tr>
            </thead>
            {filteredBookings.length > 0 && (
              <tbody className="divide-y divide-zinc-100 text-sm">
                {filteredBookings.map((item) => (
                  <tr key={item.id} className="hover:bg-zinc-50/70 transition-colors">
                    <td className="py-3 pl-5 pr-3 font-mono text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                      {item.timestamp || '—'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-medium text-zinc-900">{item.customerName}</div>
                      {item.callSid && (
                        <div className="font-mono text-[11px] text-zinc-400 truncate max-w-[140px]">
                          {item.callSid.startsWith('inbound_demo_') ? 'Inbound Demo' : 'ExoPhone Call'}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-zinc-800 tabular-nums whitespace-nowrap">
                      {item.phone || '—'}
                    </td>
                    <td className="py-3 px-3 text-xs font-medium text-zinc-900 max-w-[200px]">
                      <div className="truncate" title={item.equipmentItem}>
                        {item.equipmentItem}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs text-zinc-700 max-w-[200px]">
                      <div className="truncate" title={item.detailsQuantity}>
                        {item.detailsQuantity || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs text-zinc-800 whitespace-nowrap">
                      {item.preferredDateTime || '—'}
                    </td>
                    <td className="py-3 px-3 text-xs whitespace-nowrap">
                      <div className={BOOKING_STATUS_STYLE[item.bookingStatus]}>
                        {item.bookingStatus}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {item.sheetSynced ? 'Synced to Sheet' : 'Saved on Server'}
                      </div>
                    </td>
                    <td className="py-3 pl-3 pr-5 text-xs text-zinc-600 max-w-xs">
                      <div className="line-clamp-2" title={item.summary}>
                        {item.summary || '—'}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>

        {filteredBookings.length === 0 && (
          <div className="px-6 py-14 text-center">
            <div className="mx-auto max-w-md space-y-2">
              <div className="inline-flex items-center justify-center gap-1.5 font-display text-sm font-semibold text-zinc-900">
                {bookings.length === 0 ? (
                  <>
                    <PhoneIncoming className="h-4 w-4 text-zinc-500" />
                    <span>No Inbound Bookings Yet</span>
                  </>
                ) : (
                  <>
                    <CalendarCheck className="h-4 w-4 text-zinc-500" />
                    <span>No Matching Bookings</span>
                  </>
                )}
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                {bookings.length === 0
                  ? `When a customer dials your ExoPhone${
                      exotelCallerId ? ` (${exotelCallerId})` : ''
                    } or you run an Inbound Booking Demo, VaaniDial collects their name, equipment/service, quantity/details, and preferred slot, saves it durably on the server, and syncs it to the "${BOOKINGS_SHEET_TAB_NAME}" tab.`
                  : 'No bookings match your current status filter or search query.'}
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
