import React from 'react';
import {
  BarChart3,
  FileSpreadsheet,
  Languages,
  MessageCircle,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { EDITORIAL_EASE, ScrollReveal, VIEWPORT_CONFIG } from './MotionPrimitives';

const FEATURES = [
  {
    icon: Languages,
    title: 'Hindi/Hinglish voice',
    description:
      'Natural Indian conversational pacing in Hindi, English, and Hinglish that greets each lead respectfully by name.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Auto status in Sheets',
    description:
      'Every completed, busy, or unanswered call writes call status, duration, and AI notes straight back to your Google Sheet row.',
  },
  {
    icon: Sparkles,
    title: 'Interested-lead capture',
    description:
      'Automatic post-call analysis identifies high-intent buyers and logs product or course requests to a dedicated sheet tab.',
  },
  {
    icon: MessageCircle,
    title: 'WhatsApp follow-ups',
    description:
      'Pair your WhatsApp via in-app QR to dispatch post-call follow-ups and background broadcasts with live delivery logs.',
  },
  {
    icon: BarChart3,
    title: 'Transcripts and analytics',
    description:
      'Review turn-by-turn call transcripts, inbound reservations, and category demand ratios in one calm workspace.',
  },
  {
    icon: ShieldCheck,
    title: 'DND and calling-window protection',
    description:
      'Built-in +91 validation, DND/Consent sheet enforcement, and duplicate-call guards protect your business compliance.',
  },
] as const;

export const FeatureCards: React.FC = () => {
  const prefersReduced = useReducedMotion();

  return (
    <section
      id="features"
      aria-labelledby="landing-features-heading"
      className="mx-auto max-w-[1320px] px-6 py-[72px] md:py-[96px]"
    >
      <ScrollReveal className="mb-14 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl space-y-3">
          <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-[#A24CF5]">
            Features
          </p>
          <h2 id="landing-features-heading" className="landing-section-title">
            Everything needed for Indian voice outreach.
          </h2>
        </div>
        <p className="max-w-sm text-[15px] leading-relaxed text-[#66666B]">
          Your Google Sheet stays the single source of truth from first dial to confirmed booking.
        </p>
      </ScrollReveal>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((item, idx) => {
          const Icon = item.icon;
          return (
            <motion.article
              key={item.title}
              initial={prefersReduced ? false : { opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              whileHover={prefersReduced ? undefined : { y: -4 }}
              viewport={VIEWPORT_CONFIG}
              transition={{
                duration: 0.45,
                delay: idx * 0.06,
                ease: EDITORIAL_EASE,
              }}
              className="rounded-[24px] border border-black/[0.08] bg-white p-8 space-y-4 transition-shadow duration-200 hover:shadow-[0_18px_40px_rgba(0,0,0,0.05)]"
            >
              <span
                aria-hidden="true"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-black/[0.08] bg-[#F2F2F2] text-[#0B0B0C]"
              >
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <h3 className="font-display text-[22px] font-medium tracking-[-0.025em] text-[#0B0B0C]">
                {item.title}
              </h3>
              <p className="text-[15px] leading-[1.6] text-[#66666B]">{item.description}</p>
            </motion.article>
          );
        })}
      </div>
    </section>
  );
};
