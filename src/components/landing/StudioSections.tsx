import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarCheck,
  Check,
  FileSpreadsheet,
  Mail,
  MessageCircle,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { EDITORIAL_EASE, ScrollReveal } from './MotionPrimitives';

interface StudioSectionsProps {
  onOpenDemoModal: () => void;
}

const PROBLEMS = [
  {
    id: 'fragmented',
    index: '01',
    label: 'Fragmented tools',
    title: 'Your team copies the same lead across three apps.',
    summary:
      'Numbers sit in a spreadsheet, reps dial from a separate phone, and follow-up notes get lost inside WhatsApp chats.',
  },
  {
    id: 'compliance',
    index: '02',
    label: 'Compliance risk',
    title: 'Launching AI voice without guardrails breaks trust fast.',
    summary:
      'Calling outside permitted IST hours, dialing DND-listed contacts, or losing track of concurrent lines exposes your brand.',
  },
  {
    id: 'decay',
    index: '03',
    label: 'Cold enquiries',
    title: 'Every hour a fresh lead waits, intent quietly dies.',
    summary:
      'Paid ads bring enquiries in instantly, yet manual teams take hours to return the first call—by then the buyer has moved on.',
  },
] as const;

type ProblemId = (typeof PROBLEMS)[number]['id'];

const PIPELINE_STAGES = [
  {
    id: 'sheet',
    index: '01',
    title: 'Google Sheet',
    subtitle: 'Verified lead source',
    icon: FileSpreadsheet,
  },
  {
    id: 'voice',
    index: '02',
    title: 'Live AI Call',
    subtitle: 'Natural Hindi, English & Hinglish',
    icon: PhoneCall,
  },
  {
    id: 'outcomes',
    index: '03',
    title: 'Bookings & Follow-up',
    subtitle: 'Synced sheets, WhatsApp & email',
    icon: CalendarCheck,
  },
] as const;

type PipelineId = (typeof PIPELINE_STAGES)[number]['id'];

const LANGUAGE_SAMPLES: Record<'Hindi' | 'English' | 'Hinglish', { greeting: string; meta: string }> = {
  Hindi: {
    greeting: '“नमस्ते आरव जी, क्या हम कल सुबह 11 बजे आपका डेमो स्लॉट कन्फर्म कर दें?”',
    meta: 'Voice: Kore · Natural Devanagari pacing',
  },
  English: {
    greeting: '“Hi Aarav, thanks for your enquiry—would tomorrow at 11 AM work for a quick walkthrough?”',
    meta: 'Voice: Zephyr · Crisp conversational tone',
  },
  Hinglish: {
    greeting: '“Hi Aarav ji, aapne brochure ke liye enquire kiya tha—kal 11 baje slot confirm kar doon?”',
    meta: 'Voice: Aoede · Seamless code-switching',
  },
};

