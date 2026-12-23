'use client';

import { useEffect, useRef } from 'react';
import Button from './Button';

/** Small confirmation dialog (kick, leave room, switch nation). Focus starts on the safe choice. */
export default function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
      cancelRef.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      aria-describedby={body ? 'confirm-body' : undefined}
      onClose={() => (opener.current as HTMLElement | null)?.focus?.()}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="menu-ask m-auto w-[min(92vw,520px)] p-7"
    >
      {open && (
        <div className="flex flex-col gap-4">
          <h2 id="confirm-title">
            {title}
          </h2>
          {body && (
            <p id="confirm-body" className="text-[15px] leading-snug text-[var(--text)]">
              {body}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button ref={cancelRef} variant="secondary" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button variant={danger ? 'danger' : 'secondary'} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
