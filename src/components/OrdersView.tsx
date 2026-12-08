import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import {
  addQuarters,
  calculateOrderMaterialAllocations,
  calculateOrderMaterialCost,
  calculateOrderMaterialListCost,
  calculateOrderWorkTime,
  calculateSuggestedWorkpiecePrice,
  calculateWorkpieceMaterialCost,
  calculateWorkpieceWorkTimeStats,
  compareQuarters,
  completeOrderWithStockDeduction,
  createId,
  formatCurrencyEur,
  formatGermanDate,
  formatQuarterLabel,
  generateQuarterOptions,
  getActiveOrdersInQuarter,
  getCurrentQuarter,
  getDateCalendarYear,
  getDeductedQtyForOrder,
  getNextFreeQuarter,
  getNextOrderNumber,
  getOrderMaterialExcessDeductions,
  getOrderMaterialList,
  getOrderPaidTotal,
  getRemainingMaterialNeedForOrder,
  getTodayIsoDate,
  getWerkstueckMaterialList,
  isOrderActive,
  isOrderPaused,
  parseQuarter,
  pauseOrderWork,
  reconcileExcessOrderDeductions,
  reconcileOrderMaterialFlags,
  resumeOrderWork,
  revertOrderStockDeduction,
  roundCurrency,
  setOrderMaterialDeductedState,
  snapshotLegacyDeductedMengen,
  startOrderWork,
  ZAHLUNG_ART_LABELS,
} from '../domain/calculations';
import {
  COUNTRY_OPTIONS,
  DEFAULT_COUNTRY_CODE,
  getCountryName,
  normalizeCountryCode,
} from '../domain/countries';
import type {
  Auftrag,
  AuftragMaterialPosition,
  AuftragPause,
  AuftragStatus,
  AuftragZahlung,
  Kunde,
  Werkstueck,
  WerkstueckMaterial,
  WorkshopDatabase,
} from '../types/domain';
import { BottomSheet } from './BottomSheet';

interface OrdersViewProps {
  db: WorkshopDatabase;
  onUpdateDb: (updater: (prev: WorkshopDatabase) => WorkshopDatabase) => void;
  onCompleteOrder: (
    orderId: string,
    deductStock: boolean,
    options?: { abschlussDatum?: string; arbeitsbeginnDatum?: string }
  ) => void;
  externalOrderRequest?: {
    mode: 'create' | 'edit' | 'filter';
    prefillQuarter?: string;
    order?: Auftrag;
    filter?:
      | 'aktiv'
      | 'in_arbeit'
      | 'ohne_anzahlung'
      | 'alle'
      | 'abgeschlossen'
      | 'storniert';
    nonce: number;
  } | null;
  onConsumeExternalRequest?: () => void;
}

type OrdersSubTab = 'auftraege' | 'werkstuecke' | 'kunden';
type OrderFilter =
  | 'aktiv'
  | 'in_arbeit'
  | 'ohne_anzahlung'
  | 'alle'
  | 'abgeschlossen'
  | 'storniert';

const STATUS_LABEL: Record<AuftragStatus, string> = {
  offen: 'Offen (ohne Anzahlung)',
  anzahlung_getaetigt: 'Anzahlung getätigt',
  in_arbeit: 'In Arbeit',
  abgeschlossen: 'Abgeschlossen',
  storniert: 'Storniert',
};

const STATUS_COLOR: Record<AuftragStatus, string> = {
  offen: 'text-[#E59A38]',
  anzahlung_getaetigt: 'text-[#34D399]',
  in_arbeit: 'text-[#38BDF8]',
  abgeschlossen: 'text-[#A0A8B0]',
  storniert: 'text-[#F87171]',
};

