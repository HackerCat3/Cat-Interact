import { useCallback, useEffect, useState } from 'react';
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { Cat, ClipboardPlus, RefreshCw, Sparkles, X } from 'lucide-react';
import type { CatProfile } from './types/cat';
import {
  getCachedMeowCats,
  syncMeowRescueCats,
  type MeowSyncResult,
} from './lib/catStore';
import { DigitalShelterGrid } from './components/shelter/DigitalShelterGrid';
import { CatProfilePage } from './components/shelter/CatProfilePage';
import { InteractiveRoomPage } from './components/room/InteractiveRoomPage';
import { RescueIntakeForm } from './components/admin/RescueIntakeForm';
import { PixelAuditBench } from './components/admin/PixelAuditBench';

const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000; // Check MEOW Cat Rescue every 5 minutes automatically

function AppShell() {
  const location = useLocation();
  const [cats, setCats] = useState<CatProfile[]>(() => getCachedMeowCats());
  const [syncMode, setSyncMode] = useState<'live' | 'snapshot'>('snapshot');
  const [syncedAt, setSyncedAt] = useState<string>('');
  const [syncing, setSyncing] = useState(false);
  const [newArrivalNames, setNewArrivalNames] = useState<string[]>([]);

  const runLiveSync = useCallback(async (force = false): Promise<MeowSyncResult> => {
    setSyncing(true);
    try {
      const res = await syncMeowRescueCats(force);
      setCats(res.cats);
      setSyncMode(res.syncMode);
      setSyncedAt(res.syncedAt);
      if (res.newlyAdded.length > 0) {
        setNewArrivalNames(res.newlyAdded.map((c) => c.name));
      }
      return res;
    } finally {
      setSyncing(false);
    }
  }, []);

  // Automatically sync with MEOW Cat Rescue on mount, every 5 minutes, and whenever the tab refocuses
  useEffect(() => {
    void runLiveSync(false);
    const interval = window.setInterval(() => {
      void runLiveSync(false);
    }, AUTO_SYNC_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runLiveSync(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [runLiveSync]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  const isFullscreenRoom = location.pathname.startsWith('/room/');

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
                <div className="brand-title">PurrHaven</div>
                <div className="brand-sub">MEOW Cat Rescue Interactive Shelter</div>
              </div>
            </Link>

            <nav className="nav-links" aria-label="Primary navigation">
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
                title="Automatically syncs live adoptable cats from MEOW Cat Rescue (Kirkland, WA) — click to refresh now"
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
                  ? 'Syncing MEOW...'
                  : syncMode === 'live'
                    ? `MEOW Rescue Live · ${cats.length} cats`
                    : `MEOW Rescue · ${cats.length} cats`}
              </button>
            </nav>
          </div>
        </header>
      )}

      {!isFullscreenRoom && newArrivalNames.length > 0 && (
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
            New arrival{newArrivalNames.length > 1 ? 's' : ''} automatically synced from MEOW Cat
            Rescue: <strong>{newArrivalNames.join(', ')}</strong> (age-resized &amp; adapted)!
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: 28, padding: '0.1rem 0.4rem' }}
            onClick={() => setNewArrivalNames([])}
            aria-label="Dismiss new arrival notification"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {isFullscreenRoom ? (
        <Routes>
          <Route path="/room/:id" element={<InteractiveRoomPage cats={cats} />} />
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
                  syncMode={syncMode}
                  syncedAt={syncedAt}
                  syncing={syncing}
                  onForceSync={() => void runLiveSync(true)}
                />
              }
            />
            <Route
              path="/cat/:id"
              element={
                <CatProfilePage
                  cats={cats}
                  onCatsUpdated={(next) => setCats(next)}
                />
              }
            />
            <Route
              path="/admin"
              element={
                <RescueIntakeForm
                  cats={cats}
                  onCatalogChanged={async () => {
                    setCats(getCachedMeowCats());
                  }}
                  onForceMeowSync={() => runLiveSync(true)}
                />
              }
            />
            <Route
              path="/pixel-audit"
              element={<PixelAuditBench cats={cats} />}
            />
            <Route
              path="*"
              element={
                <DigitalShelterGrid
                  cats={cats}
                  loading={false}
                  syncMode={syncMode}
                  syncedAt={syncedAt}
                  syncing={syncing}
                  onForceSync={() => void runLiveSync(true)}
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
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}

export default App;
