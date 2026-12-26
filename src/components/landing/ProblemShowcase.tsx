import React, { useEffect, useRef, useState } from 'react';
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import { TimeDecayCanvas } from './TimeDecayCanvas';
import { OrganicFlowSpine } from './FlowMotion';

const MANUAL_STEPS = [
  { time: '00:00', event: 'Ad lead arrives in Google Sheet', note: 'Sits untouched in a busy inbox' },
  { time: '01:40', event: 'Rep copies phone manually', note: 'Peak intent already fading' },
  { time: '04:12', event: 'First human callback placed', note: 'Lead already booked elsewhere' },
  { time: '—', event: 'Follow-up text missed', note: 'Sheet status falls out of sync' },
] as const;

const AUTO_STEPS = [
  { time: '00:00', event: 'Row added to Google Sheet', note: 'Detected via live OAuth sync' },
  { time: '00:04', event: 'Compliance & DND verified', note: 'IST window, +91 check, cap cleared' },
  { time: '00:18', event: 'Live Hindi, English, or Hinglish call', note: 'Full-duplex speech with barge-in' },
  { time: '00:54', event: 'Booked, logged & sent', note: 'Sheet updated · WhatsApp & email out', mint: true },
] as const;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

const updateSpotlight = (e: React.PointerEvent<HTMLElement>) => {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
  const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
  e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
};

