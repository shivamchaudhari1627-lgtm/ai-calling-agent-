import React, { Suspense, lazy, useRef, useState } from 'react';
import {
  MotionConfig,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import { Navbar } from '../components/landing/Navbar';
import { HeroArtwork } from '../components/landing/HeroArtwork';
import { DemoModal } from '../components/landing/DemoModal';
import { EDITORIAL_EASE } from '../components/landing/MotionPrimitives';

const BelowFoldSections = lazy(() => import('../components/landing/BelowFoldSections'));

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
  const heroSectionRef = useRef<HTMLElement | null>(null);
  const prefersReduced = useReducedMotion();

  const { scrollYProgress: pageProgress } = useScroll();
  const smoothPageProgress = useSpring(pageProgress, {
    stiffness: 180,
    damping: 28,
    restDelta: 0.001,
  });

  const { scrollYProgress: heroScrollProgress } = useScroll({
    target: heroSectionRef,
    offset: ['start start', 'end start'],
  });

  const headlineScrollY = useTransform(heroScrollProgress, [0, 1], [0, -34]);
  const headlineScrollOpacity = useTransform(heroScrollProgress, [0, 0.72, 1], [1, 0.88, 0.25]);
  const taglineScrollY = useTransform(heroScrollProgress, [0, 1], [0, -24]);
  const ctaScrollY = useTransform(heroScrollProgress, [0, 1], [0, -18]);

  const handleAuthAction = () => {
    if (isSignedIn) {
      onEnterDashboard();
    } else {
      onOpenAuthModal();
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div id="top" className="landing-shell min-h-screen bg-[#F2F2F2] text-[#0B0B0C] overflow-x-clip">
        {/* Global scroll progress hairline along viewport top */}
        <motion.div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-50 h-[2px] origin-left bg-[#A24CF5] pointer-events-none"
          style={{ scaleX: prefersReduced ? 0 : smoothPageProgress }}
        />

        <Navbar
          isSignedIn={isSignedIn}
          isSigningIn={isSigningIn}
          onAuthAction={handleAuthAction}
          onOpenDemoModal={() => setDemoModalOpen(true)}
        />

        <main>
          {/* =================================================================
              HERO SECTION (min-h-screen, relative, overflow-hidden)
              ================================================================= */}
          <section
            ref={heroSectionRef}
            aria-label="VaaniDial introduction"
            className="relative min-h-screen w-full overflow-hidden bg-[#F2F2F2]"
          >
            {/* Mobile layout (< md): Tagline above artwork, then artwork, then headline & full-width CTA */}
            <div className="flex min-h-screen flex-col justify-between pt-[96px] pb-10 md:hidden">
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.05, ease: EDITORIAL_EASE }}
                className="px-6"
              >
                <p className="landing-tagline">
                  Call your leads in Hindi,
                  <br />
                  no call center needed.
                </p>
              </motion.div>

              <HeroArtwork scrollProgress={heroScrollProgress} />

              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.14, ease: EDITORIAL_EASE }}
                className="px-6 space-y-6"
              >
                <h1 className="landing-headline">
                  AI voice agents
                  <br />
                  that make every
                  <br />
                  call count.
                </h1>

                <p className="max-w-[38ch] text-[15px] leading-[1.55] text-[#66666B]">
                  Qualify leads, book appointments and update your Google Sheet automatically, in Hindi, English and Hinglish.
                </p>

                <motion.button
                  type="button"
                  whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                  onClick={() => setDemoModalOpen(true)}
                  className="w-full rounded-[14px] bg-[#A24CF5] px-[28px] py-[18px] text-[15px] font-medium text-white hover:bg-[#8E37E2] transition-colors"
                >
                  Request a demo
                </motion.button>
              </motion.div>
            </div>

            {/* Desktop & Tablet layout (md+ / 1440 reference) */}
            <div className="hidden md:block relative min-h-screen w-full">
              {/* Background 3D pastel tubes, floating tiles & central glass sphere with scroll parallax */}
              <HeroArtwork scrollProgress={heroScrollProgress} />

              {/* TOP-RIGHT (~63% from left): 2-line tagline */}
              <motion.div
                style={
                  prefersReduced
                    ? undefined
                    : { y: taglineScrollY, opacity: headlineScrollOpacity }
                }
                className="absolute left-[63%] right-6 top-[20%] lg:top-[22%] z-10 max-w-[460px]"
              >
                <motion.p
                  initial={prefersReduced ? false : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.58, delay: 0.12, ease: EDITORIAL_EASE }}
                  className="landing-tagline"
                >
                  Call your leads in Hindi,
                  <br />
                  no call center needed.
                </motion.p>
              </motion.div>

              {/* BOTTOM-LEFT: Huge 3-line editorial H1 with staggered line reveal */}
              <motion.div
                style={
                  prefersReduced
                    ? undefined
                    : { y: headlineScrollY, opacity: headlineScrollOpacity }
                }
                className="absolute bottom-10 left-6 lg:bottom-12 lg:left-10 z-10 max-w-[54%]"
              >
                <h1 className="landing-headline">
                  {['AI voice agents', 'that make every', 'call count.'].map((line, idx) => (
                    <span key={line} className="block overflow-hidden">
                      <motion.span
                        className="block"
                        initial={prefersReduced ? false : { opacity: 0, y: '100%' }}
                        animate={{ opacity: 1, y: '0%' }}
                        transition={{
                          duration: 0.62,
                          delay: 0.06 + idx * 0.09,
                          ease: EDITORIAL_EASE,
                        }}
                      >
                        {line}
                      </motion.span>
                    </span>
                  ))}
                </h1>
              </motion.div>

              {/* BOTTOM-RIGHT (~63% from left): muted 2-line subtext + solid purple CTA */}
              <motion.div
                style={
                  prefersReduced
                    ? undefined
                    : { y: ctaScrollY, opacity: headlineScrollOpacity }
                }
                className="absolute bottom-10 left-[63%] right-6 lg:bottom-12 z-10 max-w-[420px] space-y-5"
              >
                <motion.div
                  initial={prefersReduced ? false : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.58, delay: 0.22, ease: EDITORIAL_EASE }}
                  className="space-y-5"
                >
                  <p className="text-[15px] leading-[1.55] text-[#66666B]">
                    Qualify leads, book appointments and update your Google Sheet automatically, in Hindi, English and Hinglish.
                  </p>

                  <motion.button
                    type="button"
                    whileHover={prefersReduced ? undefined : { y: -1 }}
                    whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                    onClick={() => setDemoModalOpen(true)}
                    className="inline-flex items-center justify-center rounded-[14px] bg-[#A24CF5] px-[28px] py-[18px] text-[15px] font-medium text-white hover:bg-[#8E37E2] transition-colors whitespace-nowrap"
                  >
                    Request a demo
                  </motion.button>
                </motion.div>
              </motion.div>
            </div>
          </section>

          {/* Below-the-fold sections lazy-loaded for snappy first paint */}
          <Suspense
            fallback={
              <div className="mx-auto max-w-[1320px] px-6 py-24 text-[14px] text-[#66666B]">
                Loading workflow details…
              </div>
            }
          >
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
