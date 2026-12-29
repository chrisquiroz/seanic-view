import { Loader2, Lock, Save, Unlock, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { MediaType, Series } from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';
import { TagListInput } from './TagListInput';

interface EditSeriesMetadataModalProps {
  open: boolean;
  series: Series;
  franchiseSuggestions?: string[];
  onSaved: (updated: Series) => void;
  onClose: () => void;
}

export function EditSeriesMetadataModal({
  open,
  series,
  franchiseSuggestions = [],
  onSaved,
  onClose,
}: EditSeriesMetadataModalProps) {
  const [title, setTitle] = useState(series.title);
  const [sortTitle, setSortTitle] = useState(series.sortTitle);
  const [sortTitleTouched, setSortTitleTouched] = useState(false);
  const [franchiseGroup, setFranchiseGroup] = useState(series.franchiseGroup ?? '');
  const [mediaType, setMediaType] = useState<MediaType>(series.mediaType);
  const [publisher, setPublisher] = useState(series.publisher ?? '');
  const [startYear, setStartYear] = useState(series.startYear !== null ? String(series.startYear) : '');
  const [releaseDate, setReleaseDate] = useState(series.releaseDate ?? '');
  const [summary, setSummary] = useState(series.summary ?? '');
  const [characters, setCharacters] = useState<string[]>(series.characters);
  const [teams, setTeams] = useState<string[]>(series.teams);
  const [storyArcs, setStoryArcs] = useState<string[]>(series.storyArcs);
  const [metadataLocked, setMetadataLocked] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(series.title);
    setSortTitle(series.sortTitle);
    setSortTitleTouched(false);
    setFranchiseGroup(series.franchiseGroup ?? '');
    setMediaType(series.mediaType);
    setPublisher(series.publisher ?? '');
    setStartYear(series.startYear !== null ? String(series.startYear) : '');
    setReleaseDate(series.releaseDate ?? '');
    setSummary(series.summary ?? '');
    setCharacters(series.characters);
    setTeams(series.teams);
    setStoryArcs(series.storyArcs);
    setMetadataLocked(true);
    setError(null);
  }, [open, series]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Series title is required.');
      return;
    }

    let parsedYear: number | null = null;
    if (startYear.trim()) {
      const n = Number.parseInt(startYear.trim(), 10);
      if (!Number.isFinite(n) || n < 1800 || n > 2150) {
        setError('Start year must be between 1800 and 2150.');
        return;
      }
      parsedYear = n;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        title: title.trim(),
        ...(sortTitleTouched && sortTitle.trim() ? { sortTitle: sortTitle.trim() } : {}),
        franchiseGroup: franchiseGroup.trim() || null,
        mediaType,
        publisher: publisher.trim() || null,
        startYear: parsedYear,
        releaseDate: releaseDate.trim() || null,
        summary: summary.trim() || null,
        characters,
        teams,
        storyArcs,
        metadataLocked,
      };
      const res = await api.admin.catalog.updateSeriesMetadata(series.id, payload);
      onSaved(res.series);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save series metadata');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={() => !saving && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={`Edit metadata for ${series.title}`}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="sv-panel sv-panel-enter flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-line bg-card shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate font-display text-base font-semibold text-ink">
              Edit Series Metadata
            </h2>
            <p className="truncate text-xs text-ink-muted">{series.folderPath}</p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
              {error}
            </div>
          )}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                Sort Title <span className="font-normal text-ink-subtle">(optional)</span>
              </label>
              <input
                type="text"
                value={sortTitle}
                onChange={(e) => {
                  setSortTitleTouched(true);
                  setSortTitle(e.target.value);
                }}
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                Franchise Group
              </label>
              <input
                type="text"
                list="sv-franchise-suggestions"
                value={franchiseGroup}
                onChange={(e) => setFranchiseGroup(e.target.value)}
                placeholder="e.g., Spider-Man, TMNT, Batman"
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
              {franchiseSuggestions.length > 0 && (
                <datalist id="sv-franchise-suggestions">
                  {franchiseSuggestions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">Media Type</label>
              <select
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as MediaType)}
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="COMIC">Comic Book</option>
                <option value="STRIP">Comic Strip</option>
                <option value="MAGAZINE">Magazine</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">Publisher</label>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="e.g., Marvel Comics, DC Comics, IDW"
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">Start Year</label>
                <input
                  type="number"
                  min={1800}
                  max={2150}
                  value={startYear}
                  onChange={(e) => setStartYear(e.target.value)}
                  placeholder="2003"
                  className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                  Release Date
                </label>
                <input
                  type="text"
                  value={releaseDate}
                  onChange={(e) => setReleaseDate(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-ink-muted">Summary</label>
            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Series overview or notes…"
              className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs leading-relaxed text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
            />
          </div>

          <TagListInput label="Characters" value={characters} onChange={setCharacters} />
          <TagListInput label="Teams" value={teams} onChange={setTeams} />
          <TagListInput label="Story Arcs" value={storyArcs} onChange={setStoryArcs} />

          {/* Lock toggle */}
          <div className="flex items-center justify-between gap-4 rounded-md border border-line bg-obsidian/70 px-3.5 py-3">
            <div className="flex items-start gap-2.5">
              {metadataLocked ? (
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" />
              ) : (
                <Unlock className="mt-0.5 h-4 w-4 shrink-0 text-ink-subtle" />
              )}
              <div>
                <p className="text-xs font-semibold text-ink">
                  Lock against scanner & auto-scraper overwrites
                </p>
                <p className="text-[11px] text-ink-subtle">
                  When locked, rescans and Metron/Comic Vine runs preserve your edits until you unlock
                  this series.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={metadataLocked}
              onClick={() => setMetadataLocked((v) => !v)}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                metadataLocked ? 'bg-accent' : 'bg-line-strong'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  metadataLocked ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line bg-obsidian/50 px-5 py-3.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-md border border-line bg-card px-3.5 py-2 text-xs font-medium text-ink-muted hover:text-ink"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Metadata
          </button>
        </div>
      </form>
    </div>
  );
}