function formatHMS(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function formatChrono(v: number): { clock: string; label: string; color: string } {
  if (v < 0.20) {
    return { clock: '00:00:00', label: 'Lead received', color: 'rgba(255,255,255,0.48)' };
  }
  if (v < 0.56) {
    const t = clamp01((v - 0.20) / 0.36);
    const eased = Math.pow(t, 1.45);
    return {
      clock: formatHMS(eased * 15120),
      label: 'Silence elapsed',
      color: 'rgba(255,255,255,0.42)',
    };
  }
  if (v < 0.64) {
    const t = clamp01((v - 0.56) / 0.08);
    return {
      clock: formatHMS((1 - t) * 15120),
      label: 'Zero-point reset',
      color: '#FF9D76',
    };
  }
  if (v < 0.74) {
    const t = clamp01((v - 0.64) / 0.10);
    const sec = Math.round(t * 18);
    return {
      clock: `00:${String(sec).padStart(2, '0')}`,
      label: 'VaaniDial · Ringing',
      color: '#FFAA82',
    };
  }
  if (v < 0.80) {
    const t = clamp01((v - 0.74) / 0.06);
    const sec = Math.round(18 + t * 36);
    return {
      clock: `00:${String(sec).padStart(2, '0')}`,
      label: 'VaaniDial · Logging',
      color: '#FFAA82',
    };
  }
  return { clock: '00:54', label: 'VaaniDial · Complete', color: '#8EF5BC' };
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

/**
 * Cooling Wire — Acoustic & Time-Decay Chronograph.
 * Single sticky desktop cinematic stage driven strictly by scroll progress `p`
 * with GPU-only transforms/opacity, 2D canvas particle field, and zero per-frame React re-renders.
 */
export const ProblemShowcase: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const clockRef = useRef<HTMLSpanElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);
  const beat1Ref = useRef<HTMLDivElement | null>(null);
  const beat4Ref = useRef<HTMLDivElement | null>(null);

  const prefersReduced = useReducedMotion();
  const isDesktop = useIsDesktop();
  const useStickyStage = isDesktop && !prefersReduced;

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end end'],
  });

  const p = useSpring(scrollYProgress, {
    stiffness: 110,
    damping: 26,
    mass: 0.45,
    restDelta: 0.0008,
  });

  // Update monospaced chronograph clock & active beat pointer-events directly via DOM refs
  useMotionValueEvent(p, 'change', (v) => {
    if (!useStickyStage) return;
    const state = formatChrono(v);
    if (clockRef.current) {
      clockRef.current.textContent = state.clock;
      clockRef.current.style.color = state.color;
    }
    if (labelRef.current) {
      labelRef.current.textContent = state.label;
    }
    if (beat1Ref.current) {
      beat1Ref.current.style.pointerEvents = v < 0.24 ? 'auto' : 'none';
    }
    if (beat4Ref.current) {
      beat4Ref.current.style.pointerEvents = v >= 0.62 ? 'auto' : 'none';
    }
  });

  // Beat I (0.00 -> 0.22): Entry / Thesis (starts at opacity 1 immediately!)
  const beat1Opacity = useTransform(p, [0, 0.16, 0.25], [1, 1, 0]);
  const beat1Y = useTransform(p, [0, 0.16, 0.25], [0, 0, -28]);

  // Beat II (0.20 -> 0.56): Entropy / Manual Drift
  const beat2Opacity = useTransform(p, [0.18, 0.26, 0.50, 0.58], [0, 1, 1, 0]);
  const beat2Y = useTransform(p, [0.18, 0.26, 0.58], [26, 0, -18]);
  const row0X = useTransform(p, [0.24, 0.55], [0, -18]);
  const row0Y = useTransform(p, [0.24, 0.55], [0, 4]);
  const row1X = useTransform(p, [0.26, 0.55], [0, 26]);
  const row1Y = useTransform(p, [0.26, 0.55], [0, 14]);
  const row2X = useTransform(p, [0.28, 0.55], [0, 52]);
  const row2Y = useTransform(p, [0.28, 0.55], [0, 26]);
  const row3X = useTransform(p, [0.30, 0.55], [0, 74]);
  const row3Y = useTransform(p, [0.30, 0.55], [0, 38]);
  const row3Opacity = useTransform(p, [0.24, 0.42, 0.56], [0.82, 0.55, 0.26]);
  const manualDrifts = [
    { x: row0X, y: row0Y, opacity: 1 },
    { x: row1X, y: row1Y, opacity: 1 },
    { x: row2X, y: row2Y, opacity: 1 },
    { x: row3X, y: row3Y, opacity: row3Opacity },
  ];

  // Beat III (0.54 -> 0.64): The Cut / Zero-Point rewind hairline
  const cutOpacity = useTransform(p, [0.53, 0.56, 0.63, 0.66], [0, 1, 1, 0]);
  const cutScaleX = useTransform(p, [0.54, 0.63], [1, 0.012]);

  // Beat IV (0.62 -> 1.00): Convergence / VaaniDial alternating left-right choreography
  // Held fully legible (opacity: 1, x: 0) from p = 0.84 -> 1.00
  const beat4Opacity = useTransform(p, [0.60, 0.67, 1], [0, 1, 1]);
  const beat4HeaderY = useTransform(p, [0.60, 0.72, 1], [22, 0, 0]);
  const beat4SpineScaleY = useTransform(p, [0.63, 0.82, 1], [0, 1, 1]);

  // Alternating slide-in from LEFT (-68 -> 0) and RIGHT (+68 -> 0) with smooth fade
  const auto0X = useTransform(p, [0.62, 0.73], [-68, 0]);
  const auto0Opacity = useTransform(p, [0.62, 0.72], [0, 1]);
  const auto1X = useTransform(p, [0.66, 0.77], [68, 0]);
  const auto1Opacity = useTransform(p, [0.66, 0.76], [0, 1]);
  const auto2X = useTransform(p, [0.70, 0.81], [-68, 0]);
  const auto2Opacity = useTransform(p, [0.70, 0.80], [0, 1]);
  const auto3X = useTransform(p, [0.74, 0.85], [68, 0]);
  const auto3Opacity = useTransform(p, [0.74, 0.84], [0, 1]);

  const autoStepStyles = [
    { x: auto0X, opacity: auto0Opacity },
    { x: auto1X, opacity: auto1Opacity },
    { x: auto2X, opacity: auto2Opacity },
    { x: auto3X, opacity: auto3Opacity },
  ];

  // Mobile (< 768px) & reduced-motion clean non-sticky vertical composition
  if (!useStickyStage) {
    return (
      <section
        id="problem"
        ref={sectionRef}
        aria-labelledby="speed-heading"
        className="relative z-10 mx-auto max-w-[1200px] px-6 sm:px-10 lg:px-12 py-24 sm:py-32 space-y-16"
      >
        <div className="max-w-[780px] space-y-5">
          <div className="flex items-center gap-3 font-mono text-[10.5px] uppercase tracking-[0.16em] text-white/45">
            <span>Chronograph</span>
            <span className="text-[#8EF5BC] tabular-nums">00:18 vs 04:12</span>
          </div>
          <h2
            id="speed-heading"
            className="font-display text-[40px] sm:text-[60px] font-medium tracking-[-0.042em] leading-[1.02] text-white"
          >
            Every silent hour
            <br />
            costs the{' '}
            <span
              onPointerMove={updateSpotlight}
              className="vd-cursive text-[0.98em]"
            >
              call.
            </span>
          </h2>
          <p className="max-w-[46ch] text-[15.5px] sm:text-[16.5px] leading-[1.62] text-white/60">
            Leads cool off while phone numbers sit untouched between spreadsheets, dialers, and missed follow-ups.
          </p>
        </div>

        {/* Manual drift ledger */}
        <div className="space-y-6 border-t border-white/[0.08] pt-10">
          <div className="space-y-1.5">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-white/38">
              Manual callback
            </div>
            <div className="font-display text-[64px] sm:text-[84px] font-light leading-[0.9] tracking-[-0.045em] text-white/28 tabular-nums">
              4h 12m
            </div>
          </div>
          <div className="divide-y divide-white/[0.07]">
            {MANUAL_STEPS.map((step) => (
              <div key={step.event} className="flex items-baseline gap-5 py-3.5">
                <span className="w-12 shrink-0 font-mono text-[11px] text-white/36 tabular-nums">
                  {step.time}
                </span>
                <div className="space-y-0.5">
                  <div className="text-[15px] text-white/70">{step.event}</div>
                  <div className="text-[13px] text-white/38">{step.note}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* VaaniDial convergence — alternating left/right fade-in ledger */}
        <div className="space-y-8 border-t border-white/[0.1] pt-10 overflow-x-clip">
          <div className="text-center space-y-2">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#FF9D76]">
              VaaniDial
            </div>
            <div
              onPointerMove={updateSpotlight}
              className="vd-cursive text-[72px] sm:text-[96px] font-bold leading-[0.88] tracking-[-0.045em] tabular-nums"
            >
              18s
            </div>
          </div>
          <div className="space-y-6">
            {AUTO_STEPS.map((step, i) => {
              const fromLeft = i % 2 === 0;
              return (
                <motion.div
                  key={step.event}
                  initial={prefersReduced ? false : { opacity: 0, x: fromLeft ? -28 : 28 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true, amount: 'some' }}
                  transition={{ duration: 0.55, delay: i * 0.08, ease: [0.22, 1, 0.36, 1] }}
                  className={`flex flex-col space-y-0.5 ${
                    fromLeft
                      ? 'items-start text-left pr-6'
                      : 'items-end text-right pl-6'
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      'mint' in step && step.mint ? 'text-[#8EF5BC]' : 'text-[#FF9D76]'
                    }`}
                  >
                    {step.time}
                  </span>
                  <div className="text-[15px] font-medium text-white">{step.event}</div>
                  <div className="text-[13px] text-white/55">{step.note}</div>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Static/ambient acoustic decay ruler strip */}
        <div className="space-y-2.5 pt-2">
          <div className="relative h-[180px] w-full overflow-hidden">
            <TimeDecayCanvas progress={p} staticProgress={0.92} />
          </div>
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em]">
            <span className="text-[#FFAA82]">00:18</span>
            <span className="text-white/30">15,102 seconds of silence</span>
            <span className="text-white/38">04:12</span>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      id="problem"
      ref={sectionRef}
      aria-labelledby="speed-heading"
      className="relative z-10 md:h-[265vh]"
    >
      <div className="md:sticky md:top-0 md:h-[100svh] w-full overflow-x-clip flex flex-col justify-between py-12 sm:py-16 md:pt-20 md:pb-8">
        {/* Synchronized high-DPI acoustic drift + vernier ruler canvas */}
        <TimeDecayCanvas progress={p} />

        {/* Top calibration readout bar (0 React re-renders per frame) */}
        <div className="relative z-10 mx-auto flex w-full max-w-[1200px] items-baseline justify-between px-6 sm:px-10 lg:px-12">
          <span
            ref={labelRef}
            className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-white/44"
          >
            Lead received
          </span>
          <span
            ref={clockRef}
            className="font-mono text-[12px] uppercase tracking-[0.16em] text-white/48 tabular-nums"
          >
            00:00:00
          </span>
        </div>

        {/* Center cinematic stage with overlapping scroll-scrubbed beats */}
        <div className="relative z-10 mx-auto grid w-full max-w-[1200px] flex-1 items-center px-6 sm:px-10 lg:px-12">
          {/* BEAT I (0.00 -> 0.22): Entry / Thesis */}
          <motion.div
            ref={beat1Ref}
            style={{ opacity: beat1Opacity, y: beat1Y }}
            className="col-start-1 row-start-1 max-w-[820px] space-y-6 will-change-transform"
          >
            <h2
              id="speed-heading"
              className="font-display text-[48px] sm:text-[64px] lg:text-[78px] font-medium tracking-[-0.042em] leading-[1.01] text-white"
            >
              Every silent hour
              <br />
              costs the{' '}
              <span
                onPointerMove={updateSpotlight}
                className="vd-cursive text-[0.98em]"
              >
                call.
              </span>
            </h2>
            <p className="max-w-[46ch] text-[16px] sm:text-[17.5px] leading-[1.62] text-white/60">
              Leads cool off while phone numbers sit untouched between spreadsheets, dialers, and missed follow-ups.
            </p>
          </motion.div>

          {/* BEAT II (0.20 -> 0.56): Entropy / Manual Drift */}
          <motion.div
            style={{ opacity: beat2Opacity, y: beat2Y }}
            className="pointer-events-none col-start-1 row-start-1 grid grid-cols-12 items-center gap-8 will-change-transform"
          >
            <div className="col-span-5 space-y-2.5">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-white/36">
                Manual callback
              </div>
              <div className="font-display text-[76px] lg:text-[118px] font-light leading-[0.88] tracking-[-0.048em] text-white/28 tabular-nums select-none">
                4h 12m
              </div>
              <p className="max-w-[30ch] pt-1 text-[14.5px] leading-[1.58] text-white/38">
                Exported by hand, dialed too late, rarely followed up in writing.
              </p>
            </div>

            <div className="col-span-7 space-y-6 pl-4">
              {MANUAL_STEPS.map((step, i) => (
                <motion.div
                  key={step.event}
                  style={manualDrifts[i]}
                  className="flex items-baseline gap-6 border-b border-white/[0.06] pb-3.5 will-change-transform"
                >
                  <span className="w-12 shrink-0 font-mono text-[11px] text-white/34 tabular-nums">
                    {step.time}
                  </span>
                  <div className="flex flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                    <span className="text-[15.5px] text-white/68">{step.event}</span>
                    <span className="text-[13px] text-white/34">{step.note}</span>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>

          {/* BEAT III (0.54 -> 0.64): The Cut / Zero-Point Sweeper */}
          <motion.div
            aria-hidden="true"
            style={{ opacity: cutOpacity }}
            className="pointer-events-none col-start-1 row-start-1 flex items-center"
          >
            <motion.div
              style={{ scaleX: cutScaleX }}
              className="h-px w-full origin-left bg-gradient-to-r from-[#FFF4EB] via-[#FF9D76] to-white/30 will-change-transform"
            />
          </motion.div>

          {/* BEAT IV (0.62 -> 1.00): Symmetrical Alternating Flow on Organic S-Curve Spine */}
          <motion.div
            ref={beat4Ref}
            style={{ opacity: beat4Opacity }}
            className="pointer-events-none col-start-1 row-start-1 flex w-full flex-col items-center gap-6 pb-28 lg:gap-7 lg:pb-32 will-change-transform"
          >
            {/* Top centered monumental 18s anchor */}
            <motion.div
              style={{ y: beat4HeaderY }}
              className="flex flex-col items-center text-center gap-1 will-change-transform"
            >
              <span className="vd-num text-[10.5px] uppercase text-[#FF9D76]">
                VaaniDial
              </span>
              <div
                onPointerMove={updateSpotlight}
                className="vd-cursive text-[68px] lg:text-[92px] font-bold leading-[0.86] tracking-[-0.045em] tabular-nums"
              >
                18s
              </div>
              <p className="text-[13.5px] text-white/54">
                Row verified, ringing live in natural Hindi, English, or Hinglish.
              </p>
            </motion.div>

            {/* Alternating Left / Right Timeline woven by an organic dual-strand S-curve */}
            <div className="relative w-full max-w-[940px] py-2">
              <OrganicFlowSpine turns={4} progress={beat4SpineScaleY} />

              <div className="flex flex-col gap-3 lg:gap-3.5">
                {AUTO_STEPS.map((step, i) => {
                  const isLeft = i % 2 === 0;
                  const isMint = 'mint' in step && step.mint;
                  return (
                    <div key={step.event} className="grid grid-cols-2 items-center">
                      {isLeft ? (
                        <>
                          <motion.div
                            style={autoStepStyles[i]}
                            className="group relative flex flex-col items-end pr-12 text-right will-change-transform"
                          >
                            <span className="vd-num text-[10.5px] text-[#FF9D76]">
                              {step.time}
                            </span>
                            <div className="text-[15.5px] font-medium text-white transition-transform duration-200 group-hover:-translate-x-1">
                              {step.event}
                            </div>
                            <div className="text-[12.5px] text-white/48">{step.note}</div>
                          </motion.div>
                          <div aria-hidden="true" />
                        </>
                      ) : (
                        <>
                          <div aria-hidden="true" />
                          <motion.div
                            style={autoStepStyles[i]}
                            className="group relative flex flex-col items-start pl-12 text-left will-change-transform"
                          >
                            <span
                              className={`vd-num text-[10.5px] ${
                                isMint ? 'text-[#8EF5BC]' : 'text-[#FF9D76]'
                              }`}
                            >
                              {step.time}
                            </span>
                            <div className="text-[15.5px] font-medium text-white transition-transform duration-200 group-hover:translate-x-1">
                              {step.event}
                            </div>
                            <div className="text-[12.5px] text-white/48">{step.note}</div>
                          </motion.div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </div>

        {/* Bottom calibrated ruler axis labels (aligned with TimeDecayCanvas ticks) */}
        <div className="relative z-10 mx-auto flex w-full max-w-[1200px] items-center justify-between px-6 sm:px-10 lg:px-12 font-mono text-[10.5px] uppercase tracking-[0.14em]">
          <span className="text-[#FFAA82]">00:18</span>
          <span className="text-white/30">15,102 seconds of silence</span>
          <span className="text-white/38">04:12</span>
        </div>
      </div>
    </section>
  );
};
