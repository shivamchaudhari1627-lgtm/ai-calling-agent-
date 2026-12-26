import React, { useEffect, useRef } from 'react';
import {
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';

const updateSpotlight = (e: React.PointerEvent<HTMLElement>) => {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
  const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
  e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
};

/**
 * Kinetic line-by-line mask reveal: observes an unclipped outer span so
 * IntersectionObserver ALWAYS triggers cleanly even though the inner line starts shifted.
 */
export const MaskedLine: React.FC<{
  children: React.ReactNode;
  delay?: number;
  className?: string;
  immediate?: boolean;
  ready?: boolean;
}> = ({ children, delay = 0, className = '', immediate = false, ready = true }) => {
  const prefersReduced = useReducedMotion();
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 'some' });

  if (prefersReduced) {
    return <span className={`block ${className}`}>{children}</span>;
  }

  const show = immediate ? ready : inView;

  return (
    <span ref={ref} className="block overflow-hidden pb-[0.14em] -mb-[0.14em]">
      <motion.span
        className={`block ${className}`}
        initial={{ y: '108%', opacity: 0.15 }}
        animate={show ? { y: '0%', opacity: 1 } : { y: '108%', opacity: 0.15 }}
        transition={{ duration: 0.78, delay, ease: EDITORIAL_EASE }}
      >
        {children}
      </motion.span>
    </span>
  );
};

/**
 * Hover-interactive sculpted Syne display accent: sweeps into view cleanly via clipPath,
 * and responds to cursor hover with a live specular spotlight sheen, kerning expansion,
 * glowing underline draw, and subtle ember halo.
 */
export const CursiveDraw: React.FC<{
  children: React.ReactNode;
  delay?: number;
  className?: string;
  immediate?: boolean;
  ready?: boolean;
}> = ({ children, delay = 0.16, className = '', immediate = false, ready = true }) => {
  const prefersReduced = useReducedMotion();
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 'some' });

  if (prefersReduced) {
    return (
      <span className={`vd-cursive ${className}`} onPointerMove={updateSpotlight}>
        {children}
      </span>
    );
  }

  const show = immediate ? ready : inView;

  return (
    <span ref={ref} className="inline-block align-baseline">
      <motion.span
        onPointerMove={updateSpotlight}
        className={`vd-cursive ${className}`}
        initial={{ clipPath: 'inset(0% 100% 0% 0%)', opacity: 0.2 }}
        animate={
          show
            ? { clipPath: 'inset(0% 0% 0% 0%)', opacity: 1 }
            : { clipPath: 'inset(0% 100% 0% 0%)', opacity: 0.2 }
        }
        transition={{ duration: 0.9, delay, ease: [0.33, 1, 0.68, 1] }}
      >
        {children}
      </motion.span>
    </span>
  );
};

/**
 * Gossamer full-viewport scroll-scrubbed voice ribbon weaving gently down the entire page,
 * linking every chapter into one unbroken flowing transition.
 */
export const ScrollVoiceRibbon: React.FC = () => {
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const smoothPath = useSpring(scrollYProgress, { stiffness: 90, damping: 24, restDelta: 0.001 });

  if (prefersReduced) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[2] overflow-hidden opacity-[0.09]"
    >
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        className="h-full w-full"
      >
        <defs>
          <linearGradient id="vdRibbonGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#D6B494" stopOpacity="0.65" />
            <stop offset="50%" stopColor="#EFE5DA" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#B89578" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <motion.path
          d="M -60 640 C 260 540, 420 260, 720 420 C 1020 580, 1180 180, 1520 300"
          fill="none"
          stroke="url(#vdRibbonGrad)"
          strokeWidth="1.2"
          style={{ pathLength: smoothPath }}
        />
        <motion.path
          d="M -60 720 C 310 380, 560 760, 860 360 C 1100 60, 1280 540, 1520 460"
          fill="none"
          stroke="rgba(255,224,204,0.34)"
          strokeWidth="0.7"
          style={{ pathLength: smoothPath }}
        />
      </svg>
    </div>
  );
};

