import React, { useState } from 'react';
import { CheckCircle2, Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <div className="flex items-center gap-2.5 text-sm text-[#34D399]">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>Als eigenständige App installiert und offline bereit</span>
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          compact
            ? 'flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E59A38]/40 bg-[#E59A38]/15 px-3 text-xs font-semibold text-[#E59A38] transition-colors hover:bg-[#E59A38]/25 whitespace-nowrap shrink-0'
            : 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E59A38] px-4 py-3 text-sm font-semibold text-[#111315] transition-colors hover:bg-[#EDA94E]'
        }
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>App installieren</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-medium text-[#F4F5F6] whitespace-nowrap shrink-0'
              : 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 py-3 text-sm font-medium text-[#F4F5F6] hover:border-[#3A4049]'
          }
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>Auf Startbildschirm installieren</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-6 text-[#F4F5F6]">
              <h3 className="font-display text-lg font-semibold">Auf Mobilgerät installieren</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#A0A8B0]">
                1. Tippe im Browser auf das <strong>Teilen</strong>-Symbol.
                <br />
                2. Wähle <strong>Zum Home-Bildschirm</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 min-h-[44px] w-full rounded-xl bg-[#22262B] text-sm font-semibold text-[#F4F5F6] hover:bg-[#2A2F36]"
              >
                Schließen
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (compact) return null;

  return (
    <p className="text-sm leading-relaxed text-[#A0A8B0]">
      Auf Android Chrome kannst du über das Browser-Menü (<span className="font-mono">⋮</span>) den
      Punkt <strong>„App installieren“</strong> bzw. <strong>„Zum Startbildschirm hinzufügen“</strong>{' '}
      wählen, um den Werkstatt-Planer ohne Browserleiste zu starten.
    </p>
  );
};
