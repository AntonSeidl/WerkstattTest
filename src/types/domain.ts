export type AuftragStatus =
  | 'offen'
  | 'anzahlung_getaetigt'
  | 'in_arbeit'
  | 'abgeschlossen'
  | 'storniert';

export type LagerbewegungGrund =
  | 'einkauf'
  | 'auftrag_abschluss'
  | 'korrektur'
  | 'storno_rueckbuchung';

export type PlanungsModus = 'quartal' | 'dauer';

export const CURRENT_SCHEMA_VERSION = 2;

export interface Material {
  id: string;
  name: string;
  einheit: string;
  aktuellerBestand: number;
  einkaufspreisProEinheit: number; // aktueller Stück-/Einheitspreis in EUR
  /** @deprecated Nur für v1-Migration; wird nicht mehr verwendet */
  mindestbestand?: number;
  notiz: string;
  erstelltAm: string;
  aktualisiertAm: string;
}

export interface Werkstueck {
  id: string;
  bezeichnung: string;
  geschaetzteDauerTage: number;
  startwertArbeitsstunden?: number; // Startwert Arbeitszeit in Stunden bei Neuanlage
  basispreis?: number; // Startpreis bzw. aktueller Ausgangspreis in EUR
  basispreisJahr?: number; // Kalenderjahr des Ausgangspreises (z. B. 2026)
  standardQuartale: number;
  aktiv: boolean;
  notiz: string;
  erstelltAm: string;
}

export interface WerkstueckMaterial {
  id: string;
  werkstueckId: string;
  materialId: string;
  mengeProWerkstueck: number;
}

export interface Kunde {
  id: string;
  name: string;
  kontakt: string;
  adresse: string;
  notiz: string;
  erstelltAm: string;
}

export interface AuftragPause {
  id: string;
  von: string; // YYYY-MM-DD (inklusiv)
  bis?: string; // YYYY-MM-DD (inklusiv; fehlt solange Pause läuft)
  grund?: string; // z. B. "Urlaub"
}

export interface AuftragMaterialPosition {
  materialId: string;
  menge: number;
}

export interface AuftragZahlung {
  id: string;
  datum: string; // YYYY-MM-DD (tatsächlicher Zahlungseingang / Zufluss)
  betrag: number; // EUR > 0
  art: 'anzahlung' | 'teilzahlung' | 'schlusszahlung';
  notiz?: string;
}

export interface BelegAnhang {
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  hochgeladenAm: string;
}

export type BelegTyp = 'ausgabe' | 'einnahme';

export type BelegKategorie =
  | 'material'
  | 'werkzeug'
  | 'werkstatt_miete'
  | 'energie_nebenkosten'
  | 'versand_verpackung'
  | 'beratung_versicherung'
  | 'sonstige_ausgabe'
  | 'auftrag_einnahme'
  | 'sonstige_einnahme';

export interface BelegEintrag {
  id: string;
  typ: BelegTyp;
  datum: string; // YYYY-MM-DD (Rechnungs-/Zahlungsdatum für EÜR)
  betrag: number; // EUR >= 0
  kategorie: BelegKategorie;
  bezeichnung: string; // Lieferant / Beschreibung / Rechnungsempfänger
  belegnummer?: string;
  land: string; // ISO-2 Ländercode (Standard 'DE')
  auftragId?: string;
  notiz: string;
  anhang?: BelegAnhang;
  erstelltAm: string;
  aktualisiertAm: string;
}

export interface Auftrag {
  id: string;
  auftragsnummer: string;
  kundeId: string;
  werkstueckId: string;
  /** Optionale auftragsspezifische Materialliste (überschreibt Werkstück-Standard) */
  materialOverride?: AuftragMaterialPosition[];
  /** Vereinbarter Auftragspreis in EUR (bleibt bei späteren Werkstück-Preisänderungen unverändert) */
  auftragspreis?: number;
  /** ISO-2 Ländercode für die Kleinunternehmerregelung (Standard 'DE') */
  land?: string;
  /** Tatsächliche Zahlungseingänge (Anzahlungen / Schlusszahlungen) für EÜR & Umsatzgrenze */
  zahlungen?: AuftragZahlung[];
  bestelldatum: string; // YYYY-MM-DD
  geplantesQuartal: string; // YYYY-Q1 .. YYYY-Q4
  geplanterStart?: string; // Optional YYYY-MM-DD für zukünftige Zeitplanung
  geplantesEnde?: string; // Optional YYYY-MM-DD für zukünftige Zeitplanung
  arbeitsbeginnDatum?: string; // YYYY-MM-DD (Beginn der Bearbeitung / "In Arbeit")
  abschlussDatum?: string; // YYYY-MM-DD (Tag des Abschlusses)
  pausen?: AuftragPause[]; // Urlaub / Unterbrechungen
  woechentlicheArbeitsstundenOverride?: number; // Optionale Abweichung von Standard-Wochenstunden
  geschaetzteDauerTageOverride?: number;
  status: AuftragStatus;
  materialAbgebucht: boolean;
  abgebuchteMaterialIds?: string[];
  abgebuchteMengen?: Record<string, number>;
  materialkostenSnapshot?: number; // Materialkosten bei Abschluss in EUR
  notiz: string;
  erstelltAm: string;
  aktualisiertAm: string;
}

export interface Lagerbewegung {
  id: string;
  materialId: string;
  delta: number;
  grund: LagerbewegungGrund;
  gesamtpreis?: number; // Gesamtpreis eines Wareneingangs in EUR
  stueckpreis?: number; // Berechneter Stückpreis aus dem Einkauf in EUR
  belegDatum?: string; // Optionales Rechnungs-/Zahlungsdatum (YYYY-MM-DD) für EÜR
  belegAnhang?: BelegAnhang; // Optionaler lokal gespeicherter Rechnungsscan/PDF
  referenzAuftragId?: string;
  zeitstempel: string;
  notiz: string;
}

export interface VaultSettings {
  autoLockMinutes: number;
  planungsModus: PlanungsModus;
  woechentlicheArbeitsstunden: number; // Standard-Wochenarbeitszeit in Stunden
  /** Individuelle Kleinunternehmer-Umsatzgrenzen je ISO-2 Land in EUR */
  kleinunternehmerLimits?: Record<string, number>;
}

export interface WorkshopDatabase {
  schemaVersion: number;
  materialien: Material[];
  werkstuecke: Werkstueck[];
  stuecklisten: WerkstueckMaterial[];
  kunden: Kunde[];
  auftraege: Auftrag[];
  lagerbewegungen: Lagerbewegung[];
  belege?: BelegEintrag[];
  settings: VaultSettings;
}

export interface EncryptedBackupEnvelope {
  app: 'werkstatt-planer';
  formatVersion: number;
  exportedAt: string;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}
