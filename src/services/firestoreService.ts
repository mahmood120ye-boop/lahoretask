import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_AVATAR } from '../data/services';
import {
  auth,
  db,
  firebaseProjectId,
  firestoreDatabaseId,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { isWorkerProfileApproved } from '../types/jobs';
import {
  extractPhoneFromSyntheticEmail,
  getAuthenticatedCustomerPhone,
  isSyntheticTestEmail,
  normalizePkPhoneToE164,
} from '../utils/authSession';
import {
  getMatchingWorkerUids,
  getPkPhoneVariants,
  isTestPartnerContext,
} from '../utils/workerMatching';
import {
  jobSkillForCategory,
  partnerHasSkill,
  SPECIALTY_MAX_LENGTH,
} from '../utils/skills';
import {
  ActiveWorkerOption,
  BookedSlotRecord,
  BookingRecord,
  BookingStatus,
  CategoryId,
  PaymentMethod,
  PaymentStatus,
  UserProfile,
  WorkerAssignmentStatus,
  WorkerProfile,
  WorkerProgress,
  WorkerVerificationStatus,
} from '../types';

export const OWNER_ADMIN_EMAIL = 'lahoretask@gmail.com';
const BOOTSTRAPPED_ADMIN_EMAILS = [OWNER_ADMIN_EMAIL];

export function isOwnerAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === OWNER_ADMIN_EMAIL;
}

export function isVerifiedOwnerAdmin(firebaseUser?: User | null): boolean {
  return Boolean(
    firebaseUser &&
    isOwnerAdminEmail(firebaseUser.email) &&
    firebaseUser.emailVerified === true
  );
}

function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

function sanitizeNewUserFullName(rawName: unknown): string {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || name === 'Mahmood Rana' || name === 'LahoreTask Member') {
    return '';
  }
  return clampString(name, 80);
}

function sanitizePhoneValue(rawPhone: unknown): string {
  const phone = typeof rawPhone === 'string' ? rawPhone.trim() : '';
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.includes('8451920')) {
    return '';
  }
  return clampString(phone, 30);
}

function sanitizeAddressValue(rawAddress: unknown): string {
  const address = typeof rawAddress === 'string' ? rawAddress.trim() : '';
  if (!address) return '';
  const lower = address.toLowerCase();
  if (lower.includes('house 42') && lower.includes('dha phase 5')) {
    return '';
  }
  return clampString(address, 200);
}

function isOfflineOrUnavailableError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || '';
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes("backend didn't respond")
  );
}

function toIsoDateTime(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  return new Date().toISOString();
}

function toOptionalIsoDateTime(value: unknown): string | undefined {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return undefined;
}

export function matchesCategorySpecialty(
  specialty: string | undefined,
  categoryId: CategoryId
): boolean {
  const s = (specialty || '').trim();
  if (!s) return false;
  return partnerHasSkill(s, jobSkillForCategory(categoryId));
}

export function matchesWorkerArea(
  workerArea: string | undefined,
  selectedArea: string | undefined
): boolean {
  const s = (selectedArea || '').trim().toLowerCase();
  if (!s || s === 'all lahore') return true;
  const w = (workerArea || '').trim().toLowerCase();
  if (!w || w.includes('all lahore')) return true;
  return w === s || w.includes(s) || s.includes(w);
}

export function buildBookedSlotId(workerUid: string, date: string, timeSlot: string): string {
  const safeUid = workerUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 110);
  const safeDate = date.replace(/[^0-9-]/g, '').slice(0, 10);
  const safeSlot = timeSlot.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
  return `${safeUid}__${safeDate}__${safeSlot}`;
}

function mapBookingDoc(docSnap: { id: string; data: () => unknown }): BookingRecord {
  const d = (docSnap.data() || {}) as Record<string, unknown>;
  const resolvedWorkerUid = d.assignedWorkerUid
    ? String(d.assignedWorkerUid)
    : d.workerId
    ? String(d.workerId)
    : undefined;
  const resolvedWorkerName = d.assignedWorker
    ? String(d.assignedWorker)
    : d.workerName
    ? String(d.workerName)
    : undefined;
  const resolvedWorkerPhone = d.workerPhone
    ? String(d.workerPhone)
    : d.assignedWorkerPhone
    ? String(d.assignedWorkerPhone)
    : undefined;
  return {
    id: docSnap.id,
    userId: String(d.userId || ''),
    customerName: d.customerName ? String(d.customerName) : undefined,
    customerPhone: d.customerPhone ? String(d.customerPhone) : undefined,
    workerId: resolvedWorkerUid,
    workerName: resolvedWorkerName,
    workerPhone: resolvedWorkerPhone,
    assignedWorker: resolvedWorkerName,
    assignedWorkerUid: resolvedWorkerUid,
    assignedWorkerPhone: resolvedWorkerPhone,
    assignedWorkerVerified:
      typeof d.assignedWorkerVerified === 'boolean' ? d.assignedWorkerVerified : undefined,
    workerAssignmentStatus: d.workerAssignmentStatus
      ? (String(d.workerAssignmentStatus) as WorkerAssignmentStatus)
      : undefined,
    workerProgress: (d.workerProgress as WorkerProgress) || 'Pending',
    workerUpdatedAt: toOptionalIsoDateTime(d.workerUpdatedAt),
    packageWeightKg:
      typeof d.packageWeightKg === 'number' && Number.isFinite(d.packageWeightKg)
        ? d.packageWeightKg
        : undefined,
    distanceKm:
      typeof d.distanceKm === 'number' && Number.isFinite(d.distanceKm)
        ? d.distanceKm
        : undefined,
    pickupArea: d.pickupArea ? String(d.pickupArea) : undefined,
    dropArea: d.dropArea ? String(d.dropArea) : undefined,
    customerRating:
      typeof d.customerRating === 'number' && Number.isFinite(d.customerRating)
        ? d.customerRating
        : undefined,
    customerReview: d.customerReview !== undefined ? String(d.customerReview) : undefined,
    feedbackSubmittedAt: toOptionalIsoDateTime(d.feedbackSubmittedAt),
    adminNotes: typeof d.adminNotes === 'string' ? d.adminNotes : undefined,
    flaggedIssue: typeof d.flaggedIssue === 'boolean' ? d.flaggedIssue : undefined,
    referenceCode: String(d.referenceCode || 'GS-0000'),
    categoryId: d.categoryId as BookingRecord['categoryId'],
    categoryName: String(d.categoryName || ''),
    serviceId: String(d.serviceId || ''),
    serviceName: String(d.serviceName || ''),
    price: Number(d.price || 0),
    priceUnit: d.priceUnit ? String(d.priceUnit) : undefined,
    advanceAmount:
      typeof d.advanceAmount === 'number' && Number.isFinite(d.advanceAmount)
        ? d.advanceAmount
        : undefined,
    remainingCashAmount:
      typeof d.remainingCashAmount === 'number' && Number.isFinite(d.remainingCashAmount)
        ? d.remainingCashAmount
        : undefined,
    transactionId: d.transactionId ? String(d.transactionId) : undefined,
    paymentMethod:
      (d.paymentMethod as PaymentMethod) || 'Direct Transfer to Admin JazzCash/EasyPaisa',
    paymentAccount: d.paymentAccount ? String(d.paymentAccount) : undefined,
    paymentStatus: (d.paymentStatus as PaymentStatus) || 'Pending',
    date: String(d.date || ''),
    timeSlot: String(d.timeSlot || ''),
    address: String(d.address || ''),
    notes: String(d.notes || ''),
    status: (d.status as BookingStatus) || 'Upcoming',
    createdAt: toIsoDateTime(d.createdAt),
  };
}

function mapActiveWorkerDoc(docSnap: {
  id: string;
  data: () => Record<string, unknown>;
}): ActiveWorkerOption {
  const data = docSnap.data();
  const active = Boolean(data.active);
  const cleanPhone = sanitizePhoneValue(data.phone);
  return {
    uid: String(data.uid || docSnap.id),
    name: String(data.name || ''),
    phone: cleanPhone || undefined,
    specialty: data.specialty ? String(data.specialty) : undefined,
    area: data.area ? String(data.area) : undefined,
    photoUrl: data.photoUrl ? String(data.photoUrl) : undefined,
    active,
    verified: typeof data.verified === 'boolean' ? data.verified : active,
    pendingJobsCount:
      typeof data.pendingJobsCount === 'number' && Number.isFinite(data.pendingJobsCount)
        ? Math.max(0, data.pendingJobsCount)
        : 0,
  };
}

function resolveWorkerVerificationStatus(
  rawStatus: unknown,
  active: boolean
): WorkerVerificationStatus {
  if (
    rawStatus === 'Pending Verification' ||
    rawStatus === 'Verified & Active' ||
    rawStatus === 'Rejected / Blocked'
  ) {
    return rawStatus;
  }
  if (typeof rawStatus === 'string' && rawStatus.trim().toLowerCase() === 'approved') {
    return 'Verified & Active';
  }
  return active ? 'Verified & Active' : 'Pending Verification';
}

function normalizeWorkerUid(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/[\s\u00A0\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g, '');
}

function mapWorkerProfileDoc(
  docSnap: { id: string; data: () => Record<string, unknown> }
): WorkerProfile {
  const d = docSnap.data();
  const fieldUid = normalizeWorkerUid(d.uid);
  const cleanDocId = normalizeWorkerUid(docSnap.id);
  const resolvedUid = fieldUid || cleanDocId;
  const rawStatusLower = typeof d.status === 'string' ? d.status.trim().toLowerCase() : '';
  const active = Boolean(d.active) || rawStatusLower === 'approved' || rawStatusLower === 'verified & active';
  const status = resolveWorkerVerificationStatus(d.status, active);
  const cleanPhone = sanitizePhoneValue(d.phone);
  const cleanWallet = sanitizePhoneValue(d.payoutWallet);
  return {
    uid: resolvedUid,
    docId: cleanDocId || docSnap.id,
    name: sanitizeNewUserFullName(d.name),
    phone: cleanPhone || undefined,
    specialty: d.specialty ? String(d.specialty) : undefined,
    area: d.area ? String(d.area) : undefined,
    cnicNumber: d.cnicNumber ? String(d.cnicNumber) : undefined,
    payoutWallet: cleanWallet || undefined,
    active,
    verified: typeof d.verified === 'boolean' ? d.verified : active,
    status,
    rejectReason: typeof d.rejectReason === 'string' && d.rejectReason.trim() ? d.rejectReason : undefined,
    adminNotes: typeof d.adminNotes === 'string' ? d.adminNotes : undefined,
    cnicFrontUrl: d.cnicFrontUrl ? String(d.cnicFrontUrl) : undefined,
    cnicBackUrl: d.cnicBackUrl ? String(d.cnicBackUrl) : undefined,
    selfieUrl: d.selfieUrl ? String(d.selfieUrl) : undefined,
    selfieSource:
      d.selfieSource === 'camera' || d.selfieSource === 'gallery'
        ? d.selfieSource
        : undefined,
    createdAt: toIsoDateTime(d.createdAt),
    updatedAt: toOptionalIsoDateTime(d.updatedAt),
  };
}

