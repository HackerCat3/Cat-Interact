import { useEffect, useState } from 'react';
import type { CatProfile } from '../../types/cat';
import { getProxiedPhotoUrl } from '../../lib/catStore';
import { pixelateCatPhoto, type PixelatedCatResult } from '../../engine/catPixelator';

interface AuditRow {
  name: string;
  photoUrl: string;
  result?: PixelatedCatResult;
  error?: string;
}

export function PixelAuditBench({ cats }: { cats: CatProfile[] }) {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const seen = new Set<string>();
    const unique: AuditRow[] = [];
    for (const c of cats) {
      const p = getProxiedPhotoUrl(c.photo_url);
      if (!p || seen.has(p)) continue;
      seen.add(p);
      unique.push({ name: c.name, photoUrl: p });
    }
    setRows(unique);

    (async () => {
      for (let i = 0; i < unique.length; i++) {
        if (cancelled) return;
        try {
          const res = await pixelateCatPhoto(unique[i].photoUrl, {
            gridSize: 48,
            paletteColors: 16,
            outlineStyle: 'tinted',
            preferNeuralAI: true,
            highPrecisionAI: true,
            singleSubjectOnly: true,
          });
          if (cancelled) return;
          setRows((prev) =>
            prev.map((r, idx) => (idx === i ? { ...r, result: res } : r))
          );
        } catch (err) {
          if (cancelled) return;
          setRows((prev) =>
            prev.map((r, idx) => (idx === i ? { ...r, error: String(err) } : r))
          );
        }
      }
      if (!cancelled) setDone(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [cats]);

  return (
    <div style={{ padding: '0.5rem' }}>
      <h1 data-audit-status={done ? 'done' : 'running'} style={{ margin: '0 0 0.8rem', fontSize: '1.35rem' }}>
        Pixelator Accuracy Audit ({rows.filter((r) => r.result).length}/{rows.length}) —{' '}
        {done ? 'COMPLETE' : 'RUNNING...'}
      </h1>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))',
          gap: '0.7rem',
        }}
      >
        {rows.map((r) => (
          <div
            key={r.name}
            style={{
              background: '#fff',
              border: '2px solid #251d1a',
              borderRadius: 12,
              padding: '0.6rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <strong>{r.name}</strong>
              {r.result && (
                <span style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)' }}>
                  {r.result.modelUsed} · {r.result.pattern_type} · BG{' '}
                  {Math.round(r.result.backgroundRemovedRatio * 100)}% · {r.result.eyesDetectedCount} eyes
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <img
                src={r.photoUrl}
                alt={r.name}
                style={{ width: 108, height: 108, objectFit: 'contain', background: '#eee', borderRadius: 8 }}
              />
              {r.result ? (
                <>
                  <img
                    src={r.result.cutoutDataUrl}
                    alt={`${r.name} cutout`}
                    style={{ width: 108, height: 108, objectFit: 'contain', background: '#ddd', borderRadius: 8 }}
                  />
                  <img
                    src={r.result.pixelatedDataUrl}
                    alt={`${r.name} pixel`}
                    style={{
                      width: 108,
                      height: 108,
                      objectFit: 'contain',
                      imageRendering: 'pixelated',
                      background:
                        'repeating-conic-gradient(#efe7da 0% 25%, #fffdf9 0% 50%) 50% / 12px 12px',
                      borderRadius: 8,
                      border: '1.5px solid #c96f4a',
                    }}
                  />
                </>
              ) : (
                <span style={{ fontSize: '0.78rem' }}>{r.error ?? 'Processing...'}</span>
              )}
            </div>
            {r.result && (
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6, fontSize: '0.7rem', fontFamily: 'var(--font-mono)' }}>
                {r.result.clusters.map((c, i) => (
                  <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '1px 5px', background: '#f5efe6', borderRadius: 5 }}>
                    <span style={{ width: 10, height: 10, background: c.hex, border: '1px solid #000', borderRadius: 2 }} />
                    {c.hex} ({Math.round(c.share * 100)}%)
                  </span>
                ))}
                {r.result.eye_hex && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '1px 5px', background: '#e5f4ea', borderRadius: 5 }}>
                    <span style={{ width: 10, height: 10, background: r.result.eye_hex, border: '1px solid #000', borderRadius: '50%' }} />
                    Eye {r.result.eye_hex}
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
