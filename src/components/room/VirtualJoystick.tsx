import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';

interface VirtualJoystickProps {
  visible: boolean;
  crouching: boolean;
  onMoveVector: (vx: number, vy: number) => void;
  onToggleCrouch: () => void;
}

const DEADZONE = 0.12;

/**
 * Detects whether the current device likely benefits from on-screen touch controls:
 * phones, tablets, 2-in-1 touchscreens, or narrow viewports.
 */
export function detectTouchOrCompactDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePrimary = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const coarseAny = window.matchMedia?.('(any-pointer: coarse)').matches ?? false;
  const narrowScreen = window.matchMedia?.('(max-width: 900px)').matches ?? false;
  const hasTouchPoints = (navigator.maxTouchPoints ?? 0) > 0;
  return coarsePrimary || (coarseAny && (narrowScreen || hasTouchPoints)) || narrowScreen;
}

/**
 * Multi-device thumbstick for phones, tablets, 2-in-1 touchscreens, and optional
 * desktop use. Uses dynamic pad radius, deadzone smoothing, full pointer capture
 * with lost-capture/blur recovery, and safe-area positioning.
 */
export function VirtualJoystick({
  visible,
  crouching,
  onMoveVector,
  onToggleCrouch,
}: VirtualJoystickProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const onMoveVectorRef = useRef(onMoveVector);
  onMoveVectorRef.current = onMoveVector;

  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const resetStick = useCallback(() => {
    pointerIdRef.current = null;
    setActive(false);
    setKnob({ x: 0, y: 0 });
    onMoveVectorRef.current(0, 0);
  }, []);

  // Always zero movement when hidden, unfocused, or unmounted so the camera never drifts
  useEffect(() => {
    if (!visible) {
      resetStick();
    }
  }, [visible, resetStick]);

  useEffect(() => {
    const onBlurOrHide = () => resetStick();
    window.addEventListener('blur', onBlurOrHide);
    document.addEventListener('visibilitychange', onBlurOrHide);
    return () => {
      window.removeEventListener('blur', onBlurOrHide);
      document.removeEventListener('visibilitychange', onBlurOrHide);
      onMoveVectorRef.current(0, 0);
    };
  }, [resetStick]);

  if (!visible) return null;

  const updateFromClient = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const maxRadius = Math.max(24, rect.width * 0.34);
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxRadius);
    const angle = Math.atan2(dy, dx);
    const kx = dist > 0 ? Math.cos(angle) * clamped : 0;
    const ky = dist > 0 ? Math.sin(angle) * clamped : 0;

    setKnob({ x: kx, y: ky });

    const normMag = clamped / maxRadius;
    if (normMag < DEADZONE) {
      onMoveVectorRef.current(0, 0);
      return;
    }
    // Rescale beyond deadzone so movement starts smoothly from 0 -> 1
    const scaled = (normMag - DEADZONE) / (1 - DEADZONE);
    const eased = scaled * (0.65 + 0.35 * scaled);
    const vx = Math.cos(angle) * eased;
    const vy = -Math.sin(angle) * eased;
    onMoveVectorRef.current(vx, vy);
  };

  return (
    <div
      className="virtual-joystick-cluster"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={padRef}
        role="application"
        aria-label="Movement joystick — drag to walk and look around"
        className={`virtual-joystick-pad ${active ? 'active' : ''}`}
        onPointerDown={(e) => {
          if (pointerIdRef.current !== null && pointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          pointerIdRef.current = e.pointerId;
          setActive(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Some synthetic/older touch browsers may throw on setPointerCapture
          }
          updateFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          updateFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // ignore
          }
          resetStick();
        }}
        onPointerCancel={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          resetStick();
        }}
        onLostPointerCapture={() => {
          resetStick();
        }}
      >
        <div className="virtual-joystick-ring" aria-hidden="true" />
        <span className="virtual-joystick-arrow up" aria-hidden="true">▲</span>
        <span className="virtual-joystick-arrow down" aria-hidden="true">▼</span>
        <span className="virtual-joystick-arrow left" aria-hidden="true">◄</span>
        <span className="virtual-joystick-arrow right" aria-hidden="true">►</span>
        <div
          className="virtual-joystick-knob"
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
          }}
        />
      </div>

      <div className="virtual-joystick-side">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCrouch();
          }}
          aria-pressed={crouching}
          className="virtual-joystick-crouch"
          style={{
            background: crouching ? 'var(--accent-sage)' : 'rgba(255, 253, 249, 0.94)',
            color: crouching ? '#fff' : 'var(--ink)',
          }}
        >
          <ArrowDownToLine size={16} aria-hidden="true" />
          <span>{crouching ? 'Stand' : 'Crouch'}</span>
        </button>
      </div>
    </div>
  );
}
