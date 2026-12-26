import React, { useEffect, useRef } from 'react';
import type { MotionValue } from 'motion/react';
import type { VoiceFocusState } from './LiveCallStage';

interface SystemFlowCanvasProps {
  progress: MotionValue<number>;
  staticProgress?: number;
  voiceFocusRef?: React.MutableRefObject<VoiceFocusState>;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

interface FlowParticle {
  t: number;        // normalized horizontal position [0..1]
  lane: number;     // 0..2 spreadsheet row lane
  phase: number;    // wave phase
  freq: number;     // harmonic multiplier
  len: number;      // dash length
  alpha: number;    // base luminance
  speed: number;    // gentle drift speed
}

function createMulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildParticles(count: number): FlowParticle[] {
  const rng = createMulberry32(0x5a71d1a1);
  return Array.from({ length: count }, (_, i) => ({
    t: i / count + (rng() - 0.5) * 0.012,
    lane: i % 3,
    phase: rng() * Math.PI * 2,
    freq: 1.6 + rng() * 2.2,
    len: 4 + rng() * 14,
    alpha: 0.25 + rng() * 0.52,
    speed: 0.012 + rng() * 0.02,
  }));
}

const PARTICLES = buildParticles(132);

/**
 * High-DPI pointer-reactive 2D canvas visualizing one spreadsheet row transforming across space:
 *   - Stage I  (0.00 -> 0.34): Flat parallel ledger lanes echoing Google Sheets rows
 *   - Stage II (0.34 -> 0.67): Lanes curl into a living dual-voice waveform (reacts to cursor X/Y!)
 *   - Stage III(0.67 -> 1.00): Wave resolves into 3 crisp parallel outcome beams
 *
 * Reads `progress.get()` inside `rAF` (0 React re-renders per frame) and pauses off-screen.
 */
export const SystemFlowCanvas: React.FC<SystemFlowCanvasProps> = ({
  progress,
  staticProgress,
  voiceFocusRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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
    let isStatic = typeof staticProgress === 'number';
    const startTime = performance.now();

    const pointer = { x: 0.5, y: 0.5, active: 0, targetActive: 0 };
    const voice = { active: 0, aiMix: 0, callerMix: 0, bookedMix: 0, energyMix: 0 };

    const getBounds = () => {
      const innerMax = Math.min(width, 1200);
      const pad = width >= 1024 ? 48 : width >= 640 ? 40 : 24;
      const left = (width - innerMax) / 2 + pad;
      const right = width - left;
      return { left, right, span: Math.max(120, right - left) };
    };

    const drawFrame = (now: number) => {
      if (width <= 0 || height <= 0) return;
      ctx.clearRect(0, 0, width, height);

      const p = isStatic ? clamp01(staticProgress as number) : clamp01(progress.get());
      const timeSec = (now - startTime) * 0.001;
      pointer.active += (pointer.targetActive - pointer.active) * 0.06;

      const { left, span } = getBounds();
      const baseY = isStatic ? height * 0.52 : Math.min(height - 56, Math.max(height * 0.80, height - 108));

      // Morph weights: Ledger (0) -> Dual Wave (1) -> 3 Outcomes (2)
      const toWave = smoothstep(0.24, 0.42, p);
      const toOut = smoothstep(0.60, 0.78, p);
      const waveWeight = toWave * (1 - toOut);
      const outWeight = toOut;
      const ledgerWeight = 1 - toWave;

      // Smooth speaker reactivity from LiveCallStage (falls back cleanly when idle/omitted)
      const vf = voiceFocusRef?.current;
      const vfActive = vf && vf.speaker !== 'idle' ? 1 : 0;
      const targetAi =
        !vf || vf.speaker === 'idle'
          ? 0
          : vf.speaker === 'ai' || vf.speaker === 'overlap'
            ? 1
            : 0.2;
      const targetCaller =
        !vf || vf.speaker === 'idle'
          ? 0
          : vf.speaker === 'caller' || vf.speaker === 'overlap'
            ? 1
            : 0.2;
      const targetBooked = vf && vf.speaker === 'booked' ? 1 : 0;
      const targetEnergy = vf && vf.speaker !== 'idle' ? clamp01(vf.energy) : 0;

      voice.active += (vfActive - voice.active) * 0.08;
      voice.aiMix += (targetAi - voice.aiMix) * 0.08;
      voice.callerMix += (targetCaller - voice.callerMix) * 0.08;
      voice.bookedMix += (targetBooked - voice.bookedMix) * 0.08;
      voice.energyMix += (targetEnergy - voice.energyMix) * 0.08;

      const mix = (base: number, driven: number, w: number) => base + (driven - base) * w;
      const bookedTint = voice.bookedMix * voice.active;
      const mintBlend = (r: number, g: number, b: number) =>
        `${Math.round(mix(r, 142, bookedTint))},${Math.round(mix(g, 245, bookedTint))},${Math.round(mix(b, 188, bookedTint))}`;

      // Subtle continuous baseline guide
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, baseY);
      ctx.lineTo(left + span, baseY);
      ctx.stroke();

      // Pointer influence
      const ptrX = pointer.x * width;
      const freqBoost = 1 + pointer.active * (pointer.x - 0.5) * 0.9;
      const ampBoost = 1 + pointer.active * (0.5 - pointer.y) * 0.65;

      // Subtle continuous silk ribbons behind particles during Stage II (dual voice)
      if (waveWeight > 0.02) {
        const calmDamp = 1 - 0.56 * voice.bookedMix;
        const ribbonConfigs = [
          {
            rgb: mintBlend(255, 157, 118),
            amp: 24 * mix(1, (0.45 + 0.85 * voice.aiMix) * calmDamp, voice.active),
            alpha: mix(0.34, mix(0.14 + 0.46 * voice.aiMix, 0.30, voice.bookedMix), voice.active),
            freq: 3.1,
            speed: 1.5,
            dir: 1,
          },
          {
            rgb: mintBlend(255, 244, 235),
            amp: 16 * mix(1, (0.45 + 0.92 * voice.callerMix) * calmDamp, voice.active),
            alpha: mix(0.34, mix(0.14 + 0.46 * voice.callerMix, 0.30, voice.bookedMix), voice.active),
            freq: 4.3,
            speed: 1.9,
            dir: -1,
          },
        ];
        for (const r of ribbonConfigs) {
          ctx.beginPath();
          for (let s = 0; s <= 90; s++) {
            const u = s / 90;
            const env = Math.pow(Math.sin(u * Math.PI), 1.3);
            const x = left + u * span;
            const distP = Math.abs(x - ptrX) / Math.max(180, span * 0.35);
            const hoverLift = Math.exp(-distP * distP) * pointer.active * (pointer.y - 0.5) * 32;
            const y =
              baseY +
              Math.sin(u * Math.PI * r.freq * freqBoost + timeSec * r.speed * r.dir) *
                r.amp *
                ampBoost *
                env *
                waveWeight +
              hoverLift * waveWeight;
            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `rgba(${r.rgb},${(r.alpha * waveWeight).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      // 132 deterministic dashes morphing smoothly between all 3 stages
      ctx.lineCap = 'butt';
      for (const pt of PARTICLES) {
        const u = ((pt.t + (isStatic ? 0 : timeSec * pt.speed * (0.4 + 0.6 * outWeight))) % 1 + 1) % 1;
        const x = left + u * span;

        // 1. Ledger lane Y
        const ledgerY = baseY + (pt.lane - 1) * 14;
        // 2. Dual voice wave Y
        const env = Math.pow(Math.sin(u * Math.PI), 1.2);
        const dir = pt.lane === 1 ? -1 : 1;
        const laneVoiceAmp =
          pt.lane === 1
            ? mix(1, (0.45 + 0.72 * voice.callerMix) * (1 - 0.52 * voice.bookedMix), voice.active)
            : mix(1, (0.45 + 0.72 * voice.aiMix) * (1 - 0.52 * voice.bookedMix), voice.active);
        const waveY =
          baseY +
          Math.sin(u * Math.PI * pt.freq * freqBoost + pt.phase + timeSec * 1.4 * dir) *
            (18 + pt.lane * 8) *
            ampBoost *
            laneVoiceAmp *
            env;
        // 3. Outcomes fan-out into 3 clean horizontal beams
        const fanSpread = 22 * smoothstep(0.1, 0.9, u);
        const outY = baseY + (pt.lane - 1) * fanSpread;

        let y = ledgerY * ledgerWeight + waveY * waveWeight + outY * outWeight;

        // Gentle pointer vertical acoustic deflection
        const dx = x - ptrX;
        const distSq = dx * dx;
        const inf = Math.exp(-distSq / (180 * 180)) * pointer.active;
        y += inf * (pt.lane - 1) * -18 + inf * (pointer.y - 0.5) * 20;

        // Color progression: cool ivory ledger -> warm ember dual wave -> calm mint/ivory/ember outcomes
        const edgeFade = Math.sin(u * Math.PI);
        const alpha = pt.alpha * (0.28 + 0.72 * edgeFade);
        let stroke: string;
        if (outWeight > 0.5) {
          stroke =
            pt.lane === 0
              ? `rgba(142,245,188,${(alpha * 0.72).toFixed(3)})`
              : pt.lane === 1
                ? `rgba(255,244,235,${(alpha * 0.64).toFixed(3)})`
                : `rgba(255,157,118,${(alpha * 0.72).toFixed(3)})`;
        } else if (waveWeight > 0.3) {
          stroke =
            pt.lane === 1
              ? `rgba(${mintBlend(255, 244, 235)},${(alpha * mix(0.72, 0.38 + 0.48 * voice.callerMix, voice.active)).toFixed(3)})`
              : `rgba(${mintBlend(255, 157, 118)},${(alpha * mix(0.68, 0.38 + 0.48 * voice.aiMix, voice.active)).toFixed(3)})`;
        } else {
          stroke = `rgba(255,244,235,${(alpha * 0.38).toFixed(3)})`;
        }

        ctx.strokeStyle = stroke;
        ctx.lineWidth = waveWeight > 0.4 ? 1.25 : 1;
        const dashLen = pt.len * (0.75 + 0.45 * ledgerWeight + 0.25 * outWeight);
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
      drawFrame(performance.now());
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = parent.getBoundingClientRect();
      if (e.clientY < rect.top || e.clientY > rect.bottom) {
        pointer.targetActive = 0;
        return;
      }
      pointer.x = clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
      pointer.y = clamp01((e.clientY - rect.top) / Math.max(1, rect.height));
      pointer.targetActive = 1;
    };

    const onPointerLeave = () => {
      pointer.targetActive = 0;
    };

    const loop = (now: number) => {
      if (!inView || document.hidden || isStatic) {
        rafId = 0;
        return;
      }
      drawFrame(now);
      rafId = requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (isStatic || rafId || !inView || document.hidden) return;
      rafId = requestAnimationFrame(loop);
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        if (inView) {
          drawFrame(performance.now());
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0 }
    );
    io.observe(parent);

    const ro = new ResizeObserver(resize);
    ro.observe(parent);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    resize();

    return () => {
      stopLoop();
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [progress, staticProgress, voiceFocusRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 block h-full w-full"
    />
  );
};
