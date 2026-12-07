import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, Upload } from 'lucide-react';
import { decryptBackupEnvelope } from '../crypto/vaultCrypto';
import { createStarterDatabase } from '../domain/calculations';
import { createVault, resetVault, unlockVault } from '../storage/indexedDbVault';
import type { WorkshopDatabase } from '../types/domain';
import { BottomSheet } from './BottomSheet';

interface VaultAuthScreenProps {
  vaultExists: boolean;
  onUnlocked: (key: CryptoKey, database: WorkshopDatabase) => void;
  onVaultResetDone: () => void;
}

export const VaultAuthScreen: React.FC<VaultAuthScreenProps> = ({
  vaultExists,
  onUnlocked,
  onVaultResetDone,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [initialKlaviaturen, setInitialKlaviaturen] = useState<number>(4);
  const [includeStarterTemplates, setIncludeStarterTemplates] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Restore from backup modal during initial setup
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [backupFileText, setBackupFileText] = useState<string | null>(null);
  const [backupFileName, setBackupFileName] = useState<string>('');
  const [backupPassword, setBackupPassword] = useState('');
  const [newVaultPinForRestore, setNewVaultPinForRestore] = useState('');
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Reset confirmation modal
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase) {
      setError('Bitte PIN oder Passwort eingeben.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { key, database } = await unlockVault(passphrase);
      setPassphrase('');
      onUnlocked(key, database);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Tresor konnte nicht entschlüsselt werden.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphrase.length < 4) {
      setError('Bitte mindestens 4 Zeichen (z. B. eine 4- bis 6-stellige PIN) festlegen.');
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError('Die beiden Eingaben stimmen nicht überein.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const starterDb = createStarterDatabase(
        initialKlaviaturen,
        includeStarterTemplates
      );
      const key = await createVault(passphrase, starterDb);
      setPassphrase('');
      setConfirmPassphrase('');
      onUnlocked(key, starterDb);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Tresor konnte nicht erstellt werden.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleBackupFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreError(null);
    setBackupFileName(file.name);
    const text = await file.text();
    setBackupFileText(text);
  };

  const handleRestoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backupFileText) {
      setRestoreError('Bitte zuerst eine Sicherungsdatei auswählen.');
      return;
    }
    if (!backupPassword) {
      setRestoreError('Bitte das Sicherungs-Passwort eingeben.');
      return;
    }
    const targetPin = newVaultPinForRestore.trim() || backupPassword;
    if (targetPin.length < 4) {
      setRestoreError('Die neue Tresor-PIN muss mindestens 4 Zeichen lang sein.');
      return;
    }

    setBusy(true);
    setRestoreError(null);
    try {
      const { database } = await decryptBackupEnvelope(
        backupFileText,
        backupPassword
      );
      const key = await createVault(targetPin, database);
      setRestoreOpen(false);
      onUnlocked(key, database);
    } catch (err) {
      setRestoreError(
        err instanceof Error ? err.message : 'Wiederherstellung fehlgeschlagen.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetConfirm = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'LÖSCHEN') return;
    setBusy(true);
    try {
      await resetVault();
      setResetConfirmOpen(false);
      setResetConfirmText('');
      setPassphrase('');
      setError(null);
      onVaultResetDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#111315] px-4 py-8 text-[#F4F5F6]">
      <div className="w-full max-w-md rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E59A38]/40 bg-[#E59A38]/15 text-[#E59A38]">
            {vaultExists ? <Lock className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#F4F5F6]">
              Werkstatt-Planer
            </h1>
            <p className="text-xs text-[#A0A8B0]">
              {vaultExists
                ? 'Verschlüsselter lokaler Tresor · Offline-Modus'
                : 'Ersteinrichtung · Daten bleiben lokal verschlüsselt'}
            </p>
          </div>
        </div>

        {vaultExists ? (
          <form onSubmit={handleUnlock} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="vault-unlock-input"
                className="mb-1.5 block text-sm font-medium text-[#F4F5F6]"
              >
                PIN oder Passwort
              </label>
              <div className="relative">
                <input
                  id="vault-unlock-input"
                  type={showSecret ? 'text' : 'password'}
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  autoFocus
                  autoComplete="current-password"
                  placeholder="PIN / Passwort eingeben"
                  className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-4 pr-12 font-mono text-base text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                  aria-label={showSecret ? 'Eingabe verbergen' : 'Eingabe anzeigen'}
                  className="absolute right-1 top-1/2 flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center text-[#A0A8B0] hover:text-[#F4F5F6]"
                >
                  {showSecret ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {error && (
              <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E59A38] px-4 py-3 text-sm font-semibold text-[#111315] transition-colors hover:bg-[#EDA94E] disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              <span>{busy ? 'Entschlüssele Daten...' : 'Tresor entsperren'}</span>
            </button>

            <div className="flex items-center justify-between border-t border-[#2A2F36] pt-4 text-xs text-[#A0A8B0]">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className="min-h-[44px] text-left underline-offset-4 hover:text-[#F87171] hover:underline"
              >
                Tresor zurücksetzen
              </button>
              <span className="font-mono text-[#6C747E]">AES-256-GCM</span>
            </div>
          </form>
        ) : (
          <form onSubmit={handleCreate} className="mt-6 space-y-4">
            <p className="text-sm leading-relaxed text-[#A0A8B0]">
              Alle Aufträge, Kundendaten und Materialbestände werden ausschließlich
              verschlüsselt auf diesem Gerät gespeichert — ohne Cloud oder Internetverbindung.
            </p>

            <div>
              <label
                htmlFor="vault-create-pin"
                className="mb-1.5 block text-sm font-medium text-[#F4F5F6]"
              >
                Neue PIN oder Passwort festlegen
              </label>
              <div className="relative">
                <input
                  id="vault-create-pin"
                  type={showSecret ? 'text' : 'password'}
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Mindestens 4 Zeichen"
                  className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-4 pr-12 font-mono text-base text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                  aria-label={showSecret ? 'Eingabe verbergen' : 'Eingabe anzeigen'}
                  className="absolute right-1 top-1/2 flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center text-[#A0A8B0] hover:text-[#F4F5F6]"
                >
                  {showSecret ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="vault-confirm-pin"
                className="mb-1.5 block text-sm font-medium text-[#F4F5F6]"
              >
                PIN / Passwort wiederholen
              </label>
              <input
                id="vault-confirm-pin"
                type={showSecret ? 'text' : 'password'}
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                autoComplete="new-password"
                placeholder="Eingabe bestätigen"
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-4 font-mono text-base text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            <div className="border-t border-[#2A2F36] pt-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <span className="block text-sm font-medium text-[#F4F5F6]">
                    Startbestand „Klaviaturen“
                  </span>
                  <span className="text-xs text-[#A0A8B0]">
                    Weitere Materialien jederzeit ergänzbar
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setInitialKlaviaturen((n) => Math.max(0, n - 1))}
                    aria-label="Bestand verringern"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2A2F36] bg-[#22262B] font-mono text-lg text-[#F4F5F6] hover:border-[#3A4049]"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={0}
                    value={initialKlaviaturen}
                    onChange={(e) =>
                      setInitialKlaviaturen(Math.max(0, Number(e.target.value) || 0))
                    }
                    aria-label="Startbestand Klaviaturen"
                    className="min-h-[44px] w-16 rounded-xl border border-[#2A2F36] bg-[#111315] text-center font-mono text-base font-semibold text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setInitialKlaviaturen((n) => n + 1)}
                    aria-label="Bestand erhöhen"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2A2F36] bg-[#22262B] font-mono text-lg text-[#F4F5F6] hover:border-[#3A4049]"
                  >
                    +
                  </button>
                </div>
              </div>

              <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-[#A0A8B0]">
                <input
                  type="checkbox"
                  checked={includeStarterTemplates}
                  onChange={(e) => setIncludeStarterTemplates(e.target.checked)}
                  className="h-5 w-5 rounded border-[#2A2F36] bg-[#111315] accent-[#E59A38]"
                />
                <span>2 Werkstück-Vorlagen (1 bzw. 2 Klaviaturen) mit anlegen</span>
              </label>
            </div>

            {error && (
              <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E59A38] px-4 py-3 text-sm font-semibold text-[#111315] transition-colors hover:bg-[#EDA94E] disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{busy ? 'Verschlüssele Tresor...' : 'Tresor anlegen & starten'}</span>
            </button>

            <div className="border-t border-[#2A2F36] pt-3">
              <button
                type="button"
                onClick={() => setRestoreOpen(true)}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 py-2.5 text-sm font-medium text-[#F4F5F6] transition-colors hover:border-[#3A4049]"
              >
                <Upload className="h-4 w-4 text-[#E59A38]" />
                <span>Vorhandene Sicherung (.werkstatt) einspielen</span>
              </button>
            </div>
          </form>
        )}
      </div>

      <BottomSheet
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        title="Sicherung wiederherstellen"
        subtitle="Entschlüssele eine exportierte .werkstatt-Datei"
      >
        <form onSubmit={handleRestoreSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Sicherungsdatei auswählen
            </label>
            <input
              type="file"
              accept=".werkstatt,.json"
              onChange={handleBackupFileSelect}
              className="block w-full cursor-pointer rounded-xl border border-[#2A2F36] bg-[#111315] p-3 text-sm text-[#A0A8B0] file:mr-3 file:rounded-lg file:border-0 file:bg-[#22262B] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#F4F5F6]"
            />
            {backupFileName && (
              <p className="mt-1 font-mono text-xs text-[#A0A8B0]">{backupFileName}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Passwort der Sicherungsdatei
            </label>
            <input
              type="password"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder="Backup-Passwort eingeben"
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-4 font-mono text-base text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Neue Geräte-PIN (optional, sonst Backup-Passwort)
            </label>
            <input
              type="password"
              value={newVaultPinForRestore}
              onChange={(e) => setNewVaultPinForRestore(e.target.value)}
              placeholder="Mindestens 4 Zeichen"
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-4 font-mono text-base text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          {restoreError && (
            <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
              {restoreError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="min-h-[48px] w-full rounded-xl bg-[#E59A38] px-4 py-3 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E] disabled:opacity-60"
          >
            {busy ? 'Stelle wieder her...' : 'Sicherung entschlüsseln & laden'}
          </button>
        </form>
      </BottomSheet>

      <BottomSheet
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Lokalen Tresor zurücksetzen"
        subtitle="Unwiderrufliche Löschung aller lokal gespeicherten Daten"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[#A0A8B0]">
            Wenn du die PIN vergessen hast, kann der Tresor wegen der starken
            Verschlüsselung nicht wiederhergestellt werden. Du kannst den lokalen
            Speicher hier leeren, um neu zu starten oder ein Backup einzuspielen.
          </p>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Tippe <span className="font-mono text-[#F87171]">LÖSCHEN</span> zur Bestätigung
            </label>
            <input
              type="text"
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder="LÖSCHEN"
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-4 font-mono text-base text-[#F4F5F6] focus:border-[#F87171] focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={resetConfirmText.trim().toUpperCase() !== 'LÖSCHEN' || busy}
            onClick={handleResetConfirm}
            className="min-h-[48px] w-full rounded-xl bg-[#F87171] px-4 py-3 text-sm font-semibold text-[#111315] transition-opacity disabled:opacity-40"
          >
            Lokalen Tresor endgültig löschen
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};
