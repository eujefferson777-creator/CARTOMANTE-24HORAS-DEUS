import { Timestamp } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { isFirestoreQuotaExceeded } from '../firebase';

export const HEARTBEAT_INTERVAL_MS = 120_000;
export const HEARTBEAT_MIN_FORCE_GAP_MS = 45_000;
export const LIVE_PRESENCE_TTL_MS = 300_000;
export const STALE_CLEANUP_THRESHOLD_MS = 420_000;

export function getTimestampMillis(ts?: Timestamp | null): number {
  if (!ts || typeof ts.toMillis !== 'function') return 0;
  return ts.toMillis();
}

export function isPresenceTrulyOnline(
  status?: 'online' | 'offline' | string,
  updatedAt?: Timestamp | null,
  nowMs: number = Date.now()
): boolean {
  if (status !== 'online') return false;
  const updatedMs = getTimestampMillis(updatedAt);
  if (!updatedMs) return false;
  return nowMs - updatedMs <= LIVE_PRESENCE_TTL_MS;
}

export function isAccessLogTrulyActive(
  status?: 'ativo' | 'encerrado' | string,
  updatedAt?: Timestamp | null,
  enteredAt?: Timestamp | null,
  nowMs: number = Date.now()
): boolean {
  if (status !== 'ativo') return false;
  const lastSignalMs = getTimestampMillis(updatedAt) || getTimestampMillis(enteredAt);
  if (!lastSignalMs) return false;
  return nowMs - lastSignalMs <= LIVE_PRESENCE_TTL_MS;
}

export function formatHeartbeatAge(
  updatedAt?: Timestamp | null,
  nowMs: number = Date.now()
): string {
  const updatedMs = getTimestampMillis(updatedAt);
  if (!updatedMs) return 'Sinal ativo agora';
  const diffSec = Math.max(0, Math.floor((nowMs - updatedMs) / 1000));
  if (diffSec < 15) return 'Sinal ativo agora';
  if (diffSec < 60) return `Sinal há ${diffSec}s`;
  return `Sinal há ${Math.floor(diffSec / 60)}m`;
}

export function sendKeepaliveOfflineExit(
  uid: string,
  logId: string | null,
  idToken: string | null
): void {
  if (!uid || !idToken || typeof fetch !== 'function' || isFirestoreQuotaExceeded()) return;

  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const baseDocPrefix = `projects/${projectId}/databases/${databaseId}/documents`;
  const commitUrl = `https://firestore.googleapis.com/v1/${baseDocPrefix}:commit`;

  const postCommit = (writes: unknown[]) => {
    try {
      void fetch(commitUrl, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ writes }),
      });
    } catch {
      // Ignore keepalive network errors on unload
    }
  };

  postCommit([
    {
      update: {
        name: `${baseDocPrefix}/presence/${uid}`,
        fields: {
          status: { stringValue: 'offline' },
        },
      },
      updateMask: {
        fieldPaths: ['status'],
      },
      updateTransforms: [
        { fieldPath: 'lastExitAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: true },
    },
  ]);

  postCommit([
    {
      update: {
        name: `${baseDocPrefix}/users/${uid}`,
        fields: {
          status: { stringValue: 'offline' },
        },
      },
      updateMask: {
        fieldPaths: ['status'],
      },
      updateTransforms: [
        { fieldPath: 'lastExitAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: true },
    },
  ]);

  if (logId) {
    postCommit([
      {
        update: {
          name: `${baseDocPrefix}/accessLogs/${logId}`,
          fields: {
            eventType: { stringValue: 'saida' },
            status: { stringValue: 'encerrado' },
          },
        },
        updateMask: {
          fieldPaths: ['eventType', 'status'],
        },
        updateTransforms: [
          { fieldPath: 'exitedAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: { exists: true },
      },
    ]);
  }
}
