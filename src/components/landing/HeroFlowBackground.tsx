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

// Crisp, high-resolution, ultra-slow cursor-reactive crimson silk-fiber wave shader.
// Designed for true Obsidian #060606 negative space on the left + tactile silk ridges on the right.
const FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 v_uv;
  uniform float u_time;
  uniform vec2 u_resolution;
  uniform vec2 u_mouse;
  uniform vec2 u_mouseVel;
  uniform float u_pointerActive;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.04 + vec2(1.7, 9.2);
      a *= 0.48;
    }
    return v;
  }

  float waveField(vec2 p, float t, vec2 cursorPos, vec2 cursorVel, float active) {
    // Tactile damped cursor wake pulling silk folds smoothly
    vec2 toCursor = p - cursorPos;
    float dist = length(toCursor);
    float influence = exp(-dist * dist * 2.4) * active;
    p -= cursorVel * influence * 2.4;
    p += normalize(toCursor + vec2(0.0001)) * influence * 0.04;
    float ripple = sin(dist * 12.0 - t * 2.4) * exp(-dist * 2.8) * (length(cursorVel) * 3.8 + 0.03) * active;

    vec2 q = vec2(
      fbm(p * 0.92 + vec2(t * 0.042, -t * 0.018)),
      fbm(p * 0.88 + vec2(-t * 0.028, t * 0.032) + vec2(4.2, 2.3))
    );
    vec2 r = vec2(
      fbm(p * 1.16 + 1.75 * q + vec2(1.7 + t * 0.022, 8.4 - t * 0.015)),
      fbm(p * 1.1 + 1.55 * q + vec2(7.3 - t * 0.018, 2.1 + t * 0.022))
    );

    float base = p.y * 0.58 - p.x * 0.44 + 1.32 * r.x + 0.58 * q.y;
    float fold1 = sin(base * 4.8 + t * 0.18);
    float fold2 = sin((base + r.y * 0.42) * 9.8 - t * 0.12) * 0.28;
    return fold1 * 0.72 + fold2 + (r.y - 0.5) * 0.65 + ripple;
  }

  void main() {
    vec2 uv = v_uv;
    float aspect = u_resolution.x / max(1.0, u_resolution.y);
    vec2 scale = vec2(aspect, 1.0) * 1.52;
    vec2 p = (uv - 0.5) * scale;
    vec2 cursorPos = (u_mouse - 0.5) * scale;
    p += (u_mouse - 0.5) * vec2(0.11, 0.07);

    float t = u_time;

    float e = 0.008;
    float h  = waveField(p, t, cursorPos, u_mouseVel, u_pointerActive);
    float hx = waveField(p + vec2(e, 0.0), t, cursorPos, u_mouseVel, u_pointerActive);
    float hy = waveField(p + vec2(0.0, e), t, cursorPos, u_mouseVel, u_pointerActive);

    vec3 n = normalize(vec3((h - hx) / e * 0.36, (h - hy) / e * 0.36, 1.0));
    vec3 lightDir = normalize(vec3(-0.2 + (u_mouse.x - 0.5) * 0.85, 0.52 + (u_mouse.y - 0.5) * 0.55, 0.78));
    vec3 rimDir   = normalize(vec3(0.72, -0.24, 0.64));
    vec3 viewDir  = vec3(0.0, 0.0, 1.0);

    float diff = clamp(dot(n, lightDir) * 0.5 + 0.5, 0.0, 1.0);
    float spec = pow(clamp(dot(reflect(-lightDir, n), viewDir), 0.0, 1.0), 22.0);
    float rim  = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 2.3) * clamp(dot(n, rimDir) * 0.5 + 0.5, 0.0, 1.0);

    // Fine crisp silk-fiber striations catching light on the right canyon folds
    float strandPhase = h * 22.0 + p.x * 13.0 - p.y * 16.0 + t * 0.25;
    float strands = 0.5 + 0.5 * sin(strandPhase + 3.0 * fbm(p * 3.8 + vec2(t * 0.04, -t * 0.02)));
    float fineStrands = 0.5 + 0.5 * sin(strandPhase * 2.2 - t * 0.16);
    float silk = smoothstep(0.08, 0.96, mix(strands, fineStrands, 0.44));

    // True neutral Obsidian base -> deep blood-crimson -> vermilion -> molten copper highlights
    vec3 cObsidian  = vec3(0.024, 0.020, 0.020);
    vec3 cShadow    = vec3(0.115, 0.022, 0.014);
    vec3 cCrimson   = vec3(0.390, 0.060, 0.022);
    vec3 cVermilion = vec3(0.740, 0.190, 0.056);
    vec3 cCopper    = vec3(0.960, 0.440, 0.165);
    vec3 cRim       = vec3(1.000, 0.760, 0.540);

    float ridge = smoothstep(-0.92, 1.15, h) * 0.56 + diff * 0.44;
    float tone = clamp(ridge * (0.72 + 0.4 * silk), 0.0, 1.0);

    vec3 col = mix(cObsidian, cShadow, smoothstep(0.0, 0.3, tone));
    col = mix(col, cCrimson, smoothstep(0.24, 0.54, tone));
    col = mix(col, cVermilion, smoothstep(0.48, 0.78, tone));
    col = mix(col, cCopper, smoothstep(0.74, 0.99, tone));

    float crest = smoothstep(0.36, 0.94, silk) * (spec * 0.72 + rim * 0.48);
    float distGlow = length((uv - u_mouse) * vec2(aspect, 1.0));
    float cursorLight = exp(-distGlow * distGlow * 5.0) * u_pointerActive;
    col += cRim * (crest * 0.5 + cursorLight * 0.12);

    // Sculpt light across right side so left copy sits over calm, deep obsidian
    float sideMask = smoothstep(0.06, 0.88, uv.x * 0.85 + (1.0 - uv.y) * 0.25);
    col = mix(cObsidian, col, sideMask * 0.92 + 0.08);

    // Subtle filmic grain preventing banding
    float grain = (hash21(gl_FragCoord.xy + fract(t) * 60.0) - 0.5) * 0.016;
    col = clamp(col + grain, 0.0, 1.0);

    gl_FragColor = vec4(col, 1.0);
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

