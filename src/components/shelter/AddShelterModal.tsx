import { useEffect, useId, useRef, useState } from 'react';
import { Building2, Plus, X } from 'lucide-react';
import type { ShelterConfig } from '../../types/cat';

interface AddShelterModalProps {
  open: boolean;
  onClose: () => void;
  onAddShelter: (displayIdOrUrl: string) => Promise<{ shelter: ShelterConfig; catCount: number }>;
}

export function AddShelterModal({ open, onClose, onAddShelter }: AddShelterModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();

  const [input, setInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setError(null);
      if (!dialog.open) dialog.showModal();
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari light-dismiss fallback per Modern Web Guidance
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => onClose();
    dialog.addEventListener('close', handleClose);

    const handleBackdropClick = (event: MouseEvent) => {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };
    dialog.addEventListener('click', handleBackdropClick);

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('click', handleBackdropClick);
    };
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      setError('Please enter a Petfinder shelter ID (e.g. WA735 or OR20) or shelter URL.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onAddShelter(trimmed);
      setInput('');
      dialogRef.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not find that shelter on Petfinder.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="cat-dialog"
      style={{ maxWidth: 520 }}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-inner">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            marginBottom: '0.85rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Building2 size={20} style={{ color: 'var(--accent-terra)' }} aria-hidden="true" />
            <h2 id={titleId} style={{ margin: 0, fontSize: '1.3rem' }}>
              Add Any Cat Shelter
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close add shelter dialog"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <p style={{ margin: '0 0 1rem', fontSize: '0.9rem', color: 'var(--ink-muted)' }}>
          Pull live adoptable cats from any shelter on Petfinder. Paste a shelter’s Petfinder ID
          (like <code>WA735</code> or <code>OR20</code>) or its Petfinder member page URL.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="field">
            <label htmlFor={inputId}>Petfinder Shelter ID or URL</label>
            <span id={hintId} className="field-hint">
              Example: <code>WA735</code>, <code>OR20</code>, or{' '}
              <code>https://www.petfinder.com/member/us/wa/...-wa40/</code>
            </span>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="WA735 or Petfinder shelter URL..."
              aria-describedby={error ? `${hintId} ${errorId}` : hintId}
              aria-invalid={error ? 'true' : undefined}
              autoComplete="off"
              spellCheck={false}
              required
            />
            {error && (
              <div id={errorId} role="alert" className="field-error">
                {error}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem' }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => dialogRef.current?.close()}
              disabled={submitting}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <Plus size={16} aria-hidden="true" />
              {submitting ? 'Looking up shelter...' : 'Add & Sync Shelter'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
