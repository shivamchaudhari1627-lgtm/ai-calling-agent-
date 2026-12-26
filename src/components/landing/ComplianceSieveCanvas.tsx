import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';

export interface SieveStateRef {
  /** 0..3 = gate focused, 4 = cleared to dial, null = neutral overview */
  activeGate: number | null;
  /** 0..1 continuous scroll progress through the section */
  progress: number;
}

export const GATE_X_FRACTIONS = [0.22, 0.42, 0.62, 0.80] as const;
export const DIAL_X_FRACTION = 0.94;

interface SieveDash {
  t: number;       // normalized cycle [0..1]
  lane: number;    // vertical spread [-1..1]
  speed: number;   // horizontal travel speed
  len: number;     // dash width in px
  width: number;   // stroke height in px
  alpha: number;   // base opacity
  phase: number;   // gentle sine wobble phase
  fate: 0 | 1 | 2 | 3 | 4; // 0..3 rejected at gate i, 4 passes all gates
  dropBias: number; // downward deflection amplitude
}

function makeRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSieveDashes(count: number): SieveDash[] {
  const rng = makeRng(0x51e7e004);
  return Array.from({ length: count }, (_, i) => {
    const r = rng();
    const fate: 0 | 1 | 2 | 3 | 4 =
      r < 0.16 ? 0 : r < 0.31 ? 1 : r < 0.47 ? 2 : r < 0.62 ? 3 : 4;
    return {
      t: i / count + (rng() - 0.5) * 0.018,
      lane: (rng() - 0.5) * 2,
      speed: 0.072 + rng() * 0.044,
      len: fate === 4 ? 7.5 + rng() * 11 : 4 + rng() * 7.5,
      width: fate === 4 && rng() > 0.55 ? 1.45 : 1.0,
      alpha: fate === 4 ? 0.55 + rng() * 0.42 : 0.24 + rng() * 0.38,
      phase: rng() * Math.PI * 2,
      fate,
      dropBias: 0.5 + rng() * 0.85,
    };
  });
}

const SIEVE_DASHES = buildSieveDashes(164);

interface ComplianceSieveCanvasProps {
  stateRef: React.MutableRefObject<SieveStateRef>;
  className?: string;
}

/**
 * High-DPI 2D `<canvas>` Pre-Flight Server Sieve — Obsidian · Smoked Bronze · Warm Bone Ivory:
 * Zero neon mint, zero jarring orange. Unverified traffic peels away in muted umber-ash;
 * cleared rows sharpen into luminous champagne-ivory and resolve into an 11-dash acoustic crest.
 */
