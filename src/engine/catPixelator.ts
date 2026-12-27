import type { PatternType } from '../types/cat';
import { rgbToHex, rgbToHsl } from './spriteCompositor';

export interface RGBTuple {
  r: number;
  g: number;
  b: number;
}

export interface LabTuple {
  l: number; // 0..100
  a: number; // -128..127
  b: number; // -128..127
}

export type OutlineStyle = 'tinted' | 'ink' | 'none';
export type SegmentationModel = 'isnet_fp16' | 'isnet_quint8' | 'algorithmic';

export interface PreparedCatSession {
  width: number;
  height: number;
  /** Original untouched photo RGBA (used for Keep-Cat brush restoration) */
  originalRgba: Uint8ClampedArray;
  /** Continuous neural alpha matte (0..255); 255 for algorithmic foreground */
  alphaMatte: Uint8Array;
  /** Unmodified initial neural alpha matte (restored on mask reset!) */
  initialAlphaMatte: Uint8Array;
  /** Initial automatically isolated cat binary mask */
  initialCatMask: Uint8Array;
  /** Active binary cat mask (editable via Keep/Erase brush!) */
  catMask: Uint8Array;
  previewDataUrl: string;
  usedNeuralAI: boolean;
  modelUsed: SegmentationModel;
}

export interface PixelatedCatResult {
  primary_hex: string;
  secondary_hex: string;
  tertiary_hex?: string;
  eye_hex?: string;
  nose_hex?: string;
  pattern_type: PatternType;
  clusters: { hex: string; share: number }[];
  edgeFrequency: number;
  backgroundRemovedRatio: number;
  lightingFilteredCount: number;
  previewDataUrl: string;
  cutoutDataUrl: string;
  pixelatedDataUrl: string;
  gridSize: number;
  paletteColors: number;
  outlineStyle: OutlineStyle;
  usedNeuralAI: boolean;
  modelUsed: SegmentationModel;
  eyesDetectedCount: number;
  session?: PreparedCatSession;
}

export interface PixelatorOptions {
  gridSize?: number; // 24 | 32 | 48 | 64 (default 48 for exact facial/fur detail)
  paletteColors?: number; // 8 | 12 | 16 | 24 | 0 (0 = exact unquantized medoid)
  outlineStyle?: OutlineStyle;
  /** Legacy boolean alias for outlineStyle ('ink' vs 'none') */
  addInkOutline?: boolean;
  bgTolerance?: number; // Fallback threshold when neural AI is skipped/offline
  preferNeuralAI?: boolean;
  highPrecisionAI?: boolean; // Use isnet_fp16 at high resolution (default true)
  singleSubjectOnly?: boolean; // Keep primary cat component & drop stray toys/blankets
  onProgress?: (stage: string) => void;
}

// Fast lookup table for sRGB -> linear RGB
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

function labFInv(t: number): number {
  const t3 = t * t * t;
  return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787;
}

export function rgbToLab(rgb: RGBTuple): LabTuple {
  const r = SRGB_TO_LIN[Math.max(0, Math.min(255, Math.round(rgb.r)))];
  const g = SRGB_TO_LIN[Math.max(0, Math.min(255, Math.round(rgb.g)))];
  const b = SRGB_TO_LIN[Math.max(0, Math.min(255, Math.round(rgb.b)))];

  // D65 reference white
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;

  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);

  return {
    l: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

export function labToRgb(lab: LabTuple): RGBTuple {
  const fy = (lab.l + 16) / 116;
  const fx = lab.a / 500 + fy;
  const fz = fy - lab.b / 200;

  const x = 0.95047 * labFInv(fx);
  const y = labFInv(fy);
  const z = 1.08883 * labFInv(fz);

  const rl = x * 3.2404542 - y * 1.5371385 - z * 0.4985314;
  const gl = -x * 0.969266 + y * 1.8760108 + z * 0.041556;
  const bl = x * 0.0556434 - y * 0.2040259 + z * 1.0572252;

  const toSrgb = (v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(255, s * 255)));
  };

  return { r: toSrgb(rl), g: toSrgb(gl), b: toSrgb(bl) };
}

export function labDistSq(a: LabTuple, b: LabTuple): number {
  const dl = a.l - b.l;
  const da = a.a - b.a;
  const db = a.b - b.b;
  return dl * dl + da * da + db * db;
}

function labChroma(lab: LabTuple): number {
  return Math.hypot(lab.a, lab.b);
}

function circularHueDiffDeg(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2) * 360;
  return d > 180 ? 360 - d : d;
}

function isNonFelineChroma(rgb: RGBTuple): boolean {
  const { h, s, l } = rgbToHsl(rgb);
  const deg = h * 360;
  // Bright green, cyan, electric blue, purple, magenta studio/foliage backdrops
  return s > 0.22 && l > 0.12 && l < 0.92 && deg >= 68 && deg <= 332;
}

/**
 * Detects unmistakable synthetic neon toy / studio-screen chroma that NEVER occurs in cat fur
 * (e.g. neon red hanging rope next to Cady's ear, neon green plastic toy, bright green screen).
 * Never matches ginger/orange cat fur (h 16..45) or pink cat noses (s < 0.58).
 */
function isSyntheticPropChroma(rgb: RGBTuple): boolean {
  const { h, s, l } = rgbToHsl(rgb);
  const deg = h * 360;
  if (s > 0.34 && l > 0.16 && l < 0.88 && deg >= 72 && deg <= 205) return true; // neon green / cyan
  if (s > 0.32 && l > 0.16 && l < 0.88 && deg >= 250 && deg <= 336) return true; // purple / magenta
  if (s > 0.68 && l > 0.22 && l < 0.66 && (deg <= 12 || deg >= 344)) return true; // neon red toy/rope
  return false;
}

/**
 * Deterministic K-Means++ in perceptual CIE L*a*b* space.
 */
