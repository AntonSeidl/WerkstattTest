import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Boxes,
  ClipboardList,
  LayoutDashboard,
  Lock,
  Receipt,
  Shield,
  WifiOff,
} from 'lucide-react';
import { AccountingView } from './components/AccountingView';
import { DashboardView } from './components/DashboardView';
import { MaterialsView } from './components/MaterialsView';
import { OrdersView } from './components/OrdersView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { VaultAuthScreen } from './components/VaultAuthScreen';
import { VaultSettingsView } from './components/VaultSettingsView';
import { completeOrderWithStockDeduction } from './domain/calculations';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { hasVault, saveVaultPayload } from './storage/indexedDbVault';
import type { Auftrag, Material, WorkshopDatabase } from './types/domain';

type ActiveTab = 'dashboard' | 'orders' | 'materials' | 'accounting' | 'vault';

export default function App() {
  const [checkingVault, setCheckingVault] = useState(true);
  const [vaultExists, setVaultExists] = useState(false);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [db, setDb] = useState<WorkshopDatabase | null>(null);
  const dbRef = useRef<WorkshopDatabase | null>(null);
  dbRef.current = db;

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [saveError, setSaveError] = useState<string | null>(null);

  const [externalOrderReq, setExternalOrderReq] = useState<{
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
  } | null>(null);

  const [externalStockReq, setExternalStockReq] = useState<{
    material: Material;
    nonce: number;
  } | null>(null);

  const isOnline = useOnlineStatus();

  const checkVaultPresence = useCallback(async () => {
    setCheckingVault(true);
    try {
      const exists = await hasVault();
      setVaultExists(exists);
    } finally {
      setCheckingVault(false);
    }
  }, []);

  useEffect(() => {
    checkVaultPresence();
  }, [checkVaultPresence]);

  const handleLockVault = useCallback(() => {
    dbRef.current = null;
    setVaultKey(null);
    setDb(null);
    setSaveError(null);
  }, []);

  // Auto-Lock on inactivity
  useEffect(() => {
    if (!vaultKey || !db) return;
    const timeoutMinutes = db.settings.autoLockMinutes;
    if (!timeoutMinutes || timeoutMinutes <= 0) return;

    let timerId = window.setTimeout(handleLockVault, timeoutMinutes * 60_000);
    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(handleLockVault, timeoutMinutes * 60_000);
    };

    const events = ['pointerdown', 'keydown', 'scroll'];
    for (const evt of events) {
      window.addEventListener(evt, resetTimer, { passive: true });
    }

    return () => {
      window.clearTimeout(timerId);
      for (const evt of events) {
        window.removeEventListener(evt, resetTimer);
      }
    };
  }, [vaultKey, db, handleLockVault]);

  const handleUpdateDb = useCallback(
    (updater: (prev: WorkshopDatabase) => WorkshopDatabase) => {
      if (!vaultKey || !dbRef.current) return;
      const next = updater(dbRef.current);
      dbRef.current = next;
      setDb(next);
      setSaveError(null);
      saveVaultPayload(vaultKey, next).catch((err) => {
        setSaveError(
          err instanceof Error
            ? err.message
            : 'Änderungen konnten nicht verschlüsselt gespeichert werden.'
        );
      });
    },
    [vaultKey]
  );

  const handleReplaceDatabase = useCallback(
    async (nextDb: WorkshopDatabase) => {
      if (!vaultKey) return;
      await saveVaultPayload(vaultKey, nextDb);
      dbRef.current = nextDb;
      setDb(nextDb);
      setSaveError(null);
    },
    [vaultKey]
  );

  const handleCompleteOrder = useCallback(
    (
      orderId: string,
      deductStock: boolean,
      options?: { abschlussDatum?: string; arbeitsbeginnDatum?: string }
    ) => {
      handleUpdateDb((prev) =>
        completeOrderWithStockDeduction(prev, orderId, deductStock, options)
      );
    },
    [handleUpdateDb]
  );

  if (checkingVault) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#111315] text-sm text-[#A0A8B0]">
        Tresor wird geprüft...
      </div>
    );
  }

  if (!vaultKey || !db) {
    return (
      <VaultAuthScreen
        vaultExists={vaultExists}
        onUnlocked={(key, database) => {
          dbRef.current = database;
          setVaultExists(true);
          setVaultKey(key);
          setDb(database);
        }}
        onVaultResetDone={() => {
          dbRef.current = null;
          setVaultExists(false);
          setVaultKey(null);
          setDb(null);
        }}
      />
    );
  }

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    mobileLabel: string;
    Icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Übersicht', mobileLabel: 'Übersicht', Icon: LayoutDashboard },
    { id: 'orders', label: 'Aufträge', mobileLabel: 'Aufträge', Icon: ClipboardList },
    { id: 'materials', label: 'Material', mobileLabel: 'Material', Icon: Boxes },
    { id: 'accounting', label: 'EÜR & Belege', mobileLabel: 'EÜR', Icon: Receipt },
    { id: 'vault', label: 'Tresor', mobileLabel: 'Tresor', Icon: Shield },
  ];

  return (
    <div className="min-h-screen bg-[#111315] text-[#F4F5F6] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-[#2A2F36] lg:bg-[#16181C] lg:p-5">
        <div className="space-y-6">
          <div>
            <span className="font-display text-lg font-bold tracking-tight text-[#F4F5F6]">
              Werkstatt-Planer
            </span>
            <p className="mt-0.5 text-xs text-[#6C747E]">
              Lokal verschlüsselt · Offline-fähig
            </p>
          </div>

          <nav className="space-y-1" aria-label="Hauptnavigation">
            {navItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#22262B] text-[#E59A38]'
                      : 'text-[#A0A8B0] hover:bg-[#1A1D21] hover:text-[#F4F5F6]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 border-t border-[#2A2F36] pt-4">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={handleLockVault}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#2A2F36] bg-[#1A1D21] px-3 text-xs font-semibold text-[#A0A8B0] transition-colors hover:border-[#3A4049] hover:text-[#F4F5F6]"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Tresor sperren</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile Top Bar (48px to stay strictly <= 15% aggregate sticky height) */}
        <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-[#2A2F36] bg-[#111315]/95 px-4 backdrop-blur-md lg:hidden">
          <span className="font-display text-base font-bold tracking-tight text-[#F4F5F6] whitespace-nowrap">
            Werkstatt-Planer
          </span>

          <div className="flex items-center gap-2">
            {!isOnline && (
              <span
                title="Offline-Modus aktiv"
                className="flex items-center gap-1 text-xs text-[#FBBF24]"
              >
                <WifiOff className="h-3.5 w-3.5" />
                <span>Offline</span>
              </span>
            )}
            <button
              type="button"
              onClick={handleLockVault}
              aria-label="Tresor sperren"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#A0A8B0] hover:text-[#E59A38]"
            >
              <Lock className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Main Scroll Viewport */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-20 sm:px-6 lg:px-8 lg:py-8 lg:pb-10">
          {saveError && (
            <div className="mb-4 rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-4 py-3 text-sm text-[#F87171]">
              {saveError}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              db={db}
              onUpdateDb={handleUpdateDb}
              onQuickCreateOrder={(prefillQuarter) => {
                setActiveTab('orders');
                setExternalOrderReq({
                  mode: 'create',
                  prefillQuarter,
                  nonce: Date.now(),
                });
              }}
              onOpenOrderDetail={(order) => {
                setActiveTab('orders');
                setExternalOrderReq({
                  mode: 'edit',
                  order,
                  nonce: Date.now(),
                });
              }}
              onCompleteOrder={handleCompleteOrder}
              onQuickStockEntry={(material) => {
                setActiveTab('materials');
                setExternalStockReq({ material, nonce: Date.now() });
              }}
              onOpenOrdersWithoutDeposit={() => {
                setActiveTab('orders');
                setExternalOrderReq({
                  mode: 'filter',
                  filter: 'ohne_anzahlung',
                  nonce: Date.now(),
                });
              }}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'orders' && (
            <OrdersView
              db={db}
              onUpdateDb={handleUpdateDb}
              onCompleteOrder={handleCompleteOrder}
              externalOrderRequest={externalOrderReq}
              onConsumeExternalRequest={() => setExternalOrderReq(null)}
            />
          )}

          {activeTab === 'materials' && (
            <MaterialsView
              db={db}
              onUpdateDb={handleUpdateDb}
              externalStockRequest={externalStockReq}
              onConsumeExternalRequest={() => setExternalStockReq(null)}
            />
          )}

          {activeTab === 'accounting' && (
            <AccountingView
              db={db}
              onUpdateDb={handleUpdateDb}
              onOpenOrderDetail={(order) => {
                setActiveTab('orders');
                setExternalOrderReq({
                  mode: 'edit',
                  order,
                  nonce: Date.now(),
                });
              }}
            />
          )}

          {activeTab === 'vault' && (
            <VaultSettingsView
              db={db}
              onUpdateDb={handleUpdateDb}
              onReplaceDatabase={handleReplaceDatabase}
              onKeyChanged={setVaultKey}
              onLockVault={handleLockVault}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Thumb Navigation (52px + safe area) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#2A2F36] bg-[#16181C]/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-[52px] grid-cols-5 items-center">
          {navItems.map(({ id, mobileLabel, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex h-full flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-[#E59A38]' : 'text-[#A0A8B0]'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                <span className="text-[11px] font-medium leading-none">{mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
