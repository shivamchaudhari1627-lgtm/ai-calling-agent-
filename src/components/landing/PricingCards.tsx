import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { EDITORIAL_EASE, ScrollReveal, VIEWPORT_CONFIG } from './MotionPrimitives';

// TODO: replace with real pricing before public billing launch.
const PRICING_PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    tagline: 'For clinics and local sales desks',
    monthlyPrice: '₹4,999',
    annualPrice: '₹3,999',
    cadence: '/month',
    highlighted: false,
    items: [
      '1,000 AI voice minutes included',
      'Hindi, English & Hinglish agents',
      '1 Google Sheet workspace sync',
      'Post-call WhatsApp follow-up',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    tagline: 'For admissions & multi-branch teams',
    monthlyPrice: '₹14,999',
    annualPrice: '₹11,999',
    cadence: '/month',
    highlighted: true,
    items: [
      '4,500 AI voice minutes included',
      'Outbound queues & inbound Plivo line',
      'Interested-lead capture & analytics',
      'Background WhatsApp broadcast logs',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'For high-volume call centers',
    monthlyPrice: 'Custom',
    annualPrice: 'Custom',
    cadence: 'annual SLA',
    highlighted: false,
    items: [
      'Dedicated Plivo concurrency channels',
      'Custom voice & script engineering',
      'Firestore audit logs & priority routing',
      'Onboarding & dedicated support',
    ],
  },
] as const;

interface PricingCardsProps {
  onOpenDemoModal: () => void;
  onAuthAction: () => void;
  isSignedIn: boolean;
}

export const PricingCards: React.FC<PricingCardsProps> = ({
  onOpenDemoModal,
  onAuthAction,
  isSignedIn,
}) => {
  const [annual, setAnnual] = useState(false);
  const prefersReduced = useReducedMotion();

  return (
    <section
      id="pricing"
      aria-labelledby="landing-pricing-heading"
      className="mx-auto max-w-[1320px] px-6 py-[72px] md:py-[96px]"
    >
      <ScrollReveal className="mb-14 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div className="max-w-xl space-y-3">
          <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-[#A24CF5]">
            Pricing
          </p>
          <h2 id="landing-pricing-heading" className="landing-section-title">
            Predictable plans as call volume grows.
          </h2>
        </div>

        <div className="flex flex-col items-start gap-2 md:items-end">
          <div
            role="group"
            aria-label="Billing interval"
            className="inline-flex items-center gap-1 rounded-[14px] border border-black/[0.08] bg-white p-1"
          >
            <button
              type="button"
              onClick={() => setAnnual(false)}
              className={`relative rounded-[10px] px-4 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                !annual ? 'text-white' : 'text-[#66666B] hover:text-[#0B0B0C]'
              }`}
            >
              {!annual && (
                <motion.span
                  layoutId="pricing-billing-pill"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="absolute inset-0 rounded-[10px] bg-[#0B0B0C]"
                />
              )}
              <span className="relative z-10">Monthly</span>
            </button>
            <button
              type="button"
              onClick={() => setAnnual(true)}
              className={`relative rounded-[10px] px-4 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                annual ? 'text-white' : 'text-[#66666B] hover:text-[#0B0B0C]'
              }`}
            >
              {annual && (
                <motion.span
                  layoutId="pricing-billing-pill"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="absolute inset-0 rounded-[10px] bg-[#0B0B0C]"
                />
              )}
              <span className="relative z-10">Annual (Save 20%)</span>
            </button>
          </div>
          <p className="text-[12px] text-[#66666B]">
            Indicative plans — request a demo for exact Plivo minute rates.
          </p>
        </div>
      </ScrollReveal>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 items-stretch">
        {PRICING_PLANS.map((plan, idx) => (
          <motion.article
            key={plan.id}
            initial={
              prefersReduced
                ? false
                : { opacity: 0, y: 24, scale: plan.highlighted ? 0.98 : 1 }
            }
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            whileHover={prefersReduced ? undefined : { y: -4 }}
            viewport={VIEWPORT_CONFIG}
            transition={{
              duration: 0.48,
              delay: idx * 0.08,
              ease: EDITORIAL_EASE,
            }}
            className={`flex flex-col justify-between gap-8 rounded-[24px] bg-white p-8 transition-shadow duration-200 hover:shadow-[0_18px_40px_rgba(0,0,0,0.05)] ${
              plan.highlighted
                ? 'border border-[#A24CF5]'
                : 'border border-black/[0.08]'
            }`}
          >
            <div className="space-y-6">
              <div className="space-y-1.5">
                <h3 className="font-display text-[22px] font-medium tracking-[-0.025em] text-[#0B0B0C]">
                  {plan.name}
                </h3>
                <p className="text-[14px] text-[#66666B]">{plan.tagline}</p>
              </div>

              <div className="flex items-baseline gap-2">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={annual ? `${plan.id}-annual` : `${plan.id}-monthly`}
                    initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                    className="font-display text-[40px] font-normal tracking-[-0.03em] text-[#0B0B0C] tabular-nums"
                  >
                    {annual ? plan.annualPrice : plan.monthlyPrice}
                  </motion.span>
                </AnimatePresence>
                <span className="text-[13px] text-[#66666B]">
                  {plan.id === 'enterprise'
                    ? plan.cadence
                    : `${plan.cadence}${annual ? ' · billed annually' : ''}`}
                </span>
              </div>

              <ul className="space-y-3 border-t border-black/[0.08] pt-6 text-[14px] text-[#0B0B0C]">
                {plan.items.map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#A24CF5]"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </div>

            {plan.id === 'enterprise' ? (
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                onClick={onOpenDemoModal}
                className="w-full rounded-[12px] border border-black/[0.12] bg-white px-[20px] py-[12px] text-[14px] font-medium text-[#0B0B0C] hover:border-[#A24CF5] hover:text-[#A24CF5] transition-colors whitespace-nowrap"
              >
                Request a demo
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                onClick={onAuthAction}
                className={`w-full rounded-[12px] px-[20px] py-[12px] text-[14px] font-medium transition-colors whitespace-nowrap ${
                  plan.highlighted
                    ? 'bg-[#A24CF5] text-white hover:bg-[#8E37E2]'
                    : 'border border-[#A24CF5] bg-white text-[#0B0B0C] hover:bg-[#A24CF5]/[0.04]'
                }`}
              >
                {isSignedIn ? 'Open workspace' : 'Get started'}
              </motion.button>
            )}
          </motion.article>
        ))}
      </div>
    </section>
  );
};
