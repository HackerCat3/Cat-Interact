import { useEffect, useRef, useState } from 'react';
import type { CatProfile } from '../../types/cat';
import { getPixelatorPhotoUrls } from '../../lib/catStore';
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
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current || cats.length === 0) return;
    startedRef.current = true;
    const hashQuery = window.location.hash.includes('?')
      ? window.location.hash.slice(window.location.hash.indexOf('?'))
      : window.location.search;
    const params = new URLSearchParams(hashQuery);
    const startIdx = Math.max(0, Number(params.get('start') || 0) || 0);
    const limitCount = Number(params.get('limit') || 0) || 0;

    const seen = new Set<string>();
    let unique: AuditRow[] = [];
    for (const c of cats) {
      const p = getPixelatorPhotoUrls(c.photo_url)[0];
      if (!p || seen.has(p)) continue;
      seen.add(p);
      unique.push({ name: c.name, photoUrl: p });
    }
    if (startIdx > 0 || limitCount > 0) {
      unique = unique.slice(startIdx, limitCount > 0 ? startIdx + limitCount : undefined);
    }
    setRows(unique);

    (async () => {
      for (let i = 0; i < unique.length; i++) {
        try {
          const res = await pixelateCatPhoto(unique[i].photoUrl, {
            gridSize: 48,
            paletteColors: 16,
            outlineStyle: 'tinted',
            preferNeuralAI: true,
            highPrecisionAI: true,
            singleSubjectOnly: true,
          });
          setRows((prev) =>
            prev.map((r, idx) => (idx === i ? { ...r, result: res } : r))
          );
        } catch (err) {
          setRows((prev) =>
            prev.map((r, idx) => (idx === i ? { ...r, error: String(err) } : r))
          );
        }
      }
      setDone(true);
    })();
  }, [cats]);

  return (
    <div style={{ padding: '0.25rem' }}>
      <h1 data-audit-status={done ? 'done' : 'running'} style={{ margin: '0 0 0.45rem', fontSize: '1.1rem' }}>
        Pixelator Accuracy Audit ({rows.filter((r) => r.result).length}/{rows.length}) —{' '}
        {done ? 'COMPLETE' : 'RUNNING...'}
      </h1>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: '0.45rem',
        }}
      >
        {rows.map((r) => (
          <div
            key={r.name}
            style={{
              background: '#fff',
              border: '1.5px solid #251d1a',
              borderRadius: 10,
              padding: '0.4rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: '0.74rem' }}>
              <strong>{r.name}</strong>
              {r.result && (
                <span style={{ fontSize: '0.64rem', fontFamily: 'var(--font-mono)' }}>
                  {r.result.pattern_type} · BG{Math.round(r.result.backgroundRemovedRatio * 100)}% · {r.result.eyesDetectedCount}e
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 5, alignItems: 'center', justifyContent: 'space-between' }}>
              <img
                src={r.photoUrl}
                alt={r.name}
                style={{ width: 92, height: 92, objectFit: 'contain', background: '#eee', borderRadius: 6 }}
              />
              {r.result ? (
                <>
                  <img
                    src={r.result.cutoutDataUrl}
                    alt={`${r.name} cutout`}
                    style={{ width: 92, height: 92, objectFit: 'contain', background: '#ddd', borderRadius: 6 }}
                  />
                  <img
                    src={r.result.pixelatedDataUrl}
                    alt={`${r.name} pixel`}
                    style={{
                      width: 92,
                      height: 92,
                      objectFit: 'contain',
                      imageRendering: 'pixelated',
                      background:
                        'repeating-conic-gradient(#efe7da 0% 25%, #fffdf9 0% 50%) 50% / 10px 10px',
                      borderRadius: 6,
                      border: '1.5px solid #c96f4a',
                    }}
                  />
                </>
              ) : (
                <span style={{ fontSize: '0.72rem' }}>{r.error ?? 'Processing...'}</span>
              )}
            </div>
            {r.result && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4, fontSize: '0.62rem', fontFamily: 'var(--font-mono)' }}>
                {r.result.clusters.slice(0, 3).map((c, i) => (
                  <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 4px', background: '#f5efe6', borderRadius: 4 }}>
                    <span style={{ width: 8, height: 8, background: c.hex, border: '1px solid #000', borderRadius: 2 }} />
                    {c.hex} {Math.round(c.share * 100)}%
                  </span>
                ))}
                {r.result.eye_hex && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 4px', background: '#e5f4ea', borderRadius: 4 }}>
                    <span style={{ width: 8, height: 8, background: r.result.eye_hex, border: '1px solid #000', borderRadius: '50%' }} />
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
