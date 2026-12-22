/**
 * The sky-cyan "bowl" glow. It is rendered into a tiny canvas that CSS stretches
 * to the viewport, so the browser's bilinear upscaling keeps it perfectly soft.
 */

export const BOWL_WIDTH = 96;
export const BOWL_HEIGHT = 60;

export type BowlParams = { tip: number; half: number; soft: number };

const CORE: RGB = [0x8f, 0xd5, 0xf1];
const RIM: RGB = [0xd2, 0xda, 0xff];
const OUTSIDE: RGB = [0xff, 0xff, 0xff];
const EDGE_POINTS = 48;
const WALL_EXPONENT = 0.72;
const ROUNDING = 0.25;

type RGB = [number, number, number];

/** Keys fitted to the reference motion, indexed by scrollY / innerHeight. */
const SCROLL_KEYS = {
  q: [0, 0.03, 0.08, 0.18, 0.4, 0.66, 0.87, 1.15, 1.43, 1.8],
  tip: [0.3, 0.45, 0.65, 0.8, 0.95, 1.05, 1.05, 1.1, 1.3, 2.4],
  half: [0.34, 0.38, 0.38, 0.38, 0.38, 0.46, 0.66, 0.9, 1.6, 3.0],
  soft: [0.22, 0.26, 0.22, 0.22, 0.19, 0.16, 0.13, 0.1, 0.1, 0.1],
} as const;

/** Before the intro: nothing visible. */
export const BOWL_HIDDEN: BowlParams = { tip: -0.3, half: 0.3, soft: 0.1 };

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function smoothstep(value: number): number {
  const x = clamp01(value);
  return x * x * (3 - 2 * x);
}

export function lerpParams(a: BowlParams, b: BowlParams, k: number): BowlParams {
  return { tip: a.tip + (b.tip - a.tip) * k, half: a.half + (b.half - a.half) * k, soft: a.soft + (b.soft - a.soft) * k };
}

function interpolate(keys: readonly number[], q: number): number {
  const qs = SCROLL_KEYS.q;
  if (q <= qs[0]) return keys[0];
  for (let i = 1; i < qs.length; i += 1) {
    if (q <= qs[i]) return keys[i - 1] + ((keys[i] - keys[i - 1]) * (q - qs[i - 1])) / (qs[i] - qs[i - 1]);
  }
  return keys[keys.length - 1];
}

export function bowlTargetsAt(q: number): BowlParams {
  return { tip: interpolate(SCROLL_KEYS.tip, q), half: interpolate(SCROLL_KEYS.half, q), soft: interpolate(SCROLL_KEYS.soft, q) };
}

/** Slow breathing wobble added on top of the chased values. */
export function withDrift(params: BowlParams, timeMs: number): BowlParams {
  return {
    ...params,
    tip: params.tip + Math.sin(timeMs * 0.00033 + 1.3) * 0.02,
    half: params.half + Math.sin(timeMs * 0.0005) * 0.015,
  };
}

function wallX(y: number, tip: number, halfWidth: number): number {
  return halfWidth * Math.pow(Math.max(0, 1 - y / tip), WALL_EXPONENT);
}

function mix(a: RGB, b: RGB, k: number, out: Uint8ClampedArray, offset: number) {
  out[offset] = a[0] + (b[0] - a[0]) * k;
  out[offset + 1] = a[1] + (b[1] - a[1]) * k;
  out[offset + 2] = a[2] + (b[2] - a[2]) * k;
  out[offset + 3] = 255;
}

/** Draws one frame into `image` (BOWL_WIDTH × BOWL_HEIGHT RGBA). */
export function renderBowl(image: ImageData, params: BowlParams, aspect: number) {
  const tip = Math.abs(params.tip) < 1e-3 ? 1e-3 : params.tip;
  const halfWidth = params.half * aspect;
  const soft = Math.max(params.soft, 1e-3);

  const xs = new Float64Array(EDGE_POINTS);
  const ys = new Float64Array(EDGE_POINTS);
  for (let i = 0; i < EDGE_POINTS; i += 1) {
    const y = -0.3 + ((tip + 0.3) * i) / (EDGE_POINTS - 1);
    xs[i] = wallX(y, tip, halfWidth);
    ys[i] = y;
  }

  const data = image.data;
  for (let row = 0; row < BOWL_HEIGHT; row += 1) {
    const py = (row + 0.5) / BOWL_HEIGHT;
    for (let col = 0; col < BOWL_WIDTH; col += 1) {
      const px = Math.abs((col + 0.5) / BOWL_WIDTH - 0.5) * aspect;

      let best = Infinity;
      for (let i = 1; i < EDGE_POINTS; i += 1) {
        const ax = xs[i - 1];
        const ay = ys[i - 1];
        const dx = xs[i] - ax;
        const dy = ys[i] - ay;
        const lengthSq = dx * dx + dy * dy;
        const t = lengthSq > 0 ? clamp01(((px - ax) * dx + (py - ay) * dy) / lengthSq) : 0;
        const ex = px - (ax + dx * t);
        const ey = py - (ay + dy * t);
        const distSq = ex * ex + ey * ey;
        if (distSq < best) best = distSq;
      }

      const inside = py < tip && px < wallX(py, tip, halfWidth);
      const signed = (inside ? -Math.sqrt(best) : Math.sqrt(best)) - ROUNDING;
      const g = 1 - smoothstep((signed + soft) / (2 * soft));

      const offset = (row * BOWL_WIDTH + col) * 4;
      if (g < 0.38) mix(OUTSIDE, RIM, smoothstep(g / 0.38), data, offset);
      else mix(RIM, CORE, smoothstep((g - 0.38) / 0.62), data, offset);
    }
  }
}

const INTRO_DELAY_MS = 250;
const INTRO_DURATION_MS = 1050;
const CHASE = 0.12;

/**
 * Runs the glow on `canvas` until the returned stop function is called.
 * `targetsFor` supplies the scroll-driven targets each frame.
 */
export function startBowl(canvas: HTMLCanvasElement, targetsFor: () => BowlParams): () => void {
  const context = canvas.getContext("2d");
  if (!context) return () => undefined;
  const image = context.createImageData(BOWL_WIDTH, BOWL_HEIGHT);
  const start = performance.now();
  let current = BOWL_HIDDEN;
  let frame = 0;

  const tick = (now: number) => {
    const target = targetsFor();
    const elapsed = now - start;
    if (elapsed < INTRO_DELAY_MS + INTRO_DURATION_MS) {
      current = lerpParams(BOWL_HIDDEN, target, smoothstep((elapsed - INTRO_DELAY_MS) / INTRO_DURATION_MS));
    } else {
      current = lerpParams(current, target, CHASE);
    }
    renderBowl(image, withDrift(current, now), window.innerWidth / window.innerHeight);
    context.putImageData(image, 0, 0);
    frame = requestAnimationFrame(tick);
  };

  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
