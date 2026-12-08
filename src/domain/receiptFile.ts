import type { BelegAnhang } from '../types/domain';

const MAX_IMAGE_DIMENSION = 1400;
const JPEG_QUALITY = 0.78;
const MAX_PDF_BYTES = 4 * 1024 * 1024; // 4 MB Limit für lokale Tresor-Speicherung

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Datei konnte nicht gelesen werden.'));
      }
    };
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Bild konnte nicht dekodiert werden.'));
    img.src = dataUrl;
  });
}

function estimateBytesFromDataUrl(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const b64 = dataUrl.slice(commaIdx + 1);
  return Math.round((b64.length * 3) / 4);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export async function processReceiptFileLocally(file: File): Promise<BelegAnhang> {
  const now = new Date().toISOString();
  const isImage = file.type.startsWith('image/');
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (!isImage && !isPdf) {
    throw new Error(
      'Bitte ein Foto (JPG, PNG, WebP, HEIC) oder eine PDF-Datei auswählen.'
    );
  }

  if (isPdf) {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error(
        'Die PDF-Datei ist größer als 4 MB. Bitte verkleinern oder als Foto anhängen.'
      );
    }
    const dataUrl = await readFileAsDataUrl(file);
    return {
      name: file.name,
      mimeType: 'application/pdf',
      sizeBytes: file.size,
      dataUrl,
      hochgeladenAm: now,
    };
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  try {
    const img = await loadImage(rawDataUrl);
    const scale = Math.min(
      1,
      MAX_IMAGE_DIMENSION / Math.max(img.width || 1, img.height || 1)
    );
    const targetW = Math.max(1, Math.round((img.width || 1) * scale));
    const targetH = Math.max(1, Math.round((img.height || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        name: file.name,
        mimeType: file.type || 'image/jpeg',
        sizeBytes: file.size,
        dataUrl: rawDataUrl,
        hochgeladenAm: now,
      };
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressedUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const compressedBytes = estimateBytesFromDataUrl(compressedUrl);
    const baseName = file.name.replace(/\.[^.]+$/, '');

    return {
      name: `${baseName}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: compressedBytes,
      dataUrl: compressedUrl,
      hochgeladenAm: now,
    };
  } catch {
    // Fallback wenn Browser das Bildformat nicht im Canvas rendern kann
    if (file.size > MAX_PDF_BYTES) {
      throw new Error('Bilddatei ist zu groß (max. 4 MB).');
    }
    return {
      name: file.name,
      mimeType: file.type || 'image/jpeg',
      sizeBytes: file.size,
      dataUrl: rawDataUrl,
      hochgeladenAm: now,
    };
  }
}

export function downloadReceiptAttachment(anhang: BelegAnhang): void {
  const link = document.createElement('a');
  link.href = anhang.dataUrl;
  link.download = anhang.name || 'beleg';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
