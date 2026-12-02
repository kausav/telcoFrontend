import { useEffect, useState } from 'react';

export const FIELD = 'h-8 w-full min-w-0 border border-[#0B0B0C]/20 rounded-xs bg-white px-2 text-[13px] text-[#0B0B0C] placeholder:text-[#0B0B0C]/40 focus-techm disabled:opacity-50';

/**
 * A text box that applies its value when the person leaves it or presses Enter (Escape puts the old value back). Editing a model
 * is recorded for undo one change at a time, not one keystroke at a time.
 */
export function TextField({ value, onCommit, label, placeholder, list, className = '', multiline = false, disabled }: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  placeholder?: string;
  list?: string;
  className?: string;
  multiline?: boolean;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => { if (draft !== value) onCommit(draft); };
  const shared = {
    value: draft,
    'aria-label': label,
    placeholder,
    disabled,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: commit,
  };
  if (multiline) {
    return (
      <textarea
        {...shared}
        rows={2}
        onKeyDown={e => { if (e.key === 'Escape') setDraft(value); }}
        className={`${FIELD} h-auto py-1.5 resize-y select-text ${className}`}
      />
    );
  }
  return (
    <input
      {...shared}
      type="text"
      list={list}
      autoComplete="off"
      spellCheck={false}
      onKeyDown={e => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { setDraft(value); (e.target as HTMLInputElement).blur(); }
      }}
      className={`${FIELD} select-text ${className}`}
    />
  );
}

/** A checkbox with its words beside it (the words are also its accessible name). */
export function Check({ checked, onChange, text, title }: { checked: boolean; onChange: (checked: boolean) => void; text: string; title?: string }) {
  return (
    <label title={title ?? text} className="inline-flex items-center gap-1.5 text-[12px] cursor-pointer">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="w-3.5 h-3.5 accent-[#E31837] cursor-pointer focus-techm" />
      {text}
    </label>
  );
}
