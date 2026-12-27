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

const requiredEnvEntries = [
  ['VITE_FIREBASE_API_KEY', (import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyClLnr9OeAN11nMteRhNZV_-JY2xA195po')],
  ['VITE_FIREBASE_AUTH_DOMAIN', (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'ai-studio-applet-webapp-c0d04.firebaseapp.com')],
  ['VITE_FIREBASE_PROJECT_ID', (import.meta.env.VITE_FIREBASE_PROJECT_ID || 'ai-studio-applet-webapp-c0d04')],
  ['VITE_FIREBASE_STORAGE_BUCKET', (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'ai-studio-applet-webapp-c0d04.firebasestorage.app')],
  ['VITE_FIREBASE_MESSAGING_SENDER_ID', (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '819197397868')],
  ['VITE_FIREBASE_APP_ID', (import.meta.env.VITE_FIREBASE_APP_ID || '1:819197397868:web:9d6c157042dfd37956c149')],
] as const;

export const missingFirebaseEnvVars: string[] = requiredEnvEntries
  .filter(([, value]) => typeof value !== 'string' || value.trim().length === 0)
  .map(([key]) => key);

export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;

export const firebaseConfigError: string | null = isFirebaseConfigured
  ? null
  : `Firebase is not configured. Missing environment variables: ${missingFirebaseEnvVars.join(', ')}.`;

const envFirebaseConfig = {
  apiKey: ((import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyClLnr9OeAN11nMteRhNZV_-JY2xA195po') || '').trim(),
  authDomain: ((import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'ai-studio-applet-webapp-c0d04.firebaseapp.com') || '').trim(),
  projectId: ((import.meta.env.VITE_FIREBASE_PROJECT_ID || 'ai-studio-applet-webapp-c0d04') || '').trim(),
  storageBucket: ((import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'ai-studio-applet-webapp-c0d04.firebasestorage.app') || '').trim(),
  messagingSenderId: ((import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '819197397868') || '').trim(),
  appId: ((import.meta.env.VITE_FIREBASE_APP_ID || '1:819197397868:web:9d6c157042dfd37956c149') || '').trim(),
};

const appConfig = isFirebaseConfigured
  ? envFirebaseConfig
  : {
      apiKey: envFirebaseConfig.apiKey || 'MISSING_VITE_FIREBASE_API_KEY',
      authDomain: envFirebaseConfig.authDomain || 'missing-firebase-config.invalid',
      projectId: envFirebaseConfig.projectId || 'missing-firebase-config',
      storageBucket: envFirebaseConfig.storageBucket || 'missing-firebase-config.invalid',
      messagingSenderId: envFirebaseConfig.messagingSenderId || '0',
      appId: envFirebaseConfig.appId || '1:0:web:missing',
    };

const app = initializeApp(appConfig);

const targetDatabaseId =
  envFirebaseConfig.projectId === 'ai-studio-applet-webapp-c0d04'
    ? 'ai-studio-getserve-2261207a-a328-4888-80f3-8ab39cf26700'
    : (import.meta.env.VITE_FIRESTORE_DATABASE_ID || '(default)').trim();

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
  if (targetDatabaseId && targetDatabaseId !== '(default)') {
    dbInstance = initializeFirestore(app, firestoreSettings, targetDatabaseId);
  } else {
    dbInstance = initializeFirestore(app, firestoreSettings);
  }
} catch {
  dbInstance = getFirestore(app, targetDatabaseId !== '(default)' ? targetDatabaseId : undefined);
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
export const firebaseProjectId = envFirebaseConfig.projectId;
export const firestoreDatabaseId = targetDatabaseId || '(default)';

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
    const dbId = targetDatabaseId || '(default)';
    const url =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(envFirebaseConfig.projectId)}` +
      `/databases/${encodeURIComponent(dbId)}` +
      `/documents/test/connection?key=${encodeURIComponent(envFirebaseConfig.apiKey)}`;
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
      `Please check your Firebase configuration for project "${envFirebaseConfig.projectId}".`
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
