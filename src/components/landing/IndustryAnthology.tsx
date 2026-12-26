import React, { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
} from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';
import { CursiveDraw, MaskedLine } from './FlowMotion';

interface IndustryChapter {
  id: string;
  numeral: string;
  name: string;
  spec: string;
  specNote: string;
  quote: string;
  artifact: string;
  script: string;
  mist: string;
  accentRgb: [number, number, number];
  freq: number;
}

const CHAPTERS: IndustryChapter[] = [
  {
    id: 'admissions',
    numeral: 'I',
    name: 'Admissions & EdTech',
    spec: 'Sheet-synced',
    specNote: 'campus visit slot locked',
    quote: '“B.Tech CSE ke liye Saturday 11 AM campus visit slot lock ho gaya hai.”',
    artifact: 'Sheet row updated · Campus visit Sat 11:00 AM · Brochure dispatched on WhatsApp',
    script: 'Qualifies course interest and hostel budget from live enquiry rows, then writes confirmed visit slots straight back to your admissions Sheet.',
    mist: 'radial-gradient(ellipse at 64% 48%, rgba(255,148,96,0.16) 0%, rgba(255,96,46,0.04) 48%, transparent 74%)',
    accentRgb: [255, 162, 114],
    freq: 3.1,
  },
  {
    id: 'clinics',
    numeral: 'II',
    name: 'Clinics & Diagnostics',
    spec: '24/7',
    specNote: 'zero hold-time inbound',
    quote: '“Dr. Mehta ke saath kal 10:30 AM consultation confirmed. Map link sent.”',
    artifact: 'OPD slot logged · Patient prep notes & clinic location sent on WhatsApp',
    script: 'Picks up after-hours and peak-morning calls without hold queues, schedules OPD visits or home sample pickups, and sends prep guidance automatically.',
    mist: 'radial-gradient(ellipse at 64% 48%, rgba(255,222,200,0.13) 0%, rgba(255,134,90,0.04) 48%, transparent 74%)',
    accentRgb: [255, 224, 202],
    freq: 2.5,
  },
  {
    id: 'realestate',
    numeral: 'III',
    name: 'Real Estate',
    spec: '18s',
    specNote: 'first ring after ad lead',
    quote: '“3 BHK Whitefield site visit Sunday 4 PM schedule kar diya hai.”',
    artifact: 'Lead scored Hot · Site visit Sun 4:00 PM · Floor plan emailed automatically',
    script: 'Reaches fresh portal enquiries while intent is still warm, filters budget and BHK preference in natural Hinglish, and books weekend site visits.',
    mist: 'radial-gradient(ellipse at 64% 48%, rgba(255,116,64,0.18) 0%, rgba(208,58,32,0.05) 50%, transparent 74%)',
    accentRgb: [255, 134, 86],
    freq: 3.8,
  },
  {
    id: 'restaurants',
    numeral: 'IV',
    name: 'Restaurants & Orders',
    spec: 'Live Plivo',
    specNote: 'peak-hour order capture',
    quote: '“Table for 4 tonight at 8:30 PM confirmed under Rohan.”',
    artifact: 'Booking saved · Peak-hour line answered · SMS/WhatsApp summary sent',
    script: 'Answers dinner-rush table requests and repeat product orders straight on your verified Plivo number so staff stay focused on service.',
    mist: 'radial-gradient(ellipse at 64% 48%, rgba(226,68,42,0.20) 0%, rgba(164,34,20,0.06) 50%, transparent 76%)',
    accentRgb: [255, 118, 88],
    freq: 3.4,
  },
];

interface WaveDash {
  u: number;     // normalized x [0..1]
  seed: number;  // deterministic amplitude factor
  phase: number;
  len: number;
  row: number;   // -1, 0, +1 harmonic scatter
}

function buildWaveDashes(count: number): WaveDash[] {
  let a = 0x71092482;
  const rng = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Array.from({ length: count }, (_, i) => ({
    u: i / (count - 1),
    seed: 0.45 + rng() * 0.65,
    phase: rng() * Math.PI * 2,
    len: 5 + rng() * 9,
    row: i % 3 === 0 ? -1 : i % 3 === 1 ? 0 : 1,
  }));
}

const WAVE_DASHES = buildWaveDashes(78);

/**
 * Whisper-thin horizontal micro-dash vocal envelope sitting under the spoken quote.
 * Reacts smoothly to active chapter cadence and quote hover without SVG filters or React re-renders.
 */
