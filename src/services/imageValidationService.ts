import type * as FaceApiType from '@vladmandic/face-api';
import { LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';

export function getSelfieNoFaceError(lang: LanguageMode = getStoredLanguage()): string {
  return lang === 'ur'
    ? 'Chehra wazeh nahi hai, barah-e-karam saaf selfie lagayein'
    : 'No face detected. Please upload a clear selfie.';
}

export function getCnicAspectRatioWarning(lang: LanguageMode = getStoredLanguage()): string {
  return lang === 'ur'
    ? 'CNIC tasveer chaukoor ya khari lag rahi hai. Barah-e-karam seedhi (landscape) aur saaf tasveer lagayein.'
    : 'CNIC photo looks square or vertical. Please upload a horizontal (landscape) photo so the card is clearly readable.';
}

export const SELFIE_NO_FACE_ERROR = 'No face detected. Please upload a clear selfie.';
export const CNIC_ASPECT_RATIO_WARNING =
  'CNIC photo looks square or vertical. Please upload a horizontal (landscape) photo so the card is clearly readable.';

const LOCAL_MODEL_URI = '/models';
const FALLBACK_CDN_MODEL_URI =
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model';

let faceApiModulePromise: Promise<typeof FaceApiType> | null = null;
let modelLoadPromise: Promise<void> | null = null;

async function getFaceApi(): Promise<typeof FaceApiType> {
  if (!faceApiModulePromise) {
    faceApiModulePromise = import('@vladmandic/face-api');
  }
  return faceApiModulePromise;
}

export async function preloadFaceDetectionModel(): Promise<void> {
  if (modelLoadPromise) return modelLoadPromise;

  modelLoadPromise = (async () => {
    const faceapi = await getFaceApi();
    if (faceapi.nets.tinyFaceDetector.isLoaded) return;

    try {
      await faceapi.nets.tinyFaceDetector.loadFromUri(LOCAL_MODEL_URI);
    } catch {
      await faceapi.nets.tinyFaceDetector.loadFromUri(FALLBACK_CDN_MODEL_URI);
    }
  })().catch((err) => {
    modelLoadPromise = null;
    throw err;
  });

  return modelLoadPromise;
}

function loadImageElement(file: File): Promise<{ img: HTMLImageElement; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };

    img.onload = () => {
      resolve({ img, cleanup });
    };
    img.onerror = () => {
      cleanup();
      reject(new Error('Could not read image file.'));
    };
    img.src = objectUrl;
  });
}

export async function checkCnicAspectRatio(
  file: File,
  lang: LanguageMode = getStoredLanguage()
): Promise<{ width: number; height: number; warning?: string }> {
  try {
    const { img, cleanup } = await loadImageElement(file);
    try {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        return { width: 0, height: 0 };
      }

      const ratio = width / height;
      // Standard NADRA CNIC is ~1.586:1 (landscape). Anything vertical or nearly square (< 1.25) triggers a soft warning.
      if (ratio < 1.25) {
        return { width, height, warning: getCnicAspectRatioWarning(lang) };
      }
      return { width, height };
    } finally {
      cleanup();
    }
  } catch {
    // If browser cannot decode HEIC preview dimensions locally, do not block upload
    return { width: 0, height: 0 };
  }
}

export async function validateSelfieHasFace(
  file: File,
  lang: LanguageMode = getStoredLanguage()
): Promise<{ valid: boolean; error?: string }> {
  try {
    const [faceapi, loaded] = await Promise.all([
      getFaceApi(),
      loadImageElement(file),
      preloadFaceDetectionModel(),
    ]);

    const { img, cleanup } = loaded;
    try {
      const srcWidth = img.naturalWidth || img.width;
      const srcHeight = img.naturalHeight || img.height;
      if (!srcWidth || !srcHeight) {
        return { valid: false, error: getSelfieNoFaceError(lang) };
      }

      // Draw onto a bounded canvas so large phone camera photos run quickly and consistently
      const maxDim = 640;
      const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(srcWidth * scale));
      canvas.height = Math.max(1, Math.round(srcHeight * scale));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { valid: false, error: getSelfieNoFaceError(lang) };
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const detections = await faceapi.detectAllFaces(
        canvas,
        new faceapi.TinyFaceDetectorOptions({
          inputSize: 416,
          scoreThreshold: 0.45,
        })
      );

      const clearFace = detections.some((det) => {
        const { box, score } = det;
        if (score < 0.48) return false;
        const widthRatio = box.width / canvas.width;
        const heightRatio = box.height / canvas.height;
        // Require a clearly visible face (not a tiny background smudge or sliver)
        return widthRatio >= 0.1 && heightRatio >= 0.1;
      });

      if (!clearFace) {
        return { valid: false, error: getSelfieNoFaceError(lang) };
      }

      return { valid: true };
    } finally {
      cleanup();
    }
  } catch {
    return { valid: false, error: getSelfieNoFaceError(lang) };
  }
}
