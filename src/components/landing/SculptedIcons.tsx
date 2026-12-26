import React, { useId } from 'react';

/**
 * Whisper-subtle frosted-glass micro-diffusion overlay (never metallic or gritty).
 */
export const BrushedGrainStyle: React.CSSProperties = {
  backgroundImage:
    'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 180 180\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'f\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'1.1\' numOctaves=\'2\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23f)\' opacity=\'0.35\'/%3E%3C/svg%3E")',
  backgroundSize: '140px 140px',
  mixBlendMode: 'soft-light',
};

interface MedallionProps {
  active?: boolean;
  tone?: 'ember' | 'emerald' | 'slate';
  size?: 'sm' | 'md';
  children: React.ReactNode;
}

/**
 * Translucent frosted-glass icon capsule that lets moving background smoke glow softly through.
 */
export const IconMedallion: React.FC<MedallionProps> = ({
  active = false,
  tone = 'ember',
  size = 'md',
  children,
}) => {
  const dim = size === 'sm' ? 'h-9 w-9 rounded-[12px]' : 'h-12 w-12 rounded-[16px]';
  const ringClass = active
    ? tone === 'emerald'
      ? 'border-[#A6F9CC]/40 shadow-[0_0_26px_rgba(77,212,138,0.22),inset_0_1px_1px_rgba(255,255,255,0.42),inset_0_-1px_1px_rgba(125,240,178,0.16)]'
      : 'border-[#FFCBB0]/45 shadow-[0_0_28px_rgba(255,118,62,0.24),inset_0_1px_1px_rgba(255,245,238,0.46),inset_0_-1px_1px_rgba(255,138,88,0.18)]'
    : 'border-white/[0.18] shadow-[0_8px_24px_rgba(0,0,0,0.22),inset_0_1px_0.5px_rgba(255,255,255,0.28)]';

  const bgClass = active
    ? tone === 'emerald'
      ? 'bg-[radial-gradient(125%_110%_at_25%_12%,rgba(166,249,204,0.28)_0%,rgba(77,212,138,0.11)_52%,rgba(255,255,255,0.03)_100%)]'
      : 'bg-[radial-gradient(125%_110%_at_25%_12%,rgba(255,204,174,0.30)_0%,rgba(255,107,53,0.12)_52%,rgba(255,255,255,0.03)_100%)]'
    : 'bg-[linear-gradient(145deg,rgba(255,255,255,0.12)_0%,rgba(255,255,255,0.035)_55%,rgba(255,255,255,0.015)_100%)]';

  return (
    <div
      className={`relative inline-flex ${dim} shrink-0 items-center justify-center overflow-hidden border backdrop-blur-xl ${ringClass} ${bgClass} transition-all duration-300`}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.14]" style={BrushedGrainStyle} />
      {/* Soft luminous glass dome sheen */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-2 -left-2 right-0 h-[56%] rounded-b-full bg-gradient-to-b from-white/[0.26] via-white/[0.05] to-transparent"
      />
      <span className="relative z-10 flex items-center justify-center">{children}</span>
    </div>
  );
};

/**
 * Translucent frosted-glass handset icon with luminous rim & delicate acoustic ripples.
 */
