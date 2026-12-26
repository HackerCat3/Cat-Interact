import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  ExternalLink,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { CatProfile, NearbySearchResult, ShelterConfig } from '../../types/cat';
import { ALL_SHELTERS_ID } from '../../data/shelters';
import { PERSONALITY_MAP } from '../../data/personalities';
import { SPECIAL_NEED_META } from '../../data/specialNeeds';
import { formatDriveTime } from '../../lib/locationService';
import { AddShelterModal } from './AddShelterModal';
import { CageCard } from './CageCard';
import { CatProfileModal } from './CatProfileModal';
import { NearbySheltersPanel } from './NearbySheltersPanel';

type FilterMode = 'all' | 'bonded' | 'kittens' | 'special_needs' | 'shy_calm' | 'high_energy';

interface DigitalShelterGridProps {
  cats: CatProfile[];
  loading: boolean;
  shelters: ShelterConfig[];
  selectedShelterId: string;
  activeShelter: ShelterConfig | null;
  onSelectShelter: (shelterId: string) => void;
  onAddCustomShelter: (
    displayIdOrUrl: string
  ) => Promise<{ shelter: ShelterConfig; catCount: number }>;
  onRemoveCustomShelter: (shelterId: string) => void;
  autoSyncEnabled: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  syncMode?: 'live' | 'snapshot';
  syncedAt?: string;
  syncing?: boolean;
  onForceSync?: () => void;
  nearbyResult: NearbySearchResult | null;
  locating: boolean;
  locationProgress: string;
  locationError: string | null;
  onLocateMe: () => void;
  onLocateByIp: () => void;
  onSearchLocation: (query: string) => void;
  onClearLocation: () => void;
}

interface CageEntry {
  primary: CatProfile;
  partner: CatProfile | null;
}

function isShyOrCalm(cat: CatProfile): boolean {
  if (cat.key_energy <= 5) return true;
  const shyIds = [
    'shy_gentle',
    'slow_to_warm',
    'skittish_hider',
    'suspicious_skeptic',
    'trauma_guarded',
    'ultra_lazy',
    'quiet_shadow',
    'calm_observer',
  ];
  return cat.personalities.some((p) => shyIds.includes(p));
}

function isHighEnergy(cat: CatProfile): boolean {
  if (cat.key_energy >= 7) return true;
  const energyIds = ['toy_fanatic', 'puppy_extrovert', 'zoomie_sprinter', 'vocal_extrovert'];
  return cat.personalities.some((p) => energyIds.includes(p));
}

function isKitten(cat: CatProfile): boolean {
  return cat.age_months <= 9;
}

function hasSpecialCare(cat: CatProfile): boolean {
  const careSet = new Set([
    'wobbly_ch',
    'anxiety_meds',
    'happy_drooler',
    'social_eater',
    'senior_gentle',
    'gi_sensitive',
    'deaf',
    'visually_impaired',
    'hoarding_survivor',
  ]);
  return (cat.special_needs ?? []).some((n) => careSet.has(n));
}

