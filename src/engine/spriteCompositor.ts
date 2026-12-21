import type {
  EyeExpression,
  SpriteAnimState,
  VisualConfig,
} from '../types/cat';
import {
  buildModularSpriteLayers,
  LUM_MID,
  LUM_OUTLINE,
  LUM_SHADOW,
  SPRITE_SIZE,
} from '../assets/sprites/pixelLayers';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 26, g: 26, b: 29 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function rgbToHsl({ r, g, b }: RGB): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h, s, l };
}

export function hslToRgb(h: number, s: number, l: number): RGB {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return {
    r: Math.round(r * 255),
    g: Math.round(g * 255),
    b: Math.round(b * 255),
  };
}

/**
 * Generates a crisp, clean Pixilart color ramp.
 * Keeps black coats (#1A1A1D) velvety charcoal (#2B2B33) so the user's pure-black 1px lineart
 * (face, eyes, whiskers, cute chest 'v', paws, tail) stays super crisp and readable!
 */
export function buildShadedRamp(hex: string): {
  outline: RGB;
  shadow: RGB;
  mid: RGB;
  highlight: RGB;
} {
  const raw = hexToRgb(hex);
  const { h, s, l } = rgbToHsl(raw);
  const isVeryDark = l < 0.16;

  const midL = isVeryDark ? 0.19 : l;
  const highlightL = Math.min(0.96, midL + 0.12);
  const shadowL = Math.max(0.06, midL - (isVeryDark ? 0.05 : 0.12));
  const outlineL = isVeryDark ? 0.04 : 0.08;

  return {
    outline: hslToRgb(h, Math.min(0.25, s), outlineL),
    shadow: hslToRgb(h, s, shadowL),
    mid: isVeryDark ? hslToRgb(h, Math.min(0.14, s), midL) : raw,
    highlight: hslToRgb(h, Math.max(0, s * 0.92), highlightL),
  };
}

const spriteCache = new Map<string, HTMLCanvasElement>();
const MAX_CACHE_ENTRIES = 600;

function makeCacheKey(
  visual: VisualConfig,
  animState: SpriteAnimState,
  eyeExpression: EyeExpression,
  frame: number
): string {
  return [
    visual.base_body,
    visual.pattern_type,
    visual.primary_hex,
    visual.secondary_hex,
    visual.tertiary_hex ?? '',
    visual.eye_hex,
    visual.accent_hex,
    animState,
    eyeExpression,
    frame % 4,
  ].join('|');
}

export function getCompositedCatSprite(
  visual: VisualConfig,
  animState: SpriteAnimState = 'idle',
  eyeExpression: EyeExpression = 'normal',
  frame = 0
): HTMLCanvasElement {
  const key = makeCacheKey(visual, animState, eyeExpression, frame);
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = false;
  const imgData = ctx.createImageData(SPRITE_SIZE, SPRITE_SIZE);
  const out = imgData.data;

  const layers = buildModularSpriteLayers(
    visual.base_body,
    visual.pattern_type,
    animState,
    eyeExpression,
    frame
  );

  const primaryRamp = buildShadedRamp(visual.primary_hex);
  const secondaryRamp = buildShadedRamp(visual.secondary_hex || visual.primary_hex);
  const tertiaryRamp = buildShadedRamp(visual.tertiary_hex || '#F5EFE6');
  const accentRgb = hexToRgb(visual.accent_hex || '#F2A2B4');
  const eyeRgb = hexToRgb(visual.eye_hex || '#E3A82B');
  const primaryLightness = rgbToHsl(hexToRgb(visual.primary_hex)).l;

  const pickRampColor = (
    ramp: ReturnType<typeof buildShadedRamp>,
    lum: number
  ): RGB => {
    if (lum <= LUM_OUTLINE) return ramp.outline;
    if (lum <= LUM_SHADOW) return ramp.shadow;
    if (lum <= LUM_MID) return ramp.mid;
    return ramp.highlight;
  };

  for (let i = 0; i < SPRITE_SIZE * SPRITE_SIZE; i++) {
    const p = i * 4;
    const baseLum = layers.baseLuminance[i];
    const patCode = layers.patternMask[i];
    const accCode = layers.accentMask[i];
    const eyeCode = layers.eyeMask[i];

    if (baseLum > 0) {
      let col: RGB;
      if (baseLum === LUM_OUTLINE) {
        // Pure crisp 1px dark Pixilart ink outline
        col = { r: 16, g: 14, b: 18 };
      } else if (patCode === 1) {
        col = pickRampColor(secondaryRamp, baseLum);
      } else if (patCode === 2) {
        col = pickRampColor(tertiaryRamp, baseLum);
      } else {
        col = pickRampColor(primaryRamp, baseLum);
      }
      out[p] = col.r;
      out[p + 1] = col.g;
      out[p + 2] = col.b;
      out[p + 3] = 255;
    }

    if (accCode === 1) {
      out[p] = accentRgb.r;
      out[p + 1] = accentRgb.g;
      out[p + 2] = accentRgb.b;
      out[p + 3] = 255;
    }

    if (eyeCode === 1) {
      out[p] = eyeRgb.r;
      out[p + 1] = eyeRgb.g;
      out[p + 2] = eyeRgb.b;
      out[p + 3] = 255;
    } else if (eyeCode === 2) {
      out[p] = 14;
      out[p + 1] = 12;
      out[p + 2] = 18;
      out[p + 3] = 255;
    } else if (eyeCode === 3) {
      out[p] = 255;
      out[p + 1] = 255;
      out[p + 2] = 255;
      out[p + 3] = 255;
    } else if (eyeCode === 4) {
      out[p] = primaryLightness < 0.16 ? 12 : 20;
      out[p + 1] = primaryLightness < 0.16 ? 12 : 18;
      out[p + 2] = primaryLightness < 0.16 ? 16 : 22;
      out[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  if (spriteCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = spriteCache.keys().next().value;
    if (oldestKey) spriteCache.delete(oldestKey);
  }
  spriteCache.set(key, canvas);
  return canvas;
}

export function clearSpriteCache(): void {
  spriteCache.clear();
}

export function getAllAnimStates(): SpriteAnimState[] {
  return [
    'idle',
    'walk',
    'sit',
    'loaf',
    'sleep',
    'stretch',
    'hide',
    'hiss',
    'pounce',
    'play',
    'eat',
    'belly_up',
    'knead',
    'dig',
    'purr_lean',
    'groom',
    'cuddle',
  ];
}