export const CallSculptIcon: React.FC<{ className?: string; active?: boolean }> = ({
  className = 'h-6 w-6',
  active = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const glassId = `vdCallGlass-${uid}`;
  const arcId = `vdCallArc-${uid}`;
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={glassId} x1="5" y1="4" x2="26" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={active ? '0.92' : '0.78'} />
          <stop offset="55%" stopColor={active ? '#FFC6A4' : '#E2DCD9'} stopOpacity={active ? '0.68' : '0.45'} />
          <stop offset="100%" stopColor={active ? '#FF7B47' : '#B8B0AC'} stopOpacity={active ? '0.42' : '0.26'} />
        </linearGradient>
        <linearGradient id={arcId} x1="18" y1="4" x2="29" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF5ED" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#FF9663" stopOpacity="0.24" />
        </linearGradient>
      </defs>
      <path
        d="M19.5 6.8a7.4 7.4 0 0 1 5.7 5.7"
        stroke={active ? `url(#${arcId})` : 'rgba(255,255,255,0.42)'}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M19.1 10.6a3.9 3.9 0 0 1 2.9 2.9"
        stroke={active ? `url(#${arcId})` : 'rgba(255,255,255,0.52)'}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M9.6 6.2c.7-.3 1.6-.1 2.1.5l2.1 2.8c.5.7.4 1.6-.2 2.2l-1.3 1.2c-.3.3-.4.8-.2 1.2 1.1 2.2 3.1 4.2 5.3 5.3.4.2.9.1 1.2-.2l1.2-1.3c.6-.6 1.5-.7 2.2-.2l2.8 2.1c.6.5.8 1.4.5 2.1l-.9 2.2c-.5 1.1-1.6 1.8-2.8 1.7-4.7-.4-9.1-2.5-12.5-5.9S3.9 12.1 3.5 7.4c-.1-1.2.6-2.3 1.7-2.8l4.4 1.6Z"
        fill={`url(#${glassId})`}
        stroke="rgba(255,255,255,0.72)"
        strokeWidth="0.7"
        transform="translate(1.5 1.5) scale(0.92)"
      />
      <path
        d="M6.8 9.1c.4 3.4 2.1 6.7 4.7 9.3"
        stroke="rgba(255,255,255,0.62)"
        strokeWidth="0.8"
        strokeLinecap="round"
      />
    </svg>
  );
};

/**
 * Stacked translucent frosted-glass spreadsheet icon with soft luminous rows.
 */
export const SheetSculptIcon: React.FC<{ className?: string; active?: boolean }> = ({
  className = 'h-6 w-6',
  active = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const bodyId = `vdSheetGlass-${uid}`;
  const headerId = `vdSheetHead-${uid}`;
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={bodyId} x1="5" y1="6" x2="24" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={active ? '0.42' : '0.28'} />
          <stop offset="100%" stopColor={active ? '#FFA77A' : '#FFFFFF'} stopOpacity={active ? '0.16' : '0.08'} />
        </linearGradient>
        <linearGradient id={headerId} x1="8" y1="9" x2="21" y2="13" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={active ? '#FFD2B8' : '#FFFFFF'} stopOpacity={active ? '0.88' : '0.58'} />
          <stop offset="100%" stopColor={active ? '#FF7B47' : '#DCD7D4'} stopOpacity={active ? '0.62' : '0.28'} />
        </linearGradient>
      </defs>
      <rect
        x="9"
        y="4"
        width="17"
        height="21"
        rx="3.2"
        fill="rgba(255,255,255,0.08)"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="0.7"
      />
      <rect
        x="6"
        y="7"
        width="17"
        height="21"
        rx="3.2"
        fill={`url(#${bodyId})`}
        stroke="rgba(255,255,255,0.62)"
        strokeWidth="0.75"
      />
      <rect x="8.5" y="9.5" width="12" height="3.1" rx="1" fill={`url(#${headerId})`} />
      <rect x="8.5" y="14.5" width="4.4" height="2.3" rx="0.6" fill="rgba(255,255,255,0.26)" />
      <rect x="14.1" y="14.5" width="6.4" height="2.3" rx="0.6" fill="rgba(255,255,255,0.2)" />
      <rect x="8.5" y="18.3" width="4.4" height="2.3" rx="0.6" fill="rgba(255,255,255,0.22)" />
      <rect x="14.1" y="18.3" width="6.4" height="2.3" rx="0.6" fill={active ? 'rgba(125,240,178,0.82)' : 'rgba(255,255,255,0.36)'} />
      <rect x="8.5" y="22.1" width="12" height="2.1" rx="0.6" fill="rgba(255,255,255,0.16)" />
    </svg>
  );
};

