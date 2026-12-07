import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full flex-col rounded-t-2xl border border-[#2A2F36] bg-[#1A1D21] text-[#F4F5F6] shadow-2xl sm:max-w-lg sm:rounded-2xl">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[#3A4049] sm:hidden" />
        <div className="flex items-start justify-between gap-4 border-b border-[#2A2F36] px-5 py-4">
          <div className="min-w-0">
            <h2 id="sheet-title" className="font-display text-lg font-semibold text-[#F4F5F6]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-sm text-[#A0A8B0]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#2A2F36] bg-[#22262B] text-[#A0A8B0] transition-colors hover:border-[#3A4049] hover:text-[#F4F5F6]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 pb-safe">{children}</div>
      </div>
    </div>
  );
};
