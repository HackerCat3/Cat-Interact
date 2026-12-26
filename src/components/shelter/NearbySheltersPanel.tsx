import { useId, useMemo, useState } from 'react';
import {
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  LocateFixed,
  MapPin,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { NearbySearchResult, ShelterConfig } from '../../types/cat';
import { ALL_SHELTERS_ID } from '../../data/shelters';
import { formatDriveTime } from '../../lib/locationService';

type NearbyFilterMode = 'all' | 'under_20' | 'under_30' | 'under_45';

interface NearbySheltersPanelProps {
  nearbyResult: NearbySearchResult | null;
  selectedShelterId: string;
  locating: boolean;
  progressText: string;
  locationError: string | null;
  onLocateMe: () => void;
  onLocateByIp: () => void;
  onSearchLocation: (query: string) => void;
  onClearLocation: () => void;
  onSelectShelter: (shelterId: string) => void;
}

function getDriveBadgeClass(minutes: number | undefined): string {
  if (minutes === undefined) return '';
  if (minutes <= 20) return 'drive-near';
  if (minutes <= 40) return 'drive-mid';
  return 'drive-far';
}

export function NearbySheltersPanel({
  nearbyResult,
  selectedShelterId,
  locating,
  progressText,
  locationError,
  onLocateMe,
  onLocateByIp,
  onSearchLocation,
  onClearLocation,
  onSelectShelter,
}: NearbySheltersPanelProps) {
  const [locationInput, setLocationInput] = useState('');
  const [shelterFilter, setShelterFilter] = useState<NearbyFilterMode>('all');
  const [shelterQuery, setShelterQuery] = useState('');
  const [directoryOpen, setDirectoryOpen] = useState(true);
  const [expandedList, setExpandedList] = useState(false);

  const locationInputId = useId();
  const shelterFilterInputId = useId();

  const shelters = useMemo(
    () => (nearbyResult?.shelters ?? []).filter((s) => s.adoptableCatCount !== 0),
    [nearbyResult]
  );

  const under20Count = useMemo(
    () => shelters.filter((s) => (s.driveMinutes ?? 999) <= 20).length,
    [shelters]
  );

  const under30Count = useMemo(
    () => shelters.filter((s) => (s.driveMinutes ?? 999) <= 30).length,
    [shelters]
  );

  const under45Count = useMemo(
    () => shelters.filter((s) => (s.driveMinutes ?? 999) <= 45).length,
    [shelters]
  );

  const totalAdoptableCats = useMemo(
    () => shelters.reduce((sum, s) => sum + (s.adoptableCatCount ?? 0), 0),
    [shelters]
  );

  const filteredShelters = useMemo(() => {
    const q = shelterQuery.trim().toLowerCase();
    return shelters.filter((s) => {
      if (shelterFilter === 'under_20' && (s.driveMinutes ?? 999) > 20) return false;
      if (shelterFilter === 'under_30' && (s.driveMinutes ?? 999) > 30) return false;
      if (shelterFilter === 'under_45' && (s.driveMinutes ?? 999) > 45) return false;
      if (q) {
        const hay = `${s.name} ${s.location} ${s.displayId} ${s.postalCode ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [shelters, shelterFilter, shelterQuery]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = locationInput.trim();
    if (!trimmed) return;
    onSearchLocation(trimmed);
  };

  const sourceLabel =
    nearbyResult?.location.source === 'gps'
      ? 'GPS'
      : nearbyResult?.location.source === 'ip'
        ? 'Approx. Network'
        : 'Custom Location';

  const driveSourceHint =
    nearbyResult?.driveTimeSource === 'osrm'
      ? 'Real driving times'
      : nearbyResult?.driveTimeSource === 'mixed'
        ? 'Driving times (road + estimated)'
        : 'Estimated driving times';

  return (
    <section
      className="nearby-panel"
      aria-label="Locate you and show all shelters within 1 hour"
    >
      {/* Top Location Bar */}
      <div className="nearby-header-row">
        <div className="nearby-status-block">
          <div className="nearby-eyebrow">
            <MapPin size={14} aria-hidden="true" />
            <span>1-HOUR SHELTER LOCATOR</span>
            {nearbyResult && (
              <span className="nearby-source-chip">{sourceLabel}</span>
            )}
          </div>

          {locating ? (
            <div className="nearby-headline" role="status" aria-live="polite">
              <LocateFixed
                size={18}
                aria-hidden="true"
                style={{ animation: 'spin 1.1s linear infinite', color: 'var(--accent-terra)' }}
              />
              <span>{progressText || 'Locating you and finding all shelters within 1 hour...'}</span>
            </div>
          ) : nearbyResult ? (
            <div className="nearby-headline" role="status" aria-live="polite">
              <strong>{nearbyResult.location.label}</strong>
              <span className="nearby-summary-text">
                — Showing <strong>all {shelters.length}</strong> cat shelters within 1 hour
                {totalAdoptableCats > 0 ? ` (${totalAdoptableCats} adoptable cats)` : ''} ·{' '}
                {driveSourceHint}
              </span>
            </div>
          ) : (
            <div className="nearby-headline">
              <span>
                Locate yourself or enter a ZIP/city to find <strong>all shelters within 1 hour</strong>.
                Your location stays in your browser.
              </span>
            </div>
          )}
        </div>

        <div className="nearby-actions-group">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onLocateMe}
            disabled={locating}
            title="Use your browser's location (kept locally in your browser) to find all shelters within a 1-hour drive"
          >
            <LocateFixed size={15} aria-hidden="true" />
            {locating ? 'Locating...' : 'Locate Me'}
          </button>

          <form className="nearby-search-form" onSubmit={handleManualSubmit}>
            <label htmlFor={locationInputId} className="visually-hidden">
              Enter ZIP code or City, State to find shelters within 1 hour
            </label>
            <input
              id={locationInputId}
              type="search"
              className="nearby-location-input"
              placeholder="ZIP or City, State (e.g. 98033)"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              autoComplete="postal-code"
            />
            <button
              type="submit"
              className="btn btn-sm"
              disabled={!locationInput.trim()}
            >
              Find Within 1 Hr
            </button>
          </form>

          {nearbyResult && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setLocationInput('');
                setShelterQuery('');
                setShelterFilter('all');
                onClearLocation();
              }}
              disabled={locating}
              title="Clear saved location from your browser"
            >
              <X size={14} aria-hidden="true" />
              Clear Location
            </button>
          )}
        </div>
      </div>

      {locationError && (
        <div className="nearby-error-banner" role="alert">
          <span>{locationError}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onLocateByIp}
            disabled={locating}
          >
            Use Approx. Location
          </button>
        </div>
      )}

      {/* ALL Shelters Within 1 Hour Directory */}
      {nearbyResult && (
        <div className="nearby-directory">
          <div className="nearby-directory-toolbar">
            <div className="nearby-directory-title-group">
              <button
                type="button"
                className="nearby-collapse-btn"
                onClick={() => setDirectoryOpen((o) => !o)}
                aria-expanded={directoryOpen}
              >
                {directoryOpen ? (
                  <ChevronUp size={16} aria-hidden="true" />
                ) : (
                  <ChevronDown size={16} aria-hidden="true" />
                )}
                <span>
                  All Cat Shelters Within 1 Hour ({shelters.length})
                </span>
              </button>

              {shelters.length > 0 && (
                <button
                  type="button"
                  className={`filter-pill nearby-mini-pill ${selectedShelterId === ALL_SHELTERS_ID ? 'active' : ''}`}
                  aria-pressed={selectedShelterId === ALL_SHELTERS_ID}
                  onClick={() => onSelectShelter(ALL_SHELTERS_ID)}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  Browse All Nearby Cats
                </button>
              )}
            </div>

            {directoryOpen && shelters.length > 0 && (
              <div className="nearby-directory-filters">
                <div className="nearby-filter-pills" role="group" aria-label="Filter nearby shelters by drive time">
                  <button
                    type="button"
                    className={`filter-pill nearby-mini-pill ${shelterFilter === 'all' ? 'active' : ''}`}
                    aria-pressed={shelterFilter === 'all'}
                    onClick={() => setShelterFilter('all')}
                  >
                    All ≤ 1 Hr ({shelters.length})
                  </button>
                  <button
                    type="button"
                    className={`filter-pill nearby-mini-pill ${shelterFilter === 'under_20' ? 'active' : ''}`}
                    aria-pressed={shelterFilter === 'under_20'}
                    onClick={() => setShelterFilter('under_20')}
                  >
                    &le; 20 Min ({under20Count})
                  </button>
                  <button
                    type="button"
                    className={`filter-pill nearby-mini-pill ${shelterFilter === 'under_30' ? 'active' : ''}`}
                    aria-pressed={shelterFilter === 'under_30'}
                    onClick={() => setShelterFilter('under_30')}
                  >
                    &le; 30 Min ({under30Count})
                  </button>
                  <button
                    type="button"
                    className={`filter-pill nearby-mini-pill ${shelterFilter === 'under_45' ? 'active' : ''}`}
                    aria-pressed={shelterFilter === 'under_45'}
                    onClick={() => setShelterFilter('under_45')}
                  >
                    &le; 45 Min ({under45Count})
                  </button>
                </div>

                <div className="nearby-shelter-search">
                  <label htmlFor={shelterFilterInputId} className="visually-hidden">
                    Filter shelters within 1 hour by name or city
                  </label>
                  <Search size={14} className="nearby-shelter-search-icon" aria-hidden="true" />
                  <input
                    id={shelterFilterInputId}
                    type="search"
                    placeholder="Filter shelters by name or city..."
                    value={shelterQuery}
                    onChange={(e) => setShelterQuery(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          {directoryOpen && (
            shelters.length === 0 ? (
              <div className="nearby-empty">
                No Petfinder shelters were found within a 1-hour drive of{' '}
                <strong>{nearbyResult.location.label}</strong>. Try searching a nearby US/Canadian
                city or ZIP code above.
              </div>
            ) : filteredShelters.length === 0 ? (
              <div className="nearby-empty">
                No shelters match that filter.{' '}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setShelterFilter('all');
                    setShelterQuery('');
                  }}
                >
                  Show All {shelters.length} Shelters
                </button>
              </div>
            ) : (
              <>
                <div
                  className={`nearby-shelters-grid ${expandedList ? 'expanded' : ''}`}
                  role="list"
                  aria-label={`${filteredShelters.length} shelters within 1 hour of ${nearbyResult.location.label}`}
                >
                  {filteredShelters.map((shelter: ShelterConfig) => {
                    const isSelected = selectedShelterId === shelter.id;
                    const catCount = shelter.adoptableCatCount;
                    return (
                      <article
                        key={shelter.id}
                        role="listitem"
                        className={`nearby-shelter-card ${isSelected ? 'selected' : ''}`}
                      >
                        <div className="nearby-shelter-card-top">
                          <span
                            className={`nearby-drive-badge ${getDriveBadgeClass(shelter.driveMinutes)}`}
                            title={
                              shelter.driveTimeSource === 'osrm'
                                ? 'Real road driving time'
                                : 'Estimated driving time'
                            }
                          >
                            <Clock size={12} aria-hidden="true" />
                            {formatDriveTime(shelter.driveMinutes)}
                            {shelter.driveDistanceMiles !== undefined
                              ? ` · ${shelter.driveDistanceMiles} mi`
                              : ''}
                          </span>
                          <span className="nearby-id-tag">{shelter.displayId}</span>
                        </div>

                        <h3 className="nearby-shelter-name" title={shelter.name}>
                          {shelter.name}
                        </h3>

                        <div className="nearby-shelter-meta">
                          <span>
                            <Car size={12} aria-hidden="true" /> {shelter.location}
                          </span>
                          {catCount !== undefined && (
                            <span
                              className={`nearby-cat-count ${catCount > 0 ? 'has-cats' : 'zero-cats'}`}
                            >
                              {catCount > 0
                                ? `${catCount} adoptable ${catCount === 1 ? 'cat' : 'cats'}`
                                : '0 cats listed'}
                            </span>
                          )}
                        </div>

                        <div className="nearby-shelter-card-actions">
                          <button
                            type="button"
                            className={`btn btn-sm ${isSelected ? 'btn-sage' : ''}`}
                            onClick={() => onSelectShelter(shelter.id)}
                          >
                            {isSelected ? 'Viewing Cats' : 'View Cats'}
                          </button>
                          <a
                            href={shelter.websiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-ghost btn-sm"
                            aria-label={`Open ${shelter.name} on Petfinder`}
                            title="Open shelter website"
                          >
                            <ExternalLink size={14} aria-hidden="true" />
                          </a>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {filteredShelters.length > 9 && (
                  <div className="nearby-expand-footer">
                    <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                      Showing all {filteredShelters.length} shelters within 1 hour (sorted closest first)
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setExpandedList((e) => !e)}
                    >
                      {expandedList ? 'Compact Scroll View' : `Expand All ${filteredShelters.length} Cards`}
                    </button>
                  </div>
                )}
              </>
            )
          )}
        </div>
      )}
    </section>
  );
}
