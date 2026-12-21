import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Plus, RefreshCw, Search, Sparkles } from 'lucide-react';
import type { CatProfile } from '../../types/cat';
import { PERSONALITY_MAP } from '../../data/personalities';
import { SPECIAL_NEED_META } from '../../data/specialNeeds';
import { CageCard } from './CageCard';
import { CatProfileModal } from './CatProfileModal';

type FilterMode = 'all' | 'bonded' | 'kittens' | 'special_needs' | 'shy_calm' | 'high_energy';

interface DigitalShelterGridProps {
  cats: CatProfile[];
  loading: boolean;
  syncMode?: 'live' | 'snapshot';
  syncedAt?: string;
  syncing?: boolean;
  onForceSync?: () => void;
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
  syncMode = 'live',
  syncedAt,
  syncing = false,
  onForceSync,
}: DigitalShelterGridProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [quickCat, setQuickCat] = useState<CatProfile | null>(null);

  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);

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
            return `${c.name} ${c.breed_description} ${c.bio} ${c.life_stage ?? ''} ${traitLabels} ${needLabels}`.toLowerCase();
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

  return (
    <div>
      <section className="shelter-hero" aria-label="MEOW Cat Rescue live shelter introduction">
        <div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.74rem',
              fontFamily: 'var(--font-pixel)',
              color: 'var(--accent-sage)',
              marginBottom: '0.35rem',
            }}
          >
            <span>MEOW CAT RESCUE · KIRKLAND, WA</span>
            {formattedSync && (
              <span style={{ color: 'var(--ink-muted)' }}>
                · {syncMode === 'live' ? `Live synced ${formattedSync}` : `Synced ${formattedSync}`}
              </span>
            )}
          </div>
          <h1>Meet MEOW Cat Rescue’s Adoptable Cats</h1>
          <p>
            Automatically synced with MEOW Cat Rescue’s real adoptable residents. Every cat is
            resized for their real age, paired with their bonded partner, and adapted to their unique
            medical, dietary, and personality needs—including Cerebellar Hypoplasia wobbles, social
            mealtime comfort, and gentle senior pacing.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {onForceSync && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onForceSync}
              disabled={syncing}
            >
              <RefreshCw size={15} aria-hidden="true" />
              {syncing ? 'Checking MEOW...' : 'Check New Arrivals'}
            </button>
          )}
          <a
            href="https://meowcatrescue.org/adopt/available-cats/"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
          >
            <ExternalLink size={15} aria-hidden="true" />
            MEOW Website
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
            Search adoptable cats by name, breed, special need, or personality
          </label>
          <Search size={17} className="search-box-icon" aria-hidden="true" />
          <input
            id="shelter-search"
            type="search"
            placeholder="Search Dolly, Natasha, CH, Siamese, kitten..."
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
            Syncing live MEOW Cat Rescue suites...
          </p>
        </div>
      ) : cages.length === 0 ? (
        <div className="card-panel" style={{ textAlign: 'center', padding: '2.5rem' }}>
          <Sparkles size={28} style={{ color: 'var(--accent-gold)', marginBottom: '0.5rem' }} />
          <h2 style={{ margin: '0 0 0.4rem' }}>No cats match that filter</h2>
          <p style={{ margin: '0 0 1rem', color: 'var(--ink-muted)' }}>
            Try clearing your search or switching back to All Cats.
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
              onQuickView={setQuickCat}
            />
          ))}
        </section>
      )}

      <CatProfileModal
        cat={quickCat}
        partner={quickPartner}
        onClose={() => setQuickCat(null)}
      />
    </div>
  );
}
