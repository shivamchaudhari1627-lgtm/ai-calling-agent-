import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';

export type VoiceFocusState = {
  speaker: 'idle' | 'ai' | 'caller' | 'overlap' | 'booked';
  energy: number;
};

interface LiveCallStageProps {
  voiceFocusRef?: React.MutableRefObject<VoiceFocusState>;
  staticComplete?: boolean;
}

interface TimedWord {
  text: string;
  start: number;
  end: number;
  bargeCutoff?: boolean;
}

const CALL_DURATION = 15.0;
const PLAY_SPEED = 1.6;
const REST_HOLD = 1.8;

const T_AI_START = 2.6;
const T_OVERLAP_START = 10.6;
const T_OVERLAP_END = 11.2;
const T_BOOKED = 13.7;

const ANCHOR_AI = 3.0;
const ANCHOR_CALLER = 11.0;
const ANCHOR_BOOKED = 14.0;

const TICK_POSITIONS = [0, 3, 11, 14, 15] as const;

const AI_WORDS: TimedWord[] = [
  { text: '“Namaste', start: 2.6, end: 3.3 },
  { text: 'Rohan', start: 3.3, end: 3.9 },
  { text: 'ji,', start: 3.9, end: 4.45 },
  { text: 'kal', start: 4.45, end: 5.05 },
  { text: 'visit', start: 5.05, end: 5.8 },
  { text: 'confirm', start: 5.8, end: 6.7 },
  { text: 'karna', start: 6.7, end: 7.4 },
  { text: 'tha', start: 7.4, end: 7.95 },
  { text: '—', start: 7.95, end: 8.35 },
  { text: 'subah', start: 8.35, end: 9.25 },
  { text: 'ya', start: 9.25, end: 9.85, bargeCutoff: true },
  { text: 'shaam?”', start: 9.85, end: 10.6, bargeCutoff: true },
];

