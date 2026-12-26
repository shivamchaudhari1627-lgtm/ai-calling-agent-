import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import heroWavesImg from '../../assets/images/busybox_hero_waves.jpg';

const VERTEX_SHADER = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

// Flowing volumetric crimson-amber smoke shader with a deliberate cinematic presence curve:
//   - Hero (0.00 -> 0.14):     100% rich, vivid flowing crimson-amber smoke
//   - Transition (0.14 -> 0.34): Slowly dissolves into calm obsidian darkness (#050506)
//   - Middle Acts (0.34 -> 0.64): Pure quiet obsidian so reading & interactions breathe effortlessly
//   - Return (0.64 -> 0.88):   Slowly re-emerges from the dark horizon
//   - Finale (0.88 -> 1.00):   100% molten crimson-amber crescendo behind CTA & footer
const FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 v_uv;
  uniform float u_time;
  uniform float u_scroll;
  uniform vec2 u_resolution;
  uniform vec2 u_mouse;
  uniform vec2 u_mouseVel;
  uniform float u_pointerActive;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = rot * p * 2.02 + vec2(1.9, 7.3);
      a *= 0.5;
    }
    return v;
  }

  float cloudDensity(vec2 p, float t, vec2 cursor, vec2 vel, float active) {
    vec2 dc = p - cursor;
    float dist = length(dc);
    float inf = exp(-dist * dist * 2.1) * active;
    float angle = inf * 1.1;
    mat2 swirl = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
    p = cursor + swirl * dc - vel * inf * 2.8;

    vec2 q = vec2(
      fbm(p + vec2(t * 0.14, t * 0.05)),
      fbm(p + vec2(-t * 0.10, t * 0.12) + vec2(5.2, 1.3))
    );
    vec2 r = vec2(
      fbm(p + 2.35 * q + vec2(1.7 - t * 0.08, 9.2 + t * 0.06)),
      fbm(p + 2.15 * q + vec2(8.3 + t * 0.08, 2.8 - t * 0.07))
    );
    return smoothstep(0.24, 0.86, fbm(p + 2.55 * r));
  }

  void main() {
    vec2 uv = v_uv;
    float aspect = u_resolution.x / max(1.0, u_resolution.y);
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 2.1;
    vec2 cursor = (u_mouse - 0.5) * vec2(aspect, 1.0) * 2.1;

    float s = clamp(u_scroll, 0.0, 1.0);
    p.y -= s * 2.6;
    float t = u_time;

    // Presence envelope: full in Hero -> slowly disappears across middle reels -> slowly returns at end
    float fadeOut = 1.0 - smoothstep(0.06, 0.22, s);
    float fadeIn  = smoothstep(0.68, 0.90, s);
    float presence = clamp(max(fadeOut, fadeIn), 0.0, 1.0);

    vec3 baseVoid = vec3(0.020, 0.020, 0.024);

    // Subtle organic grain even in the quiet obsidian middle prevents flat digital banding
    float grain = (hash21(gl_FragCoord.xy + fract(t) * 45.0) - 0.5) * 0.015;

    // Short-circuit expensive density blend when middle is pure obsidian calm
    if (presence < 0.004) {
      gl_FragColor = vec4(clamp(baseVoid + grain * 0.7, 0.0, 1.0), 1.0);
      return;
    }

    float d1 = cloudDensity(p * 0.92, t, cursor, u_mouseVel, u_pointerActive);
    vec2 lightOff = vec2(0.18, -0.14);
    float dLit = cloudDensity((p + lightOff) * 0.92, t * 0.95 + 1.4, cursor, u_mouseVel, u_pointerActive);
    float rimLight = clamp(d1 - dLit + 0.34, 0.0, 1.0);

    float veil = fbm(p * 1.6 + vec2(t * 0.22, -t * 0.13) + d1 * 1.35);
    veil = smoothstep(0.36, 0.92, veil) * 0.5;

    // Cohesive signature palette: deep obsidian crimson -> warm ember -> molten amber
    // Slightly warmer/brighter molten horizon on the finale return
    vec3 darkTone   = mix(vec3(0.30, 0.042, 0.018), vec3(0.42, 0.060, 0.018), fadeIn);
    vec3 brightTone = mix(vec3(0.95, 0.35, 0.12), vec3(1.00, 0.46, 0.16), fadeIn);

    vec3 col = mix(baseVoid, darkTone, d1 * 0.92);
    col += brightTone * pow(d1, 1.75) * rimLight * 0.74;
    col += mix(brightTone, vec3(1.0, 0.86, 0.74), 0.32) * veil * d1 * 0.22;

    // Subtle cursor luminescence sweeping through the flowing smoke
    float cd = length((uv - u_mouse) * vec2(aspect, 1.0));
    float cursorGlow = exp(-cd * cd * 3.8) * u_pointerActive;
    col += brightTone * cursorGlow * (0.12 + 0.16 * d1);

    // Spatial framing: calm left reading pocket in Hero, surging lower horizon in Finale
    float heroMask = smoothstep(-0.08, 0.92, uv.x * 0.88 + (1.0 - uv.y) * 0.22);
    float footerSurge = smoothstep(0.88, 0.04, uv.y);
    float spatialMix = mix(heroMask * 0.86 + 0.14, 0.38 + 0.78 * footerSurge, fadeIn);
    col = mix(baseVoid, col, clamp(spatialMix, 0.0, 1.0));

    // Apply smooth cinematic presence curve (vivid -> obsidian calm -> vivid return)
    col = mix(baseVoid, col, presence);
    gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
  }
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Full-viewport persistent GPU flowing crimson-amber smoke canvas.
 * Full presence at the Hero opening, slowly dissolves into calm obsidian across the
 * middle reading & interactive sections, and slowly rises back for the closing crescendo.
 */
