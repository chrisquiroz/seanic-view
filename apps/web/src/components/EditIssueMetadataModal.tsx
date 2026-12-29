import { Loader2, Lock, Save, Unlock, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Issue } from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';
import { TagListInput } from './TagListInput';

interface EditIssueMetadataModalProps {
  open: boolean;
  issue: Issue;
  onSaved: (updated: Issue) => void;
  onClose: () => void;
}

export function EditIssueMetadataModal({
  open,
  issue,
  onSaved,
  onClose,
}: EditIssueMetadataModalProps) {
  const [title, setTitle] = useState(issue.title);
  const [issueNumberText, setIssueNumberText] = useState(issue.issueNumberText ?? '');
  const [issueNumberSort, setIssueNumberSort] = useState(
    issue.issueNumberSort !== null ? String(issue.issueNumberSort) : ''
  );
  const [sortTouched, setSortTouched] = useState(false);
  const [volume, setVolume] = useState(issue.volume !== null ? String(issue.volume) : '');
  const [year, setYear] = useState(issue.year !== null ? String(issue.year) : '');
  const [releaseDate, setReleaseDate] = useState(issue.releaseDate ?? '');
  const [writer, setWriter] = useState(issue.writer ?? '');
  const [penciller, setPenciller] = useState(issue.penciller ?? '');
  const [publisher, setPublisher] = useState(issue.publisher ?? '');
  const [summary, setSummary] = useState(issue.summary ?? '');
  const [characters, setCharacters] = useState<string[]>(issue.characters);
  const [teams, setTeams] = useState<string[]>(issue.teams);
  const [storyArcs, setStoryArcs] = useState<string[]>(issue.storyArcs);
  const [tags, setTags] = useState<string[]>(issue.tags);
  const [metadataLocked, setMetadataLocked] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(issue.title);
    setIssueNumberText(issue.issueNumberText ?? '');
    setIssueNumberSort(issue.issueNumberSort !== null ? String(issue.issueNumberSort) : '');
    setSortTouched(false);
    setVolume(issue.volume !== null ? String(issue.volume) : '');
    setYear(issue.year !== null ? String(issue.year) : '');
    setReleaseDate(issue.releaseDate ?? '');
    setWriter(issue.writer ?? '');
    setPenciller(issue.penciller ?? '');
    setPublisher(issue.publisher ?? '');
    setSummary(issue.summary ?? '');
    setCharacters(issue.characters);
    setTeams(issue.teams);
    setStoryArcs(issue.storyArcs);
    setTags(issue.tags);
    setMetadataLocked(true);
    setError(null);
  }, [open, issue]);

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
      setError('Issue title is required.');
      return;
    }

    let parsedVolume: number | null = null;
    if (volume.trim()) {
      const n = Number.parseInt(volume.trim(), 10);
      if (!Number.isFinite(n) || n < 0 || n > 10000) {
        setError('Volume must be a valid non-negative integer.');
        return;
      }
      parsedVolume = n;
    }

    let parsedYear: number | null = null;
    if (year.trim()) {
      const n = Number.parseInt(year.trim(), 10);
      if (!Number.isFinite(n) || n < 1800 || n > 2150) {
        setError('Year must be between 1800 and 2150.');
        return;
      }
      parsedYear = n;
    }

    let explicitSort: number | null | undefined = undefined;
    if (sortTouched) {
      if (issueNumberSort.trim() === '') {
        explicitSort = null;
      } else {
        const n = Number.parseFloat(issueNumberSort.trim());
        if (!Number.isFinite(n)) {
          setError('Sort key must be a valid number.');
          return;
        }
        explicitSort = n;
      }
    }

    setSaving(true);
    setError(null);
    try {
      const res = await api.admin.catalog.updateIssueMetadata(issue.id, {
        title: title.trim(),
        issueNumberText: issueNumberText.trim() || null,
        ...(explicitSort !== undefined ? { issueNumberSort: explicitSort } : {}),
        volume: parsedVolume,
        year: parsedYear,
        releaseDate: releaseDate.trim() || null,
        writer: writer.trim() || null,
        penciller: penciller.trim() || null,
        publisher: publisher.trim() || null,
        summary: summary.trim() || null,
        characters,
        teams,
        storyArcs,
        tags,
        metadataLocked,
      });
      onSaved(res.issue);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save issue metadata');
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
      aria-label={`Edit metadata for ${issue.title}`}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="sv-panel sv-panel-enter flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-line bg-card shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate font-display text-base font-semibold text-ink">
              Edit Issue Metadata
            </h2>
            <p className="truncate text-xs text-ink-muted">{issue.fileName}</p>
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
            <div className="sm:col-span-2">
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
                Issue Number <span className="font-normal text-ink-subtle">(e.g. 1, 0.5, Annual 1)</span>
              </label>
              <input
                type="text"
                value={issueNumberText}
                onChange={(e) => setIssueNumberText(e.target.value)}
                placeholder="1"
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                Numeric Sort Key{' '}
                <span className="font-normal text-ink-subtle">(auto from Issue #)</span>
              </label>
              <input
                type="number"
                step="any"
                value={issueNumberSort}
                onChange={(e) => {
                  setSortTouched(true);
                  setIssueNumberSort(e.target.value);
                }}
                placeholder="Auto"
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">Volume</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={volume}
                  onChange={(e) => setVolume(e.target.value)}
                  placeholder="1"
                  className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">Year</label>
                <input
                  type="number"
                  min={1800}
                  max={2150}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="1991"
                  className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">Release Date</label>
              <input
                type="text"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                placeholder="YYYY-MM-DD"
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">Writer</label>
              <input
                type="text"
                value={writer}
                onChange={(e) => setWriter(e.target.value)}
                placeholder="e.g., Stan Lee, Brian K. Vaughan"
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">Penciller / Artist</label>
              <input
                type="text"
                value={penciller}
                onChange={(e) => setPenciller(e.target.value)}
                placeholder="e.g., Jim Lee, Ryan Ottley"
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-ink-muted">Publisher</label>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="e.g., Marvel Comics, Image Comics"
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-ink-muted">Summary</label>
            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Issue synopsis…"
              className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs leading-relaxed text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
            />
          </div>

          <TagListInput label="Characters" value={characters} onChange={setCharacters} />
          <TagListInput label="Teams" value={teams} onChange={setTeams} />
          <TagListInput label="Story Arcs" value={storyArcs} onChange={setStoryArcs} />
          <TagListInput label="Tags & Genres" value={tags} onChange={setTags} />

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
                  When locked, rescans and Metron/Comic Vine runs preserve your manual edits on this
                  issue.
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
