import { Plus, X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';

interface TagListInputProps {
  label: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}

export function TagListInput({
  label,
  value,
  onChange,
  placeholder = 'Type a name and press Enter or comma…',
}: TagListInputProps) {
  const [draft, setDraft] = useState('');

  const addTokens = (raw: string) => {
    const parts = raw
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (parts.length === 0) return;

    const existingKeys = new Set(value.map((v) => v.toLowerCase()));
    const next = [...value];
    for (const part of parts) {
      const k = part.toLowerCase();
      if (!existingKeys.has(k)) {
        existingKeys.add(k);
        next.push(part);
      }
    }
    onChange(next);
  };

  const commitDraft = () => {
    if (!draft.trim()) return;
    addTokens(draft);
    setDraft('');
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commitDraft();
    } else if (e.key === 'Backspace' && draft.length === 0 && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const removeAt = (idx: number) => {
    onChange(value.filter((_, i) => i !== idx));
  };

  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-ink-muted">{label}</label>
      <div className="rounded-xl border border-line bg-obsidian p-2 focus-within:border-accent">
        {value.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {value.map((tag, idx) => (
              <span
                key={`${tag}-${idx}`}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2.5 py-0.5 text-xs text-ink"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => removeAt(idx)}
                  aria-label={`Remove ${tag}`}
                  className="rounded-full p-0.5 text-ink-subtle hover:bg-card-hover hover:text-ink"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => {
              const nextVal = e.target.value;
              if (nextVal.includes(',')) {
                addTokens(nextVal);
                setDraft('');
              } else {
                setDraft(nextVal);
              }
            }}
            onKeyDown={handleKeyDown}
            onBlur={commitDraft}
            placeholder={placeholder}
            className="w-full bg-transparent px-1.5 py-1 text-xs text-ink placeholder:text-ink-subtle focus:outline-none"
          />
          {draft.trim().length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commitDraft();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent-soft px-2 py-1 text-[11px] font-medium text-accent-text hover:bg-accent hover:text-accent-fg"
            >
              <Plus className="h-3 w-3" />
              Add
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