/**
 * Scroll-scrubbed hairline chapter divider expanding smoothly outward from center as you pass.
 */
export const FlowTransitionRule: React.FC<{ className?: string }> = ({ className = '' }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start 95%', 'center 45%'],
  });
  const scaleX = useSpring(scrollYProgress, { stiffness: 120, damping: 26 });

  return (
    <div ref={ref} aria-hidden="true" className={`mx-auto max-w-[1200px] px-6 sm:px-10 lg:px-12 ${className}`}>
      <div className="relative h-px w-full overflow-hidden bg-white/[0.06]">
        <motion.div
          style={prefersReduced ? { scaleX: 1 } : { scaleX }}
          className="h-full w-full origin-center bg-gradient-to-r from-transparent via-[#D5BCA3]/45 to-transparent"
        />
      </div>
    </div>
  );
};

/**
 * Monumental scroll-velocity horizontal typography band gliding in opposing directions —
 * every word is hover-interactive (lights into glowing pearl-white/ember fill on hover).
 */
export const ScrollVelocityTicker: React.FC<{
  topLine: Array<{ text: string; style?: 'sans' | 'cursive' | 'italic' }>;
  bottomLine: Array<{ text: string; style?: 'outline' | 'cursive' | 'italic' }>;
  accent?: 'ember' | 'quiet';
}> = ({ topLine, bottomLine, accent = 'quiet' }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });

  const xTop = useTransform(scrollYProgress, [0, 1], ['4%', '-24%']);
  const xBottom = useTransform(scrollYProgress, [0, 1], ['-18%', '6%']);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="relative z-10 w-full overflow-x-clip py-16 sm:py-24 select-none space-y-2 sm:space-y-4"
    >
      <motion.div
        style={prefersReduced ? undefined : { x: xTop }}
        className="flex w-max items-baseline gap-10 sm:gap-14 will-change-transform px-6"
      >
        {[...topLine, ...topLine, ...topLine].map((item, i) => (
          <span
            key={`t-${i}`}
            onPointerMove={item.style === 'cursive' ? updateSpotlight : undefined}
            className={
              item.style === 'cursive'
                ? 'vd-cursive text-[40px] sm:text-[64px] lg:text-[84px]'
                : item.style === 'italic'
                  ? `vd-editorial-italic text-[38px] sm:text-[62px] lg:text-[80px] ${
                      accent === 'ember' ? 'text-[#FFD0B2]/82' : 'text-white/48'
                    }`
                  : `font-display text-[38px] sm:text-[62px] lg:text-[80px] font-medium tracking-[-0.04em] transition-colors duration-300 hover:text-white ${
                      accent === 'ember' ? 'text-white/82' : 'text-white/24'
                    }`
            }
          >
            {item.text}
          </span>
        ))}
      </motion.div>

      <motion.div
        style={prefersReduced ? undefined : { x: xBottom }}
        className="flex w-max items-baseline gap-10 sm:gap-14 will-change-transform px-6"
      >
        {[...bottomLine, ...bottomLine, ...bottomLine].map((item, i) => (
          <span
            key={`b-${i}`}
            onPointerMove={item.style === 'cursive' ? updateSpotlight : undefined}
            className={
              item.style === 'cursive'
                ? 'vd-cursive text-[38px] sm:text-[60px] lg:text-[78px] opacity-90'
                : item.style === 'italic'
                  ? 'vd-editorial-italic text-[38px] sm:text-[60px] lg:text-[78px] text-white/35'
                  : 'vd-outline-type font-display text-[38px] sm:text-[62px] lg:text-[80px] font-medium tracking-[-0.035em]'
            }
          >
            {item.text}
          </span>
        ))}
      </motion.div>
    </div>
  );
};

/**
 * Vertical flowing micro-dash particle stream — matches the exact floating dash
 * aesthetic of `TimeDecayCanvas` and `SystemFlowCanvas` instead of solid SVG wires.
 * High-DPI 2D `<canvas>`, zero React re-renders per frame, auto-paused off-screen.
 */
