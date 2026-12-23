import React, { useState } from 'react';
import { CheckCircle2, Languages, MessageCircle, Mic, PhoneIncoming } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { EDITORIAL_EASE, ScrollReveal, VIEWPORT_CONFIG } from './MotionPrimitives';

type VoiceLangKey = 'Hinglish' | 'Hindi' | 'English';

const VOICE_SCRIPTS: Record<
  VoiceLangKey,
  {
    label: string;
    voicePreset: string;
    turns: ReadonlyArray<{ speaker: 'Agent' | 'Caller'; text: string }>;
    sheetUpdate: { status: string; category: string; note: string };
  }
> = {
  Hinglish: {
    label: 'Hinglish',
    voicePreset: 'Kore · Natural bilingual',
    turns: [
      {
        speaker: 'Agent',
        text: 'Namaste Rahul ji! VaaniDial Fitness se bol rahi hoon — aapne commercial treadmill pricing ke liye enquire kiya tha?',
      },
      {
        speaker: 'Caller',
        text: 'Haanji, humein 2 heavy-duty treadmills chahiye Andheri branch ke liye. Quotation WhatsApp par bhej do.',
      },
      {
        speaker: 'Agent',
        text: 'Bilkul Rahul ji, main abhi WhatsApp par brochure aur price quote send kar rahi hoon. Thank you!',
      },
    ],
    sheetUpdate: {
      status: 'Completed',
      category: 'Cardio Equipment',
      note: 'Interested in 2 treadmills · WhatsApp quote sent',
    },
  },
  Hindi: {
    label: 'Hindi',
    voicePreset: 'Kore · Shuddh conversational',
    turns: [
      {
        speaker: 'Agent',
        text: 'नमस्ते प्रिया जी, आप वाणी बुकिंग डेस्क पर कॉल कर रही हैं। क्या आप आज टेबल रिज़र्व करना चाहती हैं?',
      },
      {
        speaker: 'Caller',
        text: 'जी हाँ, आज शाम 8 बजे 4 लोगों के लिए विंडो टेबल बुक कर दीजिए।',
      },
      {
        speaker: 'Agent',
        text: 'जी बिल्कुल, प्रिया जी के नाम से आज शाम 8 बजे 4 मेहमानों की टेबल कन्फर्म हो गई है।',
      },
    ],
    sheetUpdate: {
      status: 'Confirmed',
      category: 'Reservation',
      note: 'Window table · 4 guests · Tonight 8:00 PM',
    },
  },
  English: {
    label: 'English',
    voicePreset: 'Aoede · Crisp Indian English',
    turns: [
      {
        speaker: 'Agent',
        text: 'Hello Vikram, calling regarding your B.Tech Computer Science enquiry. Would you like our counsellor callback this week?',
      },
      {
        speaker: 'Caller',
        text: 'Yes, please send the fee structure on WhatsApp and book a counselling slot for Saturday 11 AM.',
      },
      {
        speaker: 'Agent',
        text: 'Done Vikram. I have logged Saturday 11 AM and queued the fee brochure on WhatsApp.',
      },
    ],
    sheetUpdate: {
      status: 'Completed',
      category: 'Engineering & Tech',
      note: 'High intent · Saturday 11 AM slot + WhatsApp brochure',
    },
  },
};

