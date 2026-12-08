import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  History,
  PackagePlus,
  Paperclip,
  Plus,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  adjustMaterialStock,
  bookOutMaterialForOrder,
  calculateMaterialAvailability,
  calculateNextUnitPriceOnPurchase,
  compareQuarters,
  createId,
  formatCurrencyEur,
  formatGermanDate,
  formatQuarterLabel,
  getOrderMaterialList,
  getRemainingMaterialNeedForOrder,
  getTodayIsoDate,
  isOrderActive,
  roundCurrency,
  roundUnitPrice,
} from '../domain/calculations';
import {
  downloadReceiptAttachment,
  formatFileSize,
  processReceiptFileLocally,
} from '../domain/receiptFile';
import type {
  BelegAnhang,
  LagerbewegungGrund,
  Material,
  WorkshopDatabase,
} from '../types/domain';
import { BottomSheet } from './BottomSheet';

interface MaterialsViewProps {
  db: WorkshopDatabase;
  onUpdateDb: (updater: (prev: WorkshopDatabase) => WorkshopDatabase) => void;
  externalStockRequest?: {
    material: Material;
    nonce: number;
  } | null;
  onConsumeExternalRequest?: () => void;
}

const GRUND_LABELS: Record<LagerbewegungGrund, string> = {
  einkauf: 'Wareneingang',
  auftrag_abschluss: 'Auftragsabschluss',
  korrektur: 'Bestandskorrektur',
  storno_rueckbuchung: 'Rückbuchung',
};

