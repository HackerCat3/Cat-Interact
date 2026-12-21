import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, RefreshCw, Save, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import type {
  BaseBodyType,
  CatProfile,
  CatSex,
  CatSpecialNeed,
  FoodId,
  PatternType,
  PetZone,
  SpriteAnimState,
  ToyId,
  VisualConfig,
} from '../../types/cat';
import { PERSONALITY_MAP, PERSONALITY_TRAITS, TRAIT_CATEGORIES } from '../../data/personalities';
import { FOOD_CATALOG, TOY_CATALOG } from '../../data/starterCats';
import { ALL_SPECIAL_NEEDS } from '../../data/specialNeeds';
import {
  computeAgeSizeScale,
  getAgeLifeStage,
  inferAdaptiveProfile,
} from '../../engine/catProfileAdapter';
import {
  deleteCat,
  readPhotoFileAsDataUrl,
  upsertManualCat,
  type MeowSyncResult,
} from '../../lib/catStore';
import { CatSpriteCanvas } from '../shared/CatSpriteCanvas';
import { PhotoColorAnalyzer, type AnalyzedPhotoResult } from './PhotoColorAnalyzer';

interface RescueIntakeFormProps {
  cats: CatProfile[];
  onCatalogChanged: () => Promise<void>;
  onForceMeowSync: () => Promise<MeowSyncResult>;
}

const BODY_OPTIONS: { value: BaseBodyType; label: string }[] = [
  { value: 'sleek_shorthair', label: 'Sleek Shorthair' },
  { value: 'athletic_shorthair', label: 'Athletic Shorthair' },
  { value: 'stocky_round_shorthair', label: 'Stocky Round Shorthair' },
  { value: 'petite_longhair', label: 'Petite Longhair' },
  { value: 'large_fluffy_longhair', label: 'Large Fluffy Longhair' },
  { value: 'thin_small', label: 'Thin / Small' },
];

const PATTERN_OPTIONS: { value: PatternType; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'stripes_tabby', label: 'Stripes (Tabby)' },
  { value: 'spots', label: 'Spots' },
  { value: 'blotchy_calico', label: 'Blotchy Calico' },
  { value: 'tuxedo', label: 'Tuxedo' },
  { value: 'bicolor', label: 'Bicolor' },
];

const PET_ZONE_OPTIONS: { value: PetZone; label: string }[] = [
  { value: 'head', label: 'Head' },
  { value: 'chin', label: 'Chin' },
  { value: 'ears', label: 'Ears' },
  { value: 'back', label: 'Back' },
  { value: 'belly', label: 'Belly (Always)' },
  { value: 'belly_high_trust', label: 'Belly (Trust 8+)' },
  { value: 'belly_low_trust', label: 'Belly (Low Trust)' },
  { value: 'paws', label: 'Paws' },
];

const PERSONALITY_PRESETS: { label: string; traits: string[] }[] = [
  {
    label: 'Shy Sweetheart',
    traits: ['shy_gentle', 'slow_to_warm', 'slow_blinker', 'gentle_softie', 'deep_stroke_lover'],
  },
  {
    label: 'Playful Extrovert',
    traits: ['puppy_extrovert', 'vocal_extrovert', 'toy_fanatic', 'snap_responder', 'bold_adventurer'],
  },
  {
    label: 'Cozy Senior',
    traits: ['nap_champion', 'calm_observer', 'deep_stroke_lover', 'calming_purrer', 'kneading_baker'],
  },
  {
    label: 'Sassy Genius',
    traits: ['sassy_fickle', 'puzzle_genius', 'smart_toy_lover', 'abrupt_boundary', 'under_bed_lurker'],
  },
  {
    label: 'Guarded Rescue',
    traits: ['suspicious_skeptic', 'trauma_guarded', 'cheek_rub_melter', 'pickup_hater', 'nervous_tummy'],
  },
];

const DEFAULT_VISUAL: VisualConfig = {
  base_body: 'sleek_shorthair',
  size_scale: computeAgeSizeScale(18, 'sleek_shorthair'),
  pattern_type: 'solid',
  primary_hex: '#3A3A42',
  secondary_hex: '#575762',
  eye_hex: '#E3A82B',
  accent_hex: '#D99B9B',
  pixelated_cutout_url: null,
  use_pixelated_cutout: false,
};

