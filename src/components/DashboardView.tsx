import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  PackagePlus,
  Pause,
  Play,
  Plus,
} from 'lucide-react';
import {
  addQuarters,
  calculateMaterialAvailability,
  calculateOrderMaterialAllocations,
  calculateOrderMaterialCost,
  calculateOrderWorkTime,
  compareQuarters,
  formatCurrencyEur,
  formatGermanDate,
  formatQuarterLabel,
  getCurrentQuarter,
  getMonthEndDepositStatus,
  getOrderMaterialList,
  getRemainingMaterialNeedForOrder,
  getTodayIsoDate,
  isOrderActive,
  isOrderPaused,
  parseQuarter,
  pauseOrderWork,
  resumeOrderWork,
  startOrderWork,
} from '../domain/calculations';
import type { Auftrag, Material, WorkshopDatabase } from '../types/domain';
import { BottomSheet } from './BottomSheet';

interface DashboardViewProps {
  db: WorkshopDatabase;
  onUpdateDb: (updater: (prev: WorkshopDatabase) => WorkshopDatabase) => void;
  onQuickCreateOrder: (prefillQuarter?: string) => void;
  onOpenOrderDetail: (auftrag: Auftrag) => void;
  onCompleteOrder: (
    orderId: string,
    deductStock: boolean,
    options?: { abschlussDatum?: string; arbeitsbeginnDatum?: string }
  ) => void;
  onQuickStockEntry: (material: Material) => void;
  onOpenOrdersWithoutDeposit: () => void;
  onNavigateTab: (tab: 'dashboard' | 'orders' | 'materials' | 'accounting' | 'vault') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  onUpdateDb,
  onQuickCreateOrder,
  onOpenOrderDetail,
  onCompleteOrder,
  onQuickStockEntry,
  onOpenOrdersWithoutDeposit,
  onNavigateTab,
}) => {
  const [completeTarget, setCompleteTarget] = useState<Auftrag | null>(null);
  const [deductOnComplete, setDeductOnComplete] = useState(true);
  const [completeStartDate, setCompleteStartDate] = useState('');
  const [completeEndDate, setCompleteEndDate] = useState(getTodayIsoDate());
  const [completionBanner, setCompletionBanner] = useState<string | null>(null);
  const [dismissedMonthKey, setDismissedMonthKey] = useState<string | null>(null);

  const currentQuarter = getCurrentQuarter();

  const materialReaches = useMemo(
    () => db.materialien.map((m) => calculateMaterialAvailability(db, m)),
    [db]
  );

  const orderAllocations = useMemo(
    () => calculateOrderMaterialAllocations(db),
    [db]
  );

  const monthEndStatus = useMemo(() => getMonthEndDepositStatus(db), [db]);

  const activeOrders = useMemo(
    () =>
      db.auftraege
        .filter(isOrderActive)
        .sort((a, b) => compareQuarters(a.geplantesQuartal, b.geplantesQuartal)),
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

  const currentQuarterOrders = activeOrders.filter(
    (a) => a.geplantesQuartal === currentQuarter
  );

  // Upcoming quarters for quarterly roadmap (at least 6, extended to cover furthest planned order)
  const upcomingQuarters = useMemo(() => {
    const { year: cy, quarter: cq } = parseQuarter(currentQuarter);
    let maxOffset = 5;
    for (const o of activeOrders) {
      const { year: oy, quarter: oq } = parseQuarter(o.geplantesQuartal);
      const diff = (oy - cy) * 4 + (oq - cq);
      if (diff > maxOffset) {
        maxOffset = Math.min(23, diff);
      }
    }
    const quarters: string[] = [];
    for (let i = 0; i <= maxOffset; i++) {
      quarters.push(addQuarters(currentQuarter, i));
    }
    return quarters;
  }, [currentQuarter, activeOrders]);

  const overdueOrders = activeOrders.filter(
    (a) => compareQuarters(a.geplantesQuartal, currentQuarter) < 0
  );

  const openCompleteSheet = (order: Auftrag) => {
    setDeductOnComplete(!order.materialAbgebucht);
    setCompleteStartDate(order.arbeitsbeginnDatum ?? '');
    setCompleteEndDate(getTodayIsoDate());
    setCompleteTarget(order);
  };

  const completeWorkTimePreview = useMemo(() => {
    if (!completeTarget || !completeStartDate) return null;
    const simulated: Auftrag = {
      ...completeTarget,
      status: 'abgeschlossen',
      arbeitsbeginnDatum: completeStartDate,
      abschlussDatum: completeEndDate || getTodayIsoDate(),
    };
    return calculateOrderWorkTime(
      simulated,
      db.settings.woechentlicheArbeitsstunden
    );
  }, [
    completeTarget,
    completeStartDate,
    completeEndDate,
    db.settings.woechentlicheArbeitsstunden,
  ]);

  const statusConfig = {
    gedeckt: {
      label: 'Gedeckt',
      textClass: 'text-[#34D399]',
      Icon: CheckCircle2,
    },
    fehlbestand: {
      label: 'Fehlbestand',
      textClass: 'text-[#F87171]',
      Icon: AlertTriangle,
    },
  };

  const renderOrderStatusBadge = (order: Auftrag) => {
    if (order.status === 'in_arbeit') {
      const paused = isOrderPaused(order);
      return (
        <span className={paused ? 'font-semibold text-[#FBBF24]' : 'font-semibold text-[#38BDF8]'}>
          {paused ? 'In Arbeit · Pausiert (Urlaub)' : 'In Arbeit'}
        </span>
      );
    }
    if (order.status === 'anzahlung_getaetigt') {
      return <span className="font-semibold text-[#34D399]">Anzahlung getätigt</span>;
    }
    return <span className="font-semibold text-[#E59A38]">Offen (ohne Anzahlung)</span>;
  };

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F6] sm:text-3xl">
            Werkstatt-Übersicht
          </h1>
          <p className="mt-1 text-sm text-[#A0A8B0]">
            <span className="font-mono">{activeOrders.length}</span>{' '}
            {activeOrders.length === 1 ? 'offener Auftrag' : 'offene Aufträge'}
            {monthEndStatus.ordersWithoutDeposit.length > 0 && (
              <>
                <span className="mx-2 text-[#6C747E]">·</span>
                <button
                  type="button"
                  onClick={onOpenOrdersWithoutDeposit}
                  className="font-medium text-[#FBBF24] hover:underline"
                >
                  <span className="font-mono">
                    {monthEndStatus.ordersWithoutDeposit.length}
                  </span>{' '}
                  ohne Anzahlung
                </button>
              </>
            )}
            <span className="mx-2 text-[#6C747E]">·</span>
            <span>Aktuelles Quartal {formatQuarterLabel(currentQuarter)}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onQuickCreateOrder()}
          className="flex min-h-[48px] items-center gap-2 rounded-xl bg-[#E59A38] px-4 py-2.5 text-sm font-semibold text-[#111315] transition-colors hover:bg-[#EDA94E] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Neuer Auftrag</span>
        </button>
      </div>

      {/* Monatsende-Meldung zu Aufträgen ohne Anzahlung */}
      {monthEndStatus.isEndOfMonth &&
        dismissedMonthKey !== monthEndStatus.monthKey &&
        (monthEndStatus.ordersWithoutDeposit.length > 0 ? (
          <div className="rounded-2xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" />
                <div>
                  <p className="text-sm font-semibold text-[#FBBF24]">
                    Monatsende-Meldung ({monthEndStatus.monthLabel}):{' '}
                    <span className="font-mono">
                      {monthEndStatus.ordersWithoutDeposit.length}
                    </span>{' '}
                    {monthEndStatus.ordersWithoutDeposit.length === 1
                      ? 'Auftrag ohne Anzahlung'
                      : 'Aufträge ohne Anzahlung'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#A0A8B0]">
                    Bitte prüfen, ob bei folgenden offenen Aufträgen inzwischen eine
                    Anzahlung eingegangen ist:
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenOrdersWithoutDeposit}
                  className="min-h-[38px] rounded-lg border border-[#FBBF24]/40 bg-[#1A1D21] px-3 text-xs font-semibold text-[#FBBF24] hover:border-[#FBBF24]"
                >
                  Alle prüfen
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedMonthKey(monthEndStatus.monthKey)}
                  className="min-h-[38px] px-2 text-xs text-[#A0A8B0] hover:text-[#F4F5F6]"
                >
                  Ausblenden
                </button>
              </div>
            </div>

            <div className="mt-3 divide-y divide-[#FBBF24]/20 border-t border-[#FBBF24]/20">
              {monthEndStatus.ordersWithoutDeposit.slice(0, 4).map((order) => {
                const kunde = customerMap.get(order.kundeId);
                const ws = workpieceMap.get(order.werkstueckId);
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => onOpenOrderDetail(order)}
                    className="flex min-h-[40px] w-full items-center justify-between gap-2 py-2 text-left text-xs text-[#F4F5F6] hover:text-[#E59A38]"
                  >
                    <span className="truncate">
                      <span className="font-mono text-[#FBBF24]">
                        #{order.auftragsnummer}
                      </span>{' '}
                      · {formatQuarterLabel(order.geplantesQuartal)} ·{' '}
                      {ws?.bezeichnung ?? 'Werkstück'} · {kunde?.name ?? 'Kunde'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#A0A8B0]" />
                  </button>
                );
              })}
              {monthEndStatus.ordersWithoutDeposit.length > 4 && (
                <button
                  type="button"
                  onClick={onOpenOrdersWithoutDeposit}
                  className="min-h-[36px] w-full pt-2 text-left text-xs font-medium text-[#FBBF24] hover:underline"
                >
                  + {monthEndStatus.ordersWithoutDeposit.length - 4} weitere Aufträge
                  im Auftragsbuch anzeigen
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 px-4 py-3 text-xs text-[#34D399]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Monatsende-Meldung ({monthEndStatus.monthLabel}): Alle offenen Aufträge
                haben eine Anzahlung getätigt.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDismissedMonthKey(monthEndStatus.monthKey)}
              className="min-h-[36px] px-2 text-[#A0A8B0] hover:text-[#F4F5F6]"
            >
              OK
            </button>
          </div>
        ))}

      {completionBanner && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 px-4 py-3 text-xs text-[#34D399]">
          <span>{completionBanner}</span>
          <button
            type="button"
            onClick={() => setCompletionBanner(null)}
            className="min-h-[36px] px-2 text-[#A0A8B0] hover:text-[#F4F5F6]"
          >
            OK
          </button>
        </div>
      )}

      {/* Main Layout: Aufträge oben, Materialbestand darunter */}
      <div className="space-y-8">
        {/* Aufträge: Aktuelles Quartal & Quartals-Ausblick */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Current Quarter Focus */}
          <div className="space-y-3 lg:col-span-7">
            <h2 className="font-display text-lg font-semibold text-[#F4F5F6]">
              Aktuelles Quartal · {formatQuarterLabel(currentQuarter)}
            </h2>

            {overdueOrders.length > 0 && (
              <div className="rounded-2xl border border-[#FBBF24]/40 bg-[#1A1D21] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#FBBF24]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {overdueOrders.length} überfälliger{' '}
                    {overdueOrders.length === 1 ? 'Auftrag' : 'Aufträge'} aus früheren Quartalen
                  </span>
                </div>
                <div className="mt-2.5 divide-y divide-[#2A2F36]">
                  {overdueOrders.map((order) => {
                    const kunde = customerMap.get(order.kundeId);
                    const ws = workpieceMap.get(order.werkstueckId);
                    const mats = getOrderMaterialList(db, order);
                    const alloc = orderAllocations.get(order.id);
                    const workTime = calculateOrderWorkTime(
                      order,
                      db.settings.woechentlicheArbeitsstunden
                    );
                    return (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => onOpenOrderDetail(order)}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 py-2 text-left text-sm hover:text-[#E59A38]"
                      >
                        <div className="min-w-0">
                          <span className="block truncate">
                            <span className="font-mono text-xs text-[#FBBF24]">
                              {order.geplantesQuartal}
                            </span>{' '}
                            · {ws?.bezeichnung ?? 'Werkstück'} · {kunde?.name ?? 'Kunde'}
                            {typeof order.auftragspreis === 'number' &&
                            order.auftragspreis > 0 ? (
                              <span className="font-mono text-xs text-[#E59A38]">
                                {' '}
                                · {formatCurrencyEur(order.auftragspreis)}
                              </span>
                            ) : null}
                          </span>
                          {workTime && (
                            <span className="mt-0.5 block font-mono text-xs text-[#38BDF8]">
                              In Arbeit seit {formatGermanDate(workTime.startDate)} ·{' '}
                              {workTime.totalHours} Std.
                              {workTime.isPausedNow ? ' · Pausiert (Urlaub)' : ''}
                            </span>
                          )}
                          {mats.length > 0 && (
                            <span className="mt-0.5 block truncate font-mono text-xs text-[#6C747E]">
                              Bedarf:{' '}
                              {mats
                                .map((m) => {
                                  const rem = getRemainingMaterialNeedForOrder(
                                    order,
                                    m.material.id,
                                    m.mengeProWerkstueck
                                  );
                                  return rem < m.mengeProWerkstueck
                                    ? `noch ${rem}/${m.mengeProWerkstueck} ${m.material.einheit} ${m.material.name}`
                                    : `${m.mengeProWerkstueck} ${m.material.einheit} ${m.material.name}`;
                                })
                                .join(', ')}
                            </span>
                          )}
                          {alloc?.status === 'fehlt' && alloc.missingMaterials.length > 0 && (
                            <span className="mt-0.5 block font-mono text-xs text-[#F87171]">
                              Fehlt:{' '}
                              {alloc.missingMaterials
                                .map(
                                  (m) =>
                                    `${m.fehlend} ${m.material.einheit} ${m.material.name}`
                                )
                                .join(', ')}
                            </span>
                          )}
                          {alloc?.status === 'vorhanden' && (
                            <span className="mt-0.5 block text-xs text-[#34D399]">
                              {order.materialAbgebucht
                                ? 'Material bereits abgebucht'
                                : 'Material vorhanden'}
                            </span>
                          )}
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#6C747E]" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {currentQuarterOrders.length === 0 ? (
              <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5">
                <div className="flex items-start gap-3">
                  <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-[#A0A8B0]" />
                  <div>
                    <p className="text-sm font-medium text-[#F4F5F6]">
                      Für {formatQuarterLabel(currentQuarter)} ist noch kein Auftrag eingeplant.
                    </p>
                    <p className="mt-1 text-xs text-[#A0A8B0]">
                      Plane das nächste Werkstück direkt für dieses Quartal ein.
                    </p>
                    <button
                      type="button"
                      onClick={() => onQuickCreateOrder(currentQuarter)}
                      className="mt-3 flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3.5 py-2 text-xs font-semibold text-[#E59A38] hover:border-[#E59A38]/50"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Auftrag für {formatQuarterLabel(currentQuarter)} anlegen</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {currentQuarterOrders.map((order) => {
                  const kunde = customerMap.get(order.kundeId);
                  const ws = workpieceMap.get(order.werkstueckId);
                  const mats = getOrderMaterialList(db, order);
                  const alloc = orderAllocations.get(order.id);
                  const matCost = calculateOrderMaterialCost(db, order);
                  const workTime = calculateOrderWorkTime(
                    order,
                    db.settings.woechentlicheArbeitsstunden
                  );
                  const paused = isOrderPaused(order);

                  return (
                    <div
                      key={order.id}
                      className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => onOpenOrderDetail(order)}
                          className="min-w-0 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#A0A8B0]">
                            <span className="font-mono text-[#E59A38]">
                              #{order.auftragsnummer}
                            </span>
                            <span>·</span>
                            {renderOrderStatusBadge(order)}
                          </div>
                          <h3 className="mt-1 font-display text-base font-semibold text-[#F4F5F6] hover:text-[#E59A38]">
                            {ws?.bezeichnung ?? 'Unbekanntes Werkstück'}
                          </h3>
                          <p className="mt-0.5 text-sm text-[#A0A8B0]">
                            Kunde: <span className="text-[#F4F5F6]">{kunde?.name ?? 'Unbekannt'}</span>
                            <span className="mx-1.5 text-[#6C747E]">·</span>
                            Bestellt {formatGermanDate(order.bestelldatum)}
                            {typeof order.auftragspreis === 'number' &&
                            order.auftragspreis > 0 && (
                              <>
                                <span className="mx-1.5 text-[#6C747E]">·</span>
                                <span className="font-mono text-[#E59A38]">
                                  {formatCurrencyEur(order.auftragspreis)}
                                </span>
                              </>
                            )}
                          </p>
                          {workTime && (
                            <p className="mt-1 font-mono text-xs text-[#38BDF8]">
                              Beginn: {formatGermanDate(workTime.startDate)} · Bisher{' '}
                              {workTime.totalHours} Std. ({workTime.netWorkdays} AT
                              {workTime.pausedWorkdays > 0
                                ? `, ${workTime.pausedWorkdays} Pause`
                                : ''}
                              )
                            </p>
                          )}
                          {mats.length > 0 && (
                            <p className="mt-1.5 font-mono text-xs text-[#6C747E]">
                              {order.materialAbgebucht ? 'Material bereits abgebucht: ' : 'Bedarf: '}
                              {mats
                                .map((m) => {
                                  const rem = getRemainingMaterialNeedForOrder(
                                    order,
                                    m.material.id,
                                    m.mengeProWerkstueck
                                  );
                                  if (!order.materialAbgebucht && rem < m.mengeProWerkstueck) {
                                    return `noch ${rem} von ${m.mengeProWerkstueck} ${m.material.einheit} ${m.material.name}`;
                                  }
                                  return `${m.mengeProWerkstueck} ${m.material.einheit} ${m.material.name}`;
                                })
                                .join(', ')}
                              {matCost > 0 ? ` · Kosten: ${formatCurrencyEur(matCost)}` : ''}
                            </p>
                          )}
                          {alloc?.status === 'vorhanden' && (
                            <p className="mt-1 flex items-center gap-1 text-xs font-medium text-[#34D399]">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {order.materialAbgebucht
                                  ? 'Material bereits entnommen'
                                  : 'Benötigtes Material vorhanden'}
                              </span>
                            </p>
                          )}
                          {alloc?.status === 'fehlt' && (
                            <p className="mt-1 flex items-center gap-1 text-xs font-medium text-[#F87171]">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                Fehlt:{' '}
                                {alloc.missingMaterials
                                  .map(
                                    (m) =>
                                      `${m.fehlend} ${m.material.einheit} ${m.material.name}`
                                  )
                                  .join(', ')}
                              </span>
                            </p>
                          )}
                        </button>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2 border-t border-[#2A2F36] pt-3">
                        {order.status !== 'in_arbeit' ? (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateDb((prev) => startOrderWork(prev, order.id))
                            }
                            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-3 py-2 text-xs font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/20"
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>In Arbeit</span>
                          </button>
                        ) : paused ? (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateDb((prev) => resumeOrderWork(prev, order.id))
                            }
                            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#34D399]/40 bg-[#34D399]/10 px-3 py-2 text-xs font-semibold text-[#34D399] hover:bg-[#34D399]/20"
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>Weiterarbeiten</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateDb((prev) => pauseOrderWork(prev, order.id))
                            }
                            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-3 py-2 text-xs font-semibold text-[#FBBF24] hover:bg-[#FBBF24]/20"
                          >
                            <Pause className="h-3.5 w-3.5" />
                            <span>Pause (Urlaub)</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCompleteSheet(order)}
                          className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E59A38] px-3 py-2 text-xs font-semibold text-[#111315] transition-colors hover:bg-[#EDA94E]"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Abschließen</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenOrderDetail(order)}
                          className="flex min-h-[44px] items-center justify-center rounded-xl border border-[#2A2F36] bg-[#22262B] px-3.5 py-2 text-xs font-medium text-[#F4F5F6] hover:border-[#3A4049]"
                        >
                          Details
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upcoming Quarters Roadmap */}
          <div className="space-y-3 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#F4F5F6]">
                Quartals-Ausblick
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('orders')}
                className="flex min-h-[44px] items-center gap-1 text-xs font-medium text-[#A0A8B0] hover:text-[#E59A38]"
              >
                <span>Auftragsbuch</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="divide-y divide-[#2A2F36] rounded-2xl border border-[#2A2F36] bg-[#1A1D21]">
              {upcomingQuarters.map((q) => {
                const qOrders = activeOrders.filter((a) => a.geplantesQuartal === q);
                const anyMissing = qOrders.some(
                  (o) => orderAllocations.get(o.id)?.status === 'fehlt'
                );
                const anyAvailable = qOrders.some(
                  (o) => orderAllocations.get(o.id)?.status === 'vorhanden'
                );

                return (
                  <div key={q} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#E59A38]">
                        {formatQuarterLabel(q)}
                      </span>
                      {qOrders.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => onQuickCreateOrder(q)}
                          className="min-h-[36px] text-xs font-medium text-[#A0A8B0] hover:text-[#E59A38]"
                        >
                          + Freies Quartal belegen
                        </button>
                      ) : anyMissing ? (
                        <span className="flex items-center gap-1 text-xs font-semibold text-[#F87171] whitespace-nowrap shrink-0">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Material fehlt
                            {qOrders.length > 1 ? ` · ${qOrders.length} Aufträge` : ''}
                          </span>
                        </span>
                      ) : anyAvailable ? (
                        <span className="flex items-center gap-1 text-xs font-semibold text-[#34D399] whitespace-nowrap shrink-0">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Material vorhanden
                            {qOrders.length > 1 ? ` · ${qOrders.length} Aufträge` : ''}
                          </span>
                        </span>
                      ) : (
                        <span className="text-xs text-[#6C747E] whitespace-nowrap shrink-0">
                          Kein Material hinterlegt
                          {qOrders.length > 1 ? ` · ${qOrders.length} Aufträge` : ''}
                        </span>
                      )}
                    </div>

                    {qOrders.length > 0 && (
                      <div className="mt-1.5 space-y-1.5">
                        {qOrders.map((order) => {
                          const kunde = customerMap.get(order.kundeId);
                          const ws = workpieceMap.get(order.werkstueckId);
                          const mats = getOrderMaterialList(db, order);
                          const alloc = orderAllocations.get(order.id);
                          const showPerOrderMissing =
                            qOrders.length > 1 && alloc?.status === 'fehlt';
                          const showPerOrderAvail =
                            qOrders.length > 1 && alloc?.status === 'vorhanden';
                          const showPerOrderEmpty =
                            qOrders.length > 1 && alloc?.status === 'keine_stueckliste';

                          const allSatisfied =
                            mats.length > 0 &&
                            mats.every(
                              (m) =>
                                getRemainingMaterialNeedForOrder(
                                  order,
                                  m.material.id,
                                  m.mengeProWerkstueck
                                ) === 0
                            );

                          return (
                            <div key={order.id}>
                              <button
                                type="button"
                                onClick={() => onOpenOrderDetail(order)}
                                className="flex min-h-[40px] w-full items-center justify-between gap-2 text-left text-sm text-[#F4F5F6] hover:text-[#E59A38]"
                              >
                                <span className="truncate">
                                  {ws?.bezeichnung ?? 'Werkstück'} ·{' '}
                                  <span className="text-[#A0A8B0]">
                                    {kunde?.name ?? 'Kunde'}
                                  </span>
                                  {order.status === 'in_arbeit' && (
                                    <span className="ml-1.5 text-xs text-[#38BDF8]">
                                      · {isOrderPaused(order) ? 'Pausiert' : 'In Arbeit'}
                                    </span>
                                  )}
                                </span>
                                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#6C747E]" />
                              </button>
                              {showPerOrderMissing && (
                                <p className="text-xs font-medium text-[#F87171]">
                                  Material fehlt
                                </p>
                              )}
                              {showPerOrderAvail && (
                                <p className="text-xs text-[#34D399]">
                                  {allSatisfied ? 'Material entnommen' : 'Material vorhanden'}
                                </p>
                              )}
                              {showPerOrderEmpty && (
                                <p className="text-xs text-[#6C747E]">
                                  Kein Material hinterlegt
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Materialreichweite & Bestand unter den Aufträgen */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F4F5F6]">
              Materialbestand &amp; Kosten
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('materials')}
              className="flex min-h-[44px] items-center gap-1 text-xs font-medium text-[#A0A8B0] hover:text-[#E59A38]"
            >
              <span>Alle Materialien</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {materialReaches.length === 0 ? (
            <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-6 text-center">
              <p className="text-sm text-[#A0A8B0]">Noch keine Materialien angelegt.</p>
              <button
                type="button"
                onClick={() => onNavigateTab('materials')}
                className="mt-3 min-h-[44px] rounded-xl bg-[#22262B] px-4 py-2 text-sm font-semibold text-[#F4F5F6] hover:bg-[#2A2F36]"
              >
                Erstes Material hinzufügen
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {materialReaches.map((reach) => {
                const { Icon, label, textClass } = statusConfig[reach.status];
                return (
                  <div
                    key={reach.material.id}
                    className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <h3 className="font-display text-lg font-semibold text-[#F4F5F6]">
                            {reach.material.name}
                          </h3>
                          <span className={`flex items-center gap-1 text-xs font-semibold ${textClass}`}>
                            <Icon className="h-3.5 w-3.5" />
                            <span>
                              {reach.status === 'fehlbestand'
                                ? `${label}: ${reach.fehlmenge} ${reach.material.einheit}`
                                : label}
                            </span>
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-[#A0A8B0]">
                          Einkaufspreis:{' '}
                          <span className="text-[#E59A38]">
                            {reach.einkaufspreisProEinheit > 0
                              ? `${formatCurrencyEur(reach.einkaufspreisProEinheit)} / ${reach.material.einheit}`
                              : 'nicht hinterlegt'}
                          </span>
                          <span className="mx-2 text-[#6C747E]">·</span>
                          Lagerwert: {formatCurrencyEur(reach.lagerwert)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onQuickStockEntry(reach.material)}
                        className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3.5 py-2 text-xs font-semibold text-[#F4F5F6] transition-colors hover:border-[#E59A38]/50 hover:text-[#E59A38] whitespace-nowrap shrink-0"
                      >
                        <PackagePlus className="h-4 w-4" />
                        <span>Bestand buchen</span>
                      </button>
                    </div>

                    {/* 3 Key Numbers: Physisch | Gebunden | Frei verfügbar */}
                    <div className="mt-4 grid grid-cols-3 divide-x divide-[#2A2F36] border-t border-b border-[#2A2F36] py-3">
                      <div className="pr-3">
                        <span className="block text-xs text-[#A0A8B0]">Lagerbestand</span>
                        <span className="mt-1 block font-mono text-xl font-semibold text-[#F4F5F6]">
                          {reach.physischerBestand}{' '}
                          <span className="text-xs font-normal text-[#A0A8B0]">
                            {reach.material.einheit}
                          </span>
                        </span>
                      </div>
                      <div className="px-3">
                        <span className="block text-xs text-[#A0A8B0]">Offene Aufträge</span>
                        <span className="mt-1 block font-mono text-xl font-semibold text-[#F4F5F6]">
                          −{reach.gebundenerBedarf}{' '}
                          <span className="text-xs font-normal text-[#A0A8B0]">
                            {reach.material.einheit}
                          </span>
                        </span>
                      </div>
                      <div className="pl-3">
                        <span className="block text-xs text-[#A0A8B0]">Frei verfügbar</span>
                        <span className={`mt-1 block font-mono text-xl font-semibold ${textClass}`}>
                          {reach.verfuegbarerBestand > 0
                            ? `+${reach.verfuegbarerBestand}`
                            : reach.verfuegbarerBestand}{' '}
                          <span className="text-xs font-normal text-[#A0A8B0]">
                            {reach.material.einheit}
                          </span>
                        </span>
                      </div>
                    </div>

                    {/* Linked Workpieces Reach Breakdown */}
                    {reach.deckbareWerkstuecke.length > 0 ? (
                      <div className="mt-3 space-y-1.5 text-xs text-[#A0A8B0]">
                        {reach.deckbareWerkstuecke.map((item) => (
                          <div
                            key={item.werkstueck.id}
                            className="flex items-center justify-between gap-3"
                          >
                            <span className="truncate">
                              {item.werkstueck.bezeichnung}{' '}
                              <span className="font-mono text-[#6C747E]">
                                ({item.mengeProWerkstueck} {reach.material.einheit}/Stück)
                              </span>
                            </span>
                            <span className="shrink-0 font-mono text-[#F4F5F6]">
                              {reach.verfuegbarerBestand < 0
                                ? '0 weitere möglich'
                                : `noch ${item.zusaetzlichMoeglich} möglich`}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-[#6C747E]">
                        Noch keinem Werkstück zugeordnet — Verknüpfung unter „Aufträge → Werkstücke“ anlegen.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Complete Order Confirmation Sheet */}
      <BottomSheet
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        title="Auftrag abschließen"
        subtitle={
          completeTarget
            ? `Auftrag #${completeTarget.auftragsnummer} als fertiggestellt markieren`
            : undefined
        }
      >
        {completeTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[#A0A8B0]">
              Werkstück:{' '}
              <strong className="text-[#F4F5F6]">
                {workpieceMap.get(completeTarget.werkstueckId)?.bezeichnung ?? 'Werkstück'}
              </strong>
              <br />
              Kunde:{' '}
              <strong className="text-[#F4F5F6]">
                {customerMap.get(completeTarget.kundeId)?.name ?? 'Kunde'}
              </strong>
              {typeof completeTarget.auftragspreis === 'number' &&
                completeTarget.auftragspreis > 0 && (
                  <>
                    <br />
                    Auftragspreis:{' '}
                    <strong className="font-mono text-[#F4F5F6]">
                      {formatCurrencyEur(completeTarget.auftragspreis)}
                    </strong>
                  </>
                )}
              {calculateOrderMaterialCost(db, completeTarget) > 0 && (
                <>
                  <br />
                  Materialkosten:{' '}
                  <strong className="font-mono text-[#E59A38]">
                    {formatCurrencyEur(calculateOrderMaterialCost(db, completeTarget))}
                  </strong>
                </>
              )}
            </p>

            {/* Start / Abschlussdatum für Arbeitszeit */}
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#2A2F36] bg-[#111315] p-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#A0A8B0]">
                  Arbeitsbeginn (optional)
                </label>
                <input
                  type="date"
                  value={completeStartDate}
                  onChange={(e) => setCompleteStartDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#A0A8B0]">
                  Abschlussdatum
                </label>
                <input
                  type="date"
                  value={completeEndDate}
                  onChange={(e) => setCompleteEndDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
              {completeWorkTimePreview && (
                <p className="sm:col-span-2 font-mono text-xs text-[#38BDF8]">
                  Gebrauchte Arbeitszeit: {completeWorkTimePreview.totalHours} Std. (
                  {completeWorkTimePreview.netWorkdays} Arbeitstage
                  {completeWorkTimePreview.pausedWorkdays > 0
                    ? ` · ${completeWorkTimePreview.pausedWorkdays} Pausentage abgezogen`
                    : ''}
                  {' · '}
                  {completeWorkTimePreview.weeklyHours} Std./Woche)
                </p>
              )}
            </div>

            {!completeTarget.materialAbgebucht ? (
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-[#2A2F36] bg-[#111315] p-3.5 text-sm text-[#F4F5F6]">
                <input
                  type="checkbox"
                  checked={deductOnComplete}
                  onChange={(e) => setDeductOnComplete(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-[#2A2F36] bg-[#1A1D21] accent-[#E59A38]"
                />
                <span>
                  Restliches Material automatisch vom physischen Lagerbestand abbuchen
                  <span className="mt-1 block font-mono text-xs text-[#A0A8B0]">
                    {getOrderMaterialList(db, completeTarget)
                      .map((m) => ({
                        ...m,
                        rem: getRemainingMaterialNeedForOrder(
                          completeTarget,
                          m.material.id,
                          m.mengeProWerkstueck
                        ),
                      }))
                      .filter((m) => m.rem > 0)
                      .map(
                        (m) =>
                          `−${m.rem} ${m.material.einheit} ${m.material.name}`
                      )
                      .join(' · ') || 'Keine offenen Materialien'}
                  </span>
                </span>
              </label>
            ) : (
              <p className="rounded-xl border border-[#34D399]/30 bg-[#34D399]/10 px-3.5 py-2.5 text-xs text-[#34D399]">
                Material wurde für diesen Auftrag bereits vom Lagerbestand abgebucht.
              </p>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setCompleteTarget(null)}
                className="min-h-[48px] flex-1 rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 text-sm font-medium text-[#F4F5F6]"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={() => {
                  const mats = getOrderMaterialList(db, completeTarget)
                    .map((m) => ({
                      ...m,
                      rem: getRemainingMaterialNeedForOrder(
                        completeTarget,
                        m.material.id,
                        m.mengeProWerkstueck
                      ),
                    }))
                    .filter((m) => m.rem > 0)
                    .map(
                      (m) =>
                        `−${m.rem} ${m.material.einheit} ${m.material.name}`
                    )
                    .join(', ');
                  const willDeduct = deductOnComplete && !completeTarget.materialAbgebucht;
                  onCompleteOrder(completeTarget.id, deductOnComplete, {
                    abschlussDatum: completeEndDate || getTodayIsoDate(),
                    arbeitsbeginnDatum: completeStartDate || undefined,
                  });
                  setCompletionBanner(
                    `Auftrag #${completeTarget.auftragsnummer} abgeschlossen${
                      willDeduct && mats ? ` · Vom Lager abgebucht: ${mats}` : ''
                    }${
                      completeWorkTimePreview
                        ? ` · Arbeitszeit: ${completeWorkTimePreview.totalHours} Std.`
                        : ''
                    }.`
                  );
                  setCompleteTarget(null);
                }}
                className="min-h-[48px] flex-1 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
              >
                Abschließen
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
