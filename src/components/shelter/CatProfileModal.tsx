import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { DoorOpen, ExternalLink, Heart, X } from 'lucide-react';
import type { CatProfile } from '../../types/cat';
import { PERSONALITY_MAP } from '../../data/personalities';
import { SPECIAL_NEED_META } from '../../data/specialNeeds';
import { getAgeLifeStage } from '../../engine/catProfileAdapter';
import { getProxiedPhotoUrl } from '../../lib/catStore';
import { CatSpriteCanvas } from '../shared/CatSpriteCanvas';
import { formatAgeMonths } from './CageCard';

interface CatProfileModalProps {
  cat: CatProfile | null;
  partner: CatProfile | null;
  onClose: () => void;
}

export function CatProfileModal({ cat, partner, onClose }: CatProfileModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (cat) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [cat]);

  // Mandatory Safari light-dismiss fallback per Modern Web Guidance
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => onClose();
    dialog.addEventListener('close', handleClose);

    const handleBackdropClick = (event: MouseEvent) => {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };
    dialog.addEventListener('click', handleBackdropClick);

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('click', handleBackdropClick);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      className="cat-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {cat && (
        <div className="dialog-inner">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '1rem',
              marginBottom: '1rem',
            }}
          >
            <div>
              <h2 id={titleId} style={{ margin: 0, fontSize: '1.5rem' }}>
                {cat.name}
              </h2>
              <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
                {cat.breed_description} · {cat.sex} · {formatAgeMonths(cat.age_months)} (
                {cat.life_stage ?? getAgeLifeStage(cat.age_months)})
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close cat quick preview"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          {(() => {
            const realPhotoUrl = getProxiedPhotoUrl(cat.photo_url);
            return (
              <div className="modal-hero-grid">
                {realPhotoUrl ? (
                  <div className="modal-real-photo-box">
                    <img
                      src={realPhotoUrl}
                      alt={`${cat.shelter_name ?? 'Shelter'} photo of ${cat.name}`}
                      onError={(e) => {
                        if (cat.photo_url && e.currentTarget.src !== cat.photo_url) {
                          e.currentTarget.src = cat.photo_url;
                        }
                      }}
                    />
                    <span className="portrait-label">REAL SHELTER PHOTO</span>
                  </div>
                ) : null}
                <div
                  style={{
                    background: 'var(--bg-warm)',
                    border: '2px solid var(--border-strong)',
                    borderRadius: 14,
                    padding: '0.6rem',
                    display: 'grid',
                    placeItems: 'center',
                    minHeight: 140,
                    gridColumn: realPhotoUrl ? undefined : '1 / -1',
                  }}
                >
                  <CatSpriteCanvas
                    visual={cat.visual_config}
                    animState="sit"
                    size={112}
                    label={`${cat.name} age-resized sprite`}
                  />
                </div>
              </div>
            );
          })()}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '1rem' }}>
            <p
              style={{
                margin: 0,
                fontSize: '0.92rem',
                display: '-webkit-box',
                WebkitLineClamp: 5,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {cat.bio}
            </p>
            {partner && (
              <div className="bonded-badge" style={{ alignSelf: 'flex-start' }}>
                <Heart size={12} fill="currentColor" aria-hidden="true" />
                Bonded with {partner.name} (joins room together!)
              </div>
            )}
            <div className="trait-chip-row">
              {(cat.special_needs ?? []).slice(0, 3).map((nid) => {
                const meta = SPECIAL_NEED_META[nid];
                return (
                  <span
                    key={nid}
                    className={`trait-chip ${meta.tone === 'care' ? 'gi-warn' : ''}`}
                  >
                    {meta.emoji} {meta.short}
                  </span>
                );
              })}
              {cat.personalities.slice(0, 4).map((tid) => (
                <span key={tid} className="trait-chip">
                  {PERSONALITY_MAP[tid]?.label ?? tid}
                </span>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {cat.external_url && (
              <a
                href={cat.external_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-ghost"
              >
                <ExternalLink size={16} aria-hidden="true" />
                {cat.shelter_name ? `${cat.shelter_name} Listing` : 'Shelter Listing'}
              </a>
            )}
            <Link
              to={`/cat/${cat.id}`}
              className="btn"
              onClick={() => dialogRef.current?.close()}
            >
              Full Profile
            </Link>
            <Link
              to={`/room/${cat.id}`}
              className="btn btn-primary"
              onClick={() => dialogRef.current?.close()}
            >
              <DoorOpen size={17} aria-hidden="true" />
              Enter Room to Interact
            </Link>
          </div>
        </div>
      )}
    </dialog>
  );
}