export function runLabKMeans(
  samples: LabTuple[],
  k: number,
  iterations = 12
): {
  centroids: LabTuple[];
  assignments: Uint8Array;
} {
  if (samples.length === 0) {
    return { centroids: [{ l: 15, a: 0, b: 0 }], assignments: new Uint8Array(0) };
  }
  const actualK = Math.max(1, Math.min(k, samples.length));
  const stride = Math.max(1, Math.floor(samples.length / 600));

  // Deterministic medoid-like first centroid (nearest to sample mean) instead of arbitrary samples[0]
  let meanL = 0;
  let meanA = 0;
  let meanB = 0;
  let sampleCount = 0;
  for (let i = 0; i < samples.length; i += stride) {
    meanL += samples[i].l;
    meanA += samples[i].a;
    meanB += samples[i].b;
    sampleCount++;
  }
  const meanLab: LabTuple =
    sampleCount > 0
      ? { l: meanL / sampleCount, a: meanA / sampleCount, b: meanB / sampleCount }
      : samples[0];
  let firstPx = samples[0];
  let firstDist = Infinity;
  for (let i = 0; i < samples.length; i += stride) {
    const d = labDistSq(samples[i], meanLab);
    if (d < firstDist) {
      firstDist = d;
      firstPx = samples[i];
    }
  }
  const centroids: LabTuple[] = [{ ...firstPx }];

  while (centroids.length < actualK) {
    let bestPx = samples[0];
    let bestDist = -1;
    for (let i = 0; i < samples.length; i += stride) {
      const px = samples[i];
      let minD = Infinity;
      for (const c of centroids) {
        const d = labDistSq(px, c);
        if (d < minD) minD = d;
      }
      if (minD > bestDist) {
        bestDist = minD;
        bestPx = px;
      }
    }
    centroids.push({ ...bestPx });
  }

  const assignments = new Uint8Array(samples.length);
  for (let iter = 0; iter < iterations; iter++) {
    const sums = Array.from({ length: actualK }, () => ({ l: 0, a: 0, b: 0, n: 0 }));
    for (let i = 0; i < samples.length; i++) {
      const px = samples[i];
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < actualK; c++) {
        const d = labDistSq(px, centroids[c]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      assignments[i] = bestC;
      sums[bestC].l += px.l;
      sums[bestC].a += px.a;
      sums[bestC].b += px.b;
      sums[bestC].n += 1;
    }
    for (let c = 0; c < actualK; c++) {
      if (sums[c].n > 0) {
        centroids[c] = {
          l: sums[c].l / sums[c].n,
          a: sums[c].a / sums[c].n,
          b: sums[c].b / sums[c].n,
        };
      }
    }
  }

  return { centroids, assignments };
}

/**
 * Legacy-compatible RGB K-Means++ helper (internally powered by CIELAB perceptual clustering!).
 */
export function runDeterministicKMeans(
  pixels: RGBTuple[],
  k: number,
  iterations = 12
): {
  centroids: RGBTuple[];
  assignments: Uint8Array;
} {
  if (pixels.length === 0) {
    return { centroids: [{ r: 30, g: 30, b: 34 }], assignments: new Uint8Array(0) };
  }
  const labs = pixels.map(rgbToLab);
  const { centroids, assignments } = runLabKMeans(labs, k, iterations);
  return {
    centroids: centroids.map(labToRgb),
    assignments,
  };
}

/**
 * Surgical neural alpha-matte cleanup:
 * 1. Hysteresis thresholding (high-confidence core + connected fine fur/ear tips)
 * 2. Synthetic neon toy/rope boundary protrusion pruning (protects interior cat eyes!)
 * 3. Largest center-weighted cat component isolation (removes floating cushions/debris)
 * 4. Enclosed small hole filling (fixes tiny dark-pupil / nostril alpha holes)
 */
export function refineNeuralCatMask(
  rgba: Uint8ClampedArray,
  alphaMatte: Uint8Array,
  width: number,
  height: number,
  singleSubjectOnly = true
): Uint8Array {
  const totalPx = width * height;
  const mask = new Uint8Array(totalPx);

  // Step 1: Hysteresis thresholding (core >= 172 grows into connected >= 92 fur edges/ear tips)
  const queue = new Int32Array(totalPx);
  let qHead = 0;
  let qTail = 0;
  for (let i = 0; i < totalPx; i++) {
    if (alphaMatte[i] >= 172) {
      mask[i] = 1;
      queue[qTail++] = i;
    }
  }
  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % width;
    const y = Math.floor(idx / width);
    const nbrs = [
      x > 0 ? idx - 1 : -1,
      x + 1 < width ? idx + 1 : -1,
      y > 0 ? idx - width : -1,
      y + 1 < height ? idx + width : -1,
    ];
    for (const n of nbrs) {
      if (n >= 0 && !mask[n] && alphaMatte[n] >= 92) {
        mask[n] = 1;
        queue[qTail++] = n;
      }
    }
  }

  let initialCount = 0;
  for (let i = 0; i < totalPx; i++) if (mask[i]) initialCount++;
  if (initialCount < totalPx * 0.015) return mask;

  // Step 2: Strip synthetic neon toy/rope protrusions touching outer mask edge (e.g. bright red rope / green toy)
  const propVisited = new Uint8Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    if (!mask[i] || propVisited[i]) continue;
    const rgb = { r: rgba[i * 4], g: rgba[i * 4 + 1], b: rgba[i * 4 + 2] };
    if (!isSyntheticPropChroma(rgb)) continue;

    const comp: number[] = [];
    const stack: number[] = [i];
    propVisited[i] = 1;
    let touchesBoundary = false;

    while (stack.length > 0) {
      const cur = stack.pop()!;
      comp.push(cur);
      const x = cur % width;
      const y = Math.floor(cur / width);
      if (x === 0 || x === width - 1 || y === 0 || y === height - 1) {
        touchesBoundary = true;
      }
      const nbrs = [
        x > 0 ? cur - 1 : -1,
        x + 1 < width ? cur + 1 : -1,
        y > 0 ? cur - width : -1,
        y + 1 < height ? cur + width : -1,
      ];
      for (const n of nbrs) {
        if (n < 0) continue;
        if (!mask[n]) {
          touchesBoundary = true;
        } else if (!propVisited[n]) {
          const nRgb = { r: rgba[n * 4], g: rgba[n * 4 + 1], b: rgba[n * 4 + 2] };
          if (isSyntheticPropChroma(nRgb)) {
            propVisited[n] = 1;
            stack.push(n);
          }
        }
      }
    }

    // Remove synthetic chroma cluster if it touches the outer silhouette edge or is too big to be a cat eye!
    if (touchesBoundary || comp.length > initialCount * 0.025) {
      for (const idx of comp) mask[idx] = 0;
    }
  }

  // Step 3: Connected component isolation (keep primary cat, drop stray fragments/cushions)
  const visited = new Uint8Array(totalPx);
  const components: { pixels: number[]; score: number }[] = [];
  for (let i = 0; i < totalPx; i++) {
    if (!mask[i] || visited[i]) continue;
    const pixels: number[] = [];
    const stack: number[] = [i];
    visited[i] = 1;
    let centerWeight = 0;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      pixels.push(cur);
      const cx = (cur % width) / width - 0.5;
      const cy = Math.floor(cur / width) / height - 0.5;
      centerWeight += Math.max(0.25, 1 - Math.hypot(cx, cy) * 1.1);
      const x = cur % width;
      const y = Math.floor(cur / width);
      const nbrs = [
        x > 0 ? cur - 1 : -1,
        x + 1 < width ? cur + 1 : -1,
        y > 0 ? cur - width : -1,
        y + 1 < height ? cur + width : -1,
      ];
      for (const n of nbrs) {
        if (n >= 0 && mask[n] && !visited[n]) {
          visited[n] = 1;
          stack.push(n);
        }
      }
    }
    components.push({ pixels, score: centerWeight });
  }

  components.sort((a, b) => b.score - a.score);
  const cleanMask = new Uint8Array(totalPx);
  if (components.length > 0) {
    const best = components[0];
    for (const idx of best.pixels) cleanMask[idx] = 1;
    if (!singleSubjectOnly) {
      for (let c = 1; c < components.length; c++) {
        if (components[c].pixels.length >= best.pixels.length * 0.14) {
          for (const idx of components[c].pixels) cleanMask[idx] = 1;
        }
      }
    }
  }

  // Step 4: Fill tiny enclosed interior holes (dark pupils / nostrils <= 1.2% of cat area)
  const catArea = components[0]?.pixels.length ?? 0;
  const maxHoleSize = Math.max(12, Math.round(catArea * 0.012));
  const extBg = new Uint8Array(totalPx);
  qHead = 0;
  qTail = 0;
  const pushBg = (idx: number) => {
    if (!cleanMask[idx] && !extBg[idx]) {
      extBg[idx] = 1;
      queue[qTail++] = idx;
    }
  };
  for (let x = 0; x < width; x++) {
    pushBg(x);
    pushBg((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    pushBg(y * width);
    pushBg(y * width + (width - 1));
  }
  while (qHead < qTail) {
    const cur = queue[qHead++];
    const x = cur % width;
    const y = Math.floor(cur / width);
    if (x > 0) pushBg(cur - 1);
    if (x + 1 < width) pushBg(cur + 1);
    if (y > 0) pushBg(cur - width);
    if (y + 1 < height) pushBg(cur + width);
  }

  const holeVisited = new Uint8Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    if (cleanMask[i] || extBg[i] || holeVisited[i]) continue;
    const hole: number[] = [];
    const stack: number[] = [i];
    holeVisited[i] = 1;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      hole.push(cur);
      const x = cur % width;
      const y = Math.floor(cur / width);
      const nbrs = [
        x > 0 ? cur - 1 : -1,
        x + 1 < width ? cur + 1 : -1,
        y > 0 ? cur - width : -1,
        y + 1 < height ? cur + width : -1,
      ];
      for (const n of nbrs) {
        if (n >= 0 && !cleanMask[n] && !extBg[n] && !holeVisited[n]) {
          holeVisited[n] = 1;
          stack.push(n);
        }
      }
    }
    if (hole.length <= maxHoleSize) {
      for (const idx of hole) cleanMask[idx] = 1;
    }
  }

  // Step 5: Multi-coat-aware clinging blanket wedge + narrow-neck foreign protrusion pruning!
  // Protects multi-color coats (tuxedo white paws, calico patches) by modeling up to 3 core fur colors,
  // while cleanly trimming beige/patterned blanket wedges and dangling straws/toys on narrow necks.
  let bMinX = width;
  let bMaxX = -1;
  let bMinY = height;
  let bMaxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (cleanMask[y * width + x]) {
        if (x < bMinX) bMinX = x;
        if (x > bMaxX) bMaxX = x;
        if (y < bMinY) bMinY = y;
        if (y > bMaxY) bMaxY = y;
      }
    }
  }
  const catBw = Math.max(1, bMaxX - bMinX + 1);
  const catBh = Math.max(1, bMaxY - bMinY + 1);
  const coreMaxY = Math.min(height - 4, Math.floor(bMinY + catBh * 0.85));

  const coreLabs: LabTuple[] = [];
  const sampleCoreStep = Math.max(1, Math.floor(catArea / 1800));
  let seenCore = 0;
  for (let y = Math.max(3, bMinY + 3); y < coreMaxY; y++) {
    for (let x = 3; x < width - 3; x++) {
      const idx = y * width + x;
      if (!cleanMask[idx]) continue;
      seenCore++;
      if (seenCore % sampleCoreStep !== 0) continue;
      if (cleanMask[idx - 3] && cleanMask[idx + 3] && cleanMask[idx - 3 * width] && cleanMask[idx + 3 * width]) {
        const p = idx * 4;
        coreLabs.push(rgbToLab({ r: rgba[p], g: rgba[p + 1], b: rgba[p + 2] }));
      }
    }
  }

  if (coreLabs.length >= 20) {
    const coreK = Math.min(3, coreLabs.length);
    const { centroids: rawCoreCentroids, assignments: coreAssign } = runLabKMeans(coreLabs, coreK, 10);
    const coreCounts = new Int32Array(rawCoreCentroids.length);
    for (let i = 0; i < coreAssign.length; i++) coreCounts[coreAssign[i]]++;
    const coreCentroids = rawCoreCentroids.filter((_, c) => coreCounts[c] >= coreLabs.length * 0.15);
    if (coreCentroids.length === 0 && rawCoreCentroids.length > 0) {
      coreCentroids.push(rawCoreCentroids[0]);
    }

    const minDistToCore = (lab: LabTuple): number => {
      let best = Infinity;
      for (const cc of coreCentroids) {
        const d = Math.sqrt(labDistSq(lab, cc));
        if (d < best) best = d;
      }
      return best;
    };

    // Collect exterior background pixels right along the lower boundary (within 12px outside mask)
    const extBorderLabs: LabTuple[] = [];
    for (let y = Math.floor(height * 0.6); y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (cleanMask[idx]) continue;
        const nearCat =
          (x >= 8 && cleanMask[idx - 8]) ||
          (x + 8 < width && cleanMask[idx + 8]) ||
          (y >= 8 && cleanMask[idx - 8 * width]);
        if (nearCat) {
          const p = idx * 4;
          extBorderLabs.push(rgbToLab({ r: rgba[p], g: rgba[p + 1], b: rgba[p + 2] }));
        }
      }
    }

    const bgCentroids =
      extBorderLabs.length >= 16
        ? runLabKMeans(extBorderLabs, Math.min(5, extBorderLabs.length), 10).centroids
        : [];
    const foreignBgs = bgCentroids.filter((bg) => minDistToCore(bg) > 30);

    // 5a. Trim clinging blanket/bed-rim wedges along bottom/sides that either match foreign exterior BG
    // OR are a small (<= 11%) strongly foreign chromatic rim (e.g. yellow cat-bed rim on pure black cat!)
    // White socks/paws (chroma < 12) and multi-color coat patches (in coreCentroids) are 100% protected!
    {
      const matchesForeignBg = (idx: number): boolean => {
        const p = idx * 4;
        const lab = rgbToLab({ r: rgba[p], g: rgba[p + 1], b: rgba[p + 2] });
        const dCore = minDistToCore(lab);
        if (dCore <= 26) return false;
        for (const bg of foreignBgs) {
          if (Math.sqrt(labDistSq(lab, bg)) < 25) return true;
        }
        // Strongly foreign chromatic prop/bed-rim touching bottom edge (never matches white paws!)
        if (dCore > 30 && labChroma(lab) >= 14) return true;
        return false;
      };

      const bVisited = new Uint8Array(totalPx);
      const startY = Math.floor(height * 0.55);
      for (let y = startY; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          if (!cleanMask[i] || bVisited[i]) continue;
          const onEdge =
            y >= height - 2 ||
            x <= 1 ||
            x >= width - 2 ||
            (x > 0 && !cleanMask[i - 1]) ||
            (x + 1 < width && !cleanMask[i + 1]) ||
            (y + 1 < height && !cleanMask[i + width]);
          if (!onEdge || !matchesForeignBg(i)) continue;

          const wedge: number[] = [];
          const stack: number[] = [i];
          bVisited[i] = 1;
          let touchesBottomOrSide = false;
          let matchedExtBgCount = 0;
          while (stack.length > 0) {
            const cur = stack.pop()!;
            wedge.push(cur);
            const cx = cur % width;
            const cy = Math.floor(cur / width);
            if (cy >= bMaxY - 3 || cx <= bMinX + 2 || cx >= bMaxX - 2) touchesBottomOrSide = true;
            if (foreignBgs.length > 0) {
              const cp = cur * 4;
              const cLab = rgbToLab({ r: rgba[cp], g: rgba[cp + 1], b: rgba[cp + 2] });
              for (const bg of foreignBgs) {
                if (Math.sqrt(labDistSq(cLab, bg)) < 25) {
                  matchedExtBgCount++;
                  break;
                }
              }
            }
            const nbrs = [
              cx > 0 ? cur - 1 : -1,
              cx + 1 < width ? cur + 1 : -1,
              cy > startY ? cur - width : -1,
              cy + 1 < height ? cur + width : -1,
            ];
            for (const n of nbrs) {
              if (n >= 0 && cleanMask[n] && !bVisited[n] && matchesForeignBg(n)) {
                bVisited[n] = 1;
                stack.push(n);
              }
            }
          }

          const maxArea = matchedExtBgCount >= wedge.length * 0.4 ? catArea * 0.22 : catArea * 0.11;
          if (touchesBottomOrSide && wedge.length >= 12 && wedge.length <= maxArea) {
            for (const idx of wedge) cleanMask[idx] = 0;
          }
        }
      }
    }

    // 5b. Narrow-neck foreign protrusion pruner (severs dangling yellow straws / blanket spikes
    // attached by thin bridges in the lower 72% of the cat, while 100% protecting upper ear tips!)
    const neckR = Math.max(2, Math.min(5, Math.round(Math.min(catBw, catBh) * 0.013)));
    const eroded = new Uint8Array(totalPx);
    for (let y = Math.max(neckR, bMinY); y <= Math.min(height - 1 - neckR, bMaxY); y++) {
      for (let x = Math.max(neckR, bMinX); x <= Math.min(width - 1 - neckR, bMaxX); x++) {
        const idx = y * width + x;
        if (!cleanMask[idx]) continue;
        if (
          cleanMask[idx - neckR] &&
          cleanMask[idx + neckR] &&
          cleanMask[idx - neckR * width] &&
          cleanMask[idx + neckR * width]
        ) {
          eroded[idx] = 1;
        }
      }
    }

    // Re-dilate the main eroded core by neckR so normal fur edges stay intact, leaving ONLY
    // narrow-neck tendrils / dangling objects in `thinProtrusion`!
    const coreKeep = new Uint8Array(totalPx);
    const eVisited = new Uint8Array(totalPx);
    let mainCore: number[] = [];
    for (let i = 0; i < totalPx; i++) {
      if (!eroded[i] || eVisited[i]) continue;
      const comp: number[] = [];
      const stack: number[] = [i];
      eVisited[i] = 1;
      while (stack.length > 0) {
        const cur = stack.pop()!;
        comp.push(cur);
        const cx = cur % width;
        const cy = Math.floor(cur / width);
        const nbrs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < width ? cur + 1 : -1,
          cy > 0 ? cur - width : -1,
          cy + 1 < height ? cur + width : -1,
        ];
        for (const n of nbrs) {
          if (n >= 0 && eroded[n] && !eVisited[n]) {
            eVisited[n] = 1;
            stack.push(n);
          }
        }
      }
      if (comp.length > mainCore.length) mainCore = comp;
    }

    if (mainCore.length >= catArea * 0.45) {
      for (const idx of mainCore) {
        const cx = idx % width;
        const cy = Math.floor(idx / width);
        const y0 = Math.max(0, cy - neckR);
        const y1 = Math.min(height - 1, cy + neckR);
        const x0 = Math.max(0, cx - neckR);
        const x1 = Math.min(width - 1, cx + neckR);
        for (let ny = y0; ny <= y1; ny++) {
          const row = ny * width;
          for (let nx = x0; nx <= x1; nx++) {
            if (cleanMask[row + nx]) coreKeep[row + nx] = 1;
          }
        }
      }

      const earProtectY = bMinY + catBh * 0.28;
      const pVisited = new Uint8Array(totalPx);
      let prunedAny = false;
      for (let i = 0; i < totalPx; i++) {
        if (!cleanMask[i] || coreKeep[i] || pVisited[i]) continue;
        const comp: number[] = [];
        const stack: number[] = [i];
        pVisited[i] = 1;
        let sumY = 0;
        let sumL = 0;
        let sumA = 0;
        let sumB = 0;
        let sumAlpha = 0;
        while (stack.length > 0) {
          const cur = stack.pop()!;
          comp.push(cur);
          const cx = cur % width;
          const cy = Math.floor(cur / width);
          sumY += cy;
          sumAlpha += alphaMatte[cur];
          const p = cur * 4;
          const lab = rgbToLab({ r: rgba[p], g: rgba[p + 1], b: rgba[p + 2] });
          sumL += lab.l;
          sumA += lab.a;
          sumB += lab.b;
          const nbrs = [
            cx > 0 ? cur - 1 : -1,
            cx + 1 < width ? cur + 1 : -1,
            cy > 0 ? cur - width : -1,
            cy + 1 < height ? cur + width : -1,
          ];
          for (const n of nbrs) {
            if (n >= 0 && cleanMask[n] && !coreKeep[n] && !pVisited[n]) {
              pVisited[n] = 1;
              stack.push(n);
            }
          }
        }

        if (comp.length < 8 || comp.length > catArea * 0.085) continue;
        const meanY = sumY / comp.length;
        if (meanY < earProtectY) continue; // Protect upper ear tips!

        const meanLab: LabTuple = {
          l: sumL / comp.length,
          a: sumA / comp.length,
          b: sumB / comp.length,
        };
        const meanAlpha = sumAlpha / comp.length;
        const coreDist = minDistToCore(meanLab);
        let bgDist = Infinity;
        for (const bg of foreignBgs) {
          const d = Math.sqrt(labDistSq(meanLab, bg));
          if (d < bgDist) bgDist = d;
        }

        const isForeignObject = coreDist > 30;
        const isLowAlphaForeign = meanAlpha < 198 && coreDist > 18;
        const isBgSpike = bgDist < 20 && coreDist > 20;

        if (isForeignObject || isLowAlphaForeign || isBgSpike) {
          for (const idx of comp) cleanMask[idx] = 0;
          prunedAny = true;
        }
      }

      // If pruning severed any tiny isolated fragments, keep primary component cleanly
      if (prunedAny && singleSubjectOnly) {
        const reVis = new Uint8Array(totalPx);
        let bestComp: number[] = [];
        for (let i = 0; i < totalPx; i++) {
          if (!cleanMask[i] || reVis[i]) continue;
          const comp: number[] = [];
          const stack: number[] = [i];
          reVis[i] = 1;
          while (stack.length > 0) {
            const cur = stack.pop()!;
            comp.push(cur);
            const cx = cur % width;
            const cy = Math.floor(cur / width);
            const nbrs = [
              cx > 0 ? cur - 1 : -1,
              cx + 1 < width ? cur + 1 : -1,
              cy > 0 ? cur - width : -1,
              cy + 1 < height ? cur + width : -1,
            ];
            for (const n of nbrs) {
              if (n >= 0 && cleanMask[n] && !reVis[n]) {
                reVis[n] = 1;
                stack.push(n);
              }
            }
          }
          if (comp.length > bestComp.length) bestComp = comp;
        }
        if (bestComp.length > 0) {
          cleanMask.fill(0);
          for (const idx of bestComp) cleanMask[idx] = 1;
        }
      }
    }
  }

  return cleanMask;
}