export const OrdersView: React.FC<OrdersViewProps> = ({
  db,
  onUpdateDb,
  onCompleteOrder,
  externalOrderRequest,
  onConsumeExternalRequest,
}) => {
  const [subTab, setSubTab] = useState<OrdersSubTab>('auftraege');
  const [filter, setFilter] = useState<OrderFilter>('aktiv');
  const [searchQuery, setSearchQuery] = useState('');
  const [completeTarget, setCompleteTarget] = useState<Auftrag | null>(null);
  const [deductOnComplete, setDeductOnComplete] = useState(true);
  const [completeStartDate, setCompleteStartDate] = useState('');
  const [completeEndDate, setCompleteEndDate] = useState(getTodayIsoDate());
  const [completionBanner, setCompletionBanner] = useState<string | null>(null);
  const [confirmDeleteOrder, setConfirmDeleteOrder] = useState(false);

  // Order Sheet State
  const [orderSheetOpen, setOrderSheetOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Auftrag | null>(null);
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [newCustName, setNewCustName] = useState('');
  const [newCustKontakt, setNewCustKontakt] = useState('');
  const [newCustAdresse, setNewCustAdresse] = useState('');
  const [selectedWerkstueckId, setSelectedWerkstueckId] = useState('');
  const [bestelldatum, setBestelldatum] = useState(getTodayIsoDate());
  const [geplantesQuartal, setGeplantesQuartal] = useState(getCurrentQuarter());
  const [orderStatus, setOrderStatus] = useState<AuftragStatus>('offen');
  const [arbeitsbeginnDatum, setArbeitsbeginnDatum] = useState('');
  const [abschlussDatum, setAbschlussDatum] = useState('');
  const [pausen, setPausen] = useState<AuftragPause[]>([]);
  const [weeklyHoursOverride, setWeeklyHoursOverride] = useState('');
  const [dauerOverride, setDauerOverride] = useState<string>('');
  const [geplanterStart, setGeplanterStart] = useState<string>('');
  const [geplantesEnde, setGeplantesEnde] = useState<string>('');
  const [orderNotiz, setOrderNotiz] = useState('');
  const [showDurationFields, setShowDurationFields] = useState(false);
  const [deductStockOnSave, setDeductStockOnSave] = useState(true);
  const [restockOnReopen, setRestockOnReopen] = useState(true);
  const [restockExcessOnSave, setRestockExcessOnSave] = useState(true);
  const [activeOrderMatDeducted, setActiveOrderMatDeducted] = useState(false);
  const [activeOrderAdjustPhysical, setActiveOrderAdjustPhysical] = useState(false);
  const [hasCustomMaterials, setHasCustomMaterials] = useState(false);
  const [orderMaterialRows, setOrderMaterialRows] = useState<AuftragMaterialPosition[]>([]);
  const [showMaterialEditor, setShowMaterialEditor] = useState(false);
  const [orderPriceInput, setOrderPriceInput] = useState('');
  const [orderPriceManuallyEdited, setOrderPriceManuallyEdited] = useState(false);
  const [updateWorkpieceBasePrice, setUpdateWorkpieceBasePrice] = useState(true);
  const [orderLand, setOrderLand] = useState(DEFAULT_COUNTRY_CODE);
  const [orderZahlungen, setOrderZahlungen] = useState<AuftragZahlung[]>([]);
  const [newPayDatum, setNewPayDatum] = useState(getTodayIsoDate());
  const [newPayArt, setNewPayArt] = useState<AuftragZahlung['art']>('anzahlung');
  const [newPayBetrag, setNewPayBetrag] = useState('');
  const [newPayNotiz, setNewPayNotiz] = useState('');
  const [orderFormError, setOrderFormError] = useState<string | null>(null);

  // Workpiece Sheet State
  const [wsSheetOpen, setWsSheetOpen] = useState(false);
  const [editingWs, setEditingWs] = useState<Werkstueck | null>(null);
  const [wsName, setWsName] = useState('');
  const [wsDauerTage, setWsDauerTage] = useState('60');
  const [wsStartwertStunden, setWsStartwertStunden] = useState('');
  const [wsBasispreis, setWsBasispreis] = useState('');
  const [wsBasispreisJahr, setWsBasispreisJahr] = useState(
    String(new Date().getFullYear())
  );
  const [wsAktiv, setWsAktiv] = useState(true);
  const [wsNotiz, setWsNotiz] = useState('');
  const [wsBomRows, setWsBomRows] = useState<
    Array<{ materialId: string; menge: number }>
  >([]);
  const [wsError, setWsError] = useState<string | null>(null);

  // Customer Sheet State
  const [custSheetOpen, setCustSheetOpen] = useState(false);
  const [editingCust, setEditingCust] = useState<Kunde | null>(null);
  const [custName, setCustName] = useState('');
  const [custKontakt, setCustKontakt] = useState('');
  const [custAdresse, setCustAdresse] = useState('');
  const [custNotiz, setCustNotiz] = useState('');
  const [custError, setCustError] = useState<string | null>(null);

  const nextFreeQuarter = useMemo(() => getNextFreeQuarter(db), [db]);

  const quarterOptions = useMemo(() => {
    const base = generateQuarterOptions(2, 12);
    const needed = [nextFreeQuarter, editingOrder?.geplantesQuartal].filter(
      (q): q is string => Boolean(q)
    );
    const current = getCurrentQuarter();
    let maxOffset = 12;
    for (const q of needed) {
      for (let i = 13; i <= 40; i++) {
        if (addQuarters(current, i) === q) {
          maxOffset = Math.max(maxOffset, i + 2);
          break;
        }
      }
    }
    const list = maxOffset > 12 ? generateQuarterOptions(2, maxOffset) : base;
    for (const q of needed) {
      if (!list.includes(q)) list.push(q);
    }
    return list;
  }, [nextFreeQuarter, editingOrder?.geplantesQuartal]);

  const customerMap = useMemo(
    () => new Map(db.kunden.map((k) => [k.id, k])),
    [db.kunden]
  );
  const workpieceMap = useMemo(
    () => new Map(db.werkstuecke.map((w) => [w.id, w])),
    [db.werkstuecke]
  );
  const materialMap = useMemo(
    () => new Map(db.materialien.map((m) => [m.id, m])),
    [db.materialien]
  );

  const formatPriceInput = (amount?: number | null): string => {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      return '';
    }
    return String(roundCurrency(amount));
  };

  const openCreateOrderSheet = (prefillQuarter?: string) => {
    const defaultWsId =
      db.werkstuecke.find((w) => w.aktiv)?.id ?? db.werkstuecke[0]?.id ?? '';
    const todayIso = getTodayIsoDate();
    const targetQuarter = prefillQuarter ?? getNextFreeQuarter(db);
    const defaultWs = workpieceMap.get(defaultWsId);
    const initialSuggestion = calculateSuggestedWorkpiecePrice(
      defaultWs,
      parseQuarter(targetQuarter).year
    );
    setSubTab('auftraege');
    setEditingOrder(null);
    setCustomerMode(db.kunden.length > 0 ? 'existing' : 'new');
    setSelectedCustomerId(db.kunden[0]?.id ?? '');
    setNewCustName('');
    setNewCustKontakt('');
    setNewCustAdresse('');
    setSelectedWerkstueckId(defaultWsId);
    setHasCustomMaterials(false);
    setOrderMaterialRows(
      getWerkstueckMaterialList(db, defaultWsId).map((l) => ({
        materialId: l.material.id,
        menge: l.mengeProWerkstueck,
      }))
    );
    setShowMaterialEditor(false);
    setBestelldatum(todayIso);
    setOrderPriceInput(formatPriceInput(initialSuggestion.suggestedPrice));
    setOrderPriceManuallyEdited(false);
    setUpdateWorkpieceBasePrice(true);
    setOrderLand(DEFAULT_COUNTRY_CODE);
    setOrderZahlungen([]);
    setNewPayDatum(todayIso);
    setNewPayArt('anzahlung');
    setNewPayBetrag('');
    setNewPayNotiz('');
    setGeplantesQuartal(targetQuarter);
    setOrderStatus('offen');
    setArbeitsbeginnDatum('');
    setAbschlussDatum('');
    setPausen([]);
    setWeeklyHoursOverride('');
    setDauerOverride('');
    setGeplanterStart('');
    setGeplantesEnde('');
    setOrderNotiz('');
    setShowDurationFields(db.settings.planungsModus === 'dauer');
    setDeductStockOnSave(true);
    setRestockOnReopen(true);
    setRestockExcessOnSave(true);
    setActiveOrderMatDeducted(false);
    setActiveOrderAdjustPhysical(false);
    setOrderFormError(null);
    setConfirmDeleteOrder(false);
    setOrderSheetOpen(true);
  };

  const openEditOrderSheet = (order: Auftrag) => {
    setSubTab('auftraege');
    setEditingOrder(order);
    setCustomerMode('existing');
    setSelectedCustomerId(order.kundeId);
    setNewCustName('');
    setNewCustKontakt('');
    setNewCustAdresse('');
    setSelectedWerkstueckId(order.werkstueckId);
    const hasOverride = order.materialOverride !== undefined;
    setHasCustomMaterials(hasOverride);
    const effectiveLinks = getOrderMaterialList(db, order);
    setOrderMaterialRows(
      effectiveLinks.map((l) => ({
        materialId: l.material.id,
        menge: l.mengeProWerkstueck,
      }))
    );
    setShowMaterialEditor(hasOverride);
    setBestelldatum(order.bestelldatum);
    setOrderPriceInput(formatPriceInput(order.auftragspreis));
    setOrderPriceManuallyEdited(true);
    setUpdateWorkpieceBasePrice(false);
    setOrderLand(normalizeCountryCode(order.land));
    setOrderZahlungen(
      order.zahlungen ? order.zahlungen.map((z) => ({ ...z })) : []
    );
    setNewPayDatum(getTodayIsoDate());
    setNewPayArt(
      order.zahlungen && order.zahlungen.length > 0
        ? 'schlusszahlung'
        : 'anzahlung'
    );
    setNewPayBetrag('');
    setNewPayNotiz('');
    setGeplantesQuartal(order.geplantesQuartal);
    setOrderStatus(order.status);
    setArbeitsbeginnDatum(order.arbeitsbeginnDatum ?? '');
    setAbschlussDatum(order.abschlussDatum ?? '');
    setPausen(order.pausen ? order.pausen.map((p) => ({ ...p })) : []);
    setWeeklyHoursOverride(
      order.woechentlicheArbeitsstundenOverride
        ? String(order.woechentlicheArbeitsstundenOverride)
        : ''
    );
    setDauerOverride(
      order.geschaetzteDauerTageOverride
        ? String(order.geschaetzteDauerTageOverride)
        : ''
    );
    setGeplanterStart(order.geplanterStart ?? '');
    setGeplantesEnde(order.geplantesEnde ?? '');
    setOrderNotiz(order.notiz);
    setShowDurationFields(
      db.settings.planungsModus === 'dauer' ||
        Boolean(
          order.geschaetzteDauerTageOverride ||
            order.geplanterStart ||
            order.geplantesEnde
        )
    );
    setDeductStockOnSave(true);
    setRestockOnReopen(true);
    setRestockExcessOnSave(true);
    const isFullyDeducted =
      effectiveLinks.length > 0
        ? effectiveLinks.every(
            (m) =>
              getRemainingMaterialNeedForOrder(
                order,
                m.material.id,
                m.mengeProWerkstueck
              ) === 0
          )
        : order.materialAbgebucht;
    setActiveOrderMatDeducted(isFullyDeducted);
    setActiveOrderAdjustPhysical(false);
    setOrderFormError(null);
    setConfirmDeleteOrder(false);
    setOrderSheetOpen(true);
  };

  useEffect(() => {
    if (!externalOrderRequest) return;
    if (externalOrderRequest.mode === 'create') {
      openCreateOrderSheet(externalOrderRequest.prefillQuarter);
    } else if (externalOrderRequest.mode === 'filter' && externalOrderRequest.filter) {
      setSubTab('auftraege');
      setFilter(externalOrderRequest.filter);
    } else if (externalOrderRequest.order) {
      openEditOrderSheet(externalOrderRequest.order);
    }
    onConsumeExternalRequest?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOrderRequest?.nonce]);

  const statusCounts = useMemo(() => {
    let aktiv = 0;
    let inArbeit = 0;
    let ohneAnzahlung = 0;
    let abgeschlossen = 0;
    let storniert = 0;
    for (const a of db.auftraege) {
      if (a.status === 'offen') {
        aktiv++;
        ohneAnzahlung++;
      } else if (a.status === 'anzahlung_getaetigt') {
        aktiv++;
      } else if (a.status === 'in_arbeit') {
        aktiv++;
        inArbeit++;
      } else if (a.status === 'abgeschlossen') {
        abgeschlossen++;
      } else if (a.status === 'storniert') {
        storniert++;
      }
    }
    return {
      aktiv,
      inArbeit,
      ohneAnzahlung,
      alle: db.auftraege.length,
      abgeschlossen,
      storniert,
    };
  }, [db.auftraege]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return db.auftraege
      .filter((a) => {
        if (filter === 'aktiv' && !isOrderActive(a)) {
          return false;
        }
        if (filter === 'in_arbeit' && a.status !== 'in_arbeit') {
          return false;
        }
        if (filter === 'ohne_anzahlung' && a.status !== 'offen') {
          return false;
        }
        if (filter === 'abgeschlossen' && a.status !== 'abgeschlossen') {
          return false;
        }
        if (filter === 'storniert' && a.status !== 'storniert') {
          return false;
        }
        if (!q) return true;
        const kunde = (customerMap.get(a.kundeId)?.name ?? '').toLowerCase();
        const ws = (workpieceMap.get(a.werkstueckId)?.bezeichnung ?? '').toLowerCase();
        return (
          (a.auftragsnummer ?? '').toLowerCase().includes(q) ||
          (a.geplantesQuartal ?? '').toLowerCase().includes(q) ||
          kunde.includes(q) ||
          ws.includes(q) ||
          (a.notiz ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => compareQuarters(a.geplantesQuartal, b.geplantesQuartal));
  }, [db.auftraege, filter, searchQuery, customerMap, workpieceMap]);

  const quarterConflicts = useMemo(
    () =>
      getActiveOrdersInQuarter(db, geplantesQuartal, editingOrder?.id),
    [db, geplantesQuartal, editingOrder?.id]
  );

  const buildCleanOverride = (
    customEnabled: boolean,
    rows: AuftragMaterialPosition[]
  ): AuftragMaterialPosition[] | undefined => {
    if (!customEnabled) return undefined;
    const merged = new Map<string, number>();
    for (const row of rows) {
      if (row.materialId && Number.isFinite(row.menge) && row.menge > 0) {
        merged.set(row.materialId, (merged.get(row.materialId) ?? 0) + row.menge);
      }
    }
    return Array.from(merged.entries()).map(([materialId, menge]) => ({
      materialId,
      menge,
    }));
  };

  const cleanedOrderMaterialOverride = useMemo(
    () => buildCleanOverride(hasCustomMaterials, orderMaterialRows),
    [hasCustomMaterials, orderMaterialRows]
  );

  const syncDeductedFlagsForMaterialSelection = (
    nextWsId: string,
    nextCustomEnabled: boolean,
    nextRows: AuftragMaterialPosition[]
  ) => {
    if (!editingOrder) return;
    const nextOverride = buildCleanOverride(nextCustomEnabled, nextRows);
    const savedMengen = snapshotLegacyDeductedMengen(db, editingOrder);
    const previewOrder: Auftrag = {
      ...editingOrder,
      werkstueckId: nextWsId,
      materialOverride: nextOverride,
      abgebuchteMengen: savedMengen,
    };
    const nextLinks = getOrderMaterialList(db, previewOrder);
    const allSatisfied =
      nextLinks.length > 0 &&
      nextLinks.every(
        (m) =>
          getRemainingMaterialNeedForOrder(
            previewOrder,
            m.material.id,
            m.mengeProWerkstueck
          ) === 0
      );
    setActiveOrderMatDeducted(allSatisfied);
    setActiveOrderAdjustPhysical(false);
  };

  const editOrderMaterialPreview = useMemo(() => {
    const previewShape = {
      werkstueckId: selectedWerkstueckId,
      materialOverride: cleanedOrderMaterialOverride,
    };
    const selectedLinks = getOrderMaterialList(db, previewShape);
    const listCost = selectedLinks.reduce(
      (sum, link) =>
        sum + link.mengeProWerkstueck * Math.max(0, link.material.einkaufspreisProEinheit ?? 0),
      0
    );

    if (!editingOrder) {
      return {
        selectedLinks,
        listCost: roundCurrency(listCost),
        reconciledPreview: null as Auftrag | null,
        remainingItems: selectedLinks.map((m) => ({
          ...m,
          deducted: 0,
          remaining: m.mengeProWerkstueck,
        })),
        alreadyDeductedItems: [] as Array<{
          material: (typeof selectedLinks)[number]['material'];
          deducted: number;
          needed: number;
        }>,
        excessItems: [] as ReturnType<typeof getOrderMaterialExcessDeductions>,
        hasAnySavedDeduction: false,
        isFullyDeductedForSelected: false,
      };
    }

    const savedMengen = snapshotLegacyDeductedMengen(db, editingOrder);
    const previewBase: Auftrag = {
      ...editingOrder,
      werkstueckId: selectedWerkstueckId,
      materialOverride: cleanedOrderMaterialOverride,
      abgebuchteMengen: savedMengen,
    };
    const reconciledPreview = reconcileOrderMaterialFlags(db, previewBase);
    const remainingItems = selectedLinks.map((m) => {
      const deducted = getDeductedQtyForOrder(
        reconciledPreview,
        m.material.id,
        m.mengeProWerkstueck
      );
      const remaining = getRemainingMaterialNeedForOrder(
        reconciledPreview,
        m.material.id,
        m.mengeProWerkstueck
      );
      return { ...m, deducted, remaining };
    });
    const alreadyDeductedItems = remainingItems
      .filter((x) => x.deducted > 0)
      .map((x) => ({
        material: x.material,
        deducted: x.deducted,
        needed: x.mengeProWerkstueck,
      }));
    const excessItems = getOrderMaterialExcessDeductions(db, previewBase);
    const hasAnySavedDeduction =
      editingOrder.materialAbgebucht ||
      (editingOrder.abgebuchteMaterialIds?.length ?? 0) > 0 ||
      Object.values(savedMengen).some((v) => v > 0);

    return {
      selectedLinks,
      listCost: roundCurrency(listCost),
      reconciledPreview,
      remainingItems,
      alreadyDeductedItems,
      excessItems,
      hasAnySavedDeduction,
      isFullyDeductedForSelected: reconciledPreview.materialAbgebucht,
    };
  }, [db, editingOrder, selectedWerkstueckId, cleanedOrderMaterialOverride]);

  const orderSheetAllocation = useMemo(() => {
    if (!orderSheetOpen || !selectedWerkstueckId) return null;
    if (
      orderStatus !== 'offen' &&
      orderStatus !== 'anzahlung_getaetigt' &&
      orderStatus !== 'in_arbeit'
    ) {
      return null;
    }

    if (editingOrder) {
      const savedMengen = snapshotLegacyDeductedMengen(db, editingOrder);
      const previewOrder: Auftrag = {
        ...editingOrder,
        werkstueckId: selectedWerkstueckId,
        materialOverride: cleanedOrderMaterialOverride,
        bestelldatum,
        geplantesQuartal,
        status: orderStatus,
        abgebuchteMengen: savedMengen,
      };
      let simDb: WorkshopDatabase = {
        ...db,
        auftraege: db.auftraege.map((a) =>
          a.id === editingOrder.id ? previewOrder : a
        ),
      };
      simDb = reconcileExcessOrderDeductions(
        simDb,
        editingOrder.id,
        restockExcessOnSave
      );
      if (
        activeOrderMatDeducted !==
        editOrderMaterialPreview.isFullyDeductedForSelected
      ) {
        simDb = setOrderMaterialDeductedState(
          simDb,
          editingOrder.id,
          activeOrderMatDeducted,
          activeOrderAdjustPhysical
        );
      }
      return calculateOrderMaterialAllocations(simDb).get(editingOrder.id) ?? null;
    }

    const previewId = '__new_order_preview__';
    const previewOrder: Auftrag = {
      id: previewId,
      auftragsnummer: '',
      kundeId: selectedCustomerId,
      werkstueckId: selectedWerkstueckId,
      materialOverride: cleanedOrderMaterialOverride,
      bestelldatum,
      geplantesQuartal,
      status: orderStatus,
      materialAbgebucht: false,
      notiz: '',
      erstelltAm: '9999-12-31T23:59:59.999Z',
      aktualisiertAm: '',
    };
    const simDb: WorkshopDatabase = {
      ...db,
      auftraege: [...db.auftraege, previewOrder],
    };
    return calculateOrderMaterialAllocations(simDb).get(previewId) ?? null;
  }, [
    orderSheetOpen,
    selectedWerkstueckId,
    cleanedOrderMaterialOverride,
    orderStatus,
    editingOrder,
    db,
    bestelldatum,
    geplantesQuartal,
    restockExcessOnSave,
    activeOrderMatDeducted,
    activeOrderAdjustPhysical,
    editOrderMaterialPreview.isFullyDeductedForSelected,
    selectedCustomerId,
  ]);

  const orderFormWorkTimePreview = useMemo(() => {
    if (!arbeitsbeginnDatum) return null;
    const parsedWeekly = Number(weeklyHoursOverride);
    const simulated: Auftrag = {
      id: editingOrder?.id ?? 'preview',
      auftragsnummer: editingOrder?.auftragsnummer ?? '',
      kundeId: selectedCustomerId,
      werkstueckId: selectedWerkstueckId,
      bestelldatum,
      geplantesQuartal,
      arbeitsbeginnDatum,
      abschlussDatum:
        orderStatus === 'abgeschlossen'
          ? abschlussDatum || getTodayIsoDate()
          : undefined,
      pausen: pausen.filter((p) => Boolean(p.von)),
      woechentlicheArbeitsstundenOverride:
        Number.isFinite(parsedWeekly) && parsedWeekly > 0 ? parsedWeekly : undefined,
      status: orderStatus,
      materialAbgebucht: false,
      notiz: '',
      erstelltAm: '',
      aktualisiertAm: '',
    };
    return calculateOrderWorkTime(
      simulated,
      db.settings.woechentlicheArbeitsstunden
    );
  }, [
    arbeitsbeginnDatum,
    abschlussDatum,
    pausen,
    weeklyHoursOverride,
    orderStatus,
    editingOrder,
    selectedCustomerId,
    selectedWerkstueckId,
    bestelldatum,
    geplantesQuartal,
    db.settings.woechentlicheArbeitsstunden,
  ]);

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

  const orderYear = useMemo(
    () => parseQuarter(geplantesQuartal).year,
    [geplantesQuartal]
  );

  const selectedWorkpiece = useMemo(
    () => workpieceMap.get(selectedWerkstueckId),
    [workpieceMap, selectedWerkstueckId]
  );

  const orderPriceSuggestion = useMemo(
    () => calculateSuggestedWorkpiecePrice(selectedWorkpiece, orderYear),
    [selectedWorkpiece, orderYear]
  );

  const parsedOrderPricePreview = useMemo(() => {
    const trimmed = orderPriceInput.trim().replace(',', '.');
    if (!trimmed) return undefined;
    const val = Number(trimmed);
    return Number.isFinite(val) && val > 0 ? roundCurrency(val) : undefined;
  }, [orderPriceInput]);

  const wsSheetPriceNextYearPreview = useMemo(() => {
    const priceNum = Number(wsBasispreis.trim().replace(',', '.'));
    const yearNum = Number(wsBasispreisJahr.trim());
    if (
      !Number.isFinite(priceNum) ||
      priceNum <= 0 ||
      !Number.isInteger(yearNum) ||
      yearNum < 1900 ||
      yearNum > 2200
    ) {
      return null;
    }
    return {
      nextYear: yearNum + 1,
      nextPrice: roundCurrency(priceNum * 1.03),
    };
  }, [wsBasispreis, wsBasispreisJahr]);

  const wsSheetMaterialCost = useMemo(() => {
    let total = 0;
    for (const row of wsBomRows) {
      const mat = materialMap.get(row.materialId);
      if (mat && row.menge > 0) {
        total += row.menge * (mat.einkaufspreisProEinheit ?? 0);
      }
    }
    return roundCurrency(total);
  }, [wsBomRows, materialMap]);

  const handleSaveOrder = (e: React.FormEvent) => {
    e.preventDefault();
    setOrderFormError(null);

    if (!selectedWerkstueckId) {
      setOrderFormError('Bitte ein Werkstück auswählen (oder zuerst unter Werkstücke anlegen).');
      return;
    }

    let finalCustomerId = selectedCustomerId;
    let createdCustomer: Kunde | null = null;

    if (customerMode === 'new') {
      if (!newCustName.trim()) {
        setOrderFormError('Bitte einen Kundennamen eingeben.');
        return;
      }
      createdCustomer = {
        id: createId('knd'),
        name: newCustName.trim(),
        kontakt: newCustKontakt.trim(),
        adresse: newCustAdresse.trim(),
        notiz: '',
        erstelltAm: new Date().toISOString(),
      };
      finalCustomerId = createdCustomer.id;
    } else if (!finalCustomerId) {
      setOrderFormError('Bitte einen Kunden auswählen oder neu anlegen.');
      return;
    }

    const effectiveStart =
      arbeitsbeginnDatum.trim() ||
      (orderStatus === 'in_arbeit' ? getTodayIsoDate() : '');
    const effectiveEnd =
      orderStatus === 'abgeschlossen'
        ? abschlussDatum.trim() || getTodayIsoDate()
        : '';

    if (effectiveStart && effectiveEnd && effectiveEnd < effectiveStart) {
      setOrderFormError('Das Abschlussdatum darf nicht vor dem Arbeitsbeginn liegen.');
      return;
    }

    const cleanedPausen: AuftragPause[] = pausen
      .filter((p) => Boolean(p.von))
      .map((p) => ({
        id: p.id || createId('pause'),
        von: p.von,
        bis: p.bis?.trim() ? p.bis : undefined,
        grund: p.grund?.trim() || 'Urlaub',
      }));

    const parsedWeeklyOverride = weeklyHoursOverride.trim()
      ? Number(weeklyHoursOverride)
      : undefined;

    let parsedOrderPrice: number | undefined;
    if (orderPriceInput.trim() !== '') {
      const rawPrice = Number(orderPriceInput.trim().replace(',', '.'));
      if (!Number.isFinite(rawPrice) || rawPrice < 0) {
        setOrderFormError('Bitte einen gültigen Auftragspreis in EUR eingeben.');
        return;
      }
      parsedOrderPrice = rawPrice > 0 ? roundCurrency(rawPrice) : undefined;
    }

    const finalZahlungen: AuftragZahlung[] = [...orderZahlungen];
    if (newPayBetrag.trim() !== '') {
      const pendingPay = Number(newPayBetrag.trim().replace(',', '.'));
      if (!Number.isFinite(pendingPay) || pendingPay < 0) {
        setOrderFormError('Bitte einen gültigen Zahlungsbetrag in EUR eingeben.');
        return;
      }
      if (pendingPay > 0) {
        finalZahlungen.push({
          id: createId('pay'),
          datum: newPayDatum || getTodayIsoDate(),
          betrag: roundCurrency(pendingPay),
          art: newPayArt,
          notiz: newPayNotiz.trim() || undefined,
        });
      }
    }
    const normalizedLand = normalizeCountryCode(orderLand);

    const now = new Date().toISOString();
    const parsedOverride = dauerOverride.trim() ? Number(dauerOverride) : undefined;
    const matSummary = editOrderMaterialPreview.remainingItems
      .filter((m) => m.remaining > 0)
      .map((m) => `−${m.remaining} ${m.material.einheit} ${m.material.name}`)
      .join(', ');

    if (editingOrder) {
      const isNextActive =
        orderStatus === 'offen' ||
        orderStatus === 'anzahlung_getaetigt' ||
        orderStatus === 'in_arbeit';
      const hasAnySavedDeduction = editOrderMaterialPreview.hasAnySavedDeduction;
      const isReconciledFullyDeducted =
        editOrderMaterialPreview.isFullyDeductedForSelected;
      const excessSummary = editOrderMaterialPreview.excessItems
        .map((x) => `+${x.excessQty} ${x.material.einheit} ${x.material.name}`)
        .join(', ');
      const hasExcessToHandle = editOrderMaterialPreview.excessItems.length > 0;
      const previousEffectiveLinks = getOrderMaterialList(db, editingOrder);
      const materialListChanged =
        editingOrder.werkstueckId !== selectedWerkstueckId ||
        previousEffectiveLinks.length !== editOrderMaterialPreview.selectedLinks.length ||
        previousEffectiveLinks.some(
          (prevLink, idx) =>
            editOrderMaterialPreview.selectedLinks[idx]?.material.id !== prevLink.material.id ||
            editOrderMaterialPreview.selectedLinks[idx]?.mengeProWerkstueck !==
              prevLink.mengeProWerkstueck
        );

      const shouldDeductOnComplete =
        orderStatus === 'abgeschlossen' &&
        !isReconciledFullyDeducted &&
        deductStockOnSave;
      const shouldRestockOnReopen =
        orderStatus === 'storniert' && hasAnySavedDeduction && restockOnReopen;
      const shouldToggleActiveDeduct =
        isNextActive && activeOrderMatDeducted !== isReconciledFullyDeducted;

      onUpdateDb((prev) => {
        const nextKunden = createdCustomer
          ? [createdCustomer, ...prev.kunden]
          : prev.kunden;
        const prevOrder = prev.auftraege.find((a) => a.id === editingOrder.id);
        const snapshottedMengen = prevOrder
          ? snapshotLegacyDeductedMengen(prev, prevOrder)
          : {};
        const nextAuftraege = prev.auftraege.map((a) => {
          if (a.id !== editingOrder.id) return a;
          const updated: Auftrag = {
            ...a,
            kundeId: finalCustomerId,
            werkstueckId: selectedWerkstueckId,
            materialOverride: cleanedOrderMaterialOverride,
            auftragspreis: parsedOrderPrice,
            land: normalizedLand,
            zahlungen: finalZahlungen,
            bestelldatum,
            geplantesQuartal,
            geplanterStart: geplanterStart || undefined,
            geplantesEnde: geplantesEnde || undefined,
            arbeitsbeginnDatum: effectiveStart || undefined,
            abschlussDatum: effectiveEnd || undefined,
            pausen: cleanedPausen,
            woechentlicheArbeitsstundenOverride:
              parsedWeeklyOverride && parsedWeeklyOverride > 0
                ? parsedWeeklyOverride
                : undefined,
            geschaetzteDauerTageOverride:
              parsedOverride && parsedOverride > 0 ? parsedOverride : undefined,
            status: orderStatus,
            abgebuchteMengen: snapshottedMengen,
            materialkostenSnapshot:
              orderStatus === 'abgeschlossen'
                ? calculateOrderMaterialListCost(prev, {
                    ...a,
                    werkstueckId: selectedWerkstueckId,
                    materialOverride: cleanedOrderMaterialOverride,
                  })
                : undefined,
            notiz: orderNotiz.trim(),
            aktualisiertAm: now,
          };
          return reconcileOrderMaterialFlags(prev, updated);
        });
        const nextWerkstuecke =
          updateWorkpieceBasePrice && parsedOrderPrice && parsedOrderPrice > 0
            ? prev.werkstuecke.map((w) => {
                if (w.id !== selectedWerkstueckId) return w;
                const prevYear = w.basispreisJahr ?? 0;
                if (w.basispreis && w.basispreis > 0 && orderYear < prevYear) {
                  return w;
                }
                return {
                  ...w,
                  basispreis: parsedOrderPrice,
                  basispreisJahr: orderYear,
                };
              })
            : prev.werkstuecke;
        let nextDb: WorkshopDatabase = {
          ...prev,
          kunden: nextKunden,
          werkstuecke: nextWerkstuecke,
          auftraege: nextAuftraege,
        };

        if (orderStatus !== 'storniert' && hasExcessToHandle) {
          nextDb = reconcileExcessOrderDeductions(
            nextDb,
            editingOrder.id,
            restockExcessOnSave
          );
        }

        if (shouldDeductOnComplete) {
          nextDb = completeOrderWithStockDeduction(nextDb, editingOrder.id, true, {
            abschlussDatum: effectiveEnd,
            arbeitsbeginnDatum: effectiveStart || undefined,
          });
        } else if (shouldRestockOnReopen) {
          nextDb = revertOrderStockDeduction(
            nextDb,
            editingOrder.id,
            orderStatus,
            true
          );
        } else if (shouldToggleActiveDeduct) {
          nextDb = setOrderMaterialDeductedState(
            nextDb,
            editingOrder.id,
            activeOrderMatDeducted,
            activeOrderAdjustPhysical
          );
        } else if (orderStatus === 'abgeschlossen') {
          nextDb = completeOrderWithStockDeduction(nextDb, editingOrder.id, false, {
            abschlussDatum: effectiveEnd,
            arbeitsbeginnDatum: effectiveStart || undefined,
          });
        }

        return nextDb;
      });

      if (shouldDeductOnComplete) {
        const extraRestock =
          hasExcessToHandle && restockExcessOnSave && excessSummary
            ? ` · Zurückgebucht: ${excessSummary}`
            : '';
        setCompletionBanner(
          `Auftrag #${editingOrder.auftragsnummer} abgeschlossen${
            matSummary ? ` · Vom Lager abgebucht: ${matSummary}` : ''
          }${extraRestock}.`
        );
      } else if (shouldRestockOnReopen) {
        setCompletionBanner(
          `Auftrag #${editingOrder.auftragsnummer} storniert · Material wurde wieder in den Lagerbestand gebucht.`
        );
      } else if (shouldToggleActiveDeduct && activeOrderMatDeducted) {
        setCompletionBanner(
          activeOrderAdjustPhysical
            ? `Auftrag #${editingOrder.auftragsnummer}: Material vom Lagerbestand abgebucht.`
            : `Auftrag #${editingOrder.auftragsnummer}: Material als bereits entnommen markiert (Reservierung aufgehoben).`
        );
      } else if (shouldToggleActiveDeduct && !activeOrderMatDeducted) {
        setCompletionBanner(
          activeOrderAdjustPhysical
            ? `Auftrag #${editingOrder.auftragsnummer}: Material zurückgebucht und wieder reserviert.`
            : `Auftrag #${editingOrder.auftragsnummer}: Material wieder für den Auftrag reserviert.`
        );
      } else if (hasExcessToHandle && restockExcessOnSave && excessSummary) {
        setCompletionBanner(
          `Auftrag #${editingOrder.auftragsnummer} angepasst · Zurück in den Lagerbestand gebucht: ${excessSummary}.`
        );
      } else if (isNextActive && materialListChanged) {
        setCompletionBanner(
          `Auftrag #${editingOrder.auftragsnummer}: Materialbedarf angepasst und Reservierung im Bestand aktualisiert.`
        );
      }
    } else {
      const newOrder: Auftrag = {
        id: createId('auf'),
        auftragsnummer: getNextOrderNumber(db),
        kundeId: finalCustomerId,
        werkstueckId: selectedWerkstueckId,
        materialOverride: cleanedOrderMaterialOverride,
        auftragspreis: parsedOrderPrice,
        land: normalizedLand,
        zahlungen: finalZahlungen,
        bestelldatum,
        geplantesQuartal,
        geplanterStart: geplanterStart || undefined,
        geplantesEnde: geplantesEnde || undefined,
        arbeitsbeginnDatum: effectiveStart || undefined,
        abschlussDatum: effectiveEnd || undefined,
        pausen: cleanedPausen,
        woechentlicheArbeitsstundenOverride:
          parsedWeeklyOverride && parsedWeeklyOverride > 0
            ? parsedWeeklyOverride
            : undefined,
        geschaetzteDauerTageOverride:
          parsedOverride && parsedOverride > 0 ? parsedOverride : undefined,
        status: orderStatus,
        materialAbgebucht: false,
        notiz: orderNotiz.trim(),
        erstelltAm: now,
        aktualisiertAm: now,
      };

      const shouldDeduct = orderStatus === 'abgeschlossen' && deductStockOnSave;

      onUpdateDb((prev) => {
        const nextWerkstuecke =
          updateWorkpieceBasePrice && parsedOrderPrice && parsedOrderPrice > 0
            ? prev.werkstuecke.map((w) => {
                if (w.id !== selectedWerkstueckId) return w;
                const prevYear = w.basispreisJahr ?? 0;
                if (w.basispreis && w.basispreis > 0 && orderYear < prevYear) {
                  return w;
                }
                return {
                  ...w,
                  basispreis: parsedOrderPrice,
                  basispreisJahr: orderYear,
                };
              })
            : prev.werkstuecke;
        let nextDb: WorkshopDatabase = {
          ...prev,
          kunden: createdCustomer ? [createdCustomer, ...prev.kunden] : prev.kunden,
          werkstuecke: nextWerkstuecke,
          auftraege: [...prev.auftraege, newOrder],
        };
        if (orderStatus === 'abgeschlossen') {
          nextDb = completeOrderWithStockDeduction(nextDb, newOrder.id, shouldDeduct, {
            abschlussDatum: effectiveEnd,
            arbeitsbeginnDatum: effectiveStart || undefined,
          });
        }
        return nextDb;
      });

      if (shouldDeduct) {
        setCompletionBanner(
          `Auftrag #${newOrder.auftragsnummer} abgeschlossen${
            matSummary ? ` · Vom Lager abgebucht: ${matSummary}` : ''
          }.`
        );
      }
    }

    setOrderSheetOpen(false);
  };

  const handleDeleteOrder = (orderId: string) => {
    onUpdateDb((prev) => ({
      ...prev,
      auftraege: prev.auftraege.filter((a) => a.id !== orderId),
    }));
    setOrderSheetOpen(false);
  };

  // Workpiece handlers
  const openCreateWsSheet = () => {
    setEditingWs(null);
    setWsName('');
    setWsDauerTage('60');
    setWsStartwertStunden('');
    setWsBasispreis('');
    setWsBasispreisJahr(String(new Date().getFullYear()));
    setWsAktiv(true);
    setWsNotiz('');
    setWsBomRows(
      db.materialien.length > 0
        ? [{ materialId: db.materialien[0].id, menge: 1 }]
        : []
    );
    setWsError(null);
    setWsSheetOpen(true);
  };

  const openEditWsSheet = (ws: Werkstueck) => {
    setEditingWs(ws);
    setWsName(ws.bezeichnung);
    setWsDauerTage(String(ws.geschaetzteDauerTage));
    setWsStartwertStunden(
      ws.startwertArbeitsstunden && ws.startwertArbeitsstunden > 0
        ? String(ws.startwertArbeitsstunden)
        : ''
    );
    setWsBasispreis(
      ws.basispreis && ws.basispreis > 0
        ? String(roundCurrency(ws.basispreis))
        : ''
    );
    setWsBasispreisJahr(
      String(ws.basispreisJahr ?? getDateCalendarYear(ws.erstelltAm))
    );
    setWsAktiv(ws.aktiv);
    setWsNotiz(ws.notiz);
    const links = db.stuecklisten
      .filter((s) => s.werkstueckId === ws.id)
      .map((s) => ({ materialId: s.materialId, menge: s.mengeProWerkstueck }));
    setWsBomRows(links);
    setWsError(null);
    setWsSheetOpen(true);
  };

  const handleSaveWerkstueck = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) {
      setWsError('Bitte eine Bezeichnung für das Werkstück eingeben.');
      return;
    }
    const dauer = Math.max(1, Number(wsDauerTage) || 60);
    const parsedStartwert = Number(wsStartwertStunden.replace(',', '.'));
    const startwertArbeitsstunden =
      wsStartwertStunden.trim() !== '' &&
      Number.isFinite(parsedStartwert) &&
      parsedStartwert > 0
        ? Math.round(parsedStartwert * 10) / 10
        : undefined;

    let basispreis: number | undefined;
    let basispreisJahr: number | undefined;
    if (wsBasispreis.trim() !== '') {
      const parsedPrice = Number(wsBasispreis.trim().replace(',', '.'));
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        setWsError('Bitte einen gültigen Start-/Ausgangspreis in EUR eingeben.');
        return;
      }
      if (parsedPrice > 0) {
        const parsedYear = Number(wsBasispreisJahr.trim());
        if (!Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2200) {
          setWsError('Bitte ein gültiges Kalenderjahr für den Werkstückpreis eingeben.');
          return;
        }
        basispreis = roundCurrency(parsedPrice);
        basispreisJahr = parsedYear;
      }
    }

    const wsId = editingWs ? editingWs.id : createId('ws');

    const mergedMap = new Map<string, number>();
    for (const row of wsBomRows) {
      if (row.materialId && row.menge > 0) {
        mergedMap.set(row.materialId, (mergedMap.get(row.materialId) ?? 0) + row.menge);
      }
    }

    const newBomEntries: WerkstueckMaterial[] = Array.from(mergedMap.entries()).map(
      ([materialId, mengeProWerkstueck]) => ({
        id: createId('bom'),
        werkstueckId: wsId,
        materialId,
        mengeProWerkstueck,
      })
    );

    onUpdateDb((prev) => {
      const nextWerkstuecke = editingWs
        ? prev.werkstuecke.map((w) =>
            w.id === wsId
              ? {
                  ...w,
                  bezeichnung: wsName.trim(),
                  geschaetzteDauerTage: dauer,
                  startwertArbeitsstunden,
                  basispreis,
                  basispreisJahr,
                  aktiv: wsAktiv,
                  notiz: wsNotiz.trim(),
                }
              : w
          )
        : [
            ...prev.werkstuecke,
            {
              id: wsId,
              bezeichnung: wsName.trim(),
              geschaetzteDauerTage: dauer,
              startwertArbeitsstunden,
              basispreis,
              basispreisJahr,
              standardQuartale: 1,
              aktiv: wsAktiv,
              notiz: wsNotiz.trim(),
              erstelltAm: new Date().toISOString(),
            },
          ];

      const filteredBom = prev.stuecklisten.filter((s) => s.werkstueckId !== wsId);
      const nextBase: WorkshopDatabase = {
        ...prev,
        werkstuecke: nextWerkstuecke,
        stuecklisten: [...filteredBom, ...newBomEntries],
      };
      return {
        ...nextBase,
        auftraege: prev.auftraege.map((a) => {
          if (a.werkstueckId !== wsId) return a;
          const snapshotted = snapshotLegacyDeductedMengen(prev, a);
          return reconcileOrderMaterialFlags(nextBase, {
            ...a,
            abgebuchteMengen: snapshotted,
          });
        }),
      };
    });

    setWsSheetOpen(false);
  };

  // Customer handlers
  const openCreateCustSheet = () => {
    setEditingCust(null);
    setCustName('');
    setCustKontakt('');
    setCustAdresse('');
    setCustNotiz('');
    setCustError(null);
    setCustSheetOpen(true);
  };

  const openEditCustSheet = (c: Kunde) => {
    setEditingCust(c);
    setCustName(c.name);
    setCustKontakt(c.kontakt);
    setCustAdresse(c.adresse);
    setCustNotiz(c.notiz);
    setCustError(null);
    setCustSheetOpen(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName.trim()) {
      setCustError('Bitte einen Kundennamen eingeben.');
      return;
    }

    onUpdateDb((prev) => {
      const nextKunden = editingCust
        ? prev.kunden.map((k) =>
            k.id === editingCust.id
              ? {
                  ...k,
                  name: custName.trim(),
                  kontakt: custKontakt.trim(),
                  adresse: custAdresse.trim(),
                  notiz: custNotiz.trim(),
                }
              : k
          )
        : [
            {
              id: createId('knd'),
              name: custName.trim(),
              kontakt: custKontakt.trim(),
              adresse: custAdresse.trim(),
              notiz: custNotiz.trim(),
              erstelltAm: new Date().toISOString(),
            },
            ...prev.kunden,
          ];
      return { ...prev, kunden: nextKunden };
    });

    setCustSheetOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-Tab Switch */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F6] sm:text-3xl">
            Auftragsbuch &amp; Werkstücke
          </h1>
          <p className="mt-1 text-sm text-[#A0A8B0]">
            Bestelldatum, Arbeitszeit, Materialkosten und Stücklisten-Zuordnung
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (subTab === 'auftraege') openCreateOrderSheet();
            else if (subTab === 'werkstuecke') openCreateWsSheet();
            else openCreateCustSheet();
          }}
          className="flex min-h-[48px] items-center gap-2 rounded-xl bg-[#E59A38] px-4 py-2.5 text-sm font-semibold text-[#111315] transition-colors hover:bg-[#EDA94E] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>
            {subTab === 'auftraege'
              ? 'Neuer Auftrag'
              : subTab === 'werkstuecke'
              ? 'Neues Werkstück'
              : 'Neuer Kunde'}
          </span>
        </button>
      </div>

      {/* Segmented Sub-Navigation */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#2A2F36] bg-[#1A1D21] p-1 sm:inline-grid sm:w-auto">
        <button
          type="button"
          onClick={() => setSubTab('auftraege')}
          className={`min-h-[44px] rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
            subTab === 'auftraege'
              ? 'bg-[#22262B] text-[#E59A38]'
              : 'text-[#A0A8B0] hover:text-[#F4F5F6]'
          }`}
        >
          Auftragsbuch ({db.auftraege.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('werkstuecke')}
          className={`min-h-[44px] rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
            subTab === 'werkstuecke'
              ? 'bg-[#22262B] text-[#E59A38]'
              : 'text-[#A0A8B0] hover:text-[#F4F5F6]'
          }`}
        >
          Werkstücke ({db.werkstuecke.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('kunden')}
          className={`min-h-[44px] rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
            subTab === 'kunden'
              ? 'bg-[#22262B] text-[#E59A38]'
              : 'text-[#A0A8B0] hover:text-[#F4F5F6]'
          }`}
        >
          Kunden ({db.kunden.length})
        </button>
      </div>

      {/* SUBTAB 1: AUFTRAGSBUCH */}
      {subTab === 'auftraege' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6C747E]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Suchen nach Kunde, Werkstück, Quartal..."
                className="min-h-[44px] w-full rounded-xl border border-[#2A2F36] bg-[#1A1D21] pl-10 pr-4 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            <div className="flex gap-1 overflow-x-auto rounded-xl border border-[#2A2F36] bg-[#1A1D21] p-1">
              {(
                [
                  ['aktiv', `Offen / Aktiv (${statusCounts.aktiv})`],
                  ['in_arbeit', `In Arbeit (${statusCounts.inArbeit})`],
                  ['ohne_anzahlung', `Ohne Anzahlung (${statusCounts.ohneAnzahlung})`],
                  ['alle', `Alle (${statusCounts.alle})`],
                  ['abgeschlossen', `Abgeschlossen (${statusCounts.abgeschlossen})`],
                  ['storniert', `Storniert (${statusCounts.storniert})`],
                ] as Array<[OrderFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setFilter(key);
                    setCompletionBanner(null);
                  }}
                  className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    filter === key
                      ? 'bg-[#E59A38] text-[#111315]'
                      : 'text-[#A0A8B0] hover:text-[#F4F5F6]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {completionBanner && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 px-4 py-3 text-xs text-[#34D399]">
              <span>{completionBanner}</span>
              <div className="flex items-center gap-2">
                {filter !== 'abgeschlossen' && filter !== 'alle' && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('alle');
                      setCompletionBanner(null);
                    }}
                    className="min-h-[36px] rounded-lg border border-[#34D399]/40 px-2.5 font-semibold text-[#F4F5F6] hover:bg-[#34D399]/20"
                  >
                    Alle Aufträge anzeigen
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCompletionBanner(null)}
                  className="min-h-[36px] px-2 text-[#A0A8B0] hover:text-[#F4F5F6]"
                >
                  OK
                </button>
              </div>
            </div>
          )}

          {filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-8 text-center">
              <p className="text-sm text-[#A0A8B0]">
                {db.auftraege.length === 0
                  ? 'Noch keine Aufträge im Auftragsbuch hinterlegt.'
                  : `Keine Aufträge im Filter „${
                      filter === 'aktiv'
                        ? 'Offen / Aktiv'
                        : filter === 'in_arbeit'
                        ? 'In Arbeit'
                        : filter === 'ohne_anzahlung'
                        ? 'Ohne Anzahlung'
                        : filter === 'abgeschlossen'
                        ? 'Abgeschlossen'
                        : filter === 'storniert'
                        ? 'Storniert'
                        : 'Alle'
                    }“. Insgesamt sind ${db.auftraege.length} Aufträge gespeichert.`}
              </p>
              {db.auftraege.length === 0 ? (
                <button
                  type="button"
                  onClick={() => openCreateOrderSheet()}
                  className="mt-4 min-h-[44px] rounded-xl bg-[#22262B] px-4 py-2 text-sm font-semibold text-[#E59A38] hover:bg-[#2A2F36]"
                >
                  + Ersten Auftrag erfassen
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('alle');
                    setSearchQuery('');
                  }}
                  className="mt-4 min-h-[44px] rounded-xl bg-[#22262B] px-4 py-2 text-sm font-semibold text-[#E59A38] hover:bg-[#2A2F36]"
                >
                  Alle {db.auftraege.length} Aufträge anzeigen
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#2A2F36] rounded-2xl border border-[#2A2F36] bg-[#1A1D21]">
              {filteredOrders.map((order) => {
                const kunde = customerMap.get(order.kundeId);
                const ws = workpieceMap.get(order.werkstueckId);
                const mats = getOrderMaterialList(db, order);
                const matCost = calculateOrderMaterialCost(db, order);
                const workTime = calculateOrderWorkTime(
                  order,
                  db.settings.woechentlicheArbeitsstunden
                );
                const paused = isOrderPaused(order);
                const landCode = normalizeCountryCode(order.land);
                const paidTotal = getOrderPaidTotal(order);
                const dauer =
                  order.geschaetzteDauerTageOverride ?? ws?.geschaetzteDauerTage;

                return (
                  <div
                    key={order.id}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <button
                      type="button"
                      onClick={() => openEditOrderSheet(order)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                        <span className="font-mono font-semibold text-[#E59A38]">
                          {formatQuarterLabel(order.geplantesQuartal)}
                        </span>
                        <span className="text-[#6C747E]">·</span>
                        <span className="font-mono text-[#A0A8B0]">
                          #{order.auftragsnummer}
                        </span>
                        <span className="text-[#6C747E]">·</span>
                        <span
                          className={`font-semibold ${
                            paused ? 'text-[#FBBF24]' : STATUS_COLOR[order.status]
                          }`}
                        >
                          {paused
                            ? 'In Arbeit · Pausiert (Urlaub)'
                            : STATUS_LABEL[order.status]}
                        </span>
                        {landCode !== DEFAULT_COUNTRY_CODE && (
                          <>
                            <span className="text-[#6C747E]">·</span>
                            <span className="font-mono font-semibold text-[#A0A8B0]">
                              {getCountryName(landCode)} ({landCode})
                            </span>
                          </>
                        )}
                      </div>

                      <h3 className="mt-1 font-display text-base font-semibold text-[#F4F5F6]">
                        {ws?.bezeichnung ?? 'Unbekanntes Werkstück'}
                      </h3>

                      <p className="mt-0.5 text-sm text-[#A0A8B0]">
                        {kunde?.name ?? 'Unbekannter Kunde'}
                        <span className="mx-1.5 text-[#6C747E]">·</span>
                        Bestellt am{' '}
                        <span className="font-mono">
                          {formatGermanDate(order.bestelldatum)}
                        </span>
                        {typeof order.auftragspreis === 'number' &&
                          order.auftragspreis > 0 && (
                            <>
                              <span className="mx-1.5 text-[#6C747E]">·</span>
                              <span className="font-mono text-[#E59A38]">
                                {formatCurrencyEur(order.auftragspreis)}
                              </span>
                              {paidTotal > 0 && (
                                <span className="ml-1.5 font-mono text-xs text-[#34D399]">
                                  (bezahlt: {formatCurrencyEur(paidTotal)})
                                </span>
                              )}
                            </>
                          )}
                        {dauer && db.settings.planungsModus === 'dauer' && (
                          <>
                            <span className="mx-1.5 text-[#6C747E]">·</span>
                            <span className="font-mono">~{dauer} Tage</span>
                          </>
                        )}
                      </p>

                      {workTime && (
                        <p className="mt-1 font-mono text-xs text-[#38BDF8]">
                          Beginn: {formatGermanDate(workTime.startDate)}
                          {order.abschlussDatum
                            ? ` · Abschluss: ${formatGermanDate(order.abschlussDatum)}`
                            : ''}
                          {` · Arbeitszeit: ${workTime.totalHours} Std.`}
                          {workTime.pausedWorkdays > 0
                            ? ` (${workTime.pausedWorkdays} Pause)`
                            : ''}
                        </p>
                      )}

                      {(mats.length > 0 || matCost > 0) && (
                        <p className="mt-1 font-mono text-xs text-[#6C747E]">
                          Material:{' '}
                          {mats
                            .map((m) => {
                              const deducted = getDeductedQtyForOrder(
                                order,
                                m.material.id,
                                m.mengeProWerkstueck
                              );
                              const suffix = order.materialAbgebucht
                                ? ''
                                : deducted >= m.mengeProWerkstueck
                                ? ' (entnommen)'
                                : deducted > 0
                                ? ` (${deducted}/${m.mengeProWerkstueck} entnommen)`
                                : '';
                              return `${m.mengeProWerkstueck} ${m.material.einheit} ${m.material.name}${suffix}`;
                            })
                            .join(', ')}
                          {order.materialAbgebucht ? ' (abgebucht)' : ''}
                          {matCost > 0
                            ? ` · Materialkosten: ${formatCurrencyEur(matCost)}`
                            : ''}
                        </p>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(order.status === 'offen' ||
                        order.status === 'anzahlung_getaetigt') && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateDb((prev) => startOrderWork(prev, order.id))
                          }
                          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-3 py-2 text-xs font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/20"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>In Arbeit</span>
                        </button>
                      )}
                      {order.status === 'in_arbeit' &&
                        (paused ? (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateDb((prev) => resumeOrderWork(prev, order.id))
                            }
                            className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#34D399]/40 bg-[#34D399]/10 px-3 py-2 text-xs font-semibold text-[#34D399] hover:bg-[#34D399]/20"
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>Weiter</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateDb((prev) => pauseOrderWork(prev, order.id))
                            }
                            className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-3 py-2 text-xs font-semibold text-[#FBBF24] hover:bg-[#FBBF24]/20"
                          >
                            <Pause className="h-3.5 w-3.5" />
                            <span>Pause</span>
                          </button>
                        ))}
                      {isOrderActive(order) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeductOnComplete(!order.materialAbgebucht);
                            setCompleteStartDate(order.arbeitsbeginnDatum ?? '');
                            setCompleteEndDate(getTodayIsoDate());
                            setCompleteTarget(order);
                          }}
                          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3 py-2 text-xs font-semibold text-[#34D399] hover:border-[#34D399]/40"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Fertig</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditOrderSheet(order)}
                        aria-label="Auftrag bearbeiten"
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2A2F36] bg-[#22262B] text-[#A0A8B0] hover:text-[#F4F5F6]"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: WERKSTÜCKE & STÜCKLISTEN */}
      {subTab === 'werkstuecke' && (
        <div className="space-y-3">
          {db.werkstuecke.length === 0 ? (
            <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-8 text-center">
              <Wrench className="mx-auto h-6 w-6 text-[#A0A8B0]" />
              <p className="mt-2 text-sm text-[#A0A8B0]">
                Noch keine Werkstücke definiert.
              </p>
              <button
                type="button"
                onClick={openCreateWsSheet}
                className="mt-4 min-h-[44px] rounded-xl bg-[#22262B] px-4 py-2 text-sm font-semibold text-[#E59A38]"
              >
                + Erstes Werkstück anlegen
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {db.werkstuecke.map((ws) => {
                const mats = getWerkstueckMaterialList(db, ws.id);
                const matCost = calculateWorkpieceMaterialCost(db, ws.id);
                const workStats = calculateWorkpieceWorkTimeStats(db, ws.id);
                const currentYear = new Date().getFullYear();
                const priceSuggestion = calculateSuggestedWorkpiecePrice(
                  ws,
                  currentYear
                );

                return (
                  <div
                    key={ws.id}
                    className="flex flex-col justify-between rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-display text-lg font-semibold text-[#F4F5F6]">
                          {ws.bezeichnung}
                        </h3>
                        <span className="font-mono text-xs text-[#E59A38] shrink-0">
                          {priceSuggestion.basePrice !== null
                            ? formatCurrencyEur(
                                priceSuggestion.suggestedPrice ?? priceSuggestion.basePrice
                              )
                            : formatCurrencyEur(matCost)}
                        </span>
                      </div>
                      {ws.notiz && (
                        <p className="mt-1 text-xs text-[#A0A8B0]">{ws.notiz}</p>
                      )}

                      {/* Werkstückpreis & Inflationsvorschlag */}
                      <div className="mt-3 rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#A0A8B0]">
                            Werkstückpreis
                            {priceSuggestion.baseYear
                              ? ` (Basis ${priceSuggestion.baseYear})`
                              : ''}
                          </span>
                          <span className="font-mono font-semibold text-[#F4F5F6]">
                            {priceSuggestion.basePrice !== null
                              ? formatCurrencyEur(priceSuggestion.basePrice)
                              : 'Nicht hinterlegt'}
                          </span>
                        </div>
                        {priceSuggestion.basePrice !== null &&
                          priceSuggestion.suggestedPrice !== null &&
                          priceSuggestion.yearsElapsed > 0 && (
                            <p className="mt-1 font-mono text-[11px] text-[#E59A38]">
                              Vorschlag {currentYear} (+3 %/Jahr):{' '}
                              {formatCurrencyEur(priceSuggestion.suggestedPrice)}
                            </p>
                          )}
                      </div>

                      {/* Durchschnittliche Arbeitszeit je Werkstücktyp */}
                      <div className="mt-3 rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[#A0A8B0]">
                            <Clock className="h-3.5 w-3.5 text-[#38BDF8]" />
                            <span>Durchschnittliche Arbeitszeit</span>
                          </span>
                          <span className="font-mono font-semibold text-[#F4F5F6]">
                            {workStats.effectiveEstimateHours !== null
                              ? `Ø ${workStats.effectiveEstimateHours} Std.`
                              : 'Noch keine Daten'}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-[#6C747E]">
                          {workStats.completedCount > 0
                            ? `Berechnet aus ${workStats.completedCount} abgeschl. ${
                                workStats.completedCount === 1 ? 'Auftrag' : 'Aufträgen'
                              }${
                                workStats.startwertHours
                                  ? ` · Startwert: ${workStats.startwertHours} Std.`
                                  : ''
                              }`
                            : workStats.startwertHours
                            ? `Startwert bei Neuanlage (${workStats.startwertHours} Std.)`
                            : 'Startwert festlegen oder ersten Auftrag abschließen'}
                        </p>
                      </div>

                      <div className="mt-4 border-t border-[#2A2F36] pt-3">
                        <div className="flex items-center justify-between">
                          <span className="block text-xs font-medium text-[#A0A8B0]">
                            Zugeordnete Materialien
                          </span>
                          <span className="font-mono text-xs text-[#A0A8B0]">
                            Materialkosten: {formatCurrencyEur(matCost)}
                          </span>
                        </div>
                        {mats.length === 0 ? (
                          <p className="mt-1 text-xs text-[#6C747E]">
                            Kein Material zugeordnet
                          </p>
                        ) : (
                          <ul className="mt-1.5 space-y-1 text-sm">
                            {mats.map((m) => (
                              <li
                                key={m.material.id}
                                className="flex items-center justify-between text-[#F4F5F6]"
                              >
                                <span>{m.material.name}</span>
                                <span className="font-mono text-xs text-[#E59A38]">
                                  {m.mengeProWerkstueck} {m.material.einheit}
                                  {m.material.einkaufspreisProEinheit > 0
                                    ? ` · ${formatCurrencyEur(
                                        roundCurrency(
                                          m.mengeProWerkstueck *
                                            m.material.einkaufspreisProEinheit
                                        )
                                      )}`
                                    : ''}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex justify-end border-t border-[#2A2F36] pt-3">
                      <button
                        type="button"
                        onClick={() => openEditWsSheet(ws)}
                        className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A2F36] bg-[#22262B] px-3.5 py-2 text-xs font-semibold text-[#F4F5F6] hover:border-[#3A4049]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Bearbeiten &amp; Material zuordnen</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: KUNDEN */}
      {subTab === 'kunden' && (
        <div className="space-y-3">
          {db.kunden.length === 0 ? (
            <div className="rounded-2xl border border-[#2A2F36] bg-[#1A1D21] p-8 text-center">
              <Users className="mx-auto h-6 w-6 text-[#A0A8B0]" />
              <p className="mt-2 text-sm text-[#A0A8B0]">
                Noch keine Kunden erfasst. Kunden können auch direkt beim Anlegen eines
                Auftrags erstellt werden.
              </p>
              <button
                type="button"
                onClick={openCreateCustSheet}
                className="mt-4 min-h-[44px] rounded-xl bg-[#22262B] px-4 py-2 text-sm font-semibold text-[#E59A38]"
              >
                + Neuen Kunden anlegen
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#2A2F36] rounded-2xl border border-[#2A2F36] bg-[#1A1D21]">
              {db.kunden.map((k) => {
                const orderCount = db.auftraege.filter((a) => a.kundeId === k.id).length;
                return (
                  <div
                    key={k.id}
                    className="flex items-center justify-between gap-3 p-4"
                  >
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold text-[#F4F5F6]">
                        {k.name}
                      </h3>
                      <p className="mt-0.5 truncate text-xs text-[#A0A8B0]">
                        {k.kontakt || 'Kein Kontakt hinterlegt'}
                        {k.adresse ? ` · ${k.adresse}` : ''}
                        <span className="mx-1.5 text-[#6C747E]">·</span>
                        <span className="font-mono">{orderCount} Aufträge</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditCustSheet(k)}
                      aria-label="Kunde bearbeiten"
                      className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#2A2F36] bg-[#22262B] text-[#A0A8B0] hover:text-[#F4F5F6]"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ORDER SHEET */}
      <BottomSheet
        open={orderSheetOpen}
        onClose={() => setOrderSheetOpen(false)}
        title={
          editingOrder
            ? `Auftrag #${editingOrder.auftragsnummer}`
            : 'Neuen Auftrag erfassen'
        }
        subtitle="Kunde, Werkstück, Status & Arbeitszeit festlegen"
      >
        <form onSubmit={handleSaveOrder} className="space-y-4">
          {/* Customer Selection or Inline Creation */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-sm font-medium text-[#F4F5F6]">Kunde</label>
              <button
                type="button"
                onClick={() =>
                  setCustomerMode((m) => (m === 'existing' ? 'new' : 'existing'))
                }
                className="text-xs font-semibold text-[#E59A38] hover:underline"
              >
                {customerMode === 'existing'
                  ? '+ Neuen Kunden anlegen'
                  : 'Bestehenden Kunden wählen'}
              </button>
            </div>

            {customerMode === 'existing' && db.kunden.length > 0 ? (
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              >
                {db.kunden.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} {k.kontakt ? `(${k.kontakt})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-[#2A2F36] bg-[#111315] p-3">
                <input
                  type="text"
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="Kundenname *"
                  className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-3 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
                <input
                  type="text"
                  value={newCustKontakt}
                  onChange={(e) => setNewCustKontakt(e.target.value)}
                  placeholder="Telefon oder E-Mail (optional)"
                  className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-3 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
                <input
                  type="text"
                  value={newCustAdresse}
                  onChange={(e) => setNewCustAdresse(e.target.value)}
                  placeholder="Ort / Adresse (optional)"
                  className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-3 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Workpiece Selection & Per-Order Material Adjustment */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Werkstück
            </label>
            <select
              value={selectedWerkstueckId}
              onChange={(e) => {
                const nextWsId = e.target.value;
                setSelectedWerkstueckId(nextWsId);
                const wsLinks = getWerkstueckMaterialList(db, nextWsId).map((l) => ({
                  materialId: l.material.id,
                  menge: l.mengeProWerkstueck,
                }));
                setHasCustomMaterials(false);
                setOrderMaterialRows(wsLinks);
                syncDeductedFlagsForMaterialSelection(nextWsId, false, wsLinks);
                if (!editingOrder) {
                  const nextSuggestion = calculateSuggestedWorkpiecePrice(
                    workpieceMap.get(nextWsId),
                    orderYear
                  );
                  setOrderPriceInput(formatPriceInput(nextSuggestion.suggestedPrice));
                  setOrderPriceManuallyEdited(false);
                }
              }}
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            >
              {db.werkstuecke.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.bezeichnung}
                </option>
              ))}
            </select>
            {selectedWerkstueckId && (
              <div className="mt-2 rounded-xl border border-[#2A2F36] bg-[#111315] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-[#F4F5F6]">
                        Material für diesen Auftrag
                      </span>
                      {hasCustomMaterials && (
                        <span className="text-[11px] font-semibold text-[#E59A38]">
                          · Individuell angepasst
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-[#A0A8B0]">
                      {editOrderMaterialPreview.selectedLinks
                        .map(
                          (m) =>
                            `${m.mengeProWerkstueck} ${m.material.einheit} ${m.material.name}`
                        )
                        .join(', ') || 'Kein Material zugeordnet'}
                      {editOrderMaterialPreview.listCost > 0
                        ? ` · Materialkosten: ${formatCurrencyEur(
                            editOrderMaterialPreview.listCost
                          )}`
                        : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!showMaterialEditor && !hasCustomMaterials) {
                        const baseRows = getWerkstueckMaterialList(
                          db,
                          selectedWerkstueckId
                        ).map((l) => ({
                          materialId: l.material.id,
                          menge: l.mengeProWerkstueck,
                        }));
                        setOrderMaterialRows(baseRows);
                      }
                      setShowMaterialEditor((v) => !v);
                    }}
                    className="min-h-[36px] shrink-0 rounded-lg border border-[#2A2F36] bg-[#22262B] px-3 text-xs font-semibold text-[#E59A38] hover:border-[#E59A38]/50"
                  >
                    {showMaterialEditor ? 'Fertig' : 'Material anpassen'}
                  </button>
                </div>

                {showMaterialEditor && (
                  <div className="mt-3 space-y-2 border-t border-[#2A2F36] pt-3">
                    {orderMaterialRows.length === 0 ? (
                      <p className="text-xs text-[#6C747E]">
                        Kein Material für diesen Auftrag hinterlegt.
                      </p>
                    ) : (
                      orderMaterialRows.map((row, idx) => {
                        const matObj = materialMap.get(row.materialId);
                        return (
                          <div
                            key={`${row.materialId}_${idx}`}
                            className="flex flex-wrap items-center gap-2"
                          >
                            <select
                              value={row.materialId}
                              onChange={(e) => {
                                const nextRows = orderMaterialRows.map((r, i) =>
                                  i === idx ? { ...r, materialId: e.target.value } : r
                                );
                                setHasCustomMaterials(true);
                                setOrderMaterialRows(nextRows);
                                syncDeductedFlagsForMaterialSelection(
                                  selectedWerkstueckId,
                                  true,
                                  nextRows
                                );
                              }}
                              className="min-h-[42px] min-w-[140px] flex-1 rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                            >
                              {db.materialien.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({m.einheit})
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0.01}
                                step="any"
                                value={row.menge || ''}
                                onChange={(e) => {
                                  const nextQty = Math.max(0, Number(e.target.value) || 0);
                                  const nextRows = orderMaterialRows.map((r, i) =>
                                    i === idx ? { ...r, menge: nextQty } : r
                                  );
                                  setHasCustomMaterials(true);
                                  setOrderMaterialRows(nextRows);
                                  syncDeductedFlagsForMaterialSelection(
                                    selectedWerkstueckId,
                                    true,
                                    nextRows
                                  );
                                }}
                                aria-label="Menge für Auftrag"
                                className="min-h-[42px] w-20 rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 text-right font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                              />
                              <span className="w-8 font-mono text-xs text-[#A0A8B0]">
                                {matObj?.einheit ?? 'Stk.'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const nextRows = orderMaterialRows.filter(
                                  (_, i) => i !== idx
                                );
                                setHasCustomMaterials(true);
                                setOrderMaterialRows(nextRows);
                                syncDeductedFlagsForMaterialSelection(
                                  selectedWerkstueckId,
                                  true,
                                  nextRows
                                );
                              }}
                              aria-label="Materialposition entfernen"
                              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-[#2A2F36] bg-[#22262B] text-[#A0A8B0] hover:text-[#F87171]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={db.materialien.length === 0}
                        onClick={() => {
                          if (db.materialien.length === 0) return;
                          const usedIds = new Set(
                            orderMaterialRows.map((r) => r.materialId)
                          );
                          const unusedMat = db.materialien.find(
                            (m) => !usedIds.has(m.id)
                          );
                          const nextMatId =
                            unusedMat?.id ?? db.materialien[0].id;
                          const nextRows = [
                            ...orderMaterialRows,
                            { materialId: nextMatId, menge: 1 },
                          ];
                          setHasCustomMaterials(true);
                          setOrderMaterialRows(nextRows);
                          syncDeductedFlagsForMaterialSelection(
                            selectedWerkstueckId,
                            true,
                            nextRows
                          );
                        }}
                        className="flex min-h-[38px] items-center gap-1 text-xs font-semibold text-[#E59A38] hover:underline disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Material hinzufügen</span>
                      </button>

                      {hasCustomMaterials && (
                        <button
                          type="button"
                          onClick={() => {
                            const stdRows = getWerkstueckMaterialList(
                              db,
                              selectedWerkstueckId
                            ).map((l) => ({
                              materialId: l.material.id,
                              menge: l.mengeProWerkstueck,
                            }));
                            setHasCustomMaterials(false);
                            setOrderMaterialRows(stdRows);
                            syncDeductedFlagsForMaterialSelection(
                              selectedWerkstueckId,
                              false,
                              stdRows
                            );
                          }}
                          className="min-h-[38px] text-xs text-[#A0A8B0] hover:text-[#F4F5F6]"
                        >
                          Werkstück-Standard übernehmen
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            {editingOrder &&
              editOrderMaterialPreview.alreadyDeductedItems.length > 0 &&
              !editOrderMaterialPreview.isFullyDeductedForSelected && (
                <p className="mt-1.5 font-mono text-xs text-[#E59A38]">
                  Bereits entnommen:{' '}
                  {editOrderMaterialPreview.alreadyDeductedItems
                    .map(
                      (x) =>
                        `${x.deducted} ${x.material.einheit} ${x.material.name}`
                    )
                    .join(', ')}{' '}
                  · Noch offen (wird reserviert / abgebucht):{' '}
                  {editOrderMaterialPreview.remainingItems
                    .filter((x) => x.remaining > 0)
                    .map(
                      (x) =>
                        `${x.remaining} ${x.material.einheit} ${x.material.name}`
                    )
                    .join(', ') || '0'}
                </p>
              )}
            {orderSheetAllocation?.status === 'fehlt' &&
              orderSheetAllocation.missingMaterials.length > 0 && (
                <div className="mt-2 rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 p-3 text-xs text-[#F87171]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Material fehlt für diesen Auftrag:</span>
                  </div>
                  <ul className="mt-1.5 space-y-1 font-mono text-[#F4F5F6]">
                    {orderSheetAllocation.missingMaterials.map((m) => (
                      <li key={m.material.id}>
                        • {m.fehlend} {m.material.einheit} {m.material.name}{' '}
                        <span className="text-[#A0A8B0]">
                          (benötigt {m.benoetigt}, vor diesem Auftrag verfügbar:{' '}
                          {m.verfuegbarVorAuftrag} {m.material.einheit})
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            {orderSheetAllocation?.status === 'vorhanden' && (
              <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-[#34D399]/30 bg-[#34D399]/10 px-3 py-2 text-xs font-medium text-[#34D399]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  {activeOrderMatDeducted
                    ? 'Benötigtes Material ist bereits entnommen.'
                    : 'Alle benötigten Materialien sind für diesen Auftrag vorhanden.'}
                </span>
              </div>
            )}
          </div>

          {/* Bestelldatum & Quartal */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Bestelldatum
              </label>
              <input
                type="date"
                value={bestelldatum}
                onChange={(e) => setBestelldatum(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Geplantes Quartal
              </label>
              <select
                value={geplantesQuartal}
                onChange={(e) => {
                  const nextQuarter = e.target.value;
                  setGeplantesQuartal(nextQuarter);
                  if (!editingOrder && !orderPriceManuallyEdited) {
                    const nextYear = parseQuarter(nextQuarter).year;
                    const nextSuggestion = calculateSuggestedWorkpiecePrice(
                      workpieceMap.get(selectedWerkstueckId),
                      nextYear
                    );
                    setOrderPriceInput(formatPriceInput(nextSuggestion.suggestedPrice));
                  }
                }}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              >
                {quarterOptions.map((q) => (
                  <option key={q} value={q}>
                    {formatQuarterLabel(q)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Auftragspreis mit 3%-Inflationsvorschlag je Kalenderjahr */}
          <div className="space-y-2.5 rounded-xl border border-[#2A2F36] bg-[#111315] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-medium text-[#F4F5F6]">
                Auftragspreis (EUR)
              </label>
              {orderPriceSuggestion.suggestedPrice !== null &&
                parsedOrderPricePreview !== orderPriceSuggestion.suggestedPrice && (
                  <button
                    type="button"
                    onClick={() => {
                      setOrderPriceInput(
                        formatPriceInput(orderPriceSuggestion.suggestedPrice)
                      );
                      setOrderPriceManuallyEdited(false);
                    }}
                    className="text-xs font-semibold text-[#E59A38] hover:underline"
                  >
                    Vorschlag übernehmen (
                    {formatCurrencyEur(orderPriceSuggestion.suggestedPrice)})
                  </button>
                )}
            </div>

            <input
              type="number"
              min={0}
              step="0.01"
              value={orderPriceInput}
              onChange={(e) => {
                setOrderPriceInput(e.target.value);
                setOrderPriceManuallyEdited(true);
              }}
              placeholder={
                orderPriceSuggestion.suggestedPrice !== null
                  ? `Vorschlag ${orderYear}: ${orderPriceSuggestion.suggestedPrice}`
                  : 'z. B. 12500'
              }
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#1A1D21] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />

            {orderPriceSuggestion.suggestedPrice !== null &&
            orderPriceSuggestion.basePrice !== null &&
            orderPriceSuggestion.baseYear !== null ? (
              <p className="font-mono text-xs text-[#A0A8B0]">
                {orderPriceSuggestion.yearsElapsed > 0
                  ? `Preisvorschlag ${orderYear}: ${formatCurrencyEur(
                      orderPriceSuggestion.suggestedPrice
                    )} (${orderPriceSuggestion.yearsElapsed} ${
                      orderPriceSuggestion.yearsElapsed === 1 ? 'Jahr' : 'Jahre'
                    } × +3 % ab ${orderPriceSuggestion.baseYear}: ${formatCurrencyEur(
                      orderPriceSuggestion.basePrice
                    )})`
                  : `Ausgangspreis ${orderPriceSuggestion.baseYear}: ${formatCurrencyEur(
                      orderPriceSuggestion.basePrice
                    )} (nächstes Jahr +3 %: ${formatCurrencyEur(
                      roundCurrency(orderPriceSuggestion.basePrice * 1.03)
                    )})`}
              </p>
            ) : (
              <p className="text-xs text-[#6C747E]">
                Für dieses Werkstück ist noch kein Startpreis hinterlegt.
              </p>
            )}

            {parsedOrderPricePreview !== undefined &&
              parsedOrderPricePreview > 0 &&
              (orderPriceSuggestion.baseYear === null ||
                orderYear >= orderPriceSuggestion.baseYear) && (
                <label className="flex cursor-pointer items-start gap-2.5 border-t border-[#2A2F36] pt-2.5 text-xs text-[#F4F5F6]">
                  <input
                    type="checkbox"
                    checked={updateWorkpieceBasePrice}
                    onChange={(e) => setUpdateWorkpieceBasePrice(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#2A2F36] bg-[#1A1D21] accent-[#E59A38]"
                  />
                  <span>
                    Als neuen Ausgangspreis ({orderYear}) für zukünftige Aufträge übernehmen
                    <span className="mt-0.5 block text-[11px] text-[#A0A8B0]">
                      Bestehende Aufträge bleiben davon unberührt; ab {orderYear + 1} wird
                      von {formatCurrencyEur(parsedOrderPricePreview)} (+3 %) gerechnet.
                    </span>
                  </span>
                </label>
              )}
          </div>

          {/* Land für Kleinunternehmerregelung */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Land (für EU-Kleinunternehmergrenze)
            </label>
            <select
              value={orderLand}
              onChange={(e) => setOrderLand(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            >
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-[#A0A8B0]">
              Standard: Deutschland (DE · 25.000 €-Grenze). Abweichende EU-Länder werden
              in der EÜR separat gegen ihre jeweilige Landesgrenze gerechnet.
            </p>
          </div>

          {/* Zahlungseingänge (für EÜR nach Zuflussprinzip) */}
          <div className="space-y-2.5 rounded-xl border border-[#2A2F36] bg-[#111315] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#F4F5F6]">
                Zahlungseingänge (für EÜR)
              </span>
              {(() => {
                const paid = roundCurrency(
                  orderZahlungen.reduce((s, z) => s + z.betrag, 0)
                );
                const totalPrice = parsedOrderPricePreview ?? 0;
                const openRest = roundCurrency(Math.max(0, totalPrice - paid));
                return (
                  <span className="font-mono text-xs text-[#A0A8B0]">
                    Bezahlt:{' '}
                    <strong className="text-[#34D399]">
                      {formatCurrencyEur(paid)}
                    </strong>
                    {totalPrice > 0 && openRest > 0
                      ? ` · Offen: ${formatCurrencyEur(openRest)}`
                      : ''}
                  </span>
                );
              })()}
            </div>

            {orderZahlungen.length > 0 && (
              <div className="divide-y divide-[#2A2F36] rounded-lg border border-[#2A2F36] bg-[#1A1D21]">
                {orderZahlungen.map((z) => (
                  <div
                    key={z.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[#A0A8B0]">
                        {formatGermanDate(z.datum)}
                      </span>
                      <span className="mx-1.5 text-[#6C747E]">·</span>
                      <span className="font-medium text-[#F4F5F6]">
                        {ZAHLUNG_ART_LABELS[z.art]}
                      </span>
                      {z.notiz && (
                        <span className="text-[#A0A8B0]"> · {z.notiz}</span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono font-semibold text-[#34D399]">
                        {formatCurrencyEur(z.betrag)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setOrderZahlungen((prev) =>
                            prev.filter((item) => item.id !== z.id)
                          )
                        }
                        aria-label="Zahlung entfernen"
                        className="text-[#A0A8B0] hover:text-[#F87171]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-end">
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] text-[#A0A8B0]">
                  Zahlungsdatum
                </label>
                <input
                  type="date"
                  value={newPayDatum}
                  onChange={(e) => setNewPayDatum(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] text-[#A0A8B0]">Art</label>
                <select
                  value={newPayArt}
                  onChange={(e) =>
                    setNewPayArt(e.target.value as AuftragZahlung['art'])
                  }
                  className="min-h-[40px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2 text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                >
                  <option value="anzahlung">Anzahlung</option>
                  <option value="teilzahlung">Teilzahlung</option>
                  <option value="schlusszahlung">Schlusszahlung</option>
                </select>
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] text-[#A0A8B0]">
                  Betrag (EUR)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={newPayBetrag}
                  onChange={(e) => setNewPayBetrag(e.target.value)}
                  placeholder="z. B. 2500"
                  className="min-h-[40px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  value={newPayNotiz}
                  onChange={(e) => setNewPayNotiz(e.target.value)}
                  placeholder="Notiz zur Zahlung (optional, z. B. Überweisung)"
                  className="min-h-[40px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 text-xs text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-4">
                <button
                  type="button"
                  onClick={() => {
                    const amt = Number(newPayBetrag.trim().replace(',', '.'));
                    if (!Number.isFinite(amt) || amt <= 0) return;
                    setOrderZahlungen((prev) => [
                      ...prev,
                      {
                        id: createId('pay'),
                        datum: newPayDatum || getTodayIsoDate(),
                        betrag: roundCurrency(amt),
                        art: newPayArt,
                        notiz: newPayNotiz.trim() || undefined,
                      },
                    ]);
                    setNewPayBetrag('');
                    setNewPayNotiz('');
                    setNewPayArt('schlusszahlung');
                  }}
                  className="min-h-[40px] w-full rounded-lg border border-[#34D399]/40 bg-[#34D399]/10 px-2.5 text-xs font-semibold text-[#34D399] hover:bg-[#34D399]/20"
                >
                  + Zahlung buchen
                </button>
              </div>
            </div>

            {(() => {
              const paid = roundCurrency(
                orderZahlungen.reduce((s, z) => s + z.betrag, 0)
              );
              const totalPrice = parsedOrderPricePreview ?? 0;
              const openRest = roundCurrency(Math.max(0, totalPrice - paid));
              if (openRest <= 0) return null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    setOrderZahlungen((prev) => [
                      ...prev,
                      {
                        id: createId('pay'),
                        datum: getTodayIsoDate(),
                        betrag: openRest,
                        art: paid === 0 ? 'schlusszahlung' : 'schlusszahlung',
                        notiz: paid === 0 ? 'Gesamtbetrag' : 'Restzahlung',
                      },
                    ]);
                    setNewPayBetrag('');
                  }}
                  className="text-xs font-semibold text-[#E59A38] hover:underline"
                >
                  + {paid === 0 ? 'Gesamtbetrag' : 'Restbetrag'} (
                  {formatCurrencyEur(openRest)}) heute als bezahlt erfassen
                </button>
              );
            })()}
          </div>

          {/* Quarter Conflict Warning */}
          {quarterConflicts.length > 0 &&
            (orderStatus === 'offen' ||
              orderStatus === 'anzahlung_getaetigt' ||
              orderStatus === 'in_arbeit') && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-3 text-xs text-[#FBBF24]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Hinweis: Für {formatQuarterLabel(geplantesQuartal)} sind bereits{' '}
                  <strong className="font-mono">{quarterConflicts.length}</strong>{' '}
                  {quarterConflicts.length === 1 ? 'Werkstück' : 'Werkstücke'}{' '}
                  eingeplant. Du kannst den Auftrag trotzdem hier speichern.
                </span>
              </div>
            )}

          {/* Status */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Auftragsstatus
            </label>
            <select
              value={orderStatus}
              onChange={(e) => {
                const nextStatus = e.target.value as AuftragStatus;
                setOrderStatus(nextStatus);
                if (nextStatus === 'in_arbeit' && !arbeitsbeginnDatum) {
                  setArbeitsbeginnDatum(getTodayIsoDate());
                }
                if (nextStatus === 'abgeschlossen' && !abschlussDatum) {
                  setAbschlussDatum(getTodayIsoDate());
                }
              }}
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            >
              <option value="offen">Offen (ohne Anzahlung, reserviert Material)</option>
              <option value="anzahlung_getaetigt">
                Anzahlung getätigt (reserviert Material)
              </option>
              <option value="in_arbeit">
                In Arbeit (erfasst Beginn, Pausen &amp; Arbeitszeit)
              </option>
              <option value="abgeschlossen">Abgeschlossen</option>
              <option value="storniert">Storniert (gibt Material frei)</option>
            </select>
          </div>

          {/* Arbeitszeit, Start/Abschluss & Pausen (Urlaub) */}
          {(orderStatus === 'in_arbeit' ||
            orderStatus === 'abgeschlossen' ||
            Boolean(arbeitsbeginnDatum) ||
            pausen.length > 0) && (
            <div className="space-y-3 rounded-xl border border-[#2A2F36] bg-[#111315] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-[#F4F5F6]">
                  <Clock className="h-4 w-4 text-[#38BDF8]" />
                  <span>Arbeitszeit &amp; Pausen (Urlaub)</span>
                </span>
                {orderFormWorkTimePreview && (
                  <span className="font-mono text-xs font-semibold text-[#38BDF8]">
                    {orderFormWorkTimePreview.totalHours} Std.
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-[#A0A8B0]">
                    Arbeitsbeginn
                  </label>
                  <input
                    type="date"
                    value={arbeitsbeginnDatum}
                    onChange={(e) => setArbeitsbeginnDatum(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                  />
                </div>
                {orderStatus === 'abgeschlossen' && (
                  <div>
                    <label className="mb-1 block text-xs text-[#A0A8B0]">
                      Abschlussdatum
                    </label>
                    <input
                      type="date"
                      value={abschlussDatum}
                      onChange={(e) => setAbschlussDatum(e.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs text-[#A0A8B0]">
                    Wochenstunden
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={80}
                    step="0.5"
                    value={weeklyHoursOverride}
                    onChange={(e) => setWeeklyHoursOverride(e.target.value)}
                    placeholder={`Standard: ${db.settings.woechentlicheArbeitsstunden}`}
                    className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 font-mono text-xs text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
                  />
                </div>
              </div>

              {/* Pausen / Urlaub Liste */}
              <div className="space-y-2 border-t border-[#2A2F36] pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A0A8B0]">
                    Pausen / Urlaubstage
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPausen((prev) => [
                        ...prev,
                        {
                          id: createId('pause'),
                          von: getTodayIsoDate(),
                          grund: 'Urlaub',
                        },
                      ])
                    }
                    className="text-xs font-semibold text-[#E59A38] hover:underline"
                  >
                    + Pause / Urlaub hinzufügen
                  </button>
                </div>

                {pausen.length === 0 ? (
                  <p className="text-xs text-[#6C747E]">
                    Keine Pausen oder Urlaubstage eingetragen.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {pausen.map((p, idx) => (
                      <div
                        key={p.id}
                        className="grid grid-cols-1 gap-2 rounded-lg border border-[#2A2F36] bg-[#1A1D21] p-2.5 sm:grid-cols-12 sm:items-end"
                      >
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] text-[#A0A8B0]">
                            Von
                          </label>
                          <input
                            type="date"
                            value={p.von}
                            onChange={(e) =>
                              setPausen((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, von: e.target.value } : item
                                )
                              )
                            }
                            className="min-h-[40px] w-full rounded-lg border border-[#2A2F36] bg-[#111315] px-2 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] text-[#A0A8B0]">
                            Bis (leer = pausiert)
                          </label>
                          <input
                            type="date"
                            value={p.bis ?? ''}
                            onChange={(e) =>
                              setPausen((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, bis: e.target.value || undefined }
                                    : item
                                )
                              )
                            }
                            className="min-h-[40px] w-full rounded-lg border border-[#2A2F36] bg-[#111315] px-2 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] text-[#A0A8B0]">
                            Grund
                          </label>
                          <input
                            type="text"
                            value={p.grund ?? ''}
                            onChange={(e) =>
                              setPausen((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, grund: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Urlaub"
                            className="min-h-[40px] w-full rounded-lg border border-[#2A2F36] bg-[#111315] px-2 text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                          />
                        </div>
                        <div className="flex justify-end sm:col-span-1">
                          <button
                            type="button"
                            onClick={() =>
                              setPausen((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Pause entfernen"
                            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#2A2F36] bg-[#22262B] text-[#A0A8B0] hover:text-[#F87171]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {orderFormWorkTimePreview && (
                <p className="font-mono text-xs text-[#A0A8B0]">
                  {orderFormWorkTimePreview.netWorkdays} Arbeitstage (Mo–Fr)
                  {orderFormWorkTimePreview.pausedWorkdays > 0
                    ? ` · ${orderFormWorkTimePreview.pausedWorkdays} Pausentage abgezogen`
                    : ''}
                  {' · '}
                  {orderFormWorkTimePreview.weeklyHours} Std./Woche ={' '}
                  <strong className="text-[#38BDF8]">
                    {orderFormWorkTimePreview.totalHours} Std.
                  </strong>
                </p>
              )}
            </div>
          )}

          {/* Excess Material Restock Control (when reducing/removing already deducted material) */}
          {editingOrder &&
            orderStatus !== 'storniert' &&
            editOrderMaterialPreview.excessItems.length > 0 && (
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-3.5 text-xs text-[#F4F5F6]">
                <input
                  type="checkbox"
                  checked={restockExcessOnSave}
                  onChange={(e) => setRestockExcessOnSave(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-[#2A2F36] bg-[#111315] accent-[#E59A38]"
                />
                <span>
                  <strong className="block text-sm font-semibold text-[#FBBF24]">
                    Überzählig entnommenes Material wieder zurückbuchen
                  </strong>
                  <span className="mt-0.5 block font-mono text-[#A0A8B0]">
                    {editOrderMaterialPreview.excessItems
                      .map(
                        (x) =>
                          `+${x.excessQty} ${x.material.einheit} ${x.material.name}`
                      )
                      .join(' · ')}
                  </span>
                </span>
              </label>
            )}

          {/* Material Deduction / Restock Control */}
          {editingOrder &&
            (orderStatus === 'offen' ||
              orderStatus === 'anzahlung_getaetigt' ||
              orderStatus === 'in_arbeit') &&
            editOrderMaterialPreview.selectedLinks.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-[#2A2F36] bg-[#111315] p-3.5 text-xs">
                <label className="flex min-h-[36px] cursor-pointer items-start gap-3 text-sm text-[#F4F5F6]">
                  <input
                    type="checkbox"
                    checked={activeOrderMatDeducted}
                    onChange={(e) => {
                      const nextChecked = e.target.checked;
                      setActiveOrderMatDeducted(nextChecked);
                      setActiveOrderAdjustPhysical(nextChecked);
                    }}
                    className="mt-0.5 h-5 w-5 rounded border-[#2A2F36] bg-[#1A1D21] accent-[#E59A38]"
                  />
                  <span>
                    <strong className="block font-semibold text-[#F4F5F6]">
                      Material bereits entnommen / abgebucht
                    </strong>
                    <span className="mt-0.5 block text-xs text-[#A0A8B0]">
                      Hebt die Reservierung für diesen Auftrag auf, sodass nichts doppelt
                      abgezogen wird.
                    </span>
                  </span>
                </label>

                {activeOrderMatDeducted &&
                  !editOrderMaterialPreview.isFullyDeductedForSelected && (
                    <div className="space-y-1.5 border-t border-[#2A2F36] pt-2.5">
                      <label className="flex cursor-pointer items-start gap-2 text-xs text-[#F4F5F6]">
                        <input
                          type="radio"
                          name="active-mat-mode"
                          checked={activeOrderAdjustPhysical}
                          onChange={() => setActiveOrderAdjustPhysical(true)}
                          className="mt-0.5 accent-[#E59A38]"
                        />
                        <span>
                          Jetzt vom aktuellen Lagerbestand abbuchen (
                          <span className="font-mono text-[#E59A38]">
                            {editOrderMaterialPreview.remainingItems
                              .filter((x) => x.remaining > 0)
                              .map(
                                (x) =>
                                  `${x.material.name}: ${x.material.aktuellerBestand} → ${Math.max(
                                    0,
                                    x.material.aktuellerBestand - x.remaining
                                  )} ${x.material.einheit}`
                              )
                              .join(', ')}
                          </span>
                          )
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-start gap-2 text-xs text-[#F4F5F6]">
                        <input
                          type="radio"
                          name="active-mat-mode"
                          checked={!activeOrderAdjustPhysical}
                          onChange={() => setActiveOrderAdjustPhysical(false)}
                          className="mt-0.5 accent-[#E59A38]"
                        />
                        <span>
                          Bestand wurde schon manuell ausgebucht (Lagerbestand unverändert lassen)
                        </span>
                      </label>
                    </div>
                  )}

                {!activeOrderMatDeducted &&
                  editOrderMaterialPreview.isFullyDeductedForSelected && (
                    <label className="flex cursor-pointer items-center gap-2 border-t border-[#2A2F36] pt-2.5 text-xs text-[#FBBF24]">
                      <input
                        type="checkbox"
                        checked={activeOrderAdjustPhysical}
                        onChange={(e) => setActiveOrderAdjustPhysical(e.target.checked)}
                        className="h-4 w-4 rounded accent-[#E59A38]"
                      />
                      <span>
                        Entnommenes Material auch wieder in den Lagerbestand zurückbuchen
                      </span>
                    </label>
                  )}
              </div>
            )}

          {orderStatus === 'abgeschlossen' &&
            editOrderMaterialPreview.remainingItems.some((m) => m.remaining > 0) && (
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-[#E59A38]/40 bg-[#E59A38]/10 p-3.5 text-xs text-[#F4F5F6]">
                <input
                  type="checkbox"
                  checked={deductStockOnSave}
                  onChange={(e) => setDeductStockOnSave(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-[#2A2F36] bg-[#111315] accent-[#E59A38]"
                />
                <span>
                  <strong className="block text-sm font-semibold text-[#F4F5F6]">
                    Material vom Lagerbestand abbuchen
                  </strong>
                  <span className="mt-0.5 block font-mono text-[#A0A8B0]">
                    {editOrderMaterialPreview.remainingItems
                      .filter((m) => m.remaining > 0)
                      .map(
                        (m) =>
                          `−${m.remaining} ${m.material.einheit} ${m.material.name}`
                      )
                      .join(' · ')}
                  </span>
                </span>
              </label>
            )}

          {orderStatus === 'abgeschlossen' &&
            editOrderMaterialPreview.selectedLinks.length > 0 &&
            editOrderMaterialPreview.isFullyDeductedForSelected && (
              <p className="rounded-xl border border-[#34D399]/30 bg-[#34D399]/10 px-3.5 py-2.5 text-xs text-[#34D399]">
                Material wurde für diesen Auftrag bereits vom Lagerbestand abgebucht.
              </p>
            )}

          {orderStatus === 'storniert' &&
            editOrderMaterialPreview.hasAnySavedDeduction && (
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-3.5 text-xs text-[#F4F5F6]">
                <input
                  type="checkbox"
                  checked={restockOnReopen}
                  onChange={(e) => setRestockOnReopen(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-[#2A2F36] bg-[#111315] accent-[#E59A38]"
                />
                <span>
                  <strong className="block text-sm font-semibold text-[#FBBF24]">
                    Abgebuchtes Material wieder in den Lagerbestand zurückbuchen
                  </strong>
                  <span className="mt-0.5 block font-mono text-[#A0A8B0]">
                    {editingOrder
                      ? Object.entries(snapshotLegacyDeductedMengen(db, editingOrder))
                          .filter(([, qty]) => qty > 0)
                          .map(([matId, qty]) => {
                            const mat = db.materialien.find((m) => m.id === matId);
                            return `+${qty} ${mat?.einheit ?? 'Stk.'} ${mat?.name ?? 'Material'}`;
                          })
                          .join(' · ') || 'Keine Materialien verknüpft'
                      : 'Keine Materialien verknüpft'}
                  </span>
                </span>
              </label>
            )}

          {/* Future Duration Estimation Disclosure */}
          <div>
            <button
              type="button"
              onClick={() => setShowDurationFields((v) => !v)}
              className="text-xs font-medium text-[#A0A8B0] hover:text-[#E59A38]"
            >
              {showDurationFields
                ? '− Optionale Planungsschätzung ausblenden'
                : '+ Optionale Planungsschätzung (Tage & Zeitraum) hinterlegen'}
            </button>

            {showDurationFields && (
              <div className="mt-2.5 grid grid-cols-1 gap-3 rounded-xl border border-[#2A2F36] bg-[#111315] p-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-[#A0A8B0]">
                    Dauer (Tage)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={dauerOverride}
                    onChange={(e) => setDauerOverride(e.target.value)}
                    placeholder={String(
                      workpieceMap.get(selectedWerkstueckId)?.geschaetzteDauerTage ?? 60
                    )}
                    className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-3 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#A0A8B0]">
                    Start (Plan)
                  </label>
                  <input
                    type="date"
                    value={geplanterStart}
                    onChange={(e) => setGeplanterStart(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#A0A8B0]">
                    Ende (Plan)
                  </label>
                  <input
                    type="date"
                    value={geplantesEnde}
                    onChange={(e) => setGeplantesEnde(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#2A2F36] bg-[#1A1D21] px-2.5 font-mono text-xs text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Notiz (optional)
            </label>
            <textarea
              rows={2}
              value={orderNotiz}
              onChange={(e) => setOrderNotiz(e.target.value)}
              placeholder="Sonderwünsche, Holzart, Abstimmungen..."
              className="w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 py-2.5 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          {orderFormError && (
            <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
              {orderFormError}
            </p>
          )}

          <div className="flex gap-3 pt-1">
            {editingOrder && !confirmDeleteOrder && (
              <button
                type="button"
                onClick={() => setConfirmDeleteOrder(true)}
                aria-label="Auftrag löschen"
                className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171] hover:bg-[#F87171]/20"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            {editingOrder && confirmDeleteOrder ? (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOrder(false)}
                  className="min-h-[48px] flex-1 rounded-xl border border-[#2A2F36] bg-[#22262B] px-4 text-sm font-medium text-[#F4F5F6]"
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteOrder(editingOrder.id)}
                  className="min-h-[48px] flex-1 rounded-xl bg-[#F87171] px-4 text-sm font-semibold text-[#111315]"
                >
                  Wirklich löschen
                </button>
              </>
            ) : (
              <button
                type="submit"
                className="min-h-[48px] flex-1 rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
              >
                {editingOrder ? 'Änderungen speichern' : 'Auftrag speichern'}
              </button>
            )}
          </div>
        </form>
      </BottomSheet>

      {/* COMPLETE ORDER CONFIRMATION SHEET */}
      <BottomSheet
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        title="Auftrag abschließen"
        subtitle={
          completeTarget
            ? `Auftrag #${completeTarget.auftragsnummer} als abgeschlossen markieren`
            : undefined
        }
      >
        {completeTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[#A0A8B0]">
              Werkstück:{' '}
              <strong className="text-[#F4F5F6]">
                {workpieceMap.get(completeTarget.werkstueckId)?.bezeichnung ??
                  'Werkstück'}
              </strong>
              <br />
              Kunde:{' '}
              <strong className="text-[#F4F5F6]">
                {customerMap.get(completeTarget.kundeId)?.name ?? 'Kunde'}
              </strong>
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
                  onCompleteOrder(completeTarget.id, deductOnComplete, {
                    abschlussDatum: completeEndDate || getTodayIsoDate(),
                    arbeitsbeginnDatum: completeStartDate || undefined,
                  });
                  setCompletionBanner(
                    `Auftrag #${completeTarget.auftragsnummer} abgeschlossen${
                      completeWorkTimePreview
                        ? ` · Arbeitszeit: ${completeWorkTimePreview.totalHours} Std.`
                        : ''
                    } und unter „Abgeschlossen“ abgelegt.`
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

      {/* WORKPIECE SHEET */}
      <BottomSheet
        open={wsSheetOpen}
        onClose={() => setWsSheetOpen(false)}
        title={editingWs ? 'Werkstück bearbeiten' : 'Neues Werkstück anlegen'}
        subtitle="Benötigte Materialien, Startwert Arbeitszeit und Richtdauer festlegen"
      >
        <form onSubmit={handleSaveWerkstueck} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Bezeichnung *
            </label>
            <input
              type="text"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              placeholder="z. B. Konzertcembalo oder Spinett"
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                {editingWs
                  ? 'Ausgangspreis (EUR, optional)'
                  : 'Startpreis (EUR, optional)'}
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={wsBasispreis}
                onChange={(e) => setWsBasispreis(e.target.value)}
                placeholder="z. B. 12000"
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Preis-Kalenderjahr
              </label>
              <input
                type="number"
                min={1900}
                max={2200}
                step={1}
                value={wsBasispreisJahr}
                onChange={(e) => setWsBasispreisJahr(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              />
            </div>

            <p className="sm:col-span-2 text-[11px] text-[#A0A8B0]">
              {wsSheetPriceNextYearPreview
                ? `Preisvorschlag im nächsten Kalenderjahr (${
                    wsSheetPriceNextYearPreview.nextYear
                  }, +3 % Inflation): ${formatCurrencyEur(
                    wsSheetPriceNextYearPreview.nextPrice
                  )}. Bestehende Aufträge bleiben unverändert.`
                : 'Bei neuen Aufträgen wird ab dem Preis-Kalenderjahr jährlich +3 % Inflation vorgeschlagen. Bestehende Aufträge bleiben unberührt.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Startwert Arbeitszeit (Std., optional)
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={wsStartwertStunden}
                onChange={(e) => setWsStartwertStunden(e.target.value)}
                placeholder="z. B. 120"
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] placeholder:font-sans placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-[#A0A8B0]">
                Richtwert, bis abgeschlossene Aufträge einen Durchschnitt liefern.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
                Geschätzte Bauzeit (Kalendertage)
              </label>
              <input
                type="number"
                min={1}
                value={wsDauerTage}
                onChange={(e) => setWsDauerTage(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-2.5 border-t border-[#2A2F36] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#F4F5F6]">
                Material-Zuordnung (Stückliste)
              </span>
              {db.materialien.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setWsBomRows((rows) => [
                      ...rows,
                      { materialId: db.materialien[0].id, menge: 1 },
                    ])
                  }
                  className="text-xs font-semibold text-[#E59A38] hover:underline"
                >
                  + Materialzeile
                </button>
              )}
            </div>

            {wsBomRows.length === 0 ? (
              <p className="text-xs text-[#6C747E]">
                Keine Materialien zugeordnet. Füge oben eine Zeile hinzu.
              </p>
            ) : (
              <div className="space-y-2">
                {wsBomRows.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={row.materialId}
                      onChange={(e) =>
                        setWsBomRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, materialId: e.target.value } : r
                          )
                        )
                      }
                      className="min-h-[44px] flex-1 rounded-xl border border-[#2A2F36] bg-[#111315] px-3 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                    >
                      {db.materialien.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.einheit}
                          {m.einkaufspreisProEinheit > 0
                            ? ` · ${formatCurrencyEur(m.einkaufspreisProEinheit)}`
                            : ''}
                          )
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={row.menge}
                      onChange={(e) =>
                        setWsBomRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, menge: Math.max(1, Number(e.target.value) || 1) }
                              : r
                          )
                        )
                      }
                      aria-label="Menge pro Werkstück"
                      className="min-h-[44px] w-20 rounded-xl border border-[#2A2F36] bg-[#111315] px-2.5 text-center font-mono text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setWsBomRows((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Materialzeile entfernen"
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2A2F36] bg-[#22262B] text-[#A0A8B0] hover:text-[#F87171]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <p className="font-mono text-xs text-[#E59A38]">
              Berechnete Materialkosten je Werkstück:{' '}
              {formatCurrencyEur(wsSheetMaterialCost)}
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Beschreibung / Notiz
            </label>
            <input
              type="text"
              value={wsNotiz}
              onChange={(e) => setWsNotiz(e.target.value)}
              placeholder="Optionaler Hinweis"
              className="min-h-[44px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] placeholder:text-[#6C747E] focus:border-[#E59A38] focus:outline-none"
            />
          </div>

          {wsError && (
            <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
              {wsError}
            </p>
          )}

          <button
            type="submit"
            className="min-h-[48px] w-full rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
          >
            Werkstück speichern
          </button>
        </form>
      </BottomSheet>

      {/* CUSTOMER SHEET */}
      <BottomSheet
        open={custSheetOpen}
        onClose={() => setCustSheetOpen(false)}
        title={editingCust ? 'Kundendaten bearbeiten' : 'Neuen Kunden anlegen'}
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Name *
            </label>
            <input
              type="text"
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              placeholder="Vor- und Nachname oder Institution"
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Kontakt (Telefon / E-Mail)
            </label>
            <input
              type="text"
              value={custKontakt}
              onChange={(e) => setCustKontakt(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Adresse / Ort
            </label>
            <input
              type="text"
              value={custAdresse}
              onChange={(e) => setCustAdresse(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#F4F5F6]">
              Notiz
            </label>
            <input
              type="text"
              value={custNotiz}
              onChange={(e) => setCustNotiz(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#2A2F36] bg-[#111315] px-3.5 text-sm text-[#F4F5F6] focus:border-[#E59A38] focus:outline-none"
            />
          </div>
          {custError && (
            <p className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-sm text-[#F87171]">
              {custError}
            </p>
          )}
          <button
            type="submit"
            className="min-h-[48px] w-full rounded-xl bg-[#E59A38] px-4 text-sm font-semibold text-[#111315] hover:bg-[#EDA94E]"
          >
            Kunde speichern
          </button>
        </form>
      </BottomSheet>
    </div>
  );
};
