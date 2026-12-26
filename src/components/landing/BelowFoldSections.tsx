import React, { useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
} from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';
import {
  CursiveDraw,
  FlowTransitionRule,
  MaskedLine,
  ScrollVelocityTicker,
} from './FlowMotion';
import { VocalHorizon } from './VoiceSculptures';
import { ProblemShowcase } from './ProblemShowcase';
import { SystemFlowShowcase } from './SystemFlowShowcase';
import { ComplianceGateStage } from './ComplianceGateStage';
import { IndustryAnthology } from './IndustryAnthology';
import { InteractiveProductDemo } from './InteractiveProductDemo';
import { CubeMark } from './IsometricCubes';

interface BelowFoldSectionsProps {
  isSignedIn: boolean;
  onAuthAction: () => void;
  onOpenDemoModal: () => void;
}

const EditorialReveal: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

const LANGUAGE_FRAMES: Array<{
  lang: 'Hindi' | 'English' | 'Hinglish';
  line: string;
  note: string;
}> = [
  {
    lang: 'Hindi',
    line: '“नमस्ते आरव जी, क्या हम कल सुबह 11 बजे आपका डेमो स्लॉट कन्फर्म कर दें?”',
    note: 'Natural Devanagari cadence with live barge-in',
  },
  {
    lang: 'English',
    line: '“Hi Aarav, thanks for reaching out — would tomorrow at 11 AM work for a quick walkthrough?”',
    note: 'Clear neutral voice with sub-second turn-taking',
  },
  {
    lang: 'Hinglish',
    line: '“Hi Aarav ji, brochure ke regarding call kiya tha — kal 11 baje slot confirm kar doon?”',
    note: 'Native code-switching without robotic pauses',
  },
];

const PROCESS_STEPS = [
  { num: '01', tag: 'Connect your Sheet', body: 'OAuth-link your existing spreadsheet. Columns, +91 numbers, and DND flags map automatically.' },
  { num: '02', tag: 'Tune the voice', body: 'Choose Hindi, English, or Hinglish presets, call scripts, and inbound booking flows.' },
  { num: '03', tag: 'Go live on Plivo', body: 'Run outbound campaigns and 24/7 inbound pickup over verified lines with full barge-in.' },
  { num: '04', tag: 'Close & sync', body: 'Scores, transcripts, bookings, and WhatsApp or email confirmations write straight back.' },
];

const CAPABILITIES = [
  { num: '01', title: 'Sheet-native synchronization', body: 'Reads live rows, guards calling locks, sanitizes formula injection, and writes outcomes directly back with zero CRM migration.' },
  { num: '02', title: 'Dual-mode Plivo telephony', body: 'One number runs outbound lead campaigns and answers 24/7 inbound reservation or order calls with playback-synced hang-ups.' },
  { num: '03', title: 'WhatsApp & email follow-ups', body: 'Dispatches call summaries, map links, brochures, and booking confirmations automatically over WhatsApp or your team SMTP sender.' },
  { num: '04', title: 'Server-enforced compliance', body: 'IST calling windows, daily and concurrent caps, strict Indian phone validation, and spoken DND opt-out detection.' },
];

/**
 * Scroll-pinned Language Reel: silk wave & literary quotes glide seamlessly
 * through Hindi -> English -> Hinglish purely by scrolling.
 */
