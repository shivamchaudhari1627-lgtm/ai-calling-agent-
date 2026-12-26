import React, { useEffect, useState } from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  type HTMLMotionProps,
  type Transition,
} from 'motion/react';

export const EDITORIAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const VIEWPORT_CONFIG = {
  once: true,
  amount: 0.18,
} as const;

export const editorialTransition = (delay = 0, duration = 0.55): Transition => ({
  duration,
  delay,
  ease: EDITORIAL_EASE,
});

interface ScrollRevealProps extends Omit<HTMLMotionProps<'div'>, 'children'> {
  children?: React.ReactNode;
  delay?: number;
  y?: number;
  x?: number;
  duration?: number;
  amount?: number;
}

export const ScrollReveal: React.FC<ScrollRevealProps> = ({
  children,
  delay = 0,
  y = 22,
  x = 0,
  duration = 0.55,
  amount = 0.18,
  className,
  ...rest
}) => {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y, x }}
      whileInView={{ opacity: 1, y: 0, x: 0 }}
      viewport={{ once: true, amount }}
      transition={{ duration, delay, ease: EDITORIAL_EASE }}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
};

interface BlurFocusRevealProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  blurPx?: number;
  y?: number;
  scaleFrom?: number;
  duration?: number;
}

/**
 * Optical focus-pull reveal: smoothly pulls typography and smoked-glass
 * surfaces from soft Gaussian blur into razor-sharp focus as they enter view.
 */
export const BlurFocusReveal: React.FC<BlurFocusRevealProps> = ({
  children,
  className = '',
  delay = 0,
  blurPx = 12,
  y = 22,
  scaleFrom = 0.975,
  duration = 0.62,
}) => {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{
        opacity: 0,
        y,
        scale: scaleFrom,
        filter: `blur(${blurPx}px)`,
      }}
      whileInView={{
        opacity: 1,
        y: 0,
        scale: 1,
        filter: 'blur(0px)',
      }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration, delay, ease: EDITORIAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

interface AnimatedCounterProps {
  value: number;
  format?: (n: number) => string;
}

export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  value,
  format = (n) => n.toLocaleString('en-IN'),
}) => {
  const prefersReduced = useReducedMotion();
  const motionVal = useMotionValue(value);
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    if (prefersReduced) {
      setDisplayValue(value);
      return;
    }

    const controls = animate(motionVal, value, {
      duration: 0.45,
      ease: EDITORIAL_EASE,
      onUpdate: (latest) => {
        setDisplayValue(Math.round(latest));
      },
    });

    return () => controls.stop();
  }, [motionVal, prefersReduced, value]);

  return <>{format(displayValue)}</>;
};