/**
 * Removes background color fringe / green-screen spill from semi-transparent fur boundary pixels
 * by pulling pure fur RGB inward from adjacent high-confidence interior pixels!
 */
export function decontaminateEdgeColors(
  originalRgba: Uint8ClampedArray,
  catMask: Uint8Array,
  alphaMatte: Uint8Array,
  width: number,
  height: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(originalRgba);
  const totalPx = width * height;

  // Mark pixels that are safely inside the cat (>= 2px away from background and opaque)
  const isPureInterior = new Uint8Array(totalPx);
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      if (!catMask[i] || alphaMatte[i] < 242) continue;
      if (
        catMask[i - 1] &&
        catMask[i + 1] &&
        catMask[i - width] &&
        catMask[i + width] &&
        catMask[i - 2] &&
        catMask[i + 2] &&
        catMask[i - width * 2] &&
        catMask[i + width * 2]
      ) {
        const rgb = { r: originalRgba[i * 4], g: originalRgba[i * 4 + 1], b: originalRgba[i * 4 + 2] };
        if (!isSyntheticPropChroma(rgb)) {
          isPureInterior[i] = 1;
        }
      }
    }
  }

  // Clean boundary / low-alpha fur pixels that picked up background halo bleed
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!catMask[i] || isPureInterior[i]) continue;

      const p = i * 4;
      const rgb = { r: originalRgba[p], g: originalRgba[p + 1], b: originalRgba[p + 2] };
      const needsClean = alphaMatte[i] < 236 || isNonFelineChroma(rgb);
      if (!needsClean) continue;

      // Sample nearest pure interior fur pixels in a 7x7 window, weighting similar lightness higher
      // so sharp black/white tuxedo boundaries never turn muddy gray!
      const edgeLum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
      const isNonFeline = isNonFelineChroma(rgb);
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;
      for (let dy = -3; dy <= 3; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -3; dx <= 3; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const ni = ny * width + nx;
          if (isPureInterior[ni]) {
            const np = ni * 4;
            const nr = originalRgba[np];
            const ng = originalRgba[np + 1];
            const nb = originalRgba[np + 2];
            const distW = 1 / (1 + dx * dx + dy * dy);
            const nLum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
            const lumW = isNonFeline ? 1 : 1 / (1 + Math.abs(nLum - edgeLum) / 48);
            const w = distW * lumW;
            sr += nr * w;
            sg += ng * w;
            sb += nb * w;
            sw += w;
          }
        }
      }

      if (sw > 0) {
        const ir = Math.round(sr / sw);
        const ig = Math.round(sg / sw);
        const ib = Math.round(sb / sw);
        const blend = isNonFeline ? 1.0 : Math.max(0.45, 1 - alphaMatte[i] / 255);
        out[p] = Math.round(rgb.r * (1 - blend) + ir * blend);
        out[p + 1] = Math.round(rgb.g * (1 - blend) + ig * blend);
        out[p + 2] = Math.round(rgb.b * (1 - blend) + ib * blend);
      }
    }
  }

  return out;
}

/**
 * Multi-orientation, pupil-verified, pair-scored feline eye detector!
 * Works upright, tilted, loafing, AND completely upside-down (like Dolly Purrton!).
 * Returns `eyeMask` (0=none, 1=iris, 2=dark pupil, 3=white catchlight) + exact `eyeHex`.
 */