export async function fetchActiveWorkersList(): Promise<ActiveWorkerOption[]> {
  const q = query(collection(db, 'activeWorkers'), where('active', '==', true), limit(50));
  const mapSnap = (snap: Awaited<ReturnType<typeof getDocs>>) => {
    const list = snap.docs.map((docSnap) =>
      mapActiveWorkerDoc(docSnap as { id: string; data: () => Record<string, unknown> })
    );
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  };
  try {
    return mapSnap(await getDocs(q));
  } catch (error) {
    const logErr = (err: unknown, retried: boolean) => {
      const code = (err as { code?: string })?.code || 'unknown';
      const message = err instanceof Error ? err.message : String(err);
      console.error('[FirestoreQueryError]', {
        collection: 'activeWorkers',
        operation: 'getDocs/list',
        query: "where('active', '==', true), limit(50)",
        databaseId: firestoreDatabaseId,
        authenticated: Boolean(auth.currentUser),
        retried,
        code,
        message,
      });
    };
    if (isOfflineOrUnavailableError(error)) {
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      try {
        return mapSnap(await getDocs(q));
      } catch (retryErr) {
        logErr(retryErr, true);
        return [];
      }
    }
    logErr(error, false);
    return [];
  }
}

export async function fetchBookedSlotsForCategory(
  categoryId: CategoryId
): Promise<BookedSlotRecord[]> {
  if (!auth.currentUser) return [];
  try {
    const q = query(
      collection(db, 'bookedSlots'),
      where('categoryId', '==', categoryId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          slotId: String(data.slotId || d.id),
          workerUid: String(data.workerUid || ''),
          categoryId: (data.categoryId as CategoryId) || categoryId,
          date: String(data.date || ''),
          timeSlot: String(data.timeSlot || ''),
          bookedCount: Number(data.bookedCount || 0),
        };
      })
      .filter((item) => item.bookedCount > 0 && Boolean(item.workerUid));
  } catch {
    return [];
  }
}

async function resolveActiveWorkerByName(name: string): Promise<ActiveWorkerOption | null> {
  const clean = name.trim().toLowerCase();
  if (!clean) return null;
  const list = await fetchActiveWorkersList();
  return list.find((w) => w.name.trim().toLowerCase() === clean) || null;
}

