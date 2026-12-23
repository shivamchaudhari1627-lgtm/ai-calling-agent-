import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Menu, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';

interface NavbarProps {
  isSignedIn: boolean;
  isSigningIn: boolean;
  onAuthAction: () => void;
  onOpenDemoModal: () => void;
}

const USE_CASES_ITEMS = [
  { label: 'Workflows & Automation', href: '#workflows' },
  { label: 'Clinics, Edu & Hospitality', href: '#use-cases' },
  { label: 'Hindi & Hinglish Voice', href: '#voice-channels' },
] as const;

const RESOURCES_ITEMS = [
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Frequently Asked Questions', href: '#faq' },
  { label: 'Request a Live Demo', action: 'demo' as const },
] as const;

export const Navbar: React.FC<NavbarProps> = ({
  isSignedIn,
  isSigningIn,
  onAuthAction,
  onOpenDemoModal,
}) => {
  const [scrolled, setScrolled] = useState(false);
  const [openMenu, setOpenMenu] = useState<'use-cases' | 'resources' | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  return (
    <header
      ref={navRef}
      className={`fixed top-0 left-0 right-0 z-40 transition-colors duration-200 ${
        scrolled
          ? 'bg-[#F2F2F2]/85 backdrop-blur-md border-b border-black/[0.08]'
          : 'bg-transparent border-b border-transparent'
      }`}
    >
      <div className="mx-auto flex h-[76px] w-full items-center justify-between gap-6 px-6">
        {/* Left: Original Logo Mark + Small-Caps Wide-Tracked Wordmark */}
        <a
          href="#top"
          aria-label="VaaniDial home"
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 text-[#0B0B0C]"
        >
          <svg
            viewBox="0 0 32 32"
            fill="none"
            className="h-7 w-7 shrink-0"
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
          >
            <circle cx="16" cy="16" r="14" stroke="#0B0B0C" strokeWidth="1.75" />
            <path
              d="M10.5 16V16M13.5 12V20M16.5 9.5V22.5M19.5 13V19M22.5 15V17"
              stroke="#0B0B0C"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-display text-[13px] font-medium uppercase tracking-[0.16em] text-[#0B0B0C]">
            VAANIDIAL
          </span>
        </a>

        {/* Center: 4 Clean Links with Dropdown Chevrons on Use cases & Resources */}
        <nav
          aria-label="Main navigation"
          className="hidden md:flex items-center gap-8 text-[14px] font-normal text-[#0B0B0C]"
        >
          <a
            href="#features"
            className="hover:text-[#A24CF5] transition-colors whitespace-nowrap shrink-0"
          >
            Features
          </a>
          <a
            href="#pricing"
            className="hover:text-[#A24CF5] transition-colors whitespace-nowrap shrink-0"
          >
            Pricing
          </a>

          <div className="relative">
            <button
              type="button"
              aria-expanded={openMenu === 'use-cases'}
              aria-haspopup="true"
              onClick={() =>
                setOpenMenu((prev) => (prev === 'use-cases' ? null : 'use-cases'))
              }
              className="inline-flex items-center gap-1 hover:text-[#A24CF5] transition-colors whitespace-nowrap shrink-0"
            >
              <span>Use cases</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  openMenu === 'use-cases' ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence>
              {openMenu === 'use-cases' && (
                <motion.div
                  role="menu"
                  aria-label="Use cases"
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                  className="absolute left-0 top-full mt-3 w-60 rounded-[14px] border border-black/[0.08] bg-white p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.08)]"
                >
                  {USE_CASES_ITEMS.map((item) => (
                    <a
                      key={item.label}
                      href={item.href}
                      role="menuitem"
                      onClick={() => setOpenMenu(null)}
                      className="block rounded-[10px] px-3.5 py-2.5 text-[13px] text-[#0B0B0C] hover:bg-[#F2F2F2] transition-colors"
                    >
                      {item.label}
                    </a>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="relative">
            <button
              type="button"
              aria-expanded={openMenu === 'resources'}
              aria-haspopup="true"
              onClick={() =>
                setOpenMenu((prev) => (prev === 'resources' ? null : 'resources'))
              }
              className="inline-flex items-center gap-1 hover:text-[#A24CF5] transition-colors whitespace-nowrap shrink-0"
            >
              <span>Resources</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  openMenu === 'resources' ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence>
              {openMenu === 'resources' && (
                <motion.div
                  role="menu"
                  aria-label="Resources"
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                  className="absolute left-0 top-full mt-3 w-56 rounded-[14px] border border-black/[0.08] bg-white p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.08)]"
                >
                  {RESOURCES_ITEMS.map((item) =>
                    'action' in item ? (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenu(null);
                          onOpenDemoModal();
                        }}
                        className="block w-full text-left rounded-[10px] px-3.5 py-2.5 text-[13px] text-[#0B0B0C] hover:bg-[#F2F2F2] transition-colors"
                      >
                        {item.label}
                      </button>
                    ) : (
                      <a
                        key={item.label}
                        href={item.href}
                        role="menuitem"
                        onClick={() => setOpenMenu(null)}
                        className="block rounded-[10px] px-3.5 py-2.5 text-[13px] text-[#0B0B0C] hover:bg-[#F2F2F2] transition-colors"
                      >
                        {item.label}
                      </a>
                    )
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </nav>

        {/* Right: Log in + Outlined Purple Get Started */}
        <div className="flex items-center gap-5 shrink-0">
          <button
            type="button"
            onClick={onAuthAction}
            disabled={isSigningIn}
            className="hidden sm:inline-flex items-center text-[14px] font-normal text-[#0B0B0C] hover:text-[#A24CF5] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isSignedIn ? 'Dashboard' : 'Log in'}
          </button>

          <button
            type="button"
            onClick={onAuthAction}
            disabled={isSigningIn}
            className="hidden sm:inline-flex items-center justify-center rounded-[12px] border border-[#A24CF5] bg-white px-[20px] py-[12px] text-[14px] font-medium text-[#0B0B0C] hover:text-[#A24CF5] hover:bg-[#A24CF5]/[0.04] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isSignedIn ? 'Open workspace' : 'Get started'}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-black/[0.08] bg-white text-[#0B0B0C]"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
            className="md:hidden border-t border-black/[0.08] bg-[#F2F2F2] px-6 py-5 space-y-4"
          >
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1 text-[15px] text-[#0B0B0C]">
              <a
                href="#features"
                onClick={() => setMobileOpen(false)}
                className="py-2.5 border-b border-black/[0.06]"
              >
                Features
              </a>
              <a
                href="#pricing"
                onClick={() => setMobileOpen(false)}
                className="py-2.5 border-b border-black/[0.06]"
              >
                Pricing
              </a>
              <a
                href="#how-it-works"
                onClick={() => setMobileOpen(false)}
                className="py-2.5 border-b border-black/[0.06]"
              >
                Use cases
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenDemoModal();
                }}
                className="py-2.5 text-left"
              >
                Resources · Request a demo
              </button>
            </nav>

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onAuthAction();
                }}
                disabled={isSigningIn}
                className="w-full rounded-[12px] border border-[#A24CF5] bg-white px-[20px] py-[12px] text-[14px] font-medium text-[#0B0B0C]"
              >
                {isSignedIn ? 'Open workspace' : 'Get started'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onAuthAction();
                }}
                disabled={isSigningIn}
                className="w-full py-2.5 text-center text-[14px] text-[#66666B]"
              >
                {isSignedIn ? 'Dashboard' : 'Log in with Google'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
