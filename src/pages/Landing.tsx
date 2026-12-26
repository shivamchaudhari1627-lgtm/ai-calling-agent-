import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { SmokeCloudCanvas } from '../components/landing/SmokeCloudCanvas';
import { VocalHorizon } from '../components/landing/VoiceSculptures';
import {
  CursiveDraw,
  MaskedLine,
  ScrollVoiceRibbon,
} from '../components/landing/FlowMotion';
import { Navbar } from '../components/landing/Navbar';
import { DemoModal } from '../components/landing/DemoModal';
import { EDITORIAL_EASE } from '../components/landing/MotionPrimitives';

const BelowFoldSections = lazy(() => import('../components/landing/BelowFoldSections'));

const HERO_CURSIVE_WORDS = ['naturally', 'fluently', 'effortlessly', '24 / 7'];

interface LandingProps {
  isSigningIn: boolean;
  isSignedIn: boolean;
  onOpenAuthModal: () => void;
  onEnterDashboard: () => void;
  onNotify?: (toast: {
    tone: 'success' | 'error' | 'info' | 'warning';
    title: string;
    message?: string;
  }) => void;
}

export const Landing: React.FC<LandingProps> = ({
  isSigningIn,
  isSignedIn,
  onOpenAuthModal,
  onEnterDashboard,
  onNotify,
}) => {
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [wordIdx, setWordIdx] = useState(0);
  const heroRef = useRef<HTMLElement | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const prefersReduced = useReducedMotion();

  // Paced cinematic scroll strictly scoped to the landing page (~60% traverse speed).
  // Destroys cleanly when entering the authenticated dashboard or when reduced-motion is enabled.
  useEffect(() => {
    if (prefersReduced) return;
    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.085,
      wheelMultiplier: 0.6,
      touchMultiplier: 0.6,
      smoothWheel: true,
      anchors: true,
      prevent: (node) =>
        Boolean(node.closest('[role="dialog"], [data-lenis-prevent]')),
    });
    lenisRef.current = lenis;
    return () => {
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [prefersReduced]);

  useEffect(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;
    if (demoModalOpen) lenis.stop();
    else lenis.start();
  }, [demoModalOpen]);

  const [showLoader, setShowLoader] = useState(() => !prefersReduced);
  const [revealed, setRevealed] = useState(() => Boolean(prefersReduced));

  useEffect(() => {
    if (prefersReduced) {
      setShowLoader(false);
      setRevealed(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setRevealed(true);
      window.setTimeout(() => setShowLoader(false), 160);
    }, 520);
    return () => window.clearTimeout(timer);
  }, [prefersReduced]);

  useEffect(() => {
    if (prefersReduced) return;
    const t = setInterval(() => setWordIdx((i) => (i + 1) % HERO_CURSIVE_WORDS.length), 3000);
    return () => clearInterval(t);
  }, [prefersReduced]);

  const { scrollYProgress: pageProgress } = useScroll();
  const smoothProgress = useSpring(pageProgress, { stiffness: 160, damping: 28 });

  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });

  const copyY = useTransform(heroScroll, [0, 1], [0, -70]);
  const waveY = useTransform(heroScroll, [0, 1], [0, -48]);
  const waveScale = useTransform(heroScroll, [0, 1], [1, 1.18]);
  const heroOpacity = useTransform(heroScroll, [0, 0.72, 1], [1, 0.6, 0]);

  const handleAuthAction = () => {
    if (isSignedIn) onEnterDashboard();
    else onOpenAuthModal();
  };

  return (
    <MotionConfig reducedMotion="user">
      <div id="top" className="bb-landing bb-grain relative min-h-screen text-white overflow-x-clip">
        {/* Flowing crimson-amber smoke: vivid in Hero -> obsidian calm in middle -> returns at end */}
        <SmokeCloudCanvas />

        {/* Unbroken scroll-drawn voice thread weaving through every section */}
        <ScrollVoiceRibbon />

        {/* Subtle scroll progress hairline */}
        <motion.div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-50 h-[1.5px] origin-left bg-gradient-to-r from-[#FF4D1C] via-[#FFA67A] to-white pointer-events-none"
          style={{ scaleX: prefersReduced ? 0 : smoothProgress }}
        />

        {/* Brief calm dissolve veil */}
        <AnimatePresence>
          {showLoader && (
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#060303]"
            >
              <span className="vd-cursive text-[30px] tracking-[-0.02em]">VaaniDial</span>
            </motion.div>
          )}
        </AnimatePresence>

        <Navbar
          isSignedIn={isSignedIn}
          isSigningIn={isSigningIn}
          onAuthAction={handleAuthAction}
          onOpenDemoModal={() => setDemoModalOpen(true)}
        />

        <main className="relative z-10">
          {/* HERO — Kinetic masked typography + cursive ink draw + scroll-scaled silk wave */}
          <section
            ref={heroRef}
            aria-label="VaaniDial introduction"
            className="relative flex min-h-screen w-full items-center pt-24 pb-20"
          >
            <motion.div
              style={prefersReduced ? undefined : { opacity: heroOpacity }}
              className="mx-auto w-full max-w-[1320px] px-6 sm:px-10 lg:px-12"
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-14 lg:gap-10 items-center">
                <motion.div
                  style={prefersReduced ? undefined : { y: copyY }}
                  className="lg:col-span-6 space-y-6"
                >
                  <div className="flex items-center gap-2.5 text-[14px] text-white/62 h-9">
                    <span className="text-[15px] text-white/68">Calls that respond</span>
                    <AnimatePresence mode="wait">
                      <motion.span
                        key={HERO_CURSIVE_WORDS[wordIdx]}
                        initial={prefersReduced ? false : { clipPath: 'inset(0% 100% 0% 0%)', opacity: 0.2 }}
                        animate={{ clipPath: 'inset(0% 0% 0% 0%)', opacity: 1 }}
                        exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.5, ease: EDITORIAL_EASE }}
                        onPointerMove={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          e.currentTarget.style.setProperty('--mx', `${(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100).toFixed(1)}%`);
                          e.currentTarget.style.setProperty('--my', `${(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100).toFixed(1)}%`);
                        }}
                        className="vd-cursive text-[18px] sm:text-[20px]"
                      >
                        {HERO_CURSIVE_WORDS[wordIdx]}
                      </motion.span>
                    </AnimatePresence>
                  </div>

                  <h1 className="font-display text-[48px] sm:text-[66px] lg:text-[78px] font-medium tracking-[-0.042em] leading-[1.02] text-white">
                    <MaskedLine immediate ready={revealed} delay={0.08}>
                      Speak once.
                    </MaskedLine>
                    <MaskedLine immediate ready={revealed} delay={0.2}>
                      <CursiveDraw immediate ready={revealed} delay={0.34} className="text-[0.98em] pr-1">
                        Close
                      </CursiveDraw>{' '}
                      <span className="vd-editorial-italic text-[0.96em] text-white/92">everywhere.</span>
                    </MaskedLine>
                  </h1>

                  <motion.p
                    initial={prefersReduced ? false : { opacity: 0, y: 16 }}
                    animate={revealed ? { opacity: 1, y: 0 } : undefined}
                    transition={{ duration: 0.8, delay: 0.34, ease: EDITORIAL_EASE }}
                    className="max-w-[44ch] text-[15.5px] sm:text-[16.5px] leading-[1.64] text-white/74"
                  >
                    From a single Google Sheet, VaaniDial calls every lead in Hindi, English, and Hinglish — handles inbound bookings 24/7, and sends WhatsApp &amp; email follow-ups automatically.
                  </motion.p>

                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                    animate={revealed ? { opacity: 1, y: 0 } : undefined}
                    transition={{ duration: 0.7, delay: 0.46, ease: EDITORIAL_EASE }}
                    className="flex flex-wrap items-center gap-6 pt-2"
                  >
                    <button
                      type="button"
                      onClick={() => setDemoModalOpen(true)}
                      className="group inline-flex h-12 items-center gap-2 rounded-full bg-white px-7 text-[14px] font-medium text-[#080403] hover:bg-[#FFE6D6] transition-colors"
                    >
                      <span>Book a live demo</span>
                      <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </button>

                    <button
                      type="button"
                      onClick={handleAuthAction}
                      className="inline-flex h-12 items-center gap-1.5 text-[14px] text-white/82 hover:text-white transition-colors"
                    >
                      <span>{isSignedIn ? 'Open Dashboard' : 'Sign in'}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-white/50" />
                    </button>
                  </motion.div>
                </motion.div>

                {/* Right: Borderless silk wave gliding & scaling into the flow thread on scroll */}
                <motion.div
                  style={prefersReduced ? undefined : { y: waveY, scale: waveScale }}
                  initial={prefersReduced ? false : { opacity: 0 }}
                  animate={revealed ? { opacity: 1 } : undefined}
                  transition={{ duration: 1.0, delay: 0.25, ease: EDITORIAL_EASE }}
                  className="lg:col-span-6 flex items-center justify-center will-change-transform"
                >
                  <VocalHorizon variant="hero" />
                </motion.div>
              </div>
            </motion.div>

            {/* Quiet minimal scroll cue */}
            <motion.a
              href="#problem"
              aria-label="Scroll to explore"
              initial={prefersReduced ? false : { opacity: 0 }}
              animate={revealed ? { opacity: 0.58 } : undefined}
              transition={{ delay: 0.85, duration: 0.7 }}
              className="absolute bottom-8 left-1/2 -translate-x-1/2 text-white/60 hover:text-white transition-colors"
            >
              <motion.div
                animate={prefersReduced ? undefined : { y: [0, 5, 0] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              >
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </motion.div>
            </motion.a>
          </section>

          <Suspense fallback={<div className="h-24" />}>
            <BelowFoldSections
              isSignedIn={isSignedIn}
              onAuthAction={handleAuthAction}
              onOpenDemoModal={() => setDemoModalOpen(true)}
            />
          </Suspense>
        </main>

        <DemoModal
          open={demoModalOpen}
          onClose={() => setDemoModalOpen(false)}
          onSuccess={({ name, business }) => {
            onNotify?.({
              tone: 'success',
              title: 'Demo request submitted',
              message: `Thanks ${name} — our team will reach out to ${business} shortly.`,
            });
          }}
        />
      </div>
    </MotionConfig>
  );
};
