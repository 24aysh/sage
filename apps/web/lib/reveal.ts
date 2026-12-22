/** Letter-by-letter reveal: invisible → blurred ghost → accent → final colour. */

export type RGB = [number, number, number];

export type RevealPalette = { final: RGB; accent: RGB; ghost: RGB; highlight: RGB };

export const HIGHLIGHT: RGB = [0x5b, 0x7c, 0xf0];

export const LIGHT_REVEAL: RevealPalette = {
  final: [0x0b, 0x1d, 0x3a],
  accent: [0x3f, 0x7c, 0xff],
  ghost: [0xff, 0xff, 0xff],
  highlight: HIGHLIGHT,
};

function blend(a: RGB, b: RGB, k: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r},${g},${bl})`;
}

/** Applies the reveal state for local progress `t` (0–1) to one character. */
function paintChar(char: HTMLElement, t: number, palette: RevealPalette) {
  const style = char.style;
  if (t <= 0.35) {
    const k = t / 0.35;
    style.opacity = String(k);
    style.color = blend(palette.ghost, palette.ghost, 1);
    style.filter = `blur(${8 - 6.5 * k}px)`;
  } else if (t <= 0.7) {
    const k = (t - 0.35) / 0.35;
    style.opacity = "1";
    style.color = blend(palette.ghost, palette.accent, k);
    style.filter = k >= 1 ? "none" : `blur(${1.5 * (1 - k)}px)`;
  } else {
    const k = (t - 0.7) / 0.3;
    const final = char.dataset.hl ? palette.highlight : palette.final;
    style.opacity = "1";
    style.color = blend(palette.accent, final, k);
    style.filter = "none";
  }
}

export type Reveal = { paint: (progress: number) => void };

/** Builds a painter for every `.c` character under `root`; it skips unchanged letters. */
export function createReveal(root: HTMLElement, spread: number, palette: RevealPalette): Reveal {
  const chars = Array.from(root.querySelectorAll<HTMLElement>(".c"));
  const last = new Float32Array(chars.length).fill(-1);
  const n = chars.length || 1;
  return {
    paint(progress: number) {
      chars.forEach((char, i) => {
        const raw = (progress * (1 + spread) - i / n) / spread;
        const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
        if (t === last[i]) return;
        last[i] = t;
        paintChar(char, t, palette);
      });
    },
  };
}
