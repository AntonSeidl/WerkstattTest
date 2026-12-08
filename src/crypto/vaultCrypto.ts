import { normalizeCountryCode } from '../domain/countries';
import type {
  AuftragZahlung,
  BelegAnhang,
  BelegEintrag,
  EncryptedBackupEnvelope,
  WorkshopDatabase,
} from '../types/domain';

export const PBKDF2_ITERATIONS = 310_000;
const VERIFIER_TEXT = 'WERKSTATT_VAULT_VERIFIER_V1';

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateSalt(length = 16): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJson(
  key: CryptoKey,
  value: unknown
): Promise<{ iv: string; ciphertext: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptJson<T>(
  key: CryptoKey,
  ivB64: string,
  ciphertextB64: string
): Promise<T> {
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(ciphertextB64);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  const text = new TextDecoder().decode(decrypted);
  return JSON.parse(text) as T;
}

export async function createVerifier(
  key: CryptoKey
): Promise<{ iv: string; ciphertext: string }> {
  return encryptJson(key, { verifier: VERIFIER_TEXT });
}

export async function verifyKey(
  key: CryptoKey,
  verifierIv: string,
  verifierCiphertext: string
): Promise<boolean> {
  try {
    const result = await decryptJson<{ verifier?: string }>(
      key,
      verifierIv,
      verifierCiphertext
    );
    return result?.verifier === VERIFIER_TEXT;
  } catch {
    return false;
  }
}

function sanitizeAnhang(raw: unknown): BelegAnhang | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const a = raw as Partial<BelegAnhang>;
  if (
    typeof a.name !== 'string' ||
    typeof a.mimeType !== 'string' ||
    typeof a.dataUrl !== 'string' ||
    !a.dataUrl.startsWith('data:')
  ) {
    return undefined;
  }
  return {
    name: a.name,
    mimeType: a.mimeType,
    sizeBytes:
      typeof a.sizeBytes === 'number' && Number.isFinite(a.sizeBytes) && a.sizeBytes >= 0
        ? a.sizeBytes
        : a.dataUrl.length,
    dataUrl: a.dataUrl,
    hochgeladenAm:
      typeof a.hochgeladenAm === 'string' && a.hochgeladenAm
        ? a.hochgeladenAm
        : new Date().toISOString(),
  };
}

export function normalizeWorkshopDatabase(db: WorkshopDatabase): WorkshopDatabase {
  const materialien = db.materialien.map((m) => ({
    ...m,
    einkaufspreisProEinheit:
      typeof m.einkaufspreisProEinheit === 'number' &&
      Number.isFinite(m.einkaufspreisProEinheit) &&
      m.einkaufspreisProEinheit >= 0
        ? m.einkaufspreisProEinheit
        : 0,
  }));

  const werkstuecke = db.werkstuecke.map((w) => ({
    ...w,
    basispreis:
      typeof w.basispreis === 'number' &&
      Number.isFinite(w.basispreis) &&
      w.basispreis >= 0
        ? w.basispreis
        : undefined,
    basispreisJahr:
      typeof w.basispreisJahr === 'number' &&
      Number.isInteger(w.basispreisJahr) &&
      w.basispreisJahr >= 1900 &&
      w.basispreisJahr <= 2200
        ? w.basispreisJahr
        : undefined,
  }));

  const auftraege = db.auftraege.map((a) => ({
    ...a,
    pausen: Array.isArray(a.pausen) ? a.pausen : [],
    land: normalizeCountryCode(a.land),
    zahlungen: Array.isArray(a.zahlungen)
      ? a.zahlungen
          .filter(
            (z): z is AuftragZahlung =>
              Boolean(z) &&
              typeof z.id === 'string' &&
              typeof z.datum === 'string' &&
              z.datum.length > 0 &&
              typeof z.betrag === 'number' &&
              Number.isFinite(z.betrag) &&
              z.betrag > 0
          )
          .map((z) => ({
            id: z.id,
            datum: z.datum,
            betrag: z.betrag,
            art:
              z.art === 'anzahlung' ||
              z.art === 'teilzahlung' ||
              z.art === 'schlusszahlung'
                ? z.art
                : 'schlusszahlung',
            notiz: typeof z.notiz === 'string' && z.notiz.trim() ? z.notiz.trim() : undefined,
          }))
      : [],
    auftragspreis:
      typeof a.auftragspreis === 'number' &&
      Number.isFinite(a.auftragspreis) &&
      a.auftragspreis >= 0
        ? a.auftragspreis
        : undefined,
    materialOverride: Array.isArray(a.materialOverride)
      ? a.materialOverride
          .filter(
            (item) =>
              item &&
              typeof item.materialId === 'string' &&
              item.materialId.length > 0 &&
              typeof item.menge === 'number' &&
              Number.isFinite(item.menge) &&
              item.menge > 0
          )
          .map((item) => ({
            materialId: item.materialId,
            menge: item.menge,
          }))
      : undefined,
  }));

  const lagerbewegungen = db.lagerbewegungen.map((mov) => ({
    ...mov,
    belegDatum:
      typeof mov.belegDatum === 'string' && mov.belegDatum.trim()
        ? mov.belegDatum.trim()
        : undefined,
    belegAnhang: sanitizeAnhang(mov.belegAnhang),
  }));

  const belege: BelegEintrag[] = Array.isArray(db.belege)
    ? db.belege
        .filter(
          (b): b is BelegEintrag =>
            Boolean(b) &&
            typeof b.id === 'string' &&
            (b.typ === 'ausgabe' || b.typ === 'einnahme') &&
            typeof b.datum === 'string' &&
            b.datum.length > 0 &&
            typeof b.betrag === 'number' &&
            Number.isFinite(b.betrag) &&
            b.betrag >= 0
        )
        .map((b) => ({
          ...b,
          land: normalizeCountryCode(b.land),
          bezeichnung: typeof b.bezeichnung === 'string' ? b.bezeichnung : '',
          notiz: typeof b.notiz === 'string' ? b.notiz : '',
          anhang: sanitizeAnhang(b.anhang),
        }))
    : [];

  const rawLimits = db.settings?.kleinunternehmerLimits;
  const kleinunternehmerLimits: Record<string, number> = {};
  if (rawLimits && typeof rawLimits === 'object') {
    for (const [key, val] of Object.entries(rawLimits)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        kleinunternehmerLimits[normalizeCountryCode(key)] = val;
      }
    }
  }

  const settings = {
    ...db.settings,
    woechentlicheArbeitsstunden:
      typeof db.settings?.woechentlicheArbeitsstunden === 'number' &&
      Number.isFinite(db.settings.woechentlicheArbeitsstunden) &&
      db.settings.woechentlicheArbeitsstunden > 0
        ? db.settings.woechentlicheArbeitsstunden
        : 40,
    kleinunternehmerLimits,
  };

  return {
    ...db,
    schemaVersion: 2,
    materialien,
    werkstuecke,
    auftraege,
    lagerbewegungen,
    belege,
    settings,
  };
}