export const StudioSections: React.FC<StudioSectionsProps> = ({ onOpenDemoModal }) => {
  const prefersReduced = useReducedMotion();

  // Section 2 interactive states
  const [activeProblem, setActiveProblem] = useState<ProblemId>('fragmented');
  const [unifiedView, setUnifiedView] = useState<boolean>(false);
  const [guards, setGuards] = useState({
    dnd: true,
    hours: true,
    cap: true,
    strictPhone: true,
  });

  // Section 3 interactive state
  const [activeStage, setActiveStage] = useState<PipelineId>('sheet');

  // Section 4 interactive language sample
  const [sampleLang, setSampleLang] = useState<'Hindi' | 'English' | 'Hinglish'>('Hinglish');

  const allGuardsOn = guards.dnd && guards.hours && guards.cap && guards.strictPhone;

  return (
    <div className="bg-[#060606] text-white relative">
      {/* Subtle top ember bleed linking Hero seamlessly into Obsidian studio */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(60%_100%_at_72%_0%,rgba(196,48,16,0.2)_0%,transparent_72%)]"
      />

      {/* =====================================================================
          SECTION 2 — THE PROBLEM (Sticky Narrative + Tactile Product Proof)
          ===================================================================== */}
      <section
        id="problem"
        aria-labelledby="problem-title"
        className="relative z-10 border-t border-white/[0.08] py-20 sm:py-28"
      >
        <div className="mx-auto max-w-[1320px] px-6 sm:px-10 lg:px-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-start">
            {/* Left column: disciplined editorial chapter switcher */}
            <div className="lg:col-span-5 space-y-8">
              <ScrollReveal className="space-y-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-white/45">
                  The problem
                </p>
                <h2
                  id="problem-title"
                  className="font-display text-[32px] sm:text-[44px] font-medium tracking-[-0.035em] leading-[1.06] text-white"
                >
                  Why outbound stalls before the first ring.
                </h2>
              </ScrollReveal>

              <div className="border-t border-white/[0.08] divide-y divide-white/[0.08]">
                {PROBLEMS.map((item) => {
                  const isActive = activeProblem === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveProblem(item.id)}
                      className="group w-full py-5 text-left transition-colors focus:outline-none"
                    >
                      <div className="flex items-start gap-4">
                        <span
                          className={`mt-1 font-mono text-[11px] tabular-nums transition-colors ${
                            isActive ? 'text-[#FF6B35]' : 'text-white/30 group-hover:text-white/60'
                          }`}
                        >
                          {item.index}
                        </span>
                        <div className="space-y-1.5 flex-1">
                          <div
                            className={`text-[15px] font-medium transition-colors ${
                              isActive ? 'text-white' : 'text-white/50 group-hover:text-white/85'
                            }`}
                          >
                            {item.label}
                          </div>
                          <AnimatePresence initial={false}>
                            {isActive && (
                              <motion.div
                                initial={prefersReduced ? false : { height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={prefersReduced ? undefined : { height: 0, opacity: 0 }}
                                transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
                                className="overflow-hidden"
                              >
                                <p className="pt-1 text-[13.5px] leading-[1.58] text-white/60">
                                  {item.summary}
                                </p>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right column: realistic interactive proof stage (consistent 16px radius) */}
            <div className="lg:col-span-7">
              <div className="relative rounded-2xl border border-white/[0.1] bg-[#0D0B0A] p-6 sm:p-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] min-h-[420px] flex flex-col justify-between">
                <AnimatePresence mode="wait">
                  {activeProblem === 'fragmented' && (
                    <motion.div
                      key="fragmented"
                      initial={prefersReduced ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                      transition={{ duration: 0.26, ease: EDITORIAL_EASE }}
                      className="flex flex-col flex-1 justify-between gap-6"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/40">
                            Lead handoff
                          </div>
                          <h3 className="mt-1 text-[18px] font-medium text-white">
                            {unifiedView ? 'One live row synced end-to-end' : 'Three disconnected manual steps'}
                          </h3>
                        </div>

                        <div
                          role="tablist"
                          aria-label="Workflow comparison"
                          className="inline-flex rounded-lg border border-white/[0.1] bg-black/50 p-0.5 text-[12px]"
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={!unifiedView}
                            onClick={() => setUnifiedView(false)}
                            className={`rounded-md px-3 py-1.5 transition-colors ${
                              !unifiedView ? 'bg-white text-[#060606] font-medium' : 'text-white/55 hover:text-white'
                            }`}
                          >
                            Before
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={unifiedView}
                            onClick={() => setUnifiedView(true)}
                            className={`rounded-md px-3 py-1.5 transition-colors ${
                              unifiedView ? 'bg-[#FF5A24] text-white font-medium' : 'text-white/55 hover:text-white'
                            }`}
                          >
                            VaaniDial
                          </button>
                        </div>
                      </div>

                      {!unifiedView ? (
                        <div className="space-y-3">
                          {[
                            { tool: 'Spreadsheet', note: 'Copied +91 98204 ····· manually', time: '09:14', status: 'Pending' },
                            { tool: 'Personal Dialer', note: 'Called twice — no recording or note', time: '11:40', status: 'Unlogged' },
                            { tool: 'WhatsApp Web', note: 'Forgot to send brochure link', time: '15:22', status: 'Missed' },
                          ].map((row) => (
                            <div
                              key={row.tool}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-4 py-3.5"
                            >
                              <div className="space-y-0.5">
                                <div className="text-[13px] font-medium text-white/85">{row.tool}</div>
                                <div className="text-[12px] text-white/45">{row.note}</div>
                              </div>
                              <div className="flex items-center gap-3 font-mono text-[11px] shrink-0">
                                <span className="text-white/35 tabular-nums">{row.time}</span>
                                <span className="text-[#FF8C5A]">{row.status}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-xl border border-[#FF5A24]/30 bg-[linear-gradient(145deg,rgba(255,90,36,0.12)_0%,rgba(12,10,9,0.9)_65%)] p-5 space-y-4">
                          <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                            <div>
                              <div className="text-[14px] font-medium text-white">Priya Sharma · Row 14</div>
                              <div className="font-mono text-[11px] text-white/45">+91 98204 ····· · B.Tech Enquiry</div>
                            </div>
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#4DD48A]">
                              <Check className="h-3.5 w-3.5" />
                              Synced
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[12px]">
                            <div>
                              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/40">Call</div>
                              <div className="mt-1 text-white/90">00:48 · Completed</div>
                            </div>
                            <div>
                              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/40">Lead Score</div>
                              <div className="mt-1 text-[#FF9D76] tabular-nums">88 / 100 · Hot</div>
                            </div>
                            <div>
                              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/40">Follow-up</div>
                              <div className="mt-1 text-white/90">WhatsApp + Email sent</div>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between border-t border-white/[0.08] pt-4 text-[12px] text-white/45">
                        <span>Click toggle to compare live handoff</span>
                        <span className="font-mono text-white/65">Zero copy-paste</span>
                      </div>
                    </motion.div>
                  )}

                  {activeProblem === 'compliance' && (
                    <motion.div
                      key="compliance"
                      initial={prefersReduced ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                      transition={{ duration: 0.26, ease: EDITORIAL_EASE }}
                      className="flex flex-col flex-1 justify-between gap-6"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/40">
                            Interactive safety gate
                          </div>
                          <h3 className="mt-1 text-[18px] font-medium text-white">
                            Every call clears four checks before dialing
                          </h3>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[12px] font-medium shrink-0 ${
                            allGuardsOn ? 'text-[#4DD48A]' : 'text-[#FF9D76]'
                          }`}
                        >
                          {allGuardsOn ? (
                            <ShieldCheck className="h-4 w-4" />
                          ) : (
                            <ShieldAlert className="h-4 w-4" />
                          )}
                          {allGuardsOn ? 'Protected' : 'Warning'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {[
                          { key: 'dnd' as const, title: 'DND opt-out detection', desc: 'Skips blocked rows & hears spoken stop requests.' },
                          { key: 'hours' as const, title: '09:00–21:00 IST window', desc: 'Pauses outbound calls outside permitted hours.' },
                          { key: 'cap' as const, title: 'Concurrency & daily caps', desc: 'Caps active lines & total calls per IST day.' },
                          { key: 'strictPhone' as const, title: 'Strict +91 verification', desc: 'Validates every sheet row right before dialing.' },
                        ].map((g) => {
                          const on = guards[g.key];
                          return (
                            <button
                              key={g.key}
                              type="button"
                              role="switch"
                              aria-checked={on}
                              onClick={() => setGuards((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                              className={`rounded-xl border p-4 text-left transition-colors ${
                                on
                                  ? 'border-white/[0.14] bg-white/[0.04]'
                                  : 'border-white/[0.06] bg-transparent opacity-60 hover:opacity-90'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[13px] font-medium text-white">{g.title}</span>
                                <span
                                  className={`h-4 w-7 rounded-full p-0.5 transition-colors flex items-center ${
                                    on ? 'bg-[#FF5A24] justify-end' : 'bg-white/15 justify-start'
                                  }`}
                                >
                                  <span className="h-3 w-3 rounded-full bg-white" />
                                </span>
                              </div>
                              <p className="mt-2 text-[12px] leading-[1.45] text-white/50">{g.desc}</p>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between border-t border-white/[0.08] pt-4 text-[12px] text-white/45">
                        <span>Server-enforced before any call connects</span>
                        <span className="font-mono text-white/75 tabular-nums">
                          {Object.values(guards).filter(Boolean).length}/4 active
                        </span>
                      </div>
                    </motion.div>
                  )}

                  {activeProblem === 'decay' && (
                    <motion.div
                      key="decay"
                      initial={prefersReduced ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                      transition={{ duration: 0.26, ease: EDITORIAL_EASE }}
                      className="flex flex-col flex-1 justify-between gap-8"
                    >
                      <div>
                        <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/40">
                          Speed-to-lead comparison
                        </div>
                        <h3 className="mt-1 text-[18px] font-medium text-white">
                          First ring decides who wins the booking
                        </h3>
                      </div>

                      <div className="space-y-7">
                        {/* Manual team track */}
                        <div className="space-y-2.5">
                          <div className="flex items-baseline justify-between">
                            <span className="text-[13px] text-white/55">Manual calling team</span>
                            <span className="font-mono text-[13px] text-white/55 tabular-nums">
                              4h 12m · Cold
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: '92%' }}
                              transition={{ duration: 0.7, ease: EDITORIAL_EASE }}
                              className="h-full rounded-full bg-white/22"
                            />
                          </div>
                          <p className="text-[12px] text-white/40">
                            Lead filled form at 10:02 AM → rep called at 2:14 PM after competitor already booked.
                          </p>
                        </div>

                        {/* VaaniDial track */}
                        <div className="space-y-2.5">
                          <div className="flex items-baseline justify-between">
                            <span className="text-[13px] font-medium text-white">VaaniDial AI</span>
                            <span className="font-mono text-[13px] text-[#FF8C5A] tabular-nums">
                              18s · Booked
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: '14%' }}
                              transition={{ duration: 0.55, delay: 0.12, ease: EDITORIAL_EASE }}
                              className="h-full rounded-full bg-gradient-to-r from-[#FF4D1C] to-[#FFA072] shadow-[0_0_16px_rgba(255,90,36,0.7)]"
                            />
                          </div>
                          <p className="text-[12px] text-white/60">
                            New row detected → verified AI call connected → slot confirmed &amp; WhatsApp sent.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-white/[0.08] pt-4">
                        <span className="text-[12px] text-white/45">
                          Every minute earlier lifts answer rates sharply.
                        </span>
                        <button
                          type="button"
                          onClick={onOpenDemoModal}
                          className="inline-flex items-center gap-1 text-[12px] font-medium text-white hover:text-[#FF8C5A] transition-colors"
                        >
                          <span>Book a demo</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 3 — ONE SYSTEM (Single-Viewport 3-Stage Interactive Pipeline)
          ===================================================================== */}
      <section
        id="system"
        aria-labelledby="system-title"
        className="relative z-10 border-t border-white/[0.08] py-20 sm:py-24"
      >
        <div className="mx-auto max-w-[1320px] px-6 sm:px-10 lg:px-12 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-3 max-w-[600px]">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-white/45">
                How it fits together
              </p>
              <h2
                id="system-title"
                className="font-display text-[32px] sm:text-[44px] font-medium tracking-[-0.035em] leading-[1.06] text-white"
              >
                One connected pipeline, from row to booking.
              </h2>
            </div>
            <p className="text-[13px] text-white/50 max-w-[32ch]">
              Select any stage to inspect what runs live inside your workspace.
            </p>
          </div>

          {/* Horizontal 3-stage connected track */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 relative">
            {PIPELINE_STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const isActive = activeStage === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setActiveStage(stage.id)}
                  className={`group relative flex items-center justify-between gap-4 rounded-xl border px-5 py-4 text-left transition-all ${
                    isActive
                      ? 'border-[#FF5A24]/55 bg-[linear-gradient(135deg,rgba(255,90,36,0.14)_0%,rgba(14,12,11,0.95)_70%)]'
                      : 'border-white/[0.08] bg-[#0B0909] hover:border-white/22'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                        isActive
                          ? 'border-[#FF5A24]/45 bg-[#FF5A24]/15 text-[#FF9D76]'
                          : 'border-white/[0.08] bg-white/[0.03] text-white/55'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] text-white/40">{stage.index}</div>
                      <div className="text-[14px] font-medium text-white truncate">{stage.title}</div>
                      <div className="text-[12px] text-white/45 truncate">{stage.subtitle}</div>
                    </div>
                  </div>
                  {idx < 2 && (
                    <ArrowRight
                      className={`hidden md:block h-4 w-4 shrink-0 transition-colors ${
                        isActive ? 'text-[#FF7B47]' : 'text-white/20'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Realistic embedded workspace UI preview */}
          <div className="rounded-2xl border border-white/[0.1] bg-[#0C0A09] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <AnimatePresence mode="wait">
              {activeStage === 'sheet' && (
                <motion.div
                  key="preview-sheet"
                  initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                  className="p-5 sm:p-7 overflow-x-auto"
                >
                  <table className="w-full min-w-[600px] text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-white/[0.08] font-mono text-[10px] uppercase tracking-[0.12em] text-white/40">
                        <th className="pb-3 pr-4 font-normal">Row</th>
                        <th className="pb-3 pr-4 font-normal">Lead</th>
                        <th className="pb-3 pr-4 font-normal">Phone</th>
                        <th className="pb-3 pr-4 font-normal">Status</th>
                        <th className="pb-3 pr-4 font-normal">Score</th>
                        <th className="pb-3 font-normal">Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {[
                        { r: '12', name: 'Rohan Mehta', phone: '+91 98112 ·····', status: 'Completed', score: '91 · Hot', sum: 'Requested campus visit Saturday 11 AM' },
                        { r: '13', name: 'Ananya Nair', phone: '+91 98450 ·····', status: 'Calling', score: '—', sum: 'AI conversation active (00:34)' },
                        { r: '14', name: 'Karan Verma', phone: '+91 99201 ·····', status: 'Skipped', score: 'DND', sum: 'Auto-blocked by opt-out flag' },
                      ].map((row) => (
                        <tr key={row.r} className="text-white/80">
                          <td className="py-3.5 pr-4 font-mono text-[11px] text-white/35 tabular-nums">{row.r}</td>
                          <td className="py-3.5 pr-4 font-medium text-white">{row.name}</td>
                          <td className="py-3.5 pr-4 font-mono text-[12px] text-white/50 tabular-nums">{row.phone}</td>
                          <td className={`py-3.5 pr-4 font-mono text-[11px] ${row.status === 'Completed' ? 'text-[#4DD48A]' : row.status === 'Calling' ? 'text-[#FF8C5A]' : 'text-white/40'}`}>
                            {row.status}
                          </td>
                          <td className="py-3.5 pr-4 font-mono text-[11px] text-white/65 tabular-nums">{row.score}</td>
                          <td className="py-3.5 text-white/55">{row.sum}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </motion.div>
              )}

              {activeStage === 'voice' && (
                <motion.div
                  key="preview-voice"
                  initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                  className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-8 items-center"
                >
                  <div className="md:col-span-5 space-y-3">
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#FF8C5A]">
                      Natural conversation
                    </div>
                    <h3 className="text-[20px] font-medium text-white">
                      Listens, handles interruptions, and switches language mid-call.
                    </h3>
                    <p className="text-[13px] leading-[1.6] text-white/55">
                      Powered by low-latency speech recognition, Gemini reasoning, and natural Hindi/English/Hinglish voice synthesis over Plivo phone lines.
                    </p>
                  </div>
                  <div className="md:col-span-7 space-y-3 border-l-0 md:border-l border-white/[0.08] md:pl-8 text-[13px]">
                    <div className="space-y-1">
                      <span className="font-mono text-[10px] text-[#FF8C5A]">00:03 · VAANIDIAL</span>
                      <p className="text-white/85">“Namaste Rohan ji, kal visit ke baare mein confirm karna tha — subah ya shaam convenient rahega?”</p>
                    </div>
                    <div className="space-y-1">
                      <span className="font-mono text-[10px] text-white/40">00:11 · CALLER</span>
                      <p className="text-white/65">“Subah 11 baje sahi rahega, par address WhatsApp kar dena please.”</p>
                    </div>
                    <div className="space-y-1">
                      <span className="font-mono text-[10px] text-[#4DD48A]">00:14 · ACTION</span>
                      <p className="text-white/75">Booked Saturday 11:00 AM → queued WhatsApp location &amp; email summary.</p>
                    </div>
                  </div>
                </motion.div>
              )}

              {activeStage === 'outcomes' && (
                <motion.div
                  key="preview-outcomes"
                  initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                  className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-4"
                >
                  {[
                    {
                      icon: CalendarCheck,
                      title: 'Booking logged',
                      body: 'Rohan Mehta confirmed for Saturday 11:00 AM — written to Customer Bookings tab automatically.',
                    },
                    {
                      icon: MessageCircle,
                      title: 'WhatsApp delivered',
                      body: 'Summary, map location, and brochure link dispatched via linked WhatsApp or Cloud API.',
                    },
                    {
                      icon: Mail,
                      title: 'Email sent',
                      body: 'Formatted HTML confirmation and next steps sent from your team SMTP sender.',
                    },
                  ].map((card) => {
                    const Icon = card.icon;
                    return (
                      <div
                        key={card.title}
                        className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-5 space-y-3"
                      >
                        <Icon className="h-4 w-4 text-[#FF8C5A]" aria-hidden="true" />
                        <div className="text-[14px] font-medium text-white">{card.title}</div>
                        <p className="text-[12.5px] leading-[1.55] text-white/55">{card.body}</p>
                      </div>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 4 — PROOF MATRIX (Edge-to-Edge 1px Hairline Architecture)
          ===================================================================== */}
      <section
        aria-labelledby="outcomes-title"
        className="relative z-10 border-t border-white/[0.08]"
      >
        <div className="mx-auto max-w-[1320px] px-6 sm:px-10 lg:px-12 pt-16 pb-10">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-white/45">
            What you get back
          </p>
          <h2
            id="outcomes-title"
            className="mt-3 font-display text-[32px] sm:text-[42px] font-medium tracking-[-0.035em] text-white max-w-[20ch]"
          >
            Measurable speed. Zero dropped rows.
          </h2>
        </div>

        <div className="border-y border-white/[0.08]">
          <div className="mx-auto max-w-[1320px] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
            <div className="p-8 sm:p-10 flex flex-col justify-between min-h-[240px]">
              <div className="font-display text-[56px] sm:text-[64px] font-normal tracking-[-0.045em] text-white tabular-nums leading-none">
                18s
              </div>
              <p className="mt-8 text-[13.5px] leading-[1.55] text-white/55">
                Target response time from a verified lead row entering your Sheet to the first ringing call.
              </p>
            </div>

            <div className="p-8 sm:p-10 flex flex-col justify-between min-h-[240px]">
              <div className="space-y-4">
                <div className="font-display text-[56px] sm:text-[64px] font-normal tracking-[-0.045em] text-white tabular-nums leading-none">
                  3×
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  {(['Hindi', 'English', 'Hinglish'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setSampleLang(lang)}
                      className={`pb-0.5 transition-colors border-b ${
                        sampleLang === lang
                          ? 'text-[#FF8C5A] border-[#FF8C5A]'
                          : 'text-white/40 border-transparent hover:text-white/80'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-6 space-y-1">
                <p className="text-[12.5px] leading-[1.5] text-white/80">
                  {LANGUAGE_SAMPLES[sampleLang].greeting}
                </p>
                <p className="font-mono text-[10px] text-white/35">
                  {LANGUAGE_SAMPLES[sampleLang].meta}
                </p>
              </div>
            </div>

            <div className="p-8 sm:p-10 flex flex-col justify-between min-h-[240px]">
              <div className="font-display text-[56px] sm:text-[64px] font-normal tracking-[-0.045em] text-white tabular-nums leading-none">
                100%
              </div>
              <p className="mt-8 text-[13.5px] leading-[1.55] text-white/55">
                Of call transcripts, durations, lead scores, and DND opt-outs synced back automatically.
              </p>
            </div>

            <div className="p-8 sm:p-10 flex flex-col justify-between min-h-[240px]">
              <div className="flex items-start justify-between">
                <div className="font-display text-[56px] sm:text-[64px] font-normal tracking-[-0.045em] text-white tabular-nums leading-none">
                  24/7
                </div>
                <span className="mt-2 h-2 w-2 rounded-full bg-[#4DD48A] shadow-[0_0_12px_rgba(77,212,138,0.8)] animate-pulse" />
              </div>
              <p className="mt-8 text-[13.5px] leading-[1.55] text-white/55">
                Inbound booking &amp; order desk answering directly on your Plivo line day and night.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
