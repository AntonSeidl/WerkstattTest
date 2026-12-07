import type { WorkshopDatabase } from '../types/domain';
import {
  calculateMaterialAvailability,
  calculateOrderMaterialCost,
  calculateOrderWorkTime,
  formatGermanDate,
  getWerkstueckMaterialList,
} from './calculations';

function sanitizeCsvCell(raw: string | number | boolean): string {
  let str = String(raw ?? '');
  // Mitigate CSV formula injection while keeping pure negative numbers intact
  if (/^[=+@]/.test(str) || (/^-/.test(str) && !/^-\d+([.,]\d+)?$/.test(str))) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STATUS_LABELS: Record<string, string> = {
  offen: 'Offen (ohne Anzahlung)',
  anzahlung_getaetigt: 'Anzahlung getätigt',
  in_arbeit: 'In Arbeit',
  abgeschlossen: 'Abgeschlossen',
  storniert: 'Storniert',
};

export function exportOrdersCsv(db: WorkshopDatabase): void {
  const customerMap = new Map(db.kunden.map((k) => [k.id, k]));
  const workpieceMap = new Map(db.werkstuecke.map((w) => [w.id, w]));

  const headers = [
    'Auftragsnummer',
    'Quartal',
    'Bestelldatum',
    'Kunde',
    'Kontakt',
    'Werkstueck',
    'Materialbedarf',
    'Materialkosten (EUR)',
    'Arbeitsbeginn',
    'Abschlussdatum',
    'Pausentage (Urlaub)',
    'Arbeitszeit (Std.)',
    'Status',
    'Material abgebucht',
    'Notiz',
  ];

  const rows = db.auftraege.map((a) => {
    const kunde = customerMap.get(a.kundeId);
    const werkstueck = workpieceMap.get(a.werkstueckId);
    const mats = getWerkstueckMaterialList(db, a.werkstueckId)
      .map((m) => `${m.mengeProWerkstueck} ${m.material.einheit} ${m.material.name}`)
      .join(' | ');
    const materialCost = calculateOrderMaterialCost(db, a).toFixed(2).replace('.', ',');
    const workTime = calculateOrderWorkTime(a, db.settings.woechentlicheArbeitsstunden);

    return [
      a.auftragsnummer,
      a.geplantesQuartal,
      formatGermanDate(a.bestelldatum),
      kunde?.name ?? 'Unbekannt',
      kunde?.kontakt ?? '',
      werkstueck?.bezeichnung ?? 'Unbekannt',
      mats,
      materialCost,
      a.arbeitsbeginnDatum ? formatGermanDate(a.arbeitsbeginnDatum) : '',
      a.abschlussDatum ? formatGermanDate(a.abschlussDatum) : '',
      workTime ? workTime.pausedWorkdays : '',
      workTime ? workTime.totalHours.toFixed(1).replace('.', ',') : '',
      STATUS_LABELS[a.status] ?? a.status,
      a.materialAbgebucht ? 'Ja' : 'Nein',
      a.notiz,
    ].map(sanitizeCsvCell);
  });

  const csvContent =
    '\uFEFF' + [headers.map(sanitizeCsvCell).join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
  const today = new Date().toISOString().slice(0, 10);
  downloadBlob(csvContent, `Werkstatt_Auftragsbuch_${today}.csv`, 'text/csv;charset=utf-8;');
}

export function exportMaterialsCsv(db: WorkshopDatabase): void {
  const headers = [
    'Material',
    'Einheit',
    'Lagerbestand physisch',
    'Gebunden (offene Auftraege)',
    'Frei verfuegbar',
    'Einkaufspreis pro Einheit (EUR)',
    'Lagerwert (EUR)',
    'Deckungsstatus',
    'Zugeordnete Werkstuecke',
    'Notiz',
  ];

  const statusLabels: Record<string, string> = {
    gedeckt: 'Gedeckt',
    fehlbestand: 'Fehlbestand',
  };

  const rows = db.materialien.map((mat) => {
    const reach = calculateMaterialAvailability(db, mat);
    const linked = reach.deckbareWerkstuecke
      .map(
        (d) =>
          `${d.werkstueck.bezeichnung} (${d.mengeProWerkstueck} ${mat.einheit}, noch ${d.zusaetzlichMoeglich} moeglich)`
      )
      .join(' | ');

    return [
      mat.name,
      mat.einheit,
      reach.physischerBestand,
      reach.gebundenerBedarf,
      reach.verfuegbarerBestand,
      reach.einkaufspreisProEinheit.toFixed(2).replace('.', ','),
      reach.lagerwert.toFixed(2).replace('.', ','),
      statusLabels[reach.status] ?? reach.status,
      linked,
      mat.notiz,
    ].map(sanitizeCsvCell);
  });

  const csvContent =
    '\uFEFF' + [headers.map(sanitizeCsvCell).join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
  const today = new Date().toISOString().slice(0, 10);
  downloadBlob(csvContent, `Werkstatt_Materialbestand_${today}.csv`, 'text/csv;charset=utf-8;');
}

export function downloadEncryptedBackupFile(encryptedJson: string): void {
  const today = new Date().toISOString().slice(0, 10);
  downloadBlob(
    encryptedJson,
    `Werkstatt_Backup_${today}.werkstatt`,
    'application/json;charset=utf-8;'
  );
}