export function detectCatEyes(
  rgba: Uint8ClampedArray,
  catMask: Uint8Array,
  width: number,
  height: number
): {
  eyeMask: Uint8Array;
  eyeHex?: string;
  eyesDetectedCount: number;
  eyeCenters: { x: number; y: number }[];
} {
  const totalPx = width * height;
  const eyeMask = new Uint8Array(totalPx);

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let catArea = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (catMask[y * width + x]) {
        catArea++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (catArea < 120 || maxX <= minX || maxY <= minY) {
    return { eyeMask, eyesDetectedCount: 0, eyeCenters: [] };
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const erodeR = Math.max(2, Math.round(Math.min(bw, bh) * 0.025));

  // Erode mask so outer fur rim is excluded from eye search
  const interior = new Uint8Array(totalPx);
  for (let y = minY + erodeR; y <= maxY - erodeR; y++) {
    for (let x = minX + erodeR; x <= maxX - erodeR; x++) {
      const idx = y * width + x;
      if (
        catMask[idx] &&
        catMask[idx - erodeR] &&
        catMask[idx + erodeR] &&
        catMask[idx - erodeR * width] &&
        catMask[idx + erodeR * width]
      ) {
        interior[idx] = 1;
      }
    }
  }

  // Estimate overall coat median lightness so cool skylight glare on jet-black fur is never mistaken for blue eyes!
  const coatLums: number[] = [];
  const coatStep = Math.max(1, Math.floor(catArea / 600));
  let coatSeen = 0;
  for (let y = minY + erodeR; y <= maxY - erodeR; y++) {
    for (let x = minX + erodeR; x <= maxX - erodeR; x++) {
      const idx = y * width + x;
      if (!interior[idx]) continue;
      coatSeen++;
      if (coatSeen % coatStep !== 0) continue;
      const p = idx * 4;
      coatLums.push(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
    }
  }
  coatLums.sort((a, b) => a - b);
  const coatMedianLum = coatLums.length > 0 ? coatLums[Math.floor(coatLums.length / 2)] : 120;
  const isVeryDarkCoat = coatMedianLum < 48;

  // Classify authentic feline iris candidate pixels:
  // 1 = green/olive/sage, 2 = Siamese/kitten blue, 3 = gold/amber/hazel/copper
  const candIris = new Uint8Array(totalPx);
  for (let y = minY + erodeR; y <= maxY - erodeR; y++) {
    for (let x = minX + erodeR; x <= maxX - erodeR; x++) {
      const idx = y * width + x;
      if (!interior[idx]) continue;
      const p = idx * 4;
      const rgb = { r: rgba[p], g: rgba[p + 1], b: rgba[p + 2] };
      const { h, s, l } = rgbToHsl(rgb);
      const deg = h * 360;
      const lab = rgbToLab(rgb);

      // Emerald, mint, yellow-green, olive-green, and soft sage-green eyes (Sailor, Tucker, Dolly, Milky Way, Natasha, Vera, Luigi)
      const isGreenOlive =
        (deg >= 50 && deg <= 178 && s >= 0.14 && l >= 0.22 && l <= 0.88) ||
        (deg >= 68 && deg <= 174 && s >= 0.07 && l >= 0.24 && l <= 0.82 && lab.a <= -2.5);
      // Siamese ice-blue / sapphire / pale blue eyes (Reeses, Peanut Butter) — require higher saturation on dark coats to block skylight glare!
      const isBlueSiamese =
        deg >= 184 &&
        deg <= 248 &&
        l >= 0.22 &&
        l <= 0.88 &&
        (isVeryDarkCoat
          ? s >= 0.24 && lab.b <= -11.0
          : s >= 0.075 && lab.b <= -2.5);
      // Golden / hazel-amber / copper eyes (Cady, Dewey, Tucker, Natasha)
      const isGoldAmber =
        (deg >= 34 && deg < 50 && s >= 0.22 && l >= 0.26 && l <= 0.82 && lab.b >= 14) ||
        (deg >= 24 && deg < 34 && s >= 0.42 && l >= 0.28 && l <= 0.68 && lab.b >= 22);

      if (isGreenOlive) {
        candIris[idx] = 1;
      } else if (isBlueSiamese) {
        candIris[idx] = 2;
      } else if (isGoldAmber) {
        candIris[idx] = 3;
      }
    }
  }

  // Group candidate iris pixels into blobs:
  // Direct 8-connected iris pixels join unconditionally, AND we bridge across DARK PUPIL SLITS (lum < 58)
  // up to pupilBridgeR pixels so left+right iris halves unite cleanly WITHOUT ever leaking into tabby fur!
  const pupilBridgeR = Math.max(2, Math.min(10, Math.round(Math.min(bw, bh) / 48)));
  const isDarkPupilPx = (idx: number): boolean => {
    const p = idx * 4;
    return 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2] < 58;
  };
  const visited = new Uint8Array(totalPx);

  interface EyeBlob {
    pixels: number[];
    cx: number;
    cy: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    meanLab: LabTuple;
    meanRgb: RGBTuple;
    irisKind: 1 | 2 | 3; // 1=green/olive, 2=blue, 3=gold/amber
    enclosedPupilHits: number;
    pupilScore: number;
    score: number;
  }

  const minEyeArea = Math.max(4, Math.round(catArea * 0.00014));
  const maxEyeArea = Math.round(catArea * 0.036);
  const blobs: EyeBlob[] = [];

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const i = y * width + x;
      if (!candIris[i] || visited[i]) continue;

      const pixels: number[] = [];
      const stack: number[] = [i];
      visited[i] = 1;
      let sx = 0;
      let sy = 0;
      let bMinX = x;
      let bMaxX = x;
      let bMinY = y;
      let bMaxY = y;

      while (stack.length > 0) {
        const cur = stack.pop()!;
        pixels.push(cur);
        const cx = cur % width;
        const cy = Math.floor(cur / width);
        sx += cx;
        sy += cy;
        if (cx < bMinX) bMinX = cx;
        if (cx > bMaxX) bMaxX = cx;
        if (cy < bMinY) bMinY = cy;
        if (cy > bMaxY) bMaxY = cy;

        // 8-neighbor direct iris growth
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < minY || ny > maxY) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if (nx < minX || nx > maxX) continue;
            const ni = ny * width + nx;
            if (candIris[ni] && !visited[ni]) {
              visited[ni] = 1;
              stack.push(ni);
            }
          }
        }

        // Pupil-slit ray bridge: step horizontally/vertically across contiguous dark pupil pixels to unite split iris halves!
        for (const [ddx, ddy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          let sawDark = false;
          for (let step = 1; step <= pupilBridgeR; step++) {
            const nx = cx + ddx * step;
            const ny = cy + ddy * step;
            if (nx < minX || nx > maxX || ny < minY || ny > maxY) break;
            const ni = ny * width + nx;
            if (candIris[ni]) {
              if (sawDark && !visited[ni]) {
                visited[ni] = 1;
                stack.push(ni);
              }
              break;
            }
            if (catMask[ni] && isDarkPupilPx(ni)) {
              sawDark = true;
            } else {
              break; // Hit fur -> STOP immediately! Never bridge into surrounding fur!
            }
          }
        }
      }

      if (pixels.length < minEyeArea || pixels.length > maxEyeArea) continue;
      const boxW = bMaxX - bMinX + 1;
      const boxH = bMaxY - bMinY + 1;
      const aspect = boxW / Math.max(1, boxH);
      const fill = pixels.length / (boxW * boxH);
      if (aspect < 0.25 || aspect > 4.2 || fill < 0.2) continue;

      // Compute mean iris RGB/LAB and dominant iris kind
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let k1 = 0;
      let k2 = 0;
      let k3 = 0;
      const blobSet = new Set<number>(pixels);
      for (const idx of pixels) {
        const p = idx * 4;
        sr += rgba[p];
        sg += rgba[p + 1];
        sb += rgba[p + 2];
        if (candIris[idx] === 1) k1++;
        else if (candIris[idx] === 2) k2++;
        else k3++;
      }
      const irisKind: 1 | 2 | 3 = k1 >= k2 && k1 >= k3 ? 1 : k2 >= k3 ? 2 : 3;
      const meanRgb = {
        r: Math.round(sr / pixels.length),
        g: Math.round(sg / pixels.length),
        b: Math.round(sb / pixels.length),
      };
      const meanLab = rgbToLab(meanRgb);

      // Compute ENCLOSED dark pupil pixels (strictly flanked by iris on opposite sides inside the eye!)
      // This distinguishes a real cat eye pupil from exterior black fur around a specular glare spot!
      let enclosedPupilHits = 0;
      let innerNonIris = 0;
      const rowMinX = new Int32Array(boxH).fill(width);
      const rowMaxX = new Int32Array(boxH).fill(-1);
      const colMinY = new Int32Array(boxW).fill(height);
      const colMaxY = new Int32Array(boxW).fill(-1);
      for (const idx of pixels) {
        const px = idx % width;
        const py = Math.floor(idx / width);
        const ry = py - bMinY;
        const rx = px - bMinX;
        if (px < rowMinX[ry]) rowMinX[ry] = px;
        if (px > rowMaxX[ry]) rowMaxX[ry] = px;
        if (py < colMinY[rx]) colMinY[rx] = py;
        if (py > colMaxY[rx]) colMaxY[rx] = py;
      }

      for (let py = bMinY; py <= bMaxY; py++) {
        const ry = py - bMinY;
        for (let px = bMinX; px <= bMaxX; px++) {
          const rx = px - bMinX;
          const pi = py * width + px;
          if (!catMask[pi] || blobSet.has(pi)) continue;
          const inHoriz = px > rowMinX[ry] && px < rowMaxX[ry];
          const inVert = py > colMinY[rx] && py < colMaxY[rx];
          if (!inHoriz && !inVert) continue;
          innerNonIris++;
          const pp = pi * 4;
          const lum = 0.299 * rgba[pp] + 0.587 * rgba[pp + 1] + 0.114 * rgba[pp + 2];
          if (lum < 64) enclosedPupilHits++;
        }
      }

      // Also measure dark border pixels (helps on small/synthetic eyes where pupil is 1px or solid iris)
      let darkHits = 0;
      let boxTotal = 0;
      const pad = Math.max(2, Math.round(Math.min(boxW, boxH) * 0.28));
      for (let py = Math.max(minY, bMinY - pad); py <= Math.min(maxY, bMaxY + pad); py++) {
        for (let px = Math.max(minX, bMinX - pad); px <= Math.min(maxX, bMaxX + pad); px++) {
          const pi = py * width + px;
          if (!catMask[pi] || candIris[pi]) continue;
          boxTotal++;
          const pp = pi * 4;
          const lum = 0.299 * rgba[pp] + 0.587 * rgba[pp + 1] + 0.114 * rgba[pp + 2];
          if (lum < 58) darkHits++;
        }
      }
      const borderDarkRatio = boxTotal > 0 ? darkHits / boxTotal : 0;
      const enclosedRatio = innerNonIris > 0 ? enclosedPupilHits / innerNonIris : 0;

      // Strict anti-glare / anti-fur-patch gate:
      // Gold/amber fur patches (e.g. Cady's beige brow) MUST have an enclosed dark pupil!
      // Low-saturation blue-gray glare on dark coats MUST have an enclosed dark pupil!
      const { h, s } = rgbToHsl(meanRgb);
      const deg = h * 360;
      if (irisKind === 3 && enclosedPupilHits < 2) continue;
      if (irisKind === 2 && s < 0.20 && enclosedPupilHits < 2) continue;

      let pupilScore: number;
      if (enclosedPupilHits >= 2) {
        pupilScore = 1.45 + Math.min(1.6, enclosedRatio * 2.2);
      } else if (irisKind === 1 && s >= 0.22 && borderDarkRatio >= 0.06) {
        // Vivid emerald/green iris (never occurs in fur or glare!)
        pupilScore = 1.0 + Math.min(1.2, borderDarkRatio * 2.4);
      } else if (borderDarkRatio >= 0.08 && !isVeryDarkCoat) {
        pupilScore = 0.9 + Math.min(1.0, borderDarkRatio * 2.0);
      } else {
        pupilScore = 0.3;
      }

      // Prefer jewel-green/olive/blue irises over golden amber (which can overlap warm tan fur)
      const hueConfidence = deg >= 50 && deg <= 248 ? 1.5 : 0.85;
      const score = Math.sqrt(pixels.length) * pupilScore * hueConfidence * (0.5 + fill);

      blobs.push({
        pixels,
        cx: sx / pixels.length,
        cy: sy / pixels.length,
        minX: bMinX,
        maxX: bMaxX,
        minY: bMinY,
        maxY: bMaxY,
        meanLab,
        meanRgb,
        irisKind,
        enclosedPupilHits,
        pupilScore,
        score,
      });
    }
  }

  if (blobs.length === 0) {
    return { eyeMask, eyesDetectedCount: 0, eyeCenters: [] };
  }

  // Pair-Symmetry Scoring: find the best matching pair of cat eyes!
  let selected: EyeBlob[] = [];
  let bestPairScore = -1;

  for (let i = 0; i < blobs.length; i++) {
    for (let j = i + 1; j < blobs.length; j++) {
      const a = blobs[i];
      const b = blobs[j];
      const sizeRatio = Math.min(a.pixels.length, b.pixels.length) / Math.max(a.pixels.length, b.pixels.length);
      if (sizeRatio < 0.25) continue;

      const colorDiff = Math.sqrt(
        (a.meanLab.a - b.meanLab.a) ** 2 + (a.meanLab.b - b.meanLab.b) ** 2
      );
      const isHeterochromia =
        colorDiff > 28 &&
        sizeRatio >= 0.45 &&
        a.enclosedPupilHits >= 2 &&
        b.enclosedPupilHits >= 2 &&
        ((a.irisKind === 2 && b.irisKind !== 2) || (b.irisKind === 2 && a.irisKind !== 2));
      if (colorDiff > 28 && !isHeterochromia) continue;

      const dist = Math.hypot(a.cx - b.cx, a.cy - b.cy);
      const avgDiam =
        (Math.hypot(a.maxX - a.minX + 1, a.maxY - a.minY + 1) +
          Math.hypot(b.maxX - b.minX + 1, b.maxY - b.minY + 1)) *
        0.5;
      if (dist < avgDiam * 0.85 || dist > Math.max(bw, bh) * 0.65) continue;

      // Require strong dark pupil presence on at least one eye so random fur highlights never pair up!
      if (a.pupilScore < 0.85 && b.pupilScore < 0.85) continue;

      const colorFactor = isHeterochromia ? 0.88 : 1.3 - colorDiff / 65;
      const pairScore = (a.score + b.score) * (0.6 + sizeRatio * 0.4) * colorFactor;
      if (pairScore > bestPairScore) {
        bestPairScore = pairScore;
        selected = [a, b];
      }
    }
  }

  // Fallback for side-profile / one-eyed cats if a single super-confident eye with dark pupil exists
  if (selected.length === 0) {
    blobs.sort((a, b) => b.score - a.score);
    if (blobs[0].pupilScore >= 1.15 && blobs[0].score > 6) {
      selected = [blobs[0]];
    }
  }

  if (selected.length === 0) {
    return { eyeMask, eyesDetectedCount: 0, eyeCenters: [] };
  }

  // Paint iris (1), STRICTLY ENCLOSED dark pupil (2), and white eye catchlight (3) into eyeMask
  // Never paint exterior black fur corners of the bounding box as pupil!
  const irisSamples: { rgb: RGBTuple; vividness: number }[] = [];

  for (const blob of selected) {
    const boxW = blob.maxX - blob.minX + 1;
    const boxH = blob.maxY - blob.minY + 1;
    const rowMinX = new Int32Array(boxH).fill(width);
    const rowMaxX = new Int32Array(boxH).fill(-1);
    const colMinY = new Int32Array(boxW).fill(height);
    const colMaxY = new Int32Array(boxW).fill(-1);

    for (const idx of blob.pixels) {
      eyeMask[idx] = 1;
      const px = idx % width;
      const py = Math.floor(idx / width);
      const ry = py - blob.minY;
      const rx = px - blob.minX;
      if (px < rowMinX[ry]) rowMinX[ry] = px;
      if (px > rowMaxX[ry]) rowMaxX[ry] = px;
      if (py < colMinY[rx]) colMinY[rx] = py;
      if (py > colMaxY[rx]) colMaxY[rx] = py;

      const p = idx * 4;
      const rgb = { r: rgba[p], g: rgba[p + 1], b: rgba[p + 2] };
      const lab = rgbToLab(rgb);
      irisSamples.push({ rgb, vividness: labChroma(lab) * 1.4 + lab.l * 0.55 });
    }

    // Capture dark pupil slit & white sparkle ONLY strictly enclosed between iris pixels!
    for (let py = blob.minY; py <= blob.maxY; py++) {
      const ry = py - blob.minY;
      for (let px = blob.minX; px <= blob.maxX; px++) {
        const rx = px - blob.minX;
        const pi = py * width + px;
        if (!catMask[pi] || eyeMask[pi] === 1) continue;
        const inHoriz = px > rowMinX[ry] && px < rowMaxX[ry];
        const inVert = py > colMinY[rx] && py < colMaxY[rx];
        if (!inHoriz && !inVert) continue;
        const pp = pi * 4;
        const lum = 0.299 * rgba[pp] + 0.587 * rgba[pp + 1] + 0.114 * rgba[pp + 2];
        if (lum < 54) {
          eyeMask[pi] = 2; // crisp enclosed dark pupil!
        } else if (lum > 212) {
          eyeMask[pi] = 3; // bright eye sparkle catchlight!
        }
      }
    }
  }

  // Extract true vivid eye iris color (average 55th..95th percentile vividness so upper-eyelid shadow doesn't muddy it!)
  let eyeHex: string | undefined;
  if (irisSamples.length > 0) {
    irisSamples.sort((a, b) => a.vividness - b.vividness);
    const lo = Math.floor(irisSamples.length * 0.52);
    const hi = Math.max(lo + 1, Math.ceil(irisSamples.length * 0.95));
    let sr = 0;
    let sg = 0;
    let sb = 0;
    const count = hi - lo;
    for (let i = lo; i < hi; i++) {
      sr += irisSamples[i].rgb.r;
      sg += irisSamples[i].rgb.g;
      sb += irisSamples[i].rgb.b;
    }
    eyeHex = rgbToHex({
      r: Math.round(sr / count),
      g: Math.round(sg / count),
      b: Math.round(sb / count),
    });
  }

  return {
    eyeMask,
    eyeHex,
    eyesDetectedCount: selected.length,
    eyeCenters: selected.map((b) => ({ x: b.cx, y: b.cy })),
  };
}

/**
 * Detects a compact pink/terracotta feline nose relative to detected eye pair
 * so the cat's nose stays crisp & recognizable in pixel art!
 */
