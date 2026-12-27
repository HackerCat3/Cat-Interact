import { Link } from 'react-router-dom';
import { DoorOpen, Eye, Heart } from 'lucide-react';
import type { CatProfile, EyeExpression, SpriteAnimState } from '../../types/cat';
import { PERSONALITY_MAP } from '../../data/personalities';
import { SPECIAL_NEED_META } from '../../data/specialNeeds';
import { getAgeLifeStage } from '../../engine/catProfileAdapter';
import { getProxiedPhotoUrl } from '../../lib/catStore';
import { CatSpriteCanvas } from '../shared/CatSpriteCanvas';

interface CageCardProps {
  primaryCat: CatProfile;
  partnerCat?: CatProfile | null;
  cageNumber: number;
  showShelterBadge?: boolean;
  onQuickView: (cat: CatProfile) => void;
}

function pickCageIdlePresentation(cat: CatProfile): {
  anim: SpriteAnimState;
  eye: EyeExpression;
  emote: string;
} {
  const traits = new Set(cat.personalities);
  const needs = new Set(cat.special_needs ?? []);
  if (needs.has('wobbly_ch')) {
    return { anim: 'play', eye: 'half_closed_happy', emote: '🌀' };
  }
  if (traits.has('ultra_lazy') || traits.has('nap_champion') || needs.has('senior_gentle')) {
    return { anim: 'loaf', eye: 'half_closed_happy', emote: '💤' };
  }
  if (traits.has('skittish_hider') || traits.has('under_bed_lurker')) {
    return { anim: 'hide', eye: 'normal', emote: '👀' };
  }
  if (traits.has('slow_blinker')) {
    return { anim: 'sit', eye: 'half_closed_happy', emote: '💛' };
  }
  if (traits.has('vocal_extrovert') || traits.has('trill_leader')) {
    return { anim: 'sit', eye: 'normal', emote: '🎵' };
  }
  return { anim: 'sit', eye: 'normal', emote: '🐾' };
}

export function formatAgeMonths(months: number): string {
  if (months < 12) return `${months} mo`;
  const yrs = Math.floor(months / 12);
  const rem = months % 12;
  return rem === 0 ? `${yrs} yr${yrs > 1 ? 's' : ''}` : `${yrs} yr ${rem} mo`;
}