export function RescueIntakeForm({
  cats,
  onCatalogChanged,
  onForceMeowSync,
}: RescueIntakeFormProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const editId = searchParams.get('edit');
  const formHeadingId = useId();
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const editingCat = useMemo(
    () => (editId ? cats.find((c) => c.id === editId) ?? null : null),
    [cats, editId]
  );

  // Form state
  const [name, setName] = useState('');
  const [sex, setSex] = useState<CatSex>('female');
  const [ageMonths, setAgeMonths] = useState(18);
  const [ageInput, setAgeInput] = useState('18');
  const [breed, setBreed] = useState('Domestic Short Hair');
  const [bio, setBio] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);
  const [bondedPartnerId, setBondedPartnerId] = useState<string>('');
  const [bondedRole, setBondedRole] = useState<string>('');

  const [visual, setVisual] = useState<VisualConfig>(DEFAULT_VISUAL);
  const [previewAnim, setPreviewAnim] = useState<SpriteAnimState>('sit');

  const [keyIntelligence, setKeyIntelligence] = useState(6);
  const [keyEnergy, setKeyEnergy] = useState(6);
  const [keyHealth, setKeyHealth] = useState(8);
  const [keyVocal, setKeyVocal] = useState(5);
  const [keyNeediness, setKeyNeediness] = useState(5);
  const [stressGi, setStressGi] = useState(false);
  const [specialNeeds, setSpecialNeeds] = useState<CatSpecialNeed[]>([]);
  const [careNotes, setCareNotes] = useState<string[]>([]);

  const [selectedTraits, setSelectedTraits] = useState<string[]>(['shy_gentle', 'curious_explorer']);
  const [traitSearch, setTraitSearch] = useState('');
  const [traitCategory, setTraitCategory] = useState<string>(TRAIT_CATEGORIES[0]);

  const [favFoods, setFavFoods] = useState<FoodId[]>(['wet_pate']);
  const [favToys, setFavToys] = useState<ToyId[]>(['feather_wand']);
  const [likedZones, setLikedZones] = useState<PetZone[]>(['chin', 'head', 'back']);
  const [dislikedZones, setDislikedZones] = useState<PetZone[]>(['paws']);

  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [syncingMeow, setSyncingMeow] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const lifeStage = getAgeLifeStage(ageMonths);

  const loadedEditIdRef = useRef<string | null>(null);

  const clearFields = () => {
    setName('');
    setSex('female');
    setAgeMonths(18);
    setAgeInput('18');
    setBreed('Domestic Short Hair');
    setBio('');
    setPhotoUrl(null);
    setPendingPhotoFile(null);
    setBondedPartnerId('');
    setBondedRole('');
    setVisual(DEFAULT_VISUAL);
    setKeyIntelligence(6);
    setKeyEnergy(6);
    setKeyHealth(8);
    setKeyVocal(5);
    setKeyNeediness(5);
    setStressGi(false);
    setSpecialNeeds([]);
    setCareNotes([]);
    setSelectedTraits(['shy_gentle', 'curious_explorer']);
    setFavFoods(['wet_pate']);
    setFavToys(['feather_wand']);
    setLikedZones(['chin', 'head', 'back']);
    setDislikedZones(['paws']);
    setNameError(null);
  };

  // Populate form when switching to edit a cat, and reset cleanly when returning from edit -> new mode
  useEffect(() => {
    if (!editingCat) {
      if (loadedEditIdRef.current !== null) {
        loadedEditIdRef.current = null;
        clearFields();
      }
      return;
    }
    if (loadedEditIdRef.current === editingCat.id) return;
    loadedEditIdRef.current = editingCat.id;
    setName(editingCat.name);
    setSex(editingCat.sex);
    setAgeMonths(editingCat.age_months);
    setAgeInput(String(editingCat.age_months));
    setBreed(editingCat.breed_description);
    setBio(editingCat.bio);
    setPhotoUrl(editingCat.photo_url);
    setPendingPhotoFile(null);
    setBondedPartnerId(editingCat.bonded_partner_id ?? '');
    setBondedRole(editingCat.bonded_role ?? '');
    setVisual({ ...editingCat.visual_config });
    setKeyIntelligence(editingCat.key_intelligence);
    setKeyEnergy(editingCat.key_energy);
    setKeyHealth(editingCat.key_health_baseline);
    setKeyVocal(editingCat.key_vocal);
    setKeyNeediness(editingCat.key_neediness);
    setStressGi(editingCat.stress_gi_sensitive);
    setSpecialNeeds([...(editingCat.special_needs ?? [])]);
    setCareNotes([...(editingCat.care_notes ?? [])]);
    setSelectedTraits([...editingCat.personalities]);
    setFavFoods([...editingCat.favorite_foods]);
    setFavToys([...editingCat.favorite_toys]);
    setLikedZones([...editingCat.liked_pet_zones]);
    setDislikedZones([...editingCat.disliked_pet_zones]);
    setNameError(null);
  }, [editingCat]);

  const resetForm = () => {
    loadedEditIdRef.current = null;
    setSearchParams({});
    clearFields();
  };

  const handleAgeInputChange = (raw: string) => {
    setAgeInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      const safeAge = Math.max(1, Math.min(300, parsed));
      setAgeMonths(safeAge);
      // Automatically resize cat sprite based on their real age!
      setVisual((prev) => ({
        ...prev,
        size_scale: computeAgeSizeScale(safeAge, prev.base_body),
      }));
    }
  };

  const handleAgeInputBlur = () => {
    const parsed = parseInt(ageInput, 10);
    const safeAge = Number.isNaN(parsed) ? 1 : Math.max(1, Math.min(300, parsed));
    setAgeMonths(safeAge);
    setAgeInput(String(safeAge));
    setVisual((prev) => ({
      ...prev,
      size_scale: computeAgeSizeScale(safeAge, prev.base_body),
    }));
  };

  const handleBodyChange = (nextBody: BaseBodyType) => {
    setVisual((prev) => ({
      ...prev,
      base_body: nextBody,
      size_scale: computeAgeSizeScale(ageMonths, nextBody),
    }));
  };

  const handleAutoAdaptFromBio = () => {
    const adapted = inferAdaptiveProfile(
      name || 'Rescue Cat',
      bio,
      ageMonths,
      bondedPartnerId ? bondedRole || 'mutual_pair' : null
    );
    setKeyIntelligence(adapted.key_intelligence);
    setKeyEnergy(adapted.key_energy);
    setKeyHealth(adapted.key_health_baseline);
    setKeyVocal(adapted.key_vocal);
    setKeyNeediness(adapted.key_neediness);
    setStressGi(adapted.stress_gi_sensitive);
    setSpecialNeeds(adapted.special_needs);
    setCareNotes(adapted.care_notes ?? []);
    setSelectedTraits(adapted.personalities);
    setFavFoods(adapted.favorite_foods);
    setFavToys(adapted.favorite_toys);
    setLikedZones(adapted.liked_pet_zones);
    setDislikedZones(adapted.disliked_pet_zones);
    setVisual((prev) => ({
      ...prev,
      size_scale: computeAgeSizeScale(ageMonths, prev.base_body),
    }));
    setStatusMessage('Auto-adapted Keys, special needs, favorites, age size & traits from bio!');
  };

  const handlePhotoAnalyzed = (result: AnalyzedPhotoResult, file?: File) => {
    setVisual((prev) => ({
      ...prev,
      primary_hex: result.primary_hex,
      secondary_hex: result.secondary_hex,
      tertiary_hex: result.tertiary_hex,
      eye_hex: result.eye_hex ?? prev.eye_hex,
      pattern_type: result.pattern_type,
      pixelated_cutout_url: result.pixelatedDataUrl,
    }));
    setPhotoUrl(result.previewDataUrl);
    if (file) setPendingPhotoFile(file);
  };

  const toggleItem = <T extends string>(list: T[], item: T, setter: (v: T[]) => void) => {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  const filteredTraits = useMemo(() => {
    const q = traitSearch.trim().toLowerCase();
    return PERSONALITY_TRAITS.filter((t) => {
      if (q) {
        return `${t.label} ${t.description} ${t.category}`.toLowerCase().includes(q);
      }
      return t.category === traitCategory;
    });
  }, [traitSearch, traitCategory]);

  const temperamentSummary = useMemo(() => {
    const list = selectedTraits.map((id) => PERSONALITY_MAP[id]).filter(Boolean);
    if (list.length === 0) {
      return { friendliness: 50, touch: 55, playfulness: 50, cautiousness: 50 };
    }
    const avg = (fn: (t: (typeof list)[number]) => number) =>
      list.reduce((s, t) => s + fn(t), 0) / list.length;
    return {
      friendliness: Math.round(Math.max(5, Math.min(100, (avg((t) => t.approachBias) + 1) * 50))),
      touch: Math.round(Math.max(5, Math.min(100, avg((t) => t.petTolerance) * 52))),
      playfulness: Math.round(Math.max(5, Math.min(100, avg((t) => t.playDrive) * 52))),
      cautiousness: Math.round(Math.max(5, Math.min(100, (avg((t) => t.startleRadius) / 6) * 100))),
    };
  }, [selectedTraits]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Please enter the cat’s name before saving.');
      nameInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);

    try {
      let finalPhotoUrl = photoUrl;
      if (pendingPhotoFile) {
        finalPhotoUrl = await readPhotoFileAsDataUrl(pendingPhotoFile);
      }

      const saved = await upsertManualCat({
        id: editingCat?.id,
        name: trimmed,
        sex,
        age_months: Math.max(1, Number(ageMonths) || 12),
        life_stage: getAgeLifeStage(ageMonths),
        breed_description: breed.trim() || 'Domestic Short Hair',
        bio: bio.trim() || `${trimmed} is ready to meet patient visitors in the interaction room.`,
        photo_url: finalPhotoUrl,
        external_url: editingCat?.external_url ?? null,
        source: editingCat?.source ?? 'manual',
        source_listing_id: editingCat?.source_listing_id ?? null,
        bonded_partner_id: bondedPartnerId || null,
        bonded_role: bondedPartnerId ? bondedRole || 'mutual_pair' : null,
        visual_config: visual,
        key_intelligence: keyIntelligence,
        key_energy: keyEnergy,
        key_health_baseline: keyHealth,
        key_vocal: keyVocal,
        key_neediness: keyNeediness,
        stress_gi_sensitive: stressGi || specialNeeds.includes('gi_sensitive'),
        special_needs: specialNeeds,
        care_notes: careNotes,
        personalities: selectedTraits.length > 0 ? selectedTraits : ['curious_explorer'],
        favorite_foods: favFoods,
        favorite_toys: favToys,
        liked_pet_zones: likedZones,
        disliked_pet_zones: dislikedZones,
        trust_thresholds: editingCat?.trust_thresholds ?? { warm: 50, deep: 80 },
      });

      await onCatalogChanged();
      setStatusMessage(`${saved.cat.name} saved to your shelter roster!`);
      if (!editingCat) {
        resetForm();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
          marginBottom: '1.25rem',
        }}
      >
        <div>
          <h1 id={formHeadingId} style={{ margin: '0 0 0.2rem', fontSize: '1.9rem' }}>
            {editingCat ? `Customize Resident: ${editingCat.name}` : 'Rescue Intake & Exact Cat Pixelator'}
          </h1>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            MEOW Cat Rescue adoptable cats auto-sync automatically. Use this portal to pixelate
            exact cat cutouts, fine-tune age-resized sprites, or add a custom rescue cat.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {editingCat && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm}>
              + Add Custom Cat Instead
            </button>
          )}
          <button
            type="button"
            className="btn btn-sage btn-sm"
            disabled={syncingMeow}
            onClick={async () => {
              setSyncingMeow(true);
              try {
                const res = await onForceMeowSync();
                setStatusMessage(
                  res.newlyAdded.length > 0
                    ? `Synced MEOW Cat Rescue (${res.cats.length} cats) — auto-added: ${res.newlyAdded.map((c) => c.name).join(', ')}!`
                    : `Synced live with MEOW Cat Rescue — ${res.cats.length} adoptable cats up to date!`
                );
              } finally {
                setSyncingMeow(false);
              }
            }}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {syncingMeow ? 'Syncing MEOW...' : 'Sync Live from MEOW Cat Rescue'}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          style={{
            marginBottom: '1.1rem',
            padding: '0.85rem 1rem',
            borderRadius: 12,
            background: '#e5f4ea',
            border: '2px solid var(--accent-sage)',
            color: '#1e4a30',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
            fontWeight: 600,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={18} aria-hidden="true" />
            {statusMessage}
          </span>
          <Link to="/" className="btn btn-sage btn-sm">
            View Adoptable Cats
          </Link>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        aria-labelledby={formHeadingId}
        noValidate
        className="admin-form-grid"
      >
        {/* Left Form Column */}
        <div>
          <fieldset className="form-section">
            <legend>1. Exact Cat-Only AI Pixelator &amp; Coat Visuals</legend>
            <PhotoColorAnalyzer
              key={editingCat?.id ?? 'new'}
              visual={visual}
              onAnalyzed={handlePhotoAnalyzed}
              onPickHex={(target, hex) => setVisual((prev) => ({ ...prev, [target]: hex }))}
              onToggleUseCutout={(useCutout) =>
                setVisual((prev) => ({ ...prev, use_pixelated_cutout: useCutout }))
              }
            />

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '0.85rem',
                marginTop: '1rem',
              }}
            >
              <div className="field">
                <label htmlFor="cat-body">Base Body Shape</label>
                <select
                  id="cat-body"
                  name="base_body"
                  value={visual.base_body}
                  onChange={(e) => handleBodyChange(e.target.value as BaseBodyType)}
                >
                  {BODY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="cat-pattern">Coat Pattern Mask</label>
                <select
                  id="cat-pattern"
                  name="pattern_type"
                  value={visual.pattern_type}
                  onChange={(e) =>
                    setVisual({ ...visual, pattern_type: e.target.value as PatternType })
                  }
                >
                  {PATTERN_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))',
                gap: '0.75rem',
              }}
            >
              {(
                [
                  ['Primary Coat', 'primary_hex'],
                  ['Secondary Pattern', 'secondary_hex'],
                  ['Eye Color', 'eye_hex'],
                  ['Nose / Accent', 'accent_hex'],
                ] as const
              ).map(([label, fieldKey]) => (
                <div key={fieldKey} className="field" style={{ marginBlockEnd: 0 }}>
                  <label htmlFor={`color-${fieldKey}`}>{label}</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      id={`color-${fieldKey}`}
                      type="color"
                      value={visual[fieldKey]}
                      onChange={(e) => setVisual({ ...visual, [fieldKey]: e.target.value })}
                      style={{ width: 44, height: 40, padding: 2, borderRadius: 8, cursor: 'pointer' }}
                    />
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>
                      {visual[fieldKey]}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </fieldset>

          <fieldset className="form-section">
            <legend>2. Identity, Age Auto-Sizing &amp; Rescue Story</legend>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: '0.85rem',
              }}
            >
              <div className="field">
                <label htmlFor="cat-name">
                  Cat Name <span aria-hidden="true">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="cat-name"
                  name="name"
                  type="text"
                  required
                  value={name}
                  aria-invalid={Boolean(nameError)}
                  aria-describedby={nameError ? 'cat-name-err' : undefined}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError && e.target.value.trim()) setNameError(null);
                  }}
                  onBlur={() => {
                    if (!name.trim()) setNameError('Please enter the cat’s name.');
                  }}
                  placeholder="e.g., Clover"
                />
                {nameError && (
                  <span id="cat-name-err" className="field-error">
                    {nameError}
                  </span>
                )}
              </div>

              <div className="field">
                <label htmlFor="cat-sex">Sex</label>
                <select
                  id="cat-sex"
                  name="sex"
                  value={sex}
                  onChange={(e) => setSex(e.target.value as CatSex)}
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="cat-age">
                  Age (months) —{' '}
                  <strong style={{ color: 'var(--accent-terra)' }}>{lifeStage}</strong>
                </label>
                <input
                  id="cat-age"
                  name="age_months"
                  type="number"
                  min={1}
                  max={300}
                  value={ageInput}
                  onChange={(e) => handleAgeInputChange(e.target.value)}
                  onBlur={handleAgeInputBlur}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="cat-breed">Breed / Coat Description</label>
              <input
                id="cat-breed"
                name="breed_description"
                type="text"
                value={breed}
                onChange={(e) => setBreed(e.target.value)}
                placeholder="e.g., Domestic Short Hair · Brown Tabby"
              />
            </div>

            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <label htmlFor="cat-bio" style={{ margin: 0 }}>
                  Rescue Bio &amp; Care Notes
                </label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ minHeight: 30, fontSize: '0.76rem' }}
                  onClick={handleAutoAdaptFromBio}
                >
                  <Wand2 size={13} aria-hidden="true" />
                  Auto-Adapt Needs, Keys &amp; Traits from Bio
                </button>
              </div>
              <textarea
                id="cat-bio"
                name="bio"
                rows={4}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Paste any rescue bio — Cat Interact automatically infers CH wobble, anxiety care, social eating, senior comfort, Keys, and traits!"
              />
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '0.85rem',
              }}
            >
              <div className="field" style={{ marginBlockEnd: 0 }}>
                <label htmlFor="cat-partner">Optional Bonded Partner</label>
                <select
                  id="cat-partner"
                  name="bonded_partner_id"
                  value={bondedPartnerId}
                  onChange={(e) => setBondedPartnerId(e.target.value)}
                >
                  <option value="">Solo Cat (No Bonded Partner)</option>
                  {cats
                    .filter((c) => c.id !== editingCat?.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.breed_description})
                      </option>
                    ))}
                </select>
              </div>

              {bondedPartnerId && (
                <div className="field" style={{ marginBlockEnd: 0 }}>
                  <label htmlFor="cat-bonded-role">Bonded Dynamic Role</label>
                  <select
                    id="cat-bonded-role"
                    name="bonded_role"
                    value={bondedRole}
                    onChange={(e) => setBondedRole(e.target.value)}
                  >
                    <option value="mutual_pair">Mutual Bonded Pair</option>
                    <option value="calm_anchor">Emotional Support Anchor (+35% buffer)</option>
                    <option value="shy_follower">Shy Follower (Mirrors Anchor)</option>
                    <option value="jealous_extrovert">Jealous Extrovert (Barges In)</option>
                  </select>
                </div>
              )}
            </div>
          </fieldset>

          <fieldset className="form-section">
            <legend>3. Adaptive Special Needs, Core Keys &amp; Preferences</legend>
            <div style={{ marginBottom: '0.95rem' }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 6 }}>
                Cat-Specific Needs &amp; Care Adaptations ({specialNeeds.length} active)
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {ALL_SPECIAL_NEEDS.map((need) => {
                  const active = specialNeeds.includes(need.id);
                  return (
                    <button
                      key={need.id}
                      type="button"
                      className={`filter-pill ${active ? 'active' : ''}`}
                      style={{ minHeight: 32, padding: '0.18rem 0.6rem', fontSize: '0.76rem' }}
                      onClick={() => toggleItem(specialNeeds, need.id, setSpecialNeeds)}
                      title={need.label}
                    >
                      {need.emoji} {need.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '0.85rem',
              }}
            >
              {(
                [
                  ['Intelligence', keyIntelligence, setKeyIntelligence],
                  ['Energy', keyEnergy, setKeyEnergy],
                  ['Health Baseline', keyHealth, setKeyHealth],
                  ['Vocalness', keyVocal, setKeyVocal],
                  ['Neediness', keyNeediness, setKeyNeediness],
                ] as const
              ).map(([label, val, setter]) => (
                <div key={label} className="field" style={{ marginBlockEnd: 0 }}>
                  <label htmlFor={`key-${label}`}>
                    {label}: <strong style={{ fontFamily: 'var(--font-mono)' }}>{val}/10</strong>
                  </label>
                  <input
                    id={`key-${label}`}
                    type="range"
                    min={1}
                    max={10}
                    value={val}
                    onChange={(e) => setter(Number(e.target.value))}
                    style={{ accentColor: 'var(--accent-terra)', minHeight: 32 }}
                  />
                </div>
              ))}
            </div>

            <div style={{ marginTop: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input
                id="stress-gi"
                type="checkbox"
                checked={stressGi}
                onChange={(e) => setStressGi(e.target.checked)}
                style={{ width: 20, height: 20, accentColor: 'var(--accent-terra)' }}
              />
              <label htmlFor="stress-gi" style={{ fontWeight: 600 }}>
                Stress-Sensitive Digestion (High stress &gt; 75 triggers litter tray dash)
              </label>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '0.85rem',
                marginTop: '1rem',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 6 }}>
                  Favorite Foods
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {FOOD_CATALOG.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`filter-pill ${favFoods.includes(f.id) ? 'active' : ''}`}
                      style={{ minHeight: 34, padding: '0.2rem 0.6rem', fontSize: '0.78rem' }}
                      onClick={() => toggleItem(favFoods, f.id, setFavFoods)}
                    >
                      {f.shortName}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 6 }}>
                  Favorite Toys
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {TOY_CATALOG.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`filter-pill ${favToys.includes(t.id) ? 'active' : ''}`}
                      style={{ minHeight: 34, padding: '0.2rem 0.6rem', fontSize: '0.78rem' }}
                      onClick={() => toggleItem(favToys, t.id, setFavToys)}
                    >
                      {t.shortName}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '0.85rem',
                marginTop: '0.9rem',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 6 }}>
                  Liked Petting Zones
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {PET_ZONE_OPTIONS.map((z) => (
                    <button
                      key={`like-${z.value}`}
                      type="button"
                      className={`filter-pill ${likedZones.includes(z.value) ? 'active' : ''}`}
                      style={{ minHeight: 32, padding: '0.18rem 0.55rem', fontSize: '0.75rem' }}
                      onClick={() => toggleItem(likedZones, z.value, setLikedZones)}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 6 }}>
                  Disliked Petting Zones
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {PET_ZONE_OPTIONS.map((z) => (
                    <button
                      key={`dislike-${z.value}`}
                      type="button"
                      className={`filter-pill ${dislikedZones.includes(z.value) ? 'active' : ''}`}
                      style={{ minHeight: 32, padding: '0.18rem 0.55rem', fontSize: '0.75rem' }}
                      onClick={() => toggleItem(dislikedZones, z.value, setDislikedZones)}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </fieldset>

          <fieldset className="form-section">
            <legend>4. Personality Builder ({selectedTraits.length} selected)</legend>

            <div style={{ marginBottom: '0.85rem' }}>
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: 'var(--ink-muted)',
                  marginBottom: '0.4rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Sparkles size={13} aria-hidden="true" />
                Start from a preset (optional):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {PERSONALITY_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 34, fontSize: '0.8rem', borderRadius: 999 }}
                    onClick={() => setSelectedTraits([...preset.traits])}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{
                padding: '0.75rem',
                borderRadius: 12,
                background: 'var(--bg-warm)',
                border: '1.5px solid var(--border-soft)',
                marginBottom: '0.85rem',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '0.45rem',
                }}
              >
                <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                  Selected Traits ({selectedTraits.length})
                </span>
                {selectedTraits.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTraits([])}
                    style={{
                      background: 'none',
                      border: 'none',
                      fontSize: '0.78rem',
                      color: 'var(--accent-terra)',
                      fontWeight: 600,
                    }}
                  >
                    Clear all
                  </button>
                )}
              </div>

              {selectedTraits.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                  Pick a preset above or tap traits from any tab below.
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  {selectedTraits.map((tid) => (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => toggleItem(selectedTraits, tid, setSelectedTraits)}
                      aria-label={`Remove ${PERSONALITY_MAP[tid]?.label ?? tid}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '0.24rem 0.58rem',
                        borderRadius: 999,
                        background: 'var(--ink)',
                        color: '#fff',
                        border: 'none',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                      }}
                    >
                      {PERSONALITY_MAP[tid]?.label ?? tid}
                      <X size={12} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
                  gap: '0.5rem',
                  marginTop: '0.7rem',
                  paddingTop: '0.6rem',
                  borderTop: '1px solid var(--border-soft)',
                }}
              >
                {(
                  [
                    ['Friendliness', temperamentSummary.friendliness, '#4a8a64'],
                    ['Touch Comfort', temperamentSummary.touch, '#e3a82b'],
                    ['Playfulness', temperamentSummary.playfulness, '#4a8ec2'],
                    ['Cautiousness', temperamentSummary.cautiousness, '#d96b43'],
                  ] as const
                ).map(([lbl, pct, col]) => (
                  <div key={lbl} style={{ fontSize: '0.73rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                      <span>{lbl}</span>
                      <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{pct}%</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: '#e2d5c3', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: col }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.65rem' }}>
              {TRAIT_CATEGORIES.map((cat) => {
                const countInCat = selectedTraits.filter((id) => PERSONALITY_MAP[id]?.category === cat).length;
                const active = !traitSearch.trim() && traitCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setTraitSearch('');
                      setTraitCategory(cat);
                    }}
                    className={`filter-pill ${active ? 'active' : ''}`}
                    style={{ minHeight: 34, padding: '0.22rem 0.7rem', fontSize: '0.8rem' }}
                  >
                    {cat.split(' & ')[0]}
                    {countInCat > 0 ? ` (${countInCat})` : ''}
                  </button>
                );
              })}
            </div>

            <div style={{ marginBottom: '0.7rem' }}>
              <input
                type="search"
                value={traitSearch}
                onChange={(e) => setTraitSearch(e.target.value)}
                placeholder="Search all 52 traits (e.g. shy, zoomie, headbutt, belly)..."
                aria-label="Search all 52 personality traits"
                style={{
                  width: '100%',
                  minHeight: 40,
                  padding: '0.45rem 0.75rem',
                  borderRadius: 10,
                  border: '2px solid var(--border-strong)',
                  background: '#fff',
                }}
              />
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                gap: '0.45rem',
              }}
            >
              {filteredTraits.map((trait) => {
                const active = selectedTraits.includes(trait.id);
                return (
                  <button
                    key={trait.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleItem(selectedTraits, trait.id, setSelectedTraits)}
                    style={{
                      textAlign: 'left',
                      padding: '0.55rem 0.7rem',
                      borderRadius: 10,
                      border: active ? '2px solid var(--accent-terra)' : '1.5px solid var(--border-soft)',
                      background: active ? '#fff1e6' : '#fff',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: '0.85rem' }}>{trait.label}</span>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          color: active ? 'var(--accent-terra)' : 'var(--ink-muted)',
                        }}
                      >
                        {active ? '✓ Added' : '+ Add'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                      {trait.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>

        {/* Right Sticky Live Age-Scaled Sprite Preview & Roster Manager */}
        <div style={{ position: 'sticky', top: 82, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="card-panel" style={{ textAlign: 'center' }}>
            <div
              style={{
                fontFamily: 'var(--font-pixel)',
                fontSize: '0.72rem',
                color: 'var(--ink-muted)',
                marginBottom: '0.6rem',
              }}
            >
              LIVE AGE-RESIZED SPRITE ({lifeStage.toUpperCase()})
            </div>
            <div
              style={{
                background: 'linear-gradient(180deg, #f9f0e1 0%, #f1e1c8 66%, #d4b58f 66%, #c6a078 100%)',
                border: '2px solid var(--ink)',
                borderRadius: 14,
                padding: '1rem',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <CatSpriteCanvas
                visual={visual}
                animState={previewAnim}
                size={120}
                label="Live age-resized cat sprite preview"
              />
            </div>

            {!visual.use_pixelated_cutout && (
              <div style={{ display: 'flex', justifyContent: 'center', gap: 5, flexWrap: 'wrap', marginTop: '0.75rem' }}>
                {(
                  ['sit', 'loaf', 'walk', 'pounce', 'play', 'stretch', 'eat', 'sleep', 'belly_up', 'knead', 'purr_lean', 'hiss'] as const
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setPreviewAnim(st)}
                    className={`filter-pill ${previewAnim === st ? 'active' : ''}`}
                    style={{ minHeight: 30, padding: '0.15rem 0.55rem', fontSize: '0.74rem' }}
                  >
                    {st.replace('_', ' ')}
                  </button>
                ))}
              </div>
            )}

            <div className="field" style={{ marginTop: '0.85rem', marginBlockEnd: 0, textAlign: 'left' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <label htmlFor="cat-scale" style={{ margin: 0 }}>
                  Age Size Scale: <strong>{visual.size_scale.toFixed(2)}×</strong>
                </label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ minHeight: 26, fontSize: '0.7rem', padding: '0.1rem 0.45rem' }}
                  onClick={() =>
                    setVisual((prev) => ({
                      ...prev,
                      size_scale: computeAgeSizeScale(ageMonths, prev.base_body),
                    }))
                  }
                >
                  Auto ({lifeStage})
                </button>
              </div>
              <input
                id="cat-scale"
                type="range"
                min={0.54}
                max={1.16}
                step={0.02}
                value={visual.size_scale}
                onChange={(e) =>
                  setVisual({ ...visual, size_scale: Number(e.target.value) })
                }
                style={{ accentColor: 'var(--accent-terra)' }}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{ width: '100%', marginTop: '1rem', minHeight: 52, fontSize: '1.04rem' }}
            >
              <Save size={18} aria-hidden="true" />
              {submitting
                ? 'Saving...'
                : editingCat
                  ? 'Save Changes'
                  : 'Add Cat to Shelter'}
            </button>
          </div>

          <div className="card-panel">
            <h2 style={{ margin: '0 0 0.65rem', fontSize: '1rem' }}>
              MEOW Cat Rescue Roster ({cats.length})
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', maxHeight: 340, overflowY: 'auto' }}>
              {cats.map((c) => (
                <div
                  key={c.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    padding: '0.4rem 0.55rem',
                    borderRadius: 10,
                    background: c.id === editingCat?.id ? '#fde8d6' : 'var(--bg-warm)',
                    border: '1px solid var(--border-soft)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CatSpriteCanvas
                      visual={c.visual_config}
                      animState="sit"
                      size={52}
                      animate={false}
                      preserveStageHeight={false}
                    />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{c.name}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                        {c.life_stage ?? getAgeLifeStage(c.age_months)} · {c.visual_config.size_scale.toFixed(2)}× · {c.personalities.length} traits
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ minHeight: 32, padding: '0.15rem 0.55rem', fontSize: '0.76rem' }}
                      onClick={() => navigate(`/admin?edit=${c.id}`)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ minHeight: 32, padding: '0.15rem 0.45rem', color: '#b42318' }}
                      aria-label={`Remove ${c.name}`}
                      onClick={async () => {
                        await deleteCat(c.id);
                        await onCatalogChanged();
                        if (editingCat?.id === c.id) resetForm();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