function detectCatNose(
  rgba: Uint8ClampedArray,
  catMask: Uint8Array,
  eyeMask: Uint8Array,
  eyeCenters: { x: number; y: number }[],
  width: number,
  height: number
): { noseMask: Uint8Array; noseHex?: string } {
  const noseMask = new Uint8Array(width * height);
  if (eyeCenters.length !== 2) return { noseMask };

  const [e1, e2] = eyeCenters;
  const midX = (e1.x + e2.x) * 0.5;
  const midY = (e1.y + e2.y) * 0.5;
  const eyeDist = Math.hypot(e2.x - e1.x, e2.y - e1.y);
  if (eyeDist < 6) return { noseMask };

  // Check both perpendicular directions from the eye axis (handles upright AND upside-down cats!)
  const ux = (e2.x - e1.x) / eyeDist;
  const uy = (e2.y - e1.y) / eyeDist;
  const perpDirs: [number, number][] = [
    [-uy, ux],
    [uy, -ux],
  ];

  let bestPixels: number[] = [];
  let bestScore = -1;

  for (const [pxDir, pyDir] of perpDirs) {
    const targetX = midX + pxDir * eyeDist * 0.55;
    const targetY = midY + pyDir * eyeDist * 0.55;
    const searchR = Math.max(4, Math.round(eyeDist * 0.42));

    const foundPink: number[] = [];
    let pinkSum = 0;
    let ringLumSum = 0;
    let ringCount = 0;
    for (let y = Math.max(0, Math.floor(targetY - searchR)); y <= Math.min(height - 1, Math.ceil(targetY + searchR)); y++) {
      for (let x = Math.max(0, Math.floor(targetX - searchR)); x <= Math.min(width - 1, Math.ceil(targetX + searchR)); x++) {
        const d = Math.hypot(x - targetX, y - targetY);
        if (d > searchR) continue;
        const idx = y * width + x;
        if (!catMask[idx] || eyeMask[idx]) continue;
        const p = idx * 4;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        if (d >= searchR * 0.6) {
          ringLumSum += 0.299 * r + 0.587 * g + 0.114 * b;
          ringCount++;
        }
        const lab = rgbToLab({ r, g, b });
        // Rosy pink or warm terracotta cat nose: positive a* (red/pink) without being pure orange fur
        if (lab.a >= 8.5 && lab.l >= 28 && lab.l <= 82 && lab.b >= -4 && lab.b <= 26) {
          foundPink.push(idx);
          pinkSum += lab.a;
        }
      }
    }

    if (foundPink.length >= 4 && foundPink.length <= eyeDist * eyeDist * 0.35 && pinkSum > bestScore) {
      bestScore = pinkSum;
      bestPixels = foundPink;
    } else if (bestPixels.length === 0 && ringCount > 0) {
      // Fallback: compact dark leather nose (tabby/tuxedo/Siamese) contrasting cleanly against lighter muzzle fur!
      const muzzleLum = ringLumSum / ringCount;
      if (muzzleLum >= 85) {
        const darkR = Math.max(3, Math.round(eyeDist * 0.24));
        const foundDark: number[] = [];
        let darkContrast = 0;
        for (let y = Math.max(0, Math.floor(targetY - darkR)); y <= Math.min(height - 1, Math.ceil(targetY + darkR)); y++) {
          for (let x = Math.max(0, Math.floor(targetX - darkR)); x <= Math.min(width - 1, Math.ceil(targetX + darkR)); x++) {
            if (Math.hypot(x - targetX, y - targetY) > darkR) continue;
            const idx = y * width + x;
            if (!catMask[idx] || eyeMask[idx]) continue;
            const p = idx * 4;
            const lum = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
            if (lum < 62 && muzzleLum - lum >= 36) {
              foundDark.push(idx);
              darkContrast += muzzleLum - lum;
            }
          }
        }
        if (foundDark.length >= 4 && foundDark.length <= eyeDist * eyeDist * 0.18 && darkContrast > bestScore) {
          bestScore = darkContrast;
          bestPixels = foundDark;
        }
      }
    }
  }

  if (bestPixels.length === 0) return { noseMask };
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (const idx of bestPixels) {
    noseMask[idx] = 1;
    const p = idx * 4;
    sr += rgba[p];
    sg += rgba[p + 1];
    sb += rgba[p + 2];
  }
  const noseHex = rgbToHex({
    r: Math.round(sr / bestPixels.length),
    g: Math.round(sg / bestPixels.length),
    b: Math.round(sb / bestPixels.length),
  });
  return { noseMask, noseHex };
}

/**
 * Pure RGBA cat-only analyzer (CIELAB perceptual clustering, multi-orientation eye detection,
 * specular glare & shadow filtering, and algorithmic fallback when no neural mask is supplied).
 */
export function analyzeCatPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  bgTolerance = 54,
  precomputedAlphaMask?: Uint8Array
): {
  primary_hex: string;
  secondary_hex: string;
  tertiary_hex?: string;
  eye_hex?: string;
  nose_hex?: string;
  pattern_type: PatternType;
  clusters: { hex: string; share: number }[];
  edgeFrequency: number;
  backgroundRemovedRatio: number;
  lightingFilteredCount: number;
  catMask: Uint8Array;
  eyeMask: Uint8Array;
  noseMask: Uint8Array;
  eyesDetectedCount: number;
} {
  const totalPx = width * height;
  const getRgb = (idx: number): RGBTuple => ({
    r: data[idx * 4],
    g: data[idx * 4 + 1],
    b: data[idx * 4 + 2],
  });

  let catMask: Uint8Array;
  let bestPixelsIdx: number[] = [];

  if (precomputedAlphaMask && precomputedAlphaMask.length === totalPx) {
    catMask = new Uint8Array(totalPx);
    for (let i = 0; i < totalPx; i++) {
      if (precomputedAlphaMask[i]) {
        catMask[i] = 1;
        bestPixelsIdx.push(i);
      }
    }
  } else {
    // Fast algorithmic foreground segmentation (green screens, solid backdrops, offline/Vitest, & fast photo matching)
    // Sample background primarily from top edge, upper sides & corners (avoiding bottom-center where cats sit!)
    const borderLabs: LabTuple[] = [];
    const ring = Math.max(3, Math.floor(Math.min(width, height) * 0.08));
    const botCenterX0 = Math.floor(width * 0.22);
    const botCenterX1 = Math.ceil(width * 0.78);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const isTopOrUpperSide =
          y < ring ||
          (y < height * 0.78 && (x < ring || x >= width - ring)) ||
          ((x < ring || x >= width - ring) && y >= height - ring);
        const isBottomCorner = y >= height - ring && (x < botCenterX0 || x > botCenterX1);
        if (isTopOrUpperSide || isBottomCorner) {
          const idx = y * width + x;
          if (data[idx * 4 + 3] >= 64) borderLabs.push(rgbToLab(getRgb(idx)));
        }
      }
    }

    const bgPaletteLab: LabTuple[] =
      borderLabs.length > 0
        ? runLabKMeans(borderLabs, Math.min(4, borderLabs.length), 8).centroids
        : [];

    // Convert RGB-scale bgTolerance (default 54) cleanly into perceptual CIELAB dE (~24)
    const bgTolLab = Math.max(12, bgTolerance * 0.44);
    const stepTolLab = Math.max(14, bgTolLab * 0.85);

    const minDistToBgLab = (lab: LabTuple): number => {
      let best = Infinity;
      for (const bg of bgPaletteLab) {
        const d = Math.sqrt(labDistSq(lab, bg));
        if (d < best) best = d;
      }
      return best;
    };

    const bgMask = new Uint8Array(totalPx);
    const queue = new Int32Array(totalPx);
    let qHead = 0;
    let qTail = 0;
    const markBg = (idx: number) => {
      if (bgMask[idx]) return;
      bgMask[idx] = 1;
      queue[qTail++] = idx;
    };

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const alpha = data[idx * 4 + 3];
        const rgb = getRgb(idx);
        const onOuterEdge = x === 0 || x === width - 1 || y === 0 || y === height - 1;
        const onBottomCenter = y === height - 1 && x >= botCenterX0 && x <= botCenterX1;
        if (alpha < 64) {
          markBg(idx);
        } else if (onOuterEdge) {
          if (isNonFelineChroma(rgb)) {
            markBg(idx);
          } else {
            const dBg = minDistToBgLab(rgbToLab(rgb));
            if (onBottomCenter ? dBg < bgTolLab * 0.65 : dBg < bgTolLab + 5) {
              markBg(idx);
            }
          }
        }
      }
    }

    // Border-connected CIELAB flood fill (NEVER punches holes into interior green/blue cat eyes!)
    while (qHead < qTail) {
      const idx = queue[qHead++];
      const x = idx % width;
      const y = Math.floor(idx / width);
      const curLab = rgbToLab(getRgb(idx));
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x + 1 < width ? idx + 1 : -1,
        y > 0 ? idx - width : -1,
        y + 1 < height ? idx + width : -1,
      ];
      for (const nIdx of neighbors) {
        if (nIdx < 0 || bgMask[nIdx]) continue;
        const nRgb = getRgb(nIdx);
        if (isNonFelineChroma(nRgb)) {
          markBg(nIdx);
          continue;
        }
        const nLab = rgbToLab(nRgb);
        if (
          minDistToBgLab(nLab) < bgTolLab &&
          Math.sqrt(labDistSq(curLab, nLab)) < stepTolLab
        ) {
          markBg(nIdx);
        }
      }
    }

    const visited = new Uint8Array(totalPx);
    let bestScore = -1;
    for (let i = 0; i < totalPx; i++) {
      if (bgMask[i] || visited[i]) continue;
      const comp: number[] = [];
      const stack: number[] = [i];
      visited[i] = 1;
      let centerWeight = 0;
      while (stack.length > 0) {
        const cur = stack.pop()!;
        comp.push(cur);
        const cx = (cur % width) / width - 0.5;
        const cy = Math.floor(cur / width) / height - 0.5;
        centerWeight += Math.max(0.12, 1 - Math.hypot(cx, cy) * 1.45);
        const x = cur % width;
        const y = Math.floor(cur / width);
        const nbrs = [
          x > 0 ? cur - 1 : -1,
          x + 1 < width ? cur + 1 : -1,
          y > 0 ? cur - width : -1,
          y + 1 < height ? cur + width : -1,
        ];
        for (const n of nbrs) {
          if (n >= 0 && !bgMask[n] && !visited[n]) {
            visited[n] = 1;
            stack.push(n);
          }
        }
      }
      if (centerWeight > bestScore) {
        bestScore = centerWeight;
        bestPixelsIdx = comp;
      }
    }

    if (bestPixelsIdx.length < totalPx * 0.04) {
      bestPixelsIdx = [];
      for (let y = Math.floor(height * 0.2); y < Math.ceil(height * 0.8); y++) {
        for (let x = Math.floor(width * 0.2); x < Math.ceil(width * 0.8); x++) {
          const idx = y * width + x;
          if (data[idx * 4 + 3] >= 64 && !isNonFelineChroma(getRgb(idx))) {
            bestPixelsIdx.push(idx);
          }
        }
      }
    }

    catMask = new Uint8Array(totalPx);
    for (const idx of bestPixelsIdx) catMask[idx] = 1;
  }

  // Detect exact eyes & nose BEFORE coat clustering so eyes/noses never contaminate fur colors!
  const { eyeMask, eyeHex, eyesDetectedCount, eyeCenters } = detectCatEyes(
    data,
    catMask,
    width,
    height
  );
  const { noseMask, noseHex } = detectCatNose(data, catMask, eyeMask, eyeCenters, width, height);

  const backgroundRemovedRatio = Math.max(0, Math.min(1, 1 - bestPixelsIdx.length / totalPx));

  // Sample strictly interior coat fur pixels on a REGULAR 2D SPATIAL GRID so spatial neighbor lookups
  // (`pixelCluster[idx + sampleStep]`) ALWAYS hit populated samples for accurate boundary & texture analysis!
  const sampleStep =
    bestPixelsIdx.length > 10000
      ? Math.max(2, Math.round(Math.sqrt(bestPixelsIdx.length / 5500)))
      : 1;
  const furLabs: LabTuple[] = [];
  const furIndices: number[] = [];

  for (let i = 0; i < bestPixelsIdx.length; i++) {
    const idx = bestPixelsIdx[i];
    const x = idx % width;
    const y = Math.floor(idx / width);
    if (sampleStep > 1 && (x % sampleStep !== 0 || y % sampleStep !== 0)) continue;
    if (eyeMask[idx] || noseMask[idx]) continue;
    // Avoid outermost 1px rim for ultra-pure coat sampling
    if (
      x > 0 &&
      x + 1 < width &&
      y > 0 &&
      y + 1 < height &&
      (!catMask[idx - 1] || !catMask[idx + 1] || !catMask[idx - width] || !catMask[idx + width])
    ) {
      continue;
    }
    const rgb = getRgb(idx);
    if (!isNonFelineChroma(rgb)) {
      furLabs.push(rgbToLab(rgb));
      furIndices.push(idx);
    }
  }

  // Fallback if mask was tiny
  if (furLabs.length < 16) {
    for (const idx of bestPixelsIdx) {
      if (eyeMask[idx]) continue;
      const rgb = getRgb(idx);
      if (!isNonFelineChroma(rgb)) {
        furLabs.push(rgbToLab(rgb));
        furIndices.push(idx);
      }
    }
  }

  if (furLabs.length === 0) {
    return {
      primary_hex: '#1A1A1D',
      secondary_hex: '#2C2C32',
      eye_hex: eyeHex,
      nose_hex: noseHex,
      pattern_type: 'solid',
      clusters: [{ hex: '#1A1A1D', share: 1 }],
      edgeFrequency: 0,
      backgroundRemovedRatio,
      lightingFilteredCount: 0,
      catMask,
      eyeMask,
      noseMask,
      eyesDetectedCount,
    };
  }

  // Compute multi-scale interior coat stripe energy aligned with our 2D spatial sample grid!
  const texStep = sampleStep > 1 ? sampleStep : Math.max(1, Math.round(Math.min(width, height) / 96));
  let edgeHits = 0;
  let edgeTotal = 0;
  for (const idx of furIndices) {
    const x = idx % width;
    const y = Math.floor(idx / width);
    if (x + texStep < width && y + texStep < height) {
      const idxR = idx + texStep;
      const idxB = idx + texStep * width;
      if (catMask[idxR] && catMask[idxB] && !eyeMask[idxR] && !eyeMask[idxB]) {
        const c = getRgb(idx);
        const r = getRgb(idxR);
        const b = getRgb(idxB);
        const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
        const lumR = 0.299 * r.r + 0.587 * r.g + 0.114 * r.b;
        const lumB = 0.299 * b.r + 0.587 * b.g + 0.114 * b.b;
        if (Math.abs(lum - lumR) + Math.abs(lum - lumB) > 30) edgeHits++;
        edgeTotal++;
      }
    }
  }
  const edgeFrequency = edgeTotal > 0 ? edgeHits / edgeTotal : 0;

  // Perceptual CIE L*a*b* K-Means++ (k = 5) on isolated interior fur
  const { centroids, assignments } = runLabKMeans(furLabs, Math.min(5, furLabs.length), 12);

  // Build spatial cluster map (for smooth-gradient vs sharp-marking boundary check)
  const pixelCluster = new Int8Array(totalPx).fill(-1);
  for (let i = 0; i < furIndices.length; i++) {
    pixelCluster[furIndices[i]] = assignments[i];
  }

  const rawClusters = centroids
    .map((lab, id) => {
      let count = 0;
      for (let i = 0; i < assignments.length; i++) {
        if (assignments[i] === id) count++;
      }
      return { id, lab, rgb: labToRgb(lab), share: count / furLabs.length };
    })
    .filter((c) => c.share > 0.025)
    .sort((a, b) => b.share - a.share);

  const isSmoothBoundary = (idA: number, idB: number): boolean => {
    let pairs = 0;
    let sharp = 0;
    for (const idx of furIndices) {
      const c1 = pixelCluster[idx];
      if (c1 !== idA && c1 !== idB) continue;
      const x = idx % width;
      const y = Math.floor(idx / width);
      const nbrs = [
        x + texStep < width ? idx + texStep : -1,
        y + texStep < height ? idx + texStep * width : -1,
      ];
      for (const n of nbrs) {
        if (n < 0) continue;
        const c2 = pixelCluster[n];
        if ((c1 === idA && c2 === idB) || (c1 === idB && c2 === idA)) {
          pairs++;
          const dE = Math.sqrt(labDistSq(rgbToLab(getRgb(idx)), rgbToLab(getRgb(n))));
          if (dE > 22) sharp++;
        }
      }
    }
    if (pairs === 0) return true;
    return sharp / pairs < 0.36;
  };

  // Illumination-Invariant Lighting / Specular Glare vs True Coat Merging in CIELAB!
  let lightingFilteredCount = 0;
  const merged: { ids: number[]; lab: LabTuple; share: number }[] = [];

  for (const rc of rawClusters) {
    const cB = labChroma(rc.lab);
    const hslB = rgbToHsl(rc.rgb);
    let matched: (typeof merged)[number] | null = null;
    let wasLighting = false;

    for (const m of merged) {
      const cA = labChroma(m.lab);
      const hslA = rgbToHsl(labToRgb(m.lab));
      const dE = Math.sqrt(labDistSq(m.lab, rc.lab));
      const dL = Math.abs(m.lab.l - rc.lab.l);
      const dChromaAB = Math.hypot(m.lab.a - rc.lab.a, m.lab.b - rc.lab.b);
      const hueDiff = circularHueDiffDeg(hslA.h, hslB.h);
      const smooth = m.ids.every((idA) => isSmoothBoundary(idA, rc.id));

      // Visually near-identical fur tones
      if (dE < 14) {
        matched = m;
        break;
      }

      // Glossy black/gray fur specular glare (both low-chroma, NOT crisp tuxedo black+white!)
      const bothAchromatic = cA < 11 && cB < 11;
      const isTuxedoContrast =
        (m.lab.l < 26 && rc.lab.l > 70) || (rc.lab.l < 26 && m.lab.l > 70);
      if (bothAchromatic && !isTuxedoContrast && dL < 42 && (smooth || rc.share < 0.34)) {
        matched = m;
        wasLighting = true;
        break;
      }

      // Same-hue shadow/highlight variation (e.g. sunlit ginger vs shaded ginger, smooth shading)
      if (dChromaAB < 14 && hueDiff < 22 && dL < 26 && smooth && edgeFrequency < 0.24) {
        matched = m;
        wasLighting = true;
        break;
      }
    }

    if (matched) {
      if (wasLighting) {
        lightingFilteredCount++;
        // Preserve the true darker fur tone instead of washing out a black cat with specular glare!
        if (rc.lab.l < matched.lab.l && rc.share > matched.share * 0.45 && matched.lab.l < 42) {
          matched.lab = { ...rc.lab };
        }
        matched.share += rc.share;
        matched.ids.push(rc.id);
      } else {
        const total = matched.share + rc.share;
        matched.lab = {
          l: (matched.lab.l * matched.share + rc.lab.l * rc.share) / total,
          a: (matched.lab.a * matched.share + rc.lab.a * rc.share) / total,
          b: (matched.lab.b * matched.share + rc.lab.b * rc.share) / total,
        };
        matched.share = total;
        matched.ids.push(rc.id);
      }
    } else {
      merged.push({ ids: [rc.id], lab: { ...rc.lab }, share: rc.share });
    }
  }

  merged.sort((a, b) => b.share - a.share);
  const significant = merged.filter((m) => m.share >= 0.11);

  // Authentic Calico triad: crisp White + Jet Black/Dark + Warm Orange/Ginger!
  const hasWhiteCluster = significant.some((c) => c.lab.l > 71 && labChroma(c.lab) < 12);
  const hasDarkCluster = significant.some((c) => c.lab.l < 28 && labChroma(c.lab) < 16);
  const hasWarmOrangeCluster = significant.some((c) => c.lab.a > 5 && c.lab.b > 13 && c.lab.l >= 28 && c.lab.l <= 76);
  const isTrueCalicoTriad = hasWhiteCluster && hasDarkCluster && hasWarmOrangeCluster;

  // Dilute Tortie signature: TRUE cool/neutral gray (NOT warm pinkish-tan shadow!) + warm peach/buff
  const hasCoolGray = significant.some(
    (c) =>
      c.lab.l >= 32 &&
      c.lab.l <= 66 &&
      c.lab.a >= -7 &&
      c.lab.a <= 3.5 &&
      c.lab.b >= -10 &&
      c.lab.b <= 7
  );
  const hasPeachPatch = significant.some((c) => c.lab.l >= 48 && c.lab.l <= 78 && c.lab.a > 5 && c.lab.b > 12);
  const isDiluteTortie = significant.length >= 2 && hasCoolGray && hasPeachPatch && !hasDarkCluster && edgeFrequency < 0.24;

  // Classic Orange & White / Cream & White bicolor (dominant white + warm orange/tan shades, NO dark & NO cool gray!)
  const isOrangeAndWhiteOnly =
    hasWhiteCluster &&
    hasWarmOrangeCluster &&
    !hasDarkCluster &&
    !hasCoolGray &&
    significant.every(
      (c) => (c.lab.l > 71 && labChroma(c.lab) < 12) || (c.lab.a >= 2 && c.lab.b >= 5 && c.lab.l >= 34)
    );

  const topTwoDiff =
    significant.length >= 2 ? Math.sqrt(labDistSq(significant[0].lab, significant[1].lab)) : 0;

  let pattern_type: PatternType = 'solid';
  if (isTrueCalicoTriad || isDiluteTortie) {
    pattern_type = 'blotchy_calico';
  } else if (isOrangeAndWhiteOnly) {
    pattern_type = edgeFrequency > 0.24 ? 'stripes_tabby' : 'bicolor';
  } else if (significant.length <= 1 || (merged[0].share > 0.85 && topTwoDiff < 24)) {
    pattern_type = edgeFrequency > 0.26 && merged[0].lab.l > 24 ? 'stripes_tabby' : 'solid';
  } else if (significant.length >= 3) {
    // 3+ lightness bands in the same brown/gray family with high fine texture -> classic Tabby!
    const maxChromaSpread = Math.max(
      ...significant.slice(0, 3).flatMap((a, i) =>
        significant.slice(i + 1, 3).map((b) => Math.hypot(a.lab.a - b.lab.a, a.lab.b - b.lab.b))
      )
    );
    pattern_type =
      edgeFrequency > 0.21 || maxChromaSpread < 22 ? 'stripes_tabby' : 'blotchy_calico';
  } else {
    const l0 = merged[0].lab.l;
    const l1 = merged[1].lab.l;
    const c0 = labChroma(merged[0].lab);
    const c1 = labChroma(merged[1].lab);
    const isTux = (l0 < 26 && c0 < 12 && l1 > 70 && c1 < 12) || (l1 < 26 && c1 < 12 && l0 > 70 && c0 < 12);
    const hasBrightWhite = (l0 > 73 && c0 < 12) || (l1 > 73 && c1 < 12);
    // Flame-point / light cream bicolor (dominant pale cream/white >= 76% with soft medium points, no dark stripes)
    const isLightPointBicolor = merged[0].share >= 0.76 && l0 >= 62 && l1 >= 36;
    if (isTux) {
      pattern_type = 'tuxedo';
    } else if (hasBrightWhite || isLightPointBicolor) {
      pattern_type = 'bicolor';
    } else {
      pattern_type = edgeFrequency > 0.17 ? 'stripes_tabby' : 'bicolor';
    }
  }

  const outClusters = merged.map((m) => ({
    hex: rgbToHex(labToRgb(m.lab)),
    share: m.share,
  }));

  return {
    primary_hex: outClusters[0].hex,
    secondary_hex: (outClusters[1] ?? outClusters[0]).hex,
    tertiary_hex: outClusters[2]?.hex,
    eye_hex: eyeHex,
    nose_hex: noseHex,
    pattern_type,
    clusters: outClusters,
    edgeFrequency,
    backgroundRemovedRatio,
    lightingFilteredCount,
    catMask,
    eyeMask,
    noseMask,
    eyesDetectedCount,
  };
}