/**
 * Crisp slow WebGL crimson silk wave canvas paired with a SELECTIVE BOKEH optical
 * blur layer masking the left half (buttery soft behind copy, sharp tactile ridges on the right).
 */
export const HeroFlowBackground: React.FC<{ className?: string }> = ({ className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prefersReduced = useReducedMotion();
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (prefersReduced) {
      setFallback(true);
      return;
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
    const uRes = gl.getUniformLocation(program, 'u_resolution');
    const uMouse = gl.getUniformLocation(program, 'u_mouse');
    const uMouseVel = gl.getUniformLocation(program, 'u_mouseVel');
    const uPointerActive = gl.getUniformLocation(program, 'u_pointerActive');

    const mouse = { x: 0.66, y: 0.48, tx: 0.66, ty: 0.48, vx: 0, vy: 0, active: 0, targetActive: 0 };

    const onPointerMove = (e: PointerEvent) => {
      mouse.tx = e.clientX / Math.max(1, window.innerWidth);
      mouse.ty = 1.0 - e.clientY / Math.max(1, window.innerHeight);
      mouse.targetActive = 1;
    };
    const onPointerLeave = () => {
      mouse.targetActive = 0;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });

    const resize = () => {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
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
      resize();
      const prevX = mouse.x;
      const prevY = mouse.y;

      mouse.x += (mouse.tx - mouse.x) * 0.045;
      mouse.y += (mouse.ty - mouse.y) * 0.045;
      mouse.vx = (mouse.vx + (mouse.x - prevX)) * 0.86;
      mouse.vy = (mouse.vy + (mouse.y - prevY)) * 0.86;
      mouse.active += (mouse.targetActive - mouse.active) * 0.04;

      const elapsedSec = (now - startTime) * 0.00028;
      gl.uniform1f(uTime, elapsedSec);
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
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', resize);
      gl.deleteBuffer(posBuffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [prefersReduced]);

  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}>
      {fallback ? (
        <img
          src={heroWavesImg}
          alt=""
          className="h-full w-full object-cover object-center brightness-110 contrast-115 saturate-115"
        />
      ) : (
        <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />
      )}

      {/* Selective Bokeh Depth-of-Field Layer:
          Softens behind left headline & far edges while keeping right-side crimson silk ridges razor-sharp */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
          maskImage:
            'radial-gradient(ellipse 68% 92% at 20% 52%, rgba(0,0,0,1) 0%, rgba(0,0,0,0.82) 38%, rgba(0,0,0,0) 76%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 68% 92% at 20% 52%, rgba(0,0,0,1) 0%, rgba(0,0,0,0.82) 38%, rgba(0,0,0,0) 76%)',
        }}
      />

      {/* Subtle corner bokeh vignette for camera-lens realism */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          maskImage:
            'radial-gradient(ellipse 72% 72% at 72% 52%, rgba(0,0,0,0) 48%, rgba(0,0,0,0.9) 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 72% 72% at 72% 52%, rgba(0,0,0,0) 48%, rgba(0,0,0,0.9) 100%)',
        }}
      />
    </div>
  );
};
