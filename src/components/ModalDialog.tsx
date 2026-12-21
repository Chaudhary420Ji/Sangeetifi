import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

/**
 * Native <dialog> modal following modern web accessibility & light-dismiss patterns.
 * Uses showModal() for top-layer inertness, Escape handling, and focus restoration.
 */
export const ModalDialog: React.FC<ModalDialogProps> = ({
  open,
  onClose,
  title,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Native `closedby="any"` progressive enhancement + fallback pointer check
  const isOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutside(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isOutside(e)) {
          dialogRef.current?.close();
        }
        pressedOutsideRef.current = false;
      }}
      className={`sg-dialog ${maxWidthClass}`}
    >
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <h1 id={titleId} className="font-display text-lg font-bold text-white">
          {title}
        </h1>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close dialog"
          className="flex h-8 w-8 items-center justify-center rounded-full text-[#A1A1AA] transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#FACC15]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[75dvh] overflow-y-auto px-5 pt-4 pb-6 sg-scroll">{children}</div>
    </dialog>
  );
};
