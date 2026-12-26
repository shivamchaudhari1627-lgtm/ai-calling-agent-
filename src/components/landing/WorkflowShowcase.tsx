import React, { useRef, useState } from 'react';
import {
  CalendarCheck,
  ChevronDown,
  FileSpreadsheet,
  GitBranch,
  MessageCircle,
  PhoneCall,
  PhoneIncoming,
  Sparkles,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { EDITORIAL_EASE, ScrollReveal, VIEWPORT_CONFIG } from './MotionPrimitives';

type ShowcaseTabId = 'workflows' | 'voice-desk' | 'dashboard';

interface WorkflowNode {
  id: string;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tone: 'purple' | 'emerald' | 'coral' | 'dark';
}

interface ShowcaseConfig {
  id: ShowcaseTabId;
  tabLabel: string;
  heading: string;
  cardTitle: string;
  cardSubtitle: string;
  rows: ReadonlyArray<{
    primary: string;
    secondary: string;
    status: string;
    accent: 'purple' | 'emerald' | 'neutral';
  }>;
  nodes: ReadonlyArray<WorkflowNode>;
}

const SHOWCASE_CONFIGS: ReadonlyArray<ShowcaseConfig> = [
  {
    id: 'workflows',
    tabLabel: 'Workflows',
    heading: 'Workflows',
    cardTitle: 'Outbound Sheet Queue',
    cardSubtitle: 'Auto-synced · Live Plivo batch',
    rows: [
      {
        primary: 'Ananya Verma',
        secondary: '+91 98201 44120 · Hinglish',
        status: 'Dialing',
        accent: 'purple',
      },
      {
        primary: 'Rohan Kulkarni',
        secondary: '+91 98765 11209 · Hindi',
        status: 'Booked',
        accent: 'emerald',
      },
      {
        primary: 'Meera Nair',
        secondary: '+91 91112 78450 · English',
        status: 'Queued',
        accent: 'neutral',
      },
    ],
    nodes: [
      {
        id: 'wf-1',
        label: 'A new lead row is synced from Google Sheets',
        sublabel: 'Validates +91 number, DND flag, and consent column',
        icon: FileSpreadsheet,
        tone: 'purple',
      },
      {
        id: 'wf-2',
        label: 'VaaniDial places the call in Hindi or Hinglish',
        sublabel: 'Natural voice conversation via Plivo Audio Stream',
        icon: PhoneCall,
        tone: 'coral',
      },
      {
        id: 'wf-3',
        label: 'Updates row status & triggers WhatsApp follow-up',
        sublabel: 'Logs summary, interest level, and message receipt',
        icon: MessageCircle,
        tone: 'emerald',
      },
    ],
  },
  {
    id: 'voice-desk',
    tabLabel: 'Voice Desk',
    heading: 'Voice Desk',
    cardTitle: 'Inbound Bookings & Orders',
    cardSubtitle: 'Plivo number active · 24/7 pickup',
    rows: [
      {
        primary: 'Table for 4 · Window',
        secondary: 'Priya Mehta · Tonight 8:30 PM',
        status: 'Confirmed',
        accent: 'emerald',
      },
      {
        primary: 'Commercial Treadmill',
        secondary: 'Vikram Patel · 2 units delivery',
        status: 'Order',
        accent: 'purple',
      },
      {
        primary: 'Dental Checkup Slot',
        secondary: 'Kabir Joshi · Tomorrow 11 AM',
        status: 'Synced',
        accent: 'neutral',
      },
    ],
    nodes: [
      {
        id: 'vd-1',
        label: 'Customer dials your dedicated Plivo number',
        sublabel: 'Answered instantly with your custom brand greeting',
        icon: PhoneIncoming,
        tone: 'purple',
      },
      {
        id: 'vd-2',
        label: 'Agent captures reservation slot or item order',
        sublabel: 'Quotes only approved menu items, prices, and timings',
        icon: CalendarCheck,
        tone: 'dark',
      },
      {
        id: 'vd-3',
        label: 'Saves confirmed record to Bookings tab',
        sublabel: 'Persists in Firestore & syncs live to Google Sheets',
        icon: FileSpreadsheet,
        tone: 'emerald',
      },
    ],
  },
  {
    id: 'dashboard',
    tabLabel: 'Dashboard',
    heading: 'Dashboard',
    cardTitle: 'Post-Call Intent Pulse',
    cardSubtitle: 'Structured Gemini transcript analysis',
    rows: [
      {
        primary: 'Cardio & Gym Equipment',
        secondary: '18 interested leads captured',
        status: 'High',
        accent: 'purple',
      },
      {
        primary: 'Solar Inverter Packages',
        secondary: '11 interested leads captured',
        status: 'Medium',
        accent: 'emerald',
      },
      {
        primary: 'Callback & Brochure Queue',
        secondary: 'WhatsApp follow-ups logged',
        status: 'Active',
        accent: 'neutral',
      },
    ],
    nodes: [
      {
        id: 'db-1',
        label: 'Full bilingual call transcript ends gracefully',
        sublabel: 'Auto-disconnects after confirmed goodbye turn',
        icon: Sparkles,
        tone: 'purple',
      },
      {
        id: 'db-2',
        label: 'Extracts product interest & demand category',
        sublabel: 'Classifies High / Medium / Low buyer intent',
        icon: GitBranch,
        tone: 'dark',
      },
      {
        id: 'db-3',
        label: 'Populates Interested Customers & Logs tabs',
        sublabel: 'Real-time dashboard metrics ready for your team',
        icon: FileSpreadsheet,
        tone: 'emerald',
      },
    ],
  },
];

const NODE_ICON_TONE: Record<WorkflowNode['tone'], string> = {
  purple: 'bg-[#A24CF5]/12 text-[#A24CF5] border-[#A24CF5]/25',
  emerald: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25',
  coral: 'bg-rose-500/12 text-rose-600 border-rose-500/25',
  dark: 'bg-[#0B0B0C]/8 text-[#0B0B0C] border-black/10',
};

export const WorkflowShowcase: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ShowcaseTabId>('workflows');
  const prefersReduced = useReducedMotion();
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const current = SHOWCASE_CONFIGS.find((c) => c.id === activeTab) || SHOWCASE_CONFIGS[0];

  const { scrollYProgress: canvasScroll } = useScroll({
    target: canvasRef,
    offset: ['start 92%', 'start 38%'],
  });
  const canvasScale = useTransform(canvasScroll, [0, 1], [0.96, 1]);
  const canvasY = useTransform(canvasScroll, [0, 1], [28, 0]);
  const canvasOpacity = useTransform(canvasScroll, [0, 0.5], [0.65, 1]);

  return (
    <section
      id="workflows"
      aria-labelledby="landing-workflows-heading"
      className="mx-auto max-w-[1320px] px-6 pt-[96px] pb-[72px] md:pt-[136px] md:pb-[96px]"
    >
      {/* Centered iconic black square emblem + oversized editorial title */}
      <ScrollReveal className="mb-12 flex flex-col items-center text-center space-y-5">
        <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-5">
          <motion.span
            aria-hidden="true"
            initial={prefersReduced ? false : { opacity: 0, scale: 0.78, rotate: -10 }}
            whileInView={{ opacity: 1, scale: 1, rotate: 0 }}
            viewport={VIEWPORT_CONFIG}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            className="inline-flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-[16px] bg-[#0B0B0C] text-white shadow-[0_14px_30px_rgba(11,11,12,0.16)]"
          >
            <GitBranch className="h-6 w-6 sm:h-7 sm:w-7" strokeWidth={1.8} />
          </motion.span>
          <AnimatePresence mode="wait">
            <motion.h2
              key={current.heading}
              id="landing-workflows-heading"
              initial={prefersReduced ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
              className="font-display text-[44px] sm:text-[64px] md:text-[76px] font-normal tracking-[-0.035em] leading-[0.98] text-[#0B0B0C]"
            >
              {current.heading}
            </motion.h2>
          </AnimatePresence>
        </div>
        <p className="max-w-xl text-[15px] sm:text-[16px] leading-[1.6] text-[#66666B]">
          Automate outbound calling queues, inbound Plivo bookings, and WhatsApp follow-ups inside one connected flow.
        </p>
      </ScrollReveal>

      {/* Large pastel peach-to-lavender rounded showcase canvas with scroll-driven unfold */}
      <motion.div
        ref={canvasRef}
        style={
          prefersReduced
            ? {
                background:
                  'linear-gradient(125deg, #F5DBD5 0%, #EFE2EE 44%, #DFC8FA 100%)',
              }
            : {
                scale: canvasScale,
                y: canvasY,
                opacity: canvasOpacity,
                background:
                  'linear-gradient(125deg, #F5DBD5 0%, #EFE2EE 44%, #DFC8FA 100%)',
              }
        }
        className="relative overflow-hidden rounded-[32px] border border-black/[0.06] p-5 sm:p-8 lg:p-12 shadow-[0_30px_80px_rgba(18,18,28,0.06)]"
      >
        {/* Mobile Tab Switcher */}
        <div
          role="tablist"
          aria-label="Workflow showcase views"
          className="mb-6 grid grid-cols-3 gap-2 lg:hidden"
        >
          {SHOWCASE_CONFIGS.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`relative rounded-[14px] px-3 py-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
                  selected
                    ? 'text-[#0B0B0C]'
                    : 'bg-white/45 text-[#0B0B0C]/75 hover:bg-white/70'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="workflow-tab-mobile"
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-[14px] bg-white shadow-[0_10px_24px_rgba(0,0,0,0.08)]"
                  />
                )}
                <span className="relative z-10">{tab.tabLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          {/* Left Panel: Floating White Preview Card */}
          <div className="lg:col-span-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={current.id}
                initial={prefersReduced ? false : { opacity: 0, y: 14, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -10, scale: 0.985 }}
                transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
                className="rounded-[28px] border border-white/80 bg-white/92 backdrop-blur-sm p-6 sm:p-7 shadow-[0_24px_55px_rgba(24,20,38,0.1)] space-y-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-[20px] font-medium tracking-[-0.02em] text-[#0B0B0C]">
                      {current.cardTitle}
                    </h3>
                    <p className="mt-0.5 text-[13px] text-[#66666B]">{current.cardSubtitle}</p>
                  </div>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#F2F2F2] text-[#0B0B0C] shrink-0"
                  >
                    <PhoneCall className="h-4 w-4" strokeWidth={1.8} />
                  </span>
                </div>

                <div className="space-y-3">
                  {current.rows.map((row, idx) => (
                    <motion.div
                      key={row.primary}
                      initial={prefersReduced ? false : { opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{
                        duration: 0.3,
                        delay: idx * 0.055,
                        ease: EDITORIAL_EASE,
                      }}
                      className="flex items-center justify-between gap-3 rounded-[18px] border border-black/[0.06] bg-[#FAFAFA] px-4 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[14px] font-medium text-[#0B0B0C]">
                          {row.primary}
                        </div>
                        <div className="truncate text-[12px] text-[#66666B] font-mono tabular-nums mt-0.5">
                          {row.secondary}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[12px] font-medium ${
                          row.accent === 'purple'
                            ? 'text-[#A24CF5]'
                            : row.accent === 'emerald'
                              ? 'text-emerald-700'
                              : 'text-[#66666B]'
                        }`}
                      >
                        {row.status}
                      </span>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Center Panel: Cascading Vertical Trigger -> Action -> Result Node Flowchart */}
          <div className="lg:col-span-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={`nodes-${current.id}`}
                initial={prefersReduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
                className="flex flex-col items-center"
              >
                {current.nodes.map((node, index) => {
                  const Icon = node.icon;
                  return (
                    <React.Fragment key={node.id}>
                      <motion.div
                        initial={prefersReduced ? false : { opacity: 0, y: 16 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.34,
                          delay: index * 0.08,
                          ease: EDITORIAL_EASE,
                        }}
                        className="w-full rounded-[22px] border border-white/85 bg-white/95 p-5 shadow-[0_18px_40px_rgba(24,20,38,0.08)] flex items-start gap-4"
                      >
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border ${NODE_ICON_TONE[node.tone]}`}
                        >
                          <Icon className="h-5 w-5" strokeWidth={1.85} />
                        </span>
                        <div className="min-w-0 space-y-1">
                          <div className="text-[14px] font-medium leading-snug text-[#0B0B0C]">
                            {node.label}
                          </div>
                          <div className="text-[12px] leading-relaxed text-[#66666B]">
                            {node.sublabel}
                          </div>
                        </div>
                      </motion.div>

                      {index < current.nodes.length - 1 && (
                        <motion.div
                          aria-hidden="true"
                          initial={prefersReduced ? false : { opacity: 0, scale: 0.6 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{
                            duration: 0.24,
                            delay: index * 0.08 + 0.06,
                            ease: EDITORIAL_EASE,
                          }}
                          className="my-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/80 text-[#0B0B0C]/70 shadow-xs"
                        >
                          <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
                        </motion.div>
                      )}
                    </React.Fragment>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Right Panel: Desktop Vertical Tab Selector with gliding pill */}
          <div
            role="tablist"
            aria-label="Workflow views"
            className="hidden lg:col-span-2 lg:flex lg:flex-col lg:gap-3"
          >
            {SHOWCASE_CONFIGS.map((tab) => {
              const selected = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative w-full rounded-[16px] px-5 py-4 text-center text-[15px] font-medium transition-colors duration-200 whitespace-nowrap ${
                    selected
                      ? 'text-[#0B0B0C]'
                      : 'bg-white/35 text-[#0B0B0C]/75 hover:bg-white/60'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="workflow-tab-desktop"
                      transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                      className="absolute inset-0 rounded-[16px] bg-white shadow-[0_14px_30px_rgba(0,0,0,0.08)]"
                    />
                  )}
                  <span className="relative z-10">{tab.tabLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </motion.div>
    </section>
  );
};
