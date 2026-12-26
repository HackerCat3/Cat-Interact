import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  DoorOpen,
  Edit3,
  Eraser,
  ExternalLink,
  Heart,
  Paintbrush,
  RotateCcw,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Wand2,
} from 'lucide-react';
import type { CatProfile, SpriteAnimState } from '../../types/cat';
import { PERSONALITY_MAP } from '../../data/personalities';
import { FOOD_CATALOG, TOY_CATALOG } from '../../data/starterCats';
import { SPECIAL_NEED_META } from '../../data/specialNeeds';
import { getAgeLifeStage } from '../../engine/catProfileAdapter';
import {
  applyMaskBrushStroke,
  extractFastPhotoColors,
  getContainedImageNormPoint,
  prepareCatPhotoSession,
  renderPixelatedCatFromSession,
  resetSessionMask,
  type OutlineStyle,
  type PixelatedCatResult,
  type PreparedCatSession,
} from '../../engine/catPixelator';
import {
  getPixelatorPhotoUrls,
  getProxiedPhotoUrl,
  saveCatVisualOverride,
} from '../../lib/catStore';
import { CatSpriteCanvas } from '../shared/CatSpriteCanvas';
import { formatAgeMonths } from './CageCard';

interface CatProfilePageProps {
  cats: CatProfile[];
  onCatsUpdated?: (nextCats: CatProfile[]) => void;
}

function PixelKeyBar({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'sage' | 'gold' | 'terra' | 'sky' | 'berry';
}) {
  return (
    <div className="pixel-bar-row">
      <span style={{ fontWeight: 600 }}>{label}</span>
      <div className="pixel-bar-track" role="img" aria-label={`${label}: ${value} out of 10`}>
        {Array.from({ length: 10 }, (_, idx) => (
          <div
            key={idx}
            className={`pixel-bar-pip ${idx < value ? `filled ${tone}` : ''}`}
          />
        ))}
      </div>
      <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, textAlign: 'right' }}>
        {value}/10
      </span>
    </div>
  );
}

const PREVIEW_STATES: { state: SpriteAnimState; label: string }[] = [
  { state: 'sit', label: 'Sit' },
  { state: 'loaf', label: 'Loaf' },
  { state: 'walk', label: 'Walk' },
  { state: 'pounce', label: 'Stalk' },
  { state: 'play', label: 'Play' },
  { state: 'stretch', label: 'Stretch' },
  { state: 'eat', label: 'Eat' },
  { state: 'sleep', label: 'Sleep' },
  { state: 'belly_up', label: 'Belly Up' },
  { state: 'knead', label: 'Knead' },
  { state: 'purr_lean', label: 'Purr' },
  { state: 'groom', label: 'Groom' },
  { state: 'cuddle', label: 'Cuddle' },
  { state: 'dig', label: 'Dig' },
  { state: 'hide', label: 'Hide' },
  { state: 'hiss', label: 'Spicy' },
];

