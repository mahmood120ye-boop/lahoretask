import { LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';
import { compressImageFileToBase64Jpeg } from '../utils/imageCompression';

export type WorkerPhotoKind = 'front' | 'back' | 'selfie';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const ALLOWED_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'jfif',
  'png',
  'webp',
  'heic',
  'heif',
]);

const MAX_PHOTO_FILE_BYTES = 10 * 1024 * 1024; // 10 MB before browser compression
const MAX_WORKER_BASE64_BYTES = 120 * 1024; // Keep 3 KYC photos (~360 KB total) safely under 1 MiB Firestore doc limit

function getExtensionFromName(name: string): string {
  const parts = name.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function getKindLabel(kind: WorkerPhotoKind): string {
  if (kind === 'front') return 'CNIC Front';
  if (kind === 'back') return 'CNIC Back';
  return 'Selfie Photo';
}

function resolveMimeAndExt(file: File): { mime: string; ext: string } | null {
  const rawMime = (file.type || '').toLowerCase().trim();
  const nameExt = getExtensionFromName(file.name || '');

  if (ALLOWED_IMAGE_TYPES.has(rawMime) || rawMime.startsWith('image/')) {
    if (rawMime === 'image/png') return { mime: 'image/png', ext: 'png' };
    if (rawMime === 'image/webp') return { mime: 'image/webp', ext: 'webp' };
    return { mime: rawMime || 'image/jpeg', ext: nameExt || 'jpg' };
  }

  // Mobile browsers or camera captures sometimes leave file.type empty
  if (ALLOWED_EXTENSIONS.has(nameExt)) {
    if (nameExt === 'png') return { mime: 'image/png', ext: 'png' };
    if (nameExt === 'webp') return { mime: 'image/webp', ext: 'webp' };
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  if (!rawMime && file.size > 0) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  return null;
}

export function validateCnicImageFile(
  file: File,
  label: string,
  lang: LanguageMode = getStoredLanguage()
): string | null {
  const isUr = lang === 'ur';
  if (file.size <= 0) {
    return isUr
      ? `${label}: Tasveer khali hai, dobara saaf tasveer chunein.`
      : `${label}: File is empty. Please pick a clear photo.`;
  }
  if (file.size > MAX_PHOTO_FILE_BYTES) {
    return isUr
      ? `File bari hai: ${label} 10 MB se choti honi chahiye.`
      : `File too large: ${label} must be smaller than 10 MB.`;
  }
  const resolved = resolveMimeAndExt(file);
  if (!resolved) {
    return isUr
      ? `Ghalat format: ${label} sirf JPG, PNG ya WEBP honi chahiye.`
      : `Invalid format: ${label} must be JPG, PNG, or WEBP.`;
  }
  return null;
}

/**
 * Compresses a worker KYC photo in the browser (max 800px JPEG) and returns
 * a base64 data URL for storing directly in Firestore (no Firebase Storage).
 */
export async function uploadWorkerPhoto(
  _uid: string,
  kind: WorkerPhotoKind,
  file: File
): Promise<string> {
  const label = getKindLabel(kind);
  const validationError = validateCnicImageFile(file, label);
  if (validationError) {
    throw new Error(validationError);
  }

  try {
    const compressed = await compressImageFileToBase64Jpeg(file, {
      maxDimension: 800,
      maxBytes: MAX_WORKER_BASE64_BYTES,
      initialQuality: 0.7,
    });
    return compressed.dataUrl;
  } catch (err: unknown) {
    throw new Error(
      err instanceof Error ? err.message : `Unable to compress ${label}. Please try another photo.`
    );
  }
}

export async function uploadWorkerCnicImages(
  uid: string,
  frontFile: File | null,
  backFile: File | null,
  selfieFile: File | null = null
): Promise<{ cnicFrontUrl?: string; cnicBackUrl?: string; selfieUrl?: string }> {
  const [cnicFrontUrl, cnicBackUrl, selfieUrl] = await Promise.all([
    frontFile ? uploadWorkerPhoto(uid, 'front', frontFile) : Promise.resolve(undefined),
    backFile ? uploadWorkerPhoto(uid, 'back', backFile) : Promise.resolve(undefined),
    selfieFile ? uploadWorkerPhoto(uid, 'selfie', selfieFile) : Promise.resolve(undefined),
  ]);

  return {
    cnicFrontUrl,
    cnicBackUrl,
    selfieUrl,
  };
}
