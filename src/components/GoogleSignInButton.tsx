import React from 'react';
import { LogOut } from 'lucide-react';

interface GoogleSignInButtonProps {
  userEmail: string | null;
  isLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  fullWidth?: boolean;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  userEmail,
  isLoading,
  onSignIn,
  onSignOut,
  fullWidth = true,
}) => {
  if (userEmail) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-[14px] border border-black/8 dark:border-white/10 bg-[#FAF9F7] dark:bg-[#1D1D20] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-[#8A8A8E]">
            Signed in (stays logged in)
          </div>
          <div
            className="truncate text-xs font-semibold text-[#0B0B0C] dark:text-[#F5F5F7]"
            title={userEmail}
          >
            {userEmail}
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          aria-label="Sign out of Google"
          title="Log out"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/10 dark:border-white/12 bg-white dark:bg-[#151517] text-[#3A3A3C] dark:text-[#C7C7CC] hover:text-[#0B0B0C] dark:hover:text-white transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onSignIn}
      disabled={isLoading}
      className={`gsi-material-button ${fullWidth ? 'w-full' : ''}`}
    >
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon" aria-hidden="true">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            style={{ display: 'block' }}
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
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        </div>
        <span className="gsi-material-button-contents">
          {isLoading ? 'Connecting Google...' : 'Sign in with Google'}
        </span>
      </div>
    </button>
  );
};