function parseDecimalInput(raw: string): number {
  if (!raw.trim()) return 0;
  const normalized = raw.replace(',', '.').trim();
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export const MaterialsView: React.FC<MaterialsViewProps> = ({
  db,
  onUpdateDb,
  externalStockRequest,
  onConsumeExternalRequest,
}) => {
  // Material Create/Edit Sheet
  const [matSheetOpen, setMatSheetOpen] = useState(false);
  const [editingMat, setEditingMat] = useState<Material | null>(null);
  const [matName, setMatName] = useState('');
  const [matEinheit, setMatEinheit] = useState('Stk.');
  const [matBestand, setMatBestand] = useState('0');
  const [matGesamtpreis, setMatGesamtpreis] = useState('');
  const [matEinzelpreis, setMatEinzelpreis] = useState('');
  const [matNotiz, setMatNotiz] = useState('');
  const [matError, setMatError] = useState<string | null>(null);

  // Stock Movement Sheet
  const [bookTarget, setBookTarget] = useState<Material | null>(null);
  const [bookType, setBookType] = useState<'zugang' | 'abgang'>('zugang');
  const [bookAmount, setBookAmount] = useState('1');
  const [bookGesamtpreis, setBookGesamtpreis] = useState('');
  const [bookNotiz, setBookNotiz] = useState('');
  const [bookOrderId, setBookOrderId] = useState('');
  const [bookBelegDatum, setBookBelegDatum] = useState(getTodayIsoDate());
  const [bookBelegAnhang, setBookBelegAnhang] = useState<BelegAnhang | undefined>(
    undefined
  );
  const [bookError, setBookError] = useState<string | null>(null);

  const openBookSheet = (mat: Material) => {
    setBookTarget(mat);
    setBookType('zugang');
    setBookAmount('1');
    setBookGesamtpreis('');
    setBookNotiz('');
    setBookOrderId('');
    setBookBelegDatum(getTodayIsoDate());
    setBookBelegAnhang(undefined);
    setBookError(null);
  };

  useEffect(() => {
    if (!externalStockRequest) return;
    openBookSheet(externalStockRequest.material);
    onConsumeExternalRequest?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalStockRequest?.nonce]);

  const materialReaches = useMemo(
    () => db.materialien.map((m) => calculateMaterialAvailability(db, m)),
    [db]
  );

  const totalStockValue = useMemo(
    () => roundCurrency(materialReaches.reduce((sum, r) => sum + r.lagerwert, 0)),
    [materialReaches]
  );

  const totalBoundCost = useMemo(
    () => roundCurrency(materialReaches.reduce((sum, r) => sum + r.gebundeneKosten, 0)),
    [materialReaches]
  );

  const materialMap = useMemo(
    () => new Map(db.materialien.map((m) => [m.id, m])),
    [db.materialien]
  );

  const customerMap = useMemo(
    () => new Map(db.kunden.map((k) => [k.id, k])),
    [db.kunden]
  );

  const workpieceMap = useMemo(
    () => new Map(db.werkstuecke.map((w) => [w.id, w])),
    [db.werkstuecke]
  );

  const matchingOpenOrdersForBookTarget = useMemo(() => {
    if (!bookTarget) return [];
    return db.auftraege
      .filter((a) => isOrderActive(a))
      .map((order) => {
        const match = getOrderMaterialList(db, order).find(
          (l) => l.material.id === bookTarget.id
        );
        const needed = match?.mengeProWerkstueck ?? 0;
        if (needed <= 0) return null;
        const rem = getRemainingMaterialNeedForOrder(order, bookTarget.id, needed);
        if (rem <= 0) return null;
        return {
          order,
          menge: rem,
          gesamtBedarf: needed,
          kundeName: customerMap.get(order.kundeId)?.name ?? 'Kunde',
          wsName: workpieceMap.get(order.werkstueckId)?.bezeichnung ?? 'Werkstück',
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => compareQuarters(a.order.geplantesQuartal, b.order.geplantesQuartal));
  }, [bookTarget, db, customerMap, workpieceMap]);

  const bookPricePreview = useMemo(() => {
    if (!bookTarget || bookType !== 'zugang') return null;
    const qty = Number(bookAmount);
    const total = parseDecimalInput(bookGesamtpreis);
    if (!qty || qty <= 0 || total <= 0) return null;
    return calculateNextUnitPriceOnPurchase(
      bookTarget.aktuellerBestand,
      bookTarget.einkaufspreisProEinheit ?? 0,
      qty,
      total
    );
  }, [bookTarget, bookType, bookAmount, bookGesamtpreis]);

  const openCreateMaterial = () => {
    setEditingMat(null);
    setMatName('');
    setMatEinheit('Stk.');
    setMatBestand('0');
    setMatGesamtpreis('');
    setMatEinzelpreis('');
    setMatNotiz('');
    setMatError(null);
    setMatSheetOpen(true);
  };

  const openEditMaterial = (mat: Material) => {
    setEditingMat(mat);
    setMatName(mat.name);
    setMatEinheit(mat.einheit);
    setMatBestand(String(mat.aktuellerBestand));
    setMatGesamtpreis('');
    setMatEinzelpreis(
      mat.einkaufspreisProEinheit > 0
        ? String(roundCurrency(mat.einkaufspreisProEinheit))
        : '0'
    );
    setMatNotiz(mat.notiz);
    setMatError(null);
    setMatSheetOpen(true);
  };

  const handleSaveMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    if (!matName.trim()) {
      setMatError('Bitte einen Materialnamen eingeben.');
      return;
    }
    const bestand = Math.max(0, Number(matBestand) || 0);
    const parsedGesamt = parseDecimalInput(matGesamtpreis);
    const parsedEinzel = parseDecimalInput(matEinzelpreis);
    const now = new Date().toISOString();

    if (editingMat) {
      const nextUnitPrice =
        matEinzelpreis.trim() !== ''
          ? roundUnitPrice(parsedEinzel)
          : editingMat.einkaufspreisProEinheit ?? 0;

      onUpdateDb((prev) => ({
        ...prev,
        materialien: prev.materialien.map((m) =>
          m.id === editingMat.id
            ? {
                ...m,
                name: matName.trim(),
                einheit: matEinheit.trim() || 'Stk.',
                einkaufspreisProEinheit: nextUnitPrice,
                notiz: matNotiz.trim(),
                aktualisiertAm: now,
              }
            : m
        ),
      }));
    } else {
      const newMatId = createId('mat');
      let unitPrice = 0;
      if (parsedEinzel > 0) {
        unitPrice = roundUnitPrice(parsedEinzel);
      } else if (bestand > 0 && parsedGesamt > 0) {
        unitPrice = roundUnitPrice(parsedGesamt / bestand);
      }
      const totalForLog =
        parsedGesamt > 0
          ? roundCurrency(parsedGesamt)
          : bestand > 0 && unitPrice > 0
          ? roundCurrency(bestand * unitPrice)
          : undefined;

      onUpdateDb((prev) => ({
        ...prev,
        materialien: [
          ...prev.materialien,
          {
            id: newMatId,
            name: matName.trim(),
            einheit: matEinheit.trim() || 'Stk.',
            aktuellerBestand: bestand,
            einkaufspreisProEinheit: unitPrice,
            notiz: matNotiz.trim(),
            erstelltAm: now,
            aktualisiertAm: now,
          },
        ],
        lagerbewegungen:
          bestand > 0
            ? [
                {
                  id: createId('mov'),
                  materialId: newMatId,
                  delta: bestand,
                  grund: 'einkauf',
                  gesamtpreis: totalForLog,
                  stueckpreis: unitPrice > 0 ? unitPrice : undefined,
                  zeitstempel: now,
                  notiz: 'Anfangsbestand bei Materialanlage',
                },
                ...prev.lagerbewegungen,
              ]
            : prev.lagerbewegungen,
      }));
    }

    setMatSheetOpen(false);
  };

  const handleDeleteMaterial = (matId: string) => {
    onUpdateDb((prev) => ({
      ...prev,
      materialien: prev.materialien.filter((m) => m.id !== matId),
      stuecklisten: prev.stuecklisten.filter((s) => s.materialId !== matId),
      auftraege: prev.auftraege.map((a) =>
        a.materialOverride
          ? {
              ...a,
              materialOverride: a.materialOverride.filter(
                (item) => item.materialId !== matId
              ),
            }
          : a
      ),
    }));
    setMatSheetOpen(false);
  };

  const handleBookStock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookTarget) return;
    const qty = Number(bookAmount);
    if (!qty || qty <= 0) {
      setBookError('Bitte eine gültige Menge größer 0 eingeben.');
      return;
    }

    const currentMat = db.materialien.find((m) => m.id === bookTarget.id);
    if (!currentMat) return;

    if (bookType === 'abgang' && qty > currentMat.aktuellerBestand) {
      setBookError(
        `Abgang (${qty}) übersteigt aktuellen Lagerbestand (${currentMat.aktuellerBestand}).`
      );
      return;
    }

    if (bookType === 'abgang' && bookOrderId) {
      onUpdateDb((prev) =>
        bookOutMaterialForOrder(prev, bookTarget.id, qty, bookOrderId, bookNotiz)
      );
    } else {
      const delta = bookType === 'zugang' ? qty : -qty;
      const grund: LagerbewegungGrund =
        bookType === 'zugang' ? 'einkauf' : 'korrektur';
      const parsedTotal =
        bookType === 'zugang' ? parseDecimalInput(bookGesamtpreis) : 0;

      onUpdateDb((prev) =>
        adjustMaterialStock(
          prev,
          bookTarget.id,
          delta,
          grund,
          bookNotiz || (bookType === 'zugang' ? 'Wareneingang' : 'Manuelle Korrektur'),
          undefined,
          bookType === 'zugang'
            ? {
                gesamtpreis: parsedTotal > 0 ? parsedTotal : undefined,
                belegDatum: bookBelegDatum || undefined,
                belegAnhang: bookBelegAnhang,
              }
            : undefined
        )
      );
    }

    setBookTarget(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F6] sm:text-3xl">
            Materialbestand &amp; Kosten
          </h1>
          <p className="mt-1 text-sm text-[#A0A8B0]">
            Bestandspflege, Einkaufspreise, Lagerwert und Werkstück-Zuordnung
            {db.materialien.length > 0 && (
              <>
                <span className="mx-2 text-[#6C747E]">·</span>
                <span>
                  Lagerwert:{' '}
                  <strong className="font-mono text-[#F4F5F6]">
                    {formatCurrencyEur(totalStockValue)}
                  </strong>
                </span>
                {totalBoundCost > 0 && (
                  <>
                    <span className="mx-2 text-[#6C747E]">·</span>
                    <span>
                      Gebunden:{' '}
                      <strong className="font-mono text-[#E59A38]">
                        {formatCurrencyEur(totalBoundCost)}
                      </strong>
                    </span>
                  </>
                )}
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateMaterial}
          className="flex min-h-[48px] items-center gap-2 rounded-xl bg-[#E59A38] px-4 py-2.5 text-sm font-semibold text-[#111315] transition-colors hover:bg-[#EDA94E] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Neues Material</span>
        </button>
      </div>

      {/* Material Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {materialReaches.map((reach) => {
          const isAlert = reach.status === 'fehlbestand';
          const statusColor = isAlert ? 'text-[#F87171]' : 'text-[#34D399]';
          const statusText = isAlert
            ? `Fehlbestand (${reach.fehlmenge} ${reach.material.einheit})`
            : 'Gedeckt';

          return (
            <div
              key={reach.material.id}
              className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="font-display text-lg font-semibold text-[#F4F5F6]">
                      {reach.material.name}
                    </h2>
                    <span className={`flex items-center gap-1 text-xs font-semibold ${statusColor}`}>
                      {reach.status === 'gedeckt' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      <span>{statusText}</span>
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-[#E59A38]">
                    Einkaufspreis:{' '}
                    {reach.einkaufspreisProEinheit > 0
                      ? `${formatCurrencyEur(reach.einkaufspreisProEinheit)} / ${reach.material.einheit}`
                      : 'Noch nicht hinterlegt'}
                  </p>
                  {reach.material.notiz && (
                    <p className="mt-0.5 text-xs text-[#A0A8B0]">{reach.material.notiz}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openBookSheet(reach.material)}
                    className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-semibold text-[#E59A38] hover:border-[#E59A38]/50"
                  >
                    <PackagePlus className="h-4 w-4" />
                    <span>Buchen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditMaterial(reach.material)}
                    aria-label="Material bearbeiten"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2A2F36] bg-[#22262B] text-[#A0A8B0] hover:text-[#F4F5F6]"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 divide-x divide-[#2A2F36] border-t border-b border-[#2A2F36] py-3">
                <div className="pr-3">
                  <span className="block text-xs text-[#A0A8B0]">Physisch</span>
                  <span className="mt-0.5 block font-mono text-lg font-semibold text-[#F4F5F6]">
                    {reach.physischerBestand} {reach.material.einheit}
                  </span>
                  <span className="mt-0.5 block font-mono text-xs text-[#6C747E]">
                    Wert {formatCurrencyEur(reach.lagerwert)}
                  </span>
                </div>
                <div className="px-3">
                  <span className="block text-xs text-[#A0A8B0]">Gebunden</span>
                  <span className="mt-0.5 block font-mono text-lg font-semibold text-[#F4F5F6]">
                    {reach.gebundenerBedarf} {reach.material.einheit}
                  </span>
                  <span className="mt-0.5 block font-mono text-xs text-[#6C747E]">
                    {formatCurrencyEur(reach.gebundeneKosten)}
                  </span>
                </div>
                <div className="pl-3">
                  <span className="block text-xs text-[#A0A8B0]">Verfügbar</span>
                  <span className={`mt-0.5 block font-mono text-lg font-semibold ${statusColor}`}>
                    {reach.verfuegbarerBestand} {reach.material.einheit}
                  </span>
                </div>
              </div>

              <div className="mt-3 text-xs text-[#A0A8B0]">
                <span className="block font-medium text-[#F4F5F6]">
                  Zugeordnete Werkstücke
                </span>
                {reach.deckbareWerkstuecke.length === 0 ? (
                  <p className="mt-1 text-[#6C747E]">
                    Noch keinem Werkstück zugeordnet.
                  </p>
                ) : (
                  <div className="mt-1.5 space-y-1">
                    {reach.deckbareWerkstuecke.map((d) => (
                      <div
                        key={d.werkstueck.id}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate">
                          {d.werkstueck.bezeichnung} ({d.mengeProWerkstueck}{' '}
                          {reach.material.einheit}
                          {reach.einkaufspreisProEinheit > 0
                            ? ` · ${formatCurrencyEur(
                                roundCurrency(
                                  d.mengeProWerkstueck * reach.einkaufspreisProEinheit
                                )
                              )}`
                            : ''}
                          )
                        </span>
                        <span className="shrink-0 font-mono text-[#F4F5F6]">
                          noch {d.zusaetzlichMoeglich} möglich
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Recent Stock Movements */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#A0A8B0]" />
          <h2 className="font-display text-lg font-semibold text-[#F4F5F6]">
            Letzte Bestandsbewegungen
          </h2>
        </div>

        {db.lagerbewegungen.length === 0 ? (
          <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-6 text-sm text-[#A0A8B0]">
            Noch keine Lagerbewegungen protokolliert.
          </div>
        ) : (
          <div className="divide-y divide-[#2A2F36] rounded-2xl border border-[#2A2F36] bg-[#1A1D21]">
            {db.lagerbewegungen.slice(0, 15).map((mov) => {
              const mat = materialMap.get(mov.materialId);
              const positive = mov.delta > 0;
              return (
                <div
                  key={mov.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#F4F5F6]">
                      {mat?.name ?? 'Material'}{' '}
                      <span className="text-xs font-normal text-[#A0A8B0]">
                        · {GRUND_LABELS[mov.grund]}
                      </span>
                    </p>
                    <p className="truncate text-xs text-[#6C747E]">
                      <span className="font-mono">
                        {formatGermanDate(mov.belegDatum || mov.zeitstempel)}
                      </span>
                      {mov.gesamtpreis && mov.gesamtpreis > 0
                        ? ` · Einkauf ${formatCurrencyEur(mov.gesamtpreis)}${
                            mov.stueckpreis
                              ? ` (${formatCurrencyEur(mov.stueckpreis)}/${mat?.einheit ?? 'Stk.'})`
                              : ''
                          }`
                        : ''}
                      {mov.notiz ? ` · ${mov.notiz}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {mov.belegAnhang && (
                      <button
                        type="button"
                        onClick={() => downloadReceiptAttachment(mov.belegAnhang!)}
                        title={`Beleg herunterladen: ${mov.belegAnhang.name}`}
                        className="flex min-h-[34px] items-center gap-1 rounded-lg border border-[#2A2F36] bg-[#22262B] px-2 text-xs text-[#E59A38] hover:border-[#E59A38]/50"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Beleg</span>
                      </button>
                    )}
                    <span
                      className={`font-mono text-sm font-semibold ${
                        positive ? 'text-[#34D399]' : 'text-[#F87171]'
                      }`}
                    >
                      {positive ? `+${mov.delta}` : mov.delta} {mat?.einheit ?? ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Create/Edit Material Sheet */}
      <BottomSheet
        open={matSheetOpen}
        onClose={() => setMatSheetOpen(false)}
        title={editingMat ? 'Material bearbeiten' : 'Neues Material anlegen'}
      >
        <form onSubmit={handleSaveMaterial} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Materialname *
            </label>
            <input
              type="text"
              value={matName}
              onChange={(e) => setMatName(e.target.value)}
              placeholder="z. B. Resonanzböden, Mechaniken, Wirbel"
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Einheit
              </label>
              <input
                type="text"
                value={matEinheit}
                onChange={(e) => setMatEinheit(e.target.value)}
                placeholder="Stk., m², kg..."
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Einkaufspreis / {matEinheit.trim() || 'Einheit'} (€)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={matEinzelpreis}
                onChange={(e) => {
                  const val = e.target.value;
                  setMatEinzelpreis(val);
                  if (!editingMat) {
                    const qty = Number(matBestand) || 0;
                    const p = parseDecimalInput(val);
                    setMatGesamtpreis(
                      qty > 0 && p > 0 ? String(roundCurrency(qty * p)) : ''
                    );
                  }
                }}
                placeholder="0,00"
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              />
            </div>
          </div>

          {!editingMat && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                  Anfangsbestand
                </label>
                <input
                  type="number"
                  min={0}
                  value={matBestand}
                  onChange={(e) => {
                    const nextBestand = e.target.value;
                    setMatBestand(nextBestand);
                    const qty = Number(nextBestand) || 0;
                    const ges = parseDecimalInput(matGesamtpreis);
                    if (qty > 0 && ges > 0) {
                      setMatEinzelpreis(String(roundCurrency(ges / qty)));
                    }
                  }}
                  className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                  Gesamtpreis Anfangsbestand (€)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={matGesamtpreis}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMatGesamtpreis(val);
                    const qty = Number(matBestand) || 0;
                    const ges = parseDecimalInput(val);
                    if (qty > 0 && ges > 0) {
                      setMatEinzelpreis(String(roundCurrency(ges / qty)));
                    } else if (!val.trim()) {
                      setMatEinzelpreis('');
                    }
                  }}
                  placeholder="Optional"
                  className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
            </div>
          )}

          {editingMat && (
            <p className="text-xs text-[#A0A8B0]">
              Hinweis: Bei Wareneingängen mit Restbestand wird automatisch der höhere
              Einkaufspreis angesetzt. Hier kannst du den hinterlegten Preis jederzeit
              manuell korrigieren.
            </p>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Notiz (Lieferant, Maße...)
            </label>
            <input
              type="text"
              value={matNotiz}
              onChange={(e) => setMatNotiz(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          {matError && (
            <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
              {matError}
            </p>
          )}

          <div className="flex gap-3">
            {editingMat && db.materialien.length > 1 && (
              <button
                type="button"
                onClick={() => handleDeleteMaterial(editingMat.id)}
                aria-label="Material löschen"
                className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171] hover:bg-[#F87171]/20"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              className="min-h-[48px] flex-1 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
            >
              Material speichern
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* Book Stock Sheet */}
      <BottomSheet
        open={Boolean(bookTarget)}
        onClose={() => setBookTarget(null)}
        title={bookTarget ? `Bestand buchen: ${bookTarget.name}` : 'Bestand buchen'}
        subtitle={
          bookTarget
            ? `Aktuell im Lager: ${bookTarget.aktuellerBestand} ${bookTarget.einheit}${
                bookTarget.einkaufspreisProEinheit > 0
                  ? ` · Aktueller Preis: ${formatCurrencyEur(
                      bookTarget.einkaufspreisProEinheit
                    )}/${bookTarget.einheit}`
                  : ''
              }`
            : undefined
        }
      >
        <form onSubmit={handleBookStock} className="space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#2A2F36] bg-[#111315] p-1">
            <button
              type="button"
              onClick={() => setBookType('zugang')}
              className={`min-h-[44px] rounded-lg text-xs font-semibold ${
                bookType === 'zugang'
                  ? 'bg-[#22262B] text-[#34D399]'
                  : 'text-[#A0A8B0]'
              }`}
            >
              + Wareneingang
            </button>
            <button
              type="button"
              onClick={() => setBookType('abgang')}
              className={`min-h-[44px] rounded-lg text-xs font-semibold ${
                bookType === 'abgang'
                  ? 'bg-[#22262B] text-[#F87171]'
                  : 'text-[#A0A8B0]'
              }`}
            >
              − Korrektur / Abgang
            </button>
          </div>

          {bookType === 'abgang' && matchingOpenOrdersForBookTarget.length > 0 && (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Auftragsbezug (optional)
              </label>
              <select
                value={bookOrderId}
                onChange={(e) => {
                  const nextOrderId = e.target.value;
                  setBookOrderId(nextOrderId);
                  const found = matchingOpenOrdersForBookTarget.find(
                    (x) => x.order.id === nextOrderId
                  );
                  if (found) {
                    setBookAmount(String(found.menge));
                  }
                }}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              >
                <option value="">
                  Ohne Auftragsbezug (z. B. Verlust / Inventur)
                </option>
                {matchingOpenOrdersForBookTarget.map(
                  ({ order, menge, gesamtBedarf, kundeName, wsName }) => (
                    <option key={order.id} value={order.id}>
                      Für #{order.auftragsnummer} · {formatQuarterLabel(order.geplantesQuartal)} ·{' '}
                      {wsName} · {kundeName} (
                      {menge < gesamtBedarf
                        ? `noch ${menge} von ${gesamtBedarf}`
                        : menge}{' '}
                      {bookTarget?.einheit ?? ''})
                    </option>
                  )
                )}
              </select>
              <p className="mt-1.5 text-xs text-[#A0A8B0]">
                {bookOrderId
                  ? 'Dieses Material wird für den gewählten Auftrag als entnommen markiert und nicht mehr doppelt reserviert.'
                  : 'Hinweis: Ohne Auftragsbezug bleibt der Bedarf offener Aufträge weiterhin reserviert.'}
              </p>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Menge ({bookTarget?.einheit ?? 'Stk.'})
            </label>
            <input
              type="number"
              min={1}
              value={bookAmount}
              onChange={(e) => setBookAmount(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-base text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          {bookType === 'zugang' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                    Gesamtpreis (€, optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={bookGesamtpreis}
                    onChange={(e) => setBookGesamtpreis(e.target.value)}
                    placeholder="z. B. 520,00"
                    className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-base text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                    Rechnungs-/Zahlungsdatum (EÜR)
                  </label>
                  <input
                    type="date"
                    value={bookBelegDatum}
                    onChange={(e) => setBookBelegDatum(e.target.value)}
                    className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                  />
                </div>
              </div>

              {bookPricePreview && bookTarget && (
                <div className="rounded-xl border border-[#2A2F36] bg-[#111315] p-3 text-xs text-[#A0A8B0] space-y-1">
                  <p className="font-mono text-[#F4F5F6]">
                    Neuer Einkaufspreis aus Buchung:{' '}
                    {formatCurrencyEur(bookPricePreview.purchaseUnitPrice ?? 0)} /{' '}
                    {bookTarget.einheit}
                  </p>
                  {bookTarget.aktuellerBestand > 0 &&
                  bookTarget.einkaufspreisProEinheit > 0 ? (
                    <p>
                      Da noch Restbestand ({bookTarget.aktuellerBestand}{' '}
                      {bookTarget.einheit} zu{' '}
                      {formatCurrencyEur(bookTarget.einkaufspreisProEinheit)}) vorhanden
                      ist, wird der höhere Preis als Kostenansatz verwendet:{' '}
                      <strong className="font-mono text-[#E59A38]">
                        {formatCurrencyEur(bookPricePreview.nextUnitPrice)} /{' '}
                        {bookTarget.einheit}
                      </strong>
                    </p>
                  ) : (
                    <p>
                      Neuer Kostenansatz:{' '}
                      <strong className="font-mono text-[#34D399]">
                        {formatCurrencyEur(bookPricePreview.nextUnitPrice)} /{' '}
                        {bookTarget.einheit}
                      </strong>
                    </p>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-[#2A2F36] bg-[#111315] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#F4F5F6]">
                    Rechnung / Beleg lokal anhängen (optional)
                  </span>
                  {bookBelegAnhang ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => downloadReceiptAttachment(bookBelegAnhang)}
                        className="flex items-center gap-1 text-xs text-[#34D399] hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>
                          {bookBelegAnhang.name} ({formatFileSize(bookBelegAnhang.sizeBytes)})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBookBelegAnhang(undefined)}
                        className="text-xs text-[#F87171] hover:underline"
                      >
                        Entfernen
                      </button>
                    </div>
                  ) : (
                    <label className="cursor-pointer rounded-lg border border-[#2A2F36] bg-[#22262B] px-3 py-1.5 text-xs font-semibold text-[#E59A38] hover:border-[#E59A38]/50">
                      <span>Foto / PDF wählen</span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setBookError(null);
                          try {
                            const processed = await processReceiptFileLocally(file);
                            setBookBelegAnhang(processed);
                          } catch (err) {
                            setBookError(
                              err instanceof Error
                                ? err.message
                                : 'Beleg konnte nicht geladen werden.'
                            );
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Beleg / Notiz (optional)
            </label>
            <input
              type="text"
              value={bookNotiz}
              onChange={(e) => setBookNotiz(e.target.value)}
              placeholder="z. B. Lieferung Oktober oder Inventur"
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          {bookError && (
            <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
              {bookError}
            </p>
          )}

          <button
            type="submit"
            className="min-h-[48px] w-full rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
          >
            Buchung speichern
          </button>
        </form>
      </BottomSheet>
    </div>
  );
};
