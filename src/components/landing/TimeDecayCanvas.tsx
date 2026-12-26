import React, { useEffect, useRef } from 'react';
import type { MotionValue } from 'motion/react';

export interface TimeDecayCanvasProps {
  progress: MotionValue<number>;
  staticProgress?: number;
  className?: string;
}

interface Particle {
  x0: number;
  phase: number;
  harmonic: number;
  driftX: number;
  driftY: number;
  len: number;
  alpha: number;
  tier: number;
}

const PARTICLE_COUNT = 160;
const TICK_COUNT = 180;
const RATIO_18S = 18 / 15120; // 1:840 true proportion (00:18 vs 04:12)

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PARTICLES: readonly Particle[] = (() => {
  const rand = mulberry32(0x18e0412);
  const out: Particle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const base = i / (PARTICLE_COUNT - 1);
    const jitter = (rand() - 0.5) * 0.014;
    out.push({
      x0: clamp01(base + jitter),
      phase: rand() * Math.PI * 2,
      harmonic: 1 + (i % 3),
      driftX: (rand() - 0.28) * 260,
      driftY: 18 + rand() * 145,
      len: 7 + rand() * 20,
      alpha: 0.35 + rand() * 0.37,
      tier: rand(),
    });
  }
  return out;
})();

const rgb = (r: number, g: number, b: number, a: number) =>
  `rgba(${r | 0}, ${g | 0}, ${b | 0}, ${a.toFixed(3)})`;

