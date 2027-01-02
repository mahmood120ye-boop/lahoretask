export interface CompressImageOptions {
  /** Maximum width or height in pixels. Defaults to 800. */
  maxDimension?: number;
  /** Target maximum UTF-8 byte size for the resulting base64 data URL. Defaults to 120 KB. */
  maxBytes?: number;
  /** Starting JPEG quality (0.1 - 0.95). Defaults to 0.72. */
  initialQuality?: number;
}

export interface CompressedBase64Image {
  dataUrl: string;
  sizeKB: number;
  width: number;
  height: number;
}

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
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
    return 'image/png';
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
    return 'image/webp';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46
  ) {
    return 'image/gif';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (
      brand === 'heic' ||
      brand === 'heix' ||
      brand === 'hevc' ||
      brand === 'hevx' ||
      brand === 'heim' ||
      brand === 'heis' ||
      brand === 'hevm' ||
      brand === 'hevs'
    ) {
      return 'image/heic';
    }
    if (brand === 'mif1' || brand === 'msf1' || brand === 'heif') {
      return 'image/heif';
    }
  }
  return null;
}

function isHeicLike(file: File, detectedMime: string | null): boolean {
  const mime = (detectedMime || file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    mime.includes('heic') ||
    mime.includes('heif') ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`));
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

function loadImageElement(src: string, timeoutMs = 15000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Image load timed out.'));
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
        reject(new Error('Loaded image has zero dimensions.'));
      }
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      reject(new Error('Browser image loader failed.'));
    };
    img.src = src;
  });
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeBlobForCanvas(blob: Blob, maxTargetDim: number): Promise<DecodedSource> {
  const errors: unknown[] = [];

  if (typeof createImageBitmap === 'function') {
    // Attempt memory-friendly resized decode first for large camera photos (12MP-108MP).
    try {
      const probeBitmap = await withTimeout(
        createImageBitmap(blob, {
          resizeWidth: Math.min(1600, Math.max(800, maxTargetDim * 2)),
          resizeQuality: 'medium',
        }),
        10000,
        'Resized image decode'
      );
      if (probeBitmap.width > 0 && probeBitmap.height > 0) {
        return {
          source: probeBitmap,
          width: probeBitmap.width,
          height: probeBitmap.height,
          cleanup: () => {
            try {
              probeBitmap.close();
            } catch {
              // ignore
            }
          },
        };
      }
      probeBitmap.close();
    } catch (err) {
      errors.push(err);
    }

    // Standard createImageBitmap fallback (some WebViews reject resize options).
    try {
      const bitmap = await withTimeout(createImageBitmap(blob), 10000, 'Image bitmap decode');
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

  // Object URL + HTMLImageElement fallback (do not revoke until cleanup after drawImage).
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await loadImageElement(objectUrl);
      return {
        source: img,
        width: img.naturalWidth || img.width || 1,
        height: img.naturalHeight || img.height || 1,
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

  // FileReader data URL + HTMLImageElement fallback (works across legacy Android WebViews).
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.length > 0) {
          resolve(reader.result);
        } else {
          reject(new Error('FileReader produced empty result.'));
        }
      };
      reader.onerror = () => reject(reader.error || new Error('FileReader failed.'));
      reader.readAsDataURL(blob);
    });
    const img = await loadImageElement(dataUrl);
    return {
      source: img,
      width: img.naturalWidth || img.width || 1,
      height: img.naturalHeight || img.height || 1,
      cleanup: () => undefined,
    };
  } catch (err) {
    errors.push(err);
  }

  console.error('[imageCompression] All native decode paths failed:', {
    type: blob.type,
    size: blob.size,
    errors,
  });
  throw new Error('PHOTO_UNREADABLE');
}

async function convertHeicBlobToJpeg(blob: Blob): Promise<Blob> {
  const mod = await withTimeout(import('heic2any'), 15000, 'HEIC decoder load');
  const heic2anyFn = (mod.default || mod) as (options: {
    blob: Blob;
    toType?: string;
    quality?: number;
  }) => Promise<Blob | Blob[]>;
  const converted = await withTimeout(
    heic2anyFn({
      blob,
      toType: 'image/jpeg',
      quality: 0.85,
    }),
    20000,
    'HEIC conversion'
  );
  const out = Array.isArray(converted) ? converted[0] : converted;
  if (!out || out.size <= 0) {
    throw new Error('HEIC conversion produced empty blob.');
  }
  return out;
}

/**
 * Buffers the picked File into an in-memory Blob immediately so mobile browsers
 * clearing the <input> element or releasing a content:// URI never corrupts the read.
 */
async function snapshotFileToBlob(file: File): Promise<{ blob: Blob; detectedMime: string | null }> {
  let detectedMime: string | null = null;
  try {
    const buffer = await file.arrayBuffer();
    if (!buffer || buffer.byteLength <= 0) {
      return { blob: file, detectedMime: file.type || null };
    }
    const headerBytes = new Uint8Array(buffer.slice(0, 16));
    detectedMime = detectImageMimeFromBytes(headerBytes);
    const resolvedType =
      detectedMime ||
      (file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg');
    return {
      blob: new Blob([buffer], { type: resolvedType }),
      detectedMime,
    };
  } catch (err) {
    console.warn('[imageCompression] arrayBuffer snapshot fallback to raw File:', err);
    return { blob: file, detectedMime: file.type || null };
  }
}

/**
 * Compresses any common phone image (JPG, PNG, WebP, HEIC/HEIF, screenshots, large camera shots)
 * in the browser to a compact JPEG base64 data URL suitable for Firestore storage.
 */
export async function compressImageFileToBase64Jpeg(
  file: File,
  options: CompressImageOptions = {}
): Promise<CompressedBase64Image> {
  if (!file) {
    throw new Error('PHOTO_EMPTY');
  }

  const maxDimension = Math.max(64, Math.min(800, options.maxDimension ?? 800));
  const maxBytes = options.maxBytes ?? 120 * 1024;
  const initialQuality = options.initialQuality ?? 0.72;

  const { blob: initialBlob, detectedMime } = await snapshotFileToBlob(file);
  if (!initialBlob || initialBlob.size <= 0) {
    console.error('[imageCompression] Snapshot blob is empty:', {
      name: file.name,
      type: file.type,
      fileSize: file.size,
    });
    throw new Error('PHOTO_EMPTY');
  }

  let decoded: DecodedSource;
  try {
    decoded = await decodeBlobForCanvas(initialBlob, maxDimension);
  } catch (firstErr) {
    if (isHeicLike(file, detectedMime)) {
      try {
        const convertedJpeg = await convertHeicBlobToJpeg(initialBlob);
        decoded = await decodeBlobForCanvas(convertedJpeg, maxDimension);
      } catch (heicErr) {
        console.error('[imageCompression] HEIC conversion failed:', heicErr);
        throw new Error('PHOTO_UNREADABLE');
      }
    } else if (detectedMime && detectedMime !== initialBlob.type) {
      // Retry with corrected MIME blob if browser ignored magic bytes.
      try {
        const retyped = new Blob([await initialBlob.arrayBuffer()], { type: detectedMime });
        decoded = await decodeBlobForCanvas(retyped, maxDimension);
      } catch {
        // One last attempt via raw File object directly (some WebViews only decode original File).
        try {
          decoded = await decodeBlobForCanvas(file, maxDimension);
        } catch (finalErr) {
          console.error('[imageCompression] Final decode retry failed:', { firstErr, finalErr });
          throw new Error('PHOTO_UNREADABLE');
        }
      }
    } else {
      // Try raw File directly, then HEIC fallback in case container headers were non-standard.
      try {
        decoded = await decodeBlobForCanvas(file, maxDimension);
      } catch (rawErr) {
        try {
          const convertedJpeg = await convertHeicBlobToJpeg(initialBlob);
          decoded = await decodeBlobForCanvas(convertedJpeg, maxDimension);
        } catch (fallbackErr) {
          console.error('[imageCompression] All photo decode attempts failed:', {
            firstErr,
            rawErr,
            fallbackErr,
            fileName: file.name,
            fileType: file.type,
            fileSize: file.size,
            detectedMime,
          });
          throw new Error('PHOTO_UNREADABLE');
        }
      }
    }
  }

  try {
    const safeW = Math.max(1, decoded.width);
    const safeH = Math.max(1, decoded.height);

    const dimensionSteps = Array.from(
      new Set(
        [maxDimension, 640, 512, 420, 320, 240, 180, 128].filter((d) => d <= maxDimension)
      )
    );
    const qualitySteps = [initialQuality, 0.62, 0.52, 0.44, 0.36, 0.28, 0.2, 0.14];

    let lastCandidate: CompressedBase64Image | null = null;

    for (const dim of dimensionSteps) {
      const scale = Math.min(1, dim / Math.max(safeW, safeH));
      const w = Math.max(1, Math.round(safeW * scale));
      const h = Math.max(1, Math.round(safeH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        console.error('[imageCompression] Canvas 2D context unavailable');
        throw new Error('PHOTO_COMPRESS_FAILED');
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(decoded.source, 0, 0, w, h);

      const qualitiesForStep = dim === maxDimension ? qualitySteps : [0.55, 0.42, 0.32, 0.22, 0.15];
      for (const q of qualitiesForStep) {
        let dataUrl = '';
        try {
          dataUrl = canvas.toDataURL('image/jpeg', q);
        } catch (toUrlErr) {
          console.error('[imageCompression] canvas.toDataURL failed:', toUrlErr);
          continue;
        }
        if (!dataUrl || !dataUrl.startsWith('data:image/jpeg;base64,')) continue;
        const bytes = getUtf8ByteLength(dataUrl);
        const candidate: CompressedBase64Image = {
          dataUrl,
          sizeKB: Math.round((bytes * 10) / 1024) / 10,
          width: w,
          height: h,
        };
        lastCandidate = candidate;
        if (bytes <= maxBytes) {
          return candidate;
        }
      }
    }

    if (
      lastCandidate &&
      getUtf8ByteLength(lastCandidate.dataUrl) <= Math.min(maxBytes * 1.6, 200 * 1024)
    ) {
      return lastCandidate;
    }

    console.error('[imageCompression] Could not compress under byte ceiling:', {
      lastSizeKB: lastCandidate?.sizeKB,
      targetMaxKB: Math.round(maxBytes / 1024),
    });
    throw new Error('PHOTO_TOO_LARGE');
  } finally {
    decoded.cleanup();
  }
}