export const ComplianceSieveCanvas: React.FC<ComplianceSieveCanvasProps> = ({
  stateRef,
  className = '',
}) => {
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

      const { activeGate } = stateRef.current;
      const timeSec = prefersReduced ? 4.2 : (now - startTime) * 0.001;
      const midY = height * 0.44;
      const baseSpread = Math.min(42, height * 0.22);

      // Subtle champagne-stone baseline hairline fading softly at both edges
      const baseGrad = ctx.createLinearGradient(0, 0, width, 0);
      baseGrad.addColorStop(0, 'rgba(212,200,188,0)');
      baseGrad.addColorStop(0.16, 'rgba(212,200,188,0.06)');
      baseGrad.addColorStop(0.84, 'rgba(244,236,226,0.14)');
      baseGrad.addColorStop(1, 'rgba(244,236,226,0)');
      ctx.strokeStyle = baseGrad;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      // Delicate vertical tick-dash thresholds in smoked bronze / warm bone
      GATE_X_FRACTIONS.forEach((fx, i) => {
        const gx = fx * width;
        const isActive = activeGate === i;
        const isPassed = activeGate !== null && activeGate > i;

        if (isActive) {
          const glow = ctx.createRadialGradient(gx, midY, 2, gx, midY, Math.min(82, height * 0.45));
          glow.addColorStop(0, 'rgba(214,174,142,0.14)');
          glow.addColorStop(0.6, 'rgba(182,134,104,0.04)');
          glow.addColorStop(1, 'rgba(182,134,104,0)');
          ctx.fillStyle = glow;
          ctx.fillRect(gx - 88, 0, 176, height);
        }

        const tickCount = Math.max(10, Math.floor(height / 14));
        const topPad = height * 0.1;
        const span = height * 0.76;
        for (let k = 0; k < tickCount; k++) {
          const u = k / (tickCount - 1);
          const ty = topPad + u * span;
          const env = Math.pow(Math.sin(u * Math.PI), 0.8);
          const pulse = isActive
            ? 0.68 + 0.32 * Math.sin(u * 10 - timeSec * 4.2)
            : 1;
          const alpha = (isActive ? 0.54 : isPassed ? 0.28 : 0.14) * env * pulse;
          if (alpha < 0.02) continue;

          ctx.strokeStyle = isActive
            ? `rgba(222,184,154,${alpha.toFixed(3)})`
            : isPassed
              ? `rgba(242,233,222,${alpha.toFixed(3)})`
              : `rgba(196,184,172,${alpha.toFixed(3)})`;
          ctx.lineWidth = isActive ? 1.2 : 0.85;
          ctx.beginPath();
          ctx.moveTo(gx, ty - 2.8);
          ctx.lineTo(gx, ty + 2.8);
          ctx.stroke();
        }
      });

      // Right-side Plivo ringing acoustic crest: pure warm bone & champagne micro-dashes
      const dx = DIAL_X_FRACTION * width;
      const clearedFocus = activeGate === 4;
      const dialGlow = ctx.createRadialGradient(dx, midY, 2, dx, midY, clearedFocus ? 72 : 46);
      dialGlow.addColorStop(0, clearedFocus ? 'rgba(244,230,214,0.14)' : 'rgba(220,198,176,0.07)');
      dialGlow.addColorStop(0.55, 'rgba(212,186,162,0.03)');
      dialGlow.addColorStop(1, 'rgba(212,186,162,0)');
      ctx.fillStyle = dialGlow;
      ctx.fillRect(dx - 78, midY - 78, 156, 156);

      const crestCount = 11;
      const crestMid = (crestCount - 1) / 2;
      const crestGap = clearedFocus ? 5.6 : 5.0;
      ctx.lineCap = 'butt';
      for (let k = 0; k < crestCount; k++) {
        const dist = Math.abs(k - crestMid);
        const normDist = dist / crestMid;
        const env = Math.pow(1 - normDist, 0.88);
        const breath =
          0.64 +
          0.36 * Math.sin(timeSec * (clearedFocus ? 3.5 : 2.3) - dist * 0.72);
        const dashHalf = (clearedFocus ? 20 : 14) * (0.18 + 0.82 * env) * (0.72 + 0.28 * breath);
        const y = midY + (k - crestMid) * crestGap;
        const alpha =
          (clearedFocus ? 0.94 : 0.56) *
          (0.28 + 0.72 * env) *
          (0.72 + 0.28 * breath);
        const isCore = dist <= 1.1;

        ctx.strokeStyle = isCore
          ? `rgba(250,245,238,${alpha.toFixed(3)})`
          : `rgba(218,190,164,${alpha.toFixed(3)})`;
        ctx.lineWidth = isCore && clearedFocus ? 1.6 : isCore ? 1.3 : 1.0;
        ctx.beginPath();
        ctx.moveTo(dx - dashHalf, y);
        ctx.lineTo(dx + dashHalf, y);
        ctx.stroke();
      }

      // Faint symmetric outgoing echo ticks in brushed champagne
      const echoSpan = clearedFocus ? 30 : 22;
      const echoPulse = (Math.sin(timeSec * 3.0) + 1) * 0.5;
      const echoAlpha = (clearedFocus ? 0.34 : 0.16) * (0.45 + 0.55 * echoPulse);
      ctx.strokeStyle = `rgba(226,204,182,${echoAlpha.toFixed(3)})`;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(dx + echoSpan - 3 + echoPulse * 5, midY - 6);
      ctx.lineTo(dx + echoSpan + 4 + echoPulse * 5, midY - 6);
      ctx.moveTo(dx + echoSpan + echoPulse * 6, midY);
      ctx.lineTo(dx + echoSpan + 8 + echoPulse * 6, midY);
      ctx.moveTo(dx + echoSpan - 3 + echoPulse * 5, midY + 6);
      ctx.lineTo(dx + echoSpan + 4 + echoPulse * 5, midY + 6);
      ctx.stroke();

      // Flowing micro-dashes: muted smoked oxide when rejected -> pure warm bone ivory when cleared
      ctx.lineCap = 'butt';
      for (const d of SIEVE_DASHES) {
        const rawT = ((d.t + timeSec * d.speed) % 1 + 1) % 1;
        const xNorm = rawT * 1.02 - 0.02;

        let alpha = d.alpha * Math.max(0, Math.min(1, (xNorm + 0.02) / 0.1));
        if (alpha <= 0.01) continue;

        const funnel = d.fate === 4 ? 1 - Math.min(1, Math.max(0, xNorm)) * 0.72 : 1;
        let y =
          midY +
          d.lane * baseSpread * funnel +
          Math.sin(xNorm * 8.5 + d.phase + timeSec * 1.15) * (d.fate === 4 ? 3.0 : 4.2);

        let r = 204;
        let g = 188;
        let b = 172;
        let xDrawNorm = xNorm;
        let emphasis = 1;

        if (d.fate !== 4) {
          const gateIdx = d.fate;
          const gateX = GATE_X_FRACTIONS[gateIdx];
          if (xNorm >= gateX) {
            const past = (xNorm - gateX) / 0.14;
            if (past >= 1) continue;
            const ease = past * past;
            y += ease * (height * 0.42 * d.dropBias);
            xDrawNorm = gateX + (xNorm - gateX) * 0.28;
            alpha *= (1 - past) * (activeGate === gateIdx ? 1.32 : 0.65);
            // Muted terracotta-oxide deflection (no neon orange)
            r = Math.round(182 - 48 * past);
            g = Math.round(126 - 38 * past);
            b = Math.round(104 - 30 * past);
            if (activeGate === gateIdx) emphasis = 1.24;
          } else {
            if (activeGate !== null && activeGate !== gateIdx && activeGate !== 4) {
              alpha *= 0.42;
            }
          }
        } else {
          const passProgress = Math.max(0, Math.min(1, (xNorm - 0.18) / 0.72));
          if (xNorm > DIAL_X_FRACTION - 0.03) {
            alpha *= Math.max(0, 1 - (xNorm - (DIAL_X_FRACTION - 0.03)) / 0.04);
          }
          // Smoked champagne -> pure luminous bone ivory
          r = Math.round(206 + (250 - 206) * passProgress);
          g = Math.round(184 + (244 - 184) * passProgress);
          b = Math.round(162 + (234 - 162) * passProgress);
          if (activeGate === 4) {
            emphasis = 1.25;
            alpha = Math.min(0.96, alpha * 1.24);
          } else if (activeGate !== null) {
            alpha *= 0.48;
          }
        }

        if (alpha < 0.025) continue;
        const x = xDrawNorm * width;
        const dashLen = d.len * emphasis;

        ctx.strokeStyle = `rgba(${r},${g},${b},${Math.min(0.95, alpha).toFixed(3)})`;
        ctx.lineWidth = d.width * (emphasis > 1.1 ? 1.16 : 1);
        ctx.beginPath();
        ctx.moveTo(x - dashLen * 0.5, y);
        ctx.lineTo(x + dashLen * 0.5, y);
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
      className={`pointer-events-none block h-full w-full ${className}`}
    />
  );
};
