import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Shield,
  Upload,
} from 'lucide-react';
import {
  createEncryptedBackupEnvelope,
  decryptBackupEnvelope,
} from '../crypto/vaultCrypto';
import {
  downloadEncryptedBackupFile,
  exportBelegeCsv,
  exportCountryLimitsCsv,
  exportEuerCsv,
  exportMaterialsCsv,
  exportOrdersCsv,
} from '../domain/exportCsv';
import { changeVaultPassphrase } from '../storage/indexedDbVault';
import type { PlanungsModus, WorkshopDatabase } from '../types/domain';
import { BottomSheet } from './BottomSheet';
import { PWAInstallButton } from './PWAInstallButton';

interface VaultSettingsViewProps {
  db: WorkshopDatabase;
  onUpdateDb: (updater: (prev: WorkshopDatabase) => WorkshopDatabase) => void;
  onReplaceDatabase: (nextDb: WorkshopDatabase) => Promise<void>;
  onKeyChanged: (nextKey: CryptoKey) => void;
  onLockVault: () => void;
}

export const VaultSettingsView: React.FC<VaultSettingsViewProps> = ({
  db,
  onUpdateDb,
  onReplaceDatabase,
  onKeyChanged,
  onLockVault,
}) => {
  // Encrypted Backup Export
  const [backupPass, setBackupPass] = useState('');
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Encrypted Backup Import
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [importRawText, setImportRawText] = useState<string | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importPreview, setImportPreview] = useState<{
    exportedAt: string;
    database: WorkshopDatabase;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Change PIN/Password
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const [pinErr, setPinErr] = useState<string | null>(null);

  const handleEncryptedBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportError(null);
    setExportStatus(null);
    if (backupPass.length < 4) {
      setExportError(
        'Bitte ein Sicherungs-Passwort mit mindestens 4 Zeichen eingeben.'
      );
      return;
    }
    try {
      const envelope = await createEncryptedBackupEnvelope(db, backupPass);
      downloadEncryptedBackupFile(envelope);
      setBackupPass('');
      setExportStatus('Verschlüsselte Sicherungsdatei (.werkstatt) wurde erstellt.');
    } catch {
      setExportError('Sicherung konnte nicht erstellt werden.');
    }
  };

  const handleSelectImportFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportPreview(null);
    setImportFileName(file.name);
    setImportRawText(await file.text());
  };

  const handleDecryptPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError(null);
    if (!importRawText) {
      setImportError('Bitte zuerst eine Sicherungsdatei auswählen.');
      return;
    }
    if (!importPass) {
      setImportError('Bitte das Passwort der Sicherungsdatei eingeben.');
      return;
    }
    try {
      const result = await decryptBackupEnvelope(importRawText, importPass);
      setImportPreview(result);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Entschlüsselung fehlgeschlagen.'
      );
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    await onReplaceDatabase(importPreview.database);
    setImportSheetOpen(false);
    setImportPreview(null);
    setImportPass('');
    setImportRawText(null);
    setExportStatus('Sicherung erfolgreich wiederhergestellt und lokal verschlüsselt.');
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinErr(null);
    setPinMsg(null);
    if (newPin.length < 4) {
      setPinErr('Neue PIN / neues Passwort muss mindestens 4 Zeichen haben.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinErr('Die neuen Eingaben stimmen nicht überein.');
      return;
    }
    try {
      const nextKey = await changeVaultPassphrase(oldPin, newPin, db);
      onKeyChanged(nextKey);
      setOldPin('');
      setNewPin('');
      setConfirmPin('');
      setPinMsg('PIN / Passwort wurde aktualisiert und Tresor neu verschlüsselt.');
    } catch (err) {
      setPinErr(
        err instanceof Error ? err.message : 'PIN konnte nicht geändert werden.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F6] sm:text-3xl">
            Tresor, Backup &amp; Einstellungen
          </h1>
          <p className="mt-1 text-sm text-[#A0A8B0]">
            Lokale AES-256-Verschlüsselung, Sicherungsexporte und Planungsmodus
          </p>
        </div>

        <button
          type="button"
          onClick={onLockVault}
          className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 py-2.5 text-sm font-semibold text-[#F4F5F6] hover:border-[#E59A38]/50 hover:text-[#E59A38] whitespace-nowrap shrink-0"
        >
          <Lock className="h-4 w-4" />
          <span>Tresor jetzt sperren</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Encrypted Backup & Restore */}
        <section className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-[#E59A38]" />
            <h2 className="font-display text-lg font-semibold text-[#F4F5F6]">
              Verschlüsseltes Voll-Backup
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-[#A0A8B0]">
            Exportiert alle Materialien, Werkstücke, Kunden und Aufträge in eine
            passwortgeschützte <span className="font-mono">.werkstatt</span>-Datei für
            Gerätewechsel oder lokale Sicherungen.
          </p>

          <form onSubmit={handleEncryptedBackup} className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A0A8B0]">
                Passwort für die Sicherungsdatei
              </label>
              <input
                type="password"
                value={backupPass}
                onChange={(e) => setBackupPass(e.target.value)}
                placeholder="Sicherungspasswort (mind. 4 Zeichen)"
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="submit"
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
              >
                <Download className="h-4 w-4" />
                <span>Sicherung exportieren</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
                  setImportPreview(null);
                  setImportSheetOpen(true);
                }}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 text-sm font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
              >
                <Upload className="h-4 w-4 text-[#E59A38]" />
                <span>Sicherung einspielen</span>
              </button>
            </div>
          </form>

          {exportStatus && (
            <p className="flex items-center gap-2 rounded-xl border border-[#34D399]/30 bg-[#34D399]/10 px-3.5 py-2.5 text-xs text-[#34D399]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{exportStatus}</span>
            </p>
          )}
          {exportError && (
            <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-xs text-[#F87171]">
              {exportError}
            </p>
          )}

          {/* CSV Export Section */}
          <div className="border-t border-[#2A2F36] pt-4 space-y-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#A0A8B0]" />
              <h3 className="text-sm font-semibold text-[#F4F5F6]">
                CSV-Tabellenexport (Buchhaltung / Übersicht)
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-[#A0A8B0]">
              Hinweis zum Datenschutz: CSV-Dateien werden unverschlüsselt gespeichert,
              damit sie direkt in Tabellenprogrammen geöffnet werden können.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => exportOrdersCsv(db)}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Auftragsbuch (.csv)</span>
              </button>
              <button
                type="button"
                onClick={() => exportMaterialsCsv(db)}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Materialbestand (.csv)</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportEuerCsv(db, { year: new Date().getFullYear() })
                }
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>EÜR {new Date().getFullYear()} (.csv)</span>
              </button>
              <button
                type="button"
                onClick={() => exportCountryLimitsCsv(db, new Date().getFullYear())}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Ländergrenzen (.csv)</span>
              </button>
              <button
                type="button"
                onClick={() => exportBelegeCsv(db)}
                className="sm:col-span-2 flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Manuelle Belege (.csv)</span>
              </button>
            </div>
          </div>
        </section>

        {/* Planning Mode, Security & PWA Installation */}
        <section className="space-y-6">
          <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#F4F5F6]">
              Planungsmodus &amp; Automatik-Sperre
            </h2>

            <div>
              <span className="mb-2 block text-xs font-medium text-[#A0A8B0]">
                Planungshorizont im Auftragsbuch
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    [
                      'quartal',
                      'Quartalsplanung (Standard)',
                      '1 Werkstück pro Quartal als Richtwert',
                    ],
                    [
                      'dauer',
                      'Flexible Zeitschätzung',
                      'Zeigt geschätzte Tage & Zeitraum am Auftrag',
                    ],
                  ] as Array<[PlanungsModus, string, string]>
                ).map(([mode, title, desc]) => {
                  const active = db.settings.planungsModus === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        onUpdateDb((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, planungsModus: mode },
                        }))
                      }
                      className={`min-h-[44px] rounded-xl border p-3 text-left transition-colors ${
                        active
                          ? 'border-[#E59A38] bg-[#E59A38]/10'
                          : 'border-[#2A2F36] bg-[#111315] hover:border-[#3A4049]'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-[#F4F5F6]">
                        {title}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-[#A0A8B0]">
                        {desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="weekly-hours-input"
                className="mb-1.5 block text-xs font-medium text-[#A0A8B0]"
              >
                Wöchentliche Arbeitsstunden (Standard für Zeitberechnung)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="weekly-hours-input"
                  type="number"
                  min={1}
                  max={80}
                  step="0.5"
                  value={db.settings.woechentlicheArbeitsstunden ?? 40}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      onUpdateDb((prev) => ({
                        ...prev,
                        settings: {
                          ...prev.settings,
                          woechentlicheArbeitsstunden: Math.min(80, val),
                        },
                      }));
                    }
                  }}
                  className="min-h-[44px] w-28 rounded-xl border border-[#2A2F36] bg-[#111315] px-3 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                />
                <span className="text-xs text-[#A0A8B0]">
                  Std. / Woche (5 Arbeitstage Mo–Fr)
                </span>
              </div>
            </div>

            <div>
              <label
                htmlFor="autolock-select"
                className="mb-1.5 block text-xs font-medium text-[#A0A8B0]"
              >
                Automatische Tresor-Sperre bei Inaktivität
              </label>
              <select
                id="autolock-select"
                value={db.settings.autoLockMinutes}
                onChange={(e) =>
                  onUpdateDb((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      autoLockMinutes: Number(e.target.value),
                    },
                  }))
                }
                className="min-h-[44px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              >
                <option value={1}>Nach 1 Minute</option>
                <option value={5}>Nach 5 Minuten</option>
                <option value={15}>Nach 15 Minuten</option>
                <option value={30}>Nach 30 Minuten</option>
                <option value={0}>Aus (nur manuell sperren)</option>
              </select>
            </div>
          </div>

          {/* Change PIN */}
          <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#E59A38]" />
              <h2 className="font-display text-base font-semibold text-[#F4F5F6]">
                Geräte-PIN / Passwort ändern
              </h2>
            </div>

            <form onSubmit={handleChangePin} className="space-y-2.5">
              <input
                type="password"
                value={oldPin}
                onChange={(e) => setOldPin(e.target.value)}
                placeholder="Aktuelle PIN / Passwort"
                className="min-h-[44px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
              />
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="Neue PIN (mind. 4)"
                  className="min-h-[44px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
                <input
                  type="password"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="Neue PIN wiederholen"
                  className="min-h-[44px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
              {pinErr && <p className="text-xs text-[#F87171]">{pinErr}</p>}
              {pinMsg && <p className="text-xs text-[#34D399]">{pinMsg}</p>}
              <button
                type="submit"
                className="min-h-[44px] w-full rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
              >
                PIN aktualisieren
              </button>
            </form>
          </div>

          {/* Android App Installation */}
          <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5 space-y-3">
            <h2 className="font-display text-base font-semibold text-[#F4F5F6]">
              Offline-App auf Android installieren
            </h2>
            <PWAInstallButton />
          </div>
        </section>
      </div>

      {/* Restore Backup Sheet */}
      <BottomSheet
        open={importSheetOpen}
        onClose={() => setImportSheetOpen(false)}
        title="Sicherung einspielen"
        subtitle="Entschlüsseln und Inhalt vor dem Überschreiben prüfen"
      >
        {!importPreview ? (
          <form onSubmit={handleDecryptPreview} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Sicherungsdatei (.werkstatt)
              </label>
              <input
                type="file"
                accept=".werkstatt,.json"
                onChange={handleSelectImportFile}
                className="block w-full cursor-pointer rounded-xl border border-[#2A2F36] bg-[#111315] p-3 text-sm text-[#A0A8B0] file:mr-3 file:rounded-lg file:border-0 file:bg-[#22262B] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#F4F5F6]"
              />
              {importFileName && (
                <p className="mt-1 font-mono text-xs text-[#A0A8B0]">{importFileName}</p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Passwort der Sicherung
              </label>
              <input
                type="password"
                value={importPass}
                onChange={(e) => setImportPass(e.target.value)}
                placeholder="Sicherungspasswort eingeben"
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            {importError && (
              <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
                {importError}
              </p>
            )}

            <button
              type="submit"
              className="min-h-[48px] w-full rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
            >
              Sicherung prüfen
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#2A2F36] bg-[#111315] p-4 text-sm">
              <p className="font-semibold text-[#34D399]">
                Sicherung erfolgreich entschlüsselt
              </p>
              <ul className="mt-2 space-y-1 font-mono text-xs text-[#A0A8B0]">
                <li>Materialien: {importPreview.database.materialien.length}</li>
                <li>Werkstücke: {importPreview.database.werkstuecke.length}</li>
                <li>Kunden: {importPreview.database.kunden.length}</li>
                <li>Aufträge: {importPreview.database.auftraege.length}</li>
              </ul>
            </div>

            <p className="text-xs text-[#FBBF24]">
              Beim Übernehmen werden die aktuell auf diesem Gerät gespeicherten Daten
              durch diese Sicherung ersetzt.
            </p>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="min-h-[48px] flex-1 rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 text-sm font-medium text-[#F4F5F6]"
              >
                Zurück
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="min-h-[48px] flex-1 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
              >
                Jetzt übernehmen
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
