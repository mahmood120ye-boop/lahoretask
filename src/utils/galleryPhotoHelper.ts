export const GALLERY_UNSUPPORTED_FORMAT_MSG =
  'Ye photo format support nahi hota, doosri photo (JPG/PNG) try karein.';
export const GALLERY_UPLOAD_TIMEOUT_MSG =
  'Photo upload nahi ho saki, doosri photo try karein.';

const MAX_GALLERY_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_GALLERY_DIMENSION = 1280;
const INITIAL_GALLERY_QUALITY = 0.7;
const MAX_FIRESTORE_BASE64_BYTES = 120 * 1024; // Keep 3 KYC photos safely inside Firestore 1 MiB doc & 220 KB field limit

const SUPPORTED_GALLERY_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

const SUPPORTED_GALLERY_EXTS = new Set([
  'jpg',
  'jpeg',
  'jfif',
  'png',
  'webp',
  'gif',
  'bmp',
]);

const UNSUPPORTED_HEIC_EXTS = new Set(['heic', 'heif', 'avif', 'tiff', 'tif', 'svg']);

export interface GalleryFormatCheck {
  supported: boolean;
  isHeicOrUnsupported: boolean;
  detectedMime: string | null;
  reason?: string;
}

export interface GalleryCompressedPhoto {
  dataUrl: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  sizeBytes: number;
  sizeKB: number;
  previewType: 'data-url';
}

function getFileExt(name: string): string {
  const parts = (name || '').toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function detectMimeFromHeader(bytes: Uint8Array): { mime: string | null; isHeic: boolean } {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', isHeic: false };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', isHeic: false };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', isHeic: false };
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46
  ) {
    return { mime: 'image/gif', isHeic: false };
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { mime: 'image/bmp', isHeic: false };
  }
  // ISO Base Media File Format (HEIC/HEIF/AVIF)
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (
      brand.startsWith('hei') ||
      brand.startsWith('hev') ||
      brand === 'mif1' ||
      brand === 'msf1' ||
      brand === 'avif' ||
      brand === 'avis'
    ) {
      return { mime: brand.startsWith('avi') ? 'image/avif' : 'image/heic', isHeic: true };
    }
  }
  return { mime: null, isHeic: false };
}

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

export function withHardTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`TIMEOUT:${label}`));
    }, timeoutMs);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Inspects a gallery File BEFORE compression so HEIC/HEIF/non-image files fail immediately
 * with a clear Roman Urdu error instead of spinning or pulling the 1.3 MB heic2any decoder.
 */
export async function checkGalleryFileFormat(file: File): Promise<GalleryFormatCheck> {
  if (!file || file.size <= 0) {
    return {
      supported: false,
      isHeicOrUnsupported: false,
      detectedMime: null,
      reason: 'File khali hai. Dobara saaf photo (JPG/PNG) chunein.',
    };
  }
  if (file.size > MAX_GALLERY_INPUT_BYTES) {
    return {
      supported: false,
      isHeicOrUnsupported: false,
      detectedMime: file.type || null,
      reason: 'Photo 10 MB se bari hai. Choti JPG/PNG photo chunein.',
    };
  }

  const rawMime = (file.type || '').toLowerCase().trim();
  const ext = getFileExt(file.name);

  if (
    rawMime.includes('heic') ||
    rawMime.includes('heif') ||
    rawMime.includes('avif') ||
    rawMime.includes('tiff') ||
    rawMime === 'image/svg+xml' ||
    UNSUPPORTED_HEIC_EXTS.has(ext)
  ) {
    return {
      supported: false,
      isHeicOrUnsupported: true,
      detectedMime: rawMime || `ext:${ext}`,
      reason: GALLERY_UNSUPPORTED_FORMAT_MSG,
    };
  }

  // Read only the first 16 bytes (instant, safe even for large gallery images)
  let headerMime: string | null = null;
  let isHeicByBytes = false;
  try {
    const headerBuf = await withHardTimeout(
      file.slice(0, 16).arrayBuffer(),
      4000,
      'header-read'
    );
    const detected = detectMimeFromHeader(new Uint8Array(headerBuf));
    headerMime = detected.mime;
    isHeicByBytes = detected.isHeic;
  } catch (err) {
    console.warn('[DEBUG][GalleryUpload] header magic-byte read skipped:', err);
  }

  if (isHeicByBytes) {
    return {
      supported: false,
      isHeicOrUnsupported: true,
      detectedMime: headerMime,
      reason: GALLERY_UNSUPPORTED_FORMAT_MSG,
    };
  }

  if (headerMime && SUPPORTED_GALLERY_MIMES.has(headerMime)) {
    return { supported: true, isHeicOrUnsupported: false, detectedMime: headerMime };
  }

  if (rawMime && SUPPORTED_GALLERY_MIMES.has(rawMime)) {
    return { supported: true, isHeicOrUnsupported: false, detectedMime: rawMime };
  }

  if (!rawMime && SUPPORTED_GALLERY_EXTS.has(ext)) {
    return { supported: true, isHeicOrUnsupported: false, detectedMime: `ext:${ext}` };
  }

  // Non-image MIME (e.g., application/pdf, video/mp4, text/plain) or unrecognized bytes
  return {
    supported: false,
    isHeicOrUnsupported: true,
    detectedMime: headerMime || rawMime || (ext ? `ext:${ext}` : 'unknown'),
    reason: GALLERY_UNSUPPORTED_FORMAT_MSG,
  };
}