const AnthologyVoiceCanvas: React.FC<{
  stateRef: React.MutableRefObject<{ accentRgb: [number, number, number]; freq: number; hover: number }>;
}> = ({ stateRef }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let inView = false;
    let rafId = 0;
    let curBoost = 0;
    const startTime = performance.now();

    const draw = (now: number) => {
      if (width <= 0 || height <= 0) return;
      ctx.clearRect(0, 0, width, height);

      const { accentRgb, freq, hover } = stateRef.current;
      curBoost += (hover - curBoost) * 0.08;

      const t = prefersReduced ? 1.4 : (now - startTime) * 0.001;
      const midY = height * 0.5;
      const maxAmp = (height * 0.32) * (1 + curBoost * 0.42);

      // Hairline silence baseline
      const base = ctx.createLinearGradient(0, 0, width, 0);
      base.addColorStop(0, 'rgba(255,255,255,0)');
      base.addColorStop(0.18, 'rgba(255,255,255,0.08)');
      base.addColorStop(0.82, 'rgba(255,255,255,0.08)');
      base.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = base;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      const [ar, ag, ab] = accentRgb;
      ctx.lineCap = 'butt';

      for (const d of WAVE_DASHES) {
        const env = Math.pow(Math.sin(d.u * Math.PI), 1.15);
        const carrier = Math.sin(d.u * Math.PI * freq * 2 - t * 2.1 + d.phase * 0.35);
        const mod = 0.55 + 0.45 * Math.cos(d.u * Math.PI * 5 + t * 1.3);
        const y = midY + (carrier * d.seed * mod * maxAmp + d.row * 4.5 * (0.4 + 0.6 * mod)) * env;
        const x = d.u * width;
        const alpha = (0.2 + 0.62 * env * (0.55 + 0.45 * Math.abs(carrier))) * (0.85 + 0.25 * curBoost);

        const isIvory = Math.abs(carrier) > 0.72 && d.row === 0;
        ctx.strokeStyle = isIvory
          ? `rgba(255,244,235,${Math.min(0.95, alpha * 1.1).toFixed(3)})`
          : `rgba(${ar},${ag},${ab},${Math.min(0.85, alpha).toFixed(3)})`;
        ctx.lineWidth = isIvory ? 1.35 : 1.0;
        ctx.beginPath();
        ctx.moveTo(x - d.len * 0.5, y);
        ctx.lineTo(x + d.len * 0.5, y);
        ctx.stroke();
      }
    };

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
    };

    const loop = (now: number) => {
      if (!inView || document.hidden || prefersReduced) {
        rafId = 0;
        return;
      }
      draw(now);
      rafId = requestAnimationFrame(loop);
    };

    const start = () => {
      if (prefersReduced || rafId || !inView || document.hidden) return;
      rafId = requestAnimationFrame(loop);
    };

    const stop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVis = () => {
      if (document.hidden) stop();
      else start();
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        if (inView) {
          draw(performance.now());
          start();
        } else {
          stop();
        }
      },
      { threshold: 0 }
    );
    io.observe(parent);

    const ro = new ResizeObserver(resize);
    ro.observe(parent);
    document.addEventListener('visibilitychange', onVis);

    resize();

    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [prefersReduced, stateRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none block h-full w-full"
    />
  );
};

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
 * Editorial Split-Stage Scrollytelling ("The Call Anthology"):
 * Replaces the flat 4-row table with a calm sticky vertical index paired with a
 * live voiced scene (karaoke luminance spoken line + reactive micro-dash wave +
 * grounded post-call outcome artifact). Zero cards, zero invented metrics.
 */
