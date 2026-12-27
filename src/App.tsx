import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HashRouter,
  Link,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { Cat, ClipboardPlus, RefreshCw, Sparkles, X } from 'lucide-react';
import type { CatProfile, NearbySearchResult, ShelterConfig, UserLocation } from './types/cat';
import { ALL_SHELTERS_ID, getShelterById } from './data/shelters';
import {
  addCustomShelter,
  clearNearbyLocation,
  getAllKnownCats,
  getAutoSyncEnabled,
  getAvailableShelters,
  getCachedCatsForShelter,
  getNearbySearchState,
  getPixelatorPhotoUrls,
  getSelectedShelterId,
  removeCustomShelter,
  saveCatVisualOverride,
  saveNearbySearchResult,
  setAutoSyncEnabled,
  setSelectedShelterId,
  syncShelterCats,
  type ShelterSyncResult,
} from './lib/catStore';
import {
  discoverSheltersWithinOneHour,
  geocodeLocationQuery,
  locateUserViaBrowser,
  locateUserViaIp,
} from './lib/locationService';
import { extractFastPhotoColors } from './engine/catPixelator';
import { DigitalShelterGrid } from './components/shelter/DigitalShelterGrid';
import { CatProfilePage } from './components/shelter/CatProfilePage';
import { InteractiveRoomPage } from './components/room/InteractiveRoomPage';
import { RescueIntakeForm } from './components/admin/RescueIntakeForm';
import { PixelAuditBench } from './components/admin/PixelAuditBench';

const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000; // Auto-sync every 5 minutes
const LOCATION_CLEARED_SESSION_KEY = 'cat_interact_location_cleared';

