import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CatProfile,
  CatRuntimeEntity,
  FloatingEmote,
  FoodId,
  PerchId,
  ToyId,
} from '../../types/cat';
import {
  applyFastDartReaction,
  applyHandFeed,
  applyPetGesture,
  applyWandWave,
  compileCatBrain,
  createCatRuntimeEntity,
  createInitialMischiefProps,
  evaluatePickupAttempt,
  resolveRoomCollisions,
  ROOM_LANDMARKS,
  setCatCaption,
  tickCatAI,
  triggerPerchJump,
  triggerSnapCall,
  type ActiveFloorObject,
  type ActiveHandToyState,
  type PlayerRoomState,
  type RoomMischiefProp,
} from '../../engine/behaviorEngine';
import { updateBondedDynamics } from '../../engine/bondedSystem';
import { GestureDetector, resolvePetZone, type SpriteBounds } from '../../engine/gestureDetector';
import { getCompositedCatSprite } from '../../engine/spriteCompositor';
import { SPRITE_SIZE } from '../../assets/sprites/pixelLayers';
import { soundEngine } from '../../engine/soundEngine';
import { FOOD_CATALOG, TOY_CATALOG } from '../../data/starterCats';
import { RoomHUD, type RoomAmbiance } from './RoomHUD';
import { VirtualJoystick, detectTouchOrCompactDevice } from './VirtualJoystick';
import cozyRoomPixelUrl from '../../assets/room/cozy_room_pixel.png';

interface FirstPersonCanvasProps {
  profiles: CatProfile[];
}

interface ScreenCatHit {
  cat: CatRuntimeEntity;
  bounds: SpriteBounds;
  cz: number;
}

