import type { WorkshopDatabase } from '../types/domain';
import {
  BELEG_KATEGORIE_LABELS,
  calculateCountryRevenueOverview,
  calculateEuerReport,
  calculateMaterialAvailability,
  calculateOrderMaterialCost,
  calculateOrderWorkTime,
  formatGermanDate,
  getOrderMaterialList,
  getOrderPaidTotal,
} from './calculations';
import { getCountryName, normalizeCountryCode } from './countries';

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
    'Land',
    'Kunde',
    'Kontakt',
    'Werkstueck',
    'Auftragspreis (EUR)',
    'Zahlungseingang (EUR)',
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
    const mats = getOrderMaterialList(db, a)
      .map((m) => `${m.mengeProWerkstueck} ${m.material.einheit} ${m.material.name}`)
      .join(' | ');
    const materialCost = calculateOrderMaterialCost(db, a).toFixed(2).replace('.', ',');
    const orderPrice =
      typeof a.auftragspreis === 'number' && Number.isFinite(a.auftragspreis)
        ? a.auftragspreis.toFixed(2).replace('.', ',')
        : '';
    const paidTotal = getOrderPaidTotal(a);
    const paidStr = paidTotal > 0 ? paidTotal.toFixed(2).replace('.', ',') : '';
    const landCode = normalizeCountryCode(a.land);
    const workTime = calculateOrderWorkTime(a, db.settings.woechentlicheArbeitsstunden);

    return [
      a.auftragsnummer,
      a.geplantesQuartal,
      formatGermanDate(a.bestelldatum),
      `${getCountryName(landCode)} (${landCode})`,
      kunde?.name ?? 'Unbekannt',
      kunde?.kontakt ?? '',
      werkstueck?.bezeichnung ?? 'Unbekannt',
      orderPrice,
      paidStr,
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

export function exportEuerCsv(
  db: WorkshopDatabase,
  options: { year: number; quarter?: string }
): void {
  const report = calculateEuerReport(db, options);
  const headers = [
    'Datum',
    'Quartal',
    'Typ',
    'Quelle',
    'Kategorie',
    'Belegnummer',
    'Bezeichnung',
    'Land',
    'Einnahme (EUR)',
    'Ausgabe (EUR)',
    'Beleg-Datei',
    'Notiz',
  ];

  const sourceLabels: Record<string, string> = {
    auftrag_zahlung: 'Auftragszahlung',
    material_einkauf: 'Materialeinkauf (Lager)',
    beleg: 'Manueller Beleg',
  };

  const rows = report.entries.map((entry) => [
    formatGermanDate(entry.datum),
    entry.quartal,
    entry.typ === 'einnahme' ? 'Einnahme' : 'Ausgabe',
    sourceLabels[entry.quelle] ?? entry.quelle,
    entry.kategorieLabel,
    entry.belegnummer ?? '',
    entry.bezeichnung,
    `${entry.landName} (${entry.land})`,
    entry.typ === 'einnahme' ? entry.betrag.toFixed(2).replace('.', ',') : '',
    entry.typ === 'ausgabe' ? entry.betrag.toFixed(2).replace('.', ',') : '',
    entry.attachment?.name ?? (entry.hasAttachment ? 'Ja' : ''),
    entry.notiz,
  ]);

  rows.push([]);
  rows.push([
    'SUMME',
    options.quarter || String(options.year),
    '',
    '',
    '',
    '',
    'Gesamteinnahmen / Gesamtausgaben',
    '',
    report.einnahmenSumme.toFixed(2).replace('.', ','),
    report.ausgabenSumme.toFixed(2).replace('.', ','),
    '',
    `Gewinn/Ueberschuss: ${report.ueberschuss.toFixed(2).replace('.', ',')} EUR`,
  ]);

  const csvContent =
    '\uFEFF' +
    [
      headers.map(sanitizeCsvCell).join(';'),
      ...rows.map((r) => r.map(sanitizeCsvCell).join(';')),
    ].join('\r\n');
  const periodLabel = options.quarter ? options.quarter : String(options.year);
  downloadBlob(
    csvContent,
    `Werkstatt_EUER_${periodLabel}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export function exportCountryLimitsCsv(db: WorkshopDatabase, year: number): void {
  const overview = calculateCountryRevenueOverview(db, year);
  const headers = [
    'Jahr',
    'Land',
    'Ländercode',
    'EU-Mitglied',
    'Ist-Umsatz (EUR)',
    'Offener geplanter Umsatz (EUR)',
    'Prognose Gesamtumsatz (EUR)',
    'Kleinunternehmer-Grenze (EUR)',
    'Rest bis Grenze Ist (EUR)',
    'Rest bis Grenze Prognose (EUR)',
    'Auslastung Ist (%)',
    'Status',
  ];

  const statusLabels: Record<string, string> = {
    ok: 'Unter Grenze',
    warnung: 'Nahe Grenze (>=85%)',
    ueberschritten: 'Grenze ueberschritten',
  };

  const rows = overview.countries.map((c) => [
    year,
    c.name,
    c.code,
    c.isEu ? 'Ja' : 'Nein',
    c.istUmsatz.toFixed(2).replace('.', ','),
    c.geplanterRestUmsatz.toFixed(2).replace('.', ','),
    c.prognoseUmsatz.toFixed(2).replace('.', ','),
    c.limitEur.toFixed(2).replace('.', ','),
    c.restBisGrenzeIst.toFixed(2).replace('.', ','),
    c.restBisGrenzePrognose.toFixed(2).replace('.', ','),
    c.auslastungIstProzent.toFixed(1).replace('.', ','),
    statusLabels[c.status] ?? c.status,
  ]);

  const csvContent =
    '\uFEFF' +
    [
      headers.map(sanitizeCsvCell).join(';'),
      ...rows.map((r) => r.map(sanitizeCsvCell).join(';')),
    ].join('\r\n');
  downloadBlob(
    csvContent,
    `Werkstatt_Laendergrenzen_${year}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export function exportBelegeCsv(db: WorkshopDatabase): void {
  const headers = [
    'Belegdatum',
    'Typ',
    'Kategorie',
    'Belegnummer',
    'Bezeichnung / Lieferant',
    'Land',
    'Betrag (EUR)',
    'Datei angehaengt',
    'Notiz',
  ];

  const rows = (db.belege ?? [])
    .slice()
    .sort((a, b) => b.datum.localeCompare(a.datum))
    .map((b) => {
      const landCode = normalizeCountryCode(b.land);
      return [
        formatGermanDate(b.datum),
        b.typ === 'einnahme' ? 'Einnahme' : 'Ausgabe',
        BELEG_KATEGORIE_LABELS[b.kategorie] ?? b.kategorie,
        b.belegnummer ?? '',
        b.bezeichnung,
        `${getCountryName(landCode)} (${landCode})`,
        b.betrag.toFixed(2).replace('.', ','),
        b.anhang?.name ?? '',
        b.notiz,
      ].map(sanitizeCsvCell);
    });

  const csvContent =
    '\uFEFF' + [headers.map(sanitizeCsvCell).join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
  const today = new Date().toISOString().slice(0, 10);
  downloadBlob(csvContent, `Werkstatt_Belege_${today}.csv`, 'text/csv;charset=utf-8;');
}

export function downloadEncryptedBackupFile(encryptedJson: string): void {
  const today = new Date().toISOString().slice(0, 10);
  downloadBlob(
    encryptedJson,
    `Werkstatt_Backup_${today}.werkstatt`,
    'application/json;charset=utf-8;'
  );
}
