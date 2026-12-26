import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
} from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';
import { MaskedLine } from './FlowMotion';
import {
  ComplianceSieveCanvas,
  DIAL_X_FRACTION,
  GATE_X_FRACTIONS,
  type SieveStateRef,
} from './ComplianceSieveCanvas';

interface GateDefinition {
  num: string;
  short: string;
  title: string;
  detail: string;
  tag: string;
  sample: string;
  outcome: string;
  tone: 'oxide' | 'bone';
}

const GATES: GateDefinition[] = [
  {
    num: '01',
    short: 'DND',
    title: 'DND opt-out protection',
    detail: 'Stops Do Not Disturb rows and spoken opt-outs on the server before dialing.',
    tag: 'Blocked · DND',
    sample: '+91 99201 ·····',
    outcome: 'Flag and spoken opt-out honored immediately',
    tone: 'oxide',
  },
  {
    num: '02',
    short: 'IST',
    title: '09:00–21:00 IST window',
    detail: 'Enforces permitted outbound hours against Asia/Kolkata clock time.',
    tag: 'Held · IST Window',
    sample: 'Queued · 22:14 IST',
    outcome: 'Next permitted slot opens 09:00 IST',
    tone: 'oxide',
  },
  {
    num: '03',
    short: 'Cap',
    title: 'Daily & concurrency caps',
    detail: 'Throttles simultaneous active channels to protect your verified Plivo line.',
    tag: 'Throttled · Cap',
    sample: 'Channel #11 burst',
    outcome: 'Waits calmly for an open line slot',
    tone: 'oxide',
  },
  {
    num: '04',
    short: '+91',
    title: 'Strict +91 verification',
    detail: 'Normalizes formatting and drops malformed or duplicate entries automatically.',
    tag: 'Rejected · +91',
    sample: '98-45-invalid',
    outcome: 'Malformed or duplicate entry filtered out',
    tone: 'oxide',
  },
];

const CLEARED_FRAME = {
  tag: 'Cleared to dial',
  sample: 'Rohan Mehta · +91 98112 ·····',
  outcome: 'Passed all four server checks · routed to Plivo',
  tone: 'bone' as const,
};

