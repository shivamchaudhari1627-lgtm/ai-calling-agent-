import React from 'react';
import { motion, useReducedMotion, useScroll, useSpring } from 'motion/react';

/**
 * Glowing vertical tapered conduit emerging out of the Hero cube straight into Section 2
 * so there is zero harsh "PPT slide" cutoff after the hero fold.
 */
export const HeroSignalBridge: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none relative z-20 mx-auto -mt-12 flex flex-col items-center"
  >
    <span className="h-2.5 w-2.5 rounded-full bg-[#FF8C5A] shadow-[0_0_20px_rgba(255,120,64,0.95)]" />
    <span className="h-28 sm:h-36 w-px bg-gradient-to-b from-[#FF9B6E] via-[#D94E1F]/65 to-transparent" />
  </div>
);

/**
 * Continuous scroll-drawn glowing fiber-optic spine weaving gently behind all
 * below-the-fold chapters to visually interconnect the entire page as one living narrative.
 */
export const ScrollSignalSpine: React.FC<{
  targetRef: React.RefObject<HTMLDivElement | null>;
}> = ({ targetRef }) => {
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: targetRef,
    offset: ['start 65%', 'end 95%'],
  });
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 90,
    damping: 24,
    restDelta: 0.001,
  });

  // Gentle organic S-curve path spanning 0 -> 1000 vertically in normalized viewBox space
  const d =
    'M 500 0 C 500 90, 210 110, 220 190 C 230 270, 790 290, 780 380 C 770 465, 500 475, 500 560 C 500 645, 290 660, 310 745 C 330 830, 680 845, 680 920 C 680 965, 500 970, 500 1000';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden opacity-85"
    >
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="h-full w-full"
      >
        <defs>
          <linearGradient id="bbSpineGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFD2B8" />
            <stop offset="28%" stopColor="#FF7A45" />
            <stop offset="56%" stopColor="#C83422" />
            <stop offset="82%" stopColor="#FF9666" />
            <stop offset="100%" stopColor="#FFE1CE" />
          </linearGradient>
        </defs>

        {/* Faint base track */}
        <path
          d={d}
          fill="none"
          stroke="rgba(255, 214, 190, 0.09)"
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
        />

        {/* Scroll-drawn luminous molten copper pulse */}
        {prefersReduced ? (
          <path
            d={d}
            fill="none"
            stroke="url(#bbSpineGrad)"
            strokeWidth="1.8"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            style={{ filter: 'drop-shadow(0 0 8px rgba(255, 118, 62, 0.72))' }}
          />
        ) : (
          <motion.path
            d={d}
            fill="none"
            stroke="url(#bbSpineGrad)"
            strokeWidth="1.8"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            style={{
              pathLength: smoothProgress,
              filter: 'drop-shadow(0 0 8px rgba(255, 118, 62, 0.72))',
            }}
          />
        )}
      </svg>
    </div>
  );
};

/**
 * Tilted kinetic frosted-glass ticker ribbon stitching sections together seamlessly.
 */
export const KineticRibbon: React.FC<{
  items: string[];
  tiltClass?: string;
  reverse?: boolean;
}> = ({ items, tiltClass = '-rotate-[1.2deg]', reverse = false }) => {
  const repeated = [...items, ...items];
  return (
    <div
      aria-hidden="true"
      className={`relative z-20 -mx-6 my-8 sm:my-12 overflow-hidden border-y border-[#FFBA94]/18 bg-[linear-gradient(90deg,rgba(42,10,6,0.68)_0%,rgba(94,24,10,0.48)_50%,rgba(42,10,6,0.68)_100%)] py-4 backdrop-blur-xl shadow-[0_18px_60px_rgba(0,0,0,0.42)] ${tiltClass}`}
    >
      <div
        className="bb-marquee-track items-center gap-10"
        style={reverse ? { animationDirection: 'reverse' } : undefined}
      >
        {repeated.map((label, idx) => (
          <div key={`${label}-${idx}`} className="flex items-center gap-10 whitespace-nowrap">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#FFE8D8]/80">
              {label}
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-[#FF7B47] shadow-[0_0_10px_rgba(255,123,71,0.9)]" />
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * Soft atmospheric gradient aurora bloom bridging section seams so light flows across chapters.
 */
export const SectionSeamGlow: React.FC<{
  variant?: 'copper' | 'rose' | 'amber';
  className?: string;
}> = ({ variant = 'copper', className = '' }) => {
  const gradient =
    variant === 'rose'
      ? 'bg-[radial-gradient(ellipse_at_center,rgba(196,42,64,0.28)_0%,rgba(128,22,18,0.12)_48%,transparent_76%)]'
      : variant === 'amber'
        ? 'bg-[radial-gradient(ellipse_at_center,rgba(242,110,42,0.26)_0%,rgba(154,44,12,0.1)_48%,transparent_76%)]'
        : 'bg-[radial-gradient(ellipse_at_center,rgba(224,68,24,0.3)_0%,rgba(116,24,8,0.12)_48%,transparent_76%)]';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute left-1/2 -translate-x-1/2 h-[380px] w-[110%] max-w-[1440px] blur-3xl ${gradient} ${className}`}
    />
  );
};
