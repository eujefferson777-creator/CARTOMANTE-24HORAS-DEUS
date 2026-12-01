import { initializeApp } from 'firebase/app';
import { Analytics, getAnalytics, isSupported } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

const resolvedConfig = {
  ...firebaseConfig,
  measurementId: firebaseConfig.measurementId || 'G-9KHWNFJWPH',
};

const app = initializeApp(resolvedConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const storage = getStorage(app);

export const FIRESTORE_CONSOLE_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

let quotaExceededFlag = false;
let quotaLoggedOnce = false;
const quotaListeners = new Set<(exceeded: boolean) => void>();

export function isQuotaExceededError(error: unknown): boolean {
  if (!error) return false;
  const maybeCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    maybeCode.includes('resource-exhausted') ||
    /resource-exhausted|quota limit exceeded|quota exceeded/i.test(msg)
  );
}

export function isFirestoreQuotaExceeded(): boolean {
  return quotaExceededFlag;
}

export function markFirestoreQuotaExceeded(): void {
  if (quotaExceededFlag) return;
  quotaExceededFlag = true;
  quotaListeners.forEach((cb) => {
    try {
      cb(true);
    } catch {
      // ignore listener error
    }
  });
}

export function clearFirestoreQuotaExceeded(): void {
  if (!quotaExceededFlag) return;
  quotaExceededFlag = false;
  quotaLoggedOnce = false;
  quotaListeners.forEach((cb) => {
    try {
      cb(false);
    } catch {
      // ignore listener error
    }
  });
}

export function subscribeFirestoreQuota(listener: (exceeded: boolean) => void): () => void {
  quotaListeners.add(listener);
  if (quotaExceededFlag) {
    listener(true);
  }
  return () => {
    quotaListeners.delete(listener);
  };
}

export let analytics: Analytics | null = null;
if (typeof window !== 'undefined' && resolvedConfig.measurementId) {
  isSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {});
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

export const ADMIN_EMAIL = 'eujefferson777@gmail.com';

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

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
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
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  if (isQuotaExceededError(error)) {
    markFirestoreQuotaExceeded();
    if (!quotaLoggedOnce) {
      quotaLoggedOnce = true;
      console.warn('Firestore daily quota reached; switching to cached mode:', errInfo.path);
    }
    return errInfo;
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = logFirestoreError(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isQuotaExceededError(error)) {
      markFirestoreQuotaExceeded();
      return;
    }
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Por favor, verifique a configuração do Firebase.');
    }
  }
}

testConnection();