export function CatProfilePage({ cats, onCatsUpdated }: CatProfilePageProps) {
  const { id } = useParams<{ id: string }>();
  const [previewAnim, setPreviewAnim] = useState<SpriteAnimState>('sit');
  const [pixelating, setPixelating] = useState(false);
  const [pixelStage, setPixelStage] = useState<string | null>(null);
  const [pixelResult, setPixelResult] = useState<PixelatedCatResult | null>(null);
  const [pixelError, setPixelError] = useState<string | null>(null);
  const [pixelGrid, setPixelGrid] = useState<32 | 48 | 64>(48);
  const [pixelColors, setPixelColors] = useState<0 | 12 | 16 | 24>(16);
  const [pixelOutline, setPixelOutline] = useState<OutlineStyle>('tinted');
  const [brushMode, setBrushMode] = useState<'none' | 'keep' | 'erase'>('none');
  const sessionRef = useRef<PreparedCatSession | null>(null);
  const brushingRef = useRef(false);
  const activeCatIdRef = useRef<string | undefined>(id);

  // Reset per-cat pixelator & animation state whenever navigating to a different cat!
  useEffect(() => {
    activeCatIdRef.current = id;
    sessionRef.current = null;
    brushingRef.current = false;
    setPixelResult(null);
    setPixelError(null);
    setPixelStage(null);
    setPixelating(false);
    setBrushMode('none');
    setPreviewAnim('sit');
  }, [id]);

  const cat = cats.find((c) => c.id === id) ?? null;
  const partner =
    cat?.bonded_partner_id ? cats.find((c) => c.id === cat.bonded_partner_id) ?? null : null;

  // Immediately match coat colors & pattern from the cat's real photo if not yet photo-matched
  useEffect(() => {
    if (
      !cat ||
      !cat.photo_url ||
      cat.visual_config.photo_matched ||
      cat.visual_config.use_pixelated_cutout ||
      (cat.source !== 'shelter_sync' && cat.visual_config.primary_hex !== '#3D3B40')
    ) {
      return;
    }
    let cancelled = false;
    const run = async () => {
      const urls = getPixelatorPhotoUrls(cat.photo_url);
      for (const url of urls) {
        if (cancelled) return;
        try {
          const extracted = await extractFastPhotoColors(url);
          if (cancelled) return;
          const updated = saveCatVisualOverride(cat.id, {
            primary_hex: extracted.primary_hex,
            secondary_hex: extracted.secondary_hex,
            tertiary_hex: extracted.tertiary_hex,
            eye_hex: extracted.eye_hex ?? cat.visual_config.eye_hex,
            pattern_type: extracted.pattern_type,
            photo_matched: true,
          });
          onCatsUpdated?.(updated);
          break;
        } catch {
          // Try next URL
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [cat, onCatsUpdated]);

  if (!cat) {
    return (
      <div className="card-panel" style={{ textAlign: 'center', padding: '2.5rem' }}>
        <h1>Cat not found</h1>
        <p style={{ color: 'var(--ink-muted)' }}>
          This shelter resident may have recently found their forever home!
        </p>
        <Link to="/" className="btn btn-primary">
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Adoptable Cats
        </Link>
      </div>
    );
  }

  const foodNames = cat.favorite_foods.map(
    (fid) => FOOD_CATALOG.find((f) => f.id === fid)?.name ?? fid
  );
  const toyNames = cat.favorite_toys.map(
    (tid) => TOY_CATALOG.find((t) => t.id === tid)?.name ?? tid
  );
  const lifeStage = cat.life_stage ?? getAgeLifeStage(cat.age_months);
  const proxiedPhoto = getProxiedPhotoUrl(cat.photo_url);
  const shelterLabel = cat.shelter_name ?? 'MEOW Cat Rescue';

  const rerenderProfilePixel = (overrides?: {
    grid?: 32 | 48 | 64;
    colors?: 0 | 12 | 16 | 24;
    outline?: OutlineStyle;
  }) => {
    const s = sessionRef.current;
    if (!s) return;
    const res = renderPixelatedCatFromSession(s, {
      gridSize: overrides?.grid ?? pixelGrid,
      paletteColors: overrides?.colors ?? pixelColors,
      outlineStyle: overrides?.outline ?? pixelOutline,
    });
    setPixelResult(res);
  };

  const handleRunExactPixelator = async () => {
    if (!proxiedPhoto) return;
    const targetCatId = cat.id;
    setPixelating(true);
    setPixelError(null);
    setPixelStage('Loading high-res shelter photo...');
    try {
      const candidateUrls = getPixelatorPhotoUrls(cat.photo_url);

      let session: PreparedCatSession | null = null;
      let lastErr: unknown = null;
      for (const candidateUrl of candidateUrls) {
        try {
          session = await prepareCatPhotoSession(candidateUrl, {
            preferNeuralAI: true,
            highPrecisionAI: true,
            singleSubjectOnly: true,
            onProgress: (st) => {
              if (activeCatIdRef.current === targetCatId) setPixelStage(st);
            },
          });
          break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!session) {
        throw lastErr ?? new Error('Could not load photo pixels');
      }
      if (activeCatIdRef.current !== targetCatId) return;
      sessionRef.current = session;
      const res = renderPixelatedCatFromSession(session, {
        gridSize: pixelGrid,
        paletteColors: pixelColors,
        outlineStyle: pixelOutline,
      });
      setPixelResult(res);
    } catch {
      if (activeCatIdRef.current === targetCatId) {
        setPixelError('Could not load photo pixels right now. Try uploading the photo in Rescue Intake.');
      }
    } finally {
      if (activeCatIdRef.current === targetCatId) {
        setPixelating(false);
        setPixelStage(null);
      }
    }
  };

  const paintProfileMask = (e: React.PointerEvent<HTMLImageElement>) => {
    const s = sessionRef.current;
    if (!s || brushMode === 'none') return;
    const pt = getContainedImageNormPoint(e.clientX, e.clientY, e.currentTarget);
    if (!pt) return;
    applyMaskBrushStroke(s, pt.nx, pt.ny, 0.055, brushMode === 'keep');
    rerenderProfilePixel();
  };

  const applyExactPixelSprite = (useCutout: boolean) => {
    if (!pixelResult) return;
    const updated = saveCatVisualOverride(cat.id, {
      primary_hex: pixelResult.primary_hex,
      secondary_hex: pixelResult.secondary_hex,
      tertiary_hex: pixelResult.tertiary_hex,
      eye_hex: pixelResult.eye_hex ?? cat.visual_config.eye_hex,
      pattern_type: pixelResult.pattern_type,
      pixelated_cutout_url: pixelResult.pixelatedDataUrl,
      use_pixelated_cutout: useCutout,
    });
    onCatsUpdated?.(updated);
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          marginBottom: '1.1rem',
          flexWrap: 'wrap',
        }}
      >
        <Link to="/" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Shelter Grid
        </Link>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {cat.external_url && (
            <a
              href={cat.external_url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sage btn-sm"
            >
              <ExternalLink size={15} aria-hidden="true" />
              Adopt on {shelterLabel}
            </a>
          )}
          <Link to={`/admin?edit=${cat.id}`} className="btn btn-sm">
            <Edit3 size={15} aria-hidden="true" />
            Customize in Intake
          </Link>
        </div>
      </div>

      <div className="profile-grid">
        {/* Left Column: Real MEOW Photo + Age-Resized Pixel Sprite + Exact Cat-Only Pixelator */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="card-panel">
            <div className="photo-sprite-pair">
              <div className="portrait-box">
                {proxiedPhoto ? (
                  <img
                    src={proxiedPhoto}
                    alt={`${shelterLabel} photograph of ${cat.name}`}
                    onError={(e) => {
                      if (cat.photo_url && e.currentTarget.src !== cat.photo_url) {
                        e.currentTarget.src = cat.photo_url;
                      }
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      background: `radial-gradient(circle at 50% 40%, ${cat.visual_config.secondary_hex}33, ${cat.visual_config.primary_hex}44)`,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0.75rem',
                      textAlign: 'center',
                    }}
                  >
                    <CatSpriteCanvas
                      visual={cat.visual_config}
                      animState="sit"
                      size={90}
                      animate={false}
                      label={`${cat.name} rescue card illustration`}
                    />
                  </div>
                )}
                <span className="portrait-label">SHELTER PHOTO</span>
              </div>

              <div className="portrait-box" style={{ background: '#f5ead6' }}>
                <CatSpriteCanvas
                  visual={cat.visual_config}
                  animState={previewAnim}
                  size={120}
                  fps={previewAnim === 'play' || previewAnim === 'walk' ? 4 : 2.5}
                  label={`${cat.name} age-resized pixel sprite`}
                />
                <span className="portrait-label">
                  {cat.visual_config.use_pixelated_cutout
                    ? 'EXACT PIXEL CAT'
                    : `AGE SCALE ${cat.visual_config.size_scale.toFixed(2)}×`}
                </span>
              </div>
            </div>

            {/* 1-Click Exact Cat-Only Neural Pixelator right on every MEOW Cat Rescue photo! */}
            {proxiedPhoto && (
              <div
                style={{
                  marginTop: '0.85rem',
                  padding: '0.7rem',
                  borderRadius: 12,
                  background: 'var(--bg-warm)',
                  border: '1.5px dashed var(--border-strong)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    Exact Cat-Only AI Pixelator
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleRunExactPixelator()}
                    disabled={pixelating}
                    style={{ minHeight: 32, fontSize: '0.76rem' }}
                  >
                    <Wand2 size={14} aria-hidden="true" />
                    {pixelating ? pixelStage ?? 'Isolating Cat...' : 'Pixelate Real Photo'}
                  </button>
                </div>

                {pixelError && (
                  <div style={{ fontSize: '0.76rem', color: '#b42318', marginTop: 6 }}>
                    {pixelError}
                  </div>
                )}

                {pixelResult && (
                  <div style={{ marginTop: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      {([32, 48, 64] as const).map((g) => (
                        <button
                          key={g}
                          type="button"
                          className={`filter-pill ${pixelGrid === g ? 'active' : ''}`}
                          style={{ minHeight: 24, padding: '0.05rem 0.42rem', fontSize: '0.7rem' }}
                          onClick={() => {
                            setPixelGrid(g);
                            rerenderProfilePixel({ grid: g });
                          }}
                        >
                          {g}px
                        </button>
                      ))}
                      {([12, 16, 24, 0] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`filter-pill ${pixelColors === c ? 'active' : ''}`}
                          style={{ minHeight: 24, padding: '0.05rem 0.42rem', fontSize: '0.7rem' }}
                          onClick={() => {
                            setPixelColors(c);
                            rerenderProfilePixel({ colors: c });
                          }}
                        >
                          {c === 0 ? 'Exact' : `${c}c`}
                        </button>
                      ))}
                      {(
                        [
                          ['tinted', 'Tinted'],
                          ['ink', 'Ink'],
                          ['none', 'No Rim'],
                        ] as const
                      ).map(([o, lbl]) => (
                        <button
                          key={o}
                          type="button"
                          className={`filter-pill ${pixelOutline === o ? 'active' : ''}`}
                          style={{ minHeight: 24, padding: '0.05rem 0.42rem', fontSize: '0.7rem' }}
                          onClick={() => {
                            setPixelOutline(o);
                            rerenderProfilePixel({ outline: o });
                          }}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button
                        type="button"
                        className={`filter-pill ${brushMode === 'keep' ? 'active' : ''}`}
                        style={{ minHeight: 24, padding: '0.05rem 0.45rem', fontSize: '0.7rem', gap: 3 }}
                        onClick={() => setBrushMode((m) => (m === 'keep' ? 'none' : 'keep'))}
                      >
                        <Paintbrush size={11} aria-hidden="true" /> Keep Cat
                      </button>
                      <button
                        type="button"
                        className={`filter-pill ${brushMode === 'erase' ? 'active' : ''}`}
                        style={{ minHeight: 24, padding: '0.05rem 0.45rem', fontSize: '0.7rem', gap: 3 }}
                        onClick={() => setBrushMode((m) => (m === 'erase' ? 'none' : 'erase'))}
                      >
                        <Eraser size={11} aria-hidden="true" /> Erase BG
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ minHeight: 24, padding: '0.05rem 0.4rem', fontSize: '0.68rem' }}
                        onClick={() => {
                          const s = sessionRef.current;
                          if (s) {
                            resetSessionMask(s);
                            rerenderProfilePixel();
                          }
                        }}
                      >
                        <RotateCcw size={11} aria-hidden="true" /> Reset
                      </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                      <img
                        src={pixelResult.cutoutDataUrl}
                        alt={`Isolated exact cat cutout of ${cat.name}`}
                        draggable={false}
                        onPointerDown={(e) => {
                          if (brushMode === 'none') return;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          brushingRef.current = true;
                          paintProfileMask(e);
                        }}
                        onPointerMove={(e) => {
                          if (brushingRef.current) paintProfileMask(e);
                        }}
                        onPointerUp={() => {
                          brushingRef.current = false;
                        }}
                        style={{
                          width: 96,
                          height: 96,
                          objectFit: 'contain',
                          borderRadius: 10,
                          border:
                            brushMode === 'erase'
                              ? '2px solid #c2362b'
                              : '2px solid var(--accent-sage)',
                          background: '#e5e0d8',
                          cursor: brushMode === 'none' ? 'default' : 'cell',
                          touchAction: 'none',
                        }}
                      />
                      <img
                        src={pixelResult.pixelatedDataUrl}
                        alt={`Exact cat-only ${pixelResult.gridSize}x${pixelResult.gridSize} pixel sprite of ${cat.name}`}
                        style={{
                          width: 96,
                          height: 96,
                          objectFit: 'contain',
                          imageRendering: 'pixelated',
                          borderRadius: 10,
                          border: '2px solid var(--accent-terra)',
                          background:
                            'repeating-conic-gradient(#efe7da 0% 25%, #fffdf9 0% 50%) 50% / 12px 12px',
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 130, display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                          {pixelResult.modelUsed === 'isnet_fp16' ? 'Precision AI (FP16)' : 'AI cutout'} ·{' '}
                          {Math.round(pixelResult.backgroundRemovedRatio * 100)}% BG stripped
                          {pixelResult.eye_hex ? ` · Eyes ${pixelResult.eye_hex}` : ''}
                        </div>
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            style={{ minHeight: 30, fontSize: '0.74rem' }}
                            onClick={() => applyExactPixelSprite(true)}
                          >
                            <Check size={13} aria-hidden="true" />
                            Use Exact Cutout
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ minHeight: 30, fontSize: '0.74rem' }}
                            onClick={() => applyExactPixelSprite(false)}
                          >
                            Coat Colors Only
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {cat.visual_config.use_pixelated_cutout && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ marginTop: 6, minHeight: 28, fontSize: '0.74rem' }}
                    onClick={() => {
                      const updated = saveCatVisualOverride(cat.id, {
                        use_pixelated_cutout: false,
                      });
                      onCatsUpdated?.(updated);
                    }}
                  >
                    Switch back to Animated 30×30 Pixilart Sprite
                  </button>
                )}
              </div>
            )}

            {!cat.visual_config.use_pixelated_cutout && (
              <div style={{ marginTop: '0.85rem' }}>
                <div
                  style={{
                    fontSize: '0.75rem',
                    fontFamily: 'var(--font-pixel)',
                    color: 'var(--ink-muted)',
                    marginBottom: '0.45rem',
                  }}
                >
                  SPRITE ANIMATION PREVIEW
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  {PREVIEW_STATES.map(({ state, label }) => (
                    <button
                      key={state}
                      type="button"
                      onClick={() => setPreviewAnim(state)}
                      className={`filter-pill ${previewAnim === state ? 'active' : ''}`}
                      style={{ minHeight: 32, padding: '0.2rem 0.6rem', fontSize: '0.78rem' }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Color Swatches */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.65rem',
                marginTop: '0.9rem',
                paddingTop: '0.8rem',
                borderTop: '1.5px solid var(--border-soft)',
                flexWrap: 'wrap',
              }}
            >
              {(
                [
                  ['Coat', cat.visual_config.primary_hex],
                  ['Pattern', cat.visual_config.secondary_hex],
                  ['Eyes', cat.visual_config.eye_hex],
                  ['Accent', cat.visual_config.accent_hex],
                ] as const
              ).map(([label, hex]) => (
                <div
                  key={label}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem' }}
                >
                  <span
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: 4,
                      background: hex,
                      border: '1.5px solid var(--ink)',
                      display: 'inline-block',
                    }}
                  />
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Primary Interaction CTA */}
          <Link
            to={`/room/${cat.id}`}
            className="btn btn-primary"
            style={{ width: '100%', minHeight: 54, fontSize: '1.08rem' }}
          >
            <DoorOpen size={20} aria-hidden="true" />
            Enter Room to Interact
          </Link>

          {partner && (
            <div className="card-panel" style={{ background: '#fff7e8' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                <CatSpriteCanvas
                  visual={partner.visual_config}
                  animState="sit"
                  size={60}
                  label={`${partner.name} sprite`}
                />
                <div style={{ flex: 1 }}>
                  <div className="bonded-badge" style={{ marginBottom: '0.3rem' }}>
                    <Heart size={11} fill="currentColor" aria-hidden="true" />
                    BONDED PARTNER
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{partner.name}</div>
                  <div style={{ fontSize: '0.83rem', color: 'var(--ink-muted)' }}>
                    Automatically joins the interaction room to groom &amp; cuddle with {cat.name}!
                  </div>
                </div>
                <Link to={`/cat/${partner.id}`} className="btn btn-sm">
                  View
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Vital Stats, Adaptive Needs, Core Keys, Traits, Bio, Preferences */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
          <div className="card-panel">
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '1rem',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h1 style={{ margin: '0 0 0.2rem', fontSize: '2rem', lineHeight: 1.1 }}>
                  {cat.name}
                </h1>
                <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.98rem' }}>
                  {cat.breed_description} · {cat.sex.toUpperCase()} · {formatAgeMonths(cat.age_months)} ({lifeStage})
                </p>
              </div>
              <span
                className="trait-chip"
                style={{ fontFamily: 'var(--font-pixel)', fontSize: '0.72rem', padding: '0.3rem 0.65rem' }}
              >
                Age Size: {cat.visual_config.size_scale.toFixed(2)}×
              </span>
            </div>

            <p style={{ margin: '1rem 0 0', fontSize: '0.98rem', lineHeight: 1.65, whiteSpace: 'pre-line' }}>
              {cat.bio}
            </p>
          </div>

          {((cat.special_needs && cat.special_needs.length > 0) ||
            (cat.care_notes && cat.care_notes.length > 0)) && (
            <div className="card-panel" style={{ background: '#fffaf0' }}>
              <h2 style={{ margin: '0 0 0.65rem', fontSize: '1.12rem' }}>
                Adaptive Care &amp; Specific Needs
              </h2>
              {cat.special_needs && cat.special_needs.length > 0 && (
                <div className="trait-chip-row" style={{ marginBottom: cat.care_notes?.length ? '0.7rem' : 0 }}>
                  {cat.special_needs.map((nid) => {
                    const meta = SPECIAL_NEED_META[nid];
                    return (
                      <span
                        key={nid}
                        className={`trait-chip ${meta.tone === 'care' ? 'gi-warn' : ''}`}
                      >
                        {meta.emoji} {meta.label}
                      </span>
                    );
                  })}
                </div>
              )}
              {cat.care_notes && cat.care_notes.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.88rem', lineHeight: 1.55 }}>
                  {cat.care_notes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="card-panel">
            <h2 style={{ margin: '0 0 0.85rem', fontSize: '1.15rem' }}>
              Adapted Core Keys (1–10 Scale)
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <PixelKeyBar label="Intelligence" value={cat.key_intelligence} tone="sky" />
              <PixelKeyBar label="Energy" value={cat.key_energy} tone="gold" />
              <PixelKeyBar label="Health Base" value={cat.key_health_baseline} tone="sage" />
              <PixelKeyBar label="Vocal" value={cat.key_vocal} tone="terra" />
              <PixelKeyBar label="Neediness" value={cat.key_neediness} tone="berry" />
            </div>
          </div>

          <div className="card-panel">
            <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.15rem' }}>
              Adapted Personality Stack ({cat.personalities.length} traits)
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.6rem' }}>
              {cat.personalities.map((tid) => {
                const trait = PERSONALITY_MAP[tid];
                return (
                  <div
                    key={tid}
                    style={{
                      padding: '0.65rem 0.75rem',
                      borderRadius: 10,
                      background: 'var(--bg-warm)',
                      border: '1.5px solid var(--border-soft)',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                      {trait?.label ?? tid}
                    </div>
                    {trait && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                        {trait.description}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
              gap: '1rem',
            }}
          >
            <div className="card-panel">
              <h3 style={{ margin: '0 0 0.6rem', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Sparkles size={16} aria-hidden="true" />
                Favorites
              </h3>
              <div style={{ fontSize: '0.88rem', marginBottom: '0.5rem' }}>
                <strong>Foods:</strong> {foodNames.length ? foodNames.join(', ') : 'Any shelter meal'}
              </div>
              <div style={{ fontSize: '0.88rem' }}>
                <strong>Toys:</strong> {toyNames.length ? toyNames.join(', ') : 'Relaxed play'}
              </div>
            </div>

            <div className="card-panel">
              <h3 style={{ margin: '0 0 0.6rem', fontSize: '1rem' }}>Petting Boundaries</h3>
              <div
                style={{
                  fontSize: '0.86rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  color: 'var(--accent-sage)',
                  marginBottom: '0.45rem',
                }}
              >
                <ThumbsUp size={15} aria-hidden="true" />
                <span>
                  Likes:{' '}
                  {cat.liked_pet_zones.length
                    ? cat.liked_pet_zones.map((z) => z.replaceAll('_', ' ')).join(', ')
                    : 'Gentle chin & cheek rubs'}
                </span>
              </div>
              <div
                style={{
                  fontSize: '0.86rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  color: '#b42318',
                }}
              >
                <ThumbsDown size={15} aria-hidden="true" />
                <span>
                  Avoid:{' '}
                  {cat.disliked_pet_zones.length
                    ? cat.disliked_pet_zones.map((z) => z.replaceAll('_', ' ')).join(', ')
                    : 'No strict no-touch zones'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
