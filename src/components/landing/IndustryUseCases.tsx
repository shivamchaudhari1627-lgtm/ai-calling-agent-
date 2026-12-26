import React, { useState } from 'react';
import { Building2, CalendarCheck, GraduationCap, Stethoscope, Utensils } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { EDITORIAL_EASE, ScrollReveal, VIEWPORT_CONFIG } from './MotionPrimitives';

const INDUSTRIES = [
  {
    id: 'clinics',
    label: 'Clinics & Diagnostics',
    icon: Stethoscope,
    headline: '24/7 inbound appointment desk and lab test reminders.',
    description:
      'Patients dialing your Plivo number book OPD slots or home sample pickups in Hindi or English without waiting on hold, while staff see every booking synced directly in Google Sheets.',
    samplePrompt:
      'Namaste! Apex Diagnostics par call karne ke liye thank you. Kya aap aaj appointment book karna chahte hain?',
    sheetColumns: ['Patient Name', 'Test / Doctor', 'Preferred Slot', 'Booking Status'],
  },
  {
    id: 'education',
    label: 'Education & Coaching',
    icon: GraduationCap,
    headline: 'Instant counselling callbacks for every admission enquiry.',
    description:
      'Qualify B.Tech, MBA, or coaching leads within minutes of form submission, capture 12th stream or budget details, and trigger brochure delivery over WhatsApp.',
    samplePrompt:
      'Namaste Aarav ji! Parul Admissions desk se baat ho rahi hai — aapne B.Tech Computer Science ke liye enquire kiya tha?',
    sheetColumns: ['Student Name', 'Course Interest', 'Call Summary', 'WhatsApp Sent'],
  },
  {
    id: 'hospitality',
    label: 'Restaurants & Reservations',
    icon: Utensils,
    headline: 'Confirm table reservations and takeaway orders automatically.',
    description:
      'Answer peak-hour dining calls simultaneously, quote only approved menu items and seating windows, and store every table booking or food order cleanly.',
    samplePrompt:
      'Hello! Thank you for calling Vaani Bistro. Would you like to reserve a table or place a pickup order today?',
    sheetColumns: ['Guest Name', 'Table / Order', 'Party Size / Items', 'Time Slot'],
  },
  {
    id: 'b2b',
    label: 'B2B & Equipment Sales',
    icon: Building2,
    headline: 'Filter unqualified leads before your closing team dials.',
    description:
      'Verify delivery timelines, equipment quantities, and purchase intent across hundreds of sheet rows while surfacing high-priority buyers in Interest Analytics.',
    samplePrompt:
      'Namaste! Kya aap apne commercial gym setup ke liye cardio equipment quote aur catalogue lena chahenge?',
    sheetColumns: ['Contact & Company', 'Equipment Category', 'Interest Level', 'Follow-up Note'],
  },
] as const;

export const IndustryUseCases: React.FC = () => {
  const [selectedId, setSelectedId] = useState<(typeof INDUSTRIES)[number]['id']>('clinics');
  const prefersReduced = useReducedMotion();
  const active = INDUSTRIES.find((i) => i.id === selectedId) || INDUSTRIES[0];
  const ActiveIcon = active.icon;

  return (
    <section
      id="use-cases"
      aria-labelledby="landing-use-cases-heading"
      className="mx-auto max-w-[1320px] px-6 py-[72px] md:py-[112px]"
    >
      <ScrollReveal className="mb-12 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl space-y-3">
          <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-[#A24CF5]">
            Use cases
          </p>
          <h2 id="landing-use-cases-heading" className="landing-section-title">
            Built for how Indian businesses call.
          </h2>
        </div>
        <p className="max-w-sm text-[15px] leading-relaxed text-[#66666B]">
          Select a workflow below to preview how VaaniDial adapts its voice script and Google Sheet schema.
        </p>
      </ScrollReveal>

      {/* Industry Selector Tabs */}
      <motion.div
        role="tablist"
        aria-label="Business verticals"
        initial={prefersReduced ? false : { opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={VIEWPORT_CONFIG}
        transition={{ duration: 0.45, ease: EDITORIAL_EASE }}
        className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {INDUSTRIES.map((ind) => {
          const Icon = ind.icon;
          const isSelected = ind.id === selectedId;
          return (
            <button
              key={ind.id}
              role="tab"
              type="button"
              aria-selected={isSelected}
              onClick={() => setSelectedId(ind.id)}
              className={`relative flex items-center gap-3 rounded-[18px] border px-5 py-4 text-left text-[14px] font-medium transition-colors ${
                isSelected
                  ? 'border-transparent text-[#0B0B0C]'
                  : 'border-black/[0.08] bg-white/65 text-[#66666B] hover:bg-white hover:text-[#0B0B0C]'
              }`}
            >
              {isSelected && (
                <motion.span
                  layoutId="industry-tab-active"
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="absolute inset-0 rounded-[18px] border border-[#A24CF5] bg-white shadow-[0_12px_30px_rgba(162,76,245,0.08)]"
                />
              )}
              <Icon
                className={`relative z-10 h-4 w-4 shrink-0 ${
                  isSelected ? 'text-[#A24CF5]' : 'text-[#66666B]'
                }`}
                aria-hidden="true"
              />
              <span className="relative z-10 truncate">{ind.label}</span>
            </button>
          );
        })}
      </motion.div>

      {/* Selected Vertical Preview Panel */}
      <ScrollReveal delay={0.08} y={20}>
        <AnimatePresence mode="wait">
          <motion.div
            key={active.id}
            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
            className="rounded-[28px] border border-black/[0.08] bg-white p-8 sm:p-10 lg:p-12"
          >
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-7 space-y-5">
                <div className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[#A24CF5]">
                  <ActiveIcon className="h-4 w-4" aria-hidden="true" />
                  <span>{active.label}</span>
                </div>
                <h3 className="font-display text-[28px] sm:text-[36px] font-normal tracking-[-0.03em] leading-[1.06] text-[#0B0B0C]">
                  {active.headline}
                </h3>
                <p className="max-w-2xl text-[15px] leading-[1.65] text-[#66666B]">
                  {active.description}
                </p>
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-[20px] border border-black/[0.08] bg-[#F2F2F2] p-5 space-y-2">
                  <div className="text-[12px] font-medium text-[#66666B]">
                    Sample opening line
                  </div>
                  <p className="text-[14px] leading-relaxed text-[#0B0B0C]">
                    &ldquo;{active.samplePrompt}&rdquo;
                  </p>
                </div>

                <div className="rounded-[20px] border border-black/[0.08] bg-[#FAFAFA] p-5 space-y-3">
                  <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666B]">
                    <CalendarCheck className="h-3.5 w-3.5 text-[#A24CF5]" aria-hidden="true" />
                    <span>Columns captured in Google Sheets</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[13px] text-[#0B0B0C]">
                    {active.sheetColumns.map((col, idx) => (
                      <motion.div
                        key={col}
                        initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.24,
                          delay: idx * 0.045,
                          ease: EDITORIAL_EASE,
                        }}
                        className="rounded-[10px] border border-black/[0.06] bg-white px-3 py-2 font-medium"
                      >
                        {col}
                      </motion.div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </ScrollReveal>
    </section>
  );
};
