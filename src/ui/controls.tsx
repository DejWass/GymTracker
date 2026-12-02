import type { ButtonHTMLAttributes, InputHTMLAttributes } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' };

export function Button({ variant = 'primary', className = '', ...props }: ButtonProps) {
  const look =
    variant === 'primary'
      ? 'bg-emerald-500 text-zinc-950 active:bg-emerald-400 disabled:bg-zinc-700 disabled:text-zinc-400'
      : 'border border-zinc-700 text-zinc-200 active:bg-zinc-800';
  return (
    <button
      {...props}
      className={`min-h-12 w-full rounded-xl px-4 text-base font-semibold transition-colors ${look} ${className}`}
    />
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string };

export function Field({ label, hint, id, ...props }: FieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-zinc-300">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={hintId}
        {...props}
        className="min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-base text-zinc-100 placeholder:text-zinc-500"
      />
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-zinc-400">
          {hint}
        </p>
      )}
    </div>
  );
}

export function ErrorNote({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
      {children}
    </p>
  );
}
