import React, { useEffect, useRef, useState } from 'react';
import { CalendarCheck, FileSpreadsheet, Mail, MessageCircle, PhoneCall } from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';
import { CursiveDraw } from './FlowMotion';
import { SystemFlowCanvas } from './SystemFlowCanvas';
import { LiveCallStage, type VoiceFocusState } from './LiveCallStage';

const STAGES = [
  { id: 'sheet', numeral: 'I', label: 'Google Sheet', note: 'Live OAuth sync', targetP: 0.14, icon: FileSpreadsheet },
  { id: 'voice', numeral: 'II', label: 'Live AI Call', note: 'Plivo + Gemini voice', targetP: 0.50, icon: PhoneCall },
  { id: 'outcomes', numeral: 'III', label: 'Outcomes', note: 'Bookings & follow-ups', targetP: 0.88, icon: CalendarCheck },
] as const;

const SHEET_ROWS = [
  { row: '12', lead: 'Rohan Mehta', phone: '+91 98112 ·····', status: 'Completed', tone: 'mint' as const, outcome: '91 · Hot — Campus visit Sat 11 AM' },
  { row: '13', lead: 'Ananya Nair', phone: '+91 98450 ·····', status: 'Calling', tone: 'ember' as const, outcome: 'Live Hinglish call (00:34)' },
  { row: '14', lead: 'Karan Verma', phone: '+91 99201 ·····', status: 'Skipped', tone: 'muted' as const, outcome: 'Auto-blocked by DND flag' },
] as const;

const OUTCOMES = [
  { icon: CalendarCheck, title: 'Booking captured', detail: 'Confirmed slots sync straight to Customer Bookings with timestamp.', tone: 'mint' as const },
  { icon: MessageCircle, title: 'WhatsApp dispatched', detail: 'Call summary, map link, and brochure sent automatically post-call.', tone: 'white' as const },
  { icon: Mail, title: 'Email follow-up', detail: 'Formatted HTML confirmation delivered via your team SMTP sender.', tone: 'ember' as const },
] as const;

const STAGE_META = [
  { left: 'Stage I · Source', right: 'Row 12 detected' },
  { left: 'Stage II · Conversation', right: 'Full-duplex audio' },
  { left: 'Stage III · Resolution', right: 'Synced automatically' },
] as const;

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
 * Scroll + hover/click interactive `#system` stage adapted from the Cooling Wire framework:
 *   - High-DPI `SystemFlowCanvas` morphs ledger lines -> dual voice waveform -> 3 resolved beams
 *   - Scroll advances smoothly I -> II -> III; clicking any stage jumps directly to that frame
 *   - Hover-interactive spreadsheet rows, alternating center-spine call transcript, open outcomes
 *   - Tabular lining Plus Jakarta Sans numerals (zero overused developer monospace!)
 */
