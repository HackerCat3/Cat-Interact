import { Link } from 'react-router-dom';
import { ArrowLeft, CircleDot, Feather, Heart, Moon, Sparkles, Sun, Sunrise, Volume2, VolumeX, X } from 'lucide-react';
import type { CatRuntimeEntity, SpriteAnimState } from '../../types/cat';

export type RoomAmbiance = 'morning' | 'golden' | 'cozy_night';

interface RoomHUDProps {
  cats: CatRuntimeEntity[];
  crouching: boolean;
  muted: boolean;
  ambiance: RoomAmbiance;
  activeHandToy: 'wand' | 'laser' | null;
  hoverHint: string | null;
  onToggleMute: () => void;
  onCycleAmbiance: () => void;
  onSelectHandToy: (toy: 'wand' | 'laser' | null) => void;
  onTossBall: () => void;
  onSnapCall: () => void;
}

const POSE_LABELS: Record<SpriteAnimState, string> = {
  idle: 'Sitting',
  sit: 'Sitting',
  loaf: 'Loafing',
  walk: 'Walking',
  sleep: 'Napping',
  stretch: 'Stretching',
  hide: 'Peeking',
  hiss: 'Puffed Up',
  pounce: 'Stalking',
  play: 'Batting',
  eat: 'Nibbling',
  belly_up: 'Belly Up',
  knead: 'Kneading',
  dig: 'Digging',
  purr_lean: 'Leaning In',
  groom: 'Grooming',
  cuddle: 'Cuddling',
  jump: 'Leaping',
};

function MiniPixelBar({
  label,
  value,
  maxLabel,
  color,
}: {
  label: string;
  value: number;
  maxLabel?: string;
  color: string;
}) {
  const filledPips = Math.round((Math.max(0, Math.min(100, value)) / 100) * 10);
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '52px 1fr 34px',
        alignItems: 'center',
        gap: '0.32rem',
        fontSize: '0.66rem',
      }}
    >
      <span style={{ fontFamily: 'var(--font-pixel)', color: '#f3e7d5' }}>{label}</span>
      <div
        style={{
          height: 9,
          background: 'rgba(15, 11, 9, 0.72)',
          border: '1.5px solid rgba(255, 240, 220, 0.4)',
          borderRadius: 3,
          padding: 1,
          display: 'flex',
          gap: 1.5,
        }}
      >
        {Array.from({ length: 10 }, (_, idx) => (
          <div
            key={idx}
            style={{
              flex: 1,
              borderRadius: 1,
              background: idx < filledPips ? color : 'transparent',
            }}
          />
        ))}
      </div>
      <span
        style={{
          fontFamily: 'var(--font-mono)',
          color: '#fff6ea',
          textAlign: 'right',
          fontSize: '0.66rem',
        }}
      >
        {maxLabel ?? `${Math.round(value)}`}
      </span>
    </div>
  );
}

