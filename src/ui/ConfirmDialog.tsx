import { useEffect, useRef, type ReactNode } from 'react';

interface SheetProps {
  label: string;
  /** Escape, the back gesture and a tap outside. */
  onClose: () => void;
  role?: 'dialog' | 'alertdialog';
  /** Nearly full height, so a field at its top stays above the on-screen keyboard. */
  tall?: boolean;
  children: ReactNode;
}

/** A modal sheet at the bottom of the screen, under the thumb. Mounted means open. */
export function Sheet({ label, onClose: onCancel, role = 'dialog', tall = false, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      role={role}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => {
        // The dialog box itself has no padding, so a click that lands on it is a click on the backdrop.
        if (event.target === event.currentTarget) onCancel();
      }}
      className={`fixed inset-x-0 top-auto bottom-0 m-0 mx-auto w-full max-w-md overflow-y-auto rounded-t-2xl border border-b-0 border-zinc-700 bg-zinc-900 p-0 text-zinc-100 outline-none backdrop:bg-black/60 ${
        tall ? 'h-[calc(100dvh-3rem)] max-h-none' : 'max-h-[85dvh]'
      }`}
    >
      <div className="space-y-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  );
}

/** A question that has to be answered before anything else. Closing it any way means "no". */
export function ConfirmDialog({ label, onCancel, children }: { label: string; onCancel: () => void; children: ReactNode }) {
  return (
    <Sheet label={label} onClose={onCancel} role="alertdialog">
      {children}
    </Sheet>
  );
}