export function DigitalShelterGrid({
  cats,
  loading,
  shelters,
  selectedShelterId,
  activeShelter,
  onSelectShelter,
  onAddCustomShelter,
  onRemoveCustomShelter,
  autoSyncEnabled,
  onToggleAutoSync,
  syncMode = 'live',
  syncedAt,
  syncing = false,
  onForceSync,
  nearbyResult,
  locating,
  locationProgress,
  locationError,
  onLocateMe,
  onLocateByIp,
  onSearchLocation,
  onClearLocation,
}: DigitalShelterGridProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [quickCatId, setQuickCatId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const shelterSelectId = useId();

  const isAllShelters = selectedShelterId === ALL_SHELTERS_ID;
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const quickCat = quickCatId ? catMap.get(quickCatId) ?? null : null;

  const cages = useMemo<CageEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const visited = new Set<string>();
    const entries: CageEntry[] = [];

    for (const cat of cats) {
      if (visited.has(cat.id)) continue;
      const partner = cat.bonded_partner_id ? catMap.get(cat.bonded_partner_id) ?? null : null;
      visited.add(cat.id);
      if (partner) visited.add(partner.id);

      const group = partner ? [cat, partner] : [cat];

      if (filter === 'bonded' && !partner) continue;
      if (filter === 'kittens' && !group.some(isKitten)) continue;
      if (filter === 'special_needs' && !group.some(hasSpecialCare)) continue;
      if (filter === 'shy_calm' && !group.some(isShyOrCalm)) continue;
      if (filter === 'high_energy' && !group.some(isHighEnergy)) continue;

      if (q) {
        const hay = group
          .map((c) => {
            const traitLabels = c.personalities
              .map((tid) => PERSONALITY_MAP[tid]?.label ?? tid)
              .join(' ');
            const needLabels = (c.special_needs ?? [])
              .map((nid) => SPECIAL_NEED_META[nid]?.label ?? nid)
              .join(' ');
            return `${c.name} ${c.breed_description} ${c.bio} ${c.life_stage ?? ''} ${c.shelter_name ?? ''} ${traitLabels} ${needLabels}`.toLowerCase();
          })
          .join(' ');
        if (!hay.includes(q)) continue;
      }

      entries.push({ primary: cat, partner });
    }

    return entries;
  }, [cats, catMap, filter, query]);

  const quickPartner =
    quickCat?.bonded_partner_id ? catMap.get(quickCat.bonded_partner_id) ?? null : null;

  const formattedSync = syncedAt
    ? new Date(syncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;

  const heroEyebrow = isAllShelters
    ? nearbyResult
      ? `ALL SHELTERS WITHIN 1 HOUR OF ${nearbyResult.location.label.toUpperCase()} · ${shelters.length} RESCUES`
      : `ALL CONNECTED SHELTERS · ${shelters.length} RESCUES`
    : `${(activeShelter?.name ?? 'Cat Shelter').toUpperCase()} · ${(activeShelter?.location ?? '').toUpperCase()}${
        activeShelter?.driveMinutes !== undefined
          ? ` · ${formatDriveTime(activeShelter.driveMinutes).toUpperCase()} DRIVE`
          : ''
      }`;

  const heroTitle = isAllShelters
    ? 'Meet Adoptable Cats Across All Shelters'
    : `Meet ${activeShelter?.name ?? 'Our Shelter'}’s Adoptable Cats`;

  const heroDescription = isAllShelters
    ? `Automatically synced across ${shelters.length} real cat shelters. Switch between any shelter above or browse everyone together—every cat is age-resized, paired with their bonded companion, and adapted to their unique personality and care needs.`
    : activeShelter?.description
      ? `${activeShelter.description} Automatically synced with real adoptable residents—age-resized, paired with bonded companions, and adapted to their unique medical, dietary, and personality needs.`
      : 'Automatically synced with real adoptable residents—resized for their real age, paired with their bonded partner, and adapted to their unique medical, dietary, and personality needs.';

  const shelterWebsiteUrl = isAllShelters
    ? 'https://www.petfinder.com/search/cats-for-adoption/'
    : activeShelter?.websiteUrl ?? 'https://www.petfinder.com/search/cats-for-adoption/';

  const shelterWebsiteLabel = isAllShelters
    ? 'Browse Petfinder'
    : `${activeShelter?.shortName ?? 'Shelter'} Website`;

  const quickPillShelters = useMemo(() => {
    if (!nearbyResult || shelters.length <= 12) return shelters;
    const withCats = shelters.filter((s) => (s.adoptableCatCount ?? 0) > 0);
    const base = (withCats.length > 0 ? withCats : shelters).slice(0, 10);
    if (
      selectedShelterId !== ALL_SHELTERS_ID &&
      !base.some((s) => s.id === selectedShelterId)
    ) {
      const active = shelters.find((s) => s.id === selectedShelterId);
      if (active) return [active, ...base];
    }
    return base;
  }, [nearbyResult, shelters, selectedShelterId]);

  return (
    <div>
      {/* 1-Hour Location & All Nearby Shelters Directory */}
      <NearbySheltersPanel
        nearbyResult={nearbyResult}
        selectedShelterId={selectedShelterId}
        locating={locating}
        progressText={locationProgress}
        locationError={locationError}
        onLocateMe={onLocateMe}
        onLocateByIp={onLocateByIp}
        onSearchLocation={onSearchLocation}
        onClearLocation={onClearLocation}
        onSelectShelter={(sid) => {
          setFilter('all');
          setQuery('');
          onSelectShelter(sid);
        }}
      />

      {/* Multi-Shelter Switcher & Auto-Sync Control Bar */}
      <section className="shelter-switcher-bar" aria-label="Choose cat shelter and auto-sync controls">
        <div className="shelter-switcher-top">
          <div className="shelter-select-group">
            <label htmlFor={shelterSelectId} className="shelter-select-label">
              <Building2 size={15} aria-hidden="true" />
              SHELTER
            </label>
            <select
              id={shelterSelectId}
              name="shelter"
              className="brand-select"
              value={selectedShelterId}
              onChange={(e) => {
                setFilter('all');
                setQuery('');
                onSelectShelter(e.target.value);
              }}
            >
              <option value={ALL_SHELTERS_ID}>
                {nearbyResult
                  ? `All Shelters Within 1 Hr (${shelters.length} rescues)`
                  : `All Shelters (${shelters.length} rescues)`}
              </option>
              {shelters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.location}
                  {s.driveMinutes !== undefined ? ` (${formatDriveTime(s.driveMinutes)})` : ''}
                  {s.adoptableCatCount !== undefined ? ` · ${s.adoptableCatCount} cats` : ''}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setAddModalOpen(true)}
            >
              <Plus size={15} aria-hidden="true" />
              Add Any Shelter
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`autosync-toggle ${autoSyncEnabled ? 'on' : ''}`}
              aria-pressed={autoSyncEnabled}
              onClick={() => onToggleAutoSync(!autoSyncEnabled)}
              title="Automatically checks for newly arrived and adopted cats every 5 minutes and when returning to this tab"
            >
              <Radio size={14} aria-hidden="true" />
              {autoSyncEnabled ? 'Auto-Sync: ON (5m)' : 'Auto-Sync: OFF'}
            </button>
          </div>
        </div>

        <div className="shelter-pills-row" role="group" aria-label="Quick shelter selector">
          <button
            type="button"
            className={`filter-pill ${isAllShelters ? 'active' : ''}`}
            aria-pressed={isAllShelters}
            onClick={() => {
              setFilter('all');
              setQuery('');
              onSelectShelter(ALL_SHELTERS_ID);
            }}
          >
            {nearbyResult ? `All Nearby (${shelters.length})` : 'All Shelters'}
          </button>
          {quickPillShelters.map((s) => {
            const active = selectedShelterId === s.id;
            return (
              <span key={s.id} className="shelter-pill-wrap">
                <button
                  type="button"
                  className={`filter-pill ${active ? 'active' : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    setFilter('all');
                    setQuery('');
                    onSelectShelter(s.id);
                  }}
                >
                  {s.shortName}
                  {s.driveMinutes !== undefined ? ` · ${formatDriveTime(s.driveMinutes)}` : ''}
                </button>
                {s.isCustom && (
                  <button
                    type="button"
                    className="shelter-pill-remove"
                    aria-label={`Remove custom shelter ${s.name}`}
                    onClick={() => onRemoveCustomShelter(s.id)}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      </section>

      <section className="shelter-hero" aria-label="Selected cat shelter overview">
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem 0.75rem',
              fontSize: '0.74rem',
              fontFamily: 'var(--font-pixel)',
              color: 'var(--accent-sage)',
              marginBottom: '0.35rem',
              flexWrap: 'wrap',
            }}
          >
            <span>{heroEyebrow}</span>
            {formattedSync && (
              <span style={{ color: 'var(--ink-muted)' }}>
                {syncMode === 'live' ? `Live synced ${formattedSync}` : `Synced ${formattedSync}`}
                {autoSyncEnabled ? ' · Auto-sync active' : ''}
              </span>
            )}
          </div>
          <h1>{heroTitle}</h1>
          <p>{heroDescription}</p>
        </div>
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {onForceSync && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onForceSync}
              disabled={syncing}
            >
              <RefreshCw
                size={15}
                aria-hidden="true"
                style={{ animation: syncing ? 'spin 0.9s linear infinite' : undefined }}
              />
              {syncing ? 'Syncing...' : 'Sync Now'}
            </button>
          )}
          <a
            href={shelterWebsiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
          >
            <ExternalLink size={15} aria-hidden="true" />
            {shelterWebsiteLabel}
          </a>
          <Link to="/admin" className="btn btn-sage btn-sm">
            <Plus size={16} aria-hidden="true" />
            Pixelate / Add Cat
          </Link>
        </div>
      </section>

      <search className="shelter-filter-bar" aria-label="Filter adoptable cats">
        <div className="filter-pills" role="group" aria-label="Shelter category filters">
          {(
            [
              ['all', `All Cats (${cats.length})`],
              ['bonded', 'Bonded Pairs'],
              ['kittens', 'Kittens'],
              ['special_needs', 'Adaptive Care'],
              ['shy_calm', 'Shy / Calm'],
              ['high_energy', 'High Energy'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`filter-pill ${filter === id ? 'active' : ''}`}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="search-box">
          <label htmlFor="shelter-search" className="visually-hidden">
            Search adoptable cats by name, breed, special need, shelter, or personality
          </label>
          <Search size={17} className="search-box-icon" aria-hidden="true" />
          <input
            id="shelter-search"
            type="search"
            placeholder="Search name, breed, trait, shelter..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </div>
      </search>

      {loading ? (
        <div className="card-panel" style={{ textAlign: 'center', padding: '2.5rem' }}>
          <p style={{ margin: 0, fontFamily: 'var(--font-pixel)' }}>
            Syncing live cat shelter suites...
          </p>
        </div>
      ) : cages.length === 0 ? (
        <div className="card-panel" style={{ textAlign: 'center', padding: '2.5rem' }}>
          <Sparkles size={28} style={{ color: 'var(--accent-gold)', marginBottom: '0.5rem' }} />
          <h2 style={{ margin: '0 0 0.4rem' }}>No cats match that filter</h2>
          <p style={{ margin: '0 0 1rem', color: 'var(--ink-muted)' }}>
            Try clearing your search, switching back to All Cats, or choosing another shelter above.
          </p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setFilter('all');
              setQuery('');
            }}
          >
            Show All Cats
          </button>
        </div>
      ) : (
        <section className="shelter-grid" aria-label="Adoptable cat suites">
          {cages.map((entry, idx) => (
            <CageCard
              key={entry.primary.id}
              primaryCat={entry.primary}
              partnerCat={entry.partner}
              cageNumber={idx + 1}
              showShelterBadge={isAllShelters}
              onQuickView={(c) => setQuickCatId(c.id)}
            />
          ))}
        </section>
      )}

      <CatProfileModal
        cat={quickCat}
        partner={quickPartner}
        onClose={() => setQuickCatId(null)}
      />

      <AddShelterModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onAddShelter={onAddCustomShelter}
      />
    </div>
  );
}