function getLiveIstWindow(): { clock: string; isOpen: boolean; note: string } {
  const now = new Date();
  const clockFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  const parts = clockFmt.split(':').map(Number);
  const hour = Number.isFinite(parts[0]) ? parts[0] : 12;
  const minute = Number.isFinite(parts[1]) ? parts[1] : 0;
  const mins = hour * 60 + minute;
  const isOpen = mins >= 9 * 60 && mins < 21 * 60;
  return {
    clock: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} IST`,
    isOpen,
    note: isOpen ? 'Window open · 09:00–21:00 IST' : 'Paused · reopens 09:00 IST',
  };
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
 * Scroll-driven & hover-probeable Server Sieve compliance stage.
 * Unified Obsidian · Smoked Bronze · Warm Bone Ivory palette (zero neon mint, zero AI slop),
 * strict `h-[100svh] max-h-[100svh] overflow-hidden` sticky container so nothing can ever
 * spill into or collide with the section below.
 */
export const ComplianceGateStage: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const prefersReduced = useReducedMotion();
  const isDesktop = useIsDesktop();
  const useStickyStage = isDesktop && !prefersReduced;

  const [scrollIdx, setScrollIdx] = useState<number>(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [istStatus, setIstStatus] = useState(() => getLiveIstWindow());

  const sieveRef = useRef<SieveStateRef>({ activeGate: 0, progress: 0 });

  useEffect(() => {
    const id = window.setInterval(() => setIstStatus(getLiveIstWindow()), 30_000);
    return () => window.clearInterval(id);
  }, []);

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

  useMotionValueEvent(p, 'change', (v) => {
    sieveRef.current.progress = v;
    if (!useStickyStage) return;
    const next = v < 0.2 ? 0 : v < 0.4 ? 1 : v < 0.6 ? 2 : v < 0.8 ? 3 : 4;
    setScrollIdx((prev) => (prev === next ? prev : next));
  });

  const activeIdx = hoverIdx !== null ? hoverIdx : scrollIdx;

  useEffect(() => {
    sieveRef.current.activeGate = activeIdx;
  }, [activeIdx]);

  const readout = useMemo(() => {
    if (activeIdx === 4) return CLEARED_FRAME;
    const g = GATES[activeIdx] ?? GATES[0];
    if (activeIdx === 1) {
      return {
        tag: istStatus.isOpen ? 'Window open' : g.tag,
        sample: `Now ${istStatus.clock}`,
        outcome: istStatus.isOpen
          ? 'Inside permitted 09:00–21:00 IST hours'
          : 'Outside window · auto-held until 09:00 IST',
        tone: istStatus.isOpen ? ('bone' as const) : ('oxide' as const),
      };
    }
    return {
      tag: g.tag,
      sample: g.sample,
      outcome: g.outcome,
      tone: g.tone,
    };
  }, [activeIdx, istStatus]);

  const jumpToGate = (targetIdx: number) => {
    const el = sectionRef.current;
    if (!el || !useStickyStage) {
      setHoverIdx(targetIdx);
      return;
    }
    const targetP = [0.1, 0.3, 0.5, 0.7, 0.92][targetIdx] ?? 0.5;
    const rect = el.getBoundingClientRect();
    const absTop = window.scrollY + rect.top;
    const travel = Math.max(1, el.offsetHeight - window.innerHeight);
    window.scrollTo({ top: absTop + travel * targetP, behavior: 'smooth' });
  };

  if (!useStickyStage) {
    return (
      <section
        id="compliance"
        ref={sectionRef}
        aria-labelledby="guard-heading"
        className="relative z-10 mx-auto max-w-[1200px] px-6 sm:px-10 lg:px-12 py-24 sm:py-32 space-y-12"
      >
        <div className="space-y-4">
          <h2
            id="guard-heading"
            className="font-display text-[34px] sm:text-[48px] font-medium tracking-[-0.036em] leading-[1.06] text-[#F5EFE8]"
          >
            Every call clears{' '}
            <span className="vd-editorial-italic text-[0.98em] text-[#DEC0A4]">four checks</span>{' '}
            first.
          </h2>
          <p className="max-w-[44ch] text-[15px] leading-[1.64] text-[#C8BEB3]/68">
            Safety lives on the server — not in prompt guidelines. Blocked rows drop out before Plivo ever rings.
          </p>
          <p className="vd-num text-[12px] tracking-[0.06em] text-[#C8BEB3]/58">
            {istStatus.clock} ·{' '}
            <span className={istStatus.isOpen ? 'text-[#F0E2D2]' : 'text-[#C2866C]'}>
              {istStatus.note}
            </span>
          </p>
        </div>

        <div className="relative h-[180px] w-full">
          <ComplianceSieveCanvas stateRef={sieveRef} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-8 border-t border-[#D8C9BA]/15 pt-8">
          {GATES.map((gate) => (
            <div key={gate.num} className="space-y-2">
              <div className="font-display text-[17px] font-medium text-[#F5EFE8]">
                <span className="vd-num mr-2.5 text-[12px] text-[#C9A07E]">{gate.num}</span>
                {gate.title}
              </div>
              <p className="text-[13.5px] leading-[1.58] text-[#C8BEB3]/60">{gate.detail}</p>
              <p className="vd-num text-[11px] tracking-[0.08em] uppercase text-[#C8BEB3]/42">{gate.tag}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      id="compliance"
      ref={sectionRef}
      aria-labelledby="guard-heading"
      className="relative z-10 h-[205vh] overflow-x-clip bg-[#050506]"
    >
      {/* Solid obsidian backing + strict 100svh flex layout prevents any bleed into #industries */}
      <div className="sticky top-0 flex h-[100svh] max-h-[100svh] w-full flex-col justify-between overflow-hidden bg-[#050506] px-6 sm:px-10 lg:px-12 pt-20 pb-10 lg:pt-24 lg:pb-12">
        <div className="mx-auto flex h-full min-h-0 w-full max-w-[1260px] flex-col justify-between gap-4">
          {/* Header band */}
          <div className="shrink-0 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-2.5 max-w-[600px]">
              <h2
                id="guard-heading"
                className="font-display text-[34px] sm:text-[44px] xl:text-[50px] font-medium tracking-[-0.038em] leading-[1.04] text-[#F5EFE8]"
              >
                <MaskedLine>Every call clears</MaskedLine>
                <MaskedLine delay={0.08}>
                  <span className="vd-editorial-italic text-[0.98em] text-[#DEC0A4]">four checks</span>{' '}
                  first.
                </MaskedLine>
              </h2>
              <p className="text-[14.5px] leading-[1.58] text-[#C8BEB3]/64 max-w-[46ch]">
                Safety lives on the server — not in prompt guidelines. Blocked rows peel out before Plivo ever rings.
              </p>
            </div>

            <div className="flex flex-col items-start lg:items-end gap-1 pb-0.5">
              <span className="vd-num text-[11.5px] tracking-[0.12em] uppercase text-[#C8BEB3]/46">
                Live India clock · {istStatus.clock}
              </span>
              <span
                className={`text-[13px] ${
                  istStatus.isOpen ? 'text-[#EFE1D2]' : 'text-[#C2866C]'
                }`}
              >
                {istStatus.note}
              </span>
            </div>
          </div>

          {/* Flexible centerpiece Pre-Flight Sieve (scales gracefully inside short viewports) */}
          <div className="relative flex min-h-0 flex-1 flex-col justify-center py-2">
            <div className="relative h-full min-h-[150px] max-h-[250px] w-full">
              <ComplianceSieveCanvas stateRef={sieveRef} />
            </div>

            {/* Aligned optical axis labels directly under the 4 thresholds + crest */}
            <div className="relative mt-1 h-6 w-full shrink-0">
              {GATE_X_FRACTIONS.map((fx, i) => {
                const gate = GATES[i];
                const isActive = activeIdx === i;
                return (
                  <button
                    key={gate.num}
                    type="button"
                    onMouseEnter={() => setHoverIdx(i)}
                    onMouseLeave={() => setHoverIdx(null)}
                    onFocus={() => setHoverIdx(i)}
                    onBlur={() => setHoverIdx(null)}
                    onClick={() => jumpToGate(i)}
                    style={{ left: `${fx * 100}%` }}
                    className={`absolute -translate-x-1/2 whitespace-nowrap vd-num text-[11px] tracking-[0.12em] uppercase transition-colors duration-300 cursor-pointer ${
                      isActive
                        ? 'text-[#E3BC9A]'
                        : activeIdx > i
                          ? 'text-[#F0E5D9]/68 hover:text-[#FAF5EE]'
                          : 'text-[#C8BEB3]/36 hover:text-[#F0E5D9]/72'
                    }`}
                  >
                    {gate.num} {gate.short}
                  </button>
                );
              })}
              <button
                type="button"
                onMouseEnter={() => setHoverIdx(4)}
                onMouseLeave={() => setHoverIdx(null)}
                onFocus={() => setHoverIdx(4)}
                onBlur={() => setHoverIdx(null)}
                onClick={() => jumpToGate(4)}
                style={{ left: `${DIAL_X_FRACTION * 100}%` }}
                className={`absolute -translate-x-1/2 whitespace-nowrap vd-num text-[11px] tracking-[0.12em] uppercase transition-colors duration-300 cursor-pointer ${
                  activeIdx === 4 ? 'text-[#FAF5EE]' : 'text-[#C8BEB3]/44 hover:text-[#FAF5EE]'
                }`}
              >
                Dial
              </button>
            </div>

            {/* Restrained editorial readout line */}
            <div className="mt-4 min-h-[34px] shrink-0 flex items-center justify-center">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${activeIdx}-${readout.tag}`}
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -5 }}
                  transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                  className="flex flex-wrap items-baseline justify-center gap-x-3.5 gap-y-1 text-center"
                >
                  <span
                    className={`vd-num text-[11px] tracking-[0.14em] uppercase ${
                      readout.tone === 'bone' ? 'text-[#F2E2D0]' : 'text-[#C58A6E]'
                    }`}
                  >
                    {readout.tag}
                  </span>
                  <span className="text-[14.5px] font-medium text-[#F5EFE8]">{readout.sample}</span>
                  <span className="text-[13px] text-[#C8BEB3]/54">— {readout.outcome}</span>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          {/* Open 4-column smoked-bronze hairline ledger */}
          <div
            className="shrink-0 grid grid-cols-4 gap-7 lg:gap-9 pt-1"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {GATES.map((gate, i) => {
              const isActive = activeIdx === i;
              const isCleared = activeIdx === 4;
              return (
                <button
                  key={gate.num}
                  type="button"
                  onMouseEnter={() => setHoverIdx(i)}
                  onFocus={() => setHoverIdx(i)}
                  onClick={() => jumpToGate(i)}
                  className="group relative text-left pt-4 transition-opacity duration-300 cursor-pointer focus:outline-none"
                >
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-0 h-px transition-all duration-300 ${
                      isActive
                        ? 'bg-gradient-to-r from-[#D5A37C] via-[#F2E2D2] to-transparent'
                        : isCleared
                          ? 'bg-[#E8D8C6]/50'
                          : 'bg-[#D8C9BA]/[0.12] group-hover:bg-[#D8C9BA]/[0.32]'
                    }`}
                  />
                  <div className="space-y-1.5">
                    <div
                      className={`flex items-baseline gap-2.5 transition-colors duration-300 ${
                        isActive || isCleared
                          ? 'text-[#F5EFE8]'
                          : 'text-[#C8BEB3]/46 group-hover:text-[#F0E6DB]/82'
                      }`}
                    >
                      <span
                        className={`vd-num text-[11px] ${
                          isActive
                            ? 'text-[#D9A782]'
                            : isCleared
                              ? 'text-[#E8D8C6]/82'
                              : 'text-[#C8BEB3]/32'
                        }`}
                      >
                        {gate.num}
                      </span>
                      <span className="font-display text-[14.5px] xl:text-[15.5px] font-medium tracking-[-0.015em] leading-[1.28]">
                        {gate.title}
                      </span>
                    </div>
                    <p
                      className={`text-[12.5px] leading-[1.52] transition-colors duration-300 ${
                        isActive || isCleared
                          ? 'text-[#C8BEB3]/68'
                          : 'text-[#C8BEB3]/34 group-hover:text-[#C8BEB3]/54'
                      }`}
                    >
                      {gate.detail}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