export const ChannelMatrix: React.FC = () => {
  const [selectedLang, setSelectedLang] = useState<VoiceLangKey>('Hinglish');
  const prefersReduced = useReducedMotion();
  const script = VOICE_SCRIPTS[selectedLang];

  return (
    <section
      id="voice-channels"
      aria-labelledby="landing-channels-heading"
      className="mx-auto max-w-[1320px] px-6 py-[72px] md:py-[112px]"
    >
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-center">
        {/* Left: Editorial copy + interactive language switcher */}
        <ScrollReveal x={-16} y={14} className="lg:col-span-5 space-y-6">
          <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-[#A24CF5]">
            Multilingual voice AI
          </p>
          <h2 id="landing-channels-heading" className="landing-section-title">
            Speaks how your customers actually speak.
          </h2>
          <p className="text-[15px] leading-[1.65] text-[#66666B]">
            Switch effortlessly between Hindi, English, and Hinglish mid-call. Every completed turn updates your Google Sheet and prepares instant WhatsApp follow-ups without manual data entry.
          </p>

          <div className="space-y-2.5 pt-2">
            <div className="text-[12px] font-medium text-[#66666B]">Preview live sample transcript</div>
            <div
              role="tablist"
              aria-label="Voice script language"
              className="inline-flex items-center gap-1 rounded-[14px] border border-black/[0.08] bg-white p-1"
            >
              {(['Hinglish', 'Hindi', 'English'] as const).map((lang) => {
                const active = selectedLang === lang;
                return (
                  <button
                    key={lang}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => setSelectedLang(lang)}
                    className={`relative rounded-[10px] px-4 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                      active ? 'text-white' : 'text-[#66666B] hover:text-[#0B0B0C]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="channel-lang-pill"
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        className="absolute inset-0 rounded-[10px] bg-[#0B0B0C]"
                      />
                    )}
                    <span className="relative z-10">{lang}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 border-t border-black/[0.08] pt-6 text-[13px]">
            <div className="flex items-start gap-2.5">
              <PhoneIncoming className="mt-0.5 h-4 w-4 shrink-0 text-[#A24CF5]" aria-hidden="true" />
              <div>
                <div className="font-medium text-[#0B0B0C]">Inbound &amp; Outbound</div>
                <div className="text-[#66666B]">One Exotel line, dual modes</div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#A24CF5]" aria-hidden="true" />
              <div>
                <div className="font-medium text-[#0B0B0C]">WhatsApp QR Sync</div>
                <div className="text-[#66666B]">Automatic post-call receipts</div>
              </div>
            </div>
          </div>
        </ScrollReveal>

        {/* Right: Custom Interactive Voice Conversation + Live Sheet Row Card */}
        <ScrollReveal delay={0.08} y={24} className="lg:col-span-7">
          <div className="rounded-[28px] border border-black/[0.08] bg-white p-6 sm:p-8 shadow-[0_24px_60px_rgba(0,0,0,0.05)] space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] pb-4">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#A24CF5]/10 text-[#A24CF5]"
                >
                  <Mic className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-[14px] font-medium text-[#0B0B0C]">
                    {script.label} Voice Conversation
                  </div>
                  <div className="text-[12px] text-[#66666B]">{script.voicePreset}</div>
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#66666B]">
                <Languages className="h-3.5 w-3.5 text-[#A24CF5]" aria-hidden="true" />
                <span>Sample call flow</span>
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={selectedLang}
                initial={prefersReduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
                className="space-y-3.5"
              >
                {script.turns.map((turn, idx) => (
                  <motion.div
                    key={idx}
                    initial={
                      prefersReduced
                        ? false
                        : { opacity: 0, x: turn.speaker === 'Caller' ? 14 : -14, y: 6 }
                    }
                    whileInView={{ opacity: 1, x: 0, y: 0 }}
                    viewport={VIEWPORT_CONFIG}
                    transition={{
                      duration: 0.34,
                      delay: idx * 0.08,
                      ease: EDITORIAL_EASE,
                    }}
                    className={`flex ${turn.speaker === 'Caller' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-[18px] px-4 py-3 text-[14px] leading-relaxed ${
                        turn.speaker === 'Agent'
                          ? 'border border-black/[0.08] bg-[#F2F2F2] text-[#0B0B0C]'
                          : 'bg-[#0B0B0C] text-white'
                      }`}
                    >
                      <div
                        className={`mb-1 text-[11px] font-medium ${
                          turn.speaker === 'Agent' ? 'text-[#A24CF5]' : 'text-white/70'
                        }`}
                      >
                        {turn.speaker === 'Agent' ? 'VaaniDial AI' : 'Customer'}
                      </div>
                      <p>{turn.text}</p>
                    </div>
                  </motion.div>
                ))}

                {/* Simulated Google Sheet row output */}
                <motion.div
                  initial={prefersReduced ? false : { opacity: 0, y: 8, scale: 0.98 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={VIEWPORT_CONFIG}
                  transition={{ duration: 0.35, delay: 0.26, ease: EDITORIAL_EASE }}
                  className="mt-4 rounded-[18px] border border-emerald-500/25 bg-emerald-50/70 p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-emerald-700"
                      aria-hidden="true"
                    />
                    <span className="truncate text-[13px] font-medium text-[#0B0B0C]">
                      Sheet Synced: {script.sheetUpdate.note}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[12px] font-mono text-emerald-800 shrink-0">
                    <span>{script.sheetUpdate.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>{script.sheetUpdate.category}</span>
                  </div>
                </motion.div>
              </motion.div>
            </AnimatePresence>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
};
