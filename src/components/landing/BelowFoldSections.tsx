import React, { useState } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { WorkflowShowcase } from './WorkflowShowcase';
import { ChannelMatrix } from './ChannelMatrix';
import { FeatureCards } from './FeatureCards';
import { IndustryUseCases } from './IndustryUseCases';
import { CallVolumeEstimator } from './CallVolumeEstimator';
import { PricingCards } from './PricingCards';
import { FaqAccordion } from './FaqAccordion';
import { EDITORIAL_EASE, ScrollReveal, VIEWPORT_CONFIG } from './MotionPrimitives';

const HOW_IT_WORKS_STEPS = [
  {
    number: '01',
    title: 'Connect your Google Sheet',
    description:
      'Sign in with Google and link your existing spreadsheet. VaaniDial maps customer names, phone numbers, and DND columns without CSV imports.',
  },
  {
    number: '02',
    title: 'Choose voice and language',
    description:
      'Pick Hindi, English, or Hinglish, customize your outbound or inbound booking script, and preview live voice conversations in your browser.',
  },
  {
    number: '03',
    title: 'Start calling',
    description:
      'Launch verified call queues or answer live inbound calls on your ExoPhone while VaaniDial updates Sheets and sends WhatsApp follow-ups.',
  },
] as const;

interface BelowFoldSectionsProps {
  isSignedIn: boolean;
  onAuthAction: () => void;
  onOpenDemoModal: () => void;
}