export const IndustryAnthology: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const prefersReduced = useReducedMotion();
  const isDesktop = useIsDesktop();
  const useStickyStage = isDesktop && !prefersReduced;

  const [scrollIdx, setScrollIdx] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const waveStateRef = useRef<{ accentRgb: [number, number, number]; freq: number; hover: number }>({
    accentRgb: CHAPTERS[0].accentRgb,
    freq: CHAPTERS[0].freq,
    hover: 0,
  });

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end end'],
  });

  const p = useSpring(scrollYProgress, {
    stiffness: 105,
    damping: 26,
    mass: 0.45,
    restDelta: 0.0008,
  });

  useMotionValueEvent(p, 'change', (v) => {
    if (!useStickyStage) return;
    const next = v < 0.25 ? 0 : v < 0.5 ? 1 : v < 0.75 ? 2 : 3;
    setScrollIdx((prev) => (prev === next ? prev : next));
  });

  const activeIdx = hoverIdx !== null ? hoverIdx : scrollIdx;
  const active = CHAPTERS[activeIdx] ?? CHAPTERS[0];

  useEffect(() => {
    waveStateRef.current.accentRgb = active.accentRgb;
    waveStateRef.current.freq = active.freq;
  }, [active]);

  const jumpToChapter = (targetIdx: number) => {
    const el = sectionRef.current;
    if (!el || !useStickyStage) {
      setScrollIdx(targetIdx);
      return;
    }
    const targetP = [0.1, 0.36, 0.62, 0.9][targetIdx] ?? 0.1;
    const rect = el.getBoundingClientRect();
    const absTop = window.scrollY + rect.top;
    const travel = Math.max(1, el.offsetHeight - window.innerHeight);
    window.scrollTo({ top: absTop + travel * targetP, behavior: 'smooth' });
  };

  if (!useStickyStage) {
    return (
      <section
        id="industries"
        ref={sectionRef}
        aria-labelledby="ind-heading"
        className="relative z-10 mx-auto max-w-[1200px] px-6 sm:px-10 lg:px-12 py-24 sm:py-32 space-y-14"
      >
        <h2
          id="ind-heading"
          className="font-display text-[34px] sm:text-[50px] font-medium tracking-[-0.036em] leading-[1.06] text-white"
        >
          Built for <CursiveDraw className="text-[0.96em]">high-volume</CursiveDraw> teams.
        </h2>

        <div className="space-y-12">
          {CHAPTERS.map((ch) => (
            <div key={ch.id} className="space-y-4 border-t border-white/[0.1] pt-8">
              <div className="flex flex-wrap items-baseline justify-between gap-4">
                <h3 className="font-display text-[24px] font-medium tracking-[-0.025em] text-white">
                  <span className="vd-editorial-italic mr-3 text-[16px] text-white/40">{ch.numeral}</span>
                  {ch.name}
                </h3>
                <span className="vd-num text-[12px] tracking-[0.08em] text-[#FFB994]">
                  {ch.spec} · <span className="text-white/46">{ch.specNote}</span>
                </span>
              </div>
              <p className="font-display text-[22px] sm:text-[26px] font-normal leading-[1.32] tracking-[-0.02em] text-white/94">
                {ch.quote}
              </p>
              <p className="text-[12.5px] tracking-[0.015em] text-[#DCC4AE]/82">{ch.artifact}</p>
              <p className="text-[14.5px] leading-[1.6] text-white/56 max-w-[58ch]">{ch.script}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      id="industries"
      ref={sectionRef}
      aria-labelledby="ind-heading"
      className="relative z-10 h-[255vh] overflow-x-clip bg-[#050506]"
    >
      <div className="sticky top-0 flex h-[100svh] max-h-[100svh] flex-col justify-between px-6 sm:px-10 lg:px-12 py-16 lg:py-20 overflow-hidden bg-[#050506]">
        {/* Reactive chapter ambient mist warming toward the returning WebGL smoke */}
        <motion.div
          aria-hidden="true"
          animate={{ opacity: 1 }}
          transition={{ duration: 0.7 }}
          style={{ background: active.mist }}
          className="pointer-events-none absolute inset-0 transition-[background] duration-700"
        />

        <div className="relative z-10 mx-auto flex h-full w-full max-w-[1260px] flex-col justify-between">
          {/* Top editorial title band */}
          <div className="flex items-end justify-between gap-6">
            <h2
              id="ind-heading"
              className="font-display text-[34px] sm:text-[50px] font-medium tracking-[-0.036em] leading-[1.06] text-white"
            >
              <MaskedLine>
                Built for <CursiveDraw className="text-[0.96em]">high-volume</CursiveDraw> teams.
              </MaskedLine>
            </h2>
            <span className="vd-num text-[12px] tracking-[0.14em] uppercase text-white/44 pb-1.5">
              {active.numeral} / IV
            </span>
          </div>

          {/* Split-stage anthology: left quiet vertical index | right voiced scene */}
          <div className="grid grid-cols-12 gap-12 xl:gap-16 items-center my-auto py-6">
            {/* Left vertical index (no borders, no boxes, pure typographic hierarchy) */}
            <nav
              aria-label="Industries"
              className="col-span-5 flex flex-col gap-2"
              onMouseLeave={() => setHoverIdx(null)}
            >
              {CHAPTERS.map((ch, i) => {
                const isActive = activeIdx === i;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onMouseEnter={() => setHoverIdx(i)}
                    onFocus={() => setHoverIdx(i)}
                    onClick={() => jumpToChapter(i)}
                    className="group relative flex items-baseline gap-5 py-4 text-left cursor-pointer focus:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-px transition-all duration-400 ${
                        isActive
                          ? 'w-9 bg-gradient-to-r from-[#FF9D76] to-[#FFF0E4]'
                          : 'w-3 bg-white/18 group-hover:w-6 group-hover:bg-white/48'
                      }`}
                    />
                    <span className="flex flex-col gap-1">
                      <span
                        className={`font-display text-[26px] xl:text-[32px] font-medium tracking-[-0.03em] leading-[1.12] transition-all duration-300 ${
                          isActive
                            ? 'text-white translate-x-1'
                            : 'text-white/26 group-hover:text-white/64'
                        }`}
                      >
                        {ch.name}
                      </span>
                      <span
                        className={`vd-num text-[11.5px] tracking-[0.06em] transition-opacity duration-300 ${
                          isActive
                            ? 'text-[#FFB994]/90 opacity-100'
                            : 'text-white/30 opacity-0 group-hover:opacity-75'
                        }`}
                      >
                        {ch.spec} · {ch.specNote}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right open voiced scene */}
            <div
              className="col-span-7 flex flex-col justify-center space-y-6"
              onMouseEnter={() => {
                waveStateRef.current.hover = 1;
              }}
              onMouseLeave={() => {
                waveStateRef.current.hover = 0;
              }}
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={active.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.34, ease: EDITORIAL_EASE }}
                  className="space-y-6"
                >
                  {/* Grounded operational label */}
                  <div className="flex items-baseline gap-3.5">
                    <span className="font-display text-[28px] xl:text-[34px] font-light tracking-[-0.035em] text-white tabular-nums">
                      {active.spec}
                    </span>
                    <span className="text-[13.5px] text-white/46">{active.specNote}</span>
                  </div>

                  {/* Monumental voiced quote with staggered word luminance wave */}
                  <blockquote className="font-display text-[28px] lg:text-[34px] xl:text-[38px] font-medium leading-[1.24] tracking-[-0.028em] text-white max-w-[26ch]">
                    {active.quote.split(' ').map((word, wIdx) => (
                      <motion.span
                        key={`${active.id}-${wIdx}`}
                        initial={{ opacity: 0.24 }}
                        animate={{ opacity: 1 }}
                        transition={{
                          duration: 0.36,
                          delay: wIdx * 0.045,
                          ease: EDITORIAL_EASE,
                        }}
                        className="inline-block mr-[0.26em]"
                      >
                        {word}
                      </motion.span>
                    ))}
                  </blockquote>

                  {/* Post-call artifact hairline */}
                  <p className="text-[13px] tracking-[0.015em] text-[#DCC4AE]/88">
                    {active.artifact}
                  </p>
                </motion.div>
              </AnimatePresence>

              {/* Reactive horizontal micro-dash vocal envelope */}
              <div className="relative h-[54px] w-full max-w-[580px] pt-1">
                <AnthologyVoiceCanvas stateRef={waveStateRef} />
              </div>

              <AnimatePresence mode="wait">
                <motion.p
                  key={`desc-${active.id}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.28 }}
                  className="text-[15px] leading-[1.64] text-white/56 max-w-[50ch]"
                >
                  {active.script}
                </motion.p>
              </AnimatePresence>
            </div>
          </div>

          {/* Minimal chapter hairline progress bar at bottom */}
          <div className="flex items-center gap-4 pt-2">
            {CHAPTERS.map((ch, i) => (
              <button
                key={`bar-${ch.id}`}
                type="button"
                aria-label={`Jump to ${ch.name}`}
                onClick={() => jumpToChapter(i)}
                className="relative h-[10px] flex-1 cursor-pointer focus:outline-none flex items-center"
              >
                <span className="block h-px w-full bg-white/[0.1]" />
                {i <= activeIdx && (
                  <motion.span
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.4, ease: EDITORIAL_EASE }}
                    className={`absolute inset-x-0 top-1/2 -translate-y-1/2 h-px origin-left ${
                      i === activeIdx
                        ? 'bg-gradient-to-r from-[#FF9D76] to-[#FFF0E4]'
                        : 'bg-white/38'
                    }`}
                  />
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
