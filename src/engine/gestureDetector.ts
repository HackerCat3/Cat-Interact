import type { PetZone } from '../types/cat';

export type GestureKind = 'STROKE' | 'SCRATCH' | 'FAST_DART' | 'NONE';

export interface PointerSample {
  x: number;
  y: number;
  t: number;
}

export interface SpriteBounds {
  left: number;
  top: number;
  width: number;
  height: number;
  bellyUp: boolean;
}

/**
 * Classifies pointer/touch movement over a cat's hitbox into STROKE vs SCRATCH vs FAST_DART
 * and tracks press-and-hold (0.6s) + drag-up pickup gestures.
 */
export class GestureDetector {
  private samples: PointerSample[] = [];
  private holdStartAt: number | null = null;
  private holdStartX = 0;
  private holdStartY = 0;
  private holdCatId: string | null = null;
  private holdMovedTooMuch = false;

  reset(): void {
    this.samples = [];
    this.holdStartAt = null;
    this.holdStartX = 0;
    this.holdStartY = 0;
    this.holdCatId = null;
    this.holdMovedTooMuch = false;
  }

  beginPress(catId: string | null, x: number, y: number, now = performance.now()): void {
    this.samples = [{ x, y, t: now }];
    this.holdStartAt = catId ? now : null;
    this.holdStartX = x;
    this.holdStartY = y;
    this.holdCatId = catId;
    this.holdMovedTooMuch = false;
  }

  recordMove(x: number, y: number, now = performance.now()): {
    gesture: GestureKind;
    speedPxPerSec: number;
    pickupProgress: number; // 0..1 while holding torso
    pickupTriggered: boolean;
  } {
    this.samples.push({ x, y, t: now });
    // Keep last 450ms window
    const cutoff = now - 450;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }

    // Instantaneous speed
    const prev = this.samples.length >= 2 ? this.samples[this.samples.length - 2] : this.samples[0];
    const dtSec = Math.max(0.008, (now - prev.t) / 1000);
    const stepDist = Math.hypot(x - prev.x, y - prev.y);
    const speedPxPerSec = stepDist / dtSec;

    // Pickup detection: 0.6s press-and-hold on torso, then drag upward
    let pickupProgress = 0;
    let pickupTriggered = false;
    if (this.holdStartAt !== null && this.holdCatId) {
      const heldSec = (now - this.holdStartAt) / 1000;
      const dy = y - this.holdStartY;
      const dx = Math.abs(x - this.holdStartX);
      if (heldSec < 0.6 && (Math.abs(dy) > 26 || dx > 26)) {
        this.holdMovedTooMuch = true;
      }
      if (!this.holdMovedTooMuch) {
        pickupProgress = Math.min(1, heldSec / 0.6);
        if (heldSec >= 0.6 && dy < -34) {
          pickupTriggered = true;
          this.holdStartAt = null;
        }
      }
    }

    // Fast darting directly at a cat's face
    if (speedPxPerSec > 1450 && stepDist > 24) {
      return { gesture: 'FAST_DART', speedPxPerSec, pickupProgress, pickupTriggered };
    }

    // Count direction reversals over the recent window to distinguish SCRATCH vs STROKE
    let reversals = 0;
    let totalPath = 0;
    let prevSignX = 0;
    let prevSignY = 0;
    for (let i = 1; i < this.samples.length; i++) {
      const dx = this.samples[i].x - this.samples[i - 1].x;
      const dy = this.samples[i].y - this.samples[i - 1].y;
      const seg = Math.hypot(dx, dy);
      totalPath += seg;
      if (Math.abs(dx) > 4) {
        const s = dx > 0 ? 1 : -1;
        if (prevSignX !== 0 && s !== prevSignX) reversals++;
        prevSignX = s;
      }
      if (Math.abs(dy) > 4) {
        const s = dy > 0 ? 1 : -1;
        if (prevSignY !== 0 && s !== prevSignY) reversals++;
        prevSignY = s;
      }
    }

    if (totalPath < 10) {
      return { gesture: 'NONE', speedPxPerSec, pickupProgress, pickupTriggered };
    }

    const gesture: GestureKind = reversals >= 2 ? 'SCRATCH' : 'STROKE';
    return { gesture, speedPxPerSec, pickupProgress, pickupTriggered };
  }

  getHoldProgress(now = performance.now()): number {
    if (this.holdStartAt === null || this.holdMovedTooMuch) return 0;
    return Math.min(1, (now - this.holdStartAt) / 600);
  }
}

/**
 * Resolves a canvas pointer point (px, py) to a specific anatomical cat hitbox zone.
 */
export function resolvePetZone(px: number, py: number, bounds: SpriteBounds): PetZone | null {
  const nx = (px - bounds.left) / bounds.width;
  const ny = (py - bounds.top) / bounds.height;
  if (nx < 0.08 || nx > 0.92 || ny < 0.06 || ny > 0.96) return null;

  if (bounds.bellyUp) {
    if (nx < 0.42 && ny < 0.65) return 'head';
    if (ny > 0.45 && ny < 0.85 && nx >= 0.32 && nx <= 0.78) return 'belly';
    return 'paws';
  }

  if (ny < 0.28) return 'ears';
  if (ny < 0.44) return 'head';
  if (ny < 0.56 && nx >= 0.32 && nx <= 0.68) return 'chin';
  if (ny < 0.76) {
    return nx >= 0.36 && nx <= 0.64 ? 'belly' : 'back';
  }
  return 'paws';
}