const BelowFoldSections: React.FC<BelowFoldSectionsProps> = ({
  isSignedIn,
  onAuthAction,
  onOpenDemoModal,
}) => {
  const [legalDialog, setLegalDialog] = useState<'privacy' | 'terms' | 'contact' | null>(null);
  const prefersReduced = useReducedMotion();

  return (
    <div className="bg-[#F2F2F2] text-[#0B0B0C]">
      {/* 1. Interactive Workflows Pastel Showcase */}
      <WorkflowShowcase />

      {/* 2. How it works (3 large numbered rows with sweeping hairline dividers) */}
      <section
        id="how-it-works"
        aria-labelledby="landing-how-heading"
        className="mx-auto max-w-[1320px] px-6 py-[72px] md:py-[112px]"
      >
        <ScrollReveal className="mb-14 max-w-2xl space-y-3">
          <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-[#A24CF5]">
            How it works
          </p>
          <h2 id="landing-how-heading" className="landing-section-title">
            Three quiet steps from spreadsheet row to booked call.
          </h2>
        </ScrollReveal>

        <div className="relative">
          <motion.div
            aria-hidden="true"
            initial={prefersReduced ? false : { scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={VIEWPORT_CONFIG}
            transition={{ duration: 0.6, ease: EDITORIAL_EASE }}
            className="h-px w-full origin-left bg-black/[0.08]"
          />

          {HOW_IT_WORKS_STEPS.map((item, idx) => (
            <div key={item.number} className="relative py-10 md:py-12">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-baseline md:gap-8">
                <motion.div
                  initial={prefersReduced ? false : { opacity: 0, x: -18 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={VIEWPORT_CONFIG}
                  transition={{
                    duration: 0.45,
                    delay: idx * 0.04,
                    ease: EDITORIAL_EASE,
                  }}
                  className="md:col-span-2"
                >
                  <span className="font-display text-[44px] md:text-[56px] font-normal tracking-[-0.03em] text-[#0B0B0C] tabular-nums leading-none">
                    {item.number}
                  </span>
                </motion.div>

                <motion.div
                  initial={prefersReduced ? false : { opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={VIEWPORT_CONFIG}
                  transition={{
                    duration: 0.48,
                    delay: idx * 0.04 + 0.06,
                    ease: EDITORIAL_EASE,
                  }}
                  className="md:col-span-4"
                >
                  <h3 className="font-display text-[24px] md:text-[28px] font-normal tracking-[-0.03em] text-[#0B0B0C] leading-[1.1]">
                    {item.title}
                  </h3>
                </motion.div>

                <motion.div
                  initial={prefersReduced ? false : { opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={VIEWPORT_CONFIG}
                  transition={{
                    duration: 0.5,
                    delay: idx * 0.04 + 0.12,
                    ease: EDITORIAL_EASE,
                  }}
                  className="md:col-span-6"
                >
                  <p className="max-w-xl text-[15px] leading-[1.65] text-[#66666B]">
                    {item.description}
                  </p>
                </motion.div>
              </div>

              <motion.div
                aria-hidden="true"
                initial={prefersReduced ? false : { scaleX: 0 }}
                whileInView={{ scaleX: 1 }}
                viewport={VIEWPORT_CONFIG}
                transition={{
                  duration: 0.6,
                  delay: 0.08,
                  ease: EDITORIAL_EASE,
                }}
                className="mt-10 md:mt-12 h-px w-full origin-left bg-black/[0.08]"
              />
            </div>
          ))}
        </div>
      </section>

      {/* 3. Multilingual Hinglish/Hindi/English Live Transcript Switcher */}
      <ChannelMatrix />

      {/* 4. Features (6 white rounded cards) */}
      <FeatureCards />

      {/* 5. Industry Use Cases Showcase */}
      <IndustryUseCases />

      {/* 6. Interactive Call Volume & Hours Saved Estimator */}
      <CallVolumeEstimator onOpenDemoModal={onOpenDemoModal} />

      {/* 7. Pricing (3 plan cards + Monthly/Annual toggle) */}
      <PricingCards
        isSignedIn={isSignedIn}
        onAuthAction={onAuthAction}
        onOpenDemoModal={onOpenDemoModal}
      />

      {/* 8. Frequently Asked Questions */}
      <FaqAccordion />

      {/* 9. Final CTA */}
      <section
        aria-labelledby="landing-final-cta-heading"
        className="mx-auto max-w-[1320px] px-6 py-[112px] md:py-[148px]"
      >
        <motion.div
          aria-hidden="true"
          initial={prefersReduced ? false : { scaleX: 0 }}
          whileInView={{ scaleX: 1 }}
          viewport={VIEWPORT_CONFIG}
          transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
          className="h-px w-full origin-left bg-black/[0.08]"
        />
        <div className="flex flex-col items-start gap-8 pt-16 md:flex-row md:items-end md:justify-between md:pt-20">
          <ScrollReveal y={22}>
            <h2
              id="landing-final-cta-heading"
              className="landing-headline max-w-[15ch] text-balance"
            >
              Ready to put your calling on autopilot?
            </h2>
          </ScrollReveal>

          <ScrollReveal delay={0.08} y={18} className="w-full shrink-0 md:w-auto">
            <motion.button
              type="button"
              whileHover={prefersReduced ? undefined : { y: -1 }}
              whileTap={prefersReduced ? undefined : { scale: 0.985 }}
              onClick={onOpenDemoModal}
              className="w-full md:w-auto rounded-[14px] bg-[#A24CF5] px-[28px] py-[18px] text-[15px] font-medium text-white hover:bg-[#8E37E2] transition-colors whitespace-nowrap"
            >
              Request a demo
            </motion.button>
          </ScrollReveal>
        </div>
      </section>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-black/[0.08] bg-[#F2F2F2]">
        <ScrollReveal y={14} className="mx-auto max-w-[1320px] px-6 py-12 space-y-8">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3 text-[13px] text-[#66666B]">
              <span className="font-display font-medium uppercase tracking-[0.14em] text-[#0B0B0C]">
                VAANIDIAL
              </span>
              <span aria-hidden="true">·</span>
              <span>AI voice calling for Indian businesses</span>
            </div>

            <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-6 text-[13px] text-[#66666B]">
              <a href="#workflows" className="hover:text-[#0B0B0C] transition-colors">
                Workflows
              </a>
              <a href="#features" className="hover:text-[#0B0B0C] transition-colors">
                Features
              </a>
              <a href="#use-cases" className="hover:text-[#0B0B0C] transition-colors">
                Use cases
              </a>
              <a href="#pricing" className="hover:text-[#0B0B0C] transition-colors">
                Pricing
              </a>
              <a href="#faq" className="hover:text-[#0B0B0C] transition-colors">
                FAQ
              </a>
            </nav>
          </div>

          <div className="flex flex-col items-start justify-between gap-4 border-t border-black/[0.08] pt-6 text-[13px] text-[#66666B] sm:flex-row sm:items-center">
            <span>© {new Date().getFullYear()} VaaniDial. Built for Google Sheets &amp; Exotel telephony.</span>

            <div className="flex flex-wrap items-center gap-6">
              <button
                type="button"
                onClick={() => setLegalDialog('privacy')}
                className="hover:text-[#0B0B0C] transition-colors"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setLegalDialog('terms')}
                className="hover:text-[#0B0B0C] transition-colors"
              >
                Terms
              </button>
              <button
                type="button"
                onClick={() => setLegalDialog('contact')}
                className="hover:text-[#0B0B0C] transition-colors"
              >
                Contact
              </button>
            </div>
          </div>
        </ScrollReveal>
      </footer>

      {/* Privacy / Terms / Contact Dialog */}
      <AnimatePresence>
        {legalDialog && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="landing-legal-dialog-title"
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setLegalDialog(null);
            }}
          >
            <motion.div
              initial={prefersReduced ? false : { opacity: 0, y: 14, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: 10, scale: 0.98 }}
              transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
              className="w-full max-w-md rounded-[20px] border border-black/[0.08] bg-white p-6 shadow-[0_24px_60px_rgba(0,0,0,0.16)] space-y-4"
            >
              <div className="flex items-center justify-between gap-4">
                <h2
                  id="landing-legal-dialog-title"
                  className="font-display text-[20px] font-medium tracking-[-0.02em] text-[#0B0B0C]"
                >
                  {legalDialog === 'privacy'
                    ? 'Privacy Policy'
                    : legalDialog === 'terms'
                      ? 'Terms of Service'
                      : 'Contact VaaniDial'}
                </h2>
                <button
                  type="button"
                  onClick={() => setLegalDialog(null)}
                  aria-label="Close dialog"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-black/[0.08] text-[#66666B] hover:text-[#0B0B0C]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-[14px] leading-relaxed text-[#66666B]">
                {legalDialog === 'privacy'
                  ? 'VaaniDial keeps your Google Sheets OAuth access token strictly in browser memory and stores operational call logs, inbound bookings, and demo inquiries securely in Cloud Firestore.'
                  : legalDialog === 'terms'
                    ? 'Outbound calls and WhatsApp messages must follow TRAI DND regulations and recipient consent. Built-in DND checks and daily call quotas help enforce compliant calling practices.'
                    : 'Use the Request a demo form to reach our onboarding team for Exotel Voicebot configuration, Hindi/Hinglish script setup, or workspace access.'}
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setLegalDialog(null)}
                  className="rounded-[12px] bg-[#0B0B0C] px-5 py-2.5 text-[13px] font-medium text-white hover:bg-[#232326]"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default BelowFoldSections;
