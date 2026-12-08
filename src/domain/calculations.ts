import {
  DEFAULT_COUNTRY_CODE,
  EU_TOTAL_CROSS_BORDER_LIMIT_EUR,
  getCountryConfig,
  getCountryLimitEur,
  getCountryName,
  normalizeCountryCode,
} from './countries';
import {
  CURRENT_SCHEMA_VERSION,
  type Auftrag,
  type AuftragPause,
  type AuftragZahlung,
  type BelegAnhang,
  type BelegKategorie,
  type BelegTyp,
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

export function calculateOrderMaterialListCost(
  db: WorkshopDatabase,
  order: Auftrag
): number {
  const links = getOrderMaterialList(db, order);
  let total = 0;
  for (const link of links) {
    const unitPrice = Math.max(0, link.material.einkaufspreisProEinheit ?? 0);
    total += link.mengeProWerkstueck * unitPrice;
  }
  return roundCurrency(total);
}

export const DEFAULT_PRICE_INFLATION_RATE = 0.03;

export function getDateCalendarYear(isoDate?: string): number {
  if (isoDate) {
    const match = /^(\d{4})/.exec(isoDate.trim());
    if (match) {
      const year = Number(match[1]);
      if (Number.isInteger(year) && year >= 1900 && year <= 2200) {
        return year;
      }
    }
  }
  return new Date().getFullYear();
}

export interface WorkpiecePriceSuggestion {
  suggestedPrice: number | null;
  basePrice: number | null;
  baseYear: number | null;
  targetYear: number;
  yearsElapsed: number;
  inflationRate: number;
}

export function calculateSuggestedWorkpiecePrice(
  werkstueck: Pick<Werkstueck, 'basispreis' | 'basispreisJahr' | 'erstelltAm'> | undefined,
  targetYear = new Date().getFullYear(),
  inflationRate = DEFAULT_PRICE_INFLATION_RATE
): WorkpiecePriceSuggestion {
  if (
    !werkstueck ||
    typeof werkstueck.basispreis !== 'number' ||
    !Number.isFinite(werkstueck.basispreis) ||
    werkstueck.basispreis <= 0
  ) {
    return {
      suggestedPrice: null,
      basePrice: null,
      baseYear: null,
      targetYear,
      yearsElapsed: 0,
      inflationRate,
    };
  }

  const baseYear =
    typeof werkstueck.basispreisJahr === 'number' &&
    Number.isInteger(werkstueck.basispreisJahr)
      ? werkstueck.basispreisJahr
      : getDateCalendarYear(werkstueck.erstelltAm);
  const yearsElapsed = Math.max(0, targetYear - baseYear);
  const suggestedPrice = roundCurrency(
    werkstueck.basispreis * Math.pow(1 + inflationRate, yearsElapsed)
  );

  return {
    suggestedPrice,
    basePrice: roundCurrency(werkstueck.basispreis),
    baseYear,
    targetYear,
    yearsElapsed,
    inflationRate,
  };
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
  return calculateOrderMaterialListCost(db, order);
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
  const links = getOrderMaterialList(db, auftrag);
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
  const links = getOrderMaterialList(db, auftrag);

  if (links.length === 0) {
    return {
      ...auftrag,
      materialAbgebucht: false,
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
    const orderLinks = getOrderMaterialList(db, auftrag);
    const gesamtBedarf =
      orderLinks.find((l) => l.material.id === material.id)?.mengeProWerkstueck ?? 0;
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

export function getOrderMaterialList(
  db: WorkshopDatabase,
  order: Pick<Auftrag, 'werkstueckId' | 'materialOverride'>
): Array<{ material: Material; mengeProWerkstueck: number }> {
  if (order.materialOverride !== undefined) {
    const matMap = new Map(db.materialien.map((m) => [m.id, m]));
    const merged = new Map<string, number>();
    for (const item of order.materialOverride) {
      if (item.materialId && item.menge > 0) {
        merged.set(item.materialId, (merged.get(item.materialId) ?? 0) + item.menge);
      }
    }
    const result: Array<{ material: Material; mengeProWerkstueck: number }> = [];
    for (const [materialId, menge] of merged.entries()) {
      const mat = matMap.get(materialId);
      if (mat) {
        result.push({ material: mat, mengeProWerkstueck: menge });
      }
    }
    return result;
  }
  return getWerkstueckMaterialList(db, order.werkstueckId);
}

export interface OrderMaterialExcessItem {
  material: Material;
  deductedQty: number;
  neededQty: number;
  excessQty: number;
}

export function getOrderMaterialExcessDeductions(
  db: WorkshopDatabase,
  order: Auftrag
): OrderMaterialExcessItem[] {
  const savedMengen = snapshotLegacyDeductedMengen(db, order);
  const currentLinks = getOrderMaterialList(db, order);
  const neededByMat = new Map(
    currentLinks.map((l) => [l.material.id, l.mengeProWerkstueck])
  );
  const matMap = new Map(db.materialien.map((m) => [m.id, m]));

  const excessItems: OrderMaterialExcessItem[] = [];
  for (const [matId, deductedQty] of Object.entries(savedMengen)) {
    if (deductedQty <= 0) continue;
    const neededQty = neededByMat.get(matId) ?? 0;
    if (deductedQty > neededQty) {
      const mat = matMap.get(matId);
      if (mat) {
        excessItems.push({
          material: mat,
          deductedQty,
          neededQty,
          excessQty: Math.round((deductedQty - neededQty) * 10000) / 10000,
        });
      }
    }
  }
  return excessItems;
}

export function reconcileExcessOrderDeductions(
  db: WorkshopDatabase,
  orderId: string,
  restockPhysicalStock: boolean
): WorkshopDatabase {
  const order = db.auftraege.find((a) => a.id === orderId);
  if (!order) return db;

  const excessItems = getOrderMaterialExcessDeductions(db, order);
  if (excessItems.length === 0) return db;

  const now = new Date().toISOString();
  let nextDb = db;
  const nextMengen: Record<string, number> = {
    ...snapshotLegacyDeductedMengen(db, order),
  };

  for (const item of excessItems) {
    if (restockPhysicalStock && item.excessQty > 0) {
      nextDb = adjustMaterialStock(
        nextDb,
        item.material.id,
        item.excessQty,
        'storno_rueckbuchung',
        `Materialanpassung Auftrag #${order.auftragsnummer}`,
        order.id
      );
    }
    if (item.neededQty > 0) {
      nextMengen[item.material.id] = item.neededQty;
    } else {
      delete nextMengen[item.material.id];
    }
  }

  return {
    ...nextDb,
    auftraege: nextDb.auftraege.map((a) => {
      if (a.id !== orderId) return a;
      const updated = reconcileOrderMaterialFlags(nextDb, {
        ...a,
        abgebuchteMengen: nextMengen,
        aktualisiertAm: now,
      });
      if (updated.status === 'abgeschlossen') {
        return {
          ...updated,
          materialkostenSnapshot: calculateOrderMaterialListCost(nextDb, updated),
        };
      }
      return updated;
    }),
  };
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
    const links = getOrderMaterialList(db, order);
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
  purchaseOptions?: {
    gesamtpreis?: number;
    belegDatum?: string;
    belegAnhang?: BelegAnhang;
  }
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
    belegDatum: purchaseOptions?.belegDatum?.trim() || undefined,
    belegAnhang: purchaseOptions?.belegAnhang,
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
  const links = getOrderMaterialList(db, order);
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
  const links = getOrderMaterialList(db, order);
  const prevMengen = snapshotLegacyDeductedMengen(db, order);
  const nextMengen: Record<string, number> = { ...prevMengen };

  if (deductStock) {
    for (const link of links) {
      const rem = getRemainingMaterialNeedForOrder(
        order,
        link.material.id,
        link.mengeProWerkstueck
      );
      if (rem <= 0) continue;
      nextDb = adjustMaterialStock(
        nextDb,
        link.material.id,
        -rem,
        'auftrag_abschluss',
        `Auftrag ${order.auftragsnummer} abgeschlossen`,
        order.id
      );
      nextMengen[link.material.id] = Math.max(
        nextMengen[link.material.id] ?? 0,
        link.mengeProWerkstueck
      );
    }
  }

  const allIds = links.map((l) => l.material.id);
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

  const materialkostenSnapshot = calculateOrderMaterialListCost(nextDb, order);

  return {
    ...nextDb,
    auftraege: nextDb.auftraege.map((a) => {
      if (a.id !== orderId) return a;
      const updated = reconcileOrderMaterialFlags(nextDb, {
        ...a,
        status: 'abgeschlossen',
        arbeitsbeginnDatum,
        abschlussDatum,
        pausen: closedPausen,
        materialkostenSnapshot,
        abgebuchteMengen: deductStock ? nextMengen : prevMengen,
        aktualisiertAm: now,
      });
      if (!deductStock && !a.materialAbgebucht) {
        return {
          ...updated,
          materialAbgebucht: false,
          abgebuchteMaterialIds: updated.abgebuchteMaterialIds,
        };
      }
      return {
        ...updated,
        abgebuchteMaterialIds:
          deductStock && links.length > 0 ? allIds : updated.abgebuchteMaterialIds,
      };
    }),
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
    belege: [],
    settings: {
      autoLockMinutes: 5,
      planungsModus: 'quartal',
      woechentlicheArbeitsstunden: 40,
      kleinunternehmerLimits: {},
    },
  };
}

export const BELEG_KATEGORIE_LABELS: Record<BelegKategorie, string> = {
  material: 'Material & Rohstoffe',
  werkzeug: 'Werkzeug & Maschinen',
  werkstatt_miete: 'Werkstatt / Miete',
  energie_nebenkosten: 'Strom, Heizung & Nebenkosten',
  versand_verpackung: 'Versand & Verpackung',
  beratung_versicherung: 'Versicherung, Gebühren & Beratung',
  sonstige_ausgabe: 'Sonstige Betriebsausgabe',
  auftrag_einnahme: 'Auftragszahlung',
  sonstige_einnahme: 'Sonstige Einnahme',
};

export const ZAHLUNG_ART_LABELS: Record<AuftragZahlung['art'], string> = {
  anzahlung: 'Anzahlung',
  teilzahlung: 'Teilzahlung',
  schlusszahlung: 'Schlusszahlung',
};

export function getQuarterFromIsoDate(isoDate?: string): string {
  if (isoDate) {
    const match = /^(\d{4})-(\d{2})/.exec(isoDate.trim());
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      if (Number.isInteger(year) && month >= 1 && month <= 12) {
        const q = Math.floor((month - 1) / 3) + 1;
        return `${year}-Q${q}`;
      }
    }
  }
  return getCurrentQuarter();
}

export function getOrderPaidTotal(order: Pick<Auftrag, 'zahlungen'>): number {
  let sum = 0;
  for (const z of order.zahlungen ?? []) {
    if (typeof z.betrag === 'number' && Number.isFinite(z.betrag) && z.betrag > 0) {
      sum += z.betrag;
    }
  }
  return roundCurrency(sum);
}

export type EuerQuelle = 'auftrag_zahlung' | 'material_einkauf' | 'beleg';

export interface EuerBuchung {
  id: string;
  quelle: EuerQuelle;
  typ: BelegTyp;
  datum: string; // YYYY-MM-DD
  quartal: string; // YYYY-Q1..Q4
  jahr: number;
  kategorie: BelegKategorie;
  kategorieLabel: string;
  bezeichnung: string;
  belegnummer?: string;
  land: string;
  landName: string;
  betrag: number;
  notiz: string;
  hasAttachment: boolean;
  attachment?: BelegAnhang;
  sourceOrderId?: string;
  sourceMovementId?: string;
  sourceBelegId?: string;
}

export interface EuerQuarterSummary {
  quartal: string;
  einnahmen: number;
  ausgaben: number;
  ueberschuss: number;
  anzahlBuchungen: number;
}

export interface EuerReport {
  selectedYear: number;
  selectedQuarter?: string;
  availableYears: number[];
  allEntriesCount: number;
  entries: EuerBuchung[];
  einnahmenSumme: number;
  ausgabenSumme: number;
  ueberschuss: number;
  einnahmenCount: number;
  ausgabenCount: number;
  quarterlySummary: EuerQuarterSummary[];
  ordersWithUnpaidBalance: Array<{
    order: Auftrag;
    paidTotal: number;
    openAmount: number;
  }>;
}

export function buildAllEuerEntries(db: WorkshopDatabase): EuerBuchung[] {
  const customerMap = new Map(db.kunden.map((k) => [k.id, k]));
  const workpieceMap = new Map(db.werkstuecke.map((w) => [w.id, w]));
  const materialMap = new Map(db.materialien.map((m) => [m.id, m]));
  const orderMap = new Map(db.auftraege.map((a) => [a.id, a]));
  const entries: EuerBuchung[] = [];

  // 1. Auftragszahlungen (tatsächlicher Zufluss)
  for (const order of db.auftraege) {
    const land = normalizeCountryCode(order.land);
    const landName = getCountryName(land);
    const kunde = customerMap.get(order.kundeId);
    const ws = workpieceMap.get(order.werkstueckId);
    for (const z of order.zahlungen ?? []) {
      if (!z.datum || typeof z.betrag !== 'number' || z.betrag <= 0) continue;
      const quartal = getQuarterFromIsoDate(z.datum);
      entries.push({
        id: `az_${order.id}_${z.id}`,
        quelle: 'auftrag_zahlung',
        typ: 'einnahme',
        datum: z.datum,
        quartal,
        jahr: getDateCalendarYear(z.datum),
        kategorie: 'auftrag_einnahme',
        kategorieLabel: BELEG_KATEGORIE_LABELS.auftrag_einnahme,
        bezeichnung: `${ZAHLUNG_ART_LABELS[z.art]} · #${order.auftragsnummer} ${
          ws?.bezeichnung ?? 'Werkstück'
        }${kunde ? ` (${kunde.name})` : ''}`,
        belegnummer: order.auftragsnummer,
        land,
        landName,
        betrag: roundCurrency(z.betrag),
        notiz: z.notiz ?? '',
        hasAttachment: false,
        sourceOrderId: order.id,
      });
    }
  }

  // 2. Materialeinkäufe aus Lagerbewegungen (tatsächlicher Abfluss)
  for (const mov of db.lagerbewegungen) {
    if (
      mov.grund !== 'einkauf' ||
      mov.delta <= 0 ||
      typeof mov.gesamtpreis !== 'number' ||
      !Number.isFinite(mov.gesamtpreis) ||
      mov.gesamtpreis <= 0
    ) {
      continue;
    }
    const datum = mov.belegDatum || mov.zeitstempel.slice(0, 10);
    const quartal = getQuarterFromIsoDate(datum);
    const mat = materialMap.get(mov.materialId);
    const land = DEFAULT_COUNTRY_CODE;
    entries.push({
      id: `mov_${mov.id}`,
      quelle: 'material_einkauf',
      typ: 'ausgabe',
      datum,
      quartal,
      jahr: getDateCalendarYear(datum),
      kategorie: 'material',
      kategorieLabel: BELEG_KATEGORIE_LABELS.material,
      bezeichnung: mat
        ? `Wareneingang: ${mov.delta} ${mat.einheit} ${mat.name}`
        : `Wareneingang Material`,
      land,
      landName: getCountryName(land),
      betrag: roundCurrency(mov.gesamtpreis),
      notiz: mov.notiz || '',
      hasAttachment: Boolean(mov.belegAnhang),
      attachment: mov.belegAnhang,
      sourceMovementId: mov.id,
    });
  }

  // 3. Manuelle Belege & Rechnungen
  for (const beleg of db.belege ?? []) {
    const datum = beleg.datum;
    const quartal = getQuarterFromIsoDate(datum);
    const land = normalizeCountryCode(beleg.land);
    const linkedOrder = beleg.auftragId ? orderMap.get(beleg.auftragId) : undefined;
    entries.push({
      id: `bel_${beleg.id}`,
      quelle: 'beleg',
      typ: beleg.typ,
      datum,
      quartal,
      jahr: getDateCalendarYear(datum),
      kategorie: beleg.kategorie,
      kategorieLabel: BELEG_KATEGORIE_LABELS[beleg.kategorie] ?? beleg.kategorie,
      bezeichnung:
        beleg.bezeichnung.trim() ||
        (linkedOrder
          ? `Beleg zu Auftrag #${linkedOrder.auftragsnummer}`
          : BELEG_KATEGORIE_LABELS[beleg.kategorie]),
      belegnummer: beleg.belegnummer,
      land,
      landName: getCountryName(land),
      betrag: roundCurrency(beleg.betrag),
      notiz: beleg.notiz,
      hasAttachment: Boolean(beleg.anhang),
      attachment: beleg.anhang,
      sourceOrderId: beleg.auftragId,
      sourceBelegId: beleg.id,
    });
  }

  entries.sort((a, b) => b.datum.localeCompare(a.datum));
  return entries;
}

export function calculateEuerReport(
  db: WorkshopDatabase,
  options?: { year?: number; quarter?: string }
): EuerReport {
  const currentYear = new Date().getFullYear();
  const selectedYear = options?.year ?? currentYear;
  const selectedQuarter = options?.quarter;

  const allEntries = buildAllEuerEntries(db);

  const yearSet = new Set<number>([currentYear, selectedYear]);
  for (const e of allEntries) {
    yearSet.add(e.jahr);
  }
  for (const o of db.auftraege) {
    yearSet.add(parseQuarter(o.geplantesQuartal).year);
  }
  const availableYears = Array.from(yearSet).sort((a, b) => b - a);

  const yearEntries = allEntries.filter((e) => e.jahr === selectedYear);
  const quarterlySummary: EuerQuarterSummary[] = [1, 2, 3, 4].map((qNum) => {
    const quartal = `${selectedYear}-Q${qNum}`;
    let einnahmen = 0;
    let ausgaben = 0;
    let anzahlBuchungen = 0;
    for (const e of yearEntries) {
      if (e.quartal !== quartal) continue;
      anzahlBuchungen++;
      if (e.typ === 'einnahme') einnahmen += e.betrag;
      else ausgaben += e.betrag;
    }
    return {
      quartal,
      einnahmen: roundCurrency(einnahmen),
      ausgaben: roundCurrency(ausgaben),
      ueberschuss: roundCurrency(einnahmen - ausgaben),
      anzahlBuchungen,
    };
  });

  const filteredEntries = selectedQuarter
    ? yearEntries.filter((e) => e.quartal === selectedQuarter)
    : yearEntries;

  let einnahmenSumme = 0;
  let ausgabenSumme = 0;
  let einnahmenCount = 0;
  let ausgabenCount = 0;

  for (const e of filteredEntries) {
    if (e.typ === 'einnahme') {
      einnahmenSumme += e.betrag;
      einnahmenCount++;
    } else {
      ausgabenSumme += e.betrag;
      ausgabenCount++;
    }
  }

  const ordersWithUnpaidBalance = db.auftraege
    .filter(
      (o) =>
        o.status !== 'storniert' &&
        typeof o.auftragspreis === 'number' &&
        o.auftragspreis > 0
    )
    .map((order) => {
      const paidTotal = getOrderPaidTotal(order);
      const openAmount = roundCurrency((order.auftragspreis ?? 0) - paidTotal);
      return { order, paidTotal, openAmount };
    })
    .filter((item) => item.openAmount > 0.01)
    .sort((a, b) =>
      compareQuarters(a.order.geplantesQuartal, b.order.geplantesQuartal)
    );

  return {
    selectedYear,
    selectedQuarter,
    availableYears,
    allEntriesCount: allEntries.length,
    entries: filteredEntries,
    einnahmenSumme: roundCurrency(einnahmenSumme),
    ausgabenSumme: roundCurrency(ausgabenSumme),
    ueberschuss: roundCurrency(einnahmenSumme - ausgabenSumme),
    einnahmenCount,
    ausgabenCount,
    quarterlySummary,
    ordersWithUnpaidBalance,
  };
}

export interface CountryRevenueSummary {
  code: string;
  name: string;
  isEu: boolean;
  limitEur: number;
  istUmsatz: number;
  geplanterRestUmsatz: number;
  prognoseUmsatz: number;
  restBisGrenzeIst: number;
  restBisGrenzePrognose: number;
  auslastungIstProzent: number;
  auslastungPrognoseProzent: number;
  status: 'ok' | 'warnung' | 'ueberschritten';
  orderCountInYear: number;
}

export interface CountryRevenueOverview {
  year: number;
  countries: CountryRevenueSummary[];
  euIstUmsatz: number;
  euPrognoseUmsatz: number;
  euTotalLimitEur: number;
  activeEuCountriesCount: number;
}

export function calculateCountryRevenueOverview(
  db: WorkshopDatabase,
  year = new Date().getFullYear()
): CountryRevenueOverview {
  const countryCodes = new Set<string>([DEFAULT_COUNTRY_CODE]);
  for (const o of db.auftraege) {
    countryCodes.add(normalizeCountryCode(o.land));
  }
  for (const b of db.belege ?? []) {
    if (b.typ === 'einnahme') {
      countryCodes.add(normalizeCountryCode(b.land));
    }
  }
  for (const code of Object.keys(db.settings.kleinunternehmerLimits ?? {})) {
    countryCodes.add(normalizeCountryCode(code));
  }

  const istByCountry = new Map<string, number>();
  const plannedRestByCountry = new Map<string, number>();
  const orderCountByCountry = new Map<string, number>();

  for (const order of db.auftraege) {
    const code = normalizeCountryCode(order.land);
    for (const z of order.zahlungen ?? []) {
      if (getDateCalendarYear(z.datum) === year && z.betrag > 0) {
        istByCountry.set(code, (istByCountry.get(code) ?? 0) + z.betrag);
      }
    }

    if (
      order.status !== 'storniert' &&
      parseQuarter(order.geplantesQuartal).year === year
    ) {
      orderCountByCountry.set(code, (orderCountByCountry.get(code) ?? 0) + 1);
      if (typeof order.auftragspreis === 'number' && order.auftragspreis > 0) {
        const paidTotal = getOrderPaidTotal(order);
        const openAmount = Math.max(0, order.auftragspreis - paidTotal);
        if (openAmount > 0) {
          plannedRestByCountry.set(
            code,
            (plannedRestByCountry.get(code) ?? 0) + openAmount
          );
        }
      }
    }
  }

  for (const b of db.belege ?? []) {
    if (b.typ === 'einnahme' && getDateCalendarYear(b.datum) === year && b.betrag > 0) {
      const code = normalizeCountryCode(b.land);
      istByCountry.set(code, (istByCountry.get(code) ?? 0) + b.betrag);
    }
  }

  const countries: CountryRevenueSummary[] = Array.from(countryCodes)
    .map((code) => {
      const cfg = getCountryConfig(code);
      const limitEur = getCountryLimitEur(
        code,
        db.settings.kleinunternehmerLimits
      );
      const istUmsatz = roundCurrency(istByCountry.get(code) ?? 0);
      const geplanterRestUmsatz = roundCurrency(
        plannedRestByCountry.get(code) ?? 0
      );
      const prognoseUmsatz = roundCurrency(istUmsatz + geplanterRestUmsatz);
      const restBisGrenzeIst = roundCurrency(limitEur - istUmsatz);
      const restBisGrenzePrognose = roundCurrency(limitEur - prognoseUmsatz);
      const auslastungIstProzent =
        limitEur > 0 ? Math.round((istUmsatz / limitEur) * 1000) / 10 : 0;
      const auslastungPrognoseProzent =
        limitEur > 0 ? Math.round((prognoseUmsatz / limitEur) * 1000) / 10 : 0;

      const status: CountryRevenueSummary['status'] =
        istUmsatz > limitEur || prognoseUmsatz > limitEur
          ? 'ueberschritten'
          : auslastungPrognoseProzent >= 85 || auslastungIstProzent >= 85
          ? 'warnung'
          : 'ok';

      return {
        code,
        name: cfg.name,
        isEu: cfg.isEu,
        limitEur,
        istUmsatz,
        geplanterRestUmsatz,
        prognoseUmsatz,
        restBisGrenzeIst,
        restBisGrenzePrognose,
        auslastungIstProzent,
        auslastungPrognoseProzent,
        status,
        orderCountInYear: orderCountByCountry.get(code) ?? 0,
      };
    })
    .sort((a, b) => {
      if (a.code === DEFAULT_COUNTRY_CODE) return -1;
      if (b.code === DEFAULT_COUNTRY_CODE) return 1;
      if (b.prognoseUmsatz !== a.prognoseUmsatz) {
        return b.prognoseUmsatz - a.prognoseUmsatz;
      }
      return a.name.localeCompare(b.name, 'de');
    });

  let euIstUmsatz = 0;
  let euPrognoseUmsatz = 0;
  let activeEuCountriesCount = 0;
  for (const c of countries) {
    if (!c.isEu) continue;
    euIstUmsatz += c.istUmsatz;
    euPrognoseUmsatz += c.prognoseUmsatz;
    if (c.istUmsatz > 0 || c.geplanterRestUmsatz > 0 || c.orderCountInYear > 0) {
      activeEuCountriesCount++;
    }
  }

  return {
    year,
    countries,
    euIstUmsatz: roundCurrency(euIstUmsatz),
    euPrognoseUmsatz: roundCurrency(euPrognoseUmsatz),
    euTotalLimitEur: EU_TOTAL_CROSS_BORDER_LIMIT_EUR,
    activeEuCountriesCount,
  };
}