function getMoodBadges(cat: CatRuntimeEntity): { icon: string; label: string; warn?: boolean }[] {
  const badges: { icon: string; label: string; warn?: boolean }[] = [];
  if (cat.state === 'STRESSED_DIARRHEA') {
    badges.push({ icon: '💢', label: 'Upset Tummy', warn: true });
  }
  if (cat.state === 'HELD') {
    badges.push({ icon: '🤗', label: 'Held' });
  }
  if (cat.isPurring) {
    badges.push({ icon: '❤️', label: 'Purring' });
  }
  if (cat.state === 'GROOMING_PARTNER') {
    badges.push({ icon: '💞', label: 'Licking Partner' });
  }
  if (cat.state === 'CUDDLING_PARTNER') {
    badges.push({ icon: '💕', label: 'Cuddling' });
  }
  if (cat.state === 'ON_CAT_BED') {
    badges.push({ icon: '🛏️', label: 'In Cat Bed' });
  }
  if (cat.state === 'ON_PERCH') {
    badges.push({
      icon: '🪴',
      label: cat.perchId === 'table_top' ? 'On Table' : cat.perchId === 'cat_tree_cubby' ? 'In Cubby' : 'In Cat Tree',
    });
  }
  if (cat.state === 'JUMPING') {
    badges.push({ icon: '⬆️', label: 'Jumping!' });
  }
  if (cat.state === 'USING_LITTER') {
    badges.push({ icon: '🐾', label: 'Litter Box' });
  }
  if (cat.state === 'MISCHIEF') {
    badges.push({ icon: '😼', label: 'Mischief!', warn: true });
  }
  if (cat.state === 'PLAYING') {
    badges.push({ icon: '✨', label: 'Playful' });
  }
  if (cat.state === 'SLEEPING') {
    badges.push({ icon: '💤', label: 'Sleeping' });
  }
  if (cat.state === 'HIDING') {
    badges.push({ icon: '👀', label: 'Hiding' });
  }
  if (cat.state === 'LEADING') {
    badges.push({ icon: '🎵', label: 'Leading' });
  }
  if (cat.socialBuffActive) {
    badges.push({ icon: '💞', label: 'Bonded +35%' });
  }
  if (cat.jealousyActive) {
    badges.push({ icon: '🎵', label: 'Jealous!', warn: true });
  }
  if (cat.stats.stress > 55) {
    badges.push({ icon: '😰', label: 'Stressed', warn: true });
  }
  if (cat.tailFlickWarning) {
    badges.push({ icon: '〰️', label: 'Tail Flick', warn: true });
  }
  if (cat.brain.isWobblyCH) {
    badges.push({ icon: '🌀', label: 'Wobbly CH' });
  }
  if (cat.brain.isHappyDrooler) {
    badges.push({ icon: '💧', label: 'Happy Drooler' });
  }
  if (cat.brain.isSocialEater) {
    badges.push({ icon: '🍽️', label: 'Social Eater' });
  }
  if (cat.brain.isWindowLover) {
    badges.push({ icon: '☀️', label: 'Window Lover' });
  }
  if (cat.brain.hasAnxietyMeds) {
    badges.push({ icon: '🫶', label: 'Space Care' });
  }
  if (cat.brain.isDeaf) {
    badges.push({ icon: '👀', label: 'Visual Cues' });
  }
  if (cat.brain.isVisuallyImpaired) {
    badges.push({ icon: '🔊', label: 'Voice Cues' });
  }
  if (badges.length === 0) {
    badges.push({ icon: '🐾', label: cat.state === 'WATCHING' ? 'Observing' : cat.state.toLowerCase().replace('_', ' ') });
  }
  return badges.slice(0, 4);
}