export function CageCard({
  primaryCat,
  partnerCat,
  cageNumber,
  showShelterBadge = false,
  onQuickView,
}: CageCardProps) {
  const isPair = Boolean(partnerCat);
  const p1 = pickCageIdlePresentation(primaryCat);
  const p2 = partnerCat ? pickCageIdlePresentation(partnerCat) : null;

  const stage1 = primaryCat.life_stage ?? getAgeLifeStage(primaryCat.age_months);
  const displayTraits = primaryCat.personalities.slice(0, 2);
  const partnerTraits = partnerCat
    ? partnerCat.personalities.filter((t) => !displayTraits.includes(t)).slice(0, 1)
    : [];

  // Surface the most interesting specific needs cleanly
  const highlightedNeeds = Array.from(
    new Set([...(primaryCat.special_needs ?? []), ...(partnerCat?.special_needs ?? [])])
  )
    .filter((n) => n !== 'needs_cat_friend' && n !== 'solo_only')
    .slice(0, 3);

  const thumbUrl = getProxiedPhotoUrl(primaryCat.photo_url);
  const partnerThumbUrl = partnerCat ? getProxiedPhotoUrl(partnerCat.photo_url) : undefined;
  const hasRealPhotos = Boolean(thumbUrl || partnerThumbUrl);

  return (
    <article className={`cage-card ${isPair ? 'double-cage' : ''}`}>
      <div className="cage-header">
        <span className="cage-number">
          {isPair
            ? `DOUBLE SUITE #${String(cageNumber).padStart(2, '0')}`
            : `SUITE #${String(cageNumber).padStart(2, '0')}`}
        </span>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {isPair && (
            <span className="bonded-badge">
              <Heart size={11} fill="currentColor" aria-hidden="true" />
              BONDED PAIR
            </span>
          )}
          <span className="cage-meta">
            {stage1} · {formatAgeMonths(primaryCat.age_months)}
          </span>
        </div>
      </div>

      <div className={`cage-stage ${hasRealPhotos ? 'has-real-photo' : ''}`}>
        {hasRealPhotos && (
          <div className={`cage-photo-panel ${thumbUrl && partnerThumbUrl ? 'pair-photos' : ''}`}>
            {thumbUrl && (
              <button
                type="button"
                className="cage-photo-btn"
                onClick={() => onQuickView(primaryCat)}
                aria-label={`View real photo and quick profile of ${primaryCat.name}`}
              >
                <img
                  src={thumbUrl}
                  alt={`${primaryCat.shelter_name ?? 'Shelter'} photo of ${primaryCat.name}`}
                  loading="lazy"
                  className="cage-real-photo"
                  onError={(e) => {
                    if (primaryCat.photo_url && e.currentTarget.src !== primaryCat.photo_url) {
                      e.currentTarget.src = primaryCat.photo_url;
                    } else {
                      e.currentTarget.style.display = 'none';
                    }
                  }}
                />
                <span className="cage-photo-badge">
                  {partnerThumbUrl ? primaryCat.name : 'REAL PHOTO'}
                </span>
              </button>
            )}
            {partnerCat && partnerThumbUrl && (
              <button
                type="button"
                className="cage-photo-btn"
                onClick={() => onQuickView(partnerCat)}
                aria-label={`View real photo and quick profile of ${partnerCat.name}`}
              >
                <img
                  src={partnerThumbUrl}
                  alt={`${partnerCat.shelter_name ?? 'Shelter'} photo of ${partnerCat.name}`}
                  loading="lazy"
                  className="cage-real-photo"
                  onError={(e) => {
                    if (partnerCat.photo_url && e.currentTarget.src !== partnerCat.photo_url) {
                      e.currentTarget.src = partnerCat.photo_url;
                    } else {
                      e.currentTarget.style.display = 'none';
                    }
                  }}
                />
                <span className="cage-photo-badge">{partnerCat.name}</span>
              </button>
            )}
          </div>
        )}

        <div className="cage-sprite-zone">
          <div className="cage-bars" aria-hidden="true" />
          <div className="cage-bed-decor" aria-hidden="true" />

          <div className="cage-sprite-slot">
            <span className="cage-emote" aria-hidden="true">
              {p1.emote}
            </span>
            <CatSpriteCanvas
              visual={primaryCat.visual_config}
              animState={p1.anim}
              eyeExpression={p1.eye}
              size={hasRealPhotos ? 104 : 120}
              fps={p1.anim === 'play' ? 4 : 2.5}
              label={`${primaryCat.name} age-resized pixel cat`}
            />
            {isPair && (
              <span
                style={{
                  fontFamily: 'var(--font-pixel)',
                  fontSize: '0.64rem',
                  background: 'rgba(255,253,249,0.92)',
                  padding: '0.08rem 0.4rem',
                  borderRadius: 6,
                  border: '1.5px solid var(--ink)',
                }}
              >
                {primaryCat.name}
              </span>
            )}
          </div>

          {partnerCat && p2 && (
            <div className="cage-sprite-slot">
              <span className="cage-emote" aria-hidden="true">
                {p2.emote}
              </span>
              <CatSpriteCanvas
                visual={partnerCat.visual_config}
                animState={p2.anim}
                eyeExpression={p2.eye}
                size={hasRealPhotos ? 104 : 120}
                flipX
                fps={p2.anim === 'play' ? 4 : 2.4}
                label={`${partnerCat.name} age-resized pixel cat`}
              />
              <span
                style={{
                  fontFamily: 'var(--font-pixel)',
                  fontSize: '0.64rem',
                  background: 'rgba(255,253,249,0.92)',
                  padding: '0.08rem 0.4rem',
                  borderRadius: 6,
                  border: '1.5px solid var(--ink)',
                }}
              >
                {partnerCat.name}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="cage-body">
        <div className="cage-title-row">
          <h2 className="cage-name">
            {isPair && partnerCat ? `${primaryCat.name} & ${partnerCat.name}` : primaryCat.name}
          </h2>
          <span className="cage-meta">{primaryCat.breed_description}</span>
        </div>

        {showShelterBadge && primaryCat.shelter_name && (
          <div>
            <span className="shelter-origin-badge">{primaryCat.shelter_name}</span>
          </div>
        )}

        <p
          style={{
            margin: 0,
            fontSize: '0.88rem',
            color: 'var(--ink-muted)',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {primaryCat.bio}
        </p>

        <div className="trait-chip-row">
          {highlightedNeeds.map((nid) => {
            const meta = SPECIAL_NEED_META[nid];
            return (
              <span
                key={nid}
                className={`trait-chip ${meta.tone === 'care' ? 'gi-warn' : ''}`}
                title={meta.label}
              >
                {meta.emoji} {meta.short}
              </span>
            );
          })}
          {displayTraits.map((tid) => (
            <span key={tid} className="trait-chip">
              {PERSONALITY_MAP[tid]?.label ?? tid}
            </span>
          ))}
          {partnerTraits.map((tid) => (
            <span key={`p-${tid}`} className="trait-chip">
              {PERSONALITY_MAP[tid]?.label ?? tid}
            </span>
          ))}
        </div>

        <div className="cage-actions">
          <Link to={`/room/${primaryCat.id}`} className="btn btn-primary btn-sm" style={{ flex: 1 }}>
            <DoorOpen size={15} aria-hidden="true" />
            Enter Room
          </Link>
          <Link to={`/cat/${primaryCat.id}`} className="btn btn-sm">
            Profile
          </Link>
          {partnerCat && (
            <Link to={`/cat/${partnerCat.id}`} className="btn btn-sm">
              {partnerCat.name}
            </Link>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onQuickView(primaryCat)}
            aria-label={`Quick view ${primaryCat.name}`}
          >
            <Eye size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}