/**
 * Saliency-Preserving Exact Cat-Only Pixelator!
 * - Tightly crops to the exact cat silhouette while preserving natural aspect ratio.
 * - Discovers the cat's exact CIELAB fur palette BEFORE downsampling AND reserves exact
 *   slots for detected eyes (iris, pupil, catchlight) and pink/terracotta nose!
 * - Uses mode/medoid perceptual sampling instead of muddy box-averaging so eyes, tabby stripes,
 *   calico patches, and tuxedo bibs stay razor-sharp!
 * - Preserves delicate pointed ear tips and wraps with an adaptive tinted or crisp ink outline.
 */
export function buildExactCatPixelGrid(
  srcData: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  catMask: Uint8Array,
  gridSize = 48,
  paletteColors = 16,
  outlineOption: OutlineStyle | boolean = 'tinted',
  eyeMask?: Uint8Array,
  noseMask?: Uint8Array
): Uint8ClampedArray {
  const outlineStyle: OutlineStyle =
    typeof outlineOption === 'boolean' ? (outlineOption ? 'ink' : 'none') : outlineOption;

  const out = new Uint8ClampedArray(gridSize * gridSize * 4);

  let minX = srcW;
  let maxX = -1;
  let minY = srcH;
  let maxY = -1;
  const allCatIdx: number[] = [];

  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const idx = y * srcW + x;
      if (catMask[idx]) {
        allCatIdx.push(idx);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY || allCatIdx.length === 0) return out;

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const pad = outlineStyle !== 'none' ? 1 : 0;
  const inner = gridSize - pad * 2;
  const scale = Math.min(inner / cropW, inner / cropH);
  const targetW = Math.max(1, Math.round(cropW * scale));
  const targetH = Math.max(1, Math.round(cropH * scale));
  const offsetX = Math.floor((gridSize - targetW) / 2);
  const offsetY = gridSize - pad - targetH; // Bottom-aligned cleanly on the ground line!

  // Pre-discover exact perceptual CIELAB palette from FULL-RES isolated cat fur!
  let paletteLab: LabTuple[] = [];
  let paletteRgb: RGBTuple[] = [];
  if (paletteColors > 0) {
    const sampleStep = Math.max(1, Math.floor(allCatIdx.length / 4500));
    const furSamples: LabTuple[] = [];
    for (let i = 0; i < allCatIdx.length; i += sampleStep) {
      const idx = allCatIdx[i];
      if (eyeMask?.[idx] || noseMask?.[idx]) continue;
      const p = idx * 4;
      furSamples.push(rgbToLab({ r: srcData[p], g: srcData[p + 1], b: srcData[p + 2] }));
    }
    const { centroids, assignments } = runLabKMeans(
      furSamples.length > 0 ? furSamples : [{ l: 18, a: 0, b: 0 }],
      Math.min(paletteColors, Math.max(1, furSamples.length)),
      10
    );
    // Anchor deepest dark & brightest light centroids slightly toward their cluster's 15th/85th percentile L
    // so K-Means averaging never washes out rich blacks or crisp whites!
    if (furSamples.length >= 24 && centroids.length >= 2) {
      let darkIdx = 0;
      let lightIdx = 0;
      for (let c = 1; c < centroids.length; c++) {
        if (centroids[c].l < centroids[darkIdx].l) darkIdx = c;
        if (centroids[c].l > centroids[lightIdx].l) lightIdx = c;
      }
      const darkLs: number[] = [];
      const lightLs: number[] = [];
      for (let i = 0; i < assignments.length; i++) {
        if (assignments[i] === darkIdx) darkLs.push(furSamples[i].l);
        if (assignments[i] === lightIdx) lightLs.push(furSamples[i].l);
      }
      if (darkLs.length >= 8 && centroids[darkIdx].l < 34) {
        darkLs.sort((a, b) => a - b);
        const p15 = darkLs[Math.floor(darkLs.length * 0.15)];
        centroids[darkIdx] = {
          ...centroids[darkIdx],
          l: centroids[darkIdx].l * 0.65 + p15 * 0.35,
        };
      }
      if (lightLs.length >= 8 && centroids[lightIdx].l > 68) {
        lightLs.sort((a, b) => a - b);
        const p85 = lightLs[Math.floor(lightLs.length * 0.85)];
        centroids[lightIdx] = {
          ...centroids[lightIdx],
          l: centroids[lightIdx].l * 0.65 + p85 * 0.35,
        };
      }
    }
    paletteLab = centroids;
    paletteRgb = centroids.map(labToRgb);
  }

  // Pass 1: Compute per-cell coverage to preserve crisp silhouettes AND delicate pointed ear tips!
  const cellCov = new Float32Array(gridSize * gridSize);
  const cellMask = new Uint8Array(gridSize * gridSize);

  for (let gy = 0; gy < targetH; gy++) {
    const sy0 = minY + Math.floor((gy / targetH) * cropH);
    const sy1 = Math.max(sy0 + 1, minY + Math.floor(((gy + 1) / targetH) * cropH));
    for (let gx = 0; gx < targetW; gx++) {
      const sx0 = minX + Math.floor((gx / targetW) * cropW);
      const sx1 = Math.max(sx0 + 1, minX + Math.floor(((gx + 1) / targetW) * cropW));
      let total = 0;
      let hits = 0;
      for (let sy = sy0; sy < sy1 && sy < srcH; sy++) {
        for (let sx = sx0; sx < sx1 && sx < srcW; sx++) {
          total++;
          if (catMask[sy * srcW + sx]) hits++;
        }
      }
      const dstIdx = (offsetY + gy) * gridSize + (offsetX + gx);
      const cov = total > 0 ? hits / total : 0;
      cellCov[dstIdx] = cov;
      if (cov >= 0.46) cellMask[dstIdx] = 1;
    }
  }

  // Ear-tip / tail-tip rescue (2 gentle passes, boundary-safe even when pad === 0)
  for (const covThresh of [0.28, 0.36]) {
    const rescued = new Uint8Array(cellMask);
    for (let y = 0; y < gridSize; y++) {
      for (let x = 0; x < gridSize; x++) {
        const i = y * gridSize + x;
        if (cellMask[i] || cellCov[i] < covThresh) continue;
        const touchingCore =
          (x > 0 && cellMask[i - 1]) ||
          (x + 1 < gridSize && cellMask[i + 1]) ||
          (y > 0 && cellMask[i - gridSize]) ||
          (y + 1 < gridSize && cellMask[i + gridSize]);
        if (touchingCore) rescued[i] = 1;
      }
    }
    cellMask.set(rescued);
  }

  // Prune isolated single-pixel detached dust specks on the grid silhouette
  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      const i = y * gridSize + x;
      if (!cellMask[i]) continue;
      const hasNbr =
        (x > 0 && cellMask[i - 1]) ||
        (x + 1 < gridSize && cellMask[i + 1]) ||
        (y > 0 && cellMask[i - gridSize]) ||
        (y + 1 < gridSize && cellMask[i + gridSize]);
      if (!hasNbr) cellMask[i] = 0;
    }
  }

  // Pass 2: Saliency-preserving feature & perceptual mode sampling per occupied pixel cell!
  const cellPaletteId = new Int16Array(gridSize * gridSize).fill(-1);
  const cellIsFeature = new Uint8Array(gridSize * gridSize);
  const cellColor: (RGBTuple | null)[] = new Array(gridSize * gridSize).fill(null);

  for (let gy = 0; gy < targetH; gy++) {
    const sy0 = minY + Math.floor((gy / targetH) * cropH);
    const sy1 = Math.max(sy0 + 1, minY + Math.floor(((gy + 1) / targetH) * cropH));
    for (let gx = 0; gx < targetW; gx++) {
      const dstIdx = (offsetY + gy) * gridSize + (offsetX + gx);
      if (!cellMask[dstIdx]) continue;

      const sx0 = minX + Math.floor((gx / targetW) * cropW);
      const sx1 = Math.max(sx0 + 1, minX + Math.floor(((gx + 1) / targetW) * cropW));

      let catHits = 0;
      let irisHits = 0;
      let pupilHits = 0;
      let glintHits = 0;
      let noseHits = 0;

      let irR = 0;
      let irG = 0;
      let irB = 0;
      let irW = 0;
      let nsR = 0;
      let nsG = 0;
      let nsB = 0;

      const votes = paletteLab.length > 0 ? new Float32Array(paletteLab.length) : null;
      const cellPixels: RGBTuple[] = [];
      const midSx = (sx0 + sx1 - 1) * 0.5;
      const midSy = (sy0 + sy1 - 1) * 0.5;
      const halfSpan = Math.max(1, Math.hypot((sx1 - sx0) * 0.5, (sy1 - sy0) * 0.5));

      for (let sy = sy0; sy < sy1 && sy < srcH; sy++) {
        for (let sx = sx0; sx < sx1 && sx < srcW; sx++) {
          const sIdx = sy * srcW + sx;
          if (!catMask[sIdx]) continue;
          catHits++;
          const p = sIdx * 4;
          const rgb = { r: srcData[p], g: srcData[p + 1], b: srcData[p + 2] };

          const em = eyeMask?.[sIdx] ?? 0;
          if (em === 1) {
            irisHits++;
            // Weight brighter/more vivid iris pixels slightly higher so eyelid shadow doesn't dull the eye!
            const lum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
            const iw = 0.7 + Math.min(1.3, lum / 140);
            irR += rgb.r * iw;
            irG += rgb.g * iw;
            irB += rgb.b * iw;
            irW += iw;
          } else if (em === 2) {
            pupilHits++;
          } else if (em === 3) {
            glintHits++;
          } else if (noseMask?.[sIdx]) {
            noseHits++;
            nsR += rgb.r;
            nsG += rgb.g;
            nsB += rgb.b;
          }

          if (votes) {
            const lab = rgbToLab(rgb);
            let bestC = 0;
            let bestD = Infinity;
            for (let c = 0; c < paletteLab.length; c++) {
              const d = labDistSq(lab, paletteLab[c]);
              if (d < bestD) {
                bestD = d;
                bestC = c;
              }
            }
            // Center-weighted spatial sampling + slight contrast boost for razor-sharp stripes & markings!
            const normDist = Math.hypot(sx - midSx, sy - midSy) / halfSpan;
            const spatialW = 1.45 - 0.6 * Math.min(1, normDist);
            const contrastW = lab.l < 22 || lab.l > 82 ? 1.18 : 1.0;
            votes[bestC] += spatialW * contrastW;
          } else {
            cellPixels.push(rgb);
          }
        }
      }

      if (catHits === 0) continue;

      // Priority 1: Crisp Facial Features (Pupil, Eye Catchlight, Vivid Iris, Pink/Dark Nose!)
      const eyeHits = irisHits + pupilHits + glintHits;
      if (glintHits >= 1 && eyeHits >= catHits * 0.22 && glintHits >= pupilHits * 0.45) {
        cellColor[dstIdx] = { r: 248, g: 250, b: 252 };
        cellIsFeature[dstIdx] = 1;
      } else if (eyeHits >= Math.max(1, catHits * 0.24) && pupilHits >= Math.max(1, eyeHits * 0.42)) {
        cellColor[dstIdx] = { r: 16, g: 14, b: 18 };
        cellIsFeature[dstIdx] = 1;
      } else if (irisHits >= Math.max(1, catHits * 0.18) && irW > 0) {
        cellColor[dstIdx] = {
          r: Math.round(irR / irW),
          g: Math.round(irG / irW),
          b: Math.round(irB / irW),
        };
        cellIsFeature[dstIdx] = 1;
      } else if (noseHits >= Math.max(1, catHits * 0.24)) {
        cellColor[dstIdx] = {
          r: Math.round(nsR / noseHits),
          g: Math.round(nsG / noseHits),
          b: Math.round(nsB / noseHits),
        };
        cellIsFeature[dstIdx] = 1;
      } else if (votes) {
        // Priority 2: Winning Perceptual Palette Mode (razor-sharp stripes & markings!)
        let bestC = 0;
        let bestV = -1;
        for (let c = 0; c < votes.length; c++) {
          if (votes[c] > bestV) {
            bestV = votes[c];
            bestC = c;
          }
        }
        cellPaletteId[dstIdx] = bestC;
        cellColor[dstIdx] = paletteRgb[bestC];
      } else if (cellPixels.length > 0) {
        // Exact Photo Mode (paletteColors === 0): perceptual median-luminance real pixel (no average-blur!)
        cellPixels.sort(
          (a, b) =>
            0.299 * a.r + 0.587 * a.g + 0.114 * a.b - (0.299 * b.r + 0.587 * b.g + 0.114 * b.b)
        );
        cellColor[dstIdx] = cellPixels[Math.floor(cellPixels.length / 2)];
      }
    }
  }

  // Pass 3: Gentle single-pixel despeckle (never touches eyes, noses, or multi-pixel stripes!)
  if (paletteLab.length > 0) {
    const cleaned = cellColor.slice();
    for (let y = 1; y < gridSize - 1; y++) {
      for (let x = 1; x < gridSize - 1; x++) {
        const i = y * gridSize + x;
        if (!cellMask[i] || cellIsFeature[i] || cellPaletteId[i] < 0) continue;
        const nIds = [
          cellPaletteId[i - 1],
          cellPaletteId[i + 1],
          cellPaletteId[i - gridSize],
          cellPaletteId[i + gridSize],
        ];
        if (nIds[0] >= 0 && nIds[0] === nIds[1] && nIds[0] === nIds[2] && nIds[0] === nIds[3] && nIds[0] !== cellPaletteId[i]) {
          // Only smooth tiny noise speckles (keep deliberate sharp high-contrast freckles/markings!)
          const dE = Math.sqrt(labDistSq(paletteLab[cellPaletteId[i]], paletteLab[nIds[0]]));
          if (dE < 22) {
            cleaned[i] = paletteRgb[nIds[0]];
          }
        }
      }
    }
    for (let i = 0; i < gridSize * gridSize; i++) cellColor[i] = cleaned[i];
  }

  // Write exact cat pixels into transparent RGBA buffer
  for (let i = 0; i < gridSize * gridSize; i++) {
    const c = cellColor[i];
    if (!cellMask[i] || !c) continue;
    const p = i * 4;
    out[p] = c.r;
    out[p + 1] = c.g;
    out[p + 2] = c.b;
    out[p + 3] = 255;
  }

  // Pass 4: Harmonious 1px silhouette outline (Tinted LAB dark rim OR Crisp Ink OR None)
  if (outlineStyle !== 'none') {
    for (let y = 0; y < gridSize; y++) {
      for (let x = 0; x < gridSize; x++) {
        const i = y * gridSize + x;
        if (cellMask[i]) continue;
        const adjColors: RGBTuple[] = [];
        if (x > 0 && cellMask[i - 1] && cellColor[i - 1]) adjColors.push(cellColor[i - 1]!);
        if (x + 1 < gridSize && cellMask[i + 1] && cellColor[i + 1]) adjColors.push(cellColor[i + 1]!);
        if (y > 0 && cellMask[i - gridSize] && cellColor[i - gridSize]) adjColors.push(cellColor[i - gridSize]!);
        if (y + 1 < gridSize && cellMask[i + gridSize] && cellColor[i + gridSize]) adjColors.push(cellColor[i + gridSize]!);

        if (adjColors.length > 0) {
          const p = i * 4;
          if (outlineStyle === 'ink') {
            out[p] = 26;
            out[p + 1] = 23;
            out[p + 2] = 26;
            out[p + 3] = 255;
          } else {
            // Adaptive LAB Tinted Outline: naturally darkens adjacent fur color!
            let sr = 0;
            let sg = 0;
            let sb = 0;
            for (const ac of adjColors) {
              sr += ac.r;
              sg += ac.g;
              sb += ac.b;
            }
            const avgLab = rgbToLab({
              r: Math.round(sr / adjColors.length),
              g: Math.round(sg / adjColors.length),
              b: Math.round(sb / adjColors.length),
            });
            const rimRgb = labToRgb({
              l: Math.max(9, Math.min(34, avgLab.l * 0.4)),
              a: avgLab.a * 0.65,
              b: avgLab.b * 0.65,
            });
            out[p] = rimRgb.r;
            out[p + 1] = rimRgb.g;
            out[p + 2] = rimRgb.b;
            out[p + 3] = 255;
          }
        }
      }
    }
  }

  return out;
}