async function adjustBookedSlotCount(
  workerUid: string | undefined,
  categoryId: CategoryId | undefined,
  date: string | undefined,
  timeSlot: string | undefined,
  delta: number
): Promise<void> {
  if (!workerUid || !categoryId || !date || !timeSlot || delta === 0) return;
  try {
    const slotId = buildBookedSlotId(workerUid, date, timeSlot);
    const slotRef = doc(db, 'bookedSlots', slotId);
    const snap = await getDoc(slotRef);

    if (!snap.exists()) {
      if (delta > 0) {
        await setDoc(slotRef, {
          slotId,
          workerUid,
          categoryId,
          date,
          timeSlot,
          bookedCount: 1,
          updatedAt: serverTimestamp(),
        });
      }
      return;
    }

    const current = Number(snap.data().bookedCount || 0);
    const nextCount = Math.max(0, Math.min(100, current + (delta > 0 ? 1 : -1)));
    if (nextCount === current) return;

    await updateDoc(slotRef, {
      bookedCount: nextCount,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking slot occupancy counter
  }
}

async function adjustWorkerPendingCount(
  workerUid: string | undefined,
  workerName: string | undefined,
  delta: number
): Promise<void> {
  if (delta === 0) return;
  try {
    let targetUid = workerUid;
    if (!targetUid && workerName) {
      const matched = await resolveActiveWorkerByName(workerName);
      targetUid = matched?.uid;
    }
    if (!targetUid) return;

    const ref = doc(db, 'activeWorkers', targetUid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const current = Number(snap.data().pendingJobsCount || 0);
    const nextCount = Math.max(0, Math.min(100000, current + delta));
    if (nextCount === current && snap.data().pendingJobsCount !== undefined) return;

    await updateDoc(ref, {
      pendingJobsCount: nextCount,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking counter update so primary booking flows remain resilient
  }
}

export async function checkIsAdmin(firebaseUser: User): Promise<boolean> {
  return isVerifiedOwnerAdmin(firebaseUser);
}

export async function getMyWorkerApplication(uid: string): Promise<WorkerProfile | null> {
  const targetUid = normalizeWorkerUid(auth.currentUser?.uid || uid);
  if (!targetUid) return null;

  const decodeRestFields = (fields: Record<string, Record<string, unknown>>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      if (!fv || typeof fv !== 'object') continue;
      if ('stringValue' in fv) out[k] = String(fv.stringValue);
      else if ('booleanValue' in fv) out[k] = Boolean(fv.booleanValue);
      else if ('integerValue' in fv) out[k] = Number(fv.integerValue);
      else if ('doubleValue' in fv) out[k] = Number(fv.doubleValue);
      else if ('timestampValue' in fv) out[k] = String(fv.timestampValue);
      else if ('nullValue' in fv) out[k] = null;
    }
    return out;
  };

  const readDocByUid = async (
    collectionName: 'workers' | 'activeWorkers'
  ): Promise<WorkerProfile | null> => {
    const docRef = doc(db, collectionName, targetUid);
    const readFromCache = async (): Promise<WorkerProfile | null> => {
      try {
        const cachedSnap = await getDocFromCache(docRef);
        if (cachedSnap.exists()) {
          return mapWorkerProfileDoc(cachedSnap);
        }
      } catch {
        // Cache miss is expected on first load
      }
      return null;
    };

    try {
      const snap = await Promise.race([
        getDoc(docRef),
        new Promise<never>((_, reject) =>
          globalThis.setTimeout(() => reject(new Error(`${collectionName}-get-timeout`)), 5000)
        ),
      ]);
      if (snap.exists()) {
        return mapWorkerProfileDoc(snap);
      }
      return null;
    } catch (sdkErr) {
      const code = (sdkErr as { code?: string })?.code || 'unknown';
      const msg = sdkErr instanceof Error ? sdkErr.message : String(sdkErr);
      if (collectionName === 'activeWorkers' && code === 'permission-denied') {
        console.warn(`[LahoreTask][WorkerVerification] Optional SDK getDoc denied for ${collectionName}/${targetUid}`, {
          code,
          message: msg,
          databaseId: firestoreDatabaseId,
        });
      } else {
        console.warn(`[LahoreTask][WorkerVerification] SDK getDoc failed for ${collectionName}/${targetUid}`, {
          code,
          message: msg,
          databaseId: firestoreDatabaseId,
        });
      }

      const cached = await readFromCache();
      if (cached) {
        return cached;
      }

      if (code === 'permission-denied' || code === 'unauthenticated') {
        return null;
      }
    }

    if (
      !firebaseProjectId ||
      !auth.currentUser ||
      typeof fetch !== 'function' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return null;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? globalThis.setTimeout(() => controller.abort(), 6000) : null;
    try {
      const token = await auth.currentUser.getIdToken(false);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${collectionName}/${encodeURIComponent(
        targetUid
      )}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        signal: controller?.signal,
      });
      if (!res.ok) {
        if (res.status !== 404) {
          const errText = await res.text().catch(() => '');
          if (collectionName === 'activeWorkers' && res.status === 403) {
            console.warn(
              `[LahoreTask][WorkerVerification] Optional REST GET 403 for ${collectionName}/${targetUid}`,
              { status: res.status, databaseId: firestoreDatabaseId }
            );
          } else {
            console.warn(
              `[LahoreTask][WorkerVerification] REST GET failed for ${collectionName}/${targetUid}`,
              { status: res.status, databaseId: firestoreDatabaseId, body: errText.slice(0, 300) }
            );
          }
        }
        return null;
      }
      const json = (await res.json()) as {
        fields?: Record<string, Record<string, unknown>>;
      };
      if (!json?.fields) return null;
      const decoded = decodeRestFields(json.fields);
      return mapWorkerProfileDoc({
        id: targetUid,
        data: () => decoded,
      });
    } catch (restErr) {
      const restMsg = restErr instanceof Error ? restErr.message : String(restErr || '');
      const isTransientNetworkErr =
        (restErr instanceof Error && restErr.name === 'AbortError') ||
        restMsg.toLowerCase().includes('failed to fetch') ||
        restMsg.toLowerCase().includes('networkerror') ||
        restMsg.toLowerCase().includes('network request failed') ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      console.warn(
        `[LahoreTask][WorkerVerification] REST fallback ${
          isTransientNetworkErr ? 'unreachable' : 'error'
        } for ${collectionName}/${targetUid}`,
        restErr
      );
      return null;
    } finally {
      if (timeoutId !== null) {
        globalThis.clearTimeout(timeoutId);
      }
    }
  };

  const [workerDoc, activeWorkerDoc] = await Promise.all([
    readDocByUid('workers'),
    readDocByUid('activeWorkers'),
  ]);

  const workerApproved = isWorkerProfileApproved(workerDoc);
  const activeApproved = isWorkerProfileApproved(activeWorkerDoc);

  console.info('[LahoreTask][WorkerVerification] Direct UID check complete', {
    uid: targetUid,
    databaseId: firestoreDatabaseId,
    hasWorkersDoc: Boolean(workerDoc),
    workersApproved: workerApproved,
    workersStatus: workerDoc?.status || null,
    workersActive: workerDoc?.active ?? null,
    workersVerified: workerDoc?.verified ?? null,
    hasActiveWorkersDoc: Boolean(activeWorkerDoc),
    activeWorkersApproved: activeApproved,
    activeWorkersStatus: activeWorkerDoc?.status || null,
    activeWorkersActive: activeWorkerDoc?.active ?? null,
    activeWorkersVerified: activeWorkerDoc?.verified ?? null,
  });

  if (workerDoc && activeWorkerDoc) {
    if (activeApproved && !workerApproved) {
      return {
        ...workerDoc,
        ...activeWorkerDoc,
        uid: targetUid,
        name: workerDoc.name || activeWorkerDoc.name,
        phone: workerDoc.phone || activeWorkerDoc.phone,
        specialty: workerDoc.specialty || activeWorkerDoc.specialty,
        area: workerDoc.area || activeWorkerDoc.area,
        active: Boolean(workerDoc.active || activeWorkerDoc.active),
        verified: Boolean(workerDoc.verified || activeWorkerDoc.verified),
        status: 'Verified & Active',
      };
    }
    if (workerApproved || activeApproved) {
      return {
        ...activeWorkerDoc,
        ...workerDoc,
        uid: targetUid,
        name: workerDoc.name || activeWorkerDoc.name,
        phone: workerDoc.phone || activeWorkerDoc.phone,
        specialty: workerDoc.specialty || activeWorkerDoc.specialty,
        area: workerDoc.area || activeWorkerDoc.area,
        active: Boolean(workerDoc.active || activeWorkerDoc.active),
        verified: Boolean(workerDoc.verified || activeWorkerDoc.verified),
        status: 'Verified & Active',
      };
    }
    return workerDoc;
  }

  return workerDoc || activeWorkerDoc || null;
}

export async function checkIsWorker(uid: string): Promise<WorkerProfile | null> {
  const profile = await getMyWorkerApplication(uid);
  if (!isWorkerProfileApproved(profile)) return null;
  return profile;
}

function formatAuthPhoneToLocal(rawPhone: string | null | undefined): string {
  const cleaned = sanitizePhoneValue(rawPhone);
  if (!cleaned) return '';
  let digits = cleaned.replace(/\D/g, '');
  if (digits.startsWith('923') && digits.length >= 12) {
    digits = '0' + digits.slice(2);
  }
  if (/^03\d{9}$/.test(digits)) {
    return digits;
  }
  return cleaned;
}

export async function ensureUserProfile(firebaseUser: User): Promise<UserProfile> {
  const path = `users/${firebaseUser.uid}`;
  const userRef = doc(db, 'users', firebaseUser.uid);

  const syntheticEmail = isSyntheticTestEmail(firebaseUser.email);
  const syntheticPhone = extractPhoneFromSyntheticEmail(firebaseUser.email);
  const isPhoneAuth =
    syntheticEmail ||
    firebaseUser.providerData.some((p) => p.providerId === 'phone') ||
    (!firebaseUser.email && Boolean(firebaseUser.phoneNumber));

  const authDisplayName = sanitizeNewUserFullName(firebaseUser.displayName);
  const authPhone = formatAuthPhoneToLocal(firebaseUser.phoneNumber || syntheticPhone);
  const safeAuthEmail = syntheticEmail ? '' : clampString(firebaseUser.email || '', 120);

  const fallbackProfile: UserProfile = {
    id: firebaseUser.uid,
    fullName: authDisplayName,
    email: safeAuthEmail,
    phone: authPhone,
    address: '',
    preferredContact: 'WhatsApp',
    authMethod: isPhoneAuth ? 'phone' : 'google',
    avatarUrl: clampString(firebaseUser.photoURL || DEFAULT_AVATAR, 300),
    notificationsEnabled: true,
    memberSince: String(new Date().getFullYear()),
  };

  const mapSnapToProfile = (data: Record<string, unknown>): UserProfile => {
    const rawStoredEmail = String(data.email || '');
    const cleanEmail = isSyntheticTestEmail(rawStoredEmail) ? '' : rawStoredEmail || safeAuthEmail;
    return {
      id: firebaseUser.uid,
      fullName: sanitizeNewUserFullName(data.fullName) || authDisplayName,
      email: cleanEmail,
      phone: formatAuthPhoneToLocal(typeof data.phone === 'string' ? data.phone : '') || authPhone,
      address: sanitizeAddressValue(data.address),
      preferredContact:
        data.preferredContact === 'Email' || data.preferredContact === 'Phone Call'
          ? data.preferredContact
          : 'WhatsApp',
      authMethod: syntheticEmail || data.authMethod === 'phone' ? 'phone' : 'google',
      avatarUrl: String(data.avatarUrl || DEFAULT_AVATAR),
      notificationsEnabled: Boolean(data.notificationsEnabled ?? true),
      memberSince: String(data.memberSince || String(new Date().getFullYear())),
    };
  };

  const raceWithTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
    Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        globalThis.setTimeout(() => reject(new Error(`${label}-timeout`)), ms);
      }),
    ]);

  let snap;
  try {
    snap = await raceWithTimeout(getDoc(userRef), 4500, 'users-get');
  } catch (error) {
    const isTimeout = error instanceof Error && error.message.endsWith('-timeout');
    if (isOfflineOrUnavailableError(error) || isTimeout) {
      try {
        const cached = await raceWithTimeout(getDocFromCache(userRef), 1500, 'users-cache');
        if (cached.exists()) {
          return mapSnapToProfile(cached.data());
        }
      } catch {
        // Cache miss — fall back immediately on timeout so auth never hangs on "Please wait..."
      }
      if (isTimeout) {
        return fallbackProfile;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 600));
      try {
        snap = await raceWithTimeout(getDoc(userRef), 3500, 'users-get-retry');
      } catch (retryError) {
        const isRetryTimeout =
          retryError instanceof Error && retryError.message.endsWith('-timeout');
        if (isOfflineOrUnavailableError(retryError) || isRetryTimeout) {
          return fallbackProfile;
        }
        handleFirestoreError(retryError, OperationType.GET, path);
      }
    } else {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  if (snap && snap.exists()) {
    return mapSnapToProfile(snap.data());
  }

  try {
    await raceWithTimeout(
      setDoc(userRef, {
        uid: firebaseUser.uid,
        fullName: fallbackProfile.fullName,
        email: fallbackProfile.email,
        phone: fallbackProfile.phone,
        address: fallbackProfile.address,
        preferredContact: fallbackProfile.preferredContact,
        authMethod: fallbackProfile.authMethod,
        avatarUrl: fallbackProfile.avatarUrl,
        notificationsEnabled: fallbackProfile.notificationsEnabled,
        memberSince: fallbackProfile.memberSince,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      4500,
      'users-create'
    );
  } catch (error) {
    const isTimeout = error instanceof Error && error.message.endsWith('-timeout');
    if (isOfflineOrUnavailableError(error) || isTimeout) {
      return fallbackProfile;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return fallbackProfile;
}

export async function saveUserProfile(profile: UserProfile): Promise<UserProfile> {
  const path = `users/${profile.id}`;
  const userRef = doc(db, 'users', profile.id);

  const sanitized: UserProfile = {
    ...profile,
    fullName: clampString(profile.fullName, 80),
    email: clampString(profile.email, 120),
    phone: clampString(profile.phone, 30),
    address: clampString(profile.address, 200),
    avatarUrl:
      typeof profile.avatarUrl === 'string' && profile.avatarUrl.startsWith('data:image/')
        ? profile.avatarUrl.slice(0, 220000)
        : clampString(profile.avatarUrl || DEFAULT_AVATAR, 300),
  };

  try {
    await updateDoc(userRef, {
      fullName: sanitized.fullName,
      email: sanitized.email,
      phone: sanitized.phone,
      address: sanitized.address,
      preferredContact: sanitized.preferredContact,
      notificationsEnabled: sanitized.notificationsEnabled,
      avatarUrl: sanitized.avatarUrl,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') {
      try {
        await setDoc(userRef, {
          uid: sanitized.id,
          fullName: sanitized.fullName,
          email: sanitized.email,
          phone: sanitized.phone,
          address: sanitized.address,
          preferredContact: sanitized.preferredContact,
          authMethod: sanitized.authMethod,
          avatarUrl: sanitized.avatarUrl,
          notificationsEnabled: sanitized.notificationsEnabled,
          memberSince: sanitized.memberSince,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return sanitized;
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, path);
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return sanitized;
}

export function subscribeUserBookings(
  uid: string,
  onData: (bookings: BookingRecord[]) => void,
  onFatalError: (err: Error) => void,
  phone?: string,
  email?: string
): () => void {
  const path = 'bookings';
  if (!auth.currentUser || !uid) {
    onData([]);
    return () => {};
  }
  const currentFbUser = auth.currentUser;
  const normalizedPhone =
    normalizePkPhoneToE164(phone) || getAuthenticatedCustomerPhone(currentFbUser);
  const rawEmail = (email || currentFbUser.email || '').trim().toLowerCase();
  const normalizedEmail = rawEmail && !isSyntheticTestEmail(rawEmail) ? rawEmail : '';
  const buckets = new Map<string, BookingRecord[]>();
  const emitMerged = () => {
    const byKey = new Map<string, BookingRecord>();
    buckets.forEach((items) => {
      items.forEach((item) => {
        const dedupKey =
          item.referenceCode && item.referenceCode !== 'GS-0000'
            ? item.referenceCode
            : item.id;
        if (!byKey.has(dedupKey)) {
          byKey.set(dedupKey, item);
        }
      });
    });
    const merged = Array.from(byKey.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    onData(merged);
  };

  const unsubs: (() => void)[] = [];
  const attach = (key: string, q: ReturnType<typeof query>, isOptional = false) => {
    unsubs.push(
      onSnapshot(
        q,
        (snapshot) => {
          buckets.set(
            key,
            snapshot.docs.map((d) =>
              mapBookingDoc({
                id: d.id,
                data: () => d.data() as Record<string, unknown>,
              })
            )
          );
          emitMerged();
        },
        (error) => {
          const code = (error as { code?: string })?.code || 'unknown';
          const message = error instanceof Error ? error.message : String(error);
          if (isOptional && code === 'permission-denied') {
            return;
          }
          console.error('[FirestoreQueryError]', {
            collection: path,
            operation: 'onSnapshot/list',
            query: `where('${key}', '==', ...), limit(50)`,
            databaseId: firestoreDatabaseId,
            uid,
            isOptional,
            code,
            message,
          });
          try {
            handleFirestoreError(error, OperationType.LIST, path);
          } catch (wrapped) {
            onFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        }
      )
    );
  };

  // Match phone-based bookings permitted by firestore.rules:
  // - real Firebase phone_number claim
  // - synthetic @lahoretask.test accounts ('+' + digits and bare digits)
  const phoneFilterValues = new Set<string>();
  if (currentFbUser.phoneNumber) {
    phoneFilterValues.add(currentFbUser.phoneNumber);
  }
  const syntheticPhone = extractPhoneFromSyntheticEmail(currentFbUser.email);
  if (syntheticPhone) {
    phoneFilterValues.add(syntheticPhone);
    phoneFilterValues.add(syntheticPhone.replace(/^\+/, ''));
  }
  if (phoneFilterValues.size === 0 && normalizedPhone) {
    getPkPhoneVariants(normalizedPhone).forEach((v) => phoneFilterValues.add(v));
  }
  phoneFilterValues.forEach((pv) => {
    attach(
      `phone:${pv}`,
      query(collection(db, path), where('phone', '==', pv), limit(50)),
      true
    );
    attach(
      `customerPhone:${pv}`,
      query(collection(db, path), where('customerPhone', '==', pv), limit(50)),
      true
    );
  });
  // Always query by authenticated Firebase Auth UID
  attach('userId', query(collection(db, path), where('userId', '==', uid), limit(50)));
  // Optional fallbacks for older booking records missing userId
  attach(
    'customerUid',
    query(collection(db, path), where('customerUid', '==', uid), limit(50)),
    true
  );
  if (normalizedEmail) {
    attach(
      'email',
      query(collection(db, path), where('email', '==', normalizedEmail), limit(50)),
      true
    );
    attach(
      'customerEmail',
      query(collection(db, path), where('customerEmail', '==', normalizedEmail), limit(50)),
      true
    );
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeAllBookingsAdmin(
  onData: (bookings: BookingRecord[]) => void,
  onFatalError: (err: Error) => void
): () => void {
  const path = 'bookings';
  const q = query(collection(db, path), limit(100));
  let hasReceivedSnapshot = false;

  return onSnapshot(
    q,
    (snapshot) => {
      hasReceivedSnapshot = true;
      const records: BookingRecord[] = snapshot.docs.map(mapBookingDoc);
      records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      console.info('[LahoreTask][BookingsDiagnostic]', {
        databaseId: firestoreDatabaseId,
        collectionPath: 'bookings',
        count: records.length,
        docs: snapshot.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            referenceCode: data.referenceCode || null,
            status: data.status || null,
            workerAssignmentStatus: data.workerAssignmentStatus || null,
            categoryId: data.categoryId || null,
            serviceName: data.serviceName || null,
            customerName: data.customerName || null,
          };
        }),
      });
      onData(records);
    },
    (error) => {
      if (isOfflineOrUnavailableError(error)) {
        if (!hasReceivedSnapshot) {
          onData([]);
        }
        return;
      }
      console.error('[FirestoreQueryError]', {
        collection: path,
        operation: 'onSnapshot/list',
        query: 'limit(100) [admin all bookings]',
        databaseId: firestoreDatabaseId,
        code: (error as { code?: string })?.code || 'unknown',
        message: error instanceof Error ? error.message : String(error),
      });
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/**
 * Strictly scopes partner booking reads to assignedWorkerUid == workerUid
 * so partners only query documents allowed by firestore.rules and never read
 * other customers' private bookings.
 */
export function subscribeWorkerBookings(
  workerUid: string,
  onData: (bookings: BookingRecord[]) => void,
  onFatalError: (err: Error) => void,
  workerPhone?: string
): () => void {
  const path = 'bookings';
  const effectiveUid = (workerUid || auth.currentUser?.uid || '').trim();
  if (!auth.currentUser || !effectiveUid) {
    onData([]);
    return () => {};
  }

  const authEmail = (auth.currentUser.email || '').toLowerCase();
  const rawPhone =
    workerPhone ||
    auth.currentUser.phoneNumber ||
    extractPhoneFromSyntheticEmail(auth.currentUser.email) ||
    '';
  const isTestPartner = isTestPartnerContext(effectiveUid, rawPhone, authEmail);
  const matchingUids = getMatchingWorkerUids(effectiveUid, rawPhone, authEmail);
  const phoneVariants = getPkPhoneVariants(rawPhone);

  const buckets = new Map<string, BookingRecord[]>();
  let hasReceivedSnapshot = false;

  const publish = () => {
    const byId = new Map<string, BookingRecord>();
    buckets.forEach((items) => {
      items.forEach((r) => byId.set(r.id, r));
    });
    const merged = Array.from(byId.values());
    merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    onData(merged);
  };

  const unsubs: (() => void)[] = [];
  const attach = (key: string, q: ReturnType<typeof query>, isOptional: boolean) => {
    unsubs.push(
      onSnapshot(
        q,
        (snapshot) => {
          hasReceivedSnapshot = true;
          buckets.set(key, snapshot.docs.map(mapBookingDoc));
          publish();
        },
        (error) => {
          if (isOfflineOrUnavailableError(error)) {
            if (!hasReceivedSnapshot) {
              onData([]);
            }
            return;
          }
          const code = (error as { code?: string })?.code || 'unknown';
          const message = error instanceof Error ? error.message : String(error);
          if (isOptional && code === 'permission-denied') {
            return;
          }
          console.error('[FirestoreQueryError]', {
            collection: path,
            operation: 'onSnapshot/list',
            query: `${key} (${effectiveUid})`,
            databaseId: firestoreDatabaseId,
            code,
            message,
          });
          if (!isOptional) {
            onData([]);
            onFatalError(new Error(`[${code}] bookings (${effectiveUid}): ${message}`));
          }
        }
      )
    );
  };

  matchingUids.forEach((uidCandidate, idx) => {
    attach(
      `assignedWorkerUid_${idx}`,
      query(collection(db, path), where('assignedWorkerUid', '==', uidCandidate), limit(100)),
      uidCandidate !== effectiveUid
    );
    attach(
      `workerId_${idx}`,
      query(collection(db, path), where('workerId', '==', uidCandidate), limit(100)),
      true
    );
  });

  if (phoneVariants.length > 0) {
    attach(
      'workerPhone_in',
      query(collection(db, path), where('workerPhone', 'in', phoneVariants.slice(0, 10)), limit(100)),
      true
    );
    attach(
      'assignedWorkerPhone_in',
      query(
        collection(db, path),
        where('assignedWorkerPhone', 'in', phoneVariants.slice(0, 10)),
        limit(100)
      ),
      true
    );
  }

  if (isTestPartner) {
    attach(
      'ltj_11037',
      query(collection(db, path), where('referenceCode', '==', 'LTJ-11037'), limit(10)),
      true
    );
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeActiveWorkers(
  onData: (workers: ActiveWorkerOption[]) => void
): () => void {
  const path = 'activeWorkers';
  const q = query(collection(db, path), where('active', '==', true), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ActiveWorkerOption[] = snapshot.docs.map(mapActiveWorkerDoc);
      list.sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

function getWorkerDetailScore(worker: WorkerProfile): number {
  let score = 0;
  if (worker.phone) score += 1;
  if (worker.specialty) score += 1;
  if (worker.area) score += 1;
  if (worker.cnicNumber) score += 2;
  if (worker.payoutWallet) score += 1;
  if (worker.cnicFrontUrl) score += 2;
  if (worker.cnicBackUrl) score += 2;
  if (worker.selfieUrl) score += 2;
  if (worker.adminNotes) score += 1;
  if (worker.rejectReason) score += 1;
  return score;
}

function shouldPreferWorkerEntry(
  candidate: WorkerProfile,
  current: WorkerProfile,
  dedupeKey: string
): boolean {
  const candidateCanonical =
    Boolean(candidate.docId) && normalizeWorkerUid(candidate.docId) === dedupeKey;
  const currentCanonical =
    Boolean(current.docId) && normalizeWorkerUid(current.docId) === dedupeKey;
  if (candidateCanonical !== currentCanonical) {
    return candidateCanonical;
  }
  const candidateScore = getWorkerDetailScore(candidate);
  const currentScore = getWorkerDetailScore(current);
  if (candidateScore !== currentScore) {
    return candidateScore > currentScore;
  }
  const candidateTime = candidate.updatedAt || candidate.createdAt;
  const currentTime = current.updatedAt || current.createdAt;
  return candidateTime.localeCompare(currentTime) > 0;
}

export function dedupeWorkersByUid(workers: WorkerProfile[]): WorkerProfile[] {
  const byUid = new Map<string, WorkerProfile>();
  for (const worker of workers) {
    const key = normalizeWorkerUid(worker.uid) || normalizeWorkerUid(worker.docId);
    if (!key) continue;
    const normalizedWorker = worker.uid === key ? worker : { ...worker, uid: key };
    const existing = byUid.get(key);
    if (!existing || shouldPreferWorkerEntry(normalizedWorker, existing, key)) {
      byUid.set(key, normalizedWorker);
    }
  }
  const deduped = Array.from(byUid.values());
  deduped.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return deduped;
}

export function subscribeWorkersAdmin(
  onData: (workers: WorkerProfile[]) => void,
  onFatalError: (err: Error) => void
): () => void {
  const path = 'workers';
  const q = query(collection(db, path), limit(200));
  let hasReceivedSnapshot = false;

  return onSnapshot(
    q,
    (snapshot) => {
      hasReceivedSnapshot = true;
      const workers = dedupeWorkersByUid(snapshot.docs.map(mapWorkerProfileDoc));
      onData(workers);
    },
    (error) => {
      if (isOfflineOrUnavailableError(error)) {
        if (!hasReceivedSnapshot) {
          onData([]);
        }
        return;
      }
      console.error('[FirestoreQueryError]', {
        collection: path,
        operation: 'onSnapshot/list',
        query: 'limit(50) [admin all workers]',
        databaseId: firestoreDatabaseId,
        code: (error as { code?: string })?.code || 'unknown',
        message: error instanceof Error ? error.message : String(error),
      });
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export interface SelfWorkerPayload {
  name: string;
  phone: string;
  specialty: string;
  area?: string;
  cnicNumber?: string;
  payoutWallet?: string;
  cnicFrontUrl?: string;
  cnicBackUrl?: string;
  selfieUrl?: string;
  selfieSource?: 'camera' | 'gallery';
}

export async function registerAsWorkerSelf(
  uid: string,
  payload: SelfWorkerPayload
): Promise<WorkerProfile> {
  const cleanName = clampString(payload.name, 80);
  const cleanPhone = clampString(payload.phone, 30);
  const cleanSpecialty = clampString(payload.specialty, 80);
  const cleanArea = payload.area ? clampString(payload.area, 80) : undefined;
  const cleanCnicNumber = payload.cnicNumber ? clampString(payload.cnicNumber, 25) : undefined;
  const cleanPayoutWallet = payload.payoutWallet ? clampString(payload.payoutWallet, 30) : undefined;
  const clampImageRef = (val?: string) =>
    !val
      ? undefined
      : val.startsWith('data:image/')
      ? val.slice(0, 220000)
      : clampString(val, 1000);
  const cleanFront = clampImageRef(payload.cnicFrontUrl);
  const cleanBack = clampImageRef(payload.cnicBackUrl);
  const cleanSelfie = clampImageRef(payload.selfieUrl);
  const cleanSelfieSource: 'camera' | 'gallery' | undefined =
    payload.selfieSource === 'camera' || payload.selfieSource === 'gallery'
      ? payload.selfieSource
      : undefined;

  if (!cleanName || !cleanPhone || !cleanSpecialty) {
    throw new Error('Name, phone number, and work type are required.');
  }

  const path = `workers/${uid}`;
  const workerRef = doc(db, 'workers', uid);
  let createdSelfieSource: 'camera' | 'gallery' | undefined = cleanSelfieSource;

  try {
    const existingSnap = await getDoc(workerRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      if (existingData.active) {
        return mapWorkerProfileDoc(existingSnap);
      }

      const updatePayload: Record<string, unknown> = {
        name: cleanName,
        phone: cleanPhone,
        specialty: cleanSpecialty,
        status: 'Pending Verification',
        rejectReason: '',
        updatedAt: serverTimestamp(),
      };
      if (cleanArea) updatePayload.area = cleanArea;
      if (cleanCnicNumber) updatePayload.cnicNumber = cleanCnicNumber;
      if (cleanPayoutWallet) updatePayload.payoutWallet = cleanPayoutWallet;
      if (cleanFront) updatePayload.cnicFrontUrl = cleanFront;
      if (cleanBack) updatePayload.cnicBackUrl = cleanBack;
      if (cleanSelfie) updatePayload.selfieUrl = cleanSelfie;
      if (cleanSelfieSource) updatePayload.selfieSource = cleanSelfieSource;

      let savedSelfieSource: 'camera' | 'gallery' | undefined =
        cleanSelfieSource ||
        (existingData.selfieSource === 'camera' || existingData.selfieSource === 'gallery'
          ? existingData.selfieSource
          : undefined);

      try {
        await updateDoc(workerRef, updatePayload);
      } catch (writeErr) {
        if (
          cleanSelfieSource &&
          (writeErr as { code?: string })?.code === 'permission-denied'
        ) {
          console.warn(
            '[LahoreTask][PartnerSubmit] Firestore rules rejected selfieSource on update; retrying without selfieSource so onboarding is not blocked. Update workers rules to allow selfieSource.'
          );
          const fallbackPayload = { ...updatePayload };
          delete fallbackPayload.selfieSource;
          await updateDoc(workerRef, fallbackPayload);
          savedSelfieSource =
            existingData.selfieSource === 'camera' || existingData.selfieSource === 'gallery'
              ? existingData.selfieSource
              : undefined;
        } else {
          throw writeErr;
        }
      }
      return {
        uid,
        name: cleanName,
        phone: cleanPhone,
        specialty: cleanSpecialty,
        area: cleanArea || (existingData.area ? String(existingData.area) : undefined),
        cnicNumber:
          cleanCnicNumber ||
          (existingData.cnicNumber ? String(existingData.cnicNumber) : undefined),
        payoutWallet:
          cleanPayoutWallet ||
          (existingData.payoutWallet ? String(existingData.payoutWallet) : undefined),
        active: false,
        verified: false,
        status: 'Pending Verification',
        rejectReason: undefined,
        adminNotes:
          typeof existingData.adminNotes === 'string' ? existingData.adminNotes : undefined,
        cnicFrontUrl:
          cleanFront || (existingData.cnicFrontUrl ? String(existingData.cnicFrontUrl) : undefined),
        cnicBackUrl:
          cleanBack || (existingData.cnicBackUrl ? String(existingData.cnicBackUrl) : undefined),
        selfieUrl:
          cleanSelfie || (existingData.selfieUrl ? String(existingData.selfieUrl) : undefined),
        selfieSource: savedSelfieSource,
        createdAt: toIsoDateTime(existingData.createdAt),
        updatedAt: new Date().toISOString(),
      };
    }

    const createPayload: Record<string, unknown> = {
      uid,
      name: cleanName,
      phone: cleanPhone,
      specialty: cleanSpecialty,
      active: false,
      verified: false,
      status: 'Pending Verification',
      rejectReason: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanArea) createPayload.area = cleanArea;
    if (cleanCnicNumber) createPayload.cnicNumber = cleanCnicNumber;
    if (cleanPayoutWallet) createPayload.payoutWallet = cleanPayoutWallet;
    if (cleanFront) createPayload.cnicFrontUrl = cleanFront;
    if (cleanBack) createPayload.cnicBackUrl = cleanBack;
    if (cleanSelfie) createPayload.selfieUrl = cleanSelfie;
    if (cleanSelfieSource) createPayload.selfieSource = cleanSelfieSource;

    try {
      await setDoc(workerRef, createPayload);
    } catch (writeErr) {
      if (
        cleanSelfieSource &&
        (writeErr as { code?: string })?.code === 'permission-denied'
      ) {
        console.warn(
          '[LahoreTask][PartnerSubmit] Firestore rules rejected selfieSource on create; retrying without selfieSource so onboarding is not blocked. Update workers rules to allow selfieSource.'
        );
        const fallbackPayload = { ...createPayload };
        delete fallbackPayload.selfieSource;
        await setDoc(workerRef, fallbackPayload);
        createdSelfieSource = undefined;
      } else {
        throw writeErr;
      }
    }
  } catch (error) {
    console.error('[LahoreTask][PartnerSubmit] Write to workers failed:', {
      path,
      projectId: firebaseProjectId,
      databaseId: firestoreDatabaseId,
      authUid: auth.currentUser?.uid || null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      frontLen: cleanFront?.length || 0,
      backLen: cleanBack?.length || 0,
      selfieLen: cleanSelfie?.length || 0,
      totalImageBytes:
        (cleanFront?.length || 0) + (cleanBack?.length || 0) + (cleanSelfie?.length || 0),
      code: (error as { code?: string })?.code || 'unknown',
      message: error instanceof Error ? error.message : String(error),
    });
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    uid,
    name: cleanName,
    phone: cleanPhone,
    specialty: cleanSpecialty,
    area: cleanArea,
    cnicNumber: cleanCnicNumber,
    payoutWallet: cleanPayoutWallet,
    active: false,
    verified: false,
    status: 'Pending Verification',
    cnicFrontUrl: cleanFront,
    cnicBackUrl: cleanBack,
    selfieUrl: cleanSelfie,
    selfieSource: createdSelfieSource,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Ensures a rules-compliant pending workers/{uid} document exists when a partner
 * logs in with missing worker records, without weakening security rules or
 * self-granting active/verified status (Admin approval creates activeWorkers/{uid}).
 */
export async function backfillPendingWorkerDocIfMissing(
  uid: string,
  profile: UserProfile,
  fallbackPhone?: string | null
): Promise<WorkerProfile | null> {
  const cleanUid = normalizeWorkerUid(auth.currentUser?.uid || uid);
  if (!cleanUid || !auth.currentUser) {
    console.warn('[LahoreTask][WorkerBackfill] Skipped: no authenticated Firebase user.', { uid });
    return null;
  }

  const workerRef = doc(db, 'workers', cleanUid);
  try {
    const existingSnap = await getDoc(workerRef);
    if (existingSnap.exists()) {
      return mapWorkerProfileDoc(existingSnap);
    }
  } catch (readErr) {
    console.error(`[LahoreTask][WorkerBackfill] getDoc workers/${cleanUid} failed:`, {
      uid: cleanUid,
      databaseId: firestoreDatabaseId,
      code: (readErr as { code?: string })?.code || 'unknown',
      message: readErr instanceof Error ? readErr.message : String(readErr),
    });
    throw readErr;
  }

  const defaultName = 'Service Partner';
  const rawName = (profile.fullName || auth.currentUser.displayName || '').trim();
  const cleanName = clampString(rawName || defaultName, 80) || defaultName;
  const rawPhone = (
    profile.phone ||
    fallbackPhone ||
    auth.currentUser.phoneNumber ||
    ''
  ).trim();
  const cleanPhone = rawPhone ? clampString(rawPhone, 30) : '';
  const cleanArea = (profile.address || '').trim()
    ? clampString(profile.address, 80)
    : 'Lahore';

  const createPayload: Record<string, unknown> = {
    uid: cleanUid,
    name: cleanName,
    specialty: 'General Handyman',
    area: cleanArea,
    active: false,
    verified: false,
    status: 'Pending Verification',
    rejectReason: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanPhone) {
    createPayload.phone = cleanPhone;
  }

  try {
    await setDoc(workerRef, createPayload);
    console.info('[LahoreTask][WorkerBackfill] Created workers doc', {
      path: `workers/${cleanUid}`,
      databaseId: firestoreDatabaseId,
      uid: cleanUid,
      phone: cleanPhone || null,
    });
  } catch (writeErr) {
    const code = (writeErr as { code?: string })?.code || 'unknown';
    const message = writeErr instanceof Error ? writeErr.message : String(writeErr);
    console.error(`[LahoreTask][WorkerBackfill] setDoc workers/${cleanUid} FAILED:`, {
      path: `workers/${cleanUid}`,
      databaseId: firestoreDatabaseId,
      uid: cleanUid,
      email: auth.currentUser.email || null,
      code,
      message,
      payloadKeys: Object.keys(createPayload),
    });
    throw new Error(`[${code}] Failed to create workers/${cleanUid}: ${message}`);
  }

  return {
    uid: cleanUid,
    name: cleanName,
    phone: cleanPhone || undefined,
    specialty: 'General Handyman',
    area: cleanArea,
    active: false,
    verified: false,
    status: 'Pending Verification',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function saveWorkerRecord(
  name: string,
  specialty?: string,
  customUid?: string,
  phone?: string,
  active = true,
  area?: string
): Promise<WorkerProfile> {
  const cleanName = clampString(name, 80);
  const cleanSpecialty = specialty ? clampString(specialty, 80) : '';
  const cleanPhone = phone ? clampString(phone, 30) : '';
  const cleanArea = area ? clampString(area, 80) : '';
  const trimmedUid = customUid ? clampString(customUid, 128) : '';

  if (!cleanName) {
    throw new Error('Partner name is required.');
  }
  if (trimmedUid && !/^[a-zA-Z0-9_-]+$/.test(trimmedUid)) {
    throw new Error('Partner UID can only contain letters, numbers, hyphens, and underscores.');
  }

  const workerId =
    trimmedUid || `wk-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
  const path = `workers/${workerId}`;
  const workerRef = doc(db, 'workers', workerId);

  try {
    const existingSnap = await getDoc(workerRef);
    const existingData = existingSnap.exists() ? existingSnap.data() : null;
    const initialStatus: WorkerVerificationStatus = active
      ? 'Verified & Active'
      : 'Pending Verification';
    const payload: Record<string, unknown> = {
      uid: workerId,
      name: cleanName,
      active,
      verified: active,
      status: initialStatus,
      createdAt: existingData ? existingData.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanPhone) {
      payload.phone = cleanPhone;
    } else if (existingData?.phone) {
      payload.phone = existingData.phone;
    }
    if (cleanSpecialty) {
      payload.specialty = cleanSpecialty;
    } else if (existingData?.specialty) {
      payload.specialty = existingData.specialty;
    }
    if (cleanArea) {
      payload.area = cleanArea;
    } else if (existingData?.area) {
      payload.area = existingData.area;
    }
    if (existingData?.cnicNumber) payload.cnicNumber = existingData.cnicNumber;
    if (existingData?.payoutWallet) payload.payoutWallet = existingData.payoutWallet;
    if (existingData?.adminNotes) payload.adminNotes = existingData.adminNotes;
    if (!active && existingData?.rejectReason) payload.rejectReason = existingData.rejectReason;
    if (existingData?.cnicFrontUrl) payload.cnicFrontUrl = existingData.cnicFrontUrl;
    if (existingData?.cnicBackUrl) payload.cnicBackUrl = existingData.cnicBackUrl;
    if (existingData?.selfieUrl) payload.selfieUrl = existingData.selfieUrl;

    await setDoc(workerRef, payload);

    const activeRef = doc(db, 'activeWorkers', workerId);
    if (active) {
      const existingActiveSnap = await getDoc(activeRef);
      const currentPendingCount = existingActiveSnap.exists()
        ? Number(existingActiveSnap.data().pendingJobsCount || 0)
        : 0;

      const dirPayload: Record<string, unknown> = {
        uid: workerId,
        name: cleanName,
        active: true,
        verified: true,
        pendingJobsCount: currentPendingCount,
        updatedAt: serverTimestamp(),
      };
      if (cleanPhone || existingData?.phone) {
        dirPayload.phone = cleanPhone || String(existingData?.phone);
      }
      if (cleanSpecialty || existingData?.specialty) {
        dirPayload.specialty = cleanSpecialty || String(existingData?.specialty);
      }
      if (cleanArea || existingData?.area) {
        dirPayload.area = cleanArea || String(existingData?.area);
      }
      if (existingData?.selfieUrl && String(existingData.selfieUrl).startsWith('https://')) {
        dirPayload.photoUrl = String(existingData.selfieUrl);
      }
      await setDoc(activeRef, dirPayload);
    } else {
      await deleteDoc(activeRef).catch(() => undefined);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    uid: workerId,
    name: cleanName,
    phone: cleanPhone || undefined,
    specialty: cleanSpecialty || undefined,
    area: cleanArea || undefined,
    active,
    verified: active,
    status: active ? 'Verified & Active' : 'Pending Verification',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function setWorkerApprovalStatus(
  worker: WorkerProfile,
  statusOrActive: WorkerVerificationStatus | boolean,
  options?: { rejectReason?: string; adminNotes?: string }
): Promise<void> {
  const nextStatus: WorkerVerificationStatus =
    typeof statusOrActive === 'boolean'
      ? statusOrActive
        ? 'Verified & Active'
        : 'Pending Verification'
      : statusOrActive;
  const isActive = nextStatus === 'Verified & Active';
  const cleanReason =
    nextStatus === 'Verified & Active'
      ? ''
      : nextStatus === 'Rejected / Blocked'
      ? clampString(
          options?.rejectReason ||
            'CNIC or Selfie photo is unclear. Please re-upload clear photos.',
          300
        )
      : options?.rejectReason
      ? clampString(options.rejectReason, 300)
      : '';

  const targetUid = normalizeWorkerUid(worker.uid);
  const sourceDocId = normalizeWorkerUid(worker.docId) || targetUid;
  const path = `workers/${targetUid} + activeWorkers/${targetUid}`;
  try {
    const updatePayload: Record<string, unknown> = {
      active: isActive,
      verified: isActive,
      status: nextStatus,
      rejectReason: cleanReason,
      updatedAt: serverTimestamp(),
    };
    if (options?.adminNotes !== undefined) {
      updatePayload.adminNotes = clampString(options.adminNotes, 500);
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'workers', sourceDocId), updatePayload);

    if (sourceDocId !== targetUid && targetUid) {
      const canonicalRef = doc(db, 'workers', targetUid);
      const canonicalSnap = await getDoc(canonicalRef);
      const safeName = clampString(worker.name || 'Service Partner', 80) || 'Service Partner';
      const canonicalPayload: Record<string, unknown> = {
        uid: targetUid,
        name: safeName,
        ...updatePayload,
        createdAt: canonicalSnap.exists()
          ? canonicalSnap.data().createdAt || serverTimestamp()
          : serverTimestamp(),
      };
      if (worker.phone && worker.phone.trim()) {
        canonicalPayload.phone = clampString(worker.phone, 30);
      }
      if (worker.specialty && worker.specialty.trim()) {
        canonicalPayload.specialty = clampString(worker.specialty, 80);
      }
      if (worker.area && worker.area.trim()) {
        canonicalPayload.area = clampString(worker.area, 80);
      }
      batch.set(canonicalRef, canonicalPayload, { merge: true });
    }

    const activeRef = doc(db, 'activeWorkers', targetUid);
    if (isActive) {
      const existingActiveSnap = await getDoc(activeRef);
      const currentPendingCount = existingActiveSnap.exists()
        ? Number(existingActiveSnap.data().pendingJobsCount || 0)
        : 0;

      const safeDirName = clampString(worker.name || 'Service Partner', 80) || 'Service Partner';
      const dirPayload: Record<string, unknown> = {
        uid: targetUid,
        name: safeDirName,
        active: true,
        verified: true,
        pendingJobsCount: currentPendingCount,
        updatedAt: serverTimestamp(),
      };
      if (worker.phone && worker.phone.trim()) {
        dirPayload.phone = clampString(worker.phone, 30);
      }
      if (worker.specialty && worker.specialty.trim()) {
        dirPayload.specialty = clampString(worker.specialty, 80);
      }
      if (worker.area && worker.area.trim()) {
        dirPayload.area = clampString(worker.area, 80);
      }
      if (
        worker.selfieUrl &&
        worker.selfieUrl.startsWith('https://') &&
        worker.selfieUrl.length <= 1000
      ) {
        dirPayload.photoUrl = worker.selfieUrl;
      }
      batch.set(activeRef, dirPayload);
    } else {
      batch.delete(activeRef);
    }

    await batch.commit();
  } catch (error) {
    console.error('[LahoreTask][AdminWorkerApproval] Failed to save worker status:', {
      workerUid: targetUid,
      sourceDocId,
      nextStatus,
      databaseId: firestoreDatabaseId,
      code: (error as { code?: string })?.code || 'unknown',
      message: error instanceof Error ? error.message : String(error),
    });
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateWorkerAdminNotes(
  uid: string,
  adminNotes: string
): Promise<void> {
  const cleanUid = uid.trim();
  if (!cleanUid) throw new Error('Invalid partner UID.');
  const path = `workers/${cleanUid}`;
  try {
    await updateDoc(doc(db, 'workers', cleanUid), {
      adminNotes: clampString(adminNotes, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePartnerSpecialtySkills(
  uid: string,
  nextSpecialty: string
): Promise<string> {
  const cleanUid = uid.trim();
  if (!cleanUid) throw new Error('Invalid partner UID.');
  const cleanSpecialty = nextSpecialty.trim();
  if (!cleanSpecialty) {
    throw new Error('Please select at least one skill.');
  }
  if (cleanSpecialty.length > SPECIALTY_MAX_LENGTH) {
    throw new Error(`Specialty must be ${SPECIALTY_MAX_LENGTH} characters or less.`);
  }
  const path = `workers/${cleanUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workers', cleanUid), {
      specialty: cleanSpecialty,
      updatedAt: serverTimestamp(),
    });
    const activeRef = doc(db, 'activeWorkers', cleanUid);
    const activeSnap = await getDoc(activeRef);
    if (activeSnap.exists()) {
      batch.update(activeRef, {
        specialty: cleanSpecialty,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return cleanSpecialty;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeWorkerRecord(uid: string): Promise<void> {
  const cleanUid = uid.trim();
  if (!cleanUid) {
    throw new Error('Invalid partner UID.');
  }
  const path = `workers/${cleanUid}`;
  try {
    const workerDocIds = new Set<string>([cleanUid]);
    const activeWorkerDocIds = new Set<string>([cleanUid]);

    const [workerMatches, activeMatches] = await Promise.all([
      getDocs(query(collection(db, 'workers'), where('uid', '==', cleanUid), limit(20))),
      getDocs(query(collection(db, 'activeWorkers'), where('uid', '==', cleanUid), limit(20))),
    ]);

    workerMatches.forEach((docSnap) => workerDocIds.add(docSnap.id));
    activeMatches.forEach((docSnap) => activeWorkerDocIds.add(docSnap.id));

    const batch = writeBatch(db);
    workerDocIds.forEach((docId) => batch.delete(doc(db, 'workers', docId)));
    activeWorkerDocIds.forEach((docId) => batch.delete(doc(db, 'activeWorkers', docId)));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CreateBookingPayload {
  customerName: string;
  customerPhone: string;
  area?: string;
  assignedWorker?: string;
  assignedWorkerUid?: string;
  assignedWorkerPhone?: string;
  assignedWorkerVerified?: boolean;
  workerAssignmentStatus?: WorkerAssignmentStatus;
  categoryId: BookingRecord['categoryId'];
  categoryName: string;
  serviceId: string;
  serviceName: string;
  price: number;
  priceUnit?: string;
  advanceAmount?: number;
  remainingCashAmount?: number;
  transactionId?: string;
  paymentMethod: PaymentMethod;
  paymentAccount?: string;
  paymentStatus: PaymentStatus;
  date: string;
  timeSlot: string;
  address: string;
  notes: string;
  packageWeightKg?: number;
  distanceKm?: number;
  pickupArea?: string;
  dropArea?: string;
}

export async function createBookingRecord(
  uid: string,
  payload: CreateBookingPayload
): Promise<BookingRecord> {
  const bookingId = `bk-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
  const refCode = `GS-${Math.floor(1000 + Math.random() * 9000)}`;
  const path = `bookings/${bookingId}`;
  const isCourierInstant = payload.categoryId === 'courier';

  let chosenWorkerName = payload.assignedWorker
    ? clampString(payload.assignedWorker, 80)
    : '';
  let chosenWorkerUid = payload.assignedWorkerUid
    ? clampString(payload.assignedWorkerUid, 128)
    : undefined;
  let chosenWorkerPhone = payload.assignedWorkerPhone
    ? clampString(payload.assignedWorkerPhone, 30)
    : undefined;
  let chosenWorkerVerified = payload.assignedWorkerVerified;
  let workerAssignmentStatus: WorkerAssignmentStatus =
    payload.workerAssignmentStatus || 'Assigned';

  const [availableWorkers, slotRecords] = await Promise.all([
    fetchActiveWorkersList(),
    fetchBookedSlotsForCategory(payload.categoryId),
  ]);

  const busyWorkerUidsForSlot = new Set(
    slotRecords
      .filter(
        (s) => s.date === payload.date && s.timeSlot === payload.timeSlot && s.bookedCount >= 1
      )
      .map((s) => s.workerUid)
  );

  const categoryWorkers = availableWorkers.filter(
    (w) => w.active && matchesCategorySpecialty(w.specialty, payload.categoryId)
  );
  const matchingPool = categoryWorkers.filter((w) =>
    matchesWorkerArea(w.area, payload.pickupArea || payload.area)
  );

  const courierFallbackPool = isCourierInstant
    ? matchingPool.length > 0
      ? matchingPool
      : categoryWorkers.length > 0
      ? categoryWorkers
      : availableWorkers.filter((w) => w.active)
    : matchingPool;

  if (courierFallbackPool.length === 0) {
    // Launch-friendly fallback if no active worker exists
    chosenWorkerName = '';
    chosenWorkerUid = undefined;
    chosenWorkerPhone = undefined;
    chosenWorkerVerified = undefined;
    workerAssignmentStatus = 'Pending Admin Confirmation';
  } else if (!chosenWorkerName) {
    const freePool = courierFallbackPool.filter((w) => !busyWorkerUidsForSlot.has(w.uid));
    const pickPool = isCourierInstant
      ? freePool.length > 0
        ? freePool
        : courierFallbackPool
      : freePool;
    if (pickPool.length > 0) {
      const sorted = [...pickPool].sort((a, b) => {
        if (isCourierInstant) {
          const aAreaMatch = matchesWorkerArea(a.area, payload.pickupArea || payload.area) ? 0 : 1;
          const bAreaMatch = matchesWorkerArea(b.area, payload.pickupArea || payload.area) ? 0 : 1;
          if (aAreaMatch !== bAreaMatch) return aAreaMatch - bAreaMatch;
        }
        const diff = (a.pendingJobsCount ?? 0) - (b.pendingJobsCount ?? 0);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      });
      const picked = sorted[0];
      if (picked && picked.name) {
        chosenWorkerName = clampString(picked.name, 80);
        chosenWorkerUid = picked.uid;
        chosenWorkerPhone = picked.phone ? clampString(picked.phone, 30) : undefined;
        chosenWorkerVerified = picked.verified ?? picked.active;
        workerAssignmentStatus = 'Assigned';
      }
    } else {
      chosenWorkerName = '';
      chosenWorkerUid = undefined;
      chosenWorkerPhone = undefined;
      chosenWorkerVerified = undefined;
      workerAssignmentStatus =
        payload.workerAssignmentStatus === 'Pending Admin Confirmation'
          ? 'Pending Admin Confirmation'
          : 'Pending Confirmation / Auto-Assign Queue';
    }
  } else {
    const matched = chosenWorkerUid
      ? availableWorkers.find((w) => w.uid === chosenWorkerUid)
      : await resolveActiveWorkerByName(chosenWorkerName);
    if (matched) {
      chosenWorkerUid = matched.uid;
      chosenWorkerPhone = chosenWorkerPhone || matched.phone;
      chosenWorkerVerified = matched.verified ?? matched.active;
    }
    if (!isCourierInstant && chosenWorkerUid && busyWorkerUidsForSlot.has(chosenWorkerUid)) {
      chosenWorkerName = '';
      chosenWorkerUid = undefined;
      chosenWorkerPhone = undefined;
      chosenWorkerVerified = undefined;
      workerAssignmentStatus = 'Pending Confirmation / Auto-Assign Queue';
    } else {
      workerAssignmentStatus = 'Assigned';
    }
  }

  const rawTxn = payload.transactionId ? clampString(payload.transactionId, 60) : '';
  const cleanTxnId =
    isCourierInstant && rawTxn.length < 4
      ? `COURIER-${refCode}`
      : rawTxn;
  if (!isCourierInstant && cleanTxnId.length < 4) {
    throw new Error(
      'Please enter your JazzCash / EasyPaisa Transaction ID to pay the 20% escrow advance online.'
    );
  }

  const safePaymentMethod: PaymentMethod =
    payload.paymentMethod === 'JazzCash' || payload.paymentMethod === 'EasyPaisa'
      ? payload.paymentMethod
      : 'Direct Transfer to Admin JazzCash/EasyPaisa';

  const safePrice = Math.max(0, Math.min(10000000, Number(payload.price)));
  const advanceAmt =
    payload.advanceAmount !== undefined
      ? Math.max(0, Math.min(safePrice, Math.round(payload.advanceAmount)))
      : Math.round(safePrice * 0.2);
  const remainingAmt =
    payload.remainingCashAmount !== undefined
      ? Math.max(0, Math.min(safePrice, Math.round(payload.remainingCashAmount)))
      : Math.max(0, safePrice - advanceAmt);

  const normalizedPhone = getAuthenticatedCustomerPhone(
    auth.currentUser,
    payload.customerPhone
  );
  const initialPaymentStatus: PaymentStatus = isCourierInstant ? 'Paid' : 'Pending';

  const docData: Record<string, unknown> = {
    userId: uid,
    customerName: clampString(payload.customerName || 'LahoreTask Client', 80),
    customerPhone: clampString(normalizedPhone || payload.customerPhone || '', 30),
    workerAssignmentStatus,
    workerProgress: 'Pending',
    referenceCode: refCode,
    categoryId: payload.categoryId,
    categoryName: clampString(payload.categoryName, 60),
    serviceId: clampString(payload.serviceId, 60),
    serviceName: clampString(payload.serviceName, 100),
    price: safePrice,
    advanceAmount: advanceAmt,
    remainingCashAmount: remainingAmt,
    transactionId: cleanTxnId,
    paymentMethod: safePaymentMethod,
    paymentStatus: initialPaymentStatus,
    date: clampString(payload.date, 10),
    timeSlot: clampString(payload.timeSlot, 20),
    address: clampString(payload.address, 200),
    notes: clampString(payload.notes, 400),
    status: 'Upcoming',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (normalizedPhone) {
    docData.phone = clampString(normalizedPhone, 30);
  }
  if (chosenWorkerName) {
    docData.assignedWorker = chosenWorkerName;
    docData.workerName = chosenWorkerName;
  }
  if (chosenWorkerUid) {
    docData.assignedWorkerUid = chosenWorkerUid;
    docData.workerId = chosenWorkerUid;
    docData.assignedWorkerVerified = Boolean(chosenWorkerVerified ?? true);
  }
  if (chosenWorkerPhone) {
    docData.workerPhone = chosenWorkerPhone;
    docData.assignedWorkerPhone = chosenWorkerPhone;
  }
  if (payload.packageWeightKg !== undefined) {
    docData.packageWeightKg = Number(payload.packageWeightKg);
  }
  if (payload.distanceKm !== undefined) {
    docData.distanceKm = Number(payload.distanceKm);
  }
  if (payload.pickupArea) {
    docData.pickupArea = clampString(payload.pickupArea, 80);
  }
  if (payload.dropArea) {
    docData.dropArea = clampString(payload.dropArea, 80);
  }
  if (payload.priceUnit) {
    docData.priceUnit = clampString(payload.priceUnit, 20);
  }
  if (payload.paymentAccount && payload.paymentAccount.trim()) {
    docData.paymentAccount = clampString(payload.paymentAccount, 30);
  }

  try {
    await setDoc(doc(db, 'bookings', bookingId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  if (chosenWorkerUid) {
    await Promise.all([
      adjustWorkerPendingCount(chosenWorkerUid, chosenWorkerName, 1),
      adjustBookedSlotCount(
        chosenWorkerUid,
        payload.categoryId,
        docData.date as string,
        docData.timeSlot as string,
        1
      ),
    ]);
  }

  return {
    id: bookingId,
    userId: uid,
    customerName: String(docData.customerName),
    customerPhone: String(docData.customerPhone),
    workerId: chosenWorkerUid,
    workerName: chosenWorkerName || undefined,
    workerPhone: chosenWorkerPhone,
    assignedWorker: chosenWorkerName || undefined,
    assignedWorkerUid: chosenWorkerUid,
    assignedWorkerPhone: chosenWorkerPhone,
    assignedWorkerVerified:
      typeof docData.assignedWorkerVerified === 'boolean'
        ? docData.assignedWorkerVerified
        : undefined,
    workerAssignmentStatus,
    workerProgress: 'Pending',
    packageWeightKg: payload.packageWeightKg,
    distanceKm: payload.distanceKm,
    pickupArea: payload.pickupArea,
    dropArea: payload.dropArea,
    referenceCode: refCode,
    categoryId: payload.categoryId,
    categoryName: String(docData.categoryName),
    serviceId: String(docData.serviceId),
    serviceName: String(docData.serviceName),
    price: safePrice,
    priceUnit: payload.priceUnit,
    advanceAmount: advanceAmt,
    remainingCashAmount: remainingAmt,
    transactionId: cleanTxnId,
    paymentMethod: safePaymentMethod,
    paymentAccount: payload.paymentAccount,
    paymentStatus: initialPaymentStatus,
    date: String(docData.date),
    timeSlot: String(docData.timeSlot),
    address: String(docData.address),
    notes: String(docData.notes),
    status: 'Upcoming',
    createdAt: new Date().toISOString(),
  };
}

export async function cancelBookingRecord(bookingId: string): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    const ref = doc(db, 'bookings', bookingId);
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : null;

    await updateDoc(ref, {
      status: 'Cancelled',
      updatedAt: serverTimestamp(),
    });

    if (prev && prev.status === 'Upcoming') {
      await Promise.all([
        adjustWorkerPendingCount(
          prev.assignedWorkerUid ? String(prev.assignedWorkerUid) : undefined,
          prev.assignedWorker ? String(prev.assignedWorker) : undefined,
          -1
        ),
        adjustBookedSlotCount(
          prev.assignedWorkerUid ? String(prev.assignedWorkerUid) : undefined,
          prev.categoryId ? (String(prev.categoryId) as CategoryId) : undefined,
          prev.date ? String(prev.date) : undefined,
          prev.timeSlot ? String(prev.timeSlot) : undefined,
          -1
        ),
      ]);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitCustomerFeedback(
  bookingId: string,
  rating: number,
  review: string
): Promise<void> {
  const path = `bookings/${bookingId}`;
  const cleanRating = Math.min(5, Math.max(1, Math.round(rating)));
  const cleanReview = clampString(review, 500);

  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      customerRating: cleanRating,
      customerReview: cleanReview,
      feedbackSubmittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateWorkerProgress(
  bookingId: string,
  workerProgress: WorkerProgress
): Promise<void> {
  const path = `bookings/${bookingId}`;
  const ref = doc(db, 'bookings', bookingId);
  const updates: Record<string, unknown> = {
    workerProgress,
    workerUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (workerProgress === 'Job Completed') {
    updates.status = 'Completed';
  }

  try {
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : null;

    await updateDoc(ref, updates);

    if (workerProgress === 'Job Completed' && prev && prev.status === 'Upcoming') {
      await Promise.all([
        adjustWorkerPendingCount(
          prev.assignedWorkerUid ? String(prev.assignedWorkerUid) : undefined,
          prev.assignedWorker ? String(prev.assignedWorker) : undefined,
          -1
        ),
        adjustBookedSlotCount(
          prev.assignedWorkerUid ? String(prev.assignedWorkerUid) : undefined,
          prev.categoryId ? (String(prev.categoryId) as CategoryId) : undefined,
          prev.date ? String(prev.date) : undefined,
          prev.timeSlot ? String(prev.timeSlot) : undefined,
          -1
        ),
      ]);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateBookingRecord(
  bookingId: string,
  updates: {
    status?: BookingStatus;
    paymentStatus?: PaymentStatus;
    assignedWorker?: string;
    assignedWorkerUid?: string;
    assignedWorkerPhone?: string;
    assignedWorkerVerified?: boolean;
    workerAssignmentStatus?: WorkerAssignmentStatus;
    workerProgress?: WorkerProgress;
    adminNotes?: string;
    flaggedIssue?: boolean;
  }
): Promise<void> {
  const path = `bookings/${bookingId}`;
  const ref = doc(db, 'bookings', bookingId);
  const cleanUpdates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.status !== undefined) {
    cleanUpdates.status = updates.status;
  }
  if (updates.paymentStatus !== undefined) {
    cleanUpdates.paymentStatus = updates.paymentStatus;
  }
  if (updates.adminNotes !== undefined) {
    cleanUpdates.adminNotes = clampString(updates.adminNotes, 500);
  }
  if (updates.flaggedIssue !== undefined) {
    cleanUpdates.flaggedIssue = Boolean(updates.flaggedIssue);
  }
  if (updates.assignedWorker !== undefined) {
    const cleanWorker = clampString(updates.assignedWorker, 80);
    cleanUpdates.assignedWorker = cleanWorker;
    cleanUpdates.workerName = cleanWorker;
    if (cleanWorker) {
      cleanUpdates.workerAssignmentStatus = updates.workerAssignmentStatus || 'Confirmed by Admin';
    } else {
      cleanUpdates.workerAssignmentStatus = 'Pending Admin Confirmation';
    }
    const resolvedPhoneInput = updates.assignedWorkerPhone
      ? clampString(updates.assignedWorkerPhone, 30)
      : '';
    if (updates.assignedWorkerUid) {
      const cleanUid = clampString(updates.assignedWorkerUid, 128);
      cleanUpdates.assignedWorkerUid = cleanUid;
      cleanUpdates.workerId = cleanUid;
      cleanUpdates.assignedWorkerVerified = Boolean(updates.assignedWorkerVerified ?? true);
      if (resolvedPhoneInput) {
        cleanUpdates.workerPhone = resolvedPhoneInput;
        cleanUpdates.assignedWorkerPhone = resolvedPhoneInput;
      }
    } else if (cleanWorker) {
      const matched = await resolveActiveWorkerByName(cleanWorker);
      if (matched) {
        cleanUpdates.assignedWorkerUid = matched.uid;
        cleanUpdates.workerId = matched.uid;
        cleanUpdates.assignedWorkerVerified = Boolean(matched.verified ?? matched.active);
        const matchedPhone = resolvedPhoneInput || (matched.phone ? clampString(matched.phone, 30) : '');
        if (matchedPhone) {
          cleanUpdates.workerPhone = matchedPhone;
          cleanUpdates.assignedWorkerPhone = matchedPhone;
        }
      } else {
        cleanUpdates.assignedWorkerVerified = false;
      }
    } else {
      cleanUpdates.workerId = '';
      cleanUpdates.workerPhone = '';
      cleanUpdates.assignedWorkerPhone = '';
      cleanUpdates.assignedWorkerVerified = false;
    }
  } else if (updates.workerAssignmentStatus !== undefined) {
    cleanUpdates.workerAssignmentStatus = updates.workerAssignmentStatus;
  }
  if (updates.workerProgress !== undefined) {
    cleanUpdates.workerProgress = updates.workerProgress;
    cleanUpdates.workerUpdatedAt = serverTimestamp();
    if (updates.workerProgress === 'Job Completed' && updates.status === undefined) {
      cleanUpdates.status = 'Completed';
    }
  }

  try {
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : null;

    const effectivePaymentStatus =
      updates.paymentStatus ?? (prev?.paymentStatus as PaymentStatus | undefined);
    if (
      updates.assignedWorker !== undefined &&
      updates.assignedWorker.trim() !== '' &&
      effectivePaymentStatus !== 'Paid'
    ) {
      throw new Error(
        'Please verify payment and mark as Paid before assigning a partner.'
      );
    }

    await updateDoc(ref, cleanUpdates);

    if (prev) {
      const prevStatus = String(prev.status || 'Upcoming');
      const nextStatus = String(cleanUpdates.status || prevStatus);
      const prevWorkerUid = prev.assignedWorkerUid ? String(prev.assignedWorkerUid) : undefined;
      const prevWorkerName = prev.assignedWorker ? String(prev.assignedWorker) : undefined;
      const nextWorkerName =
        updates.assignedWorker !== undefined
          ? clampString(updates.assignedWorker, 80)
          : prevWorkerName;
      const nextWorkerUid =
        cleanUpdates.assignedWorkerUid !== undefined
          ? String(cleanUpdates.assignedWorkerUid)
          : updates.assignedWorker !== undefined
          ? undefined
          : prevWorkerUid;
      const categoryId = prev.categoryId ? (String(prev.categoryId) as CategoryId) : undefined;
      const dateStr = prev.date ? String(prev.date) : undefined;
      const slotStr = prev.timeSlot ? String(prev.timeSlot) : undefined;

      if (prevStatus === 'Upcoming' && nextStatus !== 'Upcoming') {
        await Promise.all([
          adjustWorkerPendingCount(prevWorkerUid, prevWorkerName, -1),
          adjustBookedSlotCount(prevWorkerUid, categoryId, dateStr, slotStr, -1),
        ]);
      } else if (prevStatus !== 'Upcoming' && nextStatus === 'Upcoming') {
        await Promise.all([
          adjustWorkerPendingCount(nextWorkerUid, nextWorkerName, 1),
          adjustBookedSlotCount(nextWorkerUid, categoryId, dateStr, slotStr, 1),
        ]);
      } else if (
        prevStatus === 'Upcoming' &&
        nextStatus === 'Upcoming' &&
        (prevWorkerName || '') !== (nextWorkerName || '')
      ) {
        await Promise.all([
          adjustWorkerPendingCount(prevWorkerUid, prevWorkerName, -1),
          adjustBookedSlotCount(prevWorkerUid, categoryId, dateStr, slotStr, -1),
          adjustWorkerPendingCount(nextWorkerUid, nextWorkerName, 1),
          adjustBookedSlotCount(nextWorkerUid, categoryId, dateStr, slotStr, 1),
        ]);
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('mark as Paid')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeBookingRecord(bookingId: string): Promise<void> {
  const cleanId = typeof bookingId === 'string' ? bookingId.trim() : '';
  if (!cleanId || cleanId.includes('/')) {
    throw new Error('Invalid booking ID. Unable to delete booking.');
  }
  const path = `bookings/${cleanId}`;
  try {
    const ref = doc(db, 'bookings', cleanId);
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : null;

    await deleteDoc(ref);

    if (prev && prev.status === 'Upcoming') {
      await Promise.all([
        adjustWorkerPendingCount(
          prev.assignedWorkerUid ? String(prev.assignedWorkerUid) : undefined,
          prev.assignedWorker ? String(prev.assignedWorker) : undefined,
          -1
        ).catch(() => undefined),
        adjustBookedSlotCount(
          prev.assignedWorkerUid ? String(prev.assignedWorkerUid) : undefined,
          prev.categoryId ? (String(prev.categoryId) as CategoryId) : undefined,
          prev.date ? String(prev.date) : undefined,
          prev.timeSlot ? String(prev.timeSlot) : undefined,
          -1
        ).catch(() => undefined),
      ]);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function deleteAllDocsInCollection(collectionName: string): Promise<number> {
  let deletedCount = 0;
  // Loop in bounded batches so all documents are removed safely within Firestore batch limits
  while (true) {
    const snap = await getDocs(query(collection(db, collectionName), limit(200)));
    if (snap.empty) {
      break;
    }
    const batch = writeBatch(db);
    snap.docs.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    await batch.commit();
    deletedCount += snap.size;
    if (snap.size < 200) {
      break;
    }
  }
  return deletedCount;
}

export async function adminClearAllDemoData(): Promise<{
  deletedBookings: number;
  deletedWorkers: number;
}> {
  let deletedBookings = 0;
  let deletedWorkers = 0;

  try {
    deletedBookings = await deleteAllDocsInCollection('bookings');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'bookings');
  }

  try {
    deletedWorkers = await deleteAllDocsInCollection('workers');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'workers');
  }

  try {
    await deleteAllDocsInCollection('activeWorkers');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'activeWorkers');
  }

  try {
    await deleteAllDocsInCollection('bookedSlots');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'bookedSlots');
  }

  return { deletedBookings, deletedWorkers };
}

export async function saveAdminFcmToken(uid: string, token: string): Promise<void> {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const cleanToken = clampString(token, 512);
  if (!cleanUid || cleanToken.length < 20) return;

  // Produce a deterministic, Firestore-doc-ID-safe hash suffix
  let hash = 0;
  for (let i = 0; i < cleanToken.length; i += 1) {
    hash = (hash * 31 + cleanToken.charCodeAt(i)) >>> 0;
  }
  const docId = `${cleanUid}_${hash.toString(36)}`;
  const path = `adminFcmTokens/${docId}`;
  const isMobile =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

  try {
    await setDoc(
      doc(db, 'adminFcmTokens', docId),
      {
        uid: cleanUid,
        token: cleanToken,
        platform: isMobile ? 'mobile-web' : 'desktop-web',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    // Do not crash Admin Panel if token write is denied or offline before rules are published
    if (isOfflineOrUnavailableError(error)) return;
    console.warn(`Unable to persist ${path}`, error);
  }
}

