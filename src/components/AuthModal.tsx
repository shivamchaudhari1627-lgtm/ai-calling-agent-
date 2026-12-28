import React from 'react';
import { ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import { BrandLogo } from './ui/BrandLogo';
import { ACTIVE_FIREBASE_PROJECT_ID } from '../services/googleSheetsClient';

interface AuthModalProps {
  open: boolean;
  isSigningIn: boolean;
  authError: string | null;
  onClose: () => void;
  onContinueWithGoogle: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  isSigningIn,
  authError,
  onClose,
  onContinueWithGoogle,
}) => {
  if (!open) return null;

  const showFirebaseConsoleLink =
    Boolean(authError && ACTIVE_FIREBASE_PROJECT_ID) &&
    /authorized domains|not enabled in firebase authentication/i.test(authError || '');
  const firebaseConsoleUrl = /not enabled/i.test(authError || '')
    ? `https://console.firebase.google.com/project/${ACTIVE_FIREBASE_PROJECT_ID}/authentication/providers`
    : `https://console.firebase.google.com/project/${ACTIVE_FIREBASE_PROJECT_ID}/authentication/settings`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vd-auth-modal-title"
      data-lenis-prevent
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#FAF9F7]/85 dark:bg-[#0B0B0C]/85 backdrop-blur-md p-4"
    >
      <div className="relative w-full max-w-md rounded-[20px] border border-black/8 dark:border-white/10 bg-white dark:bg-[#151517] p-8 shadow-[0_20px_60px_rgba(0,0,0,0.08)]">
        <button
          type="button"
          onClick={onClose}
          disabled={isSigningIn}
          aria-label="Close sign in dialog"
          className="absolute right-5 top-5 rounded-full p-2 text-[#8A8A8E] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#0B0B0C] dark:hover:text-white transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center text-center space-y-5">
          <BrandLogo size="md" showWordmark />

          <div className="space-y-2">
            <h2
              id="vd-auth-modal-title"
              className="font-display text-2xl font-semibold tracking-tight text-[#0B0B0C] dark:text-[#F5F5F7]"
            >
              Sign in to VaaniDial
            </h2>
            <p className="text-sm text-[#3A3A3C] dark:text-[#C7C7CC] leading-relaxed max-w-xs mx-auto">
              Connect your Google account and Spreadsheet to automate AI voice calls and WhatsApp follow-ups.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="w-full rounded-[12px] border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-left text-xs text-red-700 dark:text-red-300 leading-relaxed space-y-2"
            >
              <p>{authError}</p>
              {showFirebaseConsoleLink && (
                <a
                  href={firebaseConsoleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-2 hover:opacity-80"
                >
                  <span>Open Firebase Auth Console ({ACTIVE_FIREBASE_PROJECT_ID})</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onContinueWithGoogle}
            disabled={isSigningIn}
            className="vd-btn-primary w-full justify-center gap-3"
          >
            {isSigningIn ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <svg
                viewBox="0 0 48 48"
                className="h-4 w-4 shrink-0"
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
            )}
            <span>{isSigningIn ? 'Connecting Google...' : 'Continue with Google'}</span>
          </button>

          <div className="flex items-center justify-center gap-2 text-[11px] text-[#8A8A8E] pt-1">
            <ShieldCheck className="h-3.5 w-3.5 text-[#F2511F] shrink-0" aria-hidden="true" />
            <span>
              Your OAuth Sheets token stays in browser memory · Privacy &amp; Terms apply
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
