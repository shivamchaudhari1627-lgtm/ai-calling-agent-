import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';

/**
 * Tiny crisp L-bracket corner ticks placed on BusyBox-style architectural frames & cards.
 */
export const CornerBrackets: React.FC<{
  size?: number;
  className?: string;
  colorClass?: string;
}> = ({ size = 10, className = '', colorClass = 'border-white/60' }) => {
  const s = { width: size, height: size };
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 ${className}`}>
      <span style={s} className={`absolute -top-px -left-px border-t border-l ${colorClass}`} />
      <span style={s} className={`absolute -top-px -right-px border-t border-r ${colorClass}`} />
      <span style={s} className={`absolute -bottom-px -left-px border-b border-l ${colorClass}`} />
      <span style={s} className={`absolute -bottom-px -right-px border-b border-r ${colorClass}`} />
    </div>
  );
};

/**
 * Minimal isometric glass cube brand mark for navbar / footer.
 */
export const CubeMark: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <path
      d="M16 3L28 10V22L16 29L4 22V10L16 3Z"
      stroke="currentColor"
      strokeWidth="1.5"
      fill="rgba(255,255,255,0.08)"
    />
    <path d="M16 16L28 10M16 16L4 10M16 16V29" stroke="currentColor" strokeWidth="1.2" opacity="0.72" />
    <path d="M16 3L28 10L16 16L4 10L16 3Z" fill="rgba(255,255,255,0.22)" />
    <path d="M11 21L15 23.2V19.2L11 17V21Z" fill="rgba(255,255,255,0.75)" />
  </svg>
);

/**
 * Reusable SVG isometric frosted cube helper matching the BusyBox translucent crystal look.
 */
const IsoCube: React.FC<{
  x: number;
  y: number;
  scale?: number;
  variant?: 'glass' | 'ember' | 'dark';
  label?: string;
}> = ({ x, y, scale = 1, variant = 'glass', label }) => {
  const fills =
    variant === 'ember'
      ? {
          top: 'rgba(242, 66, 22, 0.85)',
          left: 'rgba(138, 18, 6, 0.92)',
          right: 'rgba(218, 46, 14, 0.92)',
          stroke: 'rgba(255, 198, 170, 0.78)',
          inner: 'rgba(255, 226, 206, 0.28)',
        }
      : variant === 'dark'
        ? {
            top: 'rgba(255, 255, 255, 0.16)',
            left: 'rgba(22, 9, 6, 0.72)',
            right: 'rgba(66, 28, 18, 0.5)',
            stroke: 'rgba(255, 255, 255, 0.48)',
            inner: 'rgba(255, 255, 255, 0.1)',
          }
        : {
            top: 'rgba(255, 248, 242, 0.34)',
            left: 'rgba(255, 232, 218, 0.14)',
            right: 'rgba(255, 238, 226, 0.24)',
            stroke: 'rgba(255, 248, 242, 0.76)',
            inner: 'rgba(255, 255, 255, 0.2)',
          };

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {variant === 'ember' && (
        <ellipse cx="0" cy="48" rx="52" ry="20" fill="rgba(235, 52, 16, 0.45)" filter="url(#bbBlur16)" />
      )}
      <polygon points="0,-46 42,-22 0,2 -42,-22" fill={fills.top} stroke={fills.stroke} strokeWidth="0.9" />
      <polygon points="-42,-22 0,2 0,48 -42,24" fill={fills.left} stroke={fills.stroke} strokeWidth="0.9" />
      <polygon points="42,-22 0,2 0,48 42,24" fill={fills.right} stroke={fills.stroke} strokeWidth="0.9" />
      <polygon points="0,-32 28,-16 0,0 -28,-16" fill={fills.inner} opacity="0.52" />
      <line x1="0" y1="2" x2="0" y2="48" stroke={fills.stroke} strokeWidth="0.95" opacity="0.9" />
      {/* Signature recessed square notch on right face */}
      <rect
        x="12"
        y="12"
        width="16"
        height="16"
        rx="1"
        transform="skewY(-29.7)"
        fill="rgba(255,255,255,0.28)"
        stroke="rgba(255,255,255,0.58)"
        strokeWidth="0.65"
      />
      {label && (
        <text
          x="0"
          y="-16"
          textAnchor="middle"
          fill="rgba(255,255,255,0.95)"
          fontSize="7.8"
          fontFamily="IBM Plex Mono, monospace"
          letterSpacing="0.09em"
        >
          {label}
        </text>
      )}
    </g>
  );
};

/**
 * Centered hero translucent glass cube with animated radiating hairlines that shoot out on reveal.
 */
export const HeroCenterCube: React.FC<{
  className?: string;
  animateSpokes?: boolean;
  spokeDelay?: number;
}> = ({ className = '', animateSpokes = true, spokeDelay = 0.05 }) => {
  const prefersReduced = useReducedMotion();
  const spokes = [
    [278, 185, 86, 60],
    [292, 170, 172, 18],
    [350, 170, 496, 20],
    [364, 192, 568, 102],
    [362, 228, 562, 314],
    [340, 252, 466, 396],
    [292, 248, 148, 382],
    [276, 222, 74, 282],
  ];

  return (
    <svg viewBox="0 0 640 420" fill="none" className={className} aria-hidden="true">
      <defs>
        <filter id="bbBlur16" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
        <radialGradient id="bbHeroGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(255, 160, 118, 0.36)" />
          <stop offset="52%" stopColor="rgba(182, 54, 18, 0.16)" />
          <stop offset="100%" stopColor="rgba(8, 3, 2, 0)" />
        </radialGradient>
      </defs>

      <circle cx="320" cy="210" r="142" fill="url(#bbHeroGlow)" />

      {/* Radiating architectural hairlines drawing outward */}
      <g stroke="rgba(255,244,234,0.34)" strokeWidth="0.8">
        {spokes.map(([x1, y1, x2, y2], idx) => (
          <motion.line
            key={idx}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            initial={animateSpokes && !prefersReduced ? { pathLength: 0, opacity: 0 } : false}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{
              duration: 0.72,
              delay: spokeDelay + idx * 0.04,
              ease: EDITORIAL_EASE,
            }}
          />
        ))}
      </g>

      <g fill="rgba(255,242,230,0.8)">
        {spokes.map(([, , x2, y2], idx) => (
          <motion.circle
            key={idx}
            cx={x2}
            cy={y2}
            r={idx % 2 === 0 ? 2 : 1.5}
            initial={animateSpokes && !prefersReduced ? { opacity: 0, scale: 0 } : false}
            animate={{ opacity: 1, scale: 1 }}
            transition={{
              duration: 0.35,
              delay: spokeDelay + 0.45 + idx * 0.03,
              ease: EDITORIAL_EASE,
            }}
          />
        ))}
      </g>

      <g className="bb-animate-float">
        <IsoCube x={320} y={208} scale={1.08} variant="glass" />
      </g>
    </svg>
  );
};

/**
 * Problem 01 Visual: 3 isometric cubes chained together with travelling ember data pulses.
 */
export const ProblemChainDiagram: React.FC = () => {
  const prefersReduced = useReducedMotion();
  return (
    <svg viewBox="0 0 460 360" fill="none" className="w-full h-full max-w-[460px]" aria-hidden="true">
      <defs>
        <filter id="bbBlur16" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
      </defs>

      <g stroke="rgba(255,255,255,0.09)" strokeWidth="0.8">
        <line x1="30" y1="180" x2="430" y2="180" />
        <line x1="230" y1="24" x2="230" y2="336" />
        <line x1="72" y1="268" x2="394" y2="82" strokeDasharray="3 4" />
      </g>

      <g stroke="rgba(255,220,200,0.68)" strokeWidth="1.3">
        <line x1="156" y1="226" x2="210" y2="195" className="bb-packet-dash" />
        <line x1="268" y1="162" x2="318" y2="132" className="bb-packet-dash" />
      </g>
      <circle cx="182" cy="210" r="3.5" fill="#FF6B35" />
      <circle cx="294" cy="147" r="3.5" fill="#FF6B35" />

      {[
        { x: 128, y: 240, delay: 0.05 },
        { x: 232, y: 180, delay: 0.16 },
        { x: 336, y: 120, delay: 0.28 },
      ].map((c, idx) => (
        <motion.g
          key={idx}
          initial={prefersReduced ? false : { opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: false, amount: 0.3 }}
          transition={{ duration: 0.6, delay: c.delay, ease: EDITORIAL_EASE }}
        >
          <IsoCube x={c.x} y={c.y} scale={0.78} variant="glass" />
        </motion.g>
      ))}

      {/* Architectural bare blueprint callouts (no pill boxes) */}
      <g fontFamily="JetBrains Mono, IBM Plex Mono, monospace" fontSize="9.5" letterSpacing="0.08em">
        <line x1="274" y1="279" x2="288" y2="279" stroke="rgba(255,180,145,0.55)" strokeWidth="0.8" />
        <text x="294" y="282" fill="rgba(255,244,234,0.92)">01 · GOOGLE SHEET</text>

        <line x1="274" y1="302" x2="288" y2="302" stroke="rgba(255,255,255,0.28)" strokeWidth="0.8" />
        <text x="294" y="305" fill="rgba(255,244,234,0.62)">02 · PLIVO DIALER</text>

        <line x1="274" y1="325" x2="288" y2="325" stroke="rgba(255,255,255,0.22)" strokeWidth="0.8" />
        <text x="294" y="328" fill="rgba(255,244,234,0.48)">03 · WHATSAPP LOG</text>
      </g>
    </svg>
  );
};

/**
 * Problem 02 Visual: Central cube inside dashed orbit ring with pulsing ember compliance warning beacon.
 */
export const ProblemRiskDiagram: React.FC = () => (
  <svg viewBox="0 0 460 360" fill="none" className="w-full h-full max-w-[460px]" aria-hidden="true">
    <defs>
      <filter id="bbBlur16" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="16" />
      </filter>
    </defs>

    <g stroke="rgba(255,255,255,0.09)" strokeWidth="0.8">
      <line x1="20" y1="196" x2="440" y2="196" />
      <line x1="210" y1="30" x2="210" y2="335" />
    </g>

    <circle cx="210" cy="196" r="108" stroke="rgba(255,244,234,0.34)" strokeWidth="1" strokeDasharray="3 5" />
    <circle cx="210" cy="196" r="146" stroke="rgba(255,244,234,0.1)" strokeWidth="0.8" />

    <g className="bb-animate-float">
      <IsoCube x={210} y={196} scale={0.96} variant="glass" />
    </g>

    {/* Pulsing ember warning beacon */}
    <circle cx="332" cy="112" r="32" fill="rgba(235, 52, 22, 0.34)" filter="url(#bbBlur16)" className="bb-animate-pulse-line" />
    <circle cx="332" cy="112" r="15" fill="rgba(220, 48, 18, 0.9)" stroke="rgba(255,220,200,0.8)" strokeWidth="1" />
    <path d="M332 105v7.5m0 3.5v.5" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />

    <line
      x1="252"
      y1="168"
      x2="318"
      y2="122"
      stroke="rgba(255,107,53,0.75)"
      strokeWidth="1.2"
      className="bb-packet-dash"
    />

    <g fontFamily="JetBrains Mono, IBM Plex Mono, monospace" fontSize="9.5" letterSpacing="0.09em">
      <circle cx="72" cy="304" r="2.2" fill="#FF7B47" />
      <text x="81" y="307" fill="rgba(255,240,230,0.82)">DND &amp; IST GUARD</text>
    </g>
  </svg>
);

/**
 * Problem 03 Visual: Disconnected lead cube beaming an active laser line toward glowing BOOKED cube.
 */
export const ProblemLeakDiagram: React.FC = () => (
  <svg viewBox="0 0 460 360" fill="none" className="w-full h-full max-w-[460px]" aria-hidden="true">
    <defs>
      <filter id="bbBlur16" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="16" />
      </filter>
    </defs>

    <g stroke="rgba(255,255,255,0.09)" strokeWidth="0.8">
      <line x1="20" y1="210" x2="440" y2="210" />
      <line x1="296" y1="32" x2="296" y2="332" />
      <line x1="160" y1="32" x2="160" y2="332" />
    </g>

    <line
      x1="172"
      y1="226"
      x2="278"
      y2="162"
      stroke="rgba(255, 118, 66, 0.92)"
      strokeWidth="1.4"
      className="bb-packet-dash"
    />
    <circle cx="225" cy="194" r="4" fill="#FF6B35" />
    <circle cx="225" cy="194" r="12" fill="rgba(255,107,53,0.32)" className="bb-animate-pulse-line" />

    <IsoCube x={132} y={248} scale={0.86} variant="glass" />
    <g className="bb-animate-float">
      <IsoCube x={320} y={136} scale={0.95} variant="ember" label="BOOKED" />
    </g>
  </svg>
);

export interface OrbitSystemNode {
  id: string;
  label: string;
  angleDeg: number;
  radiusPct: number;
  detail: string;
  labelAlign?: 'left' | 'right' | 'center';
}

export const SYSTEM_ORBIT_NODES: OrbitSystemNode[] = [
  {
    id: 'sheets',
    label: 'Google Sheets',
    angleDeg: -124,
    radiusPct: 40,
    detail: 'Live OAuth sync with automatic column mapping & formula-safe write-back',
    labelAlign: 'left',
  },
  {
    id: 'plivo',
    label: 'Plivo PSTN',
    angleDeg: -66,
    radiusPct: 41,
    detail: '16 kHz bidirectional PCM16 <Stream> voice calls with real-time barge-in',
    labelAlign: 'right',
  },
  {
    id: 'gemini',
    label: 'Gemini Voice AI',
    angleDeg: -20,
    radiusPct: 42,
    detail: 'Low-latency STT → conversational LLM + tool calling → streamed TTS',
    labelAlign: 'right',
  },
  {
    id: 'lang',
    label: 'Hindi & Hinglish',
    angleDeg: 28,
    radiusPct: 40,
    detail: 'Natural code-switching across Hindi, English, and Hinglish',
    labelAlign: 'right',
  },
  {
    id: 'bookings',
    label: 'Inbound Bookings',
    angleDeg: 78,
    radiusPct: 39,
    detail: '24/7 reservation & order capture synced straight to your Bookings tab',
    labelAlign: 'center',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp & Email',
    angleDeg: 136,
    radiusPct: 41,
    detail: 'Automated post-call WhatsApp Web/Cloud & rich HTML SMTP summaries',
    labelAlign: 'left',
  },
  {
    id: 'scoring',
    label: 'Lead Scoring',
    angleDeg: 176,
    radiusPct: 38,
    detail: 'Automatic Hot / Warm / Cold scoring, objections & ROI tracking',
    labelAlign: 'left',
  },
  {
    id: 'guardrails',
    label: 'DND & IST Guards',
    angleDeg: 212,
    radiusPct: 36,
    detail: 'Calling hour limits, daily caps, +91 checks & spoken opt-out handling',
    labelAlign: 'left',
  },
];

/**
 * Exact BusyBox-style radial orbit hub: floating hollow circle nodes + whisper-thin
 * radial spokes around the glowing crimson isometric core cube (zero clunky pill boxes!).
 */
export const SystemOrbitHub: React.FC<{
  activeNodeId: string;
  onSelectNode: (id: string) => void;
}> = ({ activeNodeId, onSelectNode }) => {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[540px] select-none">
      {/* Concentric glowing crimson target rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full border border-white/[0.06]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[13%] rounded-full border border-[#E0521E]/18"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[26%] rounded-full border border-[#E0521E]/34 bg-[radial-gradient(circle,rgba(220,56,16,0.34)_0%,rgba(8,3,2,0)_74%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[37%] rounded-full border border-[#FF6B35]/40"
      />

      {/* Delicate SVG spokes radiating to each node */}
      <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        {SYSTEM_ORBIT_NODES.map((node) => {
          const rad = (node.angleDeg * Math.PI) / 180;
          const x = 50 + Math.cos(rad) * node.radiusPct;
          const y = 50 + Math.sin(rad) * node.radiusPct;
          const isActive = activeNodeId === node.id;
          return (
            <line
              key={node.id}
              x1="50"
              y1="50"
              x2={x}
              y2={y}
              stroke={isActive ? 'rgba(255,130,82,0.85)' : 'rgba(255,216,196,0.22)'}
              strokeWidth={isActive ? '0.35' : '0.2'}
            />
          );
        })}
      </svg>

      {/* Glowing crimson isometric core cube */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <svg viewBox="-72 -72 144 144" className="h-[132px] w-[132px] sm:h-[156px] sm:w-[156px]">
          <defs>
            <filter id="bbBlur16" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="16" />
            </filter>
          </defs>
          <g className="bb-animate-float">
            <IsoCube x={0} y={2} scale={0.95} variant="ember" />
          </g>
        </svg>
      </div>

      {/* Floating circular dot nodes + outward radial labels (never crossed by spokes) */}
      {SYSTEM_ORBIT_NODES.map((node) => {
        const rad = (node.angleDeg * Math.PI) / 180;
        const left = `${50 + Math.cos(rad) * node.radiusPct}%`;
        const top = `${50 + Math.sin(rad) * node.radiusPct}%`;
        const isUpper = Math.sin(rad) < -0.15;
        const isActive = activeNodeId === node.id;
        return (
          <button
            key={node.id}
            type="button"
            onClick={() => onSelectNode(node.id)}
            onMouseEnter={() => onSelectNode(node.id)}
            style={{ left, top }}
            className="group absolute -translate-x-1/2 -translate-y-1/2 focus:outline-none"
          >
            <span
              className={`block h-2.5 w-2.5 rounded-full border transition-all duration-300 ${
                isActive
                  ? 'border-[#FFB899] bg-[#FF6B35] shadow-[0_0_16px_rgba(255,107,53,0.9)] scale-125'
                  : 'border-white/55 bg-[#120604] group-hover:border-white group-hover:scale-110'
              }`}
            />
            <span
              className={`pointer-events-none absolute left-1/2 -translate-x-1/2 text-[10px] sm:text-[11px] font-normal whitespace-nowrap transition-colors duration-200 ${
                isUpper ? 'bottom-full mb-2.5' : 'top-full mt-2.5'
              } ${isActive ? 'text-white' : 'text-white/55 group-hover:text-white/95'}`}
            >
              {node.label}
            </span>
          </button>
        );
      })}
    </div>
  );
};

/**
 * Scroll-reactive symmetric vertical hairline pyramid equalizer matching 00:19–00:27 of the video.
 */
export const VerticalBarsVisualizer: React.FC<{ progress: number }> = ({ progress }) => {
  const barCount = 17;
  const center = Math.floor(barCount / 2);

  return (
    <div
      aria-hidden="true"
      className="mx-auto flex h-[170px] sm:h-[225px] w-full max-w-[460px] items-end justify-between px-4"
    >
      {Array.from({ length: barCount }).map((_, idx) => {
        const dist = Math.abs(idx - center);
        // Pyramid spreads outward from center bar as scroll progress increases (0 → 1)
        const activationThreshold = dist * 0.095;
        const localFill = Math.max(0, Math.min(1, (progress - activationThreshold) / 0.25));
        const maxH = Math.max(12, 100 - dist * 11);
        const heightPct = dist === 0 ? Math.max(38, 100 * Math.min(1, progress * 3 + 0.35)) : maxH * (0.14 + 0.86 * localFill);
        const isLit = dist === 0 || progress >= activationThreshold + 0.14;
        return (
          <span
            key={idx}
            style={{
              height: `${heightPct.toFixed(1)}%`,
              opacity: isLit ? Math.max(0.28, 1 - dist * 0.09) : 0.08,
            }}
            className={`block w-px transition-all duration-300 ${
              dist === 0
                ? 'bg-gradient-to-t from-[#FF6B35]/30 via-[#FFD2BD] to-white shadow-[0_0_12px_rgba(255,255,255,0.65)]'
                : isLit
                  ? 'bg-gradient-to-t from-white/5 via-[#FFB490]/55 to-white/95'
                  : 'bg-white/20'
            }`}
          />
        );
      })}
    </div>
  );
};

/**
 * Reactive isometric showcase cube for the "What we actually run" split panel.
 */
export const FeatureShowcaseCube: React.FC<{ activeIndex: number }> = ({ activeIndex }) => {
  const variant = activeIndex === 1 || activeIndex === 3 ? 'ember' : 'glass';
  const ringScale = 1 + activeIndex * 0.05;

  return (
    <div className="relative flex h-full min-h-[380px] w-full items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_54%,rgba(220,56,16,0.42)_0%,rgba(46,11,5,0.72)_46%,rgba(12,4,3,0.95)_100%)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.045)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.045)_1px,transparent_1px)] bg-[size:64px_64px]"
      />
      <motion.svg
        viewBox="-160 -160 320 320"
        className="relative z-10 h-[310px] w-[310px] sm:h-[370px] sm:w-[370px]"
        animate={{ scale: ringScale }}
        transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
        aria-hidden="true"
      >
        <defs>
          <filter id="bbBlur16" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="16" />
          </filter>
        </defs>
        <circle cx="0" cy="0" r="130" stroke="rgba(255,255,255,0.09)" strokeWidth="0.8" fill="none" />
        <circle
          cx="0"
          cy="0"
          r="94"
          stroke={variant === 'ember' ? 'rgba(255,130,82,0.5)' : 'rgba(255,244,234,0.3)'}
          strokeWidth="1"
          strokeDasharray={activeIndex % 2 === 0 ? '0' : '4 4'}
          fill="none"
        />
        <line x1="-150" y1="0" x2="150" y2="0" stroke="rgba(255,255,255,0.12)" strokeWidth="0.7" />
        <line x1="0" y1="-150" x2="0" y2="150" stroke="rgba(255,255,255,0.12)" strokeWidth="0.7" />

        <motion.g
          key={activeIndex}
          initial={{ opacity: 0, scale: 0.84, filter: 'blur(8px)' }}
          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
          transition={{ duration: 0.5, ease: EDITORIAL_EASE }}
        >
          <IsoCube x={0} y={2} scale={1.18} variant={variant} />
        </motion.g>
      </motion.svg>
    </div>
  );
};
