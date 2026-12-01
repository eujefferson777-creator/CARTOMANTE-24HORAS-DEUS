import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Edit3,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  Users,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  db,
  isFirestoreQuotaExceeded,
  logFirestoreError,
  OperationType,
} from '../firebase';
import { ZodiacSign } from '../data/mysticData';
import { AccessLogRecord, PresenceRecord } from './AccessDatabaseSection';
import { MemberProfileViewData } from './MemberProfileViewModal';
import {
  formatHeartbeatAge,
  getTimestampMillis,
  isAccessLogTrulyActive,
  isPresenceTrulyOnline,
  STALE_CLEANUP_THRESHOLD_MS,
} from '../utils/presenceUtils';
import { SafeImage } from './SafeImage';

interface AdminLiveUserMeta {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  bio?: string;
  sign?: ZodiacSign;
  status: 'online' | 'offline';
  lastEntryAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface AdminOnlineUsersPanelProps {
  user: User;
  isAdmin: boolean;
  onOpenFullAdminPanel: () => void;
  onViewMember: (member: MemberProfileViewData) => void;
  onEditMember: (member: MemberProfileViewData) => void;
}

function formatEntryTime(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminOnlineUsersPanel: React.FC<AdminOnlineUsersPanelProps> = ({
  user,
  isAdmin,
  onOpenFullAdminPanel,
  onViewMember,
  onEditMember,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [presenceList, setPresenceList] = useState<PresenceRecord[]>([]);
  const [usersList, setUsersList] = useState<AdminLiveUserMeta[]>([]);
  const [accessLogs, setAccessLogs] = useState<AccessLogRecord[]>([]);
  const cleanedStaleKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isAdmin) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;

    const unsubPresence = onSnapshot(
      query(collection(db, 'presence'), limit(60)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PresenceRecord, 'id'>),
        }));
        items.sort((a, b) => {
          if (a.status !== b.status) return a.status === 'online' ? -1 : 1;
          return (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0);
        });
        setPresenceList(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'presence')
    );

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(60)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminLiveUserMeta, 'id'>),
        }));
        setUsersList(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'users')
    );

    const unsubLogs = onSnapshot(
      query(collection(db, 'accessLogs'), limit(60)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AccessLogRecord, 'id'>),
        }));
        items.sort(
          (a, b) => (b.enteredAt?.toMillis?.() ?? 0) - (a.enteredAt?.toMillis?.() ?? 0)
        );
        setAccessLogs(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'accessLogs')
    );

    return () => {
      unsubPresence();
      unsubUsers();
      unsubLogs();
    };
  }, [isAdmin]);

  // Automatic stale-session reconciliation so closed tabs/browsers never remain "online"
  useEffect(() => {
    if (!isAdmin || isFirestoreQuotaExceeded()) return;
    const batch = writeBatch(db);
    let ops = 0;

    presenceList.forEach((p) => {
      if (p.uid === user.uid || p.status !== 'online') return;
      const lastSignal = getTimestampMillis(p.updatedAt) || getTimestampMillis(p.lastEntryAt);
      if (lastSignal && nowMs - lastSignal > STALE_CLEANUP_THRESHOLD_MS) {
        const key = `site-presence:${p.id}:${lastSignal}`;
        if (!cleanedStaleKeysRef.current.has(key) && ops < 400) {
          cleanedStaleKeysRef.current.add(key);
          batch.update(doc(db, 'presence', p.id), {
            status: 'offline',
            lastExitAt: p.updatedAt || p.lastEntryAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          ops += 1;
        }
      }
    });

    usersList.forEach((u) => {
      if (u.uid === user.uid || u.status !== 'online') return;
      const lastSignal = getTimestampMillis(u.updatedAt) || getTimestampMillis(u.lastEntryAt);
      if (lastSignal && nowMs - lastSignal > STALE_CLEANUP_THRESHOLD_MS) {
        const key = `site-users:${u.id}:${lastSignal}`;
        if (!cleanedStaleKeysRef.current.has(key) && ops < 400) {
          cleanedStaleKeysRef.current.add(key);
          batch.update(doc(db, 'users', u.id), {
            status: 'offline',
            lastExitAt: u.updatedAt || u.lastEntryAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          ops += 1;
        }
      }
    });

    accessLogs.forEach((l) => {
      if (l.uid === user.uid || l.status !== 'ativo') return;
      const lastSignal = getTimestampMillis(l.updatedAt) || getTimestampMillis(l.enteredAt);
      if (lastSignal && nowMs - lastSignal > STALE_CLEANUP_THRESHOLD_MS) {
        const key = `site-log:${l.id}:${lastSignal}`;
        if (!cleanedStaleKeysRef.current.has(key) && ops < 400) {
          cleanedStaleKeysRef.current.add(key);
          batch.update(doc(db, 'accessLogs', l.id), {
            eventType: 'saida',
            status: 'encerrado',
            exitedAt: l.updatedAt || l.enteredAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          ops += 1;
        }
      }
    });

    if (ops > 0) {
      batch.commit().catch(() => {});
    }
  }, [isAdmin, user.uid, presenceList, usersList, accessLogs, nowMs]);

  const onlinePresence = useMemo(
    () => presenceList.filter((p) => isPresenceTrulyOnline(p.status, p.updatedAt, nowMs)),
    [presenceList, nowMs]
  );

  const userMetaByUid = useMemo(() => {
    const map = new Map<string, AdminLiveUserMeta>();
    usersList.forEach((u) => map.set(u.uid, u));
    return map;
  }, [usersList]);

  const activeLogByUid = useMemo(() => {
    const map = new Map<string, AccessLogRecord>();
    accessLogs.forEach((l) => {
      if (
        isAccessLogTrulyActive(l.status, l.updatedAt, l.enteredAt, nowMs) &&
        !map.has(l.uid)
      ) {
        map.set(l.uid, l);
      }
    });
    return map;
  }, [accessLogs, nowMs]);

  if (!isAdmin) return null;

  return (
    <section
      aria-label="Painel de Usuários Online para o Administrador"
      className="pt-6 pb-2"
    >
      <div className="max-w-6xl mx-auto px-6">
        <div className="bg-white border border-[#BDE4DC] rounded-2xl shadow-[0_10px_28px_-18px_rgba(28,124,116,0.32)] overflow-hidden">
          {/* Header Bar */}
          <div className="px-5 py-4 bg-gradient-to-r from-[#F3FBF9] via-[#FAF7F2] to-[#F7F3FC] border-b border-[#DCEEE9] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#E3F5F1] border border-[#BDE4DC] flex items-center justify-center shrink-0">
                <Activity className="w-4.5 h-4.5 text-[#1C7C74]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8C5F0B]">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#B07D16]" />
                    <span>Exclusivo ADM</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#E3F5F1] text-[#1C7C74] text-xs font-semibold font-mono tabular-nums">
                    <span className="w-2 h-2 rounded-full bg-[#1C7C74]" />
                    <span>{onlinePresence.length} online no site agora</span>
                  </span>
                </div>
                <h2 className="font-display text-xl md:text-2xl font-semibold text-[#241738] truncate">
                  Painel de Usuários Online no Site
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-[#5C4D73] px-2.5 py-1.5 rounded-lg bg-white border border-[#E3D9EE] font-mono tabular-nums">
                <Users className="w-3.5 h-3.5 text-[#6D3EC2]" />
                <span>{usersList.length} cadastrados</span>
              </span>
              <button
                type="button"
                onClick={onOpenFullAdminPanel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Painel Completo ADM</span>
              </button>
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-expanded={expanded}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] transition-colors"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Recolher</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Expandir</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Live Online Users Grid */}
          {expanded && (
            <div className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <p className="text-xs text-[#5C4D73]">
                  Exibindo em tempo real apenas usuários conectados com sinal ativo no site agora.
                </p>
                <span className="text-[11px] font-mono text-[#1C7C74]">
                  Atualização automática a cada 5s
                </span>
              </div>

              {onlinePresence.length === 0 ? (
                <div className="rounded-xl bg-[#FAF8FC] border border-[#ECE4F5] p-5 text-center text-sm text-[#5C4D73]">
                  Nenhum usuário com sessão ativa no site neste instante.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {onlinePresence.map((person) => {
                    const userMeta = userMetaByUid.get(person.uid);
                    const activeLog = activeLogByUid.get(person.uid);
                    const isSelf = person.uid === user.uid;
                    const isPrimaryAdminAccount = userMeta?.email === ADMIN_EMAIL;
                    const resolvedSign = person.sign || userMeta?.sign;
                    const resolvedBio = person.bio || userMeta?.bio;
                    const memberData: MemberProfileViewData = {
                      uid: person.uid,
                      displayName: person.displayName,
                      photoURL: person.photoURL || userMeta?.photoURL,
                      bio: resolvedBio,
                      sign: resolvedSign,
                      status: 'online',
                      lastEntryAt: person.lastEntryAt,
                      lastExitAt: person.lastExitAt,
                    };

                    return (
                      <div
                        key={person.id}
                        className="p-4 rounded-xl border border-[#CBECE5] bg-[#F7FCFA] flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="relative shrink-0">
                            {memberData.photoURL ? (
                              <SafeImage
                                src={memberData.photoURL}
                                alt={person.displayName}
                                className="w-11 h-11 rounded-full object-cover border border-[#BDE4DC]"
                                fallbackNode={
                                  <div className="w-11 h-11 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] flex items-center justify-center text-xs font-semibold text-[#6D3EC2]">
                                    {person.displayName.slice(0, 2).toUpperCase()}
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] flex items-center justify-center text-xs font-semibold text-[#6D3EC2]">
                                {person.displayName.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <span
                              title="Online agora no site"
                              className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#1C7C74] border-2 border-white"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="text-sm font-semibold text-[#241738] truncate">
                                {person.displayName}
                                {isSelf ? ' (Você)' : ''}
                              </p>
                              {isPrimaryAdminAccount && (
                                <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#FDF8EC] border border-[#E8D5A7] text-[#8C5F0B] shrink-0">
                                  ADM
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-[#5C4D73] font-mono truncate">
                              {userMeta?.email || 'Conta autenticada'}
                            </p>

                            {resolvedSign && (
                              <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B07D16] mt-0.5">
                                <Sparkles className="w-3 h-3" />
                                <span>Signo: {resolvedSign}</span>
                              </p>
                            )}

                            {resolvedBio && (
                              <p className="text-xs text-[#5C4D73] mt-1 line-clamp-2 leading-snug">
                                {resolvedBio}
                              </p>
                            )}

                            <p className="text-[11px] text-[#1C7C74] mt-1.5 font-mono tabular-nums">
                              Entrou às {formatEntryTime(person.lastEntryAt)} ·{' '}
                              {formatHeartbeatAge(person.updatedAt, nowMs)}
                            </p>

                            {activeLog?.deviceInfo && (
                              <p className="text-[11px] text-[#7D6E96] truncate">
                                {activeLog.deviceInfo}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#DCEEE9]">
                          <button
                            type="button"
                            onClick={() => onViewMember(memberData)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#6D3EC2] hover:underline"
                          >
                            <UserIcon className="w-3.5 h-3.5" />
                            <span>Ver Perfil</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onEditMember(memberData)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