export function RoomHUD({
  cats,
  crouching,
  muted,
  ambiance,
  activeHandToy,
  hoverHint,
  onToggleMute,
  onCycleAmbiance,
  onSelectHandToy,
  onTossBall,
  onSnapCall,
}: RoomHUDProps) {
  return (
    <>
      {/* Minimalist Top Bar: Left Cat Status Strip + Right Mute/Exit Only */}
      <div
        style={{
          position: 'fixed',
          top: 10,
          left: 10,
          right: 10,
          zIndex: 25,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '0.6rem',
          flexWrap: 'wrap',
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {cats.map((cat) => {
            const trustTen = (cat.stats.trust / 10).toFixed(1);
            const moods = getMoodBadges(cat);
            return (
              <section
                key={cat.profile.id}
                aria-label={`${cat.profile.name} live status`}
                style={{
                  width: cats.length > 1 ? 186 : 212,
                  padding: '0.45rem 0.6rem',
                  borderRadius: 12,
                  background: 'rgba(28, 21, 18, 0.84)',
                  backdropFilter: 'blur(6px)',
                  border: '2px solid rgba(243, 224, 198, 0.32)',
                  boxShadow: '0 6px 18px rgba(0,0,0,0.32)',
                  color: '#fff',
                  pointerEvents: 'auto',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '0.26rem',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: 3,
                        background: cat.profile.visual_config.primary_hex,
                        border: '1.5px solid #fff',
                        display: 'inline-block',
                      }}
                    />
                    {cat.profile.name}
                  </span>
                  {cats.length > 1 && (
                    <Heart size={12} fill="#e3a82b" color="#e3a82b" aria-hidden="true" />
                  )}
                  <span
                    style={{
                      fontSize: '0.56rem',
                      fontFamily: 'var(--font-pixel)',
                      padding: '0.08rem 0.34rem',
                      borderRadius: 999,
                      background: 'rgba(227, 168, 43, 0.22)',
                      border: '1px solid rgba(227, 168, 43, 0.45)',
                      color: '#ffe299',
                    }}
                  >
                    {POSE_LABELS[cat.animState] ?? cat.animState}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
                  <MiniPixelBar label="TRUST" value={cat.stats.trust} maxLabel={`${trustTen}/10`} color="#e3a82b" />
                  <MiniPixelBar label="HLTH" value={cat.stats.health} color="#58b97c" />
                  <MiniPixelBar label="ENRG" value={cat.stats.energy} color="#5eb6e8" />
                  <MiniPixelBar label="HNGR" value={cat.stats.hunger} color="#e58052" />
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.2rem', marginTop: '0.3rem' }}>
                  {moods.map((m, i) => (
                    <span
                      key={i}
                      style={{
                        fontSize: '0.58rem',
                        fontFamily: 'var(--font-pixel)',
                        padding: '0.1rem 0.34rem',
                        borderRadius: 6,
                        background: m.warn ? 'rgba(209, 69, 53, 0.85)' : 'rgba(255, 244, 228, 0.14)',
                        color: '#fff',
                      }}
                    >
                      {m.icon} {m.label}
                    </span>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        {/* Minimal Right Controls: Mute + Exit + Posture Indicator */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: '0.35rem',
            pointerEvents: 'auto',
          }}
        >
          <div style={{ display: 'flex', gap: '0.35rem' }}>
            <button
              type="button"
              onClick={onCycleAmbiance}
              className="btn btn-sm"
              style={{ padding: '0.3rem 0.6rem', gap: 5 }}
              aria-label="Switch room lighting ambiance"
              title="Switch room lighting: Morning Sun / Golden Hour / Cozy Fairy Lights"
            >
              {ambiance === 'morning' ? (
                <Sun size={14} aria-hidden="true" />
              ) : ambiance === 'golden' ? (
                <Sunrise size={14} aria-hidden="true" />
              ) : (
                <Moon size={14} aria-hidden="true" />
              )}
              <span style={{ fontSize: '0.72rem', fontFamily: 'var(--font-pixel)' }}>
                {ambiance === 'morning' ? 'Day' : ambiance === 'golden' ? 'Golden' : 'Cozy'}
              </span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="btn btn-sm"
              style={{ padding: '0.3rem 0.55rem' }}
              aria-label={muted ? 'Unmute room sounds' : 'Mute room sounds'}
              title={muted ? 'Unmute sounds' : 'Mute sounds'}
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <Link to="/" className="btn btn-primary btn-sm" style={{ padding: '0.3rem 0.7rem' }}>
              <ArrowLeft size={14} aria-hidden="true" />
              Exit
            </Link>
          </div>
          {crouching && (
            <span
              style={{
                padding: '0.2rem 0.55rem',
                borderRadius: 999,
                background: 'rgba(74, 138, 100, 0.92)',
                color: '#fff',
                fontFamily: 'var(--font-pixel)',
                fontSize: '0.62rem',
              }}
            >
              CROUCHING (-50% STARTLE)
            </span>
          )}
        </div>
      </div>

      {/* Cozy Quick-Play & Care Dock (bottom-right, warm Pixilart palette) */}
      <div
        role="toolbar"
        aria-label="Quick play and care actions"
        style={{
          position: 'fixed',
          bottom: 48,
          right: 14,
          zIndex: 24,
          display: 'flex',
          alignItems: 'center',
          gap: '0.36rem',
          padding: '0.35rem 0.45rem',
          borderRadius: 14,
          background: 'rgba(28, 21, 18, 0.86)',
          backdropFilter: 'blur(6px)',
          border: '2px solid rgba(243, 224, 198, 0.34)',
          boxShadow: '0 8px 22px rgba(0,0,0,0.34)',
        }}
      >
        <button
          type="button"
          onClick={() => onSelectHandToy('wand')}
          className="btn btn-sm"
          style={{
            padding: '0.32rem 0.58rem',
            gap: 5,
            background: activeHandToy === 'wand' ? '#e3a82b' : 'rgba(255, 245, 232, 0.12)',
            color: activeHandToy === 'wand' ? '#241a15' : '#fff5e6',
            borderColor: activeHandToy === 'wand' ? '#ffe082' : 'rgba(255, 240, 220, 0.28)',
          }}
          title="Wave Feather Wand"
        >
          <Feather size={13} aria-hidden="true" />
          <span style={{ fontSize: '0.64rem', fontFamily: 'var(--font-pixel)' }}>Wand</span>
        </button>
        <button
          type="button"
          onClick={() => onSelectHandToy('laser')}
          className="btn btn-sm"
          style={{
            padding: '0.32rem 0.58rem',
            gap: 5,
            background: activeHandToy === 'laser' ? '#e05348' : 'rgba(255, 245, 232, 0.12)',
            color: '#fff5e6',
            borderColor: activeHandToy === 'laser' ? '#ff9b93' : 'rgba(255, 240, 220, 0.28)',
          }}
          title="Aim Red Laser Dot"
        >
          <CircleDot size={13} aria-hidden="true" />
          <span style={{ fontSize: '0.64rem', fontFamily: 'var(--font-pixel)' }}>Laser</span>
        </button>
        <button
          type="button"
          onClick={onTossBall}
          className="btn btn-sm"
          style={{
            padding: '0.32rem 0.58rem',
            gap: 5,
            background: 'rgba(255, 245, 232, 0.12)',
            color: '#fff5e6',
            borderColor: 'rgba(255, 240, 220, 0.28)',
          }}
          title="Toss Jingle Ball"
        >
          <Sparkles size={13} aria-hidden="true" />
          <span style={{ fontSize: '0.64rem', fontFamily: 'var(--font-pixel)' }}>Ball</span>
        </button>
        <button
          type="button"
          onClick={onSnapCall}
          className="btn btn-sm"
          style={{
            padding: '0.32rem 0.58rem',
            gap: 5,
            background: 'rgba(88, 185, 124, 0.24)',
            color: '#eafff1',
            borderColor: 'rgba(130, 224, 165, 0.45)',
          }}
          title="Call cats softly (Space)"
        >
          <span style={{ fontSize: '0.64rem', fontFamily: 'var(--font-pixel)' }}>Pspsps</span>
        </button>
        {activeHandToy && (
          <button
            type="button"
            onClick={() => onSelectHandToy(null)}
            className="btn btn-sm"
            style={{
              padding: '0.32rem 0.45rem',
              background: 'rgba(255, 255, 255, 0.14)',
              color: '#ffe299',
              borderColor: 'rgba(255, 226, 153, 0.4)',
            }}
            aria-label="Put away active toy"
            title="Put away toy (Esc)"
          >
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Contextual visual hover hint at bottom-center (tells user what mouse interaction does) */}
      <div
        style={{
          position: 'fixed',
          bottom: 12,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 18,
          padding: '0.38rem 0.8rem',
          borderRadius: 999,
          background: 'rgba(24, 18, 15, 0.76)',
          color: 'rgba(255, 245, 232, 0.92)',
          fontSize: '0.73rem',
          fontFamily: 'var(--font-mono)',
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
          maxWidth: 'calc(100vw - 24px)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {hoverHint ??
          'Click Cupboard or Toy Box to open & drag items · Drag cat to stroke/scratch · Scroll or C to crouch · Space: pspsps'}
      </div>
    </>
  );
}
