import { useRef, useState } from 'react';
import {
  Camera,
  Eraser,
  Paintbrush,
  Pipette,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { VisualConfig } from '../../types/cat';
import { rgbToHex } from '../../engine/spriteCompositor';
import {
  analyzeCatPixels,
  applyMaskBrushStroke,
  prepareCatPhotoSession,
  refineNeuralCatMask,
  renderPixelatedCatFromSession,
  type OutlineStyle,
  type PixelatedCatResult,
  type PreparedCatSession,
} from '../../engine/catPixelator';

export type AnalyzedPhotoResult = PixelatedCatResult;

// Re-export pure RGBA cat-only analyzer under existing name for compatibility & unit tests
export function analyzeImagePixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  bgTolerance = 54
) {
  return analyzeCatPixels(data, width, height, bgTolerance);
}

interface PhotoColorAnalyzerProps {
  visual: VisualConfig;
  onAnalyzed: (result: AnalyzedPhotoResult, file?: File) => void;
  onPickHex?: (target: 'primary_hex' | 'secondary_hex' | 'eye_hex', hex: string) => void;
  onToggleUseCutout?: (useCutout: boolean) => void;
}

type CanvasTool = 'eyedropper' | 'keep' | 'erase';

export function PhotoColorAnalyzer({
  visual,
  onAnalyzed,
  onPickHex,
  onToggleUseCutout,
}: PhotoColorAnalyzerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sessionRef = useRef<PreparedCatSession | null>(null);
  const lastFileRef = useRef<File | undefined>(undefined);
  const brushingRef = useRef(false);

  const [lastResult, setLastResult] = useState<AnalyzedPhotoResult | null>(null);
  const [gridSize, setGridSize] = useState<24 | 32 | 48 | 64>(48);
  const [paletteColors, setPaletteColors] = useState<0 | 8 | 12 | 16 | 24>(16);
  const [outlineStyle, setOutlineStyle] = useState<OutlineStyle>('tinted');
  const [singleSubjectOnly, setSingleSubjectOnly] = useState(true);
  const [bgTolerance, setBgTolerance] = useState(54);

  const [tool, setTool] = useState<CanvasTool>('eyedropper');
  const [brushRadius, setBrushRadius] = useState(0.06);
  const [pickTarget, setPickTarget] = useState<'primary_hex' | 'secondary_hex' | 'eye_hex'>('primary_hex');
  const [pickedFeedback, setPickedFeedback] = useState<string | null>(null);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cacheEyedropperSource = (previewUrl: string) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 200;
      c.height = 200;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, 200, 200);
        sourceCanvasRef.current = c;
      }
    };
    img.src = previewUrl;
  };

  const reRenderFromSession = (overrides?: {
    grid?: 24 | 32 | 48 | 64;
    palette?: 0 | 8 | 12 | 16 | 24;
    outline?: OutlineStyle;
    tol?: number;
  }) => {
    const session = sessionRef.current;
    if (!session) return;
    const res = renderPixelatedCatFromSession(session, {
      gridSize: overrides?.grid ?? gridSize,
      paletteColors: overrides?.palette ?? paletteColors,
      outlineStyle: overrides?.outline ?? outlineStyle,
      bgTolerance: overrides?.tol ?? bgTolerance,
    });
    setLastResult(res);
    onAnalyzed(res, lastFileRef.current);
  };

  const runFullPipeline = async (
    src: File | string,
    opts?: {
      preferNeural?: boolean;
      file?: File;
      singleOnly?: boolean;
    }
  ) => {
    setBusy(true);
    setProgressText('Loading high-res photo...');
    try {
      const session = await prepareCatPhotoSession(src, {
        bgTolerance,
        preferNeuralAI: opts?.preferNeural ?? true,
        highPrecisionAI: true,
        singleSubjectOnly: opts?.singleOnly ?? singleSubjectOnly,
        onProgress: (stage) => setProgressText(stage),
      });
      sessionRef.current = session;
      if (opts?.file !== undefined) lastFileRef.current = opts.file;
      cacheEyedropperSource(session.previewDataUrl);
      const res = renderPixelatedCatFromSession(session, {
        gridSize,
        paletteColors,
        outlineStyle,
        bgTolerance,
      });
      setLastResult(res);
      onAnalyzed(res, opts?.file ?? lastFileRef.current);
    } finally {
      setBusy(false);
      setProgressText(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await runFullPipeline(file, { file, preferNeural: true });
  };

  const handleEyedropperClick = (e: React.MouseEvent<HTMLImageElement>) => {
    const hidden = sourceCanvasRef.current;
    if (!hidden) return;
    const ctx = hidden.getContext('2d');
    if (!ctx) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = Math.max(0, Math.min(199, Math.floor(((e.clientX - rect.left) / rect.width) * 200)));
    const py = Math.max(0, Math.min(199, Math.floor(((e.clientY - rect.top) / rect.height) * 200)));
    const d = ctx.getImageData(px, py, 1, 1).data;
    const hex = rgbToHex({ r: d[0], g: d[1], b: d[2] });
    onPickHex?.(pickTarget, hex);
    const label =
      pickTarget === 'primary_hex' ? 'Primary Coat' : pickTarget === 'secondary_hex' ? 'Secondary' : 'Eye Color';
    setPickedFeedback(`Picked ${hex} for ${label}!`);
  };

  const paintCutoutAtPointer = (e: React.PointerEvent<HTMLImageElement>) => {
    const session = sessionRef.current;
    if (!session || tool === 'eyedropper') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    applyMaskBrushStroke(session, normX, normY, brushRadius, tool === 'keep');
    reRenderFromSession();
  };

  const handleToggleSingleSubject = (nextSingle: boolean) => {
    setSingleSubjectOnly(nextSingle);
    const session = sessionRef.current;
    if (!session || !session.usedNeuralAI) return;
    const nextMask = refineNeuralCatMask(
      session.originalRgba,
      session.alphaMatte,
      session.width,
      session.height,
      nextSingle
    );
    session.initialCatMask = new Uint8Array(nextMask);
    session.catMask = new Uint8Array(nextMask);
    reRenderFromSession();
  };

  const runSamplePhoto = async (kind: 'black_green_bg' | 'tabby' | 'calico' | 'tuxedo') => {
    const sample = document.createElement('canvas');
    sample.width = 160;
    sample.height = 160;
    const sctx = sample.getContext('2d');
    if (!sctx) return;

    if (kind === 'black_green_bg') {
      sctx.fillStyle = '#38A348';
      sctx.fillRect(0, 0, 160, 160);
      const grad = sctx.createRadialGradient(66, 62, 6, 80, 82, 54);
      grad.addColorStop(0, '#55575F');
      grad.addColorStop(0.4, '#212126');
      grad.addColorStop(1, '#141418');
      sctx.fillStyle = grad;
      sctx.beginPath();
      sctx.moveTo(54, 48);
      sctx.lineTo(62, 18);
      sctx.lineTo(75, 40);
      sctx.lineTo(85, 40);
      sctx.lineTo(98, 18);
      sctx.lineTo(106, 48);
      sctx.closePath();
      sctx.fill();
      sctx.beginPath();
      sctx.ellipse(80, 96, 36, 44, 0, 0, Math.PI * 2);
      sctx.fill();
      sctx.beginPath();
      sctx.arc(80, 56, 26, 0, Math.PI * 2);
      sctx.fill();
      // Bright mint-green eyes with crisp dark vertical slit pupils!
      sctx.fillStyle = '#6ED691';
      sctx.fillRect(64, 50, 10, 8);
      sctx.fillRect(86, 50, 10, 8);
      sctx.fillStyle = '#111114';
      sctx.fillRect(68, 50, 3, 8);
      sctx.fillRect(90, 50, 3, 8);
    } else if (kind === 'tabby') {
      sctx.fillStyle = '#7AA8C7';
      sctx.fillRect(0, 0, 160, 160);
      sctx.save();
      sctx.beginPath();
      sctx.ellipse(80, 86, 42, 50, 0, 0, Math.PI * 2);
      sctx.clip();
      sctx.fillStyle = '#E07A2E';
      sctx.fillRect(0, 0, 160, 160);
      sctx.fillStyle = '#8F3F10';
      for (let x = 0; x < 160; x += 9) sctx.fillRect(x, 0, 4, 160);
      sctx.restore();
    } else if (kind === 'calico') {
      sctx.fillStyle = '#53A66B';
      sctx.fillRect(0, 0, 160, 160);
      sctx.save();
      sctx.beginPath();
      sctx.ellipse(80, 86, 42, 50, 0, 0, Math.PI * 2);
      sctx.clip();
      sctx.fillStyle = '#F7F1E6';
      sctx.fillRect(0, 0, 160, 160);
      sctx.fillStyle = '#D97B34';
      sctx.fillRect(32, 30, 54, 60);
      sctx.fillStyle = '#262224';
      sctx.fillRect(80, 68, 50, 62);
      sctx.restore();
    } else {
      sctx.fillStyle = '#4B9E5C';
      sctx.fillRect(0, 0, 160, 160);
      sctx.save();
      sctx.beginPath();
      sctx.ellipse(80, 86, 42, 50, 0, 0, Math.PI * 2);
      sctx.clip();
      sctx.fillStyle = '#1C1C22';
      sctx.fillRect(0, 0, 160, 160);
      sctx.fillStyle = '#F5F2EC';
      sctx.fillRect(58, 76, 44, 64);
      sctx.restore();
    }

    await runFullPipeline(sample.toDataURL('image/png'), { preferNeural: false });
  };

  return (
    <div
      style={{
        padding: '1rem',
        borderRadius: 14,
        background: 'var(--bg-warm)',
        border: '2px dashed var(--border-strong)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Wand2 size={17} aria-hidden="true" />
            Precision Cat-Only AI Pixelator (CIELAB + Eye/Marking Preservation)
          </div>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            Uses high-res FP16 AI segmentation, edge spill decontamination, pupil-verified eye
            preservation, and perceptual CIELAB mode quantization to pixelate{' '}
            <strong>only the exact cat</strong>—plus live Keep/Erase brush touch-up.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            id="cat-photo-upload"
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="visually-hidden"
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            <Camera size={15} aria-hidden="true" />
            {busy ? progressText ?? 'Pixelating Cat...' : 'Upload Rescue Photo'}
          </button>
        </div>
      </div>

      {/* Precision Controls: Grid, Colors, Outline, Samples */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.5rem',
          marginTop: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 700 }}>Grid:</span>
            {([24, 32, 48, 64] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                className={`filter-pill ${gridSize === sz ? 'active' : ''}`}
                style={{ minHeight: 26, padding: '0.08rem 0.45rem', fontSize: '0.72rem' }}
                onClick={() => {
                  setGridSize(sz);
                  reRenderFromSession({ grid: sz });
                }}
              >
                {sz}×{sz}
              </button>
            ))}
          </div>

          <div style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 700 }}>Colors:</span>
            {([8, 12, 16, 24, 0] as const).map((c) => (
              <button
                key={c}
                type="button"
                className={`filter-pill ${paletteColors === c ? 'active' : ''}`}
                style={{ minHeight: 26, padding: '0.08rem 0.45rem', fontSize: '0.72rem' }}
                onClick={() => {
                  setPaletteColors(c);
                  reRenderFromSession({ palette: c });
                }}
              >
                {c === 0 ? 'Exact' : c}
              </button>
            ))}
          </div>

          <div style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 700 }}>Outline:</span>
            {(
              [
                ['tinted', 'Tinted'],
                ['ink', 'Ink'],
                ['none', 'Off'],
              ] as const
            ).map(([st, lbl]) => (
              <button
                key={st}
                type="button"
                className={`filter-pill ${outlineStyle === st ? 'active' : ''}`}
                style={{ minHeight: 26, padding: '0.08rem 0.45rem', fontSize: '0.72rem' }}
                onClick={() => {
                  setOutlineStyle(st);
                  reRenderFromSession({ outline: st });
                }}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
            <Sparkles size={13} style={{ verticalAlign: 'middle' }} /> Quick tests:
          </span>
          {(
            [
              ['black_green_bg', 'Black (Green BG)'],
              ['tabby', 'Tabby'],
              ['calico', 'Calico'],
              ['tuxedo', 'Tuxedo'],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ minHeight: 26, fontSize: '0.72rem', padding: '0.1rem 0.48rem' }}
              disabled={busy}
              onClick={() => void runSamplePhoto(id)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {lastResult && (
        <div
          style={{
            marginTop: '0.9rem',
            paddingTop: '0.85rem',
            borderTop: '1.5px solid var(--border-soft)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
          }}
        >
          {/* Surgical Interactive Mask Brush & Eyedropper Toolbar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.32rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setTool('eyedropper')}
                className={`filter-pill ${tool === 'eyedropper' ? 'active' : ''}`}
                style={{ minHeight: 28, padding: '0.12rem 0.52rem', fontSize: '0.73rem', gap: 4 }}
              >
                <Pipette size={13} aria-hidden="true" />
                Pick Color
              </button>
              <button
                type="button"
                onClick={() => setTool('keep')}
                className={`filter-pill ${tool === 'keep' ? 'active' : ''}`}
                style={{ minHeight: 28, padding: '0.12rem 0.52rem', fontSize: '0.73rem', gap: 4 }}
                title="Paint on the Cat Cutout image to keep any missed paw, ear, or tail"
              >
                <Paintbrush size={13} aria-hidden="true" />
                Keep Cat (+)
              </button>
              <button
                type="button"
                onClick={() => setTool('erase')}
                className={`filter-pill ${tool === 'erase' ? 'active' : ''}`}
                style={{ minHeight: 28, padding: '0.12rem 0.52rem', fontSize: '0.73rem', gap: 4 }}
                title="Paint on the Cat Cutout image to erase any stray blanket, toy, or second cat"
              >
                <Eraser size={13} aria-hidden="true" />
                Erase BG (-)
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ minHeight: 28, padding: '0.1rem 0.45rem', fontSize: '0.72rem' }}
                onClick={() => {
                  const s = sessionRef.current;
                  if (s) {
                    s.catMask = new Uint8Array(s.initialCatMask);
                    reRenderFromSession();
                  }
                }}
              >
                <RotateCcw size={12} aria-hidden="true" />
                Reset Mask
              </button>
            </div>

            {tool === 'eyedropper' ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.28rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>Target:</span>
                {(
                  [
                    ['primary_hex', 'Coat'],
                    ['secondary_hex', 'Pattern'],
                    ['eye_hex', 'Eyes'],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPickTarget(id)}
                    className={`filter-pill ${pickTarget === id ? 'active' : ''}`}
                    style={{ minHeight: 26, padding: '0.08rem 0.45rem', fontSize: '0.72rem' }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            ) : (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 600 }}>
                Brush Size:
                <input
                  type="range"
                  min={0.025}
                  max={0.14}
                  step={0.005}
                  value={brushRadius}
                  onChange={(e) => setBrushRadius(Number(e.target.value))}
                  style={{ width: 82, accentColor: 'var(--accent-terra)' }}
                />
              </label>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.9rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
              <div style={{ textAlign: 'center' }}>
                <img
                  src={lastResult.previewDataUrl}
                  alt="Original rescue photo — click to pick color"
                  onClick={handleEyedropperClick}
                  title="Click anywhere on the cat to sample exact color"
                  style={{
                    width: 112,
                    height: 112,
                    objectFit: 'contain',
                    borderRadius: 10,
                    border: '2px solid var(--ink)',
                    background: '#ede5d8',
                    cursor: 'crosshair',
                    display: 'block',
                  }}
                />
                <span style={{ fontSize: '0.68rem', fontWeight: 600 }}>Original Photo</span>
              </div>

              <div style={{ textAlign: 'center' }}>
                <img
                  src={lastResult.cutoutDataUrl}
                  alt="Isolated exact cat-only silhouette cutout"
                  onClick={(e) => {
                    if (tool === 'eyedropper') handleEyedropperClick(e);
                  }}
                  onPointerDown={(e) => {
                    if (tool === 'eyedropper') return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    brushingRef.current = true;
                    paintCutoutAtPointer(e);
                  }}
                  onPointerMove={(e) => {
                    if (brushingRef.current) paintCutoutAtPointer(e);
                  }}
                  onPointerUp={() => {
                    brushingRef.current = false;
                  }}
                  draggable={false}
                  style={{
                    width: 112,
                    height: 112,
                    objectFit: 'contain',
                    borderRadius: 10,
                    border:
                      tool === 'keep'
                        ? '2.5px solid var(--accent-sage)'
                        : tool === 'erase'
                          ? '2.5px solid #c2362b'
                          : '2px solid var(--accent-sage)',
                    background: '#e5e0d8',
                    cursor: tool === 'eyedropper' ? 'crosshair' : 'cell',
                    touchAction: 'none',
                    display: 'block',
                  }}
                />
                <span style={{ fontSize: '0.68rem', color: 'var(--accent-sage)', fontWeight: 700 }}>
                  {tool === 'keep'
                    ? 'Brush: Keep Cat'
                    : tool === 'erase'
                      ? 'Brush: Erase BG'
                      : lastResult.modelUsed === 'isnet_fp16'
                        ? 'AI FP16 Cat Only'
                        : lastResult.usedNeuralAI
                          ? 'AI Cat Only'
                          : 'Cat Cutout'}
                </span>
              </div>

              <div style={{ textAlign: 'center' }}>
                <img
                  src={lastResult.pixelatedDataUrl}
                  alt={`Exact ${lastResult.gridSize}x${lastResult.gridSize} cat-only pixelated sprite`}
                  style={{
                    width: 112,
                    height: 112,
                    objectFit: 'contain',
                    borderRadius: 10,
                    border: '2px solid var(--accent-terra)',
                    background:
                      'repeating-conic-gradient(#efe7da 0% 25%, #fffdf9 0% 50%) 50% / 14px 14px',
                    imageRendering: 'pixelated',
                    display: 'block',
                  }}
                />
                <span style={{ fontSize: '0.68rem', color: 'var(--accent-terra)', fontWeight: 700 }}>
                  {lastResult.gridSize}×{lastResult.gridSize} Exact Cat
                </span>
              </div>
            </div>

            <div style={{ flex: 1, minWidth: 205 }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '0.2rem' }}>
                Detected Coat:{' '}
                <span style={{ fontFamily: 'var(--font-pixel)', color: 'var(--accent-terra)' }}>
                  {lastResult.pattern_type.replace('_', ' ')}
                </span>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', marginBottom: '0.35rem' }}>
                {lastResult.modelUsed === 'isnet_fp16'
                  ? 'Precision AI (FP16)'
                  : lastResult.usedNeuralAI
                    ? 'Fast AI'
                    : 'Fast Mask'}{' '}
                · BG stripped: {Math.round(lastResult.backgroundRemovedRatio * 100)}%
                {lastResult.lightingFilteredCount > 0
                  ? ` · ${lastResult.lightingFilteredCount} glare shade${lastResult.lightingFilteredCount > 1 ? 's' : ''} filtered`
                  : ''}
                {lastResult.eye_hex ? ` · ${lastResult.eyesDetectedCount} eye(s) ${lastResult.eye_hex}` : ''}
              </div>

              {lastResult.usedNeuralAI && (
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    marginBottom: '0.35rem',
                    marginRight: '0.8rem',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={singleSubjectOnly}
                    onChange={(e) => handleToggleSingleSubject(e.target.checked)}
                    style={{ accentColor: 'var(--accent-sage)' }}
                  />
                  Single primary cat only (drop toys/extra subjects)
                </label>
              )}

              {!lastResult.usedNeuralAI && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  BG Cutoff:
                  <input
                    type="range"
                    min={24}
                    max={92}
                    value={bgTolerance}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setBgTolerance(next);
                      const s = sessionRef.current;
                      if (s) {
                        const alg = analyzeCatPixels(s.originalRgba, s.width, s.height, next);
                        s.catMask = new Uint8Array(alg.catMask);
                        reRenderFromSession({ tol: next });
                      }
                    }}
                    style={{ width: 92, accentColor: 'var(--accent-sage)' }}
                  />
                </label>
              )}

              {onToggleUseCutout && (
                <div>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      marginBottom: '0.45rem',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(visual.use_pixelated_cutout)}
                      onChange={(e) => onToggleUseCutout(e.target.checked)}
                      style={{ accentColor: 'var(--accent-terra)' }}
                    />
                    Use this exact pixelated cat cutout as the shelter &amp; room sprite
                  </label>
                </div>
              )}

              {pickedFeedback && (
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--accent-sage)', marginBottom: '0.3rem' }}>
                  {pickedFeedback}
                </div>
              )}

              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {lastResult.clusters.map((c, idx) => (
                  <button
                    key={`${c.hex}-${idx}`}
                    type="button"
                    onClick={() => {
                      onPickHex?.(pickTarget, c.hex);
                      setPickedFeedback(`Applied ${c.hex}!`);
                    }}
                    title="Click swatch to apply to selected target"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '0.18rem 0.48rem',
                      borderRadius: 8,
                      background: '#fff',
                      border: '1.5px solid var(--border-strong)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.74rem',
                    }}
                  >
                    <span
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 3,
                        background: c.hex,
                        border: '1px solid var(--ink)',
                      }}
                    />
                    {c.hex} ({Math.round(c.share * 100)}%)
                  </button>
                ))}
                {lastResult.eye_hex && (
                  <button
                    type="button"
                    onClick={() => {
                      onPickHex?.('eye_hex', lastResult.eye_hex!);
                      setPickedFeedback(`Applied eye color ${lastResult.eye_hex}!`);
                    }}
                    title="Detected cat eye iris color — click to apply"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '0.18rem 0.48rem',
                      borderRadius: 8,
                      background: '#fff',
                      border: '1.5px solid var(--accent-sage)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.74rem',
                    }}
                  >
                    <span
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: '50%',
                        background: lastResult.eye_hex,
                        border: '1px solid var(--ink)',
                      }}
                    />
                    Eye {lastResult.eye_hex}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
