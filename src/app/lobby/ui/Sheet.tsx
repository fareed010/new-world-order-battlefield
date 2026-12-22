'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Native modal <dialog>: a bottom sheet under 640 px, a right drawer above. showModal() makes the page
 * inert and traps focus; Esc closes; focus returns to the opener.
 */
export default function Sheet({
  open,
  onClose,
  title,
  titleId,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  titleId: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={(e) => {
        // React also calls this for a dialog inside the sheet (Remove commander?): only my own close counts.
        if (e.target !== e.currentTarget) return;
        onClose();
        // The opener may be gone (e.g. "Create briefing" unmounted when the room screen replaced it):
        // fall back to the page's main heading so keyboard focus never drops to <body>.
        // Playtest 12 (phone): 'main h1, main h2' matched a section heading half way down the briefing,
        // and focusing it scrolled the page there. Focus never scrolls the page on close: the opener
        // is where it was, and the fallback is the page's h1 or main itself.
        const back = opener.current as HTMLElement | null;
        if (back && back.isConnected && back !== document.body) return back.focus?.({ preventScroll: true });
        const target = document.querySelector<HTMLElement>('main h1') ?? document.querySelector<HTMLElement>('main');
        if (!target) return;
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      className="m-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-hidden rounded-t-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] p-0 text-[var(--text)] sm:ml-auto sm:mr-0 sm:mt-0 sm:h-dvh sm:max-h-dvh sm:w-[440px] sm:rounded-none sm:rounded-l-sm"
    >
      {open && (
        <div className="flex max-h-[88dvh] flex-col sm:h-dvh sm:max-h-dvh">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
            <h2 id={titleId} className="text-[13px] font-semibold text-[var(--text-muted)]">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 items-center justify-center rounded-sm text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            >
              <span aria-hidden>✕</span>
              <span className="sr-only">Close {title}</span>
            </button>
          </div>
          {/* relative: screen-reader-only text inside must not stretch the dialog itself. */}
          <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
          {footer && <div className="border-t border-[var(--line)] px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] text-xs text-[var(--text-muted)]">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