function AppShell() {
  const location = useLocation();
  const [shelters, setShelters] = useState<ShelterConfig[]>(() => getAvailableShelters());
  const [nearbyResult, setNearbyResult] = useState<NearbySearchResult | null>(() =>
    getNearbySearchState()
  );
  const [locating, setLocating] = useState(false);
  const [locationProgress, setLocationProgress] = useState('');
  const [locationError, setLocationError] = useState<string | null>(null);
  const [selectedShelterId, setSelectedShelterIdState] = useState<string>(() =>
    getSelectedShelterId()
  );
  const [autoSyncOn, setAutoSyncOnState] = useState<boolean>(() => getAutoSyncEnabled());
  const [cats, setCats] = useState<CatProfile[]>(() =>
    getCachedCatsForShelter(getSelectedShelterId())
  );
  const [allCats, setAllCats] = useState<CatProfile[]>(() => getAllKnownCats());
  const [syncMode, setSyncMode] = useState<'live' | 'snapshot'>('snapshot');
  const [syncedAt, setSyncedAt] = useState<string>('');
  const [syncing, setSyncing] = useState(false);
  const [newArrivalNotice, setNewArrivalNotice] = useState<{
    shelterName: string;
    names: string[];
  } | null>(null);

  const activeShelterRef = useRef<string>(selectedShelterId);
  activeShelterRef.current = selectedShelterId;
  const inflightSyncRef = useRef<{ key: string; promise: Promise<ShelterSyncResult> } | null>(null);
  const photoMatchAttemptedRef = useRef<Set<string>>(new Set());
  const locateAbortRef = useRef<AbortController | null>(null);
  const locateReqIdRef = useRef(0);

  const activeShelter = useMemo(
    () =>
      selectedShelterId === ALL_SHELTERS_ID
        ? null
        : shelters.find((s) => s.id === selectedShelterId) ??
          getShelterById(selectedShelterId, shelters) ??
          shelters[0] ??
          null,
    [selectedShelterId, shelters]
  );

  const runLiveSync = useCallback(
    (force = false, targetShelterId?: string): Promise<ShelterSyncResult> => {
      const shelterId = targetShelterId ?? activeShelterRef.current;
      if (inflightSyncRef.current && inflightSyncRef.current.key === shelterId && !force) {
        return inflightSyncRef.current.promise;
      }
      setSyncing(true);
      const promise = syncShelterCats(shelterId, force)
        .then((res) => {
          setAllCats(res.allCats);
          if (activeShelterRef.current === shelterId) {
            setCats(res.cats);
            setSyncMode(res.syncMode);
            setSyncedAt(res.syncedAt);
            if (res.newlyAdded.length > 0) {
              const label =
                shelterId === ALL_SHELTERS_ID
                  ? 'synced shelters'
                  : getShelterById(shelterId, getAvailableShelters())?.name ?? 'shelter';
              setNewArrivalNotice({
                shelterName: label,
                names: res.newlyAdded.map((c) => c.name),
              });
            }
          }
          return res;
        })
        .finally(() => {
          if (inflightSyncRef.current?.promise === promise) {
            inflightSyncRef.current = null;
          }
          setSyncing(false);
        });
      inflightSyncRef.current = { key: shelterId, promise };
      return promise;
    },
    []
  );

  const handleSelectShelter = useCallback(
    (nextShelterId: string) => {
      setSelectedShelterId(nextShelterId);
      setSelectedShelterIdState(nextShelterId);
      activeShelterRef.current = nextShelterId;
      setCats(getCachedCatsForShelter(nextShelterId));
      setNewArrivalNotice(null);
      void runLiveSync(false, nextShelterId);
    },
    [runLiveSync]
  );

  const handleToggleAutoSync = useCallback((enabled: boolean) => {
    setAutoSyncEnabled(enabled);
    setAutoSyncOnState(enabled);
  }, []);

  const handleAddCustomShelter = useCallback(
    async (displayIdOrUrl: string) => {
      const added = await addCustomShelter(displayIdOrUrl);
      setShelters(getAvailableShelters());
      setSelectedShelterId(added.shelter.id);
      setSelectedShelterIdState(added.shelter.id);
      activeShelterRef.current = added.shelter.id;
      setCats(getCachedCatsForShelter(added.shelter.id));
      await runLiveSync(true, added.shelter.id);
      return added;
    },
    [runLiveSync]
  );

  const handleRemoveCustomShelter = useCallback(
    (shelterId: string) => {
      removeCustomShelter(shelterId);
      const nextShelters = getAvailableShelters();
      const nextSelected = getSelectedShelterId();
      setShelters(nextShelters);
      setSelectedShelterIdState(nextSelected);
      activeShelterRef.current = nextSelected;
      setCats(getCachedCatsForShelter(nextSelected));
      setAllCats(getAllKnownCats());
    },
    []
  );

  const runNearbyDiscovery = useCallback(
    async (userLoc: UserLocation, reqId?: number) => {
      const myReqId = reqId ?? ++locateReqIdRef.current;
      locateAbortRef.current?.abort();
      const controller = new AbortController();
      locateAbortRef.current = controller;

      setLocating(true);
      setLocationError(null);
      setLocationProgress(`Scanning all shelters within 1 hour of ${userLoc.label}...`);
      try {
        const result = await discoverSheltersWithinOneHour(userLoc, {
          maxDriveMinutes: 60,
          onProgress: (msg) => {
            if (locateReqIdRef.current === myReqId) {
              setLocationProgress(msg);
            }
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted || locateReqIdRef.current !== myReqId) return;

        saveNearbySearchResult(result);
        const nextShelters = getAvailableShelters();
        const nextSelected = getSelectedShelterId();

        setNearbyResult(result);
        setShelters(nextShelters);
        setSelectedShelterIdState(nextSelected);
        activeShelterRef.current = nextSelected;
        setCats(getCachedCatsForShelter(nextSelected));
        setAllCats(getAllKnownCats());

        try {
          window.sessionStorage?.removeItem(LOCATION_CLEARED_SESSION_KEY);
        } catch {
          // ignore
        }

        void runLiveSync(false, nextSelected);
      } catch (err) {
        if (controller.signal.aborted || locateReqIdRef.current !== myReqId) return;
        setLocationError(
          err instanceof Error
            ? err.message
            : 'Could not scan nearby shelters right now. Please try again.'
        );
      } finally {
        if (locateReqIdRef.current === myReqId) {
          if (locateAbortRef.current === controller) {
            locateAbortRef.current = null;
          }
          setLocating(false);
          setLocationProgress('');
        }
      }
    },
    [runLiveSync]
  );

  const handleLocateMe = useCallback(async () => {
    const myReqId = ++locateReqIdRef.current;
    locateAbortRef.current?.abort();
    setLocating(true);
    setLocationError(null);
    setLocationProgress('Requesting your browser location...');
    try {
      const userLoc = await locateUserViaBrowser();
      if (locateReqIdRef.current !== myReqId) return;
      await runNearbyDiscovery(userLoc, myReqId);
    } catch (err) {
      if (locateReqIdRef.current !== myReqId) return;
      setLocating(false);
      setLocationProgress('');
      const msg =
        err instanceof GeolocationPositionError && err.code === err.PERMISSION_DENIED
          ? 'Location access was denied. Enter your ZIP code or City, State above, or use approximate network location.'
          : err instanceof Error
            ? err.message
            : 'Could not get your GPS location. Enter your ZIP code or City, State above.';
      setLocationError(msg);
    }
  }, [runNearbyDiscovery]);

  const handleLocateByIp = useCallback(async () => {
    const myReqId = ++locateReqIdRef.current;
    locateAbortRef.current?.abort();
    setLocating(true);
    setLocationError(null);
    setLocationProgress('Finding your approximate area...');
    try {
      const userLoc = await locateUserViaIp();
      if (locateReqIdRef.current !== myReqId) return;
      await runNearbyDiscovery(userLoc, myReqId);
    } catch (err) {
      if (locateReqIdRef.current !== myReqId) return;
      setLocating(false);
      setLocationProgress('');
      setLocationError(
        err instanceof Error
          ? err.message
          : 'Could not detect approximate location. Enter your ZIP code or City, State above.'
      );
    }
  }, [runNearbyDiscovery]);

  const handleSearchLocation = useCallback(
    async (query: string) => {
      const myReqId = ++locateReqIdRef.current;
      locateAbortRef.current?.abort();
      setLocating(true);
      setLocationError(null);
      setLocationProgress(`Looking up "${query}"...`);
      try {
        const userLoc = await geocodeLocationQuery(query);
        if (locateReqIdRef.current !== myReqId) return;
        await runNearbyDiscovery(userLoc, myReqId);
      } catch (err) {
        if (locateReqIdRef.current !== myReqId) return;
        setLocating(false);
        setLocationProgress('');
        setLocationError(
          err instanceof Error
            ? err.message
            : `Could not find "${query}". Try a ZIP code or "City, State".`
        );
      }
    },
    [runNearbyDiscovery]
  );

  const handleClearLocation = useCallback(() => {
    locateReqIdRef.current++;
    locateAbortRef.current?.abort();
    clearNearbyLocation();
    try {
      window.sessionStorage?.setItem(LOCATION_CLEARED_SESSION_KEY, '1');
    } catch {
      // ignore
    }
    const nextShelters = getAvailableShelters();
    const nextSelected = getSelectedShelterId();
    setNearbyResult(null);
    setLocationError(null);
    setLocating(false);
    setLocationProgress('');
    setShelters(nextShelters);
    setSelectedShelterIdState(nextSelected);
    activeShelterRef.current = nextSelected;
    setCats(getCachedCatsForShelter(nextSelected));
    setAllCats(getAllKnownCats());
    void runLiveSync(false, nextSelected);
  }, [runLiveSync]);

  // Automatically locate the user on first launch so ALL shelters within 1 hour appear immediately.
  // Falls back cleanly to approximate IP location if browser GPS is unavailable or denied.
  useEffect(() => {
    const existing = getNearbySearchState();
    if (existing && existing.shelters.length > 0) return;

    try {
      if (window.sessionStorage?.getItem(LOCATION_CLEARED_SESSION_KEY) === '1') {
        return;
      }
    } catch {
      // ignore
    }

    const myReqId = ++locateReqIdRef.current;
    (async () => {
      setLocating(true);
      setLocationProgress('Locating you to find all shelters within 1 hour...');
      try {
        const gpsLoc = await locateUserViaBrowser();
        if (locateReqIdRef.current === myReqId) {
          await runNearbyDiscovery(gpsLoc, myReqId);
        }
        return;
      } catch {
        // Fall back to approximate IP location so the user still sees nearby shelters immediately
      }
      if (locateReqIdRef.current !== myReqId) return;
      try {
        setLocationProgress('Using approximate area to find all shelters within 1 hour...');
        const ipLoc = await locateUserViaIp();
        if (locateReqIdRef.current === myReqId) {
          await runNearbyDiscovery(ipLoc, myReqId);
        }
      } catch {
        if (locateReqIdRef.current === myReqId) {
          setLocating(false);
          setLocationProgress('');
        }
      }
    })();

    return () => {
      if (locateReqIdRef.current === myReqId) {
        locateReqIdRef.current++;
        locateAbortRef.current?.abort();
      }
    };
  }, [runNearbyDiscovery]);

  // Sync on initial mount (and whenever selected shelter changes is handled in handleSelectShelter)
  useEffect(() => {
    void runLiveSync(false, activeShelterRef.current);
  }, [runLiveSync]);

  // Recurring auto-sync every 5 minutes + on tab refocus + on network reconnect when enabled
  useEffect(() => {
    if (!autoSyncOn) return;
    const interval = window.setInterval(() => {
      void runLiveSync(false, activeShelterRef.current);
    }, AUTO_SYNC_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runLiveSync(false, activeShelterRef.current);
      }
    };
    const onOnline = () => {
      void runLiveSync(true, activeShelterRef.current);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [autoSyncOn, runLiveSync]);

  // Automatically match real photo coat colors & patterns onto animated pixel sprites
  // for newly synced shelter cats (especially shelters that omit Petfinder color metadata!)
  useEffect(() => {
    const candidates = cats.filter(
      (c) =>
        Boolean(c.photo_url) &&
        !c.visual_config.photo_matched &&
        !c.visual_config.use_pixelated_cutout &&
        !photoMatchAttemptedRef.current.has(c.id) &&
        (c.source === 'shelter_sync' || c.visual_config.primary_hex === '#3D3B40')
    );
    if (candidates.length === 0) return;

    let cancelled = false;
    const runQueue = async () => {
      const batchSize = 4;
      for (let i = 0; i < candidates.length; i += batchSize) {
        if (cancelled) return;
        const batch = candidates.slice(i, i + batchSize);
        let updatedAny = false;

        await Promise.all(
          batch.map(async (cat) => {
            photoMatchAttemptedRef.current.add(cat.id);
            const urls = getPixelatorPhotoUrls(cat.photo_url);
            for (const url of urls) {
              try {
                const extracted = await extractFastPhotoColors(url);
                saveCatVisualOverride(cat.id, {
                  primary_hex: extracted.primary_hex,
                  secondary_hex: extracted.secondary_hex,
                  tertiary_hex: extracted.tertiary_hex,
                  eye_hex: extracted.eye_hex ?? cat.visual_config.eye_hex,
                  pattern_type: extracted.pattern_type,
                  photo_matched: true,
                });
                updatedAny = true;
                break;
              } catch {
                // Try next candidate URL
              }
            }
          })
        );

        if (!cancelled && updatedAny) {
          setCats(getCachedCatsForShelter(activeShelterRef.current));
          setAllCats(getAllKnownCats());
        }
      }
    };

    void runQueue();
    return () => {
      cancelled = true;
    };
  }, [cats]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  const isFullscreenRoom = location.pathname.startsWith('/room/');
  const navShelterShort =
    selectedShelterId === ALL_SHELTERS_ID
      ? `All Shelters (${shelters.length})`
      : activeShelter?.shortName ?? 'Shelter';
  const navSubtitle =
    selectedShelterId === ALL_SHELTERS_ID
      ? `Multi-Shelter Live Hub · ${shelters.length} Rescues`
      : activeShelter
        ? `${activeShelter.name} · ${activeShelter.location}`
        : 'Interactive Cat Shelter';

  return (
    <div className="app-shell">
      {!isFullscreenRoom && (
        <header className="top-nav">
          <div className="top-nav-inner">
            <Link to="/" className="brand-link">
              <span className="brand-badge" aria-hidden="true">
                =^.^=
              </span>
              <div>
                <div className="brand-title">Cat Interact</div>
                <div className="brand-sub">{navSubtitle}</div>
              </div>
            </Link>

            <nav className="nav-links" aria-label="Primary">
              <Link
                to="/"
                className={`nav-link ${location.pathname === '/' ? 'active' : ''}`}
              >
                <Cat size={17} aria-hidden="true" />
                Adoptable Cats
              </Link>
              <Link
                to="/admin"
                className={`nav-link ${location.pathname.startsWith('/admin') ? 'active' : ''}`}
              >
                <ClipboardPlus size={17} aria-hidden="true" />
                Rescue Intake
              </Link>
              <button
                type="button"
                onClick={() => void runLiveSync(true)}
                className="source-pill"
                disabled={syncing}
                style={{ cursor: 'pointer' }}
                title={`Auto-sync is ${autoSyncOn ? 'ON (every 5 min + tab focus)' : 'paused'} — click to refresh ${navShelterShort} now`}
              >
                <span className={`source-dot ${syncMode === 'snapshot' ? 'local' : ''}`} />
                <RefreshCw
                  size={13}
                  aria-hidden="true"
                  style={{
                    animation: syncing ? 'spin 0.9s linear infinite' : undefined,
                  }}
                />
                {syncing
                  ? `Syncing ${navShelterShort}...`
                  : syncMode === 'live'
                    ? `${navShelterShort} Live · ${cats.length} cats`
                    : `${navShelterShort} · ${cats.length} cats`}
              </button>
            </nav>
          </div>
        </header>
      )}

      {!isFullscreenRoom && newArrivalNotice && newArrivalNotice.names.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          style={{
            background: '#e5f4ea',
            borderBottom: '2px solid var(--accent-sage)',
            color: '#1d472e',
            padding: '0.6rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.65rem',
            fontSize: '0.88rem',
            fontWeight: 600,
          }}
        >
          <Sparkles size={16} aria-hidden="true" />
          <span>
            New arrival{newArrivalNotice.names.length > 1 ? 's' : ''} automatically synced from{' '}
            {newArrivalNotice.shelterName}:{' '}
            <strong>{newArrivalNotice.names.slice(0, 6).join(', ')}</strong>
            {newArrivalNotice.names.length > 6
              ? ` +${newArrivalNotice.names.length - 6} more`
              : ''}{' '}
            (age-resized &amp; adapted)!
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: 28, padding: '0.1rem 0.4rem' }}
            onClick={() => setNewArrivalNotice(null)}
            aria-label="Dismiss new arrival notification"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {isFullscreenRoom ? (
        <Routes>
          <Route path="/room/:id" element={<InteractiveRoomPage cats={allCats} />} />
        </Routes>
      ) : (
        <main className="page-main">
          <Routes>
            <Route
              path="/"
              element={
                <DigitalShelterGrid
                  cats={cats}
                  loading={false}
                  shelters={shelters}
                  selectedShelterId={selectedShelterId}
                  activeShelter={activeShelter}
                  onSelectShelter={handleSelectShelter}
                  onAddCustomShelter={handleAddCustomShelter}
                  onRemoveCustomShelter={handleRemoveCustomShelter}
                  autoSyncEnabled={autoSyncOn}
                  onToggleAutoSync={handleToggleAutoSync}
                  syncMode={syncMode}
                  syncedAt={syncedAt}
                  syncing={syncing}
                  onForceSync={() => void runLiveSync(true)}
                  nearbyResult={nearbyResult}
                  locating={locating}
                  locationProgress={locationProgress}
                  locationError={locationError}
                  onLocateMe={() => void handleLocateMe()}
                  onLocateByIp={() => void handleLocateByIp()}
                  onSearchLocation={(q) => void handleSearchLocation(q)}
                  onClearLocation={handleClearLocation}
                />
              }
            />
            <Route
              path="/cat/:id"
              element={
                <CatProfilePage
                  cats={allCats}
                  onCatsUpdated={() => {
                    setCats(getCachedCatsForShelter(activeShelterRef.current));
                    setAllCats(getAllKnownCats());
                  }}
                />
              }
            />
            <Route
              path="/admin"
              element={
                <RescueIntakeForm
                  cats={allCats}
                  onCatalogChanged={async () => {
                    setCats(getCachedCatsForShelter(activeShelterRef.current));
                    setAllCats(getAllKnownCats());
                  }}
                  onForceMeowSync={() => runLiveSync(true)}
                />
              }
            />
            <Route path="/audit" element={<PixelAuditBench cats={cats} />} />
            <Route
              path="*"
              element={
                <DigitalShelterGrid
                  cats={cats}
                  loading={false}
                  shelters={shelters}
                  selectedShelterId={selectedShelterId}
                  activeShelter={activeShelter}
                  onSelectShelter={handleSelectShelter}
                  onAddCustomShelter={handleAddCustomShelter}
                  onRemoveCustomShelter={handleRemoveCustomShelter}
                  autoSyncEnabled={autoSyncOn}
                  onToggleAutoSync={handleToggleAutoSync}
                  syncMode={syncMode}
                  syncedAt={syncedAt}
                  syncing={syncing}
                  onForceSync={() => void runLiveSync(true)}
                  nearbyResult={nearbyResult}
                  locating={locating}
                  locationProgress={locationProgress}
                  locationError={locationError}
                  onLocateMe={() => void handleLocateMe()}
                  onLocateByIp={() => void handleLocateByIp()}
                  onSearchLocation={(q) => void handleSearchLocation(q)}
                  onClearLocation={handleClearLocation}
                />
              }
            />
          </Routes>
        </main>
      )}
    </div>
  );
}

export function App() {
  return (
    <HashRouter>
      <AppShell />
    </HashRouter>
  );
}

export default App;
