import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { EDITORIAL_EASE, ScrollReveal } from './MotionPrimitives';

const FAQ_ITEMS = [
  {
    q: 'Do I need to install a separate CRM or export CSV files?',
    a: 'No. Sign in with Google, paste your Google Sheet link, and map your columns once. VaaniDial reads leads directly from your sheet and writes call status, duration, and AI summaries back to each row automatically.',
  },
  {
    q: 'How do outbound and inbound phone calls work in India?',
    a: 'VaaniDial connects directly to Plivo over authenticated bidirectional audio WebSockets. Outbound batches dial verified +91 numbers from your sheet, while inbound callers dialing your Plivo number can book reservations or place product orders around the clock.',
  },
  {
    q: 'Can the AI switch between Hindi, Hinglish, and English?',
    a: 'Yes. You can choose Hindi, English, or Hinglish presets, customize both outbound and inbound greetings, and list authoritative prices or booking slots so the agent responds naturally in the caller’s preferred language.',
  },
  {
    q: 'How does WhatsApp follow-up work without external apps?',
    a: 'Pair your WhatsApp number right inside VaaniDial using the in-app QR link. Post-call confirmations and background broadcasts run safely with jittered pacing and sync delivery results to a WhatsApp Logs tab.',
  },
  {
    q: 'What safeguards prevent DND violations or duplicate calls?',
    a: 'Before every call, the server validates +91 format, checks DND and Consent columns in your sheet, enforces daily concurrency limits, and blocks previously called rows unless an operator explicitly authorizes a retry.',
  },
] as const;

export const FaqAccordion: React.FC = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const prefersReduced = useReducedMotion();

  return (
    <section
      id="faq"
      aria-labelledby="landing-faq-heading"
      className="mx-auto max-w-[1320px] px-6 py-[72px] md:py-[112px]"
    >
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
        <ScrollReveal className="lg:col-span-5 space-y-3">
          <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-[#A24CF5]">
            FAQ
          </p>
          <h2 id="landing-faq-heading" className="landing-section-title">
            Common questions from teams.
          </h2>
          <p className="max-w-sm text-[15px] leading-relaxed text-[#66666B]">
            Everything you need to know about Google Sheets sync, Plivo numbers, and WhatsApp automation.
          </p>
        </ScrollReveal>

        <ScrollReveal delay={0.08} className="lg:col-span-7 border-t border-black/[0.08]">
          {FAQ_ITEMS.map((item, index) => {
            const isOpen = openIndex === index;
            return (
              <div key={item.q} className="border-b border-black/[0.08]">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                  className="flex w-full items-center justify-between gap-4 py-6 text-left"
                >
                  <span className="font-display text-[19px] sm:text-[21px] font-normal tracking-[-0.02em] text-[#0B0B0C]">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-[#66666B] transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-[#A24CF5]' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={prefersReduced ? false : { height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={prefersReduced ? undefined : { height: 0, opacity: 0 }}
                      transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
                      className="overflow-hidden"
                    >
                      <div className="pb-6 pr-8">
                        <p className="text-[15px] leading-[1.65] text-[#66666B]">{item.a}</p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </ScrollReveal>
      </div>
    </section>
  );
};