interface StreamDash {
  t: number;      // vertical progress [0..1]
  lane: number;   // horizontal offset [-1..1]
  speed: number;  // downward flow rate
  len: number;    // dash length (px)
  width: number;  // dash thickness (px)
  alpha: number;  // base opacity
  phase: number;  // sway phase
  freq: number;   // gentle wave freq
}

function makeStreamRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildStreamDashes(count: number): StreamDash[] {
  const rng = makeStreamRng(0x4b120054);
  return Array.from({ length: count }, (_, i) => ({
    t: i / count + (rng() - 0.5) * 0.02,
    lane: (rng() - 0.5) * 2,
    speed: 0.045 + rng() * 0.06,
    len: 3.5 + rng() * 11,
    width: rng() > 0.72 ? 1.45 : 1.0,
    alpha: 0.28 + rng() * 0.58,
    phase: rng() * Math.PI * 2,
    freq: 1.4 + rng() * 1.6,
  }));
}

const STREAM_DASHES = buildStreamDashes(96);

export const OrganicFlowSpine: React.FC<{
  turns: 3 | 4;
  progress?: MotionValue<number>;
  className?: string;
}> = ({ turns, progress, className = '' }) => {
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
    const startTime = performance.now();

    const draw = (now: number) => {
      if (width <= 0 || height <= 0) return;
      ctx.clearRect(0, 0, width, height);

      const reveal = progress ? Math.max(0, Math.min(1, progress.get())) : 1;
      const timeSec = prefersReduced ? 0 : (now - startTime) * 0.001;
      const cx = width * 0.5;
      const swayAmp = Math.min(18, width * 0.22);
      const spreadAmp = Math.min(14, width * 0.16);

      ctx.lineCap = 'butt';

      for (const d of STREAM_DASHES) {
        const t = ((d.t + timeSec * d.speed) % 1 + 1) % 1;
        if (t > reveal + 0.06) continue;

        const revealFade = reveal >= 0.99 ? 1 : Math.max(0, Math.min(1, (reveal - t + 0.06) / 0.12));
        // Soft taper at top and bottom ends
        const edgeFade = Math.pow(Math.sin(t * Math.PI), 0.72);
        const alpha = d.alpha * edgeFade * revealFade;
        if (alpha < 0.02) continue;

        // Gentle horizontal wave sway mimicking the flowing bottom particles
        const centerWave = Math.sin(t * Math.PI * (turns === 4 ? 2.4 : 2.0) - timeSec * 1.15) * swayAmp;
        const laneDrift = d.lane * spreadAmp * (0.45 + 0.55 * Math.sin(t * Math.PI)) + Math.sin(timeSec * d.freq + d.phase) * 3.5;
        const x = cx + centerWave + laneDrift;
        const y = t * height;

        // Seamless ember -> ivory -> mint gradient matching the 4 event rows
        let r: number;
        let g: number;
        let b: number;
        if (t < 0.45) {
          const k = t / 0.45;
          r = 255;
          g = Math.round(157 + (244 - 157) * k);
          b = Math.round(118 + (235 - 118) * k);
        } else {
          const k = (t - 0.45) / 0.55;
          r = Math.round(255 + (142 - 255) * k);
          g = Math.round(244 + (245 - 244) * k);
          b = Math.round(235 + (188 - 235) * k);
        }

        ctx.strokeStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        ctx.lineWidth = d.width;
        ctx.beginPath();
        // Horizontal floating micro-dash echoing TimeDecayCanvas & SystemFlowCanvas!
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
  }, [prefersReduced, progress, turns]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute left-1/2 top-0 bottom-0 -translate-x-1/2 w-[96px] ${className}`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
};

/**
 * Smooth scroll-linked vertical parallax separation wrapper (no blur smudging).
 */
export const ParallaxDrift: React.FC<{
  children: React.ReactNode;
  offset?: number;
  className?: string;
}> = ({ children, offset = 28, className = '' }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [offset, -offset]);

  return (
    <div ref={ref} className={className}>
      <motion.div style={prefersReduced ? undefined : { y }} className="will-change-transform">
        {children}
      </motion.div>
    </div>
  );
};