function loadImageElement(src: string, useCors: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useCors) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image for pixelation'));
    img.src = src;
  });
}

async function fetchBlobImage(url: string): Promise<HTMLImageElement> {
  const resp = await fetch(url, { mode: 'cors', cache: 'no-store' });
  if (!resp.ok) {
    throw new Error(`Image fetch failed (${resp.status})`);
  }
  const blob = await resp.blob();
  const blobUrl = URL.createObjectURL(blob);
  try {
    return await loadImageElement(blobUrl, false);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Loads an image cleanly for pixel canvas extraction.
 * For remote HTTP(S) / proxy URLs, fetches as a CORS Blob first (`cache: 'no-store'`) to bypass
 * browser HTTP-cache CORS mismatches, and retries once with `?cors=1` if CDN edge cache omitted ACAO.
 */
async function loadImage(src: string): Promise<HTMLImageElement> {
  if (
    typeof fetch !== 'undefined' &&
    typeof URL !== 'undefined' &&
    (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('/'))
  ) {
    try {
      return await fetchBlobImage(src);
    } catch {
      if (src.startsWith('http://') || src.startsWith('https://')) {
        try {
          const parsed = new URL(src);
          if (!parsed.searchParams.has('cors')) {
            parsed.searchParams.set('cors', '1');
            return await fetchBlobImage(parsed.toString());
          }
        } catch {
          // Fall through to direct Image element loading
        }
      }
    }
  }
  return loadImageElement(src, !src.startsWith('blob:') && !src.startsWith('data:'));
}

function drawRgbaToDataUrl(rgba: Uint8ClampedArray, w: number, h: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imgData = ctx.createImageData(w, h);
  imgData.data.set(rgba);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Step 1 of the interactive pipeline: loads high-resolution photo (up to 768px),
 * runs precision on-device neural cat isolation (`isnet_fp16` with fallback to `isnet_quint8`
 * and algorithmic foreground segmentation), and returns a reusable `PreparedCatSession`
 * whose mask can be instantly refined by mouse brush without re-running AI!
 */
export async function prepareCatPhotoSession(
  source: File | Blob | string,
  options: PixelatorOptions = {}
): Promise<PreparedCatSession> {
  const {
    bgTolerance = 54,
    preferNeuralAI = true,
    highPrecisionAI = true,
    singleSubjectOnly = true,
    onProgress,
  } = options;

  const isString = typeof source === 'string';
  const previewUrl = isString ? source : URL.createObjectURL(source);

  try {
    onProgress?.('Loading high-res rescue photo...');
    const origImg = await loadImage(previewUrl);

    // High-resolution working canvas (512px gives razor-sharp ears, eyes, paws & fast inference!)
    const maxDim = preferNeuralAI ? (highPrecisionAI ? 512 : 420) : 220;
    const natW = origImg.naturalWidth || 240;
    const natH = origImg.naturalHeight || 240;
    const aspectScale = Math.min(1, maxDim / Math.max(natW, natH));
    const workW = Math.max(64, Math.round(natW * aspectScale));
    const workH = Math.max(64, Math.round(natH * aspectScale));

    const workCanvas = document.createElement('canvas');
    workCanvas.width = workW;
    workCanvas.height = workH;
    const workCtx = workCanvas.getContext('2d')!;
    workCtx.drawImage(origImg, 0, 0, workW, workH);
    const originalRgba = new Uint8ClampedArray(workCtx.getImageData(0, 0, workW, workH).data);
    const cleanPreviewDataUrl = workCanvas.toDataURL('image/png');

    let alphaMatte = new Uint8Array(workW * workH);
    let catMask: Uint8Array | undefined;
    let usedNeuralAI = false;
    let modelUsed: SegmentationModel = 'algorithmic';

    if (preferNeuralAI && typeof window !== 'undefined') {
      const modelsToTry: ('isnet_fp16' | 'isnet_quint8')[] = highPrecisionAI
        ? ['isnet_fp16', 'isnet_quint8']
        : ['isnet_quint8'];

      const scaledBlob = await new Promise<Blob | null>((res) =>
        workCanvas.toBlob((b) => res(b), 'image/png')
      );

      for (const modelName of modelsToTry) {
        try {
          onProgress?.(
            modelName === 'isnet_fp16'
              ? 'Isolating exact cat silhouette (Precision AI)...'
              : 'Isolating exact cat silhouette (Fast AI)...'
          );
          const mod = await import('@imgly/background-removal');
          const cutoutBlob = await mod.removeBackground(scaledBlob ?? source, {
            model: modelName,
            proxyToWorker: true,
            output: { format: 'image/png' },
          });
          const cutoutUrl = URL.createObjectURL(cutoutBlob);
          try {
            const cutImg = await loadImage(cutoutUrl);
            const maskCanvas = document.createElement('canvas');
            maskCanvas.width = workW;
            maskCanvas.height = workH;
            const mCtx = maskCanvas.getContext('2d')!;
            mCtx.drawImage(cutImg, 0, 0, workW, workH);
            const mData = mCtx.getImageData(0, 0, workW, workH).data;

            const rawAlpha = new Uint8Array(workW * workH);
            for (let i = 0; i < workW * workH; i++) {
              rawAlpha[i] = mData[i * 4 + 3];
            }

            const refined = refineNeuralCatMask(
              originalRgba,
              rawAlpha,
              workW,
              workH,
              singleSubjectOnly
            );
            let count = 0;
            for (let i = 0; i < refined.length; i++) if (refined[i]) count++;
            const share = count / (workW * workH);
            if (share >= 0.025 && share <= 0.96) {
              alphaMatte = rawAlpha;
              catMask = refined;
              usedNeuralAI = true;
              modelUsed = modelName;
              break;
            }
          } finally {
            URL.revokeObjectURL(cutoutUrl);
          }
        } catch {
          // Try next model or fall through cleanly to algorithmic segmentation
        }
      }
    }

    if (!catMask) {
      const alg = analyzeCatPixels(originalRgba, workW, workH, bgTolerance);
      catMask = alg.catMask;
      for (let i = 0; i < catMask.length; i++) {
        alphaMatte[i] = catMask[i] ? 255 : 0;
      }
    }

    return {
      width: workW,
      height: workH,
      originalRgba,
      alphaMatte: new Uint8Array(alphaMatte),
      initialAlphaMatte: new Uint8Array(alphaMatte),
      initialCatMask: new Uint8Array(catMask),
      catMask: new Uint8Array(catMask),
      previewDataUrl: cleanPreviewDataUrl,
      usedNeuralAI,
      modelUsed,
    };
  } finally {
    if (!isString) {
      URL.revokeObjectURL(previewUrl);
    }
  }
}

/**
 * Step 2 of the interactive pipeline (< 25ms synchronous CPU!):
 * Decontaminates edge spill, detects eyes & nose, analyzes coat colors & pattern in CIELAB,
 * and builds the exact transparent cat-only pixelated PNG from the current session mask!
 */
export function renderPixelatedCatFromSession(
  session: PreparedCatSession,
  options: PixelatorOptions = {}
): PixelatedCatResult {
  const { width, height, originalRgba, alphaMatte, catMask } = session;
  const gridSize = options.gridSize ?? 48;
  const paletteColors = options.paletteColors ?? 16;
  const outlineStyle: OutlineStyle =
    options.outlineStyle ??
    (options.addInkOutline === false ? 'none' : options.addInkOutline === true ? 'ink' : 'tinted');

  const cleanRgba = decontaminateEdgeColors(originalRgba, catMask, alphaMatte, width, height);
  const analysis = analyzeCatPixels(cleanRgba, width, height, options.bgTolerance ?? 54, catMask);

  // Checkerboard cutout preview (shows exact isolated cat on clean light grid)
  const cutRgba = new Uint8ClampedArray(width * height * 4);
  const chkShift = width > 320 ? 4 : 3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p = i * 4;
      if (catMask[i]) {
        cutRgba[p] = cleanRgba[p];
        cutRgba[p + 1] = cleanRgba[p + 1];
        cutRgba[p + 2] = cleanRgba[p + 2];
        cutRgba[p + 3] = 255;
      } else {
        const chk = ((x >> chkShift) + (y >> chkShift)) % 2 === 0 ? 238 : 216;
        cutRgba[p] = chk;
        cutRgba[p + 1] = chk;
        cutRgba[p + 2] = chk;
        cutRgba[p + 3] = 255;
      }
    }
  }
  const cutoutDataUrl = drawRgbaToDataUrl(cutRgba, width, height);

  // Exact transparent cat-only pixelated sprite!
  const pixelRgba = buildExactCatPixelGrid(
    cleanRgba,
    width,
    height,
    catMask,
    gridSize,
    paletteColors,
    outlineStyle,
    analysis.eyeMask,
    analysis.noseMask
  );
  const pixelatedDataUrl = drawRgbaToDataUrl(pixelRgba, gridSize, gridSize);

  return {
    primary_hex: analysis.primary_hex,
    secondary_hex: analysis.secondary_hex,
    tertiary_hex: analysis.tertiary_hex,
    eye_hex: analysis.eye_hex,
    nose_hex: analysis.nose_hex,
    pattern_type: analysis.pattern_type,
    clusters: analysis.clusters,
    edgeFrequency: analysis.edgeFrequency,
    backgroundRemovedRatio: analysis.backgroundRemovedRatio,
    lightingFilteredCount: analysis.lightingFilteredCount,
    previewDataUrl: session.previewDataUrl,
    cutoutDataUrl,
    pixelatedDataUrl,
    gridSize,
    paletteColors,
    outlineStyle,
    usedNeuralAI: session.usedNeuralAI,
    modelUsed: session.modelUsed,
    eyesDetectedCount: analysis.eyesDetectedCount,
    session,
  };
}

/**
 * Applies a circular Keep-Cat (`add = true`) or Erase-BG (`add = false`) brush stroke
 * directly to a `PreparedCatSession`'s mask in normalized image coordinates (0..1).
 */
export function applyMaskBrushStroke(
  session: PreparedCatSession,
  normX: number,
  normY: number,
  radiusNorm: number,
  keepCat: boolean
): void {
  const cx = normX * session.width;
  const cy = normY * session.height;
  const r = Math.max(2, radiusNorm * Math.min(session.width, session.height));
  const rSq = r * r;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(session.width - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(session.height - 1, Math.ceil(cy + r));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= rSq) {
        const idx = y * session.width + x;
        session.catMask[idx] = keepCat ? 1 : 0;
        if (keepCat && session.alphaMatte[idx] < 245) {
          session.alphaMatte[idx] = 255;
        }
      }
    }
  }
}

