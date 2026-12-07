import {
  CURRENT_SCHEMA_VERSION,
  type Auftrag,
  type AuftragPause,
  type Lagerbewegung,
  type LagerbewegungGrund,
  type Material,
  type Werkstueck,
  type WorkshopDatabase,
} from '../types/domain';

const EUR_FORMATTER = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
});

export function formatCurrencyEur(amount: number): string {
  return EUR_FORMATTER.format(Number.isFinite(amount) ? amount : 0);
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundUnitPrice(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getCurrentQuarter(date = new Date()): string {
  const year = date.getFullYear();
  const quarter = Math.floor(date.getMonth() / 3) + 1;
  return `${year}-Q${quarter}`;
}

export function parseQuarter(quarterStr: string): { year: number; quarter: number } {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarterStr);
  if (!match) {
    return { year: 2026, quarter: 1 };
  }
  return { year: Number(match[1]), quarter: Number(match[2]) };
}

export function compareQuarters(a: string, b: string): number {
  const pa = parseQuarter(a);
  const pb = parseQuarter(b);
  if (pa.year !== pb.year) return pa.year - pb.year;
  return pa.quarter - pb.quarter;
}

export function addQuarters(baseQuarter: string, offset: number): string {
  const { year, quarter } = parseQuarter(baseQuarter);
  const zeroBased = year * 4 + (quarter - 1) + offset;
  const nextYear = Math.floor(zeroBased / 4);
  const nextQuarter = (zeroBased % 4) + 1;
  return `${nextYear}-Q${nextQuarter}`;
}

export function generateQuarterOptions(pastQuarters = 2, futureQuarters = 10): string[] {
  const current = getCurrentQuarter();
  const list: string[] = [];
  for (let i = -pastQuarters; i <= futureQuarters; i++) {
    list.push(addQuarters(current, i));
  }
  return list;
}

export function formatQuarterLabel(quarterStr: string): string {
  const { year, quarter } = parseQuarter(quarterStr);
  return `Q${quarter} / ${year}`;
}

export function formatGermanDate(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function parseIsoDateUtcMs(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  return Date.UTC(year, month, day);
}

function formatUtcMsToIso(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(iso: string, days: number): string {
  const ms = parseIsoDateUtcMs(iso);
  if (ms === null) return iso;
  return formatUtcMsToIso(ms + days * 86_400_000);
}

function countWorkdaysInclusive(startIso: string, endIso: string): number {
  const startMs = parseIsoDateUtcMs(startIso);
  const endMs = parseIsoDateUtcMs(endIso);
  if (startMs === null || endMs === null || endMs < startMs) return 0;

  let count = 0;
  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    const dow = new Date(ms).getUTCDay(); // 0 = So .. 6 = Sa
    if (dow >= 1 && dow <= 5) {
      count++;
    }
  }
  return count;
}

export type DeckungsStatus = 'gedeckt' | 'fehlbestand';

export interface WerkstueckDeckung {
  werkstueck: Werkstueck;
  mengeProWerkstueck: number;
  zusaetzlichMoeglich: number;
}

export interface MaterialReichweite {
  material: Material;
  physischerBestand: number;
  gebundenerBedarf: number;
  verfuegbarerBestand: number;
  fehlmenge: number;
  einkaufspreisProEinheit: number;
  lagerwert: number;
  gebundeneKosten: number;
  status: DeckungsStatus;
  offeneAuftraegeMitMaterial: Auftrag[];
  deckbareWerkstuecke: WerkstueckDeckung[];
}

export function isOrderActive(auftrag: Auftrag): boolean {
  return (
    auftrag.status === 'offen' ||
    auftrag.status === 'anzahlung_getaetigt' ||
    auftrag.status === 'in_arbeit'
  );
}

export function getActiveOpenPause(auftrag: Auftrag): AuftragPause | undefined {
  return (auftrag.pausen ?? []).find((p) => !p.bis);
}

export function isOrderPaused(
  auftrag: Auftrag,
  refDate = getTodayIsoDate()
): boolean {
  if (auftrag.status !== 'in_arbeit') return false;
  return (auftrag.pausen ?? []).some(
    (p) =>
      (!p.bis && p.von <= refDate) ||
      (Boolean(p.bis) && p.von <= refDate && refDate <= (p.bis as string))
  );
}

export interface OrderWorkTimeSummary {
  startDate: string;
  effectiveEndDate: string;
  isCompleted: boolean;
  isPausedNow: boolean;
  grossWorkdays: number;
  pausedWorkdays: number;
  netWorkdays: number;
  weeklyHours: number;
  hoursPerWorkday: number;
  totalHours: number;
}

export function calculateOrderWorkTime(
  order: Auftrag,
  defaultWeeklyHours = 40,
  referenceEndIso = getTodayIsoDate()
): OrderWorkTimeSummary | null {
  if (!order.arbeitsbeginnDatum) return null;
  const startMs = parseIsoDateUtcMs(order.arbeitsbeginnDatum);
  if (startMs === null) return null;

  const isCompleted = order.status === 'abgeschlossen';
  const effectiveEndDate = isCompleted
    ? order.abschlussDatum || getTodayIsoDate()
    : referenceEndIso;
  const endMs = parseIsoDateUtcMs(effectiveEndDate);
  const weeklyHours =
    order.woechentlicheArbeitsstundenOverride &&
    order.woechentlicheArbeitsstundenOverride > 0
      ? order.woechentlicheArbeitsstundenOverride
      : defaultWeeklyHours > 0
      ? defaultWeeklyHours
      : 40;
  const hoursPerWorkday = weeklyHours / 5;
  const pausedNow = isOrderPaused(order, referenceEndIso);

  if (endMs === null || endMs < startMs) {
    return {
      startDate: order.arbeitsbeginnDatum,
      effectiveEndDate,
      isCompleted,
      isPausedNow: pausedNow,
      grossWorkdays: 0,
      pausedWorkdays: 0,
      netWorkdays: 0,
      weeklyHours,
      hoursPerWorkday,
      totalHours: 0,
    };
  }

  const grossWorkdays = countWorkdaysInclusive(
    order.arbeitsbeginnDatum,
    effectiveEndDate
  );

  const pausedWorkdaySet = new Set<number>();
  for (const pause of order.pausen ?? []) {
    const pStartMs = parseIsoDateUtcMs(pause.von);
    const pEndIso = pause.bis || effectiveEndDate;
    const pEndMs = parseIsoDateUtcMs(pEndIso);
    if (pStartMs === null || pEndMs === null) continue;
    const clampedStart = Math.max(startMs, pStartMs);
    const clampedEnd = Math.min(endMs, pEndMs);
    if (clampedEnd < clampedStart) continue;
    for (let ms = clampedStart; ms <= clampedEnd; ms += 86_400_000) {
      const dow = new Date(ms).getUTCDay();
      if (dow >= 1 && dow <= 5) {
        pausedWorkdaySet.add(ms);
      }
    }
  }

  const pausedWorkdays = pausedWorkdaySet.size;
  const netWorkdays = Math.max(0, grossWorkdays - pausedWorkdays);
  const totalHours = Math.round(netWorkdays * hoursPerWorkday * 10) / 10;

  return {
    startDate: order.arbeitsbeginnDatum,
    effectiveEndDate,
    isCompleted,
    isPausedNow: pausedNow,
    grossWorkdays,
    pausedWorkdays,
    netWorkdays,
    weeklyHours,
    hoursPerWorkday,
    totalHours,
  };
}

export interface WorkpieceWorkTimeStats {
  completedCount: number;
  averageHoursFromOrders: number | null;
  startwertHours: number | null;
  effectiveEstimateHours: number | null;
  minHours: number | null;
  maxHours: number | null;
}

export function calculateWorkpieceWorkTimeStats(
  db: WorkshopDatabase,
  werkstueckId: string
): WorkpieceWorkTimeStats {
  const ws = db.werkstuecke.find((w) => w.id === werkstueckId);
  const startwertHours =
    ws?.startwertArbeitsstunden && ws.startwertArbeitsstunden > 0
      ? ws.startwertArbeitsstunden
      : null;

  const durations: number[] = [];
  for (const order of db.auftraege) {
    if (
      order.werkstueckId !== werkstueckId ||
      order.status !== 'abgeschlossen' ||
      !order.arbeitsbeginnDatum ||
      !order.abschlussDatum ||
      order.abschlussDatum < order.arbeitsbeginnDatum
    ) {
      continue;
    }
    const summary = calculateOrderWorkTime(
      order,
      db.settings.woechentlicheArbeitsstunden
    );
    if (summary) {
      durations.push(summary.totalHours);
    }
  }

  const completedCount = durations.length;
  const averageHoursFromOrders =
    completedCount > 0
      ? Math.round(
          (durations.reduce((sum, h) => sum + h, 0) / completedCount) * 10
        ) / 10
      : null;

  return {
    completedCount,
    averageHoursFromOrders,
    startwertHours,
    effectiveEstimateHours: averageHoursFromOrders ?? startwertHours,
    minHours: completedCount > 0 ? Math.min(...durations) : null,
    maxHours: completedCount > 0 ? Math.max(...durations) : null,
  };
}

export function calculateNextUnitPriceOnPurchase(
  existingStock: number,
  existingUnitPrice: number,
  purchaseQty: number,
  purchaseTotalPrice?: number
): { nextUnitPrice: number; purchaseUnitPrice?: number } {
  const safeExistingPrice = Math.max(0, existingUnitPrice || 0);
  if (
    purchaseQty <= 0 ||
    purchaseTotalPrice === undefined ||
    !Number.isFinite(purchaseTotalPrice) ||
    purchaseTotalPrice <= 0
  ) {
    return { nextUnitPrice: safeExistingPrice };
  }

  const purchaseUnitPrice = roundUnitPrice(purchaseTotalPrice / purchaseQty);
  if (existingStock > 0 && safeExistingPrice > 0) {
    return {
      nextUnitPrice: Math.max(safeExistingPrice, purchaseUnitPrice),
      purchaseUnitPrice,
    };
  }
  return {
    nextUnitPrice: purchaseUnitPrice,
    purchaseUnitPrice,
  };
}

export function calculateWorkpieceMaterialCost(
  db: WorkshopDatabase,
  werkstueckId: string
): number {
  const links = getWerkstueckMaterialList(db, werkstueckId);
  let total = 0;
  for (const link of links) {
    const unitPrice = Math.max(0, link.material.einkaufspreisProEinheit ?? 0);
    total += link.mengeProWerkstueck * unitPrice;
  }
  return roundCurrency(total);
}

export function calculateOrderMaterialCost(
  db: WorkshopDatabase,
  order: Auftrag
): number {
  if (
    order.status === 'abgeschlossen' &&
    typeof order.materialkostenSnapshot === 'number' &&
    Number.isFinite(order.materialkostenSnapshot)
  ) {
    return roundCurrency(order.materialkostenSnapshot);
  }
  return calculateWorkpieceMaterialCost(db, order.werkstueckId);
}

export function getDeductedQtyForOrder(
  auftrag: Auftrag,
  materialId: string,
  neededQty: number
): number {
  if (auftrag.abgebuchteMengen !== undefined) {
    return Math.max(0, auftrag.abgebuchteMengen[materialId] ?? 0);
  }
  if (
    auftrag.materialAbgebucht ||
    Boolean(auftrag.abgebuchteMaterialIds?.includes(materialId))
  ) {
    return neededQty;
  }
  return 0;
}

export function getRemainingMaterialNeedForOrder(
  auftrag: Auftrag,
  materialId: string,
  neededQty: number
): number {
  return Math.max(0, neededQty - getDeductedQtyForOrder(auftrag, materialId, neededQty));
}

export function isMaterialDeductedForOrder(
  auftrag: Auftrag,
  materialId: string,
  neededQty = 1
): boolean {
  return getRemainingMaterialNeedForOrder(auftrag, materialId, neededQty) === 0;
}

export function snapshotLegacyDeductedMengen(
  db: WorkshopDatabase,
  auftrag: Auftrag
): Record<string, number> {
  const result: Record<string, number> = { ...(auftrag.abgebuchteMengen ?? {}) };
  const links = getWerkstueckMaterialList(db, auftrag.werkstueckId);
  for (const link of links) {
    if (!Object.prototype.hasOwnProperty.call(result, link.material.id)) {
      if (
        auftrag.materialAbgebucht ||
        auftrag.abgebuchteMaterialIds?.includes(link.material.id)
      ) {
        result[link.material.id] = link.mengeProWerkstueck;
      }
    }
  }
  return result;
}

export function reconcileOrderMaterialFlags(
  db: WorkshopDatabase,
  auftrag: Auftrag
): Auftrag {
  const links = getWerkstueckMaterialList(db, auftrag.werkstueckId);
  const mengen = auftrag.abgebuchteMengen ?? {};
  const hasAnyMengen = Object.values(mengen).some((v) => v > 0);

  if (links.length === 0) {
    return {
      ...auftrag,
      materialAbgebucht: hasAnyMengen ? false : auftrag.materialAbgebucht,
      abgebuchteMaterialIds: [],
    };
  }

  const satisfiedIds: string[] = [];
  for (const link of links) {
    if (getRemainingMaterialNeedForOrder(auftrag, link.material.id, link.mengeProWerkstueck) === 0) {
      satisfiedIds.push(link.material.id);
    }
  }
  const allSatisfied = satisfiedIds.length === links.length;

  return {
    ...auftrag,
    materialAbgebucht: allSatisfied,
    abgebuchteMaterialIds: satisfiedIds,
  };
}

export function calculateMaterialAvailability(
  db: WorkshopDatabase,
  material: Material
): MaterialReichweite {
  const stuecklisteByWerkstueck = new Map<string, number>();
  for (const item of db.stuecklisten) {
    if (item.materialId === material.id && item.mengeProWerkstueck > 0) {
      stuecklisteByWerkstueck.set(item.werkstueckId, item.mengeProWerkstueck);
    }
  }

  let gebundenerBedarf = 0;
  const offeneAuftraegeMitMaterial: Auftrag[] = [];

  for (const auftrag of db.auftraege) {
    if (!isOrderActive(auftrag)) continue;
    const gesamtBedarf = stuecklisteByWerkstueck.get(auftrag.werkstueckId) ?? 0;
    if (gesamtBedarf <= 0) continue;
    const restBedarf = getRemainingMaterialNeedForOrder(
      auftrag,
      material.id,
      gesamtBedarf
    );
    if (restBedarf > 0) {
      gebundenerBedarf += restBedarf;
      offeneAuftraegeMitMaterial.push(auftrag);
    }
  }

  const physischerBestand = material.aktuellerBestand;
  const verfuegbarerBestand = physischerBestand - gebundenerBedarf;
  const fehlmenge = verfuegbarerBestand < 0 ? Math.abs(verfuegbarerBestand) : 0;
  const einkaufspreisProEinheit = Math.max(0, material.einkaufspreisProEinheit ?? 0);
  const lagerwert = roundCurrency(physischerBestand * einkaufspreisProEinheit);
  const gebundeneKosten = roundCurrency(gebundenerBedarf * einkaufspreisProEinheit);

  const status: DeckungsStatus =
    verfuegbarerBestand < 0 ? 'fehlbestand' : 'gedeckt';

  const deckbareWerkstuecke: WerkstueckDeckung[] = [];
  for (const werkstueck of db.werkstuecke) {
    const menge = stuecklisteByWerkstueck.get(werkstueck.id);
    if (menge && menge > 0) {
      deckbareWerkstuecke.push({
        werkstueck,
        mengeProWerkstueck: menge,
        zusaetzlichMoeglich:
          verfuegbarerBestand > 0 ? Math.floor(verfuegbarerBestand / menge) : 0,
      });
    }
  }

  offeneAuftraegeMitMaterial.sort((a, b) =>
    compareQuarters(a.geplantesQuartal, b.geplantesQuartal)
  );

  return {
    material,
    physischerBestand,
    gebundenerBedarf,
    verfuegbarerBestand,
    fehlmenge,
    einkaufspreisProEinheit,
    lagerwert,
    gebundeneKosten,
    status,
    offeneAuftraegeMitMaterial,
    deckbareWerkstuecke,
  };
}

export function getWerkstueckMaterialList(
  db: WorkshopDatabase,
  werkstueckId: string
): Array<{ material: Material; mengeProWerkstueck: number }> {
  const matMap = new Map(db.materialien.map((m) => [m.id, m]));
  const result: Array<{ material: Material; mengeProWerkstueck: number }> = [];
  for (const link of db.stuecklisten) {
    if (link.werkstueckId === werkstueckId && link.mengeProWerkstueck > 0) {
      const mat = matMap.get(link.materialId);
      if (mat) {
        result.push({ material: mat, mengeProWerkstueck: link.mengeProWerkstueck });
      }
    }
  }
  return result;
}

export function getActiveOrdersInQuarter(
  db: WorkshopDatabase,
  quarter: string,
  excludeOrderId?: string
): Auftrag[] {
  return db.auftraege.filter(
    (a) =>
      isOrderActive(a) &&
      a.geplantesQuartal === quarter &&
      a.id !== excludeOrderId
  );
}

export function getNextFreeQuarter(
  db: WorkshopDatabase,
  startQuarter = getCurrentQuarter(),
  maxLookaheadQuarters = 40
): string {
  for (let i = 0; i <= maxLookaheadQuarters; i++) {
    const candidate = addQuarters(startQuarter, i);
    if (getActiveOrdersInQuarter(db, candidate).length === 0) {
      return candidate;
    }
  }
  return addQuarters(startQuarter, maxLookaheadQuarters);
}

export type OrderMaterialStatus = 'vorhanden' | 'fehlt' | 'keine_stueckliste';

export interface MissingMaterialInfo {
  material: Material;
  benoetigt: number;
  verfuegbarVorAuftrag: number;
  fehlend: number;
}

export interface OrderMaterialAllocation {
  orderId: string;
  status: OrderMaterialStatus;
  missingMaterials: MissingMaterialInfo[];
}

export function calculateOrderMaterialAllocations(
  db: WorkshopDatabase
): Map<string, OrderMaterialAllocation> {
  const remainingStock = new Map<string, number>();
  for (const m of db.materialien) {
    remainingStock.set(m.id, Math.max(0, m.aktuellerBestand));
  }

  const sortedActive = db.auftraege
    .filter(isOrderActive)
    .slice()
    .sort((a, b) => {
      const qCmp = compareQuarters(a.geplantesQuartal, b.geplantesQuartal);
      if (qCmp !== 0) return qCmp;
      const dCmp = (a.bestelldatum || '').localeCompare(b.bestelldatum || '');
      if (dCmp !== 0) return dCmp;
      const cCmp = (a.erstelltAm || '').localeCompare(b.erstelltAm || '');
      if (cCmp !== 0) return cCmp;
      return (a.auftragsnummer || '').localeCompare(b.auftragsnummer || '');
    });

  const result = new Map<string, OrderMaterialAllocation>();

  for (const order of sortedActive) {
    const links = getWerkstueckMaterialList(db, order.werkstueckId);
    if (links.length === 0) {
      result.set(order.id, {
        orderId: order.id,
        status: 'keine_stueckliste',
        missingMaterials: [],
      });
      continue;
    }

    const missingMaterials: MissingMaterialInfo[] = [];
    for (const link of links) {
      const restBedarf = getRemainingMaterialNeedForOrder(
        order,
        link.material.id,
        link.mengeProWerkstueck
      );
      if (restBedarf <= 0) {
        continue;
      }
      const availableBefore = Math.max(0, remainingStock.get(link.material.id) ?? 0);
      if (availableBefore < restBedarf) {
        missingMaterials.push({
          material: link.material,
          benoetigt: restBedarf,
          verfuegbarVorAuftrag: availableBefore,
          fehlend: restBedarf - availableBefore,
        });
      }
      remainingStock.set(
        link.material.id,
        Math.max(0, availableBefore - restBedarf)
      );
    }

    result.set(order.id, {
      orderId: order.id,
      status: missingMaterials.length > 0 ? 'fehlt' : 'vorhanden',
      missingMaterials,
    });
  }

  return result;
}

export interface MonthEndDepositStatus {
  isEndOfMonth: boolean;
  daysRemainingInMonth: number;
  monthKey: string;
  monthLabel: string;
  ordersWithoutDeposit: Auftrag[];
}

export function getMonthEndDepositStatus(
  db: WorkshopDatabase,
  date = new Date()
): MonthEndDepositStatus {
  const year = date.getFullYear();
  const month = date.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  const daysRemainingInMonth = lastDay - date.getDate();
  // Letzte 5 Kalendertage des Monats als Monatsende
  const isEndOfMonth = daysRemainingInMonth <= 4;
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const monthLabel = date.toLocaleDateString('de-DE', {
    month: 'long',
    year: 'numeric',
  });

  const ordersWithoutDeposit = db.auftraege
    .filter((a) => a.status === 'offen')
    .slice()
    .sort((a, b) => compareQuarters(a.geplantesQuartal, b.geplantesQuartal));

  return {
    isEndOfMonth,
    daysRemainingInMonth,
    monthKey,
    monthLabel,
    ordersWithoutDeposit,
  };
}

export function getNextOrderNumber(db: WorkshopDatabase): string {
  const year = new Date().getFullYear();
  const prefix = `${year}-`;
  let maxSeq = 0;
  for (const a of db.auftraege) {
    if (a.auftragsnummer.startsWith(prefix)) {
      const num = Number(a.auftragsnummer.slice(prefix.length));
      if (!Number.isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  return `${year}-${String(maxSeq + 1).padStart(3, '0')}`;
}

export function adjustMaterialStock(
  db: WorkshopDatabase,
  materialId: string,
  delta: number,
  grund: LagerbewegungGrund,
  notiz: string,
  referenzAuftragId?: string,
  purchaseOptions?: { gesamtpreis?: number }
): WorkshopDatabase {
  if (delta === 0) return db;
  const now = new Date().toISOString();

  let recordedTotalPrice: number | undefined;
  let recordedUnitPrice: number | undefined;

  const materialien = db.materialien.map((m) => {
    if (m.id !== materialId) return m;
    const nextStock = Math.max(0, m.aktuellerBestand + delta);
    let nextUnitPrice = m.einkaufspreisProEinheit ?? 0;

    if (
      delta > 0 &&
      grund === 'einkauf' &&
      purchaseOptions?.gesamtpreis !== undefined &&
      purchaseOptions.gesamtpreis > 0
    ) {
      const pricing = calculateNextUnitPriceOnPurchase(
        m.aktuellerBestand,
        nextUnitPrice,
        delta,
        purchaseOptions.gesamtpreis
      );
      nextUnitPrice = pricing.nextUnitPrice;
      recordedTotalPrice = roundCurrency(purchaseOptions.gesamtpreis);
      recordedUnitPrice = pricing.purchaseUnitPrice;
    }

    return {
      ...m,
      aktuellerBestand: nextStock,
      einkaufspreisProEinheit: nextUnitPrice,
      aktualisiertAm: now,
    };
  });

  const movement: Lagerbewegung = {
    id: createId('mov'),
    materialId,
    delta,
    grund,
    gesamtpreis: recordedTotalPrice,
    stueckpreis: recordedUnitPrice,
    referenzAuftragId,
    zeitstempel: now,
    notiz: notiz.trim(),
  };

  return {
    ...db,
    materialien,
    lagerbewegungen: [movement, ...db.lagerbewegungen],
  };
}

export function bookOutMaterialForOrder(
  db: WorkshopDatabase,
  materialId: string,
  qty: number,
  orderId: string,
  notiz: string
): WorkshopDatabase {
  const order = db.auftraege.find((a) => a.id === orderId);
  if (!order) {
    return adjustMaterialStock(db, materialId, -qty, 'korrektur', notiz);
  }

  const now = new Date().toISOString();
  const noteText =
    notiz.trim() || `Entnahme für Auftrag #${order.auftragsnummer}`;
  const nextDb = adjustMaterialStock(
    db,
    materialId,
    -qty,
    'korrektur',
    noteText,
    order.id
  );

  const prevMengen = snapshotLegacyDeductedMengen(nextDb, order);
  const nextMengen: Record<string, number> = {
    ...prevMengen,
    [materialId]: (prevMengen[materialId] ?? 0) + qty,
  };

  return {
    ...nextDb,
    auftraege: nextDb.auftraege.map((a) => {
      if (a.id !== orderId) return a;
      return reconcileOrderMaterialFlags(nextDb, {
        ...a,
        abgebuchteMengen: nextMengen,
        aktualisiertAm: now,
      });
    }),
  };
}

export function setOrderMaterialDeductedState(
  db: WorkshopDatabase,
  orderId: string,
  deducted: boolean,
  adjustPhysicalStock: boolean
): WorkshopDatabase {
  const order = db.auftraege.find((a) => a.id === orderId);
  if (!order) return db;

  const now = new Date().toISOString();
  const links = getWerkstueckMaterialList(db, order.werkstueckId);
  let nextDb = db;

  if (deducted) {
    const prevMengen = snapshotLegacyDeductedMengen(db, order);
    const nextMengen: Record<string, number> = { ...prevMengen };

    for (const link of links) {
      const rem = getRemainingMaterialNeedForOrder(
        order,
        link.material.id,
        link.mengeProWerkstueck
      );
      if (adjustPhysicalStock && rem > 0) {
        nextDb = adjustMaterialStock(
          nextDb,
          link.material.id,
          -rem,
          'korrektur',
          `Entnahme für Auftrag #${order.auftragsnummer}`,
          order.id
        );
      }
      nextMengen[link.material.id] = Math.max(
        nextMengen[link.material.id] ?? 0,
        link.mengeProWerkstueck
      );
    }

    return {
      ...nextDb,
      auftraege: nextDb.auftraege.map((a) =>
        a.id === orderId
          ? reconcileOrderMaterialFlags(nextDb, {
              ...a,
              abgebuchteMengen: nextMengen,
              aktualisiertAm: now,
            })
          : a
      ),
    };
  }

  if (adjustPhysicalStock) {
    const prevMengen = snapshotLegacyDeductedMengen(db, order);
    const handledIds = new Set<string>();
    for (const link of links) {
      handledIds.add(link.material.id);
      const qtyToRestock = prevMengen[link.material.id] ?? 0;
      if (qtyToRestock > 0) {
        nextDb = adjustMaterialStock(
          nextDb,
          link.material.id,
          qtyToRestock,
          'storno_rueckbuchung',
          `Entnahme für Auftrag #${order.auftragsnummer} aufgehoben`,
          order.id
        );
      }
    }
    for (const [matId, qtyToRestock] of Object.entries(prevMengen)) {
      if (!handledIds.has(matId) && qtyToRestock > 0) {
        nextDb = adjustMaterialStock(
          nextDb,
          matId,
          qtyToRestock,
          'storno_rueckbuchung',
          `Entnahme für Auftrag #${order.auftragsnummer} aufgehoben`,
          order.id
        );
      }
    }
  }

  return {
    ...nextDb,
    auftraege: nextDb.auftraege.map((a) =>
      a.id === orderId
        ? {
            ...a,
            materialAbgebucht: false,
            abgebuchteMaterialIds: [],
            abgebuchteMengen: {},
            aktualisiertAm: now,
          }
        : a
    ),
  };
}

export function startOrderWork(
  db: WorkshopDatabase,
  orderId: string,
  startDate = getTodayIsoDate()
): WorkshopDatabase {
  const now = new Date().toISOString();
  return {
    ...db,
    auftraege: db.auftraege.map((a) =>
      a.id === orderId
        ? {
            ...a,
            status: 'in_arbeit',
            arbeitsbeginnDatum: a.arbeitsbeginnDatum || startDate,
            abschlussDatum: undefined,
            materialkostenSnapshot: undefined,
            aktualisiertAm: now,
          }
        : a
    ),
  };
}

export function pauseOrderWork(
  db: WorkshopDatabase,
  orderId: string,
  pauseStartDate = getTodayIsoDate(),
  grund = 'Urlaub'
): WorkshopDatabase {
  const now = new Date().toISOString();
  return {
    ...db,
    auftraege: db.auftraege.map((a) => {
      if (a.id !== orderId) return a;
      if (getActiveOpenPause(a)) return a;
      const nextPausen: AuftragPause[] = [
        ...(a.pausen ?? []),
        {
          id: createId('pause'),
          von: pauseStartDate,
          grund: grund.trim() || 'Urlaub',
        },
      ];
      return {
        ...a,
        pausen: nextPausen,
        aktualisiertAm: now,
      };
    }),
  };
}

export function resumeOrderWork(
  db: WorkshopDatabase,
  orderId: string,
  resumeDate = getTodayIsoDate()
): WorkshopDatabase {
  const now = new Date().toISOString();
  return {
    ...db,
    auftraege: db.auftraege.map((a) => {
      if (a.id !== orderId) return a;
      const pausen = a.pausen ?? [];
      if (!pausen.some((p) => !p.bis)) return a;
      const nextPausen = pausen
        .map((p) => {
          if (p.bis) return p;
          if (resumeDate <= p.von) {
            return null;
          }
          return { ...p, bis: addDaysIso(resumeDate, -1) };
        })
        .filter((p): p is AuftragPause => p !== null);

      return {
        ...a,
        pausen: nextPausen,
        aktualisiertAm: now,
      };
    }),
  };
}

export function completeOrderWithStockDeduction(
  db: WorkshopDatabase,
  orderId: string,
  deductStock: boolean,
  options?: { abschlussDatum?: string; arbeitsbeginnDatum?: string }
): WorkshopDatabase {
  const order = db.auftraege.find((a) => a.id === orderId);
  if (!order) return db;

  const now = new Date().toISOString();
  let nextDb = db;
  const links = db.stuecklisten.filter(
    (s) => s.werkstueckId === order.werkstueckId && s.mengeProWerkstueck > 0
  );
  const prevMengen = snapshotLegacyDeductedMengen(db, order);
  const nextMengen: Record<string, number> = { ...prevMengen };

  if (deductStock && !order.materialAbgebucht) {
    for (const link of links) {
      const rem = getRemainingMaterialNeedForOrder(
        order,
        link.materialId,
        link.mengeProWerkstueck
      );
      if (rem <= 0) continue;
      nextDb = adjustMaterialStock(
        nextDb,
        link.materialId,
        -rem,
        'auftrag_abschluss',
        `Auftrag ${order.auftragsnummer} abgeschlossen`,
        order.id
      );
      nextMengen[link.materialId] = Math.max(
        nextMengen[link.materialId] ?? 0,
        link.mengeProWerkstueck
      );
    }
  }

  const allIds = links.map((l) => l.materialId);
  const abschlussDatum =
    options?.abschlussDatum || order.abschlussDatum || getTodayIsoDate();
  const arbeitsbeginnDatum =
    options?.arbeitsbeginnDatum !== undefined
      ? options.arbeitsbeginnDatum || undefined
      : order.arbeitsbeginnDatum;

  const closedPausen = (order.pausen ?? [])
    .map((p) => {
      if (p.bis) return p;
      if (abschlussDatum < p.von) return null;
      return { ...p, bis: abschlussDatum };
    })
    .filter((p): p is AuftragPause => p !== null);

  const materialkostenSnapshot = calculateWorkpieceMaterialCost(
    nextDb,
    order.werkstueckId
  );

  return {
    ...nextDb,
    auftraege: nextDb.auftraege.map((a) =>
      a.id === orderId
        ? {
            ...a,
            status: 'abgeschlossen',
            arbeitsbeginnDatum,
            abschlussDatum,
            pausen: closedPausen,
            materialkostenSnapshot,
            materialAbgebucht: a.materialAbgebucht || deductStock,
            abgebuchteMaterialIds:
              a.materialAbgebucht || deductStock ? allIds : a.abgebuchteMaterialIds,
            abgebuchteMengen:
              a.materialAbgebucht || deductStock ? nextMengen : prevMengen,
            aktualisiertAm: now,
          }
        : a
    ),
  };
}

export function revertOrderStockDeduction(
  db: WorkshopDatabase,
  orderId: string,
  nextStatus: Auftrag['status'],
  restockMaterial: boolean
): WorkshopDatabase {
  const order = db.auftraege.find((a) => a.id === orderId);
  if (!order) return db;

  const now = new Date().toISOString();
  let nextDb = db;
  const prevMengen = snapshotLegacyDeductedMengen(db, order);
  const hasAnyDeducted =
    order.materialAbgebucht ||
    (order.abgebuchteMaterialIds?.length ?? 0) > 0 ||
    Object.values(prevMengen).some((v) => v > 0);

  if (restockMaterial && hasAnyDeducted) {
    for (const [matId, qtyToRestock] of Object.entries(prevMengen)) {
      if (qtyToRestock <= 0) continue;
      nextDb = adjustMaterialStock(
        nextDb,
        matId,
        qtyToRestock,
        'storno_rueckbuchung',
        `Auftrag ${order.auftragsnummer} zurückgesetzt (${nextStatus})`,
        order.id
      );
    }
  }

  return {
    ...nextDb,
    auftraege: nextDb.auftraege.map((a) =>
      a.id === orderId
        ? {
            ...a,
            status: nextStatus,
            abschlussDatum: nextStatus === 'abgeschlossen' ? a.abschlussDatum : undefined,
            materialkostenSnapshot:
              nextStatus === 'abgeschlossen' ? a.materialkostenSnapshot : undefined,
            materialAbgebucht: restockMaterial ? false : a.materialAbgebucht,
            abgebuchteMaterialIds: restockMaterial ? [] : a.abgebuchteMaterialIds,
            abgebuchteMengen: restockMaterial ? {} : prevMengen,
            aktualisiertAm: now,
          }
        : a
    ),
  };
}

export function createStarterDatabase(
  initialKlaviaturenBestand: number,
  includeStarterWerkstuecke = true,
  initialKlaviaturenGesamtpreis?: number
): WorkshopDatabase {
  const now = new Date().toISOString();
  const klaviaturId = 'mat_klaviaturen';
  const stock = Math.max(0, Math.floor(initialKlaviaturenBestand));
  const unitPrice =
    stock > 0 && initialKlaviaturenGesamtpreis && initialKlaviaturenGesamtpreis > 0
      ? roundUnitPrice(initialKlaviaturenGesamtpreis / stock)
      : 0;

  const materialien: Material[] = [
    {
      id: klaviaturId,
      name: 'Klaviaturen',
      einheit: 'Stk.',
      aktuellerBestand: stock,
      einkaufspreisProEinheit: unitPrice,
      notiz: 'Hauptmaterial für Werkstücke; weitere Materialien jederzeit ergänzbar.',
      erstelltAm: now,
      aktualisiertAm: now,
    },
  ];

  const lagerbewegungen: Lagerbewegung[] =
    stock > 0
      ? [
          {
            id: createId('mov'),
            materialId: klaviaturId,
            delta: stock,
            grund: 'einkauf',
            gesamtpreis:
              initialKlaviaturenGesamtpreis && initialKlaviaturenGesamtpreis > 0
                ? roundCurrency(initialKlaviaturenGesamtpreis)
                : undefined,
            stueckpreis: unitPrice > 0 ? unitPrice : undefined,
            zeitstempel: now,
            notiz: 'Anfangsbestand bei Tresor-Erstellung',
          },
        ]
      : [];

  const werkstuecke: Werkstueck[] = includeStarterWerkstuecke
    ? [
        {
          id: 'ws_einmanualig',
          bezeichnung: 'Standard-Werkstück (1 Klaviatur)',
          geschaetzteDauerTage: 60,
          standardQuartale: 1,
          aktiv: true,
          notiz: 'Einmanualige Ausführung · 1 Quartal Richtwert',
          erstelltAm: now,
        },
        {
          id: 'ws_zweimanualig',
          bezeichnung: 'Großes Werkstück (2 Klaviaturen)',
          geschaetzteDauerTage: 90,
          standardQuartale: 1,
          aktiv: true,
          notiz: 'Zweimanualige Ausführung · benötigt 2 Klaviaturen',
          erstelltAm: now,
        },
      ]
    : [];

  const stuecklisten = includeStarterWerkstuecke
    ? [
        {
          id: createId('bom'),
          werkstueckId: 'ws_einmanualig',
          materialId: klaviaturId,
          mengeProWerkstueck: 1,
        },
        {
          id: createId('bom'),
          werkstueckId: 'ws_zweimanualig',
          materialId: klaviaturId,
          mengeProWerkstueck: 2,
        },
      ]
    : [];

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    materialien,
    werkstuecke,
    stuecklisten,
    kunden: [],
    auftraege: [],
    lagerbewegungen,
    settings: {
      autoLockMinutes: 5,
      planungsModus: 'quartal',
      woechentlicheArbeitsstunden: 40,
    },
  };
}