const LanguageScrollReel: React.FC = () => {
  const ref = useRef<HTMLElement | null>(null);
  const prefersReduced = useReducedMotion();
  const [idx, setIdx] = useState(0);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start start', 'end end'],
  });

  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    if (v < 0.34) setIdx(0);
    else if (v < 0.67) setIdx(1);
    else setIdx(2);
  });

  const frame = LANGUAGE_FRAMES[idx];

  return (
    <section
      ref={ref}
      aria-labelledby="lang-heading"
      className="relative z-10 h-[210vh]"
    >
      <div className="sticky top-0 flex h-screen flex-col items-center justify-center px-6 sm:px-10 lg:px-12 text-center">
        <div className="w-full max-w-[1040px] space-y-10">
          <h2 id="lang-heading" className="font-display text-[36px] sm:text-[54px] font-medium tracking-[-0.036em] leading-[1.06] text-white">
            Three languages. <CursiveDraw className="text-[0.96em]">One voice.</CursiveDraw>
          </h2>

          <VocalHorizon variant="stage" language={frame.lang} />

          <div className="flex items-center justify-center gap-10 text-[13.5px]">
            {LANGUAGE_FRAMES.map((item, i) => (
              <span
                key={item.lang}
                className={`relative pb-2 transition-colors duration-300 ${
                  i === idx ? 'text-white' : 'text-white/30'
                }`}
              >
                {item.lang}
                {i === idx && (
                  <motion.span
                    layoutId="vdLangReelLine"
                    transition={{ duration: 0.35, ease: EDITORIAL_EASE }}
                    className="absolute inset-x-0 bottom-0 h-px bg-[#FF7B47]"
                  />
                )}
              </span>
            ))}
          </div>

          <div className="min-h-[96px] max-w-[880px] mx-auto">
            <AnimatePresence mode="wait">
              <motion.div
                key={frame.lang}
                initial={prefersReduced ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -14 }}
                transition={{ duration: 0.34, ease: EDITORIAL_EASE }}
                className="space-y-3"
              >
                <p className="text-[20px] sm:text-[24px] font-normal leading-[1.45] text-white/94 tracking-[-0.01em]">
                  {frame.line}
                </p>
                <p className="text-[13px] text-white/44">{frame.note}</p>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
};

