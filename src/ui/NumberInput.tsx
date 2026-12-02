import { useState } from 'react';
import { formatNumber } from '../lib/numbers';

interface Props {
  label: string;
  value: number | null;
  parse: (text: string) => number | null;
  onCommit: (value: number | null) => void;
  placeholder?: string;
  decimal?: boolean;
  disabled?: boolean;
}

/** Text input with a numeric keypad. Keeps what the user typed; commits only valid numbers (or empty). */
export function NumberInput({ label, value, parse, onCommit, placeholder, decimal = false, disabled }: Props) {
  const [text, setText] = useState(() => formatNumber(value));
  const [seen, setSeen] = useState(value);

  // The value changed from outside (e.g. adopted from the previous workout): show it.
  if (value !== seen) {
    setSeen(value);
    if (parse(text) !== value) setText(formatNumber(value));
  }

  const invalid = text.trim() !== '' && parse(text) === null;

  return (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      type="text"
      inputMode={decimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      enterKeyHint="done"
      disabled={disabled}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (next.trim() === '') onCommit(null);
        else {
          const parsed = parse(next);
          if (parsed !== null) onCommit(parsed);
        }
      }}
      className="min-h-12 w-full min-w-0 rounded-xl border border-zinc-700 bg-zinc-950 px-1 text-center text-lg tabular-nums text-zinc-100 placeholder:text-zinc-600 disabled:opacity-50 aria-invalid:border-red-500"
    />
  );
}
