import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, firebaseProjectId, storage } from '../firebase';
import { LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';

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

const MAX_PHOTO_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per photo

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
      ? `File bari hai: ${label} 5 MB se choti honi chahiye.`
      : `File too large: ${label} must be smaller than 5 MB.`;
  }
  const resolved = resolveMimeAndExt(file);
  if (!resolved) {
    return isUr
      ? `Ghalat format: ${label} sirf JPG, PNG ya WEBP honi chahiye.`
      : `Invalid format: ${label} must be JPG, PNG, or WEBP.`;
  }
  return null;
}

export async function uploadWorkerPhoto(
  uid: string,
  kind: WorkerPhotoKind,
  file: File
): Promise<string> {
  const label = getKindLabel(kind);
  const validationError = validateCnicImageFile(file, label);
  if (validationError) {
    throw new Error(validationError);
  }

  const resolved = resolveMimeAndExt(file) || { mime: 'image/jpeg', ext: 'jpg' };
  const timestamp = Date.now();
  // Use the exact same worker-cnic/{uid}/ path pattern for CNIC Front, CNIC Back, and Selfie
  const primaryPath = `worker-cnic/${uid}/${kind}-${timestamp}.${resolved.ext}`;

  const uploadToPath = async (filePath: string): Promise<string> => {
    const storageRef = ref(storage, filePath);
    console.log(`[LahoreTask Storage] Uploading ${kind} photo:`, {
      kind,
      filePath,
      bucket: storage.app.options.storageBucket,
      uid,
      authUid: auth.currentUser?.uid || null,
      contentType: resolved.mime,
      size: file.size,
    });

    const snapshot = await uploadBytes(storageRef, file, {
      contentType: resolved.mime,
      customMetadata: {
        uploadedBy: uid,
        side: kind,
      },
    });
    const downloadUrl = await getDownloadURL(snapshot.ref);
    console.log(`[LahoreTask Storage] ${kind} upload succeeded:`, { filePath, downloadUrl });
    return downloadUrl;
  };

  try {
    return await uploadToPath(primaryPath);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    console.error(`[LahoreTask Storage] ${kind} upload failed:`, {
      kind,
      filePath: primaryPath,
      code,
      err,
    });

    // If Storage rules allow worker-selfie/{uid}/ separately from worker-cnic/{uid}/, retry there
    if (kind === 'selfie' && code === 'storage/unauthorized') {
      const fallbackPath = `worker-selfie/${uid}/selfie-${timestamp}.${resolved.ext}`;
      try {
        return await uploadToPath(fallbackPath);
      } catch (fallbackErr: unknown) {
        const fbCode = (fallbackErr as { code?: string })?.code || '';
        console.error('[LahoreTask Storage] selfie fallback upload failed:', {
          filePath: fallbackPath,
          code: fbCode,
          err: fallbackErr,
        });
        if (fbCode === 'storage/unauthorized') {
          throw new Error(
            `${label} upload blocked by Firebase Storage rules (${firebaseProjectId}) at "${primaryPath}" and "${fallbackPath}". Deploy storage.rules and try again.`
          );
        }
        throw new Error(
          fallbackErr instanceof Error
            ? fallbackErr.message
            : `Unable to upload ${label}. Please try again.`
        );
      }
    }

    if (code === 'storage/unauthorized') {
      throw new Error(
        `${label} upload blocked by Firebase Storage rules (${firebaseProjectId}) at path "${primaryPath}". Check storage.rules for worker-cnic/{uid}/ and try again.`
      );
    }
    if (code === 'storage/canceled') {
      throw new Error(`${label} upload was cancelled. Please try again.`);
    }
    if (code === 'storage/retry-limit-exceeded') {
      throw new Error(
        `Slow network while uploading ${label}. Please check your internet and try again.`
      );
    }
    throw new Error(
      err instanceof Error ? err.message : `Unable to upload ${label}. Please try again.`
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
