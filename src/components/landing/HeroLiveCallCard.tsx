import React, { useEffect, useState } from 'react';
import { Check, PhoneCall } from 'lucide-react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';

const CALL_SCENES = [
  {
    speaker: 'VaaniDial',
    text: 'Namaste Priya ji, aapne Parul University brochure ke liye enquire kiya tha — 2 minute baat kar sakte hain?',
    status: 'Listening',
  },
  {
    speaker: 'Priya',
    text: 'Haan ji, mujhe B.Tech CSE aur hostel fees ki details chahiye thi.',
    status: 'Transcribing',
  },
  {
    speaker: 'VaaniDial',
    text: 'Bilkul — fees ₹1.4L/yr hai aur counselling slot kal subah 11 baje free hai. Book kar doon?',
    status: 'Speaking',
  },
  {
    speaker: 'Priya',
    text: 'Ji haan, 11 baje confirm kar dijiye aur WhatsApp par location bhej dena.',
    status: 'Booked · Synced',
  },
];

const BAR_WEIGHTS = [0.35, 0.62, 0.9, 0.54, 1, 0.72, 0.45, 0.85, 0.58, 0.94, 0.4, 0.76, 0.52, 0.88, 0.42, 0.66, 0.34, 0.78];

/**
 * Tactile smoked-glass "Active Voice Call" artifact replacing the empty wireframe cube in the Hero.
 * Communicates VaaniDial's real-time Hindi/Hinglish calling value in under 1 second.
 */
export const HeroLiveCallCard: React.FC = () => {
  const prefersReduced = useReducedMotion();
  const [sceneIdx, setSceneIdx] = useState(0);
  const [seconds, setSeconds] = useState(18);

  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rotateY = useSpring(useTransform(mx, [-0.5, 0.5], [-6, 6]), { stiffness: 120, damping: 20 });
  const rotateX = useSpring(useTransform(my, [-0.5, 0.5], [5, -5]), { stiffness: 120, damping: 20 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      mx.set(e.clientX / Math.max(1, window.innerWidth) - 0.5);
      my.set(e.clientY / Math.max(1, window.innerHeight) - 0.5);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [mx, my]);

  useEffect(() => {
    const timer = setInterval(() => {
      setSeconds((s) => (s >= 59 ? 12 : s + 1));
    }, 1000);
    const sceneTimer = setInterval(() => {
      setSceneIdx((i) => (i + 1) % CALL_SCENES.length);
    }, 3400);
    return () => {
      clearInterval(timer);
      clearInterval(sceneTimer);
    };
  }, []);

  const scene = CALL_SCENES[sceneIdx];
  const isBooked = sceneIdx === CALL_SCENES.length - 1;

  return (
    <motion.div
      style={prefersReduced ? undefined : { rotateX, rotateY, transformPerspective: 1000 }}
      className="relative w-full max-w-[390px] rounded-2xl border border-white/14 bg-[#0D0A09]/78 p-5 sm:p-6 shadow-[0_32px_90px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl"
    >
      {/* Top call telemetry line */}
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-[#FF7B47]">
            <PhoneCall className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-white truncate">Priya Sharma</div>
            <div className="font-mono text-[11px] text-white/45 tabular-nums">+91 98204 ·····</div>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-mono text-[11px] text-white/80 tabular-nums">
            00:{String(seconds).padStart(2, '0')}
          </div>
          <div className="flex items-center justify-end gap-1.5 font-mono text-[10px] text-white/45">
            <span className="h-1.5 w-1.5 rounded-full bg-[#FF5A24] animate-pulse" />
            <span>{scene.status}</span>
          </div>
        </div>
      </div>

      {/* Live audio waveform */}
      <div
        aria-hidden="true"
        className="flex h-12 items-center justify-between gap-1 py-4"
      >
        {BAR_WEIGHTS.map((w, idx) => (
          <motion.span
            key={idx}
            className="w-[3px] rounded-full bg-gradient-to-t from-[#D94318]/40 via-[#FF7B47] to-[#FFD9C4]"
            initial={false}
            animate={
              prefersReduced
                ? { height: `${Math.round(w * 28)}px` }
                : {
                    height: [
                      `${Math.max(5, Math.round(w * 10))}px`,
                      `${Math.max(8, Math.round(w * 32))}px`,
                      `${Math.max(5, Math.round(w * 14))}px`,
                    ],
                  }
            }
            transition={{
              duration: 0.9 + (idx % 5) * 0.14,
              repeat: Infinity,
              ease: 'easeInOut',
              delay: idx * 0.04,
            }}
          />
        ))}
      </div>

      {/* Live Hinglish transcript line */}
      <div className="min-h-[82px] border-t border-white/[0.08] pt-4">
        <AnimatePresence mode="wait">
          <motion.div
            key={sceneIdx}
            initial={prefersReduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
            className="space-y-1.5"
          >
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.12em]">
              <span className={scene.speaker === 'VaaniDial' ? 'text-[#FF8C5A]' : 'text-white/55'}>
                {scene.speaker}
              </span>
              <span className="text-white/30">Hinglish</span>
            </div>
            <p className="text-[13px] leading-[1.52] text-white/86">{scene.text}</p>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Outcome confirmation bar */}
      <div className="mt-4 flex items-center justify-between border-t border-white/[0.08] pt-3.5 text-[11px]">
        <span className="text-white/45">Google Sheet · Row 14</span>
        <span
          className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
            isBooked ? 'text-[#4DD48A]' : 'text-white/60'
          }`}
        >
          {isBooked && <Check className="h-3 w-3" aria-hidden="true" />}
          {isBooked ? 'Slot confirmed · WhatsApp sent' : 'Syncing live outcome'}
        </span>
      </div>
    </motion.div>
  );
};