export const TimeDecayCanvas: React.FC<TimeDecayCanvasProps> = ({
  progress,
  staticProgress,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: -9999, y: -9999, tx: -9999, ty: -9999, active: 0, tActive: 0 });
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let inView = true;
    let pageVisible = !document.hidden;
    let destroyed = false;

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      sizeRef.current = { w, h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (timeSec: number) => {
      const { w, h } = sizeRef.current;
      if (w < 2 || h < 2) return;
      ctx.clearRect(0, 0, w, h);

      const p = clamp01(staticProgress !== undefined ? staticProgress : progress.get());
      const isCompact = h < 320;
      const isDesktop = w >= 768 && !isCompact;

      // Align rail geometry pixel-for-pixel with max-w-[1200px] px-6 sm:px-10 lg:px-12
      const sidePad = w >= 1024 ? 48 : w >= 640 ? 40 : 24;
      const barW = Math.min(w - sidePad * 2, 1200 - sidePad * 2);
      const railX = (w - barW) * 0.5;
      const rulerY = isCompact ? h - 22 : h - 54;

      // Smooth pointer state (zero React re-renders)
      const ptr = pointerRef.current;
      ptr.x = lerp(ptr.x, ptr.tx, 0.12);
      ptr.y = lerp(ptr.y, ptr.ty, 0.12);
      ptr.active = lerp(ptr.active, ptr.tActive, 0.08);

      // Phase curves
      const sweepIn = smoothstep(0.20, 0.56, p);
      const decay = smoothstep(0.20, 0.52, p); // 0 -> 1 during Beat II
      const coherence = 1 - decay;
      const rewind = smoothstep(0.56, 0.64, p); // 0 -> 1 during Beat III
      const recall = smoothstep(0.56, 0.66, p); // 0 -> 1 magnetic recall
      const lockIn = smoothstep(0.66, 0.78, p); // 0 -> 1 settled Beat IV

      // ────────────────────────────────────────────────────────────────────
      // Layer 1: Acoustic Drift Particle Field (160 deterministic particles)
      // ────────────────────────────────────────────────────────────────────
      const waveCenterY = isCompact
        ? h * 0.44
        : lerp(rulerY - 110, h * 0.48, decay * (1 - recall));
      const targetStart = railX;
      const targetSpan = isDesktop ? barW * 0.92 : barW;
      const waveStart = lerp(railX, targetStart, recall);
      const waveSpan = lerp(barW, targetSpan, recall);
      const baseAmp = isCompact ? 34 : lerp(46, 30, lockIn);
      const beat2Weight = decay * (1 - recall);
      const beat4Weight = smoothstep(0.62, 0.76, p);

      ctx.lineCap = 'butt';
      for (let i = 0; i < PARTICLES.length; i++) {
        const pt = PARTICLES[i];
        const env = Math.pow(Math.sin(pt.x0 * Math.PI), 1.25);

        // Coherent 3-harmonic vocal wave (Beat I + Beat IV)
        const h1 = Math.sin(pt.x0 * Math.PI * 3.0 + timeSec * 1.15 + pt.harmonic * 0.35);
        const h2 = Math.sin(pt.x0 * Math.PI * 6.2 - timeSec * 0.85 + pt.phase * 0.15) * 0.42;
        const h3 = Math.sin(pt.x0 * Math.PI * 9.6 + timeSec * 1.55) * 0.18;
        const waveY = (h1 + h2 + h3) * baseAmp * env;

        // Beat I gentle offset vs Beat II downward echo fracture vs Beat IV tight lock
        const coherentY = waveCenterY + waveY + (pt.tier - 0.5) * 8 * env * (1 - lockIn * 0.55);
        const driftScale = beat2Weight * (0.4 + 0.6 * (1 - coherence));
        let px = waveStart + pt.x0 * waveSpan + pt.driftX * driftScale;
        let py = coherentY + pt.driftY * driftScale;

        // Recall sweeps fractured particles left toward the 18s origin before locking
        if (p >= 0.56 && p < 0.66) {
          const pull = Math.sin(recall * Math.PI) * 0.35;
          px = lerp(px, railX + barW * 0.04, pull);
        }

        // Subtle vertical pointer deflection (±28px max) inside Beat IV
        if (beat4Weight > 0.01 && ptr.active > 0.01) {
          const dx = px - ptr.x;
          const dy = py - ptr.y;
          const distSq = dx * dx + dy * dy;
          const radiusSq = 180 * 180;
          if (distSq < radiusSq) {
            const influence = (1 - distSq / radiusSq) * beat4Weight * ptr.active;
            const sign = dy >= 0 ? 1 : -1;
            py += sign * influence * 28 * env;
          }
        }

        // Horizontal dash length stretches as coherence decays
        const segLen = lerp(pt.len * 0.55, pt.len * 2.25, beat2Weight) * (0.65 + 0.35 * env);

        // Color interpolation: warm ember (#FF9D76) -> ivory (#FFF4EB) -> cold ash -> ivory/#FF8E5B
        let r = lerp(255, 255, pt.tier);
        let g = lerp(157, 244, pt.tier);
        let b = lerp(118, 235, pt.tier);
        let a = pt.alpha * (0.55 + 0.45 * env);

        if (beat2Weight > 0) {
          r = lerp(r, 255, beat2Weight);
          g = lerp(g, 255, beat2Weight);
          b = lerp(b, 255, beat2Weight);
          a = lerp(a, pt.alpha * 0.22, beat2Weight);
        }
        if (beat4Weight > 0) {
          // Warm ivory core aligned on the 18s left side, fading to #FF8E5B across the tail
          const leftCore = Math.pow(1 - pt.x0, 1.35);
          const tr = lerp(255, 255, leftCore);
          const tg = lerp(142, 244, leftCore);
          const tb = lerp(91, 235, leftCore);
          r = lerp(r, tr, beat4Weight);
          g = lerp(g, tg, beat4Weight);
          b = lerp(b, tb, beat4Weight);
          a = lerp(a, pt.alpha * (0.34 + 0.66 * Math.max(env * 0.7, leftCore)), beat4Weight);
        }

        // Slight dim in Beat I behind headline so typography remains effortless to read
        if (p < 0.22) a *= 0.68;

        ctx.strokeStyle = rgb(r, g, b, a);
        ctx.lineWidth = lockIn > 0.3 && pt.tier > 0.62 ? 1.35 : 1.05;
        ctx.beginPath();
        ctx.moveTo(px - segLen * 0.5, py);
        ctx.lineTo(px + segLen * 0.5, py);
        ctx.stroke();
      }

      // ────────────────────────────────────────────────────────────────────
      // Layer 2: Teenage Engineering Vernier Chronograph Ruler (bottom edge)
      // ────────────────────────────────────────────────────────────────────
      const panPx = sweepIn * (1 - rewind) * barW * 0.42;
      const tickStep = barW / 60; // shows crisp 60-tick window scrolling across 180 ticks

      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(railX, rulerY);
      ctx.lineTo(railX + barW, rulerY);
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(railX, rulerY - 16, barW, 20);
      ctx.clip();

      for (let i = 0; i < TICK_COUNT; i++) {
        const tx = railX + i * tickStep - panPx;
        if (tx < railX - 2 || tx > railX + barW + 2) continue;
        const isMajor = i % 10 === 0;
        const isMid = !isMajor && i % 5 === 0;
        const tickH = isMajor ? 12 : isMid ? 7.5 : 4;
        const tickA = isMajor ? 0.28 : isMid ? 0.16 : 0.085;
        ctx.strokeStyle = `rgba(255,255,255,${tickA})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(tx) + 0.5, rulerY - tickH);
        ctx.lineTo(Math.round(tx) + 0.5, rulerY);
        ctx.stroke();
      }
      ctx.restore();

      // Elapsed silence bar during Beat II -> snaps back in Beat III
      const sweepSpan = sweepIn * (1 - rewind);
      if (sweepSpan > 0.002) {
        ctx.fillStyle = rewind > 0.02 ? 'rgba(255,157,118,0.34)' : 'rgba(255,255,255,0.16)';
        ctx.fillRect(railX, rulerY - 1, barW * sweepSpan, 1.5);
      }

      // True 1:840 proportional 18s ember mark pinned at x = railX (ZERO rounded-full glow dots)
      const emberW = Math.max(3, barW * RATIO_18S);
      ctx.fillStyle = '#FFF4EB';
      ctx.fillRect(railX, rulerY - 1, emberW, 2);
      ctx.fillStyle = '#FF9D76';
      ctx.fillRect(railX, rulerY - 14, 1, 14);

      // ────────────────────────────────────────────────────────────────────
      // Layer 3: Live Silence Sweep Hairline (single crisp 1px vertical)
      // ────────────────────────────────────────────────────────────────────
      if (p >= 0.18) {
        let sweepX = railX;
        let lineAlpha = 0;
        let isWarm = false;

        if (p < 0.56) {
          sweepX = railX + barW * sweepIn;
          lineAlpha = 0.16 * smoothstep(0.18, 0.24, p);
        } else if (p < 0.64) {
          sweepX = railX + barW * (1 - rewind);
          lineAlpha = 0.42;
          isWarm = true;
        } else {
          sweepX = railX;
          lineAlpha = 0.28 * smoothstep(0.64, 0.72, p);
          isWarm = true;
        }

        if (lineAlpha > 0.005) {
          const xSnap = Math.round(sweepX) + 0.5;
          const grad = ctx.createLinearGradient(0, rulerY - 220, 0, rulerY);
          if (isWarm) {
            grad.addColorStop(0, 'rgba(255,157,118,0)');
            grad.addColorStop(0.55, rgb(255, 157, 118, lineAlpha));
            grad.addColorStop(1, rgb(255, 244, 235, lineAlpha * 1.15));
          } else {
            grad.addColorStop(0, 'rgba(255,255,255,0)');
            grad.addColorStop(0.4, rgb(255, 255, 255, lineAlpha * 0.75));
            grad.addColorStop(1, rgb(255, 255, 255, lineAlpha));
          }
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(xSnap, isCompact ? 8 : Math.max(48, rulerY - 240));
          ctx.lineTo(xSnap, rulerY);
          ctx.stroke();
        }
      }
    };

    const tick = (now: number) => {
      if (destroyed || !inView || !pageVisible) {
        rafId = 0;
        return;
      }
      draw(now * 0.001);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (staticProgress !== undefined || destroyed || !inView || !pageVisible || rafId) return;
      rafId = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = parent.getBoundingClientRect();
      pointerRef.current.tx = e.clientX - rect.left;
      pointerRef.current.ty = e.clientY - rect.top;
      pointerRef.current.tActive = 1;
    };

    const onPointerLeave = () => {
      pointerRef.current.tActive = 0;
    };

    const onVisibility = () => {
      pageVisible = !document.hidden;
      if (pageVisible) {
        draw(performance.now() * 0.001);
        startLoop();
      } else {
        stopLoop();
      }
    };

    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now() * 0.001);
    });
    ro.observe(parent);

    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        if (inView) {
          draw(performance.now() * 0.001);
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0 }
    );
    io.observe(canvas);

    resize();
    draw(performance.now() * 0.001);
    if (staticProgress === undefined) {
      startLoop();
      parent.addEventListener('pointermove', onPointerMove, { passive: true });
      parent.addEventListener('pointerleave', onPointerLeave, { passive: true });
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      destroyed = true;
      stopLoop();
      ro.disconnect();
      io.disconnect();
      parent.removeEventListener('pointermove', onPointerMove);
      parent.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [progress, staticProgress]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
};
