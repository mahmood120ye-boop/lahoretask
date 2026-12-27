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

function loadImageElement(src: string, timeoutMs = 15000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Image decode timed out.'));
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      if ((img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
        resolve(img);
      } else {
        reject(new Error('Decoded image has zero dimensions.'));
      }
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      reject(new Error('Browser could not decode this image file.'));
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

async function decodeFileForCanvas(file: File): Promise<DecodedSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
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
    } catch {
      // Fallback below for HEIC / older mobile WebViews
    }
  }

  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objectUrl);
      return {
        source: img,
        width: img.naturalWidth || img.width || 1,
        height: img.naturalHeight || img.height || 1,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      };
    } catch {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
  const img = await loadImageElement(dataUrl);
  return {
    source: img,
    width: img.naturalWidth || img.width || 1,
    height: img.naturalHeight || img.height || 1,
    cleanup: () => undefined,
  };
}

/**
 * Compresses an image file in the browser to a max 800px JPEG base64 data URL
 * suitable for storing directly inside Firestore (no Firebase Storage required).
 */
export async function compressImageFileToBase64Jpeg(
  file: File,
  options: CompressImageOptions = {}
): Promise<CompressedBase64Image> {
  if (!file || file.size <= 0) {
    throw new Error('Selected photo is empty. Please choose a valid image.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Selected photo is too large (max 15 MB before compression).');
  }

  const maxDimension = Math.max(64, Math.min(800, options.maxDimension ?? 800));
  const maxBytes = options.maxBytes ?? 120 * 1024;
  const initialQuality = options.initialQuality ?? 0.72;

  const decoded = await decodeFileForCanvas(file);
  try {
    const safeW = Math.max(1, decoded.width);
    const safeH = Math.max(1, decoded.height);

    const dimensionSteps = Array.from(
      new Set(
        [maxDimension, 640, 512, 420, 320, 240].filter((d) => d <= maxDimension)
      )
    );
    const qualitySteps = [initialQuality, 0.6, 0.5, 0.42, 0.34, 0.26, 0.2];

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
        throw new Error('Could not initialize browser canvas for image compression.');
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(decoded.source, 0, 0, w, h);

      const qualitiesForStep = dim === maxDimension ? qualitySteps : [0.55, 0.42, 0.32, 0.22];
      for (const q of qualitiesForStep) {
        const dataUrl = canvas.toDataURL('image/jpeg', q);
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
      getUtf8ByteLength(lastCandidate.dataUrl) <= Math.min(maxBytes * 1.4, 180 * 1024)
    ) {
      return lastCandidate;
    }

    throw new Error(
      `Photo could not be compressed small enough for Firestore (limit ${Math.round(
        maxBytes / 1024
      )} KB). Please pick a simpler or smaller photo.`
    );
  } finally {
    decoded.cleanup();
  }
}
