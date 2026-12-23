import React, { useEffect, useState } from 'react';
import { CalendarCheck, MessageCircle, PhoneCall, Sparkles, Table2 } from 'lucide-react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { EDITORIAL_EASE } from './MotionPrimitives';

interface ParallaxOffset {
  x: number;
  y: number;
}

interface HeroArtworkProps {
  scrollProgress?: MotionValue<number>;
}

export const HeroArtwork: React.FC<HeroArtworkProps> = ({ scrollProgress }) => {
  const [parallax, setParallax] = useState<ParallaxOffset>({ x: 0, y: 0 });
  const prefersReduced = useReducedMotion();
  const fallbackScroll = useMotionValue(0);
  const progress = scrollProgress ?? fallbackScroll;

  const tube1ScrollY = useTransform(progress, [0, 1], [0, -76]);
  const tube1ScrollRotate = useTransform(progress, [0, 1], [0, -4]);
  const tube2ScrollY = useTransform(progress, [0, 1], [0, 64]);
  const tube2ScrollRotate = useTransform(progress, [0, 1], [0, 3.5]);

  const tile1ScrollY = useTransform(progress, [0, 1], [0, -116]);
  const tile2ScrollY = useTransform(progress, [0, 1], [0, -86]);
  const tile3ScrollY = useTransform(progress, [0, 1], [0, -104]);
  const tile4ScrollY = useTransform(progress, [0, 1], [0, -72]);

  const sphereScrollY = useTransform(progress, [0, 1], [0, -56]);
  const sphereScrollScale = useTransform(progress, [0, 1], [1, 1.07]);
  const artworkFade = useTransform(progress, [0, 0.78, 1], [1, 0.92, 0.16]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!finePointer || reducedMotion) return;

    let rafId = 0;
    const handleMouseMove = (event: MouseEvent) => {
      const nx = event.clientX / window.innerWidth - 0.5;
      const ny = event.clientY / window.innerHeight - 0.5;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        setParallax({
          x: Math.max(-1, Math.min(1, nx * 2)),
          y: Math.max(-1, Math.min(1, ny * 2)),
        });
      });
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  const tileOffset = (strength: number): React.CSSProperties => ({
    transform: `translate3d(${(parallax.x * strength).toFixed(2)}px, ${(
      parallax.y * strength
    ).toFixed(2)}px, 0)`,
    transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
  });

  return (
    <motion.div
      aria-hidden="true"
      style={prefersReduced ? undefined : { opacity: artworkFade }}
      className="pointer-events-none select-none relative h-[320px] sm:h-[360px] md:absolute md:inset-0 md:h-full overflow-hidden"
    >
      {/* Inline SVG turbulence grain filter used at 6% opacity over frosted 3D tubes */}
      <svg className="sr-only" width="0" height="0">
        <defs>
          <filter id="vd-tube-grain" x="0%" y="0%" width="100%" height="100%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.82"
              numOctaves="3"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
      </svg>

      {/* =====================================================================
          TUBE 1 — Top-left tilted ~35deg pointing down-right
          ===================================================================== */}
      <motion.div
        style={
          prefersReduced
            ? undefined
            : { y: tube1ScrollY, rotate: tube1ScrollRotate }
        }
        className="absolute left-1/2 top-[-72px] -translate-x-[68%] md:translate-x-0 md:left-[12%] md:top-[-145px] lg:left-[16%] lg:top-[-135px] z-[1]"
      >
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, scale: 0.94, y: -18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.72, ease: EDITORIAL_EASE }}
          style={tileOffset(-4)}
        >
          <div className="animate-landing-tube-slow">
            <div
              className="relative w-[190px] h-[270px] sm:w-[225px] sm:h-[320px] md:w-[300px] md:h-[440px] lg:w-[330px] lg:h-[490px] rounded-[999px]"
              style={{ transform: 'rotate(-36deg)' }}
            >
              <div className="landing-tube-body absolute inset-0 rounded-[999px] overflow-hidden">
                <div
                  className="absolute inset-0 opacity-[0.06]"
                  style={{ filter: 'url(#vd-tube-grain)' }}
                />
              </div>

              <div className="landing-tube-rim absolute left-1/2 bottom-[-20px] md:bottom-[-28px] -translate-x-1/2 w-[104%] h-[78px] sm:h-[92px] md:h-[126px] rounded-[999px]" />
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* =====================================================================
          TUBE 2 — Bottom-right tilted ~35deg pointing up-left (desktop/tablet)
          ===================================================================== */}
      <motion.div
        style={
          prefersReduced
            ? undefined
            : { y: tube2ScrollY, rotate: tube2ScrollRotate }
        }
        className="hidden md:block absolute right-[18%] lg:right-[23%] bottom-[-180px] lg:bottom-[-165px] z-[1]"
      >
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, scale: 0.94, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.75, delay: 0.08, ease: EDITORIAL_EASE }}
          style={tileOffset(-4)}
        >
          <div className="animate-landing-tube-slow" style={{ animationDelay: '-4.2s' }}>
            <div
              className="relative w-[285px] h-[420px] lg:w-[325px] lg:h-[470px] rounded-[999px]"
              style={{ transform: 'rotate(-36deg)' }}
            >
              <div className="landing-tube-body absolute inset-0 rounded-[999px] overflow-hidden">
                <div
                  className="absolute inset-0 opacity-[0.06]"
                  style={{ filter: 'url(#vd-tube-grain)' }}
                />
              </div>

              <div className="landing-tube-rim absolute left-1/2 top-[-24px] -translate-x-1/2 w-[104%] h-[122px] rounded-[999px]" />
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* =====================================================================
          GLOSSY TILES TUMBLING OUT OF TUBE 1
          ===================================================================== */}

      {/* Tile 1: Phone Call (Coral to Pink) */}
      <motion.div
        style={prefersReduced ? undefined : { y: tile1ScrollY }}
        className="absolute left-[31%] top-[106px] sm:left-[34%] md:left-[30%] md:top-[28%] lg:left-[31.5%] lg:top-[30%] z-[2] scale-[0.6] md:scale-100 origin-center"
      >
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, scale: 0.82, y: -14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.14, ease: EDITORIAL_EASE }}
          style={tileOffset(12)}
        >
          <div className="animate-landing-tile-a">
            <div
              className="landing-tile flex h-[112px] w-[112px] items-center justify-center"
              style={{
                background: 'linear-gradient(135deg, #FB7185 0%, #F43F5E 48%, #EC4899 100%)',
                transform: 'perspective(800px) rotateX(12deg) rotateY(16deg) rotateZ(-22deg)',
              }}
            >
              <PhoneCall className="h-11 w-11 text-white drop-shadow-sm" strokeWidth={1.9} />
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* Tile 2: Google Sheet / Table (Green gradient) */}
      <motion.div
        style={prefersReduced ? undefined : { y: tile2ScrollY }}
        className="absolute left-[54%] top-[86px] sm:left-[53%] md:left-[44%] md:top-[24.5%] lg:left-[44.5%] lg:top-[26%] z-[2] scale-[0.6] md:scale-100 origin-center"
      >
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, scale: 0.82, y: -16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.2, ease: EDITORIAL_EASE }}
          style={tileOffset(9)}
        >
          <div className="animate-landing-tile-b" style={{ animationDelay: '-2.1s' }}>
            <div
              className="landing-tile flex h-[108px] w-[108px] items-center justify-center"
              style={{
                background: 'linear-gradient(135deg, #4ADE80 0%, #22C55E 55%, #16A34A 100%)',
                transform: 'perspective(800px) rotateX(10deg) rotateY(-14deg) rotateZ(18deg)',
              }}
            >
              <Table2 className="h-11 w-11 text-white drop-shadow-sm" strokeWidth={1.9} />
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* =====================================================================
          CENTER TRANSLUCENT GLASS SPHERE HOLDING BLURRED SPARKLES AI TILE
          ===================================================================== */}
      <motion.div
        style={
          prefersReduced
            ? undefined
            : { y: sphereScrollY, scale: sphereScrollScale }
        }
        className="absolute left-1/2 top-[150px] -translate-x-1/2 md:translate-x-0 md:left-[38%] md:top-[44%] lg:left-[39.5%] lg:top-[44.5%] z-[3] scale-[0.62] md:scale-100 origin-center"
      >
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, scale: 0.86 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.72, delay: 0.16, ease: EDITORIAL_EASE }}
          style={tileOffset(7)}
        >
          <div className="animate-landing-tile-c" style={{ animationDelay: '-1.2s' }}>
            <div className="landing-glass-sphere relative flex h-[184px] w-[184px] items-center justify-center overflow-hidden">
              <div
                className="flex h-[102px] w-[102px] items-center justify-center rounded-[26px]"
                style={{
                  background: 'linear-gradient(135deg, #818CF8 0%, #6366F1 45%, #2563EB 100%)',
                  transform: 'perspective(800px) rotateX(10deg) rotateY(-12deg) rotateZ(-14deg)',
                  filter: 'blur(4.5px)',
                  opacity: 0.88,
                }}
              >
                <Sparkles className="h-11 w-11 text-white" strokeWidth={1.9} />
              </div>

              <div
                className="pointer-events-none absolute inset-0 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle at 28% 24%, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0) 42%)',
                }}
              />
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* =====================================================================
          GLOSSY TILES EMERGING FROM TUBE 2 (Bottom-right, desktop/tablet)
          ===================================================================== */}

      {/* Tile 3: Calendar / Bookings (Plum gradient) */}
      <motion.div
        style={prefersReduced ? undefined : { y: tile3ScrollY }}
        className="hidden md:block absolute left-[46.5%] bottom-[13%] lg:left-[47.5%] lg:bottom-[13%] z-[2]"
      >
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, scale: 0.82, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.24, ease: EDITORIAL_EASE }}
          style={tileOffset(11)}
        >
          <div className="animate-landing-tile-a" style={{ animationDelay: '-3.6s' }}>
            <div
              className="landing-tile flex h-[104px] w-[104px] items-center justify-center"
              style={{
                background: 'linear-gradient(135deg, #9333EA 0%, #7E22CE 52%, #4C1D95 100%)',
                transform: 'perspective(800px) rotateX(-12deg) rotateY(15deg) rotateZ(-24deg)',
              }}
            >
              <CalendarCheck className="h-10 w-10 text-white drop-shadow-sm" strokeWidth={1.9} />
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* Tile 4: WhatsApp-style Message Chat (Emerald Green gradient) */}
      <motion.div
        style={prefersReduced ? undefined : { y: tile4ScrollY }}
        className="hidden md:block absolute left-[56%] bottom-[18%] lg:left-[56%] lg:bottom-[18%] z-[2]"
      >
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, scale: 0.82, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.28, ease: EDITORIAL_EASE }}
          style={tileOffset(10)}
        >
          <div className="animate-landing-tile-b" style={{ animationDelay: '-5.1s' }}>
            <div
              className="landing-tile flex h-[96px] w-[96px] items-center justify-center"
              style={{
                background: 'linear-gradient(135deg, #34D399 0%, #10B981 55%, #059669 100%)',
                transform: 'perspective(800px) rotateX(10deg) rotateY(-12deg) rotateZ(26deg)',
              }}
            >
              <MessageCircle className="h-9 w-9 text-white drop-shadow-sm" strokeWidth={1.9} />
            </div>
          </div>
        </motion.div>
      </motion.div>
    </motion.div>
  );
};
