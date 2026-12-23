import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmDialogRequest {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  onConfirm: () => Promise<void> | void;
}

interface ConfirmDialogProps {
  request: ConfirmDialogRequest | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  request,
  busy = false,
  onCancel,
  onConfirm,
}) => {
  if (!request) return null;

  const isDanger = request.tone === 'danger';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vd-confirm-title"
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-[20px] border border-black/8 dark:border-white/10 bg-white dark:bg-[#151517] shadow-[0_24px_70px_rgba(0,0,0,0.18)] overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F2511F]/12 text-[#F2511F] shrink-0">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2
              id="vd-confirm-title"
              className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]"
            >
              {request.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation dialog"
            className="rounded-full p-1.5 text-[#8A8A8E] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#0B0B0C] dark:hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="px-6 pb-6 text-sm text-[#3A3A3C] dark:text-[#C7C7CC] leading-relaxed">
          {request.description}
        </p>

        <div className="flex items-center justify-end gap-2.5 border-t border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#111113] px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex items-center justify-center h-10 px-4 rounded-full border border-black/12 dark:border-white/14 bg-white dark:bg-[#151517] text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            {request.cancelLabel || 'Cancel'}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`inline-flex items-center justify-center h-10 px-5 rounded-full text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
              isDanger
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-[#0B0B0C] text-white hover:bg-[#232326] dark:bg-white dark:text-[#0B0B0C] dark:hover:bg-[#EAEAEF]'
            }`}
          >
            {busy ? 'Working...' : request.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
};