function loadImageWithHandlers(src: string, timeoutMs = 10000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('TIMEOUT:img-onload'));
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w > 0 && h > 0) {
        resolve(img);
      } else {
        reject(new Error('UNSUPPORTED_FORMAT'));
      }
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      reject(new Error('UNSUPPORTED_FORMAT'));
    };
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        reader.abort();
      } catch {
        // ignore
      }
      reject(new Error('TIMEOUT:file-reader'));
    }, 10000);

    reader.onload = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('UNSUPPORTED_FORMAT'));
      }
    };
    reader.onerror = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      reject(reader.error || new Error('UNSUPPORTED_FORMAT'));
    };
    reader.onabort = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      reject(new Error('TIMEOUT:file-reader-abort'));
    };
    reader.readAsDataURL(file);
  });
}

async function decodeGalleryImage(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  const errors: unknown[] = [];

  // 1) Fast native createImageBitmap (handles EXIF orientation without huge base64 strings)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await withHardTimeout(
        createImageBitmap(file, { imageOrientation: 'from-image' }),
        8000,
        'createImageBitmap-exif'
      );
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      }
      bitmap.close();
    } catch (err) {
      errors.push(err);
    }

    try {
      const bitmap = await withHardTimeout(createImageBitmap(file), 8000, 'createImageBitmap');
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      }
      bitmap.close();
    } catch (err) {
      errors.push(err);
    }
  }

  // 2) Object URL + HTMLImageElement (revoked only inside cleanup() after canvas draw)
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageWithHandlers(objectUrl, 8000);
      return {
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {
            // ignore
          }
        },
      };
    } catch (err) {
      errors.push(err);
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  }

  // 3) FileReader data URL + HTMLImageElement (legacy WebView fallback, explicit onload/onerror)
  try {
    const dataUrl = await readFileAsDataUrl(file);
    const img = await loadImageWithHandlers(dataUrl, 8000);
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => undefined,
    };
  } catch (err) {
    errors.push(err);
  }

  console.error('[DEBUG][GalleryUpload] All gallery decode attempts failed:', {
    name: file.name,
    type: file.type,
    size: file.size,
    errors,
  });
  throw new Error('UNSUPPORTED_FORMAT');
}

/**
 * Compresses a gallery JPG/PNG/WebP/GIF/BMP file via canvas:
 * starts at max 1280px, JPEG quality 0.7, then steps down only if needed
 * so the resulting base64 JPEG stays safely under Firestore's 220 KB field limit.
 */
export async function compressGalleryPhoto(file: File): Promise<GalleryCompressedPhoto> {
  const decoded = await decodeGalleryImage(file);
  try {
    const srcW = Math.max(1, decoded.width);
    const srcH = Math.max(1, decoded.height);

    const dimensionSteps = [MAX_GALLERY_DIMENSION, 1024, 800, 640, 512, 420, 320, 240];
    const qualitySteps = [INITIAL_GALLERY_QUALITY, 0.6, 0.5, 0.42, 0.34, 0.26, 0.18];

    let lastCandidate: GalleryCompressedPhoto | null = null;

    for (const dim of dimensionSteps) {
      const scale = Math.min(1, dim / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context unavailable');
      }
      // White background prevents transparent PNGs from turning black in JPEG
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(decoded.source, 0, 0, w, h);

      const qList = dim === MAX_GALLERY_DIMENSION ? qualitySteps : [0.58, 0.46, 0.36, 0.26, 0.18];
      for (const q of qList) {
        let dataUrl = '';
        try {
          dataUrl = canvas.toDataURL('image/jpeg', q);
        } catch (toUrlErr) {
          console.error('[DEBUG][GalleryUpload] canvas.toDataURL failed:', toUrlErr);
          continue;
        }
        if (!dataUrl || !dataUrl.startsWith('data:image/jpeg;base64,')) continue;

        const sizeBytes = getUtf8ByteLength(dataUrl);
        const candidate: GalleryCompressedPhoto = {
          dataUrl,
          mimeType: 'image/jpeg',
          width: w,
          height: h,
          sizeBytes,
          sizeKB: Math.round((sizeBytes * 10) / 1024) / 10,
          previewType: 'data-url',
        };
        lastCandidate = candidate;
        if (sizeBytes <= MAX_FIRESTORE_BASE64_BYTES) {
          return candidate;
        }
      }
    }

    if (lastCandidate && lastCandidate.sizeBytes <= 200 * 1024) {
      return lastCandidate;
    }

    throw new Error('Photo compress nahi ho saki (size limit). Choti JPG/PNG photo try karein.');
  } finally {
    decoded.cleanup();
  }
}
