import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';

interface VirtualJoystickProps {
  crouching: boolean;
  onMoveVector: (vx: number, vy: number) => void;
  onToggleCrouch: () => void;
}

/**
 * Compact thumbstick shown automatically on touchscreens (coarse pointers)
 * so desktop mouse users enjoy a clean, visual, clutter-free room.
 */
export function VirtualJoystick({
  crouching,
  onMoveVector,
  onToggleCrouch,
}: VirtualJoystickProps) {
  const [isTouch, setIsTouch] = useState(false);
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const onMoveVectorRef = useRef(onMoveVector);
  onMoveVectorRef.current = onMoveVector;
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const maxRadius = 32;

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    setIsTouch(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsTouch(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => {
      mq.removeEventListener?.('change', onChange);
      onMoveVectorRef.current(0, 0);
    };
  }, []);

  if (!isTouch) return null;

  const updateFromClient = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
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
    onMoveVector(kx / maxRadius, -ky / maxRadius);
  };

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 46,
        left: 14,
        zIndex: 22,
        display: 'flex',
        alignItems: 'flex-end',
        gap: '0.6rem',
      }}
    >
      <div
        ref={padRef}
        role="application"
        aria-label="Movement thumbstick"
        onPointerDown={(e) => {
          e.stopPropagation();
          pointerIdRef.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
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
          pointerIdRef.current = null;
          setKnob({ x: 0, y: 0 });
          onMoveVector(0, 0);
        }}
        onPointerCancel={() => {
          pointerIdRef.current = null;
          setKnob({ x: 0, y: 0 });
          onMoveVector(0, 0);
        }}
        style={{
          width: 96,
          height: 96,
          borderRadius: '50%',
          background: 'rgba(28, 21, 18, 0.62)',
          border: '2px solid rgba(255, 240, 220, 0.45)',
          position: 'relative',
          touchAction: 'none',
          display: 'grid',
          placeItems: 'center',
        }}
      >
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            background: 'rgba(243, 224, 198, 0.9)',
            border: '2px solid #251d1a',
            transform: `translate(${knob.x}px, ${knob.y}px)`,
            pointerEvents: 'none',
          }}
        />
      </div>

      <button
        type="button"
        onClick={onToggleCrouch}
        aria-pressed={crouching}
        className="btn btn-sm"
        style={{
          background: crouching ? 'var(--accent-sage)' : 'rgba(255, 253, 249, 0.9)',
          color: crouching ? '#fff' : 'var(--ink)',
          minHeight: 42,
        }}
      >
        <ArrowDownToLine size={15} aria-hidden="true" />
        {crouching ? 'Stand' : 'Crouch'}
      </button>
    </div>
  );
}
