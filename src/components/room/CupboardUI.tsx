import { X } from 'lucide-react';
import type { FoodId } from '../../types/cat';
import { FOOD_CATALOG } from '../../data/starterCats';

interface CupboardUIProps {
  open: boolean;
  selectedFood: FoodId | null;
  onSelectFood: (id: FoodId) => void;
  onPourInBowl: (id: FoodId) => void;
  onClose: () => void;
}

export function CupboardUI({
  open,
  selectedFood,
  onSelectFood,
  onPourInBowl,
  onClose,
}: CupboardUIProps) {
  if (!open) return null;

  return (
    <aside
      aria-label="Food Cupboard"
      style={{
        position: 'fixed',
        left: 14,
        top: 162,
        maxHeight: 'calc(100dvh - 300px)',
        overflowY: 'auto',
        zIndex: 30,
        width: 'min(310px, calc(100vw - 28px))',
        background: '#f7ead7',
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
          <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Food Cupboard</h2>
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
            Hold a treat to hand-feed, or pour into the floor bowl.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onClose}
          aria-label="Close food cupboard"
        >
          <X size={16} />
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
        {FOOD_CATALOG.map((food) => {
          const isHeld = selectedFood === food.id;
          return (
            <div
              key={food.id}
              style={{
                padding: '0.6rem 0.7rem',
                borderRadius: 12,
                background: isHeld ? '#fff4e0' : '#fffdf9',
                border: isHeld ? '2.5px solid var(--accent-terra)' : '2px solid var(--border-strong)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    background: food.color,
                    border: '2px solid var(--ink)',
                    boxShadow: `inset 0 4px 0 ${food.accentColor}`,
                    flexShrink: 0,
                  }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{food.name}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                    {food.description}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${isHeld ? 'btn-primary' : ''}`}
                  style={{ flex: 1, minHeight: 34 }}
                  onClick={() => {
                    onSelectFood(food.id);
                    onClose();
                  }}
                >
                  {isHeld ? 'Holding Treat' : 'Hold to Hand-Feed'}
                </button>
                <button
                  type="button"
                  className="btn btn-sage btn-sm"
                  style={{ minHeight: 34 }}
                  onClick={() => {
                    onPourInBowl(food.id);
                    onClose();
                  }}
                >
                  Fill Bowl
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
