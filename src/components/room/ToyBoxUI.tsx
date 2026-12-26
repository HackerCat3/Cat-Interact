import { X } from 'lucide-react';
import type { ToyId } from '../../types/cat';
import { TOY_CATALOG } from '../../data/starterCats';

interface ToyBoxUIProps {
  open: boolean;
  selectedToy: ToyId | null;
  onUseToy: (id: ToyId) => void;
  onClose: () => void;
}

export function ToyBoxUI({ open, selectedToy, onUseToy, onClose }: ToyBoxUIProps) {
  if (!open) return null;

  return (
    <aside
      aria-label="Toy Box"
      style={{
        position: 'fixed',
        right: 14,
        top: 112,
        maxHeight: 'calc(100dvh - 210px)',
        overflowY: 'auto',
        zIndex: 30,
        width: 'min(310px, calc(100vw - 28px))',
        background: '#eef7fc',
        border: '3px solid var(--ink)',
        borderRadius: 16,
        padding: '0.85rem',
        boxShadow: '0 16px 40px rgba(0,0,0,0.45)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '0.65rem',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Toy Box</h2>
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
            Wave the wand, roll the ball, or place the leaf puzzle on the floor.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onClose}
          aria-label="Close toy box"
        >
          <X size={16} />
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
        {TOY_CATALOG.map((toy) => {
          const active = selectedToy === toy.id;
          const cta =
            toy.kind === 'wand'
              ? active
                ? 'Equipped Wand'
                : 'Equip & Wave Wand'
              : toy.kind === 'ball'
                ? 'Roll Across Floor'
                : 'Place Puzzle on Floor';
          return (
            <div
              key={toy.id}
              style={{
                padding: '0.65rem 0.75rem',
                borderRadius: 12,
                background: active ? '#fff8e6' : '#fffdf9',
                border: active ? '2.5px solid var(--accent-terra)' : '2px solid var(--border-strong)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: toy.kind === 'ball' ? '50%' : 6,
                    background: toy.color,
                    border: '2px solid var(--ink)',
                    boxShadow: `inset 0 4px 0 ${toy.accentColor}`,
                    flexShrink: 0,
                  }}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{toy.name}</div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                    {toy.description}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={`btn btn-sm ${active ? 'btn-primary' : 'btn-sage'}`}
                style={{ minHeight: 36 }}
                onClick={() => {
                  onUseToy(toy.id);
                  onClose();
                }}
              >
                {cta}
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
