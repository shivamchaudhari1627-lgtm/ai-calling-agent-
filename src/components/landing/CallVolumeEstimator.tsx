import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AnimatedCounter, ScrollReveal } from './MotionPrimitives';

interface CallVolumeEstimatorProps {
  onOpenDemoModal: () => void;
}

export const CallVolumeEstimator: React.FC<CallVolumeEstimatorProps> = ({
  onOpenDemoModal,
}) => {
  const [dailyLeads, setDailyLeads] = useState(200);
  const [avgMinutes, setAvgMinutes] = useState(2);
  const prefersReduced = useReducedMotion();

  // Transparent math: 26 working days/month * daily leads * avg call minutes + 1.2 min manual CRM logging saved per call
  const monthlyCalls = dailyLeads * 26;
  const totalCallMinutes = monthlyCalls * avgMinutes;
  const hoursSavedPerMonth = Math.round((monthlyCalls * (avgMinutes + 1.2)) / 60);

  return (
    <section
      aria-labelledby="landing-estimator-heading"
      className="mx-auto max-w-[1320px] px-6 py-[72px] md:py-[112px]"
    >
      <ScrollReveal y={26}>
        <div className="rounded-[32px] border border-black/[0.08] bg-white p-8 sm:p-12 lg:p-14">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-[#A24CF5]">
                Workload estimator
              </p>
              <h2 id="landing-estimator-heading" className="landing-section-title">
                See how many calling hours your team saves.
              </h2>
              <p className="max-w-lg text-[15px] leading-[1.6] text-[#66666B]">
                Slide your typical daily follow-up queue to estimate monthly automated call minutes and manual Google Sheet updates handled by VaaniDial.
              </p>

              <div className="space-y-6 pt-2">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[14px]">
                    <label htmlFor="estimator-daily-leads" className="font-medium text-[#0B0B0C]">
                      Daily outbound &amp; inbound calls
                    </label>
                    <span className="font-mono font-medium text-[#A24CF5] tabular-nums">
                      {dailyLeads} calls / day
                    </span>
                  </div>
                  <input
                    id="estimator-daily-leads"
                    type="range"
                    min={50}
                    max={1000}
                    step={50}
                    value={dailyLeads}
                    onChange={(e) => setDailyLeads(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-[#A24CF5]"
                  />
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[14px]">
                    <span className="font-medium text-[#0B0B0C]">Average conversation length</span>
                    <span className="font-mono font-medium text-[#0B0B0C] tabular-nums">
                      {avgMinutes} min / call
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[1, 2, 3].map((mins) => {
                      const active = avgMinutes === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setAvgMinutes(mins)}
                          className={`relative rounded-[12px] border py-2.5 text-[13px] font-medium transition-colors tabular-nums ${
                            active
                              ? 'border-transparent text-[#0B0B0C]'
                              : 'border-black/[0.08] bg-[#F2F2F2]/60 text-[#66666B] hover:text-[#0B0B0C]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="estimator-mins-pill"
                              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                              className="absolute inset-0 rounded-[12px] border border-[#A24CF5] bg-[#A24CF5]/[0.06]"
                            />
                          )}
                          <span className="relative z-10">
                            {mins} {mins === 1 ? 'minute' : 'minutes'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-[24px] border border-black/[0.08] bg-[#F2F2F2] p-7 sm:p-9 space-y-8">
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <div className="space-y-1">
                    <div className="text-[13px] text-[#66666B]">Monthly automated calls</div>
                    <div className="font-display text-[38px] sm:text-[44px] font-normal tracking-[-0.03em] text-[#0B0B0C] tabular-nums leading-none">
                      <AnimatedCounter value={monthlyCalls} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[13px] text-[#66666B]">Team hours freed / month</div>
                    <div className="font-display text-[38px] sm:text-[44px] font-normal tracking-[-0.03em] text-[#A24CF5] tabular-nums leading-none">
                      <AnimatedCounter
                        value={hoursSavedPerMonth}
                        format={(n) => `${n.toLocaleString('en-IN')} hrs`}
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-black/[0.08] pt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-[13px] text-[#66666B] tabular-nums">
                    Estimated <AnimatedCounter value={totalCallMinutes} /> voice minutes/mo (26 days)
                  </div>
                  <motion.button
                    type="button"
                    whileHover={prefersReduced ? undefined : { y: -1 }}
                    whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                    onClick={onOpenDemoModal}
                    className="rounded-[14px] bg-[#A24CF5] px-[24px] py-[14px] text-[14px] font-medium text-white hover:bg-[#8E37E2] transition-colors whitespace-nowrap shrink-0"
                  >
                    Request a demo
                  </motion.button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
};
