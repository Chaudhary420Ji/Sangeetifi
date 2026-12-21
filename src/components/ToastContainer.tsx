import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = usePlayer();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-24 left-1/2 z-[90] flex w-[min(92vw,24rem)] -translate-x-1/2 flex-col gap-2 md:bottom-24 md:left-auto md:right-6 md:translate-x-0"
    >
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FACC15]" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          ) : toast.type === 'warning' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-[#FACC15]" />
          );

        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-[#FACC15]/25 bg-[#161616]/95 px-3.5 py-2.5 text-sm text-white shadow-2xl backdrop-blur-xl"
          >
            {icon}
            <span className="min-w-0 flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-md p-1 text-[#A1A1AA] transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