export const SmokeCloudCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wispRef = useRef<HTMLDivElement | null>(null);
  const bokehRef = useRef<HTMLDivElement | null>(null);
  const fallbackImgRef = useRef<HTMLImageElement | null>(null);
  const prefersReduced = useReducedMotion();
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (prefersReduced) {
      setFallback(true);
      const onScrollFallback = () => {
        if (!fallbackImgRef.current) return;
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const s = Math.min(1, Math.max(0, window.scrollY / maxScroll));
        const presence = Math.max(1 - smoothstep(0.06, 0.22, s), smoothstep(0.68, 0.90, s));
        fallbackImgRef.current.style.opacity = (presence * 0.58).toFixed(3);
      };
      onScrollFallback();
      window.addEventListener('scroll', onScrollFallback, { passive: true });
      return () => window.removeEventListener('scroll', onScrollFallback);
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl =
      canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);

    if (!gl) {
      setFallback(true);
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      setFallback(true);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setFallback(true);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      setFallback(true);
      return;
    }

    gl.useProgram(program);

    const posBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(program, 'u_time');
    const uScroll = gl.getUniformLocation(program, 'u_scroll');
    const uRes = gl.getUniformLocation(program, 'u_resolution');
    const uMouse = gl.getUniformLocation(program, 'u_mouse');
    const uMouseVel = gl.getUniformLocation(program, 'u_mouseVel');
    const uPointerActive = gl.getUniformLocation(program, 'u_pointerActive');

    const mouse = { x: 0.65, y: 0.52, tx: 0.65, ty: 0.52, vx: 0, vy: 0, active: 0, targetActive: 0 };
    let scrollVal = 0;
    let targetScroll = 0;

    const onPointerMove = (e: PointerEvent) => {
      mouse.tx = e.clientX / Math.max(1, window.innerWidth);
      mouse.ty = 1.0 - e.clientY / Math.max(1, window.innerHeight);
      mouse.targetActive = 1;
    };
    const onPointerLeave = () => {
      mouse.targetActive = 0;
    };
    const onScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      targetScroll = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallback(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    const resizeObserver = new ResizeObserver(onScroll);
    resizeObserver.observe(document.body);
    onScroll();

    const resize = () => {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.0);
      const w = Math.max(1, Math.floor(window.innerWidth * dpr));
      const h = Math.max(1, Math.floor(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    let rafId = 0;
    const startTime = performance.now();

    const render = (now: number) => {
      const prevX = mouse.x;
      const prevY = mouse.y;

      mouse.x += (mouse.tx - mouse.x) * 0.05;
      mouse.y += (mouse.ty - mouse.y) * 0.05;
      mouse.vx = (mouse.vx + (mouse.x - prevX)) * 0.85;
      mouse.vy = (mouse.vy + (mouse.y - prevY)) * 0.85;
      mouse.active += (mouse.targetActive - mouse.active) * 0.04;
      scrollVal += (targetScroll - scrollVal) * 0.065;

      const fadeOut = 1 - smoothstep(0.06, 0.22, scrollVal);
      const fadeIn = smoothstep(0.68, 0.90, scrollVal);
      const presence = Math.max(fadeOut, fadeIn);

      if (wispRef.current) {
        wispRef.current.style.opacity = presence.toFixed(3);
      }
      if (bokehRef.current) {
        bokehRef.current.style.opacity = fadeOut.toFixed(3);
      }

      const elapsedSec = (now - startTime) * 0.00034;
      gl.uniform1f(uTime, elapsedSec);
      gl.uniform1f(uScroll, scrollVal);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.uniform2f(uMouseVel, mouse.vx, mouse.vy);
      gl.uniform1f(uPointerActive, mouse.active);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', resize);
      gl.deleteBuffer(posBuffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [prefersReduced]);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#050506]">
      {fallback ? (
        <img
          ref={fallbackImgRef}
          src={heroWavesImg}
          alt=""
          className="h-full w-full object-cover opacity-55 blur-[3px] transition-opacity duration-300"
        />
      ) : (
        <canvas ref={canvasRef} className="block h-full w-full" />
      )}

      {/* Drifting CSS cloud wisps coupled to the same presence curve */}
      {!prefersReduced && (
        <div ref={wispRef} className="absolute inset-0 will-change-[opacity]">
          <div className="vd-cloud-drift-a absolute -inset-x-[25%] top-[12%] h-[42vh] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,112,56,0.10)_0%,transparent_66%)] blur-3xl" />
          <div className="vd-cloud-drift-b absolute -inset-x-[30%] bottom-[8%] h-[48vh] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(198,48,26,0.12)_0%,transparent_68%)] blur-3xl" />
        </div>
      )}

      {/* Subtle selective optical bokeh strictly behind the Hero left copy */}
      <div
        ref={bokehRef}
        className="absolute inset-0 will-change-[opacity]"
        style={{
          backdropFilter: 'blur(9px)',
          WebkitBackdropFilter: 'blur(9px)',
          maskImage:
            'radial-gradient(ellipse 56% 85% at 16% 50%, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,0) 78%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 56% 85% at 16% 50%, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,0) 78%)',
        }}
      />
    </div>
  );
};