interface InteractiveHit {
  kind:
    | 'cupboard'
    | 'toybox'
    | 'bowl'
    | 'shelf_food'
    | 'box_toy'
    | 'floor_ball'
    | 'floor_mouse'
    | 'floor_puzzle'
    | 'floor_maze'
    | 'floor_tunnel'
    | 'mischief_prop'
    | 'perch';
  id?: string;
  label: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type DragItem =
  | { kind: 'food'; foodId: FoodId }
  | { kind: 'toy'; toyId: ToyId }
  | null;

interface RoomViewportRect {
  bgX: number;
  bgY: number;
  bgW: number;
  bgH: number;
}

function computeRoomViewport(
  w: number,
  h: number,
  imgW: number,
  imgH: number,
  p: PlayerRoomState
): RoomViewportRect {
  const zoomBonus = Math.max(0, Math.min(0.26, (p.z - 2.0) * 0.024)) + (p.crouching ? 0.04 : 0);
  const scale = Math.max(w / imgW, h / imgH) * (1.06 + zoomBonus);
  const bgW = imgW * scale;
  const bgH = imgH * scale;
  const panX = -p.yaw * w * 0.16 - p.x * (bgW * 0.012);
  const crouchShift = p.crouching ? -h * 0.05 : 0;
  const bgX = Math.max(w - bgW, Math.min(0, (w - bgW) * 0.5 + panX));
  const bgY = Math.max(h - bgH, Math.min(0, (h - bgH) * 0.5 + crouchShift));
  return { bgX, bgY, bgW, bgH };
}

function worldToRoomScreen(
  wx: number,
  wy: number,
  wz: number,
  vp: RoomViewportRect,
  w: number,
  h: number
): { sx: number; sy: number; depth: number; scaleFactor: number } {
  const t = Math.max(0, Math.min(1, (wz - 2.2) / (13.8 - 2.2)));
  const v = 0.93 - Math.pow(t, 0.86) * 0.28; // 0.93 foreground floor -> 0.65 back baseboard
  const halfSpan = 0.46 - t * 0.12; // narrows naturally toward back wall
  const u = 0.5 + (wx / 8.8) * halfSpan;
  const sx = vp.bgX + u * vp.bgW;
  const sy = vp.bgY + v * vp.bgH - wy * vp.bgH * 0.075;
  const scaleFactor = (1.02 - t * 0.44) * Math.min(w, h) * 0.31;
  return { sx, sy, depth: wz, scaleFactor };
}

export function FirstPersonCanvas({ profiles }: FirstPersonCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomImgRef = useRef<HTMLImageElement | null>(null);

  const catsRef = useRef<CatRuntimeEntity[]>([]);
  const playerRef = useRef<PlayerRoomState>({
    x: 0,
    z: 2.0,
    yaw: 0,
    crouching: false,
    speed: 0,
  });
  const walkTargetRef = useRef<{ x: number; z: number } | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const joyVecRef = useRef<{ vx: number; vy: number }>({ vx: 0, vy: 0 });
  const floorObjectsRef = useRef<ActiveFloorObject[]>([
    {
      kind: 'food_bowl',
      id: 'main-bowl',
      x: ROOM_LANDMARKS.foodBowl.x,
      z: ROOM_LANDMARKS.foodBowl.z,
      active: false,
    },
  ]);
  const mischiefPropsRef = useRef<RoomMischiefProp[]>(createInitialMischiefProps());
  const emotesRef = useRef<FloatingEmote[]>([]);
  const catHitsRef = useRef<ScreenCatHit[]>([]);
  const propHitsRef = useRef<InteractiveHit[]>([]);
  const gestureRef = useRef<GestureDetector>(new GestureDetector());

  const cupboardOpenRef = useRef(false);
  const toyBoxOpenRef = useRef(false);
  const draggingRef = useRef<DragItem>(null);
  const activeHandToyRef = useRef<'wand' | 'laser' | null>(null);
  const handToyWorldRef = useRef<{ x: number; y: number; z: number; speed: number; updatedAt: number } | null>(null);
  const handToyTrailRef = useRef<{ x: number; y: number }[]>([]);
  const hoveredKindRef = useRef<string | null>(null);
  const cutoutCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  const pointerStateRef = useRef({
    down: false,
    pointerId: null as number | null,
    x: 0,
    y: 0,
    lastX: 0,
    lastY: 0,
    vx: 0,
    vy: 0,
    targetCatId: null as string | null,
    lastDartAt: 0,
    lastPetAt: 0,
    lastMoveAt: 0,
  });

  const [hudCats, setHudCats] = useState<CatRuntimeEntity[]>([]);
  const [crouching, setCrouching] = useState(false);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [ambiance, setAmbiance] = useState<RoomAmbiance>('morning');
  const ambianceRef = useRef<RoomAmbiance>('morning');
  const [showJoystick, setShowJoystick] = useState<boolean>(() => detectTouchOrCompactDevice());
  const userToggledJoystickRef = useRef(false);
  const [activeHandToy, setActiveHandToy] = useState<'wand' | 'laser' | null>(null);
  const [hoverHint, setHoverHint] = useState<string | null>(null);
  const [cursorStyle, setCursorStyle] = useState<string>('default');

  useEffect(() => {
    const syncAutoJoystick = () => {
      if (!userToggledJoystickRef.current) {
        setShowJoystick(detectTouchOrCompactDevice());
      }
    };
    const mqCoarse = window.matchMedia?.('(any-pointer: coarse)');
    const mqNarrow = window.matchMedia?.('(max-width: 900px)');
    mqCoarse?.addEventListener?.('change', syncAutoJoystick);
    mqNarrow?.addEventListener?.('change', syncAutoJoystick);
    return () => {
      mqCoarse?.removeEventListener?.('change', syncAutoJoystick);
      mqNarrow?.removeEventListener?.('change', syncAutoJoystick);
    };
  }, []);

  const setHandToy = useCallback((next: 'wand' | 'laser' | null) => {
    activeHandToyRef.current = next;
    setActiveHandToy(next);
    if (!next) {
      handToyWorldRef.current = null;
      handToyTrailRef.current = [];
      setCursorStyle('default');
    }
  }, []);

  useEffect(() => {
    ambianceRef.current = ambiance;
  }, [ambiance]);

  useEffect(() => {
    const img = new Image();
    img.src = cozyRoomPixelUrl;
    roomImgRef.current = img;
  }, []);

  const emitEmote = useCallback((catId: string, symbol: string, caption?: string) => {
    const now = Date.now();
    emotesRef.current.push({
      id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
      catId,
      symbol,
      caption,
      createdAt: now,
      durationMs: 2600,
      offsetX: (Math.random() - 0.5) * 24,
    });
    if (emotesRef.current.length > 26) emotesRef.current.shift();

    if (caption) {
      const cat = catsRef.current.find((c) => c.profile.id === catId);
      if (cat) setCatCaption(cat, caption, 2900);
    }
  }, []);

  const roomKey = profiles.map((p) => p.id).join('|');
  const initializedRoomKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (initializedRoomKeyRef.current === roomKey) {
      // Same room & cats: refresh profile metadata & compiled brain in place without resetting room or cat runtime state
      const byId = new Map(profiles.map((p) => [p.id, p]));
      for (const entity of catsRef.current) {
        const updated = byId.get(entity.profile.id);
        if (updated) {
          entity.profile = updated;
          entity.brain = compileCatBrain(updated);
        }
      }
      return;
    }

    initializedRoomKeyRef.current = roomKey;
    catsRef.current = profiles.map((p, idx) => createCatRuntimeEntity(p, idx));
    playerRef.current = { x: 0, z: 2.0, yaw: 0, crouching: false, speed: 0 };
    setCrouching(false);
    walkTargetRef.current = null;
    cupboardOpenRef.current = false;
    toyBoxOpenRef.current = false;
    draggingRef.current = null;
    setHandToy(null);
    mischiefPropsRef.current = createInitialMischiefProps();
    floorObjectsRef.current = [
      {
        kind: 'food_bowl',
        id: 'main-bowl',
        x: ROOM_LANDMARKS.foodBowl.x,
        z: ROOM_LANDMARKS.foodBowl.z,
        active: false,
      },
    ];
    emotesRef.current = [];
    setHudCats([...catsRef.current]);
  }, [profiles, roomKey, setHandToy]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      soundEngine.unlock();
      const code = e.code;
      keysRef.current.add(code);
      walkTargetRef.current = null;
      if (code === 'KeyC' || code === 'ShiftLeft' || code === 'ShiftRight') {
        if (!e.repeat) {
          playerRef.current.crouching = !playerRef.current.crouching;
          setCrouching(playerRef.current.crouching);
        }
      } else if (code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          triggerSnapCall(catsRef.current, playerRef.current, emitEmote);
        }
      } else if (code === 'Escape') {
        cupboardOpenRef.current = false;
        toyBoxOpenRef.current = false;
        draggingRef.current = null;
        setHandToy(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    const onBlur = () => {
      keysRef.current.clear();
      walkTargetRef.current = null;
      joyVecRef.current = { vx: 0, vy: 0 };
      pointerStateRef.current.down = false;
      pointerStateRef.current.pointerId = null;
      pointerStateRef.current.targetCatId = null;
      draggingRef.current = null;
      gestureRef.current.reset();
      for (const c of catsRef.current) {
        c.isBeingPetted = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [emitEmote]);

  const screenToFloor = useCallback((sx: number, sy: number, w: number, h: number): { x: number; z: number } | null => {
    const img = roomImgRef.current;
    const imgW = img && img.naturalWidth > 0 ? img.naturalWidth : 1376;
    const imgH = img && img.naturalHeight > 0 ? img.naturalHeight : 768;
    const vp = computeRoomViewport(w, h, imgW, imgH, playerRef.current);
    const u = (sx - vp.bgX) / vp.bgW;
    const v = (sy - vp.bgY) / vp.bgH;
    if (v < 0.62 || v > 0.99) return null;
    const tNorm = Math.max(0, Math.min(1, (0.93 - v) / 0.28));
    const t = Math.pow(tNorm, 1 / 0.86);
    const wz = 2.2 + t * (13.8 - 2.2);
    const halfSpan = 0.46 - t * 0.12;
    const wx = ((u - 0.5) / halfSpan) * 8.8;
    return {
      x: Math.max(-8.4, Math.min(8.4, wx)),
      z: Math.max(2.4, Math.min(13.5, wz)),
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastFrameTime = performance.now();
    let aiAccumulator = 0;
    let hudAccumulator = 0;
    let animFrameClock = 0;

    const drawFoodIcon = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      w: number,
      h: number,
      color: string,
      accent: string,
      highlighted: boolean
    ) => {
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = highlighted ? '#ffe066' : '#251d1a';
      ctx.lineWidth = highlighted ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.fillRect(cx - w / 2 + 3, cy - h / 2 + 3, w - 6, Math.max(4, h * 0.28));
      ctx.restore();
    };

    const drawToyIcon = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      size: number,
      kind: 'wand' | 'ball' | 'puzzle' | 'laser' | 'mouse' | 'tunnel',
      highlighted: boolean,
      color = '#5ea86a',
      accent = '#b5e48c'
    ) => {
      ctx.save();
      ctx.strokeStyle = highlighted ? '#ffe066' : '#251d1a';
      ctx.lineWidth = highlighted ? 2.8 : 2;
      if (kind === 'wand') {
        ctx.beginPath();
        ctx.moveTo(cx - size * 0.38, cy + size * 0.32);
        ctx.lineTo(cx + size * 0.28, cy - size * 0.32);
        ctx.strokeStyle = '#5db7de';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.fillStyle = '#ff8a5b';
        ctx.beginPath();
        ctx.ellipse(cx + size * 0.28, cy - size * 0.12, size * 0.22, size * 0.13, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = highlighted ? '#ffe066' : '#251d1a';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else if (kind === 'laser') {
        ctx.fillStyle = '#545963';
        ctx.beginPath();
        ctx.roundRect(cx - size * 0.36, cy - size * 0.14, size * 0.62, size * 0.28, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ff3838';
        ctx.beginPath();
        ctx.arc(cx + size * 0.32, cy, size * 0.14, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'ball') {
        ctx.fillStyle = '#e85d75';
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffe066';
        ctx.fillRect(cx - 3, cy - 3, 6, 6);
      } else if (kind === 'mouse') {
        ctx.fillStyle = '#9c8d9e';
        ctx.beginPath();
        ctx.ellipse(cx, cy, size * 0.34, size * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f2bac9';
        ctx.beginPath();
        ctx.arc(cx - size * 0.16, cy - size * 0.18, size * 0.1, 0, Math.PI * 2);
        ctx.arc(cx + size * 0.04, cy - size * 0.18, size * 0.1, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'tunnel') {
        ctx.fillStyle = '#7e6bb8';
        ctx.beginPath();
        ctx.roundRect(cx - size * 0.42, cy - size * 0.26, size * 0.84, size * 0.52, 12);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#2d2247';
        ctx.beginPath();
        ctx.ellipse(cx - size * 0.24, cy, size * 0.14, size * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(cx, cy, size * 0.42, size * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = accent;
        ctx.fillRect(cx - size * 0.18, cy - 4, size * 0.14, 8);
        ctx.fillRect(cx + size * 0.05, cy - 3, size * 0.14, 7);
      }
      ctx.restore();
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
      lastFrameTime = now;

      // 1. Player movement
      const p = playerRef.current;
      const keys = keysRef.current;
      const joy = joyVecRef.current;

      let forward = joy.vy;
      let strafe = 0;
      let turn = joy.vx;

      if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
      if (keys.has('KeyA')) strafe -= 1;
      if (keys.has('KeyD')) strafe += 1;
      if (keys.has('ArrowLeft') || keys.has('KeyQ')) turn -= 1;
      if (keys.has('ArrowRight') || keys.has('KeyE')) turn += 1;

      p.yaw = Math.max(-1.15, Math.min(1.15, p.yaw + turn * 1.45 * dt));

      const moveSpeed = p.crouching ? 2.1 : 4.2;
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      const rx = Math.cos(p.yaw);
      const rz = -Math.sin(p.yaw);

      const prevX = p.x;
      const prevZ = p.z;

      if (Math.abs(forward) > 0.01 || Math.abs(strafe) > 0.01) {
        p.x = Math.max(-8.4, Math.min(8.4, p.x + (fx * forward + rx * strafe) * moveSpeed * dt));
        p.z = Math.max(0.9, Math.min(11.8, p.z + (fz * forward + rz * strafe) * moveSpeed * dt));
      } else if (walkTargetRef.current) {
        const dx = walkTargetRef.current.x - p.x;
        const dz = walkTargetRef.current.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.25) {
          walkTargetRef.current = null;
        } else {
          const step = Math.min(dist, (p.crouching ? 1.8 : 2.8) * dt);
          p.x = Math.max(-8.4, Math.min(8.4, p.x + (dx / dist) * step));
          p.z = Math.max(0.9, Math.min(11.8, p.z + (dz / dist) * step));
        }
      }

      p.speed = dt > 0 ? Math.hypot(p.x - prevX, p.z - prevZ) / dt : 0;

      // 2. Floor toy physics (rolling ball & catnip mouse)
      for (const obj of floorObjectsRef.current) {
        if ((obj.kind === 'ball' || obj.kind === 'catnip_mouse') && obj.active) {
          obj.x += (obj.vx ?? 0) * dt;
          obj.z += (obj.vz ?? 0) * dt;
          obj.vx = (obj.vx ?? 0) * Math.pow(0.24, dt);
          obj.vz = (obj.vz ?? 0) * Math.pow(0.24, dt);
          if (obj.x < -8.5 || obj.x > 8.5) {
            obj.x = Math.max(-8.5, Math.min(8.5, obj.x));
            obj.vx = -(obj.vx ?? 0) * 0.72;
          }
          if (obj.z < 2.2 || obj.z > 13.4) {
            obj.z = Math.max(2.2, Math.min(13.4, obj.z));
            obj.vz = -(obj.vz ?? 0) * 0.72;
          }
        }
      }

      // 3. 10Hz AI, Bonded Dynamics, Smooth Hand-Toy Play & Collision Separation
      aiAccumulator += dt;
      while (aiAccumulator >= 0.1) {
        aiAccumulator -= 0.1;
        updateBondedDynamics(catsRef.current, p.x, p.z, 0.1, emitEmote);

        const toyKind = activeHandToyRef.current;
        const toyPt = handToyWorldRef.current;
        const activeToyState: ActiveHandToyState | null =
          toyKind && toyPt && performance.now() - toyPt.updatedAt < 4500
            ? { kind: toyKind, x: toyPt.x, y: toyPt.y, z: toyPt.z, speed: toyPt.speed }
            : null;

        if (activeToyState && toyPt) {
          applyWandWave(
            catsRef.current,
            activeToyState.x,
            activeToyState.z,
            activeToyState.speed,
            0.1,
            emitEmote,
            activeToyState.kind,
            activeToyState.y ?? 0
          );
          toyPt.speed *= 0.68;
        }

        for (const cat of catsRef.current) {
          tickCatAI(
            cat,
            {
              player: p,
              allCats: catsRef.current,
              floorObjects: floorObjectsRef.current,
              mischiefProps: mischiefPropsRef.current,
              activeHandToy: activeToyState,
              emitEmote,
            },
            0.1
          );
          if (!pointerStateRef.current.down) {
            cat.isBeingPetted = false;
          }
        }

        // Enforce realistic personal-space separation & solid furniture boundaries every tick!
        resolveRoomCollisions(catsRef.current, floorObjectsRef.current, 0.1);
      }

      animFrameClock += dt;
      if (animFrameClock >= 0.34) {
        animFrameClock = 0;
        for (const cat of catsRef.current) {
          cat.animFrame = (cat.animFrame + 1) % 4;
        }
      }

      hudAccumulator += dt;
      if (hudAccumulator >= 0.16) {
        hudAccumulator = 0;
        setHudCats(catsRef.current.map((c) => ({ ...c, stats: { ...c.stats } })));
      }

      // 4. NATURAL HAND-DRAWN COZY PIXEL-ART ROOM + CRISP INTEGER-SCALED 30x30 CATS
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth || window.innerWidth;
        const h = canvas.clientHeight || window.innerHeight;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          const roomImg = roomImgRef.current;
          const imgW = roomImg && roomImg.naturalWidth > 0 ? roomImg.naturalWidth : 1376;
          const imgH = roomImg && roomImg.naturalHeight > 0 ? roomImg.naturalHeight : 768;
          const vp = computeRoomViewport(w, h, imgW, imgH, p);
          const amb = ambianceRef.current;

          // Warm wood fallback while image decodes
          ctx.fillStyle = amb === 'cozy_night' ? '#2c2436' : '#e9d6bc';
          ctx.fillRect(0, 0, w, h);

          // Draw crisp lossless 336x189 Pixilart room directly with nearest-neighbor scaling (ZERO blur!)
          if (roomImg && roomImg.complete && roomImg.naturalWidth > 0) {
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(
              roomImg,
              Math.round(vp.bgX),
              Math.round(vp.bgY),
              Math.round(vp.bgW),
              Math.round(vp.bgH)
            );
          }

          // Ambient lighting mood (Morning / Golden Hour / Cozy Night)
          if (amb === 'golden') {
            ctx.fillStyle = 'rgba(255, 168, 86, 0.16)';
            ctx.fillRect(0, 0, w, h);
          } else if (amb === 'cozy_night') {
            ctx.fillStyle = 'rgba(26, 22, 54, 0.44)';
            ctx.fillRect(0, 0, w, h);
          }

          // Gently twinkling fairy light halos along the pixel ceiling beams!
          const bulbUVs: [number, number][] = [
            [0.085, 0.065], [0.145, 0.09], [0.22, 0.08], [0.295, 0.09], [0.39, 0.075],
            [0.465, 0.08], [0.53, 0.078], [0.605, 0.08], [0.705, 0.09], [0.78, 0.078],
            [0.85, 0.09], [0.915, 0.065],
          ];
          const haloAlpha = amb === 'cozy_night' ? 0.68 : amb === 'golden' ? 0.42 : 0.2;
          for (let bi = 0; bi < bulbUVs.length; bi++) {
            const [bu, bv] = bulbUVs[bi];
            const bx = vp.bgX + bu * vp.bgW;
            const by = vp.bgY + bv * vp.bgH;
            const pulse = 0.78 + 0.22 * Math.sin(now * 0.004 + bi * 1.4);
            const r = (amb === 'cozy_night' ? 24 : 14) * pulse;
            const grad = ctx.createRadialGradient(bx, by, 1, bx, by, r);
            grad.addColorStop(0, `rgba(255, 242, 178, ${haloAlpha * pulse})`);
            grad.addColorStop(1, 'rgba(255, 210, 120, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(bx, by, r, 0, Math.PI * 2);
            ctx.fill();
          }

          // Gently drifting sunlit dust motes in the window sunbeam
          for (let mi = 0; mi < 10; mi++) {
            const mu = 0.34 + ((mi * 0.067 + Math.sin(now * 0.0005 + mi * 1.7) * 0.025) % 0.34);
            const mv = 0.34 + ((mi * 0.071 + now * 0.00003) % 0.38);
            const mx = vp.bgX + mu * vp.bgW;
            const my = vp.bgY + mv * vp.bgH;
            ctx.fillStyle = amb === 'cozy_night' ? 'rgba(255, 232, 160, 0.35)' : 'rgba(255, 250, 224, 0.55)';
            ctx.fillRect(Math.round(mx), Math.round(my), 3, 3);
          }

          const nextHits: InteractiveHit[] = [];

          // --- INTERACTIVE HOTSPOT: LEFT PANTRY CABINET ---
          const cupBox = {
            left: Math.max(0, vp.bgX),
            top: vp.bgY + 0.52 * vp.bgH,
            right: Math.max(82, vp.bgX + 0.135 * vp.bgW),
            bottom: vp.bgY + 0.9 * vp.bgH,
          };
          const cupHover = hoveredKindRef.current === 'cupboard';
          if (cupHover || cupboardOpenRef.current) {
            ctx.save();
            ctx.strokeStyle = '#ffe066';
            ctx.fillStyle = 'rgba(255, 224, 102, 0.12)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.roundRect(cupBox.left + 4, cupBox.top, cupBox.right - cupBox.left - 4, cupBox.bottom - cupBox.top, 10);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
          nextHits.push({
            kind: 'cupboard',
            label: cupboardOpenRef.current
              ? 'Pantry open — drag any treat to bowl or cat (click cupboard to close)'
              : 'Click Wooden Food Pantry to open treats',
            ...cupBox,
          });

          // --- INTERACTIVE HOTSPOT: RIGHT WOVEN TOY BASKET ---
          const toyBox = {
            left: Math.min(w - 82, vp.bgX + 0.855 * vp.bgW),
            top: vp.bgY + 0.57 * vp.bgH,
            right: Math.min(w, vp.bgX + 0.995 * vp.bgW),
            bottom: vp.bgY + 0.88 * vp.bgH,
          };
          const toyHover = hoveredKindRef.current === 'toybox';
          if (toyHover || toyBoxOpenRef.current) {
            ctx.save();
            ctx.strokeStyle = '#ffe066';
            ctx.fillStyle = 'rgba(255, 224, 102, 0.12)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.roundRect(toyBox.left, toyBox.top, toyBox.right - toyBox.left - 4, toyBox.bottom - toyBox.top, 12);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
          nextHits.push({
            kind: 'toybox',
            label: toyBoxOpenRef.current
              ? 'Toy Basket open — drag toys into the room (click basket to close)'
              : 'Click Woven Toy Basket to open toys',
            ...toyBox,
          });

          // --- INTERACTIVE JUMPABLE PERCH HOTSPOTS (Coffee Table & Cat Tree Tiers!) ---
          const perchHotspots: { id: PerchId; label: string; u0: number; v0: number; u1: number; v1: number }[] = [
            { id: 'table_top', label: 'Tap Coffee Table — curious cats may hop up', u0: 0.405, v0: 0.585, u1: 0.595, v1: 0.64 },
            { id: 'cat_tree_mid', label: 'Tap Cat Tree Mid Perch', u0: 0.695, v0: 0.375, u1: 0.79, v1: 0.445 },
            { id: 'cat_tree_top', label: 'Tap Cat Tree Top Perch', u0: 0.78, v0: 0.275, u1: 0.88, v1: 0.345 },
            { id: 'cat_tree_cubby', label: 'Tap Cat Tree Cubby', u0: 0.795, v0: 0.475, u1: 0.88, v1: 0.585 },
          ];
          for (const ph of perchHotspots) {
            const pBox = {
              left: vp.bgX + ph.u0 * vp.bgW,
              top: vp.bgY + ph.v0 * vp.bgH,
              right: vp.bgX + ph.u1 * vp.bgW,
              bottom: vp.bgY + ph.v1 * vp.bgH,
            };
            if (hoveredKindRef.current === `perch:${ph.id}`) {
              ctx.save();
              ctx.strokeStyle = 'rgba(255, 226, 132, 0.88)';
              ctx.fillStyle = 'rgba(255, 226, 132, 0.14)';
              ctx.lineWidth = 2.5;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.roundRect(pBox.left, pBox.top, pBox.right - pBox.left, pBox.bottom - pBox.top, 8);
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }
            nextHits.push({
              kind: 'perch',
              id: ph.id,
              label: ph.label,
              ...pBox,
            });
          }

          // --- DEPTH-SORTED FLOOR OBJECTS, BOWL, KNOCKED PROPS & CRISP 30x30 CATS ---
          type DrawItem = { depth: number; tieKey: number; draw: () => void };
          const drawQueue: DrawItem[] = [];
          let nextTieKey = 0;
          const catOverlays: {
            cat: CatRuntimeEntity;
            sx: number;
            sy: number;
            top: number;
          }[] = [];

          // 1. Ceramic Food Bowl on the wooden floor
          const bowlObj = floorObjectsRef.current.find((o) => o.kind === 'food_bowl');
          const bowlPt = worldToRoomScreen(ROOM_LANDMARKS.foodBowl.x, 0, ROOM_LANDMARKS.foodBowl.z, vp, w, h);
          drawQueue.push({
            depth: ROOM_LANDMARKS.foodBowl.z,
            tieKey: nextTieKey++,
            draw: () => {
              const isDrop = draggingRef.current?.kind === 'food' && hoveredKindRef.current === 'bowl';
              const bw = Math.max(38, Math.round(bowlPt.scaleFactor * 0.3));
              const bh = Math.round(bw * 0.52);
              const bx = Math.round(bowlPt.sx);
              const by = Math.round(bowlPt.sy);
              ctx.save();
              ctx.fillStyle = 'rgba(36, 22, 14, 0.26)';
              ctx.beginPath();
              ctx.ellipse(bx, by + 3, bw * 0.56, bh * 0.34, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = isDrop ? '#ffe066' : '#2c201b';
              ctx.lineWidth = isDrop ? 3 : 2;
              ctx.fillStyle = '#fbf4e9';
              ctx.beginPath();
              ctx.roundRect(bx - bw / 2, by - bh * 0.65, bw, bh * 0.78, [4, 4, 12, 12]);
              ctx.fill();
              ctx.stroke();
              if (bowlObj?.active) {
                const fDef = FOOD_CATALOG.find((f) => f.id === bowlObj.foodId);
                ctx.fillStyle = fDef?.color ?? '#d97b59';
                ctx.beginPath();
                ctx.ellipse(bx, by - bh * 0.62, bw * 0.36, bh * 0.25, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              } else {
                ctx.fillStyle = '#e2d4c2';
                ctx.beginPath();
                ctx.ellipse(bx, by - bh * 0.58, bw * 0.35, bh * 0.18, 0, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.restore();
              nextHits.push({
                kind: 'bowl',
                label:
                  draggingRef.current?.kind === 'food'
                    ? 'Release to pour food into the bowl!'
                    : 'Food Bowl — drag food here from the Left Pantry',
                left: bx - bw * 0.65,
                right: bx + bw * 0.65,
                top: by - bh * 1.1,
                bottom: by + bh * 0.4,
              });
            },
          });

          // 2. Knocked-over Mischief Props (shown on the floor when a cat bats them off the table!)
          for (const prop of mischiefPropsRef.current) {
            if (!prop.knocked) continue;
            const propPt = worldToRoomScreen(prop.x, 0, prop.z, vp, w, h);
            drawQueue.push({
              depth: prop.z,
              tieKey: nextTieKey++,
              draw: () => {
                const isHov = hoveredKindRef.current === `mischief_prop:${prop.id}`;
                const sz = Math.max(20, Math.round(propPt.scaleFactor * 0.16));
                const px = Math.round(propPt.sx);
                const py = Math.round(propPt.sy);
                ctx.save();
                ctx.fillStyle = 'rgba(36, 22, 14, 0.25)';
                ctx.beginPath();
                ctx.ellipse(px, py + 2, sz * 0.7, sz * 0.3, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = isHov ? '#ffe066' : '#2c201b';
                ctx.lineWidth = isHov ? 3 : 2;
                ctx.fillStyle = prop.color;
                ctx.beginPath();
                ctx.roundRect(px - sz * 0.6, py - sz * 0.6, sz * 1.2, sz * 0.75, 5);
                ctx.fill();
                ctx.stroke();
                ctx.restore();
                nextHits.push({
                  kind: 'mischief_prop',
                  id: prop.id,
                  label: `${prop.label} was knocked over! Click to put it back on the table`,
                  left: px - sz,
                  right: px + sz,
                  top: py - sz,
                  bottom: py + sz * 0.5,
                });
              },
            });
          }

          // 3. Active Floor Toys
          for (const obj of floorObjectsRef.current) {
            if (!obj.active || obj.kind === 'food_bowl') continue;
            const pt = worldToRoomScreen(obj.x, 0, obj.z, vp, w, h);
            if (obj.kind === 'ball' || obj.kind === 'catnip_mouse') {
              const r = Math.max(14, Math.round(pt.scaleFactor * 0.11));
              const hitKind = obj.kind === 'ball' ? 'floor_ball' : 'floor_mouse';
              nextHits.push({
                kind: hitKind,
                label: obj.kind === 'ball' ? 'Drag & flick Jingle Ball' : 'Drag & toss Plush Catnip Mouse',
                left: pt.sx - r * 1.4,
                right: pt.sx + r * 1.4,
                top: pt.sy - r * 1.6,
                bottom: pt.sy + r,
              });
              drawQueue.push({
                depth: obj.z,
                tieKey: nextTieKey++,
                draw: () =>
                  drawToyIcon(
                    ctx,
                    Math.round(pt.sx),
                    Math.round(pt.sy - r * 0.4),
                    Math.round(r * 2.5),
                    obj.kind === 'ball' ? 'ball' : 'mouse',
                    hoveredKindRef.current === hitKind
                  ),
              });
            } else if (obj.kind === 'crinkle_tunnel') {
              const tw = Math.max(66, Math.round(pt.scaleFactor * 0.65));
              const th = Math.round(tw * 0.52);
              const tx = Math.round(pt.sx);
              const ty = Math.round(pt.sy);
              nextHits.push({
                kind: 'floor_tunnel',
                label: 'Crinkle Play Tunnel — drag to move',
                left: tx - tw * 0.55,
                right: tx + tw * 0.55,
                top: ty - th * 0.85,
                bottom: ty + th * 0.2,
              });
              drawQueue.push({
                depth: obj.z,
                tieKey: nextTieKey++,
                draw: () => {
                  ctx.save();
                  ctx.fillStyle = 'rgba(36, 22, 14, 0.24)';
                  ctx.beginPath();
                  ctx.ellipse(tx, ty + 2, tw * 0.52, th * 0.22, 0, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.fillStyle = '#8d78c9';
                  ctx.strokeStyle = '#251d1a';
                  ctx.lineWidth = 2;
                  ctx.beginPath();
                  ctx.roundRect(tx - tw / 2, ty - th * 0.8, tw, th * 0.88, [th * 0.44, th * 0.44, 8, 8]);
                  ctx.fill();
                  ctx.stroke();
                  ctx.fillStyle = '#2d2247';
                  ctx.beginPath();
                  ctx.ellipse(tx - tw * 0.34, ty - th * 0.34, tw * 0.14, th * 0.32, 0, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.stroke();
                  ctx.restore();
                },
              });
            } else if (obj.kind === 'leaf_puzzle' || obj.kind === 'treat_maze') {
              const rw = Math.max(46, Math.round(pt.scaleFactor * 0.42));
              const rh = Math.round(rw * 0.54);
              const hitKind = obj.kind === 'leaf_puzzle' ? 'floor_puzzle' : 'floor_maze';
              nextHits.push({
                kind: hitKind,
                label: obj.kind === 'treat_maze' ? 'Wooden Treat Maze — drag to move' : 'Leaf Puzzle — drag to move',
                left: pt.sx - rw * 0.55,
                right: pt.sx + rw * 0.55,
                top: pt.sy - rh * 0.65,
                bottom: pt.sy + rh * 0.65,
              });
              drawQueue.push({
                depth: obj.z,
                tieKey: nextTieKey++,
                draw: () =>
                  drawToyIcon(
                    ctx,
                    Math.round(pt.sx),
                    Math.round(pt.sy),
                    rw,
                    'puzzle',
                    hoveredKindRef.current === hitKind,
                    obj.kind === 'treat_maze' ? '#c98a4b' : '#5ea86a',
                    obj.kind === 'treat_maze' ? '#f5d5a3' : '#b5e48c'
                  ),
              });
            }
          }

          // 4. Razor-sharp exact-integer-scaled 30x30 Cat Sprites!
          const nextCatHits: ScreenCatHit[] = [];
          const nowMs = Date.now();
          emotesRef.current = emotesRef.current.filter((e) => nowMs - e.createdAt < e.durationMs);

          for (const cat of catsRef.current) {
            if (cat.state === 'HELD') continue;
            const pt = worldToRoomScreen(cat.x, cat.y, cat.z, vp, w, h);

            const ageScale = Math.max(0.54, Math.min(1.16, cat.profile.visual_config.size_scale || 1));
            const cubbyTuckScale = cat.perchId === 'cat_tree_cubby' ? 0.82 : 1.0;
            const desiredCssPx = Math.max(36, Math.min(270, pt.scaleFactor * 0.96 * ageScale * cubbyTuckScale));
            const physPixelScale = Math.max(1, Math.round((desiredCssPx * dpr) / SPRITE_SIZE));
            const physSize = physPixelScale * SPRITE_SIZE;
            const cssSize = physSize / dpr;

            const chActive =
              cat.brain.isWobblyCH &&
              (cat.animState === 'walk' || cat.animState === 'play' || cat.animState === 'pounce');
            const wobbleX = chActive ? Math.round(Math.sin(cat.wobblePhase) * physPixelScale * 1.45) : 0;
            const wobbleY = chActive ? -Math.round(Math.abs(Math.cos(cat.wobblePhase)) * physPixelScale * 0.65) : 0;

            const physLeft = Math.round((pt.sx - cssSize * 0.5) * dpr) + wobbleX;
            const physTop = Math.round((pt.sy - cssSize * 0.88) * dpr) + wobbleY;
            const cssLeft = physLeft / dpr;
            const cssTop = physTop / dpr;

            const screenBounds: SpriteBounds = {
              left: cssLeft,
              top: cssTop,
              width: cssSize,
              height: cssSize,
              bellyUp: cat.animState === 'belly_up',
            };
            nextCatHits.push({ cat, bounds: screenBounds, cz: pt.depth });
            catOverlays.push({
              cat,
              sx: pt.sx,
              sy: pt.sy,
              top: cssTop,
            });

            // Dynamic surface shadow: stays grounded on the floor/perch and shrinks as the cat leaps through the air!
            const shadowGroundY =
              cat.state === 'JUMPING' && cat.jumpFrom && cat.jumpTo
                ? cat.jumpFrom.y + (cat.jumpTo.y - cat.jumpFrom.y) * (cat.jumpProgress ?? 0)
                : cat.y;
            const shadowPt = worldToRoomScreen(cat.x, shadowGroundY, cat.z, vp, w, h);
            const airHeight = Math.max(0, cat.y - shadowGroundY);
            const shadowScale = Math.max(0.42, 1 - airHeight * 0.16);
            const shadowAlpha = Math.max(0.1, 0.25 - airHeight * 0.045);

            drawQueue.push({
              depth: pt.depth,
              tieKey: 1000 + catsRef.current.indexOf(cat),
              draw: () => {
                // Soft warm contact shadow grounding the cat onto the floorboard, rug, tabletop, or cat-tree perch!
                ctx.save();
                ctx.fillStyle = `rgba(42, 26, 16, ${shadowAlpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.ellipse(
                  shadowPt.sx,
                  shadowPt.sy - 2,
                  cssSize * 0.34 * shadowScale,
                  Math.max(4, cssSize * 0.08 * shadowScale),
                  0,
                  0,
                  Math.PI * 2
                );
                ctx.fill();
                ctx.restore();

                const cutoutUrl =
                  cat.profile.visual_config.use_pixelated_cutout &&
                  cat.profile.visual_config.pixelated_cutout_url
                    ? cat.profile.visual_config.pixelated_cutout_url
                    : null;

                let drawSource: CanvasImageSource = getCompositedCatSprite(
                  cat.profile.visual_config,
                  cat.animState,
                  cat.eyeExpression,
                  cat.animFrame
                );

                if (cutoutUrl) {
                  let cached = cutoutCacheRef.current.get(cutoutUrl);
                  if (!cached) {
                    cached = new Image();
                    cached.src = cutoutUrl;
                    cutoutCacheRef.current.set(cutoutUrl, cached);
                  }
                  if (cached.complete && cached.naturalWidth > 0) {
                    drawSource = cached;
                  }
                }

                ctx.save();
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.imageSmoothingEnabled = false;
                if (cat.facing === -1) {
                  ctx.translate(physLeft + physSize, physTop);
                  ctx.scale(-1, 1);
                  ctx.drawImage(drawSource, 0, 0, physSize, physSize);
                } else {
                  ctx.drawImage(drawSource, physLeft, physTop, physSize, physSize);
                }
                ctx.restore();

                // Pixel-exact foreground occlusion cutouts from cozy_room_pixel.png so cats sit
                // GENUINELY under the table, inside the cat-tree cubby, and inside the pink litter tray!
                if (roomImg && roomImg.complete && roomImg.naturalWidth > 0) {
                  const drawBgPatch = (u0: number, v0: number, u1: number, v1: number) => {
                    const sx0 = Math.round(u0 * roomImg.naturalWidth);
                    const sy0 = Math.round(v0 * roomImg.naturalHeight);
                    const sw = Math.max(1, Math.round((u1 - u0) * roomImg.naturalWidth));
                    const sh = Math.max(1, Math.round((v1 - v0) * roomImg.naturalHeight));
                    ctx.save();
                    ctx.imageSmoothingEnabled = false;
                    ctx.drawImage(
                      roomImg,
                      sx0,
                      sy0,
                      sw,
                      sh,
                      Math.round(vp.bgX + u0 * vp.bgW),
                      Math.round(vp.bgY + v0 * vp.bgH),
                      Math.round((u1 - u0) * vp.bgW),
                      Math.round((v1 - v0) * vp.bgH)
                    );
                    ctx.restore();
                  };

                  if (cat.state === 'HIDING' || (cat.state === 'FLEEING' && cat.z > 8.6 && Math.abs(cat.x) < 2.6)) {
                    // Tabletop + front legs in front of the hiding cat!
                    drawBgPatch(0.375, 0.58, 0.625, 0.658);
                    drawBgPatch(0.382, 0.655, 0.416, 0.758);
                    drawBgPatch(0.584, 0.655, 0.618, 0.758);
                  } else if (cat.perchId === 'cat_tree_cubby') {
                    // Cozy cubby front rim & overhang framing the cat inside!
                    drawBgPatch(0.778, 0.455, 0.885, 0.502);
                    drawBgPatch(0.80, 0.50, 0.822, 0.588);
                    drawBgPatch(0.862, 0.50, 0.885, 0.588);
                    drawBgPatch(0.795, 0.568, 0.885, 0.594);
                  } else if (cat.state === 'USING_LITTER' || cat.state === 'STRESSED_DIARRHEA') {
                    // Front pink rim of the litter tray overlapping the cat's paws!
                    drawBgPatch(0.125, 0.698, 0.278, 0.748);
                  }
                }
              },
            });
          }

          // Deterministic back-to-front depth sort (prevents z-fighting flicker when cats/toys share Z!)
          drawQueue.sort((a, b) => (b.depth - a.depth) || (a.tieKey - b.tieKey));
          for (const item of drawQueue) item.draw();

          // Crisp readable nameplates, emotes & speech captions on top of the pixel world
          for (const ov of catOverlays) {
            const { cat, sx, sy, top } = ov;
            ctx.font = 'bold 11.5px Silkscreen, monospace';
            ctx.textAlign = 'center';
            const tagW = Math.max(54, ctx.measureText(cat.profile.name).width + 14);
            ctx.fillStyle = 'rgba(28, 21, 18, 0.8)';
            ctx.beginPath();
            ctx.roundRect(sx - tagW / 2, sy + 4, tagW, 19, 5);
            ctx.fill();
            ctx.fillStyle = '#fff5e6';
            ctx.fillText(cat.profile.name, sx, sy + 17);

            const catEmotes = emotesRef.current.filter((e) => e.catId === cat.profile.id);
            for (const em of catEmotes) {
              const prog = (nowMs - em.createdAt) / em.durationMs;
              const ey = top - 8 - prog * 40;
              ctx.globalAlpha = Math.max(0, 1 - prog * 0.85);
              ctx.font = '20px sans-serif';
              ctx.fillText(em.symbol, sx + em.offsetX, ey);
              ctx.globalAlpha = 1;
            }

            if (cat.lastCaption && nowMs < cat.captionUntil) {
              ctx.font = '600 11.5px JetBrains Mono, monospace';
              const cw = ctx.measureText(cat.lastCaption).width + 18;
              const pillX = Math.max(12, Math.min(w - cw - 12, sx - cw / 2));
              const pillY = Math.max(138, top - 30);
              ctx.fillStyle = 'rgba(255, 250, 240, 0.94)';
              ctx.strokeStyle = '#251d1a';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.roundRect(pillX, pillY, cw, 23, 8);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = '#251d1a';
              ctx.fillText(cat.lastCaption, pillX + cw / 2, pillY + 15);
            }
          }

          nextCatHits.sort((a, b) => a.cz - b.cz);
          catHitsRef.current = nextCatHits;

          // --- COMPACT 2-COLUMN ON-CANVAS VISUAL FOOD SHELF (All 8 Foods!) ---
          if (cupboardOpenRef.current) {
            const shelfX = 14;
            const shelfY = Math.max(152, h * 0.24);
            const shelfW = 216;
            const shelfH = 266;
            ctx.fillStyle = 'rgba(98, 66, 40, 0.95)';
            ctx.strokeStyle = '#251d1a';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.roundRect(shelfX, shelfY, shelfW, shelfH, 12);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#fff5e6';
            ctx.font = 'bold 9.5px Silkscreen, monospace';
            ctx.textAlign = 'center';
            ctx.fillText('DRAG FOOD TO BOWL / CAT', shelfX + shelfW / 2, shelfY + 21);

            FOOD_CATALOG.forEach((food, idx) => {
              const col = idx % 2;
              const row = Math.floor(idx / 2);
              const cellX = shelfX + 10 + col * 100;
              const cellY = shelfY + 34 + row * 56;
              const cellW = 96;
              const cellH = 48;
              const hovered = hoveredKindRef.current === `shelf_food:${food.id}`;

              ctx.fillStyle = hovered ? 'rgba(255,224,102,0.2)' : 'rgba(255,245,230,0.08)';
              ctx.beginPath();
              ctx.roundRect(cellX, cellY, cellW, cellH, 8);
              ctx.fill();

              drawFoodIcon(ctx, cellX + 20, cellY + 24, 24, 20, food.color, food.accentColor, hovered);
              ctx.fillStyle = hovered ? '#ffe066' : '#fff5e6';
              ctx.font = '600 10.5px Fredoka, sans-serif';
              ctx.textAlign = 'left';
              ctx.fillText(food.shortName, cellX + 36, cellY + 28);

              nextHits.unshift({
                kind: 'shelf_food',
                id: food.id,
                label: `Drag ${food.name} to the Bowl or hold over a cat`,
                left: cellX,
                top: cellY,
                right: cellX + cellW,
                bottom: cellY + cellH,
              });
            });
          }

          // --- COMPACT 2-COLUMN ON-CANVAS VISUAL TOY CHEST TRAY (All 7 Toys!) ---
          if (toyBoxOpenRef.current) {
            const boxW = 216;
            const boxH = 266;
            const boxX = w - boxW - 14;
            const boxY = Math.max(118, h * 0.24);
            ctx.fillStyle = 'rgba(42, 83, 108, 0.95)';
            ctx.strokeStyle = '#251d1a';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.roundRect(boxX, boxY, boxW, boxH, 12);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#eef7fc';
            ctx.font = 'bold 9.5px Silkscreen, monospace';
            ctx.textAlign = 'center';
            ctx.fillText('DRAG TOY INTO ROOM', boxX + boxW / 2, boxY + 21);

            TOY_CATALOG.forEach((toy, idx) => {
              const col = idx % 2;
              const row = Math.floor(idx / 2);
              const cellX = boxX + 10 + col * 100;
              const cellY = boxY + 34 + row * 56;
              const cellW = 96;
              const cellH = 48;
              const hovered = hoveredKindRef.current === `box_toy:${toy.id}`;

              ctx.fillStyle = hovered ? 'rgba(255,224,102,0.2)' : 'rgba(255,255,255,0.08)';
              ctx.beginPath();
              ctx.roundRect(cellX, cellY, cellW, cellH, 8);
              ctx.fill();

              drawToyIcon(ctx, cellX + 20, cellY + 24, 28, toy.kind, hovered, toy.color, toy.accentColor);
              ctx.fillStyle = hovered ? '#ffe066' : '#fff';
              ctx.font = '600 10.5px Fredoka, sans-serif';
              ctx.textAlign = 'left';
              ctx.fillText(toy.shortName, cellX + 38, cellY + 28);

              nextHits.unshift({
                kind: 'box_toy',
                id: toy.id,
                label:
                  toy.kind === 'wand' || toy.kind === 'laser'
                    ? `Click ${toy.name} to play with your mouse`
                    : `Drag ${toy.name} onto the floor`,
                left: cellX,
                top: cellY,
                right: cellX + cellW,
                bottom: cellY + cellH,
              });
            });
          }

          propHitsRef.current = nextHits;

          // Held cat cradled in foreground (respects exact pixelated cutout + age size_scale!)
          const heldCat = catsRef.current.find((c) => c.state === 'HELD');
          if (heldCat) {
            const heldCutoutUrl =
              heldCat.profile.visual_config.use_pixelated_cutout &&
              heldCat.profile.visual_config.pixelated_cutout_url
                ? heldCat.profile.visual_config.pixelated_cutout_url
                : null;
            let heldSource: CanvasImageSource = getCompositedCatSprite(
              heldCat.profile.visual_config,
              heldCat.animState,
              heldCat.eyeExpression,
              heldCat.animFrame
            );
            if (heldCutoutUrl) {
              let cached = cutoutCacheRef.current.get(heldCutoutUrl);
              if (!cached) {
                cached = new Image();
                cached.src = heldCutoutUrl;
                cutoutCacheRef.current.set(heldCutoutUrl, cached);
              }
              if (cached.complete && cached.naturalWidth > 0) {
                heldSource = cached;
              }
            }
            const heldAgeScale = Math.max(0.54, Math.min(1.16, heldCat.profile.visual_config.size_scale || 1));
            const heldPhysScale = Math.max(2, Math.round((240 * heldAgeScale * dpr) / SPRITE_SIZE));
            const heldPhysSize = heldPhysScale * SPRITE_SIZE;
            const heldPhysLeft = Math.round(w * 0.5 * dpr - heldPhysSize * 0.5);
            const heldPhysTop = Math.round(h * dpr - heldPhysSize * 0.88);
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(heldSource, heldPhysLeft, heldPhysTop, heldPhysSize, heldPhysSize);
            ctx.restore();
            const holdLabel = `Holding ${heldCat.profile.name} — click floor to set down`;
            ctx.font = '600 11.5px JetBrains Mono, monospace';
            ctx.textAlign = 'center';
            const lw = ctx.measureText(holdLabel).width + 20;
            ctx.fillStyle = 'rgba(255, 250, 240, 0.94)';
            ctx.strokeStyle = '#251d1a';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(w * 0.5 - lw / 2, h - 62, lw, 24, 8);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#251d1a';
            ctx.fillText(holdLabel, w * 0.5, h - 46);
          }

          // Active Hand Toy (Feather Wand OR Red Dot Laser!) with smooth pixel motion trail
          const ptr = pointerStateRef.current;
          const activeDrag = draggingRef.current;
          if (activeHandToyRef.current === 'wand') {
            const trail = handToyTrailRef.current;
            for (let ti = 0; ti < trail.length; ti++) {
              const frac = (ti + 1) / Math.max(1, trail.length);
              ctx.fillStyle = `rgba(255, 198, 108, ${frac * 0.45})`;
              const sz = Math.max(3, Math.round(frac * 7));
              ctx.fillRect(Math.round(trail[ti].x - sz / 2), Math.round(trail[ti].y + 8 - sz / 2), sz, sz);
            }
            ctx.strokeStyle = '#5db7de';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(w * 0.88, h);
            ctx.quadraticCurveTo(w * 0.72, h * 0.72, ptr.x, ptr.y - 34);
            ctx.stroke();
            ctx.strokeStyle = '#fff5e6';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(ptr.x, ptr.y - 34);
            ctx.lineTo(ptr.x + Math.sin(now * 0.01) * 7, ptr.y + 8);
            ctx.stroke();
            ctx.fillStyle = '#ff8a5b';
            ctx.beginPath();
            ctx.ellipse(ptr.x + Math.sin(now * 0.01) * 7, ptr.y + 12, 11, 6, 0.3, 0, Math.PI * 2);
            ctx.fill();
          } else if (activeHandToyRef.current === 'laser') {
            const trail = handToyTrailRef.current;
            for (let ti = 0; ti < trail.length; ti++) {
              const frac = (ti + 1) / Math.max(1, trail.length);
              ctx.fillStyle = `rgba(255, 68, 68, ${frac * 0.38})`;
              ctx.beginPath();
              ctx.arc(trail[ti].x, trail[ti].y, 2 + frac * 4, 0, Math.PI * 2);
              ctx.fill();
            }
            // Glowing red laser dot + faint beam!
            ctx.strokeStyle = 'rgba(255, 50, 50, 0.22)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(w * 0.84, h * 0.96);
            ctx.lineTo(ptr.x, ptr.y);
            ctx.stroke();
            const pulseR = 11 + Math.sin(now * 0.016) * 2.5;
            ctx.fillStyle = 'rgba(255, 40, 40, 0.32)';
            ctx.beginPath();
            ctx.arc(ptr.x, ptr.y, pulseR, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ff2a2a';
            ctx.beginPath();
            ctx.arc(ptr.x, ptr.y, 5, 0, Math.PI * 2);
            ctx.fill();
          } else if (activeDrag?.kind === 'food') {
            const fDef = FOOD_CATALOG.find((f) => f.id === activeDrag.foodId);
            if (fDef) {
              drawFoodIcon(ctx, ptr.x, ptr.y, 34, 26, fDef.color, fDef.accentColor, true);
            }
          } else if (activeDrag?.kind === 'toy') {
            const tDef = TOY_CATALOG.find((t) => t.id === activeDrag.toyId);
            if (tDef) {
              drawToyIcon(ctx, ptr.x, ptr.y, 44, tDef.kind, true, tDef.color, tDef.accentColor);
            }
          }

          // Pickup hold progress ring
          const holdProg = gestureRef.current.getHoldProgress(now);
          if (ptr.down && holdProg > 0.15 && !activeDrag && !activeHandToyRef.current) {
            ctx.strokeStyle = '#ffe066';
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(ptr.x, ptr.y, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * holdProg);
            ctx.stroke();
          }

          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [emitEmote]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const findPropAt = (x: number, y: number): InteractiveHit | undefined =>
    propHitsRef.current.find((h) => x >= h.left && x <= h.right && y >= h.top && y <= h.bottom);

  const findTrayPropAt = (x: number, y: number): InteractiveHit | undefined =>
    propHitsRef.current.find(
      (h) =>
        (h.kind === 'shelf_food' || h.kind === 'box_toy') &&
        x >= h.left &&
        x <= h.right &&
        y >= h.top &&
        y <= h.bottom
    );

  const findWorldPropAt = (x: number, y: number): InteractiveHit | undefined =>
    propHitsRef.current.find(
      (h) =>
        h.kind !== 'shelf_food' &&
        h.kind !== 'box_toy' &&
        x >= h.left &&
        x <= h.right &&
        y >= h.top &&
        y <= h.bottom
    );

  const findCatAt = (x: number, y: number): ScreenCatHit | undefined =>
    catHitsRef.current.find(
      (h) =>
        x >= h.bounds.left &&
        x <= h.bounds.left + h.bounds.width &&
        y >= h.bounds.top &&
        y <= h.bounds.top + h.bounds.height
    );

  const updateHandToyFromPointer = (
    x: number,
    y: number,
    dx: number,
    dy: number,
    cw: number,
    ch: number,
    now: number
  ) => {
    handToyTrailRef.current.push({ x, y });
    if (handToyTrailRef.current.length > 9) handToyTrailRef.current.shift();
    const img = roomImgRef.current;
    const imgW = img && img.naturalWidth > 0 ? img.naturalWidth : 336;
    const imgH = img && img.naturalHeight > 0 ? img.naturalHeight : 189;
    const vp = computeRoomViewport(cw, ch, imgW, imgH, playerRef.current);
    const u = (x - vp.bgX) / vp.bgW;
    const v = (y - vp.bgY) / vp.bgH;
    const floorPt = screenToFloor(x, y, cw, ch);
    const speed = Math.hypot(dx, dy) * 0.08;
    if (floorPt) {
      handToyWorldRef.current = {
        x: floorPt.x,
        y: 0,
        z: Math.min(9.8, floorPt.z),
        speed,
        updatedAt: now,
      };
    } else if (v >= 0.25 && v < 0.62) {
      // Waving the wand HIGH in the air — lets playful cats leap up to swat it!
      const approxX = Math.max(-7.2, Math.min(7.2, ((u - 0.5) / 0.39) * 8.8));
      const approxY = Math.max(1.2, Math.min(4.2, (0.72 - v) / 0.075));
      handToyWorldRef.current = {
        x: approxX,
        y: approxY,
        z: 7.4,
        speed,
        updatedAt: now,
      };
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    soundEngine.unlock();
    if (e.pointerType === 'touch' && !userToggledJoystickRef.current) {
      setShowJoystick(true);
    }
    if (e.button === 2) {
      setHandToy(null);
      draggingRef.current = null;
      cupboardOpenRef.current = false;
      toyBoxOpenRef.current = false;
      return;
    }

    const ptr = pointerStateRef.current;
    // Ignore secondary canvas fingers while one canvas touch is active so multi-touch stays clean
    if (ptr.down && ptr.pointerId !== null && ptr.pointerId !== e.pointerId) {
      return;
    }

    const { x, y } = getCanvasPoint(e);
    const now = performance.now();
    ptr.down = true;
    ptr.pointerId = e.pointerId;
    ptr.x = x;
    ptr.y = y;
    ptr.lastX = x;
    ptr.lastY = y;
    ptr.vx = 0;
    ptr.vy = 0;
    ptr.lastPetAt = now;
    ptr.lastMoveAt = now;

    if (activeHandToyRef.current) {
      updateHandToyFromPointer(x, y, 0, 0, e.currentTarget.clientWidth, e.currentTarget.clientHeight, now);
    }

    // Set down held cat by clicking floor
    const heldCat = catsRef.current.find((c) => c.state === 'HELD');
    if (heldCat) {
      const floorPt = screenToFloor(x, y, e.currentTarget.clientWidth, e.currentTarget.clientHeight);
      heldCat.state = 'WATCHING';
      heldCat.y = 0;
      heldCat.x = floorPt?.x ?? playerRef.current.x;
      heldCat.z = floorPt?.z ?? Math.min(13, playerRef.current.z + 2.6);
      heldCat.targetX = heldCat.x;
      heldCat.targetZ = heldCat.z;
      heldCat.stateTimer = 18;
      emitEmote(heldCat.profile.id, '🐾', '*steps calmly onto the floor*');
      ptr.down = false;
      return;
    }

    // Priority 1: Open overlay UI tray items (food shelf & toy chest render on top of everything)
    const trayProp = findTrayPropAt(x, y);
    if (trayProp) {
      if (trayProp.kind === 'shelf_food' && trayProp.id) {
        setHandToy(null);
        draggingRef.current = { kind: 'food', foodId: trayProp.id as FoodId };
        setCursorStyle('grabbing');
        return;
      }
      if (trayProp.kind === 'box_toy' && trayProp.id) {
        const tid = trayProp.id as ToyId;
        if (tid === 'feather_wand' || tid === 'laser_pointer') {
          setHandToy(tid === 'laser_pointer' ? 'laser' : 'wand');
          toyBoxOpenRef.current = false;
          soundEngine.playToySound(tid);
          draggingRef.current = null;
          setHoverHint(
            tid === 'laser_pointer'
              ? 'Aim Red Dot Laser with your mouse · Right-click or Esc to put away'
              : 'Wave Feather Wand with your mouse · Right-click or Esc to put away'
          );
        } else {
          setHandToy(null);
          draggingRef.current = { kind: 'toy', toyId: tid };
          setCursorStyle('grabbing');
        }
        return;
      }
    }

    // Priority 2: Cats (so a cat standing near the pantry, bowl, or tunnel can always be petted/picked up!)
    const hitCat = findCatAt(x, y);
    if (hitCat) {
      ptr.targetCatId = hitCat.cat.profile.id;
      gestureRef.current.beginPress(hitCat.cat.profile.id, x, y, now);
      return;
    }

    // Priority 3: Room/floor props (knocked mischief props, floor toys, pantry, toy basket)
    const hitProp = findWorldPropAt(x, y);
    if (hitProp) {
      if (hitProp.kind === 'mischief_prop' && hitProp.id) {
        const mp = mischiefPropsRef.current.find((m) => m.id === hitProp.id);
        if (mp && mp.knocked) {
          mp.knocked = false;
          mp.x = mp.tableX;
          mp.y = mp.tableY;
          mp.z = mp.tableZ;
          soundEngine.playSoftPlace();
          setHoverHint(`Put ${mp.label} back on the table!`);
        }
        return;
      }
      if (hitProp.kind === 'floor_ball') {
        setHandToy(null);
        draggingRef.current = { kind: 'toy', toyId: 'rolling_ball' };
        setCursorStyle('grabbing');
        return;
      }
      if (hitProp.kind === 'floor_mouse') {
        setHandToy(null);
        draggingRef.current = { kind: 'toy', toyId: 'catnip_mouse' };
        setCursorStyle('grabbing');
        return;
      }
      if (hitProp.kind === 'floor_puzzle') {
        setHandToy(null);
        draggingRef.current = { kind: 'toy', toyId: 'leaf_puzzle' };
        setCursorStyle('grabbing');
        return;
      }
      if (hitProp.kind === 'floor_maze') {
        setHandToy(null);
        draggingRef.current = { kind: 'toy', toyId: 'treat_maze' };
        setCursorStyle('grabbing');
        return;
      }
      if (hitProp.kind === 'floor_tunnel') {
        setHandToy(null);
        draggingRef.current = { kind: 'toy', toyId: 'crinkle_tunnel' };
        setCursorStyle('grabbing');
        return;
      }
      if (hitProp.kind === 'perch' && hitProp.id) {
        triggerPerchJump(catsRef.current, hitProp.id as PerchId, emitEmote);
        return;
      }
      if (hitProp.kind === 'cupboard') {
        cupboardOpenRef.current = !cupboardOpenRef.current;
        if (cupboardOpenRef.current) toyBoxOpenRef.current = false;
        return;
      }
      if (hitProp.kind === 'toybox') {
        if (activeHandToyRef.current) {
          setHandToy(null);
          return;
        }
        toyBoxOpenRef.current = !toyBoxOpenRef.current;
        if (toyBoxOpenRef.current) cupboardOpenRef.current = false;
        return;
      }
    }

    ptr.targetCatId = null;
    gestureRef.current.beginPress(null, x, y, now);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ptr = pointerStateRef.current;
    if (ptr.down && ptr.pointerId !== null && ptr.pointerId !== e.pointerId) {
      return;
    }
    const { x, y } = getCanvasPoint(e);
    const now = performance.now();
    const dx = x - ptr.lastX;
    const dy = y - ptr.lastY;
    const moveDt = Math.max(0.008, (now - ptr.lastMoveAt) / 1000);
    ptr.vx = dx / moveDt;
    ptr.vy = dy / moveDt;
    ptr.lastMoveAt = now;
    ptr.lastX = ptr.x;
    ptr.lastY = ptr.y;
    ptr.x = x;
    ptr.y = y;

    const trayProp = findTrayPropAt(x, y);
    const worldProp = findWorldPropAt(x, y);
    const hitCat = findCatAt(x, y);

    if (draggingRef.current) {
      hoveredKindRef.current = worldProp?.kind ?? null;
      setCursorStyle('grabbing');
      if (draggingRef.current.kind === 'food') {
        setHoverHint(
          hitCat
            ? `Release to hand-feed ${hitCat.cat.profile.name}`
            : worldProp?.kind === 'bowl'
              ? 'Release to pour into the 3D Food Bowl'
              : 'Drag onto the Floor Bowl or directly over a cat'
        );
      } else {
        setHoverHint('Release anywhere on the floor to place / flick toy');
      }
      return;
    }

    if (activeHandToyRef.current) {
      setCursorStyle('none');
      updateHandToyFromPointer(
        x,
        y,
        dx,
        dy,
        e.currentTarget.clientWidth,
        e.currentTarget.clientHeight,
        now
      );
      return;
    }

    if (trayProp) {
      hoveredKindRef.current = trayProp.id ? `${trayProp.kind}:${trayProp.id}` : trayProp.kind;
      setCursorStyle('grab');
      setHoverHint(trayProp.label);
    } else if (hitCat) {
      hoveredKindRef.current = null;
      setCursorStyle(ptr.down ? 'grabbing' : 'pointer');
      setHoverHint(
        `${hitCat.cat.profile.name} — drag gently to stroke, wiggle on chin/ears to scratch, hold 0.6s + lift to pick up`
      );
    } else if (worldProp) {
      hoveredKindRef.current = worldProp.id ? `${worldProp.kind}:${worldProp.id}` : worldProp.kind;
      setCursorStyle(worldProp.kind.startsWith('floor_') ? 'grab' : 'pointer');
      setHoverHint(worldProp.label);
    } else {
      hoveredKindRef.current = null;
      setCursorStyle(ptr.down ? 'move' : 'default');
      setHoverHint(null);
    }

    const res = gestureRef.current.recordMove(x, y, now);

    // Only react to fast hovering darts when NOT actively holding/petting/lifting!
    if (!ptr.down) {
      if (!trayProp && hitCat && res.gesture === 'FAST_DART' && now - ptr.lastDartAt > 1400) {
        const zone = resolvePetZone(x, y, hitCat.bounds);
        if (zone === 'head' || zone === 'ears' || zone === 'chin') {
          ptr.lastDartAt = now;
          applyFastDartReaction(hitCat.cat, emitEmote);
        }
      }
      return;
    }

    // Clear petting flag on any cat the pointer is no longer over
    for (const c of catsRef.current) {
      if (c.profile.id !== hitCat?.cat.profile.id) {
        c.isBeingPetted = false;
      }
    }

    if (res.pickupTriggered && ptr.targetCatId) {
      const cat = catsRef.current.find((c) => c.profile.id === ptr.targetCatId);
      if (cat) {
        evaluatePickupAttempt(cat, emitEmote);
        ptr.down = false;
        ptr.targetCatId = null;
        return;
      }
    }

    if (hitCat && (res.gesture === 'STROKE' || res.gesture === 'SCRATCH')) {
      const realPetDt = Math.min(0.05, Math.max(0.004, (now - ptr.lastPetAt) / 1000));
      ptr.lastPetAt = now;
      const zone = resolvePetZone(x, y, hitCat.bounds) ?? 'back';
      applyPetGesture(hitCat.cat, zone, res.gesture, realPetDt, emitEmote);
    } else if (!hitCat && !ptr.targetCatId) {
      playerRef.current.yaw = Math.max(-1.15, Math.min(1.15, playerRef.current.yaw + dx * 0.0032));
    }
  };

  const handlePointerCancel = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    const ptr = pointerStateRef.current;
    if (e && ptr.pointerId !== null && ptr.pointerId !== e.pointerId) return;
    draggingRef.current = null;
    setCursorStyle('default');
    ptr.down = false;
    ptr.pointerId = null;
    ptr.targetCatId = null;
    gestureRef.current.reset();
    for (const c of catsRef.current) {
      c.isBeingPetted = false;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ptr = pointerStateRef.current;
    if (ptr.pointerId !== null && ptr.pointerId !== e.pointerId) return;
    const { x, y } = getCanvasPoint(e);
    const dragged = draggingRef.current;

    if (dragged) {
      draggingRef.current = null;
      setCursorStyle('default');

      if (dragged.kind === 'food') {
        const hitCat = findCatAt(x, y);
        const hitProp = findWorldPropAt(x, y);
        if (hitCat) {
          applyHandFeed(hitCat.cat, dragged.foodId, emitEmote);
          cupboardOpenRef.current = false;
        } else if (hitProp?.kind === 'bowl') {
          const bowl = floorObjectsRef.current.find((o) => o.kind === 'food_bowl');
          if (bowl) {
            bowl.active = true;
            bowl.foodId = dragged.foodId;
          }
          soundEngine.playFoodPour(dragged.foodId);
          cupboardOpenRef.current = false;
          for (const c of catsRef.current) {
            if (c.stats.stress <= 60) {
              emitEmote(c.profile.id, '🍲', '*notices food poured in bowl*');
            }
          }
        } else {
          setHoverHint('Drop treats onto the Food Bowl or directly onto a cat!');
        }
      } else if (dragged.kind === 'toy') {
        const floorPt = screenToFloor(x, y, e.currentTarget.clientWidth, e.currentTarget.clientHeight);
        if (!floorPt) {
          setHoverHint('Drop toys onto the wooden floor or rug!');
        } else {
          toyBoxOpenRef.current = false;
          const upsertFloor = (
            kind: ActiveFloorObject['kind'],
            id: string,
            withVel: boolean
          ) => {
            const existing = floorObjectsRef.current.find((o) => o.kind === kind);
            const vx = withVel ? Math.max(-6, Math.min(6, ptr.vx * 0.008)) : 0;
            const vz = withVel ? Math.max(-6, Math.min(6, -ptr.vy * 0.008 + 1.8)) : 0;
            if (existing) {
              existing.x = floorPt.x;
              existing.z = floorPt.z;
              existing.vx = vx;
              existing.vz = vz;
              existing.active = true;
            } else {
              floorObjectsRef.current.push({
                kind,
                id,
                x: floorPt.x,
                z: floorPt.z,
                vx,
                vz,
                active: true,
              });
            }
          };

          if (dragged.toyId === 'rolling_ball') {
            upsertFloor('ball', 'jingle-ball', true);
            soundEngine.playToySound('rolling_ball');
          } else if (dragged.toyId === 'catnip_mouse') {
            upsertFloor('catnip_mouse', 'catnip-mouse', true);
            soundEngine.playToySound('catnip_mouse');
          } else if (dragged.toyId === 'leaf_puzzle') {
            upsertFloor('leaf_puzzle', 'leaf-puzzle', false);
            soundEngine.playToySound('leaf_puzzle');
          } else if (dragged.toyId === 'treat_maze') {
            upsertFloor('treat_maze', 'treat-maze', false);
            soundEngine.playToySound('treat_maze');
          } else if (dragged.toyId === 'crinkle_tunnel') {
            upsertFloor('crinkle_tunnel', 'crinkle-tunnel', false);
            soundEngine.playToySound('crinkle_tunnel');
          }
        }
      }
    }

    ptr.down = false;
    ptr.pointerId = null;
    ptr.targetCatId = null;
    gestureRef.current.reset();
    for (const c of catsRef.current) {
      c.isBeingPetted = false;
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (findCatAt(x, y) || findPropAt(x, y)) return;
    const floorPt = screenToFloor(x, y, e.currentTarget.clientWidth, e.currentTarget.clientHeight);
    if (floorPt) {
      walkTargetRef.current = {
        x: Math.max(-8.2, Math.min(8.2, floorPt.x)),
        z: Math.max(1.2, Math.min(11.4, floorPt.z)),
      };
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (e.deltaY > 18 && !playerRef.current.crouching) {
      playerRef.current.crouching = true;
      setCrouching(true);
    } else if (e.deltaY < -18 && playerRef.current.crouching) {
      playerRef.current.crouching = false;
      setCrouching(false);
    }
  };

  return (
    <div className="room-viewport">
      <canvas
        ref={canvasRef}
        className="room-canvas"
        style={{ cursor: cursorStyle }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="3D first-person cat shelter interaction room"
      />

      <RoomHUD
        cats={hudCats}
        crouching={crouching}
        muted={muted}
        ambiance={ambiance}
        showJoystick={showJoystick}
        activeHandToy={activeHandToy}
        hoverHint={hoverHint}
        onToggleMute={() => {
          soundEngine.unlock();
          const next = !muted;
          setMuted(next);
          soundEngine.setMuted(next);
        }}
        onToggleJoystick={() => {
          userToggledJoystickRef.current = true;
          setShowJoystick((prev) => !prev);
        }}
        onCycleAmbiance={() => {
          setAmbiance((prev) =>
            prev === 'morning' ? 'golden' : prev === 'golden' ? 'cozy_night' : 'morning'
          );
        }}
        onSelectHandToy={(toy) => {
          soundEngine.unlock();
          const next = activeHandToyRef.current === toy ? null : toy;
          setHandToy(next);
          toyBoxOpenRef.current = false;
          cupboardOpenRef.current = false;
          setHoverHint(
            next === 'laser'
              ? showJoystick
                ? 'Drag on screen to aim Red Dot Laser · Tap × to put away'
                : 'Aim Red Dot Laser with your mouse · Right-click or Esc to put away'
              : next === 'wand'
                ? showJoystick
                  ? 'Drag on screen to wave Feather Wand · Tap × to put away'
                  : 'Wave Feather Wand with your mouse · Right-click or Esc to put away'
                : null
          );
        }}
        onTossBall={() => {
          soundEngine.unlock();
          setHandToy(null);
          const existing = floorObjectsRef.current.find((o) => o.kind === 'ball');
          const vx = (Math.random() > 0.5 ? 1 : -1) * (2.2 + Math.random() * 1.4);
          const vz = 1.4 + Math.random() * 1.2;
          if (existing) {
            existing.x = (Math.random() - 0.5) * 2.4;
            existing.z = 7.4;
            existing.vx = vx;
            existing.vz = vz;
            existing.active = true;
          } else {
            floorObjectsRef.current.push({
              kind: 'ball',
              id: 'jingle-ball',
              x: (Math.random() - 0.5) * 2.4,
              z: 7.4,
              vx,
              vz,
              active: true,
            });
          }
          soundEngine.playSnap();
          setHoverHint('Tossed the Jingle Ball across the braided rug!');
        }}
        onSnapCall={() => {
          soundEngine.unlock();
          triggerSnapCall(catsRef.current, playerRef.current, emitEmote);
        }}
      />

      <VirtualJoystick
        visible={showJoystick}
        crouching={crouching}
        onMoveVector={(vx, vy) => {
          joyVecRef.current = { vx, vy };
        }}
        onToggleCrouch={() => {
          playerRef.current.crouching = !playerRef.current.crouching;
          setCrouching(playerRef.current.crouching);
        }}
      />
    </div>
  );
}