/**
 * Translucent frosted-glass calendar check emblem with soft emerald glass seal.
 */
export const OutcomesSculptIcon: React.FC<{ className?: string; active?: boolean }> = ({
  className = 'h-6 w-6',
  active = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const bodyId = `vdOutGlass-${uid}`;
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={bodyId} x1="5" y1="6" x2="26" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={active ? '0.42' : '0.28'} />
          <stop offset="100%" stopColor={active ? '#A6F9CC' : '#FFFFFF'} stopOpacity={active ? '0.14' : '0.07'} />
        </linearGradient>
      </defs>
      <rect
        x="5.5"
        y="7.5"
        width="21"
        height="19.5"
        rx="4"
        fill={`url(#${bodyId})`}
        stroke="rgba(255,255,255,0.62)"
        strokeWidth="0.75"
      />
      <path d="M5.5 11.4a3.9 3.9 0 0 1 3.9-3.9h13.2a3.9 3.9 0 0 1 3.9 3.9v1.8h-21v-1.8Z" fill="rgba(255,255,255,0.18)" />
      <rect x="10.2" y="4.8" width="2.2" height="5" rx="1.1" fill="rgba(255,255,255,0.78)" />
      <rect x="19.6" y="4.8" width="2.2" height="5" rx="1.1" fill="rgba(255,255,255,0.78)" />
      <circle
        cx="16"
        cy="20"
        r="4.9"
        fill={active ? 'rgba(125,240,178,0.22)' : 'rgba(255,255,255,0.12)'}
        stroke={active ? 'rgba(166,249,204,0.88)' : 'rgba(255,255,255,0.45)'}
        strokeWidth="0.85"
      />
      <path
        d="M13.6 20l1.6 1.7 3.4-3.6"
        stroke={active ? '#C8FFE2' : '#FFFFFF'}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

/**
 * Translucent emerald frosted-glass WhatsApp / Message bubble icon.
 */
export const WhatsAppSculptIcon: React.FC<{ className?: string }> = ({ className = 'h-6 w-6' }) => {
  const uid = useId().replace(/:/g, '');
  const bodyId = `vdWaGlass-${uid}`;
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={bodyId} x1="6" y1="5" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D7FFEA" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#3DD084" stopOpacity="0.28" />
        </linearGradient>
      </defs>
      <path
        d="M16 5.5c-5.8 0-10.5 4.3-10.5 9.6 0 2 .7 3.9 1.9 5.5L6 26.2l6-1.6c1.2.4 2.6.7 4 .7 5.8 0 10.5-4.3 10.5-9.6S21.8 5.5 16 5.5Z"
        fill={`url(#${bodyId})`}
        stroke="rgba(220,255,236,0.78)"
        strokeWidth="0.85"
      />
      <path d="M11.6 14.2h8.8M11.6 17.6h5.6" stroke="rgba(255,255,255,0.9)" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
};

/**
 * Translucent peach-frosted glass Envelope icon.
 */
export const MailSculptIcon: React.FC<{ className?: string }> = ({ className = 'h-6 w-6' }) => {
  const uid = useId().replace(/:/g, '');
  const bodyId = `vdMailGlass-${uid}`;
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={bodyId} x1="4" y1="7" x2="28" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF5EE" stopOpacity="0.56" />
          <stop offset="100%" stopColor="#FF8D5C" stopOpacity="0.24" />
        </linearGradient>
      </defs>
      <rect
        x="4.5"
        y="7.5"
        width="23"
        height="17"
        rx="3.4"
        fill={`url(#${bodyId})`}
        stroke="rgba(255,244,236,0.74)"
        strokeWidth="0.85"
      />
      <path
        d="M6.4 9.8L16 17.2l9.6-7.4"
        stroke="rgba(255,255,255,0.88)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