/**
 * Restores BOTH the active cat mask and neural alpha matte back to their initial
 * post-segmentation state so Reset Mask undoes Keep-Cat alpha matte edits cleanly.
 */
export function resetSessionMask(session: PreparedCatSession): void {
  session.catMask.set(session.initialCatMask);
  if (session.initialAlphaMatte) {
    session.alphaMatte.set(session.initialAlphaMatte);
  }
}

/**
 * Converts pointer client coordinates over an `object-fit: contain` `<img>` element into
 * exact normalized image coordinates (`0..1`) accounting for aspect-ratio letterboxing.
 * Returns `null` if the pointer is outside the rendered image bounds (in the letterbox margin).
 */
export function getContainedImageNormPoint(
  clientX: number,
  clientY: number,
  imgEl: {
    getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
    naturalWidth: number;
    naturalHeight: number;
  }
): { nx: number; ny: number } | null {
  const rect = imgEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const natW = imgEl.naturalWidth || rect.width;
  const natH = imgEl.naturalHeight || rect.height;
  const scale = Math.min(rect.width / natW, rect.height / natH);
  const drawW = natW * scale;
  const drawH = natH * scale;
  if (drawW <= 0 || drawH <= 0) return null;
  const offsetX = (rect.width - drawW) / 2;
  const offsetY = (rect.height - drawH) / 2;
  const nx = (clientX - rect.left - offsetX) / drawW;
  const ny = (clientY - rect.top - offsetY) / drawH;
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
  return { nx, ny };
}

/**
 * One-shot convenience wrapper: prepares the high-res AI cat session AND renders
 * the exact pixelated cat sprite + coat/eye analysis!
 */
export async function pixelateCatPhoto(
  source: File | Blob | string,
  options: PixelatorOptions = {}
): Promise<PixelatedCatResult> {
  const session = await prepareCatPhotoSession(source, options);
  options.onProgress?.('Preserving eyes, markings & building exact pixel sprite...');
  return renderPixelatedCatFromSession(session, options);
}

/**
 * Lightweight, fast (<15ms) photo-to-sprite color & pattern matcher.
 * Automatically extracts a cat's real coat colors, pattern (tabby, calico, tuxedo, bicolor, solid),
 * and eye color from its shelter photo so the 30×30 animated sprite immediately matches the real cat
 * even when Petfinder color metadata is missing!
 */
export async function extractFastPhotoColors(photoUrl: string): Promise<{
  primary_hex: string;
  secondary_hex: string;
  tertiary_hex?: string;
  eye_hex?: string;
  pattern_type: PatternType;
}> {
  const img = await loadImage(photoUrl);
  const maxDim = 160;
  const natW = img.naturalWidth || 160;
  const natH = img.naturalHeight || 160;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const w = Math.max(48, Math.round(natW * scale));
  const h = Math.max(48, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(img, 0, 0, w, h);
  const rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);

  const analysis = analyzeCatPixels(rgba, w, h, 54);
  return {
    primary_hex: analysis.primary_hex,
    secondary_hex: analysis.secondary_hex,
    tertiary_hex: analysis.tertiary_hex,
    eye_hex: analysis.eye_hex,
    pattern_type: analysis.pattern_type,
  };
}