export function validateWorkshopDatabase(obj: unknown): obj is WorkshopDatabase {
  if (!obj || typeof obj !== 'object') return false;
  const db = obj as Partial<WorkshopDatabase>;
  return (
    typeof db.schemaVersion === 'number' &&
    Array.isArray(db.materialien) &&
    Array.isArray(db.werkstuecke) &&
    Array.isArray(db.stuecklisten) &&
    Array.isArray(db.kunden) &&
    Array.isArray(db.auftraege) &&
    Array.isArray(db.lagerbewegungen) &&
    typeof db.settings === 'object' &&
    db.settings !== null
  );
}

export async function createEncryptedBackupEnvelope(
  data: WorkshopDatabase,
  backupPassword: string
): Promise<string> {
  const salt = generateSalt(16);
  const key = await deriveAesKey(backupPassword, salt, PBKDF2_ITERATIONS);
  const { iv, ciphertext } = await encryptJson(key, data);

  const envelope: EncryptedBackupEnvelope = {
    app: 'werkstatt-planer',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv,
    ciphertext,
  };

  return JSON.stringify(envelope, null, 2);
}

export async function decryptBackupEnvelope(
  rawText: string,
  backupPassword: string
): Promise<{ exportedAt: string; database: WorkshopDatabase }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Die ausgewählte Datei ist kein gültiges Sicherungsformat.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Ungültige Sicherungsdatei.');
  }

  const env = parsed as Partial<EncryptedBackupEnvelope>;
  if (
    env.app !== 'werkstatt-planer' ||
    env.formatVersion !== 1 ||
    typeof env.salt !== 'string' ||
    typeof env.iv !== 'string' ||
    typeof env.ciphertext !== 'string'
  ) {
    throw new Error('Diese Datei stammt nicht aus Werkstatt-Planer oder ist beschädigt.');
  }

  try {
    const salt = base64ToBytes(env.salt);
    const iterations =
      typeof env.iterations === 'number' && env.iterations >= 100_000
        ? env.iterations
        : PBKDF2_ITERATIONS;
    const key = await deriveAesKey(backupPassword, salt, iterations);
    const database = await decryptJson<unknown>(key, env.iv, env.ciphertext);

    if (!validateWorkshopDatabase(database)) {
      throw new Error('Die entschlüsselten Daten sind unvollständig.');
    }

    return {
      exportedAt: env.exportedAt || new Date().toISOString(),
      database: normalizeWorkshopDatabase(database),
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('unvollständig')) {
      throw err;
    }
    throw new Error('Sicherung konnte nicht entschlüsselt werden. Bitte Passwort/PIN prüfen.');
  }
}
