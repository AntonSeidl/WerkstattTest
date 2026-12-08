import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Globe,
  Paperclip,
  Plus,
  Receipt,
  Trash2,
} from 'lucide-react';
import {
  BELEG_KATEGORIE_LABELS,
  calculateCountryRevenueOverview,
  calculateEuerReport,
  createId,
  formatCurrencyEur,
  formatGermanDate,
  formatQuarterLabel,
  getTodayIsoDate,
  roundCurrency,
} from '../domain/calculations';
import {
  COUNTRY_OPTIONS,
  DEFAULT_COUNTRY_CODE,
  getCountryConfig,
  normalizeCountryCode,
} from '../domain/countries';
import {
  exportBelegeCsv,
  exportCountryLimitsCsv,
  exportEuerCsv,
} from '../domain/exportCsv';
import {
  downloadReceiptAttachment,
  formatFileSize,
  processReceiptFileLocally,
} from '../domain/receiptFile';
import type {
  Auftrag,
  BelegAnhang,
  BelegEintrag,
  BelegKategorie,
  BelegTyp,
  WorkshopDatabase,
} from '../types/domain';
import { BottomSheet } from './BottomSheet';

interface AccountingViewProps {
  db: WorkshopDatabase;
  onUpdateDb: (updater: (prev: WorkshopDatabase) => WorkshopDatabase) => void;
  onOpenOrderDetail: (order: Auftrag) => void;
}

const EXPENSE_CATEGORIES: BelegKategorie[] = [
  'material',
  'werkzeug',
  'werkstatt_miete',
  'energie_nebenkosten',
  'versand_verpackung',
  'beratung_versicherung',
  'sonstige_ausgabe',
];

const INCOME_CATEGORIES: BelegKategorie[] = [
  'sonstige_einnahme',
  'auftrag_einnahme',
];

type LedgerFilter = 'alle' | 'einnahmen' | 'ausgaben' | 'mit_beleg';

