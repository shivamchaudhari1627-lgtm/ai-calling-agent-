import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';

const HERO_BEATS = [
  { who: 'VaaniDial', text: '“Namaste Priya ji — kal subah 11 baje slot confirm kar doon?”' },
  { who: 'Priya', text: '“Ji haan, aur brochure WhatsApp kar dena please.”' },
  { who: 'Synced', text: 'Row 14 updated · Booking saved · WhatsApp & email sent.' },
];

/**
 * Borderless living multi-harmonic vocal wave emerging straight out of open space.
 * Zero enclosing circles, zero chrome, zero spinning widgets — pure luminous sound.
 */
export const VocalHorizon: React.FC<{
  variant?: 'hero' | 'stage';
  language?: 'Hindi' | 'English' | 'Hinglish';
}> = ({ variant = 'hero', language = 'Hinglish' }) => {
  const prefersReduced = useReducedMotion();
  const [beatIdx, setBeatIdx] = useState(0);

  useEffect(() => {
    if (variant !== 'hero') return;
    const t = setInterval(() => setBeatIdx((i) => (i + 1) % HERO_BEATS.length), 4600);
    return () => clearInterval(t);
  }, [variant]);

  const width = variant === 'hero' ? 460 : 880;
  const height = variant === 'hero' ? 200 : 190;
  const midY = height / 2;

  const palette =
    language === 'Hindi'
      ? ['#FFF0E4', '#FFA672', '#E85328']
      : language === 'English'
        ? ['#FFFFFF', '#FFD8C2', '#C98A74']
        : ['#FFF4EB', '#FF8E5B', '#D94426'];

  const freqBase =
    language === 'Hindi' ? 2.8 : language === 'English' ? 4.4 : variant === 'hero' ? 3.2 : 3.6;

  const layers = [
    { amp: variant === 'hero' ? 42 : 46, freq: freqBase, stroke: palette[0], opacity: 0.92, width: 1.5, phase: 0, dur: 6.2 },
    { amp: variant === 'hero' ? 30 : 34, freq: freqBase + 0.9, stroke: palette[1], opacity: 0.62, width: 1.15, phase: 1.2, dur: 7.4 },
    { amp: variant === 'hero' ? 20 : 24, freq: freqBase + 1.8, stroke: palette[2], opacity: 0.42, width: 0.95, phase: 2.5, dur: 8.8 },
    { amp: variant === 'hero' ? 12 : 14, freq: freqBase + 2.6, stroke: palette[1], opacity: 0.24, width: 0.8, phase: 3.7, dur: 9.8 },
  ];

  const buildPath = (phase: number, amp: number, freq: number) => {
    const pts: string[] = [];
    const step = variant === 'hero' ? 6 : 8;
    for (let x = 0; x <= width; x += step) {
      const t = x / width;
      const env = Math.pow(Math.sin(t * Math.PI), 1.35);
      const y = midY + Math.sin(t * Math.PI * freq + phase) * amp * env;
      pts.push(`${x === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  return (
    <div className="relative flex w-full flex-col items-center justify-center select-none">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute rounded-full blur-3xl ${
          variant === 'hero'
            ? 'h-28 w-[80%] bg-[radial-gradient(ellipse_at_center,rgba(255,126,72,0.22)_0%,transparent_70%)]'
            : 'h-32 w-[66%] bg-[radial-gradient(ellipse_at_center,rgba(255,120,64,0.12)_0%,transparent_72%)]'
        }`}
      />

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={`relative z-10 w-full ${variant === 'hero' ? 'max-w-[460px]' : 'max-w-[920px]'}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`vdWaveFade-${variant}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="16%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="84%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <mask id={`vdWaveMask-${variant}`}>
            <rect width={width} height={height} fill={`url(#vdWaveFade-${variant})`} />
          </mask>
        </defs>

        <g mask={`url(#vdWaveMask-${variant})`}>
          <line x1="0" y1={midY} x2={width} y2={midY} stroke="rgba(255,255,255,0.14)" strokeWidth="0.7" />
          {layers.map((layer, idx) => {
            const p0 = buildPath(layer.phase, layer.amp, layer.freq);
            const p1 = buildPath(layer.phase + Math.PI, layer.amp * 0.78, layer.freq);
            const p2 = buildPath(layer.phase + Math.PI * 2, layer.amp, layer.freq);
            return (
              <motion.path
                key={`${variant}-${language}-${idx}`}
                d={p0}
                fill="none"
                stroke={layer.stroke}
                strokeWidth={layer.width}
                strokeOpacity={layer.opacity}
                initial={prefersReduced ? false : { d: p0, opacity: 0 }}
                animate={{
                  opacity: layer.opacity,
                  d: prefersReduced ? p0 : [p0, p1, p2],
                }}
                transition={{
                  opacity: { duration: 0.45 },
                  d: { duration: layer.dur, repeat: Infinity, ease: 'linear' },
                }}
              />
            );
          })}
        </g>
      </svg>

      {variant === 'hero' && (
        <div className="relative z-10 mt-2 min-h-[48px] max-w-[380px] text-center">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.p
              key={beatIdx}
              initial={prefersReduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
              transition={{ duration: 0.3, ease: EDITORIAL_EASE }}
              className="text-[13.5px] leading-[1.55] text-white/78 drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)]"
            >
              <span className="mr-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#FFB48C]">
                {HERO_BEATS[beatIdx].who}
              </span>
              {HERO_BEATS[beatIdx].text}
            </motion.p>
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};
