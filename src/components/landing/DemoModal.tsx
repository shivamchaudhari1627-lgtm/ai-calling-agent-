import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { validateDemoRequestPayload } from '../../utils/demoRequest';
import { EDITORIAL_EASE } from './MotionPrimitives';
import { CornerBrackets } from './IsometricCubes';

interface DemoModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (summary: { name: string; business: string }) => void;
}

export const DemoModal: React.FC<DemoModalProps> = ({ open, onClose, onSuccess }) => {
  const [name, setName] = useState('');
  const [business, setBusiness] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const check = validateDemoRequestPayload({
      name,
      business,
      phone,
      email,
      website: honeypot,
    });

    if (!check.ok) {
      setError(check.error);
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/demo-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          business,
          phone,
          email,
          website: honeypot,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };

      if (!response.ok || !payload.ok) {
        setError(payload.error || 'Could not submit your demo request. Please try again.');
        return;
      }

      const submittedName = name.trim();
      const submittedBusiness = business.trim();
      setName('');
      setBusiness('');
      setPhone('');
      setEmail('');
      setHoneypot('');
      onSuccess({ name: submittedName, business: submittedBusiness });
      onClose();
    } catch {
      setError('Network error while submitting demo request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="landing-demo-modal-title"
          initial={prefersReduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReduced ? undefined : { opacity: 0 }}
          transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) {
              onClose();
            }
          }}
        >
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
            className="relative w-full max-w-md border border-white/15 bg-[#120604]/95 p-7 text-[#F7F3EF] shadow-[0_32px_90px_rgba(0,0,0,0.65)] backdrop-blur-2xl space-y-5"
          >
            <CornerBrackets size={10} colorClass="border-white/55" />

            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <span className="bb-pill-tag">Book a demo</span>
                <h2
                  id="landing-demo-modal-title"
                  className="font-display text-[26px] font-normal tracking-[-0.03em] text-[#F7F3EF]"
                >
                  Request a live call
                </h2>
                <p className="text-[13px] leading-relaxed text-[#F7F3EF]/62">
                  Share your details and our team will call you with a live Hindi &amp; Hinglish VaaniDial sample.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                aria-label="Close demo request modal"
                className="inline-flex h-9 w-9 items-center justify-center border border-white/15 text-[#F7F3EF]/65 hover:border-white/40 hover:text-white transition-colors shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
              {/* Honeypot anti-bot field */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="demo-website-field">Company website</label>
                <input
                  id="demo-website-field"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="demo-name"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#F7F3EF]/65"
                >
                  Full name
                </label>
                <input
                  id="demo-name"
                  name="name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="h-11 w-full border border-white/15 bg-black/40 px-3.5 text-[14px] text-[#F7F3EF] placeholder:text-white/30 focus:border-[#FF6B35] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="demo-business"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#F7F3EF]/65"
                >
                  Business name
                </label>
                <input
                  id="demo-business"
                  name="business"
                  type="text"
                  required
                  value={business}
                  onChange={(e) => setBusiness(e.target.value)}
                  placeholder="Apex Dental Clinic"
                  className="h-11 w-full border border-white/15 bg-black/40 px-3.5 text-[14px] text-[#F7F3EF] placeholder:text-white/30 focus:border-[#FF6B35] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="demo-phone"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#F7F3EF]/65"
                >
                  Phone number
                </label>
                <input
                  id="demo-phone"
                  name="phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="h-11 w-full border border-white/15 bg-black/40 px-3.5 text-[14px] text-[#F7F3EF] placeholder:text-white/30 focus:border-[#FF6B35] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="demo-email"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#F7F3EF]/65"
                >
                  Work email
                </label>
                <input
                  id="demo-email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="aarav@company.in"
                  className="h-11 w-full border border-white/15 bg-black/40 px-3.5 text-[14px] text-[#F7F3EF] placeholder:text-white/30 focus:border-[#FF6B35] focus:outline-none"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="border border-red-400/30 bg-red-950/50 px-3.5 py-2.5 text-[13px] text-red-200"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 bg-[#D94E1F] px-6 py-3.5 text-[14px] font-medium text-white hover:bg-[#FF6B35] transition-colors disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{submitting ? 'Submitting...' : 'Request a demo'}</span>
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