const ScrollPinnedEqualizer: React.FC = () => {
  const ref = useRef<HTMLElement | null>(null);
  const prefersReduced = useReducedMotion();
  const [idx, setIdx] = useState(0);
  const [progress, setProgress] = useState(0.2);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start start', 'end end'],
  });

  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    setProgress(v);
    if (v < 0.26) setIdx(0);
    else if (v < 0.52) setIdx(1);
    else if (v < 0.78) setIdx(2);
    else setIdx(3);
  });

  const step = PROCESS_STEPS[idx];
  const barCount = 41;
  const center = Math.floor(barCount / 2);

  return (
    <section
      id="process"
      ref={ref}
      aria-labelledby="eq-heading"
      className="relative z-10 h-[260vh]"
    >
      <div className="sticky top-0 flex h-screen flex-col items-center justify-between px-6 pt-28 pb-12">
        <div className="relative z-10 text-center space-y-2">
          <h2 id="eq-heading" className="font-display text-[32px] sm:text-[48px] font-medium tracking-[-0.035em] text-white">
            From sheet to <CursiveDraw className="text-[0.96em]">first ring.</CursiveDraw>
          </h2>
        </div>

        <div className="relative z-10 text-center">
          <AnimatePresence mode="wait">
            <motion.div
              key={step.num}
              initial={prefersReduced ? false : { opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -16, scale: 1.03 }}
              transition={{ duration: 0.36, ease: EDITORIAL_EASE }}
              className="flex flex-col items-center space-y-3"
            >
              <div className="font-display text-[88px] sm:text-[132px] font-light leading-none tracking-[-0.05em] bg-gradient-to-b from-white via-[#FFE3CE] to-[#FF7B47] bg-clip-text text-transparent tabular-nums">
                {step.num}
              </div>
              <div className="vd-editorial-italic text-[20px] sm:text-[22px] text-white/95 leading-none">
                {step.tag}
              </div>
              <p className="max-w-[44ch] text-[14.5px] leading-[1.6] text-white/66">{step.body}</p>
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="relative z-10 w-full max-w-[680px] flex flex-col items-center gap-5">
          <div aria-hidden="true" className="flex h-[110px] sm:h-[144px] w-full items-end justify-between gap-[3px]">
            {Array.from({ length: barCount }).map((_, i) => {
              const dist = Math.abs(i - center);
              const normDist = dist / center;
              const open = Math.max(0, Math.min(1, (progress * 1.35 - normDist * 0.72) / 0.35));
              const wave = 0.7 + 0.3 * Math.sin(i * 0.7 + idx * 1.6);
              const hPct = Math.max(6, (1 - normDist * 0.82) * wave * 100 * (0.2 + 0.8 * open));
              return (
                <span
                  key={i}
                  style={{
                    height: `${hPct.toFixed(1)}%`,
                    opacity: dist === 0 ? 1 : Math.max(0.14, (1 - normDist * 0.78) * (0.3 + 0.7 * open)),
                  }}
                  className={`block flex-1 rounded-t-full transition-[opacity,background-color] duration-150 ${
                    dist < 3
                      ? 'bg-gradient-to-t from-[#FF5A24]/28 via-[#FFB490] to-white'
                      : 'bg-gradient-to-t from-white/5 via-[#FF8C5A]/42 to-white/80'
                  }`}
                />
              );
            })}
          </div>
          <div className="flex items-center gap-7 font-mono text-[11px] tabular-nums">
            {PROCESS_STEPS.map((s, i) => (
              <span key={s.num} className={i === idx ? 'text-[#FFB48C]' : 'text-white/30'}>
                {s.num}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

const BelowFoldSections: React.FC<BelowFoldSectionsProps> = ({
  isSignedIn,
  onAuthAction,
  onOpenDemoModal,
}) => {
  const prefersReduced = useReducedMotion();

  return (
    <div className="relative z-10 text-white">
      {/* 1. PROBLEM SHOWCASE — Animated Intent Decay Curve + 3-Stat Gut Punch + Live Race */}
      <ProblemShowcase />

      {/* Scroll-linked kinetic flow ticker bridging smoke fade into obsidian calm */}
      <ScrollVelocityTicker
        topLine={[
          { text: 'Sheets to speech', style: 'sans' },
          { text: 'effortlessly', style: 'cursive' },
          { text: '24 / 7 Voice', style: 'italic' },
        ]}
        bottomLine={[
          { text: 'Zero hold time', style: 'outline' },
          { text: 'human tone', style: 'cursive' },
          { text: 'Instant sync', style: 'outline' },
        ]}
      />

      {/* 2. SYSTEM FLOW SHOWCASE — Scroll + click/hover interactive canvas morph (I -> II -> III) */}
      <SystemFlowShowcase />

      <FlowTransitionRule />

      {/* 3. LANGUAGE REEL — Scroll-pinned Hindi -> English -> Hinglish */}
      <LanguageScrollReel />

      <FlowTransitionRule />

      {/* 4. COMPLIANCE — Pre-Flight Server Sieve canvas stage */}
      <ComplianceGateStage />

      {/* 5. INDUSTRIES — Editorial split-stage Call Anthology */}
      <IndustryAnthology />

      {/* Second kinetic ticker welcoming the returning crimson-amber smoke */}
      <ScrollVelocityTicker
        accent="ember"
        topLine={[
          { text: 'Hindi · English · Hinglish', style: 'italic' },
          { text: 'seamlessly', style: 'cursive' },
          { text: 'One line', style: 'sans' },
        ]}
        bottomLine={[
          { text: 'Verified Plivo', style: 'outline' },
          { text: 'unmistakably live', style: 'cursive' },
          { text: 'Booked automatically', style: 'outline' },
        ]}
      />

      {/* 6. PROCESS EQUALIZER — Crimson-amber smoke rises behind the bars */}
      <ScrollPinnedEqualizer />

      {/* 7. CAPABILITIES */}
      <section id="capabilities" aria-labelledby="cap-heading" className="mx-auto max-w-[1200px] px-6 sm:px-10 lg:px-12 py-24 sm:py-32 space-y-14">
        <div className="max-w-[560px] space-y-4">
          <h2 id="cap-heading" className="font-display text-[36px] sm:text-[50px] font-medium tracking-[-0.036em] leading-[1.06] text-white">
            <MaskedLine>
              Wired <CursiveDraw className="text-[0.96em]">end-to-end.</CursiveDraw>
            </MaskedLine>
          </h2>
          <EditorialReveal>
            <p className="text-[15px] leading-[1.62] text-white/64">
              Built on Node, Plivo PCM16 streams, Gemini voice reasoning, Google Sheets OAuth, and optional Firestore persistence.
            </p>
          </EditorialReveal>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-14 gap-y-12 border-t border-white/[0.14] pt-12">
          {CAPABILITIES.map((c, i) => (
            <motion.div
              key={c.num}
              initial={prefersReduced ? false : { opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.48, delay: i * 0.06, ease: EDITORIAL_EASE }}
              className="space-y-3"
            >
              <div className="flex items-baseline gap-3.5">
                <span className="font-mono text-[11px] text-[#FF9D76] tabular-nums">{c.num}</span>
                <h3 className="font-display text-[21px] sm:text-[23px] font-medium tracking-[-0.02em] text-white">
                  {c.title}
                </h3>
              </div>
              <p className="pl-7 text-[14.5px] leading-[1.64] text-white/68 max-w-[46ch]">
                {c.body}
              </p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* 8. INTERACTIVE PRODUCT SANDBOX — Try the real end-to-end flow live */}
      <InteractiveProductDemo />

      {/* 9. CLOSING CTA — Monumental cursive signature poster finale */}
      <section aria-labelledby="finale-heading" className="relative py-32 sm:py-44 text-center">
        <div className="mx-auto max-w-[880px] px-6 space-y-8">
          <h2 id="finale-heading" className="font-display text-[42px] sm:text-[62px] font-medium tracking-[-0.04em] leading-[1.08] text-white">
            <MaskedLine>Let your pipeline</MaskedLine>
            <MaskedLine delay={0.12}>
              <CursiveDraw delay={0.28} className="text-[0.98em] pr-1.5">speak</CursiveDraw>{' '}
              <span className="vd-editorial-italic text-[0.94em]">for itself.</span>
            </MaskedLine>
          </h2>
          <EditorialReveal className="flex flex-wrap items-center justify-center gap-4 pt-2">
            <button
              type="button"
              onClick={onOpenDemoModal}
              className="group inline-flex h-12 items-center gap-2 rounded-full bg-white px-7 text-[14px] font-medium text-[#080403] hover:bg-[#FFE6D6] transition-colors"
            >
              <span>Book a live demo</span>
              <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </button>
            <button
              type="button"
              onClick={onAuthAction}
              className="inline-flex h-12 items-center gap-1.5 rounded-full border border-white/25 bg-black/30 px-6 text-[14px] text-white backdrop-blur-md hover:border-white/55 transition-colors"
            >
              <span>{isSignedIn ? 'Open Dashboard' : 'Sign in with Google'}</span>
            </button>
          </EditorialReveal>
        </div>
      </section>

      {/* Quiet minimal footer */}
      <footer className="border-t border-white/[0.12] bg-black/45 backdrop-blur-xl">
        <div className="mx-auto max-w-[1200px] px-6 sm:px-10 lg:px-12 py-12">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-8 pb-8 border-b border-white/[0.08]">
            <div className="inline-flex items-center gap-2.5 text-white">
              <CubeMark className="h-5 w-5" />
              <span className="font-display text-[16px] font-medium tracking-[-0.02em]">VaaniDial</span>
            </div>
            <div className="flex flex-wrap gap-7 text-[13px] text-white/68">
              <a href="#top" className="hover:text-white transition-colors">Overview</a>
              <a href="#problem" className="hover:text-white transition-colors">Problem</a>
              <a href="#system" className="hover:text-white transition-colors">System</a>
              <a href="#process" className="hover:text-white transition-colors">Process</a>
              <a href="#capabilities" className="hover:text-white transition-colors">Capabilities</a>
              <a href="#demo" className="hover:text-white transition-colors">Live demo</a>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pt-6 font-mono text-[11px] text-white/45">
            <span>© {new Date().getFullYear()} VaaniDial.</span>
            <span>Hindi · English · Hinglish · Plivo Voice AI</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default BelowFoldSections;