export const SystemFlowShowcase: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);
  const metaRef = useRef<HTMLSpanElement | null>(null);
  const voiceFocusRef = useRef<VoiceFocusState>({ speaker: 'idle', energy: 0 });

  const [idx, setIdx] = useState(0);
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

  const barScale = useTransform(p, [0, 1], [0.06, 1]);

  useMotionValueEvent(p, 'change', (v) => {
    if (!useStickyStage) return;
    const next = v < 0.34 ? 0 : v < 0.67 ? 1 : 2;
    setIdx((prev) => (prev === next ? prev : next));
    const meta = STAGE_META[next];
    if (labelRef.current) labelRef.current.textContent = meta.left;
    if (metaRef.current) metaRef.current.textContent = meta.right;
  });

  const jumpToStage = (targetP: number) => {
    const el = sectionRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const absTop = window.scrollY + rect.top;
    const travel = Math.max(1, el.offsetHeight - window.innerHeight);
    window.scrollTo({ top: absTop + travel * targetP, behavior: 'smooth' });
  };

  // Clean non-sticky vertical composition on mobile / reduced-motion
  if (!useStickyStage) {
    return (
      <section
        id="system"
        ref={sectionRef}
        aria-labelledby="system-heading"
        className="relative z-10 mx-auto max-w-[1200px] px-6 sm:px-10 lg:px-12 py-24 sm:py-32 space-y-16"
      >
        <div className="space-y-4">
          <h2 id="system-heading" className="font-display text-[36px] sm:text-[50px] font-medium tracking-[-0.036em] leading-[1.06] text-white">
            One <CursiveDraw className="text-[0.96em]">continuous</CursiveDraw> flow.
          </h2>
          <p className="max-w-[40ch] text-[14.5px] text-white/55">
            Follow a single spreadsheet row to a booked conversation.
          </p>
        </div>

        {/* I. Sheet */}
        <div className="space-y-4 overflow-x-auto">
          <div className="vd-num text-[11px] uppercase text-[#FF9D76]">I · Google Sheet</div>
          <table className="w-full min-w-[540px] text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-white/[0.1] text-[11px] uppercase tracking-[0.12em] text-white/38">
                <th className="pb-3 font-medium">Row</th>
                <th className="pb-3 font-medium">Lead</th>
                <th className="pb-3 font-medium">Phone</th>
                <th className="pb-3 font-medium">Status</th>
                <th className="pb-3 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.07]">
              {SHEET_ROWS.map((r) => (
                <tr key={r.row}>
                  <td className="vd-num py-3.5 text-[12px] text-white/42">{r.row}</td>
                  <td className="py-3.5 font-medium text-white">{r.lead}</td>
                  <td className="vd-num py-3.5 text-[12.5px] text-white/55">{r.phone}</td>
                  <td className={`py-3.5 text-[12px] font-medium ${r.tone === 'mint' ? 'text-[#8EF5BC]' : r.tone === 'ember' ? 'text-[#FF9D76]' : 'text-white/40'}`}>
                    {r.status}
                  </td>
                  <td className="py-3.5 text-white/65">{r.outcome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* II. Call */}
        <div className="space-y-5 border-t border-white/[0.1] pt-10">
          <div className="vd-num text-[11px] uppercase text-[#FF9D76]">II · Live AI Call</div>
          <LiveCallStage staticComplete={Boolean(prefersReduced)} />
        </div>

        {/* III. Outcomes */}
        <div className="space-y-6 border-t border-white/[0.1] pt-10">
          <div className="vd-num text-[11px] uppercase text-[#8EF5BC]">III · Outcomes</div>
          <div className="grid grid-cols-1 gap-8">
            {OUTCOMES.map((o) => {
              const Icon = o.icon;
              return (
                <div key={o.title} className="space-y-2 border-l border-white/[0.14] pl-5">
                  <Icon className="h-[18px] w-[18px] text-[#FF9D76]" strokeWidth={1.6} aria-hidden="true" />
                  <div className="text-[16px] font-medium text-white">{o.title}</div>
                  <p className="text-[13.5px] text-white/55">{o.detail}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative h-[160px] w-full overflow-hidden">
          <SystemFlowCanvas progress={p} staticProgress={0.5} />
        </div>
      </section>
    );
  }

  const activeStage = STAGES[idx];

  return (
    <section
      id="system"
      ref={sectionRef}
      aria-labelledby="system-heading"
      className="relative z-10 md:h-[265vh]"
    >
      <div className="md:sticky md:top-0 md:h-[100svh] w-full overflow-x-clip flex flex-col justify-between py-12 sm:py-16 md:pt-20 md:pb-8">
        {/* Pointer-reactive morphing flow canvas (Ledger -> Dual Voice Wave -> 3 Outcome Beams) */}
        <SystemFlowCanvas progress={p} voiceFocusRef={voiceFocusRef} />

        {/* Top calibration readout bar (0 React re-renders per frame) */}
        <div className="relative z-10 mx-auto flex w-full max-w-[1200px] items-baseline justify-between px-6 sm:px-10 lg:px-12">
          <span ref={labelRef} className="vd-num text-[11px] uppercase text-white/44">
            Stage I · Source
          </span>
          <span ref={metaRef} className="vd-num text-[11.5px] uppercase text-white/48">
            Row 12 detected
          </span>
        </div>

        {/* Center stage */}
        <div className="relative z-10 mx-auto flex w-full max-w-[1200px] flex-1 flex-col justify-center gap-10 pb-20 px-6 sm:px-10 lg:px-12">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <h2
              id="system-heading"
              className="font-display text-[36px] sm:text-[52px] font-medium tracking-[-0.038em] leading-[1.06] text-white"
            >
              One <CursiveDraw className="text-[0.96em]">continuous</CursiveDraw> flow.
            </h2>
            <p className="max-w-[34ch] text-[13.5px] leading-[1.55] text-white/48">
              Scroll to follow a single row — or click any stage to jump straight in.
            </p>
          </div>

          {/* Interactive 3-stage hairline selector (scroll-synced + clickable!) */}
          <div className="relative">
            <div className="grid grid-cols-3 border-b border-white/[0.12]">
              {STAGES.map((item, i) => {
                const Icon = item.icon;
                const active = i === idx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => jumpToStage(item.targetP)}
                    className="group relative flex items-center gap-3.5 py-4 px-2 text-left transition-colors"
                  >
                    <Icon
                      className={`h-[17px] w-[17px] shrink-0 transition-colors duration-300 ${
                        active ? 'text-[#FF9D76]' : 'text-white/28 group-hover:text-white/65'
                      }`}
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2.5">
                        <span className={`vd-num text-[11px] transition-colors ${active ? 'text-[#FFB48C]' : 'text-white/35 group-hover:text-white/60'}`}>
                          {item.numeral}
                        </span>
                        <span className={`text-[15.5px] font-medium transition-colors duration-300 ${active ? 'text-white' : 'text-white/42 group-hover:text-white/80'}`}>
                          {item.label}
                        </span>
                      </div>
                      <div className="text-[12.5px] text-white/38 truncate">{item.note}</div>
                    </div>
                  </button>
                );
              })}
            </div>
            <motion.div
              aria-hidden="true"
              style={{ scaleX: barScale }}
              className="absolute bottom-0 left-0 right-0 h-[1.5px] origin-left bg-gradient-to-r from-[#FF4D1C] via-[#FFB48C] to-[#8EF5BC]"
            />
          </div>

          {/* Animated stage body */}
          <div className="min-h-[256px] flex items-center">
            <AnimatePresence mode="wait">
              {activeStage.id === 'sheet' && (
                <motion.div
                  key="stage-sheet"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -14 }}
                  transition={{ duration: 0.32, ease: EDITORIAL_EASE }}
                  className="w-full overflow-x-auto"
                >
                  <table className="w-full min-w-[600px] text-left text-[14.5px]">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[11px] uppercase tracking-[0.14em] text-white/36">
                        <th className="pb-3.5 font-medium">Row</th>
                        <th className="pb-3.5 font-medium">Lead</th>
                        <th className="pb-3.5 font-medium">Phone</th>
                        <th className="pb-3.5 font-medium">Status</th>
                        <th className="pb-3.5 font-medium">Outcome</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {SHEET_ROWS.map((r) => (
                        <tr
                          key={r.row}
                          className="group transition-colors duration-200 hover:bg-white/[0.03]"
                        >
                          <td className="vd-num py-4.5 pl-2 text-[13px] text-white/40 group-hover:text-white/80 transition-colors">
                            {r.row}
                          </td>
                          <td className="py-4.5 font-medium text-white transition-transform duration-200 group-hover:translate-x-1">
                            {r.lead}
                          </td>
                          <td className="vd-num py-4.5 text-[13px] text-white/54">{r.phone}</td>
                          <td
                            className={`py-4.5 text-[12.5px] font-medium ${
                              r.tone === 'mint'
                                ? 'text-[#8EF5BC]'
                                : r.tone === 'ember'
                                  ? 'text-[#FF9D76]'
                                  : 'text-white/38'
                            }`}
                          >
                            {r.status}
                          </td>
                          <td className="py-4.5 pr-2 text-white/66 group-hover:text-white/90 transition-colors">
                            {r.outcome}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </motion.div>
              )}

              {activeStage.id === 'voice' && (
                <motion.div
                  key="stage-voice"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
                  className="w-full"
                >
                  <LiveCallStage voiceFocusRef={voiceFocusRef} />
                </motion.div>
              )}

              {activeStage.id === 'outcomes' && (
                <motion.div
                  key="stage-outcomes"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
                  className="grid w-full grid-cols-3 gap-10"
                >
                  {OUTCOMES.map((o, i) => {
                    const Icon = o.icon;
                    return (
                      <motion.div
                        key={o.title}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.42, delay: i * 0.08, ease: EDITORIAL_EASE }}
                        className="group space-y-3 border-l border-white/[0.14] pl-6 transition-colors duration-250 hover:border-[#FF9D76]/75"
                      >
                        <Icon
                          className={`h-[19px] w-[19px] transition-transform duration-250 group-hover:-translate-y-0.5 ${
                            o.tone === 'mint'
                              ? 'text-[#8EF5BC]'
                              : o.tone === 'ember'
                                ? 'text-[#FF9D76]'
                                : 'text-white/85'
                          }`}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <div className="text-[17px] font-medium text-white">{o.title}</div>
                        <p className="text-[14px] leading-[1.6] text-white/55 group-hover:text-white/78 transition-colors">
                          {o.detail}
                        </p>
                      </motion.div>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Bottom calm micro-labels matching canvas wave */}
        <div className="relative z-10 mx-auto flex w-full max-w-[1200px] items-center justify-between px-6 sm:px-10 lg:px-12 vd-num text-[10.5px] uppercase text-white/36">
          <span className={idx === 0 ? 'text-[#FFAA82]' : ''}>Row in</span>
          <span className={idx === 1 ? 'text-[#FFAA82]' : ''}>Live voice</span>
          <span className={idx === 2 ? 'text-[#8EF5BC]' : ''}>Closed &amp; synced</span>
        </div>
      </div>
    </section>
  );
};
