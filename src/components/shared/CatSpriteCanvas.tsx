import { useEffect, useRef, useState } from 'react';
import type { EyeExpression, SpriteAnimState, VisualConfig } from '../../types/cat';
import { getCompositedCatSprite } from '../../engine/spriteCompositor';
import { SPRITE_SIZE } from '../../assets/sprites/pixelLayers';

interface CatSpriteCanvasProps {
  visual: VisualConfig;
  animState?: SpriteAnimState;
  eyeExpression?: EyeExpression;
  size?: number;
  animate?: boolean;
  flipX?: boolean;
  fps?: number;
  className?: string;
  label?: string;
  /** Keep a consistent fixed container height so kittens visibly look smaller on the ground line */
  preserveStageHeight?: boolean;
}

/**
 * Renders the 30x30 Pixilart sprite (or saved exact cat-only pixelated cutout!)
 * accurately resized by the cat's age (`visual.size_scale`, 0.54x tiny kitten -> 1.14x large adult)
 * while snapping to strict integer physical pixel multiples (zero mixels!).
 */
export function CatSpriteCanvas({
  visual,
  animState = 'idle',
  eyeExpression = 'normal',
  size = 120,
  animate = true,
  flipX = false,
  fps = 2,
  className = '',
  label,
  preserveStageHeight = true,
}: CatSpriteCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cutoutNatSize, setCutoutNatSize] = useState<number>(48);
  const [dpr, setDpr] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1
  );

  useEffect(() => {
    const syncDpr = () => {
      const next = Math.min(window.devicePixelRatio || 1, 3);
      setDpr((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', syncDpr);
    return () => window.removeEventListener('resize', syncDpr);
  }, []);

  // Full biological age range: tiny kittens (~0.56x) -> kittens (~0.72-0.80x) -> adults (~1.04-1.12x)
  const scaleFactor = Math.max(0.54, Math.min(1.16, visual.size_scale || 1));
  const useCutout = Boolean(visual.use_pixelated_cutout && visual.pixelated_cutout_url);

  // Snap to exact integer multiple of SPRITE_SIZE (30) in physical pixels for zero mixels!
  const physScale = Math.max(1, Math.round((size * scaleFactor * dpr) / SPRITE_SIZE));
  const physPx = physScale * SPRITE_SIZE;
  const cssPx = Math.round(physPx / dpr);

  useEffect(() => {
    if (useCutout) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isStillPose =
      animState === 'idle' ||
      animState === 'sit' ||
      animState === 'loaf' ||
      animState === 'stretch' ||
      animState === 'hide' ||
      animState === 'cuddle' ||
      animState === 'purr_lean';

    let frame = 0;
    let blinkTimer: number | undefined;
    let motionTimer: number | undefined;
    let isBlinking = false;

    const render = () => {
      const expr: EyeExpression =
        isBlinking && eyeExpression === 'normal' && animState !== 'sleep' && animState !== 'hiss'
          ? 'blink'
          : eyeExpression;

      const sprite = getCompositedCatSprite(visual, animState, expr, isStillPose ? 0 : frame);
      ctx.clearRect(0, 0, physPx, physPx);
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      if (flipX) {
        ctx.translate(physPx, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(sprite, 0, 0, physPx, physPx);
      ctx.restore();
    };

    render();

    if (animate) {
      if (!isStillPose) {
        motionTimer = window.setInterval(() => {
          frame = (frame + 1) % 4;
          render();
        }, Math.round(1000 / Math.max(1.5, fps)));
      }

      const scheduleBlink = () => {
        const delay = 4800 + Math.random() * 3800;
        blinkTimer = window.setTimeout(() => {
          isBlinking = true;
          render();
          blinkTimer = window.setTimeout(() => {
            isBlinking = false;
            render();
            scheduleBlink();
          }, 210);
        }, delay);
      };
      if (animState !== 'sleep' && animState !== 'cuddle') {
        scheduleBlink();
      }
    }

    return () => {
      if (motionTimer !== undefined) window.clearInterval(motionTimer);
      if (blinkTimer !== undefined) window.clearTimeout(blinkTimer);
    };
  }, [visual, animState, eyeExpression, animate, flipX, fps, physPx, useCutout]);

  const cutoutPhysScale = Math.max(1, Math.round((size * scaleFactor * dpr) / Math.max(16, cutoutNatSize)));
  const cutoutCssPx = Math.round((cutoutPhysScale * cutoutNatSize) / dpr);

  const innerEl = useCutout && visual.pixelated_cutout_url ? (
    <img
      src={visual.pixelated_cutout_url}
      alt={label ?? 'Exact pixelated cat sprite'}
      onLoad={(e) => {
        const nw = e.currentTarget.naturalWidth;
        if (nw >= 16 && nw !== cutoutNatSize) setCutoutNatSize(nw);
      }}
      style={{
        width: `${cutoutCssPx}px`,
        height: `${cutoutCssPx}px`,
        objectFit: 'contain',
        imageRendering: 'pixelated',
        transform: flipX ? 'scaleX(-1)' : undefined,
        display: 'block',
      }}
      className={className}
    />
  ) : (
    <canvas
      ref={canvasRef}
      width={physPx}
      height={physPx}
      style={{
        width: `${cssPx}px`,
        height: `${cssPx}px`,
        imageRendering: 'pixelated',
        display: 'block',
      }}
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
    />
  );

  if (!preserveStageHeight) return innerEl;

  return (
    <div
      style={{
        width: `${Math.max(size, cssPx)}px`,
        height: `${Math.max(size, cssPx)}px`,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      {innerEl}
    </div>
  );
}