const CALLER_WORDS: TimedWord[] = [
  { text: '“Subah', start: 10.6, end: 10.95 },
  { text: '11', start: 10.95, end: 11.25 },
  { text: 'baje', start: 11.25, end: 11.6 },
  { text: 'sahi', start: 11.6, end: 11.95 },
  { text: 'hai,', start: 11.95, end: 12.25 },
  { text: 'address', start: 12.25, end: 12.65 },
  { text: 'WhatsApp', start: 12.65, end: 13.05 },
  { text: 'kar', start: 13.05, end: 13.3 },
  { text: 'dena.”', start: 13.3, end: 13.62 },
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function formatClock(seconds: number): string {
  const s = clamp(seconds, 0, CALL_DURATION);
  const whole = Math.floor(s);
  const tenths = Math.floor((s - whole) * 10 + 1e-6);
  return `00:${String(whole).padStart(2, '0')}.${tenths}`;
}

function getVoiceState(t: number): {
  speaker: VoiceFocusState['speaker'];
  energy: number;
  label: string;
  color: string;
} {
  if (t < T_AI_START) {
    return { speaker: 'idle', energy: 0.25, label: 'Connected', color: 'rgba(255,255,255,0.48)' };
  }
  if (t < T_OVERLAP_START) {
    const wave = 0.72 + 0.24 * Math.sin(t * 5.2);
    return { speaker: 'ai', energy: wave, label: 'VaaniDial', color: 'rgba(255,157,118,0.92)' };
  }
  if (t < T_OVERLAP_END) {
    return { speaker: 'overlap', energy: 0.98, label: 'Overlap', color: 'rgba(255,198,162,0.96)' };
  }
  if (t < T_BOOKED) {
    const wave = 0.68 + 0.22 * Math.sin(t * 5.8 + 1.1);
    return { speaker: 'caller', energy: wave, label: 'Rohan', color: 'rgba(255,244,235,0.90)' };
  }
  return { speaker: 'booked', energy: 0.36, label: 'Booked', color: 'rgba(142,245,188,0.96)' };
}

type HoverTarget = null | 'ai' | 'caller' | 'booked';

const WORD_TRANSITION = 'opacity 160ms ease, color 140ms ease, text-shadow 180ms ease';

/**
 * Dual-Track Tape Caption Stage for `#system` Stage II (`Live AI Call`).
 * All per-frame clock, word-luminance, playhead, and `voiceFocusRef` updates happen
 * imperatively inside `rAF` with zero React re-renders per frame.
 */
export const LiveCallStage: React.FC<LiveCallStageProps> = ({
  voiceFocusRef,
  staticComplete = false,
}) => {
  const prefersReduced = useReducedMotion();
  const isStatic = staticComplete || Boolean(prefersReduced);

  const aiWordRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const callerWordRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const aiTrackRef = useRef<HTMLDivElement | null>(null);
  const callerTrackRef = useRef<HTMLDivElement | null>(null);
  const aiRuleRef = useRef<HTMLSpanElement | null>(null);
  const callerRuleRef = useRef<HTMLSpanElement | null>(null);
  const bookedRowRef = useRef<HTMLDivElement | null>(null);
  const bookedLabelRef = useRef<HTMLSpanElement | null>(null);
  const bookedTextRef = useRef<HTMLSpanElement | null>(null);
  const clockRef = useRef<HTMLSpanElement | null>(null);
  const stateRef = useRef<HTMLSpanElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const playheadRef = useRef<HTMLSpanElement | null>(null);

  const controllerRef = useRef<{
    replay: () => void;
    setHover: (target: HoverTarget) => void;
    clearHover: () => void;
    scrubTo: (t: number, active: boolean) => void;
  } | null>(null);

  useEffect(() => {
    let t = isStatic ? CALL_DURATION : 0;
    let holdRemaining = 0;
    let lastNow = 0;
    let rafId = 0;
    let resumeTimer: number | null = null;
    let paused = false;
    let dragging = false;
    let hoverTarget: HoverTarget = null;
    let lastStateLabel = '';
    let lastClockText = '';

    const setWordList = (
      refs: Array<HTMLSpanElement | null>,
      words: TimedWord[],
      time: number,
      track: 'ai' | 'caller',
      forceFull: boolean
    ) => {
      for (let i = 0; i < words.length; i++) {
        const el = refs[i];
        if (!el) continue;
        const w = words[i];

        if (forceFull) {
          el.style.opacity = w.bargeCutoff ? '0.62' : '0.96';
          el.style.color = track === 'ai' ? '#FFF4EB' : '#FFFFFF';
          el.style.textShadow = 'none';
          continue;
        }

        if (track === 'ai' && w.bargeCutoff && time >= T_OVERLAP_START) {
          el.style.opacity = '0.36';
          el.style.color = '#FFF4EB';
          el.style.textShadow = 'none';
          continue;
        }

        if (time < w.start) {
          el.style.opacity = '0.20';
          el.style.color = '#FFF4EB';
          el.style.textShadow = 'none';
        } else if (time < w.end) {
          if (track === 'ai') {
            el.style.opacity = '1';
            el.style.color = '#FF9D76';
            el.style.textShadow = '0 0 18px rgba(255,107,53,0.34)';
          } else {
            el.style.opacity = '1';
            el.style.color = '#FFFFFF';
            el.style.textShadow = '0 0 16px rgba(255,244,235,0.22)';
          }
        } else {
          el.style.opacity = '0.88';
          el.style.color = '#FFF4EB';
          el.style.textShadow = 'none';
        }
      }
    };

    const applyFrame = (time: number, activeHover: HoverTarget) => {
      const clamped = clamp(time, 0, CALL_DURATION);
      const frac = clamped / CALL_DURATION;
      const vs = getVoiceState(clamped);

      const clockText = `${formatClock(clamped)} / 00:15.0`;
      if (clockRef.current && clockText !== lastClockText) {
        clockRef.current.textContent = clockText;
        lastClockText = clockText;
      }

      if (stateRef.current && vs.label !== lastStateLabel) {
        stateRef.current.textContent = vs.label;
        stateRef.current.style.color = vs.color;
        lastStateLabel = vs.label;
      }

      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${frac.toFixed(4)})`;
      }
      if (playheadRef.current) {
        playheadRef.current.style.left = `${(frac * 100).toFixed(3)}%`;
      }
      if (railRef.current) {
        railRef.current.setAttribute('aria-valuenow', clamped.toFixed(1));
      }

      const aiHot =
        activeHover === 'ai' || (!activeHover && (vs.speaker === 'ai' || vs.speaker === 'overlap'));
      const callerHot =
        activeHover === 'caller' ||
        (!activeHover && (vs.speaker === 'caller' || vs.speaker === 'overlap'));
      const bookedHot =
        activeHover === 'booked' || (!activeHover && clamped >= T_BOOKED);

      if (aiTrackRef.current) {
        aiTrackRef.current.style.opacity =
          activeHover && activeHover !== 'ai' ? '0.24' : '1';
      }
      if (callerTrackRef.current) {
        callerTrackRef.current.style.opacity =
          activeHover && activeHover !== 'caller' ? '0.24' : '1';
      }
      if (bookedRowRef.current) {
        bookedRowRef.current.style.opacity =
          activeHover && activeHover !== 'booked' ? '0.24' : '1';
      }

      if (aiRuleRef.current) {
        aiRuleRef.current.style.backgroundColor = aiHot
          ? 'rgba(255,157,118,0.80)'
          : 'rgba(255,255,255,0.08)';
      }
      if (callerRuleRef.current) {
        callerRuleRef.current.style.backgroundColor = callerHot
          ? 'rgba(255,244,235,0.70)'
          : 'rgba(255,255,255,0.08)';
      }

      if (bookedLabelRef.current) {
        bookedLabelRef.current.style.color = bookedHot
          ? '#8EF5BC'
          : 'rgba(255,255,255,0.34)';
      }
      if (bookedTextRef.current) {
        bookedTextRef.current.style.color = bookedHot
          ? 'rgba(142,245,188,0.92)'
          : 'rgba(255,255,255,0.34)';
      }

      setWordList(aiWordRefs.current, AI_WORDS, clamped, 'ai', activeHover === 'ai');
      setWordList(
        callerWordRefs.current,
        CALLER_WORDS,
        clamped,
        'caller',
        activeHover === 'caller'
      );

      if (voiceFocusRef) {
        if (activeHover === 'ai') {
          voiceFocusRef.current = { speaker: 'ai', energy: 0.92 };
        } else if (activeHover === 'caller') {
          voiceFocusRef.current = { speaker: 'caller', energy: 0.88 };
        } else if (activeHover === 'booked') {
          voiceFocusRef.current = { speaker: 'booked', energy: 0.38 };
        } else {
          voiceFocusRef.current = { speaker: vs.speaker, energy: vs.energy };
        }
      }
    };

    const clearResumeTimer = () => {
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
        resumeTimer = null;
      }
    };

    const tick = (now: number) => {
      if (isStatic || document.hidden) {
        rafId = 0;
        return;
      }

      if (lastNow === 0) lastNow = now;
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) * 0.001));
      lastNow = now;

      if (!paused && !dragging && !hoverTarget) {
        if (holdRemaining > 0) {
          holdRemaining -= dt;
          if (holdRemaining <= 0) {
            holdRemaining = 0;
            t = 0;
          }
        } else {
          t += dt * PLAY_SPEED;
          if (t >= CALL_DURATION) {
            t = CALL_DURATION;
            holdRemaining = REST_HOLD;
          }
        }
        applyFrame(t, null);
      }

      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (isStatic || rafId || document.hidden) return;
      lastNow = 0;
      rafId = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    controllerRef.current = {
      replay: () => {
        clearResumeTimer();
        hoverTarget = null;
        dragging = false;
        paused = false;
        holdRemaining = 0;
        t = 0;
        applyFrame(0, null);
        if (!isStatic) startLoop();
      },
      setHover: (target: HoverTarget) => {
        clearResumeTimer();
        hoverTarget = target;
        paused = true;
        holdRemaining = 0;
        if (target === 'ai') t = ANCHOR_AI;
        else if (target === 'caller') t = ANCHOR_CALLER;
        else if (target === 'booked') t = ANCHOR_BOOKED;
        applyFrame(t, target);
      },
      clearHover: () => {
        clearResumeTimer();
        resumeTimer = window.setTimeout(() => {
          resumeTimer = null;
          hoverTarget = null;
          if (!dragging) {
            paused = false;
            lastNow = 0;
          }
          if (isStatic) {
            t = CALL_DURATION;
            applyFrame(CALL_DURATION, null);
          } else {
            applyFrame(t, null);
          }
        }, 350);
      },
      scrubTo: (nextT: number, active: boolean) => {
        clearResumeTimer();
        hoverTarget = null;
        dragging = active;
        paused = active;
        holdRemaining = 0;
        t = clamp(nextT, 0, CALL_DURATION);
        applyFrame(t, null);
        if (!active && !isStatic) {
          lastNow = 0;
          startLoop();
        }
      },
    };

    applyFrame(t, null);
    if (!isStatic) {
      document.addEventListener('visibilitychange', onVisibility);
      startLoop();
    }

    return () => {
      controllerRef.current = null;
      clearResumeTimer();
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
      if (voiceFocusRef) {
        voiceFocusRef.current = { speaker: 'idle', energy: 0 };
      }
    };
  }, [isStatic, voiceFocusRef]);

  const timeFromPointer = (clientX: number): number => {
    const el = railRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const frac = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return frac * CALL_DURATION;
  };

  const handleRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    controllerRef.current?.scrubTo(timeFromPointer(e.clientX), true);
  };

  const handleRailPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    controllerRef.current?.scrubTo(timeFromPointer(e.clientX), true);
  };

  const handleRailPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    controllerRef.current?.scrubTo(timeFromPointer(e.clientX), false);
  };

  const handleRailKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const current = Number(railRef.current?.getAttribute('aria-valuenow') ?? 0);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      controllerRef.current?.scrubTo(current + 0.5, false);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      controllerRef.current?.scrubTo(current - 0.5, false);
    }
  };

  return (
    <div className="w-full max-w-[980px] mx-auto py-1 flex flex-col gap-6 sm:gap-7">
      {/* 1. Instrument Meta Strip */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-[13px] font-medium text-white/80">Row 12 · Rohan Mehta</span>
          <span className="vd-num text-[11px] text-white/38">+91 98112 ·····</span>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <span ref={clockRef} className="vd-num text-[11px] text-white/50">
            00:00.0 / 00:15.0
          </span>
          <span
            ref={stateRef}
            className="vd-num text-[11px] uppercase min-w-[74px] text-right transition-colors duration-200"
            style={{ color: 'rgba(255,255,255,0.48)' }}
          >
            Connected
          </span>
          <button
            type="button"
            onClick={() => controllerRef.current?.replay()}
            className="text-[11px] uppercase vd-num text-white/45 hover:text-white transition-colors cursor-pointer"
          >
            Replay
          </button>
        </div>
      </div>

      {/* 2. Asymmetric Stereo Caption Field */}
      <div className="flex flex-col gap-5 sm:gap-6">
        {/* Track 1 — VaaniDial (TX) */}
        <div
          ref={aiTrackRef}
          onMouseEnter={() => controllerRef.current?.setHover('ai')}
          onMouseLeave={() => controllerRef.current?.clearHover()}
          className="grid grid-cols-1 md:grid-cols-12 transition-opacity duration-200 cursor-default"
        >
          <div className="relative md:col-span-9 pl-5">
            <span
              ref={aiRuleRef}
              aria-hidden="true"
              className="absolute left-0 top-1 bottom-1 w-[1.5px] transition-colors duration-200"
              style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}
            />
            <div className="vd-num text-[10.5px] uppercase text-[#FF9D76]/85 mb-1.5">
              VaaniDial · 00:03
            </div>
            <p className="text-[18.5px] sm:text-[21px] font-normal tracking-[-0.022em] leading-[1.32] text-[#FFF4EB]">
              {AI_WORDS.map((word, i) => (
                <React.Fragment key={`ai-${i}`}>
                  <span
                    ref={(el) => {
                      aiWordRefs.current[i] = el;
                    }}
                    style={{
                      opacity: isStatic ? (word.bargeCutoff ? 0.36 : 0.88) : 0.2,
                      color: '#FFF4EB',
                      transition: WORD_TRANSITION,
                    }}
                  >
                    {word.text}
                  </span>
                  {i < AI_WORDS.length - 1 ? ' ' : null}
                </React.Fragment>
              ))}
            </p>
          </div>
        </div>

        {/* Track 2 — Rohan (RX) */}
        <div
          ref={callerTrackRef}
          onMouseEnter={() => controllerRef.current?.setHover('caller')}
          onMouseLeave={() => controllerRef.current?.clearHover()}
          className="grid grid-cols-1 md:grid-cols-12 transition-opacity duration-200 cursor-default"
        >
          <div className="relative md:col-start-4 md:col-span-9 pl-5">
            <span
              ref={callerRuleRef}
              aria-hidden="true"
              className="absolute left-0 top-1 bottom-1 w-[1.5px] transition-colors duration-200"
              style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}
            />
            <div className="vd-num text-[10.5px] uppercase text-[#FFF4EB]/55 mb-1.5">
              Rohan · 00:11
            </div>
            <p className="text-[18.5px] sm:text-[21px] font-normal tracking-[-0.022em] leading-[1.32] text-[#FFF4EB]">
              {CALLER_WORDS.map((word, i) => (
                <React.Fragment key={`caller-${i}`}>
                  <span
                    ref={(el) => {
                      callerWordRefs.current[i] = el;
                    }}
                    style={{
                      opacity: isStatic ? 0.88 : 0.2,
                      color: '#FFF4EB',
                      transition: WORD_TRANSITION,
                    }}
                  >
                    {word.text}
                  </span>
                  {i < CALLER_WORDS.length - 1 ? ' ' : null}
                </React.Fragment>
              ))}
            </p>
          </div>
        </div>
      </div>

      {/* 3. Scrubbable Horizontal Transport Rail + Resolution Hairline */}
      <div className="flex flex-col gap-2.5 pt-1">
        <div>
          <div
            ref={railRef}
            role="slider"
            tabIndex={0}
            aria-label="Call timeline"
            aria-valuemin={0}
            aria-valuemax={CALL_DURATION}
            aria-valuenow={isStatic ? CALL_DURATION : 0}
            onPointerDown={handleRailPointerDown}
            onPointerMove={handleRailPointerMove}
            onPointerUp={handleRailPointerUp}
            onPointerCancel={handleRailPointerUp}
            onKeyDown={handleRailKeyDown}
            className="h-6 flex items-center cursor-ew-resize relative select-none touch-none focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
          >
            {/* Base 1px rail */}
            <span
              aria-hidden="true"
              className="w-full h-px bg-white/[0.10] relative block"
            >
              {/* Active gradient fill */}
              <span
                ref={fillRef}
                className="absolute inset-0 origin-left bg-gradient-to-r from-[#FF6B35] via-[#FFF4EB] to-[#8EF5BC]"
                style={{ transform: `scaleX(${isStatic ? 1 : 0})` }}
              />
            </span>

            {/* 4%-wide overlap indicator band (10.6 -> 11.2) */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-[3px] bg-[#FF9D76]/32"
              style={{
                left: `${(T_OVERLAP_START / CALL_DURATION) * 100}%`,
                width: `${((T_OVERLAP_END - T_OVERLAP_START) / CALL_DURATION) * 100}%`,
              }}
            />

            {/* Crisp 4px vertical hairline ticks */}
            {TICK_POSITIONS.map((sec) => (
              <span
                key={sec}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-px h-[4px] bg-white/32"
                style={{ left: `${(sec / CALL_DURATION) * 100}%` }}
              />
            ))}

            {/* Crisp 2px × 10px vertical playhead notch */}
            <span
              ref={playheadRef}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -ml-[1px] w-[2px] h-[10px] bg-[#FFF4EB]"
              style={{
                left: isStatic ? '100%' : '0%',
                boxShadow: '0 0 8px rgba(255,244,235,0.42)',
              }}
            />
          </div>

          {/* Quiet tick label row */}
          <div className="relative h-3.5 vd-num text-[10px] text-white/34" aria-hidden="true">
            <span className="absolute left-0 top-0">00:00</span>
            <span
              className="absolute top-0 -translate-x-1/2"
              style={{ left: `${(3 / CALL_DURATION) * 100}%` }}
            >
              00:03
            </span>
            <span
              className="absolute top-0 -translate-x-1/2"
              style={{ left: `${(11 / CALL_DURATION) * 100}%` }}
            >
              00:11
            </span>
            <span className="absolute right-0 top-0">00:15</span>
          </div>
        </div>

        {/* Resolution hairline */}
        <div
          ref={bookedRowRef}
          onMouseEnter={() => controllerRef.current?.setHover('booked')}
          onMouseLeave={() => controllerRef.current?.clearHover()}
          className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 pt-2 border-t border-white/[0.08] transition-opacity duration-200 cursor-default"
        >
          <span
            ref={bookedLabelRef}
            className="vd-num text-[11px] uppercase transition-colors duration-250"
            style={{ color: isStatic ? '#8EF5BC' : 'rgba(255,255,255,0.34)' }}
          >
            Booked · 00:14
          </span>
          <span
            ref={bookedTextRef}
            className="text-[13.5px] transition-colors duration-250"
            style={{ color: isStatic ? 'rgba(142,245,188,0.92)' : 'rgba(255,255,255,0.34)' }}
          >
            Sat 11:00 AM locked — WhatsApp &amp; email dispatched.
          </span>
        </div>
      </div>
    </div>
  );
};
