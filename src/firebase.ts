import { initializeApp, setLogLevel as setFirebaseAppLogLevel } from 'firebase/app';
import {
  Auth,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth';
import {
  Firestore,
  getFirestore,
  initializeFirestore,
  setLogLevel as setFirestoreLogLevel,
} from 'firebase/firestore';

import firebaseAppletConfig from '../firebase-applet-config.json';

setFirebaseAppLogLevel('silent');
setFirestoreLogLevel('silent');

// Silence transient connection retry messages from @firebase/firestore in preview environments
if (typeof window !== 'undefined') {
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    const first = typeof args[0] === 'string' ? args[0] : '';
    if (
      first.includes('@firebase/firestore') &&
      (first.includes('Could not reach Cloud Firestore backend') ||
        first.includes('offline mode') ||
        first.includes('Connection failed') ||
        first.includes('code=unavailable'))
    ) {
      console.info('[LahoreTask][FirestoreConnection] Transient backend retry:', ...args);
      return;
    }
    origError.apply(console, args);
  };
}

const resolvedFirebaseConfig = {
  apiKey: firebaseAppletConfig.apiKey.trim(),
  authDomain: firebaseAppletConfig.authDomain.trim(),
  projectId: firebaseAppletConfig.projectId.trim(),
  storageBucket: firebaseAppletConfig.storageBucket.trim(),
  messagingSenderId: firebaseAppletConfig.messagingSenderId.trim(),
  appId: firebaseAppletConfig.appId.trim(),
};

const requiredConfigEntries = [
  ['apiKey', resolvedFirebaseConfig.apiKey],
  ['authDomain', resolvedFirebaseConfig.authDomain],
  ['projectId', resolvedFirebaseConfig.projectId],
  ['storageBucket', resolvedFirebaseConfig.storageBucket],
  ['messagingSenderId', resolvedFirebaseConfig.messagingSenderId],
  ['appId', resolvedFirebaseConfig.appId],
] as const;

export const missingFirebaseEnvVars: string[] = requiredConfigEntries
  .filter(([, value]) => typeof value !== 'string' || value.trim().length === 0)
  .map(([key]) => key);

export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;

export const firebaseConfigError: string | null = isFirebaseConfigured
  ? null
  : `Firebase is not configured. Missing config fields: ${missingFirebaseEnvVars.join(', ')}.`;

const app = initializeApp(resolvedFirebaseConfig);

const targetDatabaseId = '(default)';

const firestoreSettings = {
  ...(typeof window !== 'undefined'
    ? {
        experimentalAutoDetectLongPolling: true,
        useFetchStreams: false,
      }
    : {}),
  ignoreUndefinedProperties: true,
};

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(app, firestoreSettings);
} catch {
  dbInstance = getFirestore(app);
}

export const firebaseApp = app;
export const db = dbInstance;
let authInstance: Auth;
try {
  authInstance = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch {
  authInstance = getAuth(app);
}
export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const firebaseProjectId = resolvedFirebaseConfig.projectId;
export const firestoreDatabaseId = targetDatabaseId;

export function extractFirestoreErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || 'Unknown Firestore error');
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as {
        error?: string;
        operationType?: string;
        path?: string | null;
      };
      if (parsed?.error) {
        const ctx = parsed.path ? ` (${parsed.operationType || 'op'} ${parsed.path})` : '';
        return `${parsed.error}${ctx}`;
      }
    } catch {
      // Fall through to raw string
    }
  }
  return raw;
}

async function isFirebaseConfigEndpointValid(): Promise<boolean | null> {
  if (!isFirebaseConfigured || typeof fetch !== 'function') return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? globalThis.setTimeout(() => controller.abort(), 8000) : null;
  try {
    const url =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(resolvedFirebaseConfig.projectId)}` +
      `/databases/${encodeURIComponent(targetDatabaseId)}` +
      `/documents/test/connection?key=${encodeURIComponent(resolvedFirebaseConfig.apiKey)}`;
    const response = await fetch(url, {
      method: 'GET',
      signal: controller?.signal,
    });
    // 200 (found) or 403 (PERMISSION_DENIED by security rules) confirms the project & default DB exist
    if (response.status === 200 || response.status === 403) {
      return true;
    }
    if (response.status === 400 || response.status === 404) {
      return false;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timeoutId !== null) {
      globalThis.clearTimeout(timeoutId);
    }
  }
}

async function testConnection() {
  if (!isFirebaseConfigured) {
    console.error(firebaseConfigError);
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  // Use the lightweight REST endpoint check on boot instead of getDocFromServer(),
  // avoiding unnecessary 10-second WebChannel backend timeouts during startup.
  const endpointValid = await isFirebaseConfigEndpointValid();
  if (endpointValid === false) {
    console.error(
      `Please check your Firebase configuration for project "${resolvedFirebaseConfig.projectId}".`
    );
  }
}
void testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