export const AccountingView: React.FC<AccountingViewProps> = ({
  db,
  onUpdateDb,
  onOpenOrderDetail,
}) => {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<string | undefined>(
    undefined
  );
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('alle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Beleg Create/Edit Sheet
  const [belegSheetOpen, setBelegSheetOpen] = useState(false);
  const [editingBeleg, setEditingBeleg] = useState<BelegEintrag | null>(null);
  const [belegTyp, setBelegTyp] = useState<BelegTyp>('ausgabe');
  const [belegDatum, setBelegDatum] = useState(getTodayIsoDate());
  const [belegBetrag, setBelegBetrag] = useState('');
  const [belegKategorie, setBelegKategorie] =
    useState<BelegKategorie>('material');
  const [belegBezeichnung, setBelegBezeichnung] = useState('');
  const [belegNummer, setBelegNummer] = useState('');
  const [belegLand, setBelegLand] = useState(DEFAULT_COUNTRY_CODE);
  const [belegAuftragId, setBelegAuftragId] = useState('');
  const [belegNotiz, setBelegNotiz] = useState('');
  const [belegAnhang, setBelegAnhang] = useState<BelegAnhang | undefined>(
    undefined
  );
  const [belegError, setBelegError] = useState<string | null>(null);

  // Country Limit Edit Sheet
  const [limitEditCode, setLimitEditCode] = useState<string | null>(null);
  const [limitEditValue, setLimitEditValue] = useState('');
  const [limitEditError, setLimitEditError] = useState<string | null>(null);

  // Attachment Preview Sheet
  const [previewAttachment, setPreviewAttachment] = useState<{
    title: string;
    anhang: BelegAnhang;
  } | null>(null);

  const report = useMemo(
    () =>
      calculateEuerReport(db, {
        year: selectedYear,
        quarter: selectedQuarter,
      }),
    [db, selectedYear, selectedQuarter]
  );

  const countryOverview = useMemo(
    () => calculateCountryRevenueOverview(db, selectedYear),
    [db, selectedYear]
  );

  const orderMap = useMemo(
    () => new Map(db.auftraege.map((a) => [a.id, a])),
    [db.auftraege]
  );
  const customerMap = useMemo(
    () => new Map(db.kunden.map((k) => [k.id, k])),
    [db.kunden]
  );
  const workpieceMap = useMemo(
    () => new Map(db.werkstuecke.map((w) => [w.id, w])),
    [db.werkstuecke]
  );

  const filteredEntries = useMemo(() => {
    return report.entries.filter((entry) => {
      if (ledgerFilter === 'einnahmen') return entry.typ === 'einnahme';
      if (ledgerFilter === 'ausgaben') return entry.typ === 'ausgabe';
      if (ledgerFilter === 'mit_beleg') return entry.hasAttachment;
      return true;
    });
  }, [report.entries, ledgerFilter]);

  const openCreateBelegSheet = (presetTyp: BelegTyp = 'ausgabe') => {
    setEditingBeleg(null);
    setBelegTyp(presetTyp);
    setBelegDatum(getTodayIsoDate());
    setBelegBetrag('');
    setBelegKategorie(
      presetTyp === 'einnahme' ? 'sonstige_einnahme' : 'material'
    );
    setBelegBezeichnung('');
    setBelegNummer('');
    setBelegLand(DEFAULT_COUNTRY_CODE);
    setBelegAuftragId('');
    setBelegNotiz('');
    setBelegAnhang(undefined);
    setBelegError(null);
    setBelegSheetOpen(true);
  };

  const openEditBelegSheet = (beleg: BelegEintrag) => {
    setEditingBeleg(beleg);
    setBelegTyp(beleg.typ);
    setBelegDatum(beleg.datum);
    setBelegBetrag(String(roundCurrency(beleg.betrag)));
    setBelegKategorie(beleg.kategorie);
    setBelegBezeichnung(beleg.bezeichnung);
    setBelegNummer(beleg.belegnummer ?? '');
    setBelegLand(normalizeCountryCode(beleg.land));
    setBelegAuftragId(beleg.auftragId ?? '');
    setBelegNotiz(beleg.notiz);
    setBelegAnhang(beleg.anhang);
    setBelegError(null);
    setBelegSheetOpen(true);
  };

  const handleSaveBeleg = (e: React.FormEvent) => {
    e.preventDefault();
    setBelegError(null);

    if (!belegDatum) {
      setBelegError('Bitte ein Rechnungs- bzw. Zahlungsdatum angeben.');
      return;
    }

    const parsedAmount = Number(belegBetrag.trim().replace(',', '.'));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setBelegError('Bitte einen gültigen Betrag größer 0 EUR eingeben.');
      return;
    }

    if (!belegBezeichnung.trim()) {
      setBelegError('Bitte einen Lieferanten, Kunden oder eine Bezeichnung eingeben.');
      return;
    }

    const now = new Date().toISOString();
    const roundedAmount = roundCurrency(parsedAmount);
    const normalizedLand = normalizeCountryCode(belegLand);

    if (editingBeleg) {
      onUpdateDb((prev) => ({
        ...prev,
        belege: (prev.belege ?? []).map((b) =>
          b.id === editingBeleg.id
            ? {
                ...b,
                typ: belegTyp,
                datum: belegDatum,
                betrag: roundedAmount,
                kategorie: belegKategorie,
                bezeichnung: belegBezeichnung.trim(),
                belegnummer: belegNummer.trim() || undefined,
                land: normalizedLand,
                auftragId: belegAuftragId || undefined,
                notiz: belegNotiz.trim(),
                anhang: belegAnhang,
                aktualisiertAm: now,
              }
            : b
        ),
      }));
      setStatusMessage(`Beleg „${belegBezeichnung.trim()}“ wurde aktualisiert.`);
    } else {
      const newBeleg: BelegEintrag = {
        id: createId('bel'),
        typ: belegTyp,
        datum: belegDatum,
        betrag: roundedAmount,
        kategorie: belegKategorie,
        bezeichnung: belegBezeichnung.trim(),
        belegnummer: belegNummer.trim() || undefined,
        land: normalizedLand,
        auftragId: belegAuftragId || undefined,
        notiz: belegNotiz.trim(),
        anhang: belegAnhang,
        erstelltAm: now,
        aktualisiertAm: now,
      };
      onUpdateDb((prev) => ({
        ...prev,
        belege: [newBeleg, ...(prev.belege ?? [])],
      }));
      setStatusMessage(
        `Beleg „${newBeleg.bezeichnung}“ (${formatCurrencyEur(
          newBeleg.betrag
        )}) wurde in der EÜR gespeichert.`
      );
    }

    setBelegSheetOpen(false);
  };

  const handleDeleteBeleg = (belegId: string) => {
    onUpdateDb((prev) => ({
      ...prev,
      belege: (prev.belege ?? []).filter((b) => b.id !== belegId),
    }));
    setBelegSheetOpen(false);
    setStatusMessage('Beleg wurde aus der EÜR entfernt.');
  };

  const handleAttachToMovement = async (
    movementId: string,
    file: File
  ): Promise<void> => {
    try {
      const anhang = await processReceiptFileLocally(file);
      onUpdateDb((prev) => ({
        ...prev,
        lagerbewegungen: prev.lagerbewegungen.map((m) =>
          m.id === movementId ? { ...m, belegAnhang: anhang } : m
        ),
      }));
      setStatusMessage(`Beleg „${anhang.name}“ am Materialeinkauf gespeichert.`);
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Beleg konnte nicht verarbeitet werden.'
      );
    }
  };

  const handleSaveCountryLimit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!limitEditCode) return;
    setLimitEditError(null);
    const val = Number(limitEditValue.trim().replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) {
      setLimitEditError('Bitte einen gültigen Grenzwert größer 0 EUR eingeben.');
      return;
    }
    const rounded = roundCurrency(val);
    onUpdateDb((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        kleinunternehmerLimits: {
          ...(prev.settings.kleinunternehmerLimits ?? {}),
          [limitEditCode]: rounded,
        },
      },
    }));
    setLimitEditCode(null);
  };

  const handleResetCountryLimit = (code: string) => {
    onUpdateDb((prev) => {
      const nextLimits = { ...(prev.settings.kleinunternehmerLimits ?? {}) };
      delete nextLimits[code];
      return {
        ...prev,
        settings: {
          ...prev.settings,
          kleinunternehmerLimits: nextLimits,
        },
      };
    });
    setLimitEditCode(null);
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F6] sm:text-3xl">
            EÜR &amp; Belege
          </h1>
          <p className="mt-1 text-sm text-[#A0A8B0]">
            Quartalsweise Einnahmen-Überschuss-Rechnung, lokale Belegablage &amp; EU-Umsatzgrenzen
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedYear}
            onChange={(e) => {
              const nextYear = Number(e.target.value);
              setSelectedYear(nextYear);
              setSelectedQuarter(undefined);
            }}
            aria-label="Steuerjahr wählen"
            className="min-h-[44px] rounded-xl border border-[#2A2F36] bg-[#1A1D21] px-3 font-mono text-sm font-semibold text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
          >
            {report.availableYears.map((y) => (
              <option key={y} value={y}>
                Jahr {y}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              exportEuerCsv(db, {
                year: selectedYear,
                quarter: selectedQuarter,
              })
            }
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3.5 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
          >
            <Download className="h-4 w-4 text-[#E59A38]" />
            <span>
              EÜR {selectedQuarter ? formatQuarterLabel(selectedQuarter) : selectedYear} (.csv)
            </span>
          </button>

          <button
            type="button"
            onClick={() => openCreateBelegSheet('ausgabe')}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
          >
            <Plus className="h-4 w-4" />
            <span>Beleg erfassen</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 px-4 py-3 text-xs text-[#34D399]">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="px-2 text-[#A0A8B0] hover:text-[#F4F5F6]"
          >
            OK
          </button>
        </div>
      )}

      {/* Kleinunternehmer-Grenzen je Land */}
      <section className="space-y-3 rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-[#F4F5F6]">
              <Globe className="h-4 w-4 text-[#E59A38]" />
              <span>Kleinunternehmer-Grenzen {selectedYear} je Land</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#A0A8B0]">
              Zählt Umsatz nach tatsächlichem Zahlungseingang (Ist) plus offener geplanter
              Auftragssummen in {selectedYear}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportCountryLimitsCsv(db, selectedYear)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#E59A38]" />
            <span>Länder (.csv)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {countryOverview.countries.map((c) => {
            const barColor =
              c.status === 'ueberschritten'
                ? 'bg-[#F87171]'
                : c.status === 'warnung'
                ? 'bg-[#FBBF24]'
                : 'bg-[#34D399]';
            const statusTextColor =
              c.status === 'ueberschritten'
                ? 'text-[#F87171]'
                : c.status === 'warnung'
                ? 'text-[#FBBF24]'
                : 'text-[#34D399]';
            const istBarWidth = Math.min(100, c.auslastungIstProzent);
            const prognoseBarWidth = Math.min(100, c.auslastungPrognoseProzent);

            return (
              <div
                key={c.code}
                className="rounded-xl border border-[#2A2F36] bg-[#111315] p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-base font-semibold text-[#F4F5F6]">
                        {c.name} ({c.code})
                      </h3>
                      {c.status === 'ueberschritten' ? (
                        <span className="flex items-center gap-1 text-xs font-semibold text-[#F87171]">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Grenze überschritten</span>
                        </span>
                      ) : c.status === 'warnung' ? (
                        <span className="flex items-center gap-1 text-xs font-semibold text-[#FBBF24]">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Nahe Grenze</span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-xs font-semibold text-[#34D399]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Im Rahmen</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-[#A0A8B0]">
                      Grenze: {formatCurrencyEur(c.limitEur)}
                      {c.orderCountInYear > 0
                        ? ` · ${c.orderCountInYear} ${
                            c.orderCountInYear === 1 ? 'Auftrag' : 'Aufträge'
                          } in ${selectedYear}`
                        : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setLimitEditCode(c.code);
                      setLimitEditValue(String(c.limitEur));
                      setLimitEditError(null);
                    }}
                    className="flex min-h-[34px] items-center gap-1 rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 text-xs text-[#A0A8B0] hover:text-[#F4F5F6]"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>Grenze</span>
                  </button>
                </div>

                {/* Progress Bar: Ist (solid) + Prognose (translucent) */}
                <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#22262B]">
                  {prognoseBarWidth > istBarWidth && (
                    <div
                      className={`absolute inset-y-0 left-0 ${barColor} opacity-35 transition-all`}
                      style={{ width: `${prognoseBarWidth}%` }}
                    />
                  )}
                  <div
                    className={`relative h-full ${barColor} transition-all`}
                    style={{ width: `${istBarWidth}%` }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="block text-[#A0A8B0]">Ist-Umsatz</span>
                    <span className="font-mono font-semibold text-[#F4F5F6]">
                      {formatCurrencyEur(c.istUmsatz)}
                    </span>
                    <span className="block font-mono text-[11px] text-[#6C747E]">
                      {c.auslastungIstProzent.toFixed(1).replace('.', ',')} %
                    </span>
                  </div>
                  <div>
                    <span className="block text-[#A0A8B0]">Prognose gesamt</span>
                    <span className="font-mono font-semibold text-[#E59A38]">
                      {formatCurrencyEur(c.prognoseUmsatz)}
                    </span>
                    <span className="block font-mono text-[11px] text-[#6C747E]">
                      +{formatCurrencyEur(c.geplanterRestUmsatz)} offen
                    </span>
                  </div>
                  <div>
                    <span className="block text-[#A0A8B0]">Rest (Prognose)</span>
                    <span className={`font-mono font-semibold ${statusTextColor}`}>
                      {formatCurrencyEur(c.restBisGrenzePrognose)}
                    </span>
                    <span className="block font-mono text-[11px] text-[#6C747E]">
                      Ist-Rest: {formatCurrencyEur(c.restBisGrenzeIst)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {countryOverview.activeEuCountriesCount > 1 && (
          <div className="rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-4 py-3 text-xs text-[#F4F5F6]">
            <strong>EU-Gesamtumsatz ({selectedYear}):</strong>{' '}
            <span className="font-mono text-[#38BDF8]">
              Ist {formatCurrencyEur(countryOverview.euIstUmsatz)}
            </span>{' '}
            ·{' '}
            <span className="font-mono text-[#E59A38]">
              Prognose {formatCurrencyEur(countryOverview.euPrognoseUmsatz)}
            </span>{' '}
            von max.{' '}
            <span className="font-mono">
              {formatCurrencyEur(countryOverview.euTotalLimitEur)}
            </span>{' '}
            (EU-weite Gesamtschwelle bei grenzüberschreitender Kleinunternehmerregelung).
          </div>
        )}
      </section>

      {/* Quartalsweise EÜR Übersicht */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-[#F4F5F6]">
            Quartalsweise EÜR · {selectedYear}
          </h2>
          {selectedQuarter && (
            <button
              type="button"
              onClick={() => setSelectedQuarter(undefined)}
              className="text-xs font-semibold text-[#E59A38] hover:underline"
            >
              Alle Quartale von {selectedYear} anzeigen
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {report.quarterlySummary.map((q) => {
            const active = selectedQuarter === q.quartal;
            return (
              <button
                key={q.quartal}
                type="button"
                onClick={() =>
                  setSelectedQuarter((prev) =>
                    prev === q.quartal ? undefined : q.quartal
                  )
                }
                className={`rounded-2xl border p-4 text-left transition-colors ${
                  active
                    ? 'border-[#E59A38] bg-[#E59A38]/10'
                    : 'border-[#2A2F36] bg-[#1A1D21] hover:border-[#3A4049]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#E59A38]">
                    {formatQuarterLabel(q.quartal)}
                  </span>
                  <span className="font-mono text-[11px] text-[#6C747E]">
                    {q.anzahlBuchungen} Buch.
                  </span>
                </div>
                <p className="mt-2 font-mono text-lg font-semibold text-[#F4F5F6]">
                  {formatCurrencyEur(q.ueberschuss)}
                </p>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[11px]">
                  <span className="text-[#34D399]">
                    +{formatCurrencyEur(q.einnahmen)}
                  </span>
                  <span className="text-[#F87171]">
                    −{formatCurrencyEur(q.ausgaben)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Period Totals Strip */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-4 sm:grid-cols-3 sm:divide-x sm:divide-[#2A2F36]">
          <div className="sm:pr-4">
            <span className="block text-xs text-[#A0A8B0]">
              Einnahmen (
              {selectedQuarter
                ? formatQuarterLabel(selectedQuarter)
                : selectedYear}
              )
            </span>
            <span className="mt-1 block font-mono text-2xl font-semibold text-[#34D399]">
              {formatCurrencyEur(report.einnahmenSumme)}
            </span>
            <span className="text-xs text-[#6C747E]">
              {report.einnahmenCount}{' '}
              {report.einnahmenCount === 1 ? 'Einnahme' : 'Einnahmen'}
            </span>
          </div>

          <div className="sm:px-4">
            <span className="block text-xs text-[#A0A8B0]">
              Ausgaben (
              {selectedQuarter
                ? formatQuarterLabel(selectedQuarter)
                : selectedYear}
              )
            </span>
            <span className="mt-1 block font-mono text-2xl font-semibold text-[#F87171]">
              {formatCurrencyEur(report.ausgabenSumme)}
            </span>
            <span className="text-xs text-[#6C747E]">
              {report.ausgabenCount}{' '}
              {report.ausgabenCount === 1 ? 'Ausgabe' : 'Ausgaben'}
            </span>
          </div>

          <div className="sm:pl-4">
            <span className="block text-xs text-[#A0A8B0]">
              EÜR-Überschuss / Gewinn
            </span>
            <span
              className={`mt-1 block font-mono text-2xl font-semibold ${
                report.ueberschuss >= 0 ? 'text-[#E59A38]' : 'text-[#F87171]'
              }`}
            >
              {formatCurrencyEur(report.ueberschuss)}
            </span>
            <span className="text-xs text-[#6C747E]">
              Ohne Umsatzsteuer (§ 19 UStG)
            </span>
          </div>
        </div>
      </section>

      {/* Hinweis auf Aufträge mit noch offenen Zahlungen */}
      {report.ordersWithUnpaidBalance.length > 0 && (
        <section className="rounded-2xl border border-[#FBBF24]/35 bg-[#FBBF24]/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#FBBF24]">
              {report.ordersWithUnpaidBalance.length}{' '}
              {report.ordersWithUnpaidBalance.length === 1
                ? 'Auftrag hat'
                : 'Aufträge haben'}{' '}
              einen hinterlegten Preis mit noch offenem Zahlungseingang
            </p>
            <span className="text-[11px] text-[#A0A8B0]">
              Erst eingegangene Zahlungen zählen zur EÜR
            </span>
          </div>
          <div className="mt-2.5 divide-y divide-[#FBBF24]/20 border-t border-[#FBBF24]/20">
            {report.ordersWithUnpaidBalance.slice(0, 5).map(({ order, paidTotal, openAmount }) => {
              const kunde = customerMap.get(order.kundeId);
              const ws = workpieceMap.get(order.werkstueckId);
              return (
                <div
                  key={order.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onOpenOrderDetail(order)}
                    className="min-w-0 text-left text-[#F4F5F6] hover:text-[#E59A38]"
                  >
                    <span className="font-mono text-[#FBBF24]">
                      #{order.auftragsnummer}
                    </span>{' '}
                    · {formatQuarterLabel(order.geplantesQuartal)} ·{' '}
                    {ws?.bezeichnung ?? 'Werkstück'} ({kunde?.name ?? 'Kunde'}) ·{' '}
                    <span className="font-mono">
                      Offen: {formatCurrencyEur(openAmount)}
                    </span>
                    {paidTotal > 0
                      ? ` (bezahlt: ${formatCurrencyEur(paidTotal)})`
                      : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenOrderDetail(order)}
                    className="min-h-[32px] rounded-lg border border-[#FBBF24]/40 bg-[#1A1D21] px-2.5 font-semibold text-[#FBBF24] hover:border-[#FBBF24]"
                  >
                    Zahlung buchen
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Buchungen & Belege Liste */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 overflow-x-auto rounded-xl border border-[#2A2F36] bg-[#1A1D21] p-1">
            {(
              [
                ['alle', `Alle Buchungen (${report.entries.length})`],
                ['einnahmen', `Einnahmen (${report.einnahmenCount})`],
                ['ausgaben', `Ausgaben (${report.ausgabenCount})`],
                [
                  'mit_beleg',
                  `Mit Scan (${report.entries.filter((e) => e.hasAttachment).length})`,
                ],
              ] as Array<[LedgerFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLedgerFilter(key)}
                className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  ledgerFilter === key
                    ? 'bg-[#E59A38] text-[#111315]'
                    : 'text-[#A0A8B0] hover:text-[#F4F5F6]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => exportBelegeCsv(db)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-3 text-xs font-semibold text-[#A0A8B0] hover:text-[#F4F5F6]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Belege (.csv)</span>
          </button>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-8 text-center">
            <Receipt className="mx-auto h-6 w-6 text-[#A0A8B0]" />
            <p className="mt-2 text-sm text-[#A0A8B0]">
              Keine EÜR-Buchungen für diesen Zeitraum vorhanden.
            </p>
            <p className="mt-1 text-xs text-[#6C747E]">
              Erfasse Belege manuell, buche Zahlungseingänge am Auftrag oder erfasse einen
              Materialeinkauf mit Gesamtpreis.
            </p>
            <button
              type="button"
              onClick={() => openCreateBelegSheet('ausgabe')}
              className="mt-4 min-h-[44px] rounded-xl bg-[#22262B] px-4 py-2 text-sm font-semibold text-[#E59A38]"
            >
              + Ersten Beleg erfassen
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#2A2F36] rounded-2xl border border-[#2A2F36] bg-[#1A1D21]">
            {filteredEntries.map((entry) => {
              const isIncome = entry.typ === 'einnahme';
              const sourceOrder = entry.sourceOrderId
                ? orderMap.get(entry.sourceOrderId)
                : undefined;
              const sourceBeleg = entry.sourceBelegId
                ? (db.belege ?? []).find((b) => b.id === entry.sourceBelegId)
                : undefined;

              return (
                <div
                  key={entry.id}
                  className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#A0A8B0]">
                        {formatGermanDate(entry.datum)}
                      </span>
                      <span className="text-[#6C747E]">·</span>
                      <span className="font-mono text-[#E59A38]">
                        {formatQuarterLabel(entry.quartal)}
                      </span>
                      <span className="text-[#6C747E]">·</span>
                      <span className="text-[#A0A8B0]">{entry.kategorieLabel}</span>
                      {entry.land !== DEFAULT_COUNTRY_CODE && (
                        <>
                          <span className="text-[#6C747E]">·</span>
                          <span className="font-mono font-semibold text-[#38BDF8]">
                            {entry.landName} ({entry.land})
                          </span>
                        </>
                      )}
                      {entry.belegnummer && (
                        <>
                          <span className="text-[#6C747E]">·</span>
                          <span className="font-mono text-[#6C747E]">
                            Beleg {entry.belegnummer}
                          </span>
                        </>
                      )}
                    </div>

                    <p className="mt-1 font-medium text-[#F4F5F6]">
                      {entry.bezeichnung}
                    </p>
                    {entry.notiz && (
                      <p className="mt-0.5 text-xs text-[#A0A8B0]">{entry.notiz}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className={`font-mono text-base font-semibold ${
                        isIncome ? 'text-[#34D399]' : 'text-[#F87171]'
                      }`}
                    >
                      {isIncome ? '+' : '−'}
                      {formatCurrencyEur(entry.betrag)}
                    </span>

                    {entry.attachment && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewAttachment({
                            title: entry.bezeichnung,
                            anhang: entry.attachment!,
                          })
                        }
                        className="flex min-h-[38px] items-center gap-1 rounded-lg border border-[#2A2F36] bg-[#22262B] px-2.5 text-xs font-medium text-[#E59A38] hover:border-[#E59A38]/50"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Scan</span>
                      </button>
                    )}

                    {entry.quelle === 'material_einkauf' &&
                      entry.sourceMovementId &&
                      !entry.attachment && (
                        <label className="flex min-h-[38px] cursor-pointer items-center gap-1 rounded-lg border border-[#2A2F36] bg-[#22262B] px-2.5 text-xs font-medium text-[#A0A8B0] hover:text-[#E59A38]">
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>Beleg anhängen</span>
                          <input
                            type="file"
                            accept="image/*,application/pdf"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file && entry.sourceMovementId) {
                                void handleAttachToMovement(
                                  entry.sourceMovementId,
                                  file
                                );
                              }
                            }}
                          />
                        </label>
                      )}

                    {entry.quelle === 'auftrag_zahlung' && sourceOrder && (
                      <button
                        type="button"
                        onClick={() => onOpenOrderDetail(sourceOrder)}
                        className="min-h-[38px] rounded-lg border border-[#2A2F36] bg-[#22262B] px-2.5 text-xs font-medium text-[#A0A8B0] hover:text-[#F4F5F6]"
                      >
                        Auftrag
                      </button>
                    )}

                    {entry.quelle === 'beleg' && sourceBeleg && (
                      <button
                        type="button"
                        onClick={() => openEditBelegSheet(sourceBeleg)}
                        aria-label="Beleg bearbeiten"
                        className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#2A2F36] bg-[#22262B] text-[#A0A8B0] hover:text-[#F4F5F6]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* BELEG CREATE/EDIT SHEET */}
      <BottomSheet
        open={belegSheetOpen}
        onClose={() => setBelegSheetOpen(false)}
        title={editingBeleg ? 'Beleg bearbeiten' : 'Beleg / Rechnung erfassen'}
        subtitle="Manuelle Erfassung & lokale Scan-Ablage (keine externe Verarbeitung)"
      >
        <form onSubmit={handleSaveBeleg} className="space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#2A2F36] bg-[#111315] p-1">
            <button
              type="button"
              onClick={() => {
                setBelegTyp('ausgabe');
                if (!EXPENSE_CATEGORIES.includes(belegKategorie)) {
                  setBelegKategorie('material');
                }
              }}
              className={`min-h-[44px] rounded-lg text-xs font-semibold ${
                belegTyp === 'ausgabe'
                  ? 'bg-[#22262B] text-[#F87171]'
                  : 'text-[#A0A8B0]'
              }`}
            >
              − Ausgabe (Rechnung / Kosten)
            </button>
            <button
              type="button"
              onClick={() => {
                setBelegTyp('einnahme');
                if (!INCOME_CATEGORIES.includes(belegKategorie)) {
                  setBelegKategorie('sonstige_einnahme');
                }
              }}
              className={`min-h-[44px] rounded-lg text-xs font-semibold ${
                belegTyp === 'einnahme'
                  ? 'bg-[#22262B] text-[#34D399]'
                  : 'text-[#A0A8B0]'
              }`}
            >
              + Sonstige Einnahme
            </button>
          </div>

          {/* Scan / Upload Zone */}
          <div className="rounded-xl border border-dashed border-[#2A2F36] bg-[#111315] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#F4F5F6]">
                <Camera className="h-4 w-4 text-[#E59A38]" />
                <span>Rechnungsscan oder PDF lokal hinterlegen (optional)</span>
              </div>
              <label className="cursor-pointer rounded-lg border border-[#E59A38]/40 bg-[#E59A38]/10 px-3 py-1.5 text-xs font-semibold text-[#E59A38] hover:bg-[#E59A38]/20">
                <span>{belegAnhang ? 'Datei ersetzen' : 'Foto / PDF wählen'}</span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setBelegError(null);
                    try {
                      const processed = await processReceiptFileLocally(file);
                      setBelegAnhang(processed);
                    } catch (err) {
                      setBelegError(
                        err instanceof Error
                          ? err.message
                          : 'Datei konnte nicht gelesen werden.'
                      );
                    }
                  }}
                />
              </label>
            </div>

            {belegAnhang ? (
              <div className="space-y-2 rounded-lg border border-[#2A2F36] bg-[#1A1D21] p-2.5">
                {belegAnhang.mimeType.startsWith('image/') && (
                  <img
                    src={belegAnhang.dataUrl}
                    alt={belegAnhang.name}
                    className="max-h-48 w-full rounded object-contain bg-[#111315]"
                  />
                )}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-mono text-[#34D399]">
                    {belegAnhang.name} ({formatFileSize(belegAnhang.sizeBytes)})
                  </span>
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => downloadReceiptAttachment(belegAnhang)}
                      className="text-[#E59A38] hover:underline"
                    >
                      Laden
                    </button>
                    <button
                      type="button"
                      onClick={() => setBelegAnhang(undefined)}
                      className="text-[#F87171] hover:underline"
                    >
                      Entfernen
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#6C747E]">
                Wird lokal komprimiert und mit AES-256 im Tresor verschlüsselt gespeichert.
                Betrag &amp; Datum werden darunter manuell eingetragen.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Rechnungs-/Zahlungsdatum *
              </label>
              <input
                type="date"
                value={belegDatum}
                onChange={(e) => setBelegDatum(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Betrag (EUR) *
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={belegBetrag}
                onChange={(e) => setBelegBetrag(e.target.value)}
                placeholder="z. B. 149,90"
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Lieferant / Beschreibung *
            </label>
            <input
              type="text"
              value={belegBezeichnung}
              onChange={(e) => setBelegBezeichnung(e.target.value)}
              placeholder={
                belegTyp === 'ausgabe'
                  ? 'z. B. Holzhandel Müller, Stromabschlag, Fräser-Set'
                  : 'z. B. Reparaturpauschale oder Gutschrift'
              }
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Kategorie
              </label>
              <select
                value={belegKategorie}
                onChange={(e) =>
                  setBelegKategorie(e.target.value as BelegKategorie)
                }
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              >
                {(belegTyp === 'ausgabe'
                  ? EXPENSE_CATEGORIES
                  : INCOME_CATEGORIES
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {BELEG_KATEGORIE_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Belegnummer (optional)
              </label>
              <input
                type="text"
                value={belegNummer}
                onChange={(e) => setBelegNummer(e.target.value)}
                placeholder="z. B. RE-2026-042"
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Land (Standard: Deutschland)
              </label>
              <select
                value={belegLand}
                onChange={(e) => setBelegLand(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              >
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Auftrag verknüpfen (optional)
              </label>
              <select
                value={belegAuftragId}
                onChange={(e) => setBelegAuftragId(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              >
                <option value="">Kein Auftragsbezug</option>
                {db.auftraege.map((a) => (
                  <option key={a.id} value={a.id}>
                    #{a.auftragsnummer} · {formatQuarterLabel(a.geplantesQuartal)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Notiz (optional)
            </label>
            <input
              type="text"
              value={belegNotiz}
              onChange={(e) => setBelegNotiz(e.target.value)}
              placeholder="Zusätzlicher Hinweis für die Steuererklärung"
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          {belegError && (
            <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
              {belegError}
            </p>
          )}

          <div className="flex gap-3">
            {editingBeleg && (
              <button
                type="button"
                onClick={() => handleDeleteBeleg(editingBeleg.id)}
                aria-label="Beleg löschen"
                className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171] hover:bg-[#F87171]/20"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              className="min-h-[48px] flex-1 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
            >
              Beleg speichern
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* COUNTRY THRESHOLD EDIT SHEET */}
      <BottomSheet
        open={Boolean(limitEditCode)}
        onClose={() => setLimitEditCode(null)}
        title={
          limitEditCode
            ? `Umsatzgrenze: ${getCountryConfig(limitEditCode).name} (${limitEditCode})`
            : 'Umsatzgrenze anpassen'
        }
        subtitle="Kleinunternehmer-Jahresgrenze für dieses Land festlegen"
      >
        {limitEditCode && (
          <form onSubmit={handleSaveCountryLimit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Jahresumsatz-Grenze (EUR)
              </label>
              <input
                type="number"
                min={1}
                step="100"
                value={limitEditValue}
                onChange={(e) => setLimitEditValue(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-base text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              />
              <p className="mt-1 text-xs text-[#A0A8B0]">
                Standardwert für {getCountryConfig(limitEditCode).name}:{' '}
                {formatCurrencyEur(getCountryConfig(limitEditCode).defaultLimitEur)}
                {getCountryConfig(limitEditCode).note
                  ? ` (${getCountryConfig(limitEditCode).note})`
                  : ''}
              </p>
            </div>

            {limitEditError && (
              <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
                {limitEditError}
              </p>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => handleResetCountryLimit(limitEditCode)}
                className="min-h-[48px] rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 text-xs font-semibold text-[#A0A8B0] hover:text-[#F4F5F6]"
              >
                Standardwert
              </button>
              <button
                type="submit"
                className="min-h-[48px] flex-1 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
              >
                Grenze speichern
              </button>
            </div>
          </form>
        )}
      </BottomSheet>

      {/* ATTACHMENT PREVIEW SHEET */}
      <BottomSheet
        open={Boolean(previewAttachment)}
        onClose={() => setPreviewAttachment(null)}
        title={previewAttachment?.anhang.name ?? 'Beleg-Vorschau'}
        subtitle={previewAttachment?.title}
      >
        {previewAttachment && (
          <div className="space-y-4">
            {previewAttachment.anhang.mimeType.startsWith('image/') ? (
              <img
                src={previewAttachment.anhang.dataUrl}
                alt={previewAttachment.anhang.name}
                className="max-h-[65vh] w-full rounded-xl border border-[#2A2F36] bg-[#111315] object-contain"
              />
            ) : (
              <div className="rounded-xl border border-[#2A2F36] bg-[#111315] p-6 text-center text-sm text-[#A0A8B0]">
                PDF-Datei ({formatFileSize(previewAttachment.anhang.sizeBytes)}) lokal im
                Tresor gespeichert.
              </div>
            )}

            <button
              type="button"
              onClick={() => downloadReceiptAttachment(previewAttachment.anhang)}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
            >
              <Download className="h-4 w-4" />
              <span>Beleg herunterladen</span>
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
