import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A question that has to be answered before anything else: a modal sheet at the bottom, under the thumb.
 * Mounted means open. Escape, the back gesture and a tap outside all mean "no".
 */
export function ConfirmDialog({ label, onCancel, children }: { label: string; onCancel: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => {
        // The dialog box itself has no padding, so a click that lands on it is a click on the backdrop.
        if (event.target === event.currentTarget) onCancel();
      }}
      className="fixed inset-x-0 top-auto bottom-0 m-0 mx-auto w-full max-w-md rounded-t-2xl border border-b-0 border-zinc-700 bg-zinc-900 p-0 text-zinc-100 backdrop:bg-black/60"
    >
      <div className="space-y-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  );
}
