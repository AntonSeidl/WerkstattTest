import {
  base64ToBytes,
  bytesToBase64,
  createVerifier,
  decryptJson,
  deriveAesKey,
  encryptJson,
  generateSalt,
  normalizeWorkshopDatabase,
  PBKDF2_ITERATIONS,
  validateWorkshopDatabase,
  verifyKey,
} from '../crypto/vaultCrypto';
import type { WorkshopDatabase } from '../types/domain';

const DB_NAME = 'werkstatt_tresor_db';
const DB_VERSION = 1;
const STORE_NAME = 'vault';
const KEY_META = 'meta';
const KEY_PAYLOAD = 'payload';

interface VaultMetaRecord {
  version: number;
  salt: string;
  iterations: number;
  verifierIv: string;
  verifierCiphertext: string;
  createdAt: string;
  updatedAt: string;
}

interface VaultPayloadRecord {
  iv: string;
  ciphertext: string;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(new Error('Lokaler Tresor-Speicher (IndexedDB) konnte nicht geöffnet werden.'));
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(new Error('Fehler beim Lesen aus dem lokalen Tresor.'));
    tx.oncomplete = () => db.close();
  });
}

async function idbPutMany(entries: Array<[string, unknown]>): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const [k, v] of entries) {
      store.put(v, k);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(new Error('Fehler beim verschlüsselten Speichern im lokalen Tresor.'));
    };
  });
}

export async function hasVault(): Promise<boolean> {
  const meta = await idbGet<VaultMetaRecord>(KEY_META);
  const payload = await idbGet<VaultPayloadRecord>(KEY_PAYLOAD);
  return Boolean(meta && payload);
}

export async function createVault(
  passphrase: string,
  initialDatabase: WorkshopDatabase
): Promise<CryptoKey> {
  const salt = generateSalt(16);
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
  const verifier = await createVerifier(key);
  const encryptedPayload = await encryptJson(key, initialDatabase);
  const now = new Date().toISOString();

  const meta: VaultMetaRecord = {
    version: 1,
    salt: bytesToBase64(salt),
    iterations: PBKDF2_ITERATIONS,
    verifierIv: verifier.iv,
    verifierCiphertext: verifier.ciphertext,
    createdAt: now,
    updatedAt: now,
  };

  await idbPutMany([
    [KEY_META, meta],
    [KEY_PAYLOAD, encryptedPayload],
  ]);

  return key;
}

export async function unlockVault(
  passphrase: string
): Promise<{ key: CryptoKey; database: WorkshopDatabase }> {
  const meta = await idbGet<VaultMetaRecord>(KEY_META);
  const payload = await idbGet<VaultPayloadRecord>(KEY_PAYLOAD);

  if (!meta || !payload) {
    throw new Error('Es wurde noch kein lokaler Tresor eingerichtet.');
  }

  const salt = base64ToBytes(meta.salt);
  const key = await deriveAesKey(passphrase, salt, meta.iterations);
  const valid = await verifyKey(key, meta.verifierIv, meta.verifierCiphertext);

  if (!valid) {
    throw new Error('PIN oder Passwort ist nicht korrekt.');
  }

  const database = await decryptJson<unknown>(key, payload.iv, payload.ciphertext);
  if (!validateWorkshopDatabase(database)) {
    throw new Error('Die gespeicherten Tresordaten sind ungültig oder beschädigt.');
  }

  return { key, database: normalizeWorkshopDatabase(database) };
}

let saveQueue: Promise<void> = Promise.resolve();

export function saveVaultPayload(
  key: CryptoKey,
  database: WorkshopDatabase
): Promise<void> {
  const run = async () => {
    const meta = await idbGet<VaultMetaRecord>(KEY_META);
    if (!meta) {
      throw new Error('Tresor-Metadaten fehlen.');
    }
    const encryptedPayload = await encryptJson(key, database);
    const updatedMeta: VaultMetaRecord = {
      ...meta,
      updatedAt: new Date().toISOString(),
    };
    await idbPutMany([
      [KEY_META, updatedMeta],
      [KEY_PAYLOAD, encryptedPayload],
    ]);
  };

  const nextTask = saveQueue.then(run, run);
  saveQueue = nextTask.catch(() => {});
  return nextTask;
}

export async function changeVaultPassphrase(
  currentPassphrase: string,
  newPassphrase: string,
  currentDatabase: WorkshopDatabase
): Promise<CryptoKey> {
  const meta = await idbGet<VaultMetaRecord>(KEY_META);
  if (!meta) {
    throw new Error('Kein Tresor vorhanden.');
  }
  const oldSalt = base64ToBytes(meta.salt);
  const oldKey = await deriveAesKey(currentPassphrase, oldSalt, meta.iterations);
  const isValid = await verifyKey(oldKey, meta.verifierIv, meta.verifierCiphertext);
  if (!isValid) {
    throw new Error('Aktuelle PIN bzw. aktuelles Passwort ist falsch.');
  }

  const newSalt = generateSalt(16);
  const newKey = await deriveAesKey(newPassphrase, newSalt, PBKDF2_ITERATIONS);
  const verifier = await createVerifier(newKey);
  const encryptedPayload = await encryptJson(newKey, currentDatabase);

  const nextMeta: VaultMetaRecord = {
    ...meta,
    salt: bytesToBase64(newSalt),
    iterations: PBKDF2_ITERATIONS,
    verifierIv: verifier.iv,
    verifierCiphertext: verifier.ciphertext,
    updatedAt: new Date().toISOString(),
  };

  await idbPutMany([
    [KEY_META, nextMeta],
    [KEY_PAYLOAD, encryptedPayload],
  ]);

  return newKey;
}

export async function resetVault(): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(new Error('Tresor konnte nicht zurückgesetzt werden.'));
    };
  });
}
