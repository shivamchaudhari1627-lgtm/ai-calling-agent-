import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Loader2, Menu, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CubeMark } from './IsometricCubes';
import { EDITORIAL_EASE } from './MotionPrimitives';

interface NavbarProps {
  isSignedIn: boolean;
  isSigningIn: boolean;
  onAuthAction: () => void;
  onOpenDemoModal: () => void;
}

const NAV_LINKS = [
  { label: 'Problem', href: '#problem' },
  { label: 'System', href: '#system' },
  { label: 'Process', href: '#process' },
  { label: 'Capabilities', href: '#capabilities' },
];

export const Navbar: React.FC<NavbarProps> = ({
  isSignedIn,
  isSigningIn,
  onAuthAction,
  onOpenDemoModal,
}) => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 80);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-40 transition-all duration-500 ${
        scrolled
          ? 'border-b border-white/[0.08] bg-[#060606]/82 backdrop-blur-xl py-3'
          : 'bg-transparent py-5'
      }`}
    >
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-6 sm:px-10 lg:px-14">
        <a
          href="#top"
          className="inline-flex items-center gap-2 text-white/90 transition-opacity hover:opacity-100 shrink-0"
        >
          <CubeMark className="h-4 w-4 text-white/90" />
          <span className="font-display text-[15px] font-medium tracking-[-0.02em]">
            VaaniDial
          </span>
        </a>

        <nav
          aria-label="Primary navigation"
          className={`hidden md:flex items-center gap-8 transition-opacity duration-500 ${
            scrolled ? 'opacity-100' : 'opacity-72 hover:opacity-100'
          }`}
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-[12.5px] font-normal text-white/75 transition-colors hover:text-white whitespace-nowrap"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Right: ultra-minimal Sign in + underlined Book a call */}
        <div className="hidden md:flex items-center gap-6 shrink-0">
          <button
            type="button"
            onClick={onAuthAction}
            disabled={isSigningIn}
            className="inline-flex items-center gap-1.5 text-[12px] font-normal text-white/75 hover:text-white transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {isSigningIn && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            <span>{isSignedIn ? 'Dashboard' : 'Sign in'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenDemoModal}
            className="bb-cta-link text-[12px]"
          >
            <span>Book a call</span>
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileOpen}
          className="md:hidden inline-flex h-9 w-9 items-center justify-center border border-white/25 bg-black/25 text-white backdrop-blur-md"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {/* Mobile slide-down panel */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
            className="md:hidden mt-3 border-b border-white/12 bg-[#0D0402]/95 px-6 py-5 backdrop-blur-xl"
          >
            <nav className="flex flex-col gap-3 pb-4 border-b border-white/10">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className="py-1 font-display text-lg text-white/85 hover:text-white"
                >
                  {link.label}
                </a>
              ))}
            </nav>
            <div className="pt-4 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onAuthAction();
                }}
                className="inline-flex h-10 items-center justify-center border border-white/20 text-[13px] text-white"
              >
                {isSignedIn ? 'Open Dashboard' : 'Sign in with Google'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenDemoModal();
                }}
                className="inline-flex h-10 items-center justify-center gap-1.5 bg-[#D94E1F] text-[13px] text-white"
              >
                <span>Book a call</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
