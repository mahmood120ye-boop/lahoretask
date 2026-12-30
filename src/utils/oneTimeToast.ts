const TOAST_STORAGE_PREFIX = 'lahoretask_seen_toasts_v1:';
const MAX_STORED_TOAST_KEYS = 150;

const inMemorySeenByUid = new Map<string, string[]>();

function readSeenList(uid: string): string[] {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return [];
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(`${TOAST_STORAGE_PREFIX}${cleanUid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
        }
      }
    } catch {
      // fall through to in-memory cache
    }
  }
  return inMemorySeenByUid.get(cleanUid) || [];
}

function writeSeenList(uid: string, list: string[]): void {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return;
  const trimmed = list.slice(-MAX_STORED_TOAST_KEYS);
  inMemorySeenByUid.set(cleanUid, trimmed);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(`${TOAST_STORAGE_PREFIX}${cleanUid}`, JSON.stringify(trimmed));
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }
}

export function hasSeenToastEvent(uid: string | undefined, eventKey: string): boolean {
  if (!uid || !eventKey) return true;
  const list = readSeenList(uid);
  return list.includes(eventKey);
}

export function markToastEventSeen(
  uid: string | undefined,
  eventKeys: string | string[]
): void {
  if (!uid) return;
  const keys = Array.isArray(eventKeys) ? eventKeys : [eventKeys];
  const validKeys = keys.map((k) => k.trim()).filter(Boolean);
  if (validKeys.length === 0) return;

  const existing = readSeenList(uid);
  const existingSet = new Set(existing);
  let changed = false;
  validKeys.forEach((key) => {
    if (!existingSet.has(key)) {
      existingSet.add(key);
      existing.push(key);
      changed = true;
    }
  });
  if (changed) {
    writeSeenList(uid, existing);
  }
}

export function resetInMemorySeenToastsForTest(uid?: string): void {
  if (uid) {
    inMemorySeenByUid.delete(uid.trim());
  } else {
    inMemorySeenByUid.clear();
  }
}
