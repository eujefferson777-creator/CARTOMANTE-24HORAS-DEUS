import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  Database,
  LogOut,
  ShieldCheck,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { ADMIN_EMAIL, db, logFirestoreError, OperationType } from '../firebase';
import { ZodiacSign } from '../data/mysticData';
import { isAccessLogTrulyActive, isPresenceTrulyOnline } from '../utils/presenceUtils';
import { MemberProfileViewData } from './MemberProfileViewModal';
import { SafeImage } from './SafeImage';

export interface AccessLogRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  userPhoto?: string;
  eventType: 'entrada' | 'saida';
  status: 'ativo' | 'encerrado';
  deviceInfo: string;
  enteredAt?: Timestamp | null;
  exitedAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PresenceRecord {
  id: string;
  uid: string;
  displayName: string;
  photoURL?: string;
  bio?: string;
  sign?: ZodiacSign;
  status: 'online' | 'offline';
  visibility: 'public';
  lastEntryAt?: Timestamp | null;
  lastExitAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface AccessDatabaseSectionProps {
  user: User | null;
  isAdmin?: boolean;
  activeLogId: string | null;
  onRequireLogin: () => void;
  onLogoutAndRecordExit: () => Promise<void>;
  onOpenMyProfile: () => void;
  onSelectMember: (member: MemberProfileViewData) => void;
}

type LogFilter = 'todos' | 'ativo' | 'encerrado';

function formatDateTime(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(start?: Timestamp | null, end?: Timestamp | null): string {
  if (!start || !end || typeof start.toMillis !== 'function' || typeof end.toMillis !== 'function') {
    return 'Em andamento';
  }
  const diffSec = Math.max(0, Math.floor((end.toMillis() - start.toMillis()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins === 0) return `${secs}s`;
  const hours = Math.floor(mins / 60);
  if (hours === 0) return `${mins}m ${secs}s`;
  return `${hours}h ${mins % 60}m`;
}

export const AccessDatabaseSection: React.FC<AccessDatabaseSectionProps> = ({
  user,
  isAdmin: isAdminProp,
  activeLogId,
  onRequireLogin,
  onLogoutAndRecordExit,
  onOpenMyProfile,
  onSelectMember,
}) => {
  const [presenceList, setPresenceList] = useState<PresenceRecord[]>([]);
  const [accessLogs, setAccessLogs] = useState<AccessLogRecord[]>([]);
  const [filter, setFilter] = useState<LogFilter>('todos');
  const [exiting, setExiting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isAdmin = Boolean(
    isAdminProp ?? (user?.email === ADMIN_EMAIL && user?.emailVerified)
  );

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [user]);

  useEffect(() => {
    if (!user) {
      setPresenceList([]);
      setAccessLogs([]);
      return;
    }

    const presenceQuery = query(
      collection(db, 'presence'),
      where('visibility', '==', 'public'),
      limit(60)
    );

    const unsubPresence = onSnapshot(
      presenceQuery,
      (snapshot) => {
        const items: PresenceRecord[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<PresenceRecord, 'id'>),
        }));
        items.sort((a, b) => {
          if (a.status !== b.status) return a.status === 'online' ? -1 : 1;
          const ta = a.updatedAt?.toMillis?.() ?? 0;
          const tb = b.updatedAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setPresenceList(items);
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, 'presence');
      }
    );

    let unsubLogs: (() => void) | undefined;
    if (isAdmin) {
      const logsQuery = query(collection(db, 'accessLogs'), limit(60));
      unsubLogs = onSnapshot(
        logsQuery,
        (snapshot) => {
          const items: AccessLogRecord[] = snapshot.docs.map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<AccessLogRecord, 'id'>),
          }));
          items.sort((a, b) => {
            const ta = a.enteredAt?.toMillis?.() ?? 0;
            const tb = b.enteredAt?.toMillis?.() ?? 0;
            return tb - ta;
          });
          setAccessLogs(items);
        },
        (error) => {
          logFirestoreError(error, OperationType.LIST, 'accessLogs');
        }
      );
    } else {
      setAccessLogs([]);
    }

    return () => {
      unsubPresence();
      if (unsubLogs) unsubLogs();
    };
  }, [user, isAdmin]);

  const onlineCount = presenceList.filter((p) =>
    isPresenceTrulyOnline(p.status, p.updatedAt, nowMs)
  ).length;
  const filteredLogs =
    filter === 'todos'
      ? accessLogs
      : filter === 'ativo'
        ? accessLogs.filter((l) =>
            isAccessLogTrulyActive(l.status, l.updatedAt, l.enteredAt, nowMs)
          )
        : accessLogs.filter(
            (l) => !isAccessLogTrulyActive(l.status, l.updatedAt, l.enteredAt, nowMs)
          );

  const handleExitClick = async () => {
    setExiting(true);
    try {
      await onLogoutAndRecordExit();
    } finally {
      setExiting(false);
    }
  };

  return (
    <section id="presenca" className="py-16 md:py-20 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#B07D16] mb-2">
              {isAdmin ? 'Controle Exclusivo do Administrador' : 'Perfis & Publicações'}
            </p>
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#241738] text-balance">
              {isAdmin
                ? 'Registro de Quem Entra e Sai do Santuário'
                : 'Perfis dos Membros do Santuário'}
            </h2>
            <p className="mt-3 text-base text-[#5C4D73] leading-relaxed">
              {isAdmin
                ? 'Visualização administrativa de todas as entradas e saídas autenticadas, horários e dispositivos em tempo real.'
                : 'Acesse o perfil dos membros do santuário, veja fotos e publicações, curta, comente, compartilhe no WhatsApp ou reposte no seu perfil.'}
            </p>
          </div>

          {user && (
            <div className="flex flex-wrap items-center gap-2.5 self-start">
              <button
                type="button"
                onClick={onOpenMyProfile}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4" />
                <span>Meu Perfil, Foto &amp; Biografia</span>
              </button>
              <button
                type="button"
                onClick={handleExitClick}
                disabled={exiting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[#D8CCE8] bg-white text-sm font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-4 h-4" />
                <span>{exiting ? 'Saindo...' : isAdmin ? 'Registrar Saída e Sair' : 'Sair da Conta'}</span>
              </button>
            </div>
          )}
        </div>

        {!user ? (
          <div className="parchment-surface border border-[#E3D9EE] rounded-2xl p-8 md:p-10 text-center">
            <Database className="w-8 h-8 text-[#6D3EC2] mx-auto mb-3" />
            <h3 className="font-display text-2xl font-semibold text-[#241738] mb-2">
              Acesso Restrito a Membros Autenticados
            </h3>
            <p className="text-sm text-[#5C4D73] max-w-lg mx-auto mb-6 leading-relaxed">
              Para visualizar os perfis do santuário, publicar fotos no seu perfil, curtir,
              comentar e repostar publicações, entre com seu e-mail e senha ou conta Google/Gmail.
            </p>
            <button
              type="button"
              onClick={onRequireLogin}
              className="px-6 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
            >
              Entrar ou Criar Conta
            </button>
          </div>
        ) : (
          <div className="space-y-8">
            {/* Summary Strip */}
            <div className={`grid grid-cols-1 ${isAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-4`}>
              <div className="bg-white border border-[#E3D9EE] rounded-xl p-5">
                <p className="text-xs text-[#5C4D73] mb-1">Presentes no Santuário Agora</p>
                <p className="font-display text-3xl font-semibold text-[#1C7C74] font-mono tabular-nums">
                  {onlineCount}
                </p>
              </div>
              <div className="bg-white border border-[#E3D9EE] rounded-xl p-5">
                <p className="text-xs text-[#5C4D73] mb-1">Perfis Cadastrados</p>
                <p className="font-display text-3xl font-semibold text-[#241738] font-mono tabular-nums">
                  {presenceList.length}
                </p>
              </div>
              {isAdmin && (
                <div className="bg-white border border-[#E3D9EE] rounded-xl p-5">
                  <p className="text-xs text-[#5C4D73] mb-1">Total de Entradas/Saídas (ADM)</p>
                  <p className="font-display text-3xl font-semibold text-[#6D3EC2] font-mono tabular-nums">
                    {accessLogs.length}
                  </p>
                </div>
              )}
            </div>

            {/* Live Sanctuary Presence & User Profiles */}
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                <div className="flex items-center gap-2.5">
                  <Users className="w-5 h-5 text-[#6D3EC2]" />
                  <h3 className="font-display text-2xl font-semibold text-[#241738]">
                    Perfis de Usuários &amp; Presença ao Vivo
                  </h3>
                </div>
                <span className="text-xs text-[#5C4D73]">
                  Todo usuário com login possui perfil próprio · Clique para abrir
                </span>
              </div>

              {presenceList.length === 0 ? (
                <p className="text-sm text-[#5C4D73]">
                  Aguardando registro de presença no banco de dados.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {presenceList.map((person) => {
                    const isMe = person.uid === user.uid;
                    const isOnline = isPresenceTrulyOnline(person.status, person.updatedAt, nowMs);
                    return (
                      <div
                        key={person.id}
                        className={`flex flex-col justify-between gap-3 p-4 rounded-xl border transition-colors ${
                          isMe
                            ? 'border-[#6D3EC2]/45 bg-[#FAF7FD]'
                            : 'border-[#ECE4F5] bg-[#FAF8FC]'
                        }`}
                      >
                        <div className="flex items-start gap-3.5">
                          {person.photoURL ? (
                            <SafeImage
                              src={person.photoURL}
                              alt={person.displayName}
                              className="w-12 h-12 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                              fallbackNode={
                                <div className="w-12 h-12 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] flex items-center justify-center text-sm font-semibold text-[#6D3EC2] shrink-0">
                                  {person.displayName.slice(0, 2).toUpperCase()}
                                </div>
                              }
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] flex items-center justify-center text-sm font-semibold text-[#6D3EC2] shrink-0">
                              {person.displayName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[#241738] truncate">
                              {person.displayName}
                              {isMe ? ' (Você)' : ''}
                            </p>
                            <p
                              className={`text-xs font-medium inline-flex items-center gap-1 mt-0.5 ${
                                isOnline ? 'text-[#1C7C74]' : 'text-[#5C4D73]'
                              }`}
                            >
                              {isOnline ? (
                                <>
                                  <ArrowDownLeft className="w-3.5 h-3.5" />
                                  <span>Online no santuário</span>
                                </>
                              ) : (
                                <>
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                  <span>Offline</span>
                                </>
                              )}
                            </p>
                            {person.sign && (
                              <p className="text-xs text-[#B07D16] font-medium mt-0.5">
                                Signo: {person.sign}
                              </p>
                            )}
                            {person.bio ? (
                              <p className="text-xs text-[#5C4D73] mt-1 line-clamp-2 leading-snug">
                                {person.bio}
                              </p>
                            ) : isMe ? (
                              <p className="text-xs text-[#6D3EC2] mt-1">
                                Sem biografia ainda · clique para escrever
                              </p>
                            ) : null}
                            {isAdmin && (
                              <p className="text-[11px] text-[#7D6E96] font-mono tabular-nums mt-1 truncate">
                                {isOnline
                                  ? `Entrou: ${formatDateTime(person.lastEntryAt)}`
                                  : `Saiu: ${formatDateTime(person.lastExitAt || person.updatedAt || person.lastEntryAt)}`}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#ECE4F5]">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectMember({
                                uid: person.uid,
                                displayName: person.displayName,
                                photoURL: person.photoURL,
                                bio: person.bio,
                                sign: person.sign,
                                status: isOnline ? 'online' : 'offline',
                                lastEntryAt: isAdmin ? person.lastEntryAt : null,
                                lastExitAt: isAdmin ? person.lastExitAt : null,
                              })
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#241738] hover:text-[#6D3EC2]"
                          >
                            <UserIcon className="w-3.5 h-3.5 text-[#6D3EC2]" />
                            <span>Perfil &amp; Publicações</span>
                          </button>

                          {isMe && (
                            <button
                              type="button"
                              onClick={onOpenMyProfile}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#6D3EC2] hover:underline"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>Editar Bio &amp; Foto</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Detailed Audit Log Table (ADMIN ONLY) */}
            {isAdmin && (
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-[#B07D16]" />
                    <h3 className="font-display text-2xl font-semibold text-[#241738]">
                      Histórico Completo de Entradas e Saídas (Exclusivo ADM)
                    </h3>
                  </div>
                  <p className="text-xs text-[#5C4D73] mt-1">
                    Modo Administrador: visualizando todos os registros de entrada e saída dos membros.
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE] self-start">
                  {(
                    [
                      { key: 'todos', label: 'Todos' },
                      { key: 'ativo', label: 'Ativos' },
                      { key: 'encerrado', label: 'Saídas' },
                    ] as { key: LogFilter; label: string }[]
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setFilter(tab.key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        filter === tab.key
                          ? 'bg-white text-[#241738] shadow-sm'
                          : 'text-[#5C4D73] hover:text-[#241738]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E3D9EE] text-xs font-medium text-[#5C4D73]">
                      <th className="py-3 pr-4">Visitante</th>
                      <th className="py-3 pr-4">Gmail Autenticado</th>
                      <th className="py-3 pr-4">Entrada</th>
                      <th className="py-3 pr-4">Saída</th>
                      <th className="py-3 pr-4">Permanência</th>
                      <th className="py-3 pr-4">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EAF7] text-sm">
                    {filteredLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[#5C4D73]">
                          Nenhum registro encontrado para este filtro.
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((log) => {
                        const trulyActive = isAccessLogTrulyActive(
                          log.status,
                          log.updatedAt,
                          log.enteredAt,
                          nowMs
                        );
                        const resolvedEnd = log.exitedAt || (!trulyActive ? log.updatedAt : null);
                        return (
                          <tr key={log.id} className="hover:bg-[#FAF7FD] transition-colors">
                            <td className="py-3.5 pr-4 font-medium text-[#241738] whitespace-nowrap">
                              {log.userName}
                              {log.id === activeLogId ? ' (Sessão atual)' : ''}
                            </td>
                            <td className="py-3.5 pr-4 text-[#5C4D73] font-mono text-xs whitespace-nowrap">
                              {log.userEmail}
                            </td>
                            <td className="py-3.5 pr-4 text-[#241738] font-mono text-xs tabular-nums whitespace-nowrap">
                              {formatDateTime(log.enteredAt)}
                            </td>
                            <td className="py-3.5 pr-4 text-[#5C4D73] font-mono text-xs tabular-nums whitespace-nowrap">
                              {resolvedEnd
                                ? formatDateTime(resolvedEnd)
                                : trulyActive
                                  ? 'Ainda conectado'
                                  : 'Sessão encerrada'}
                            </td>
                            <td className="py-3.5 pr-4 text-[#5C4D73] font-mono text-xs tabular-nums whitespace-nowrap">
                              {formatDuration(log.enteredAt, resolvedEnd)}
                            </td>
                            <td className="py-3.5 pr-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                                  trulyActive ? 'text-[#1C7C74]' : 'text-[#5C4D73]'
                                }`}
                              >
                                {trulyActive ? (
                                  <>
                                    <ArrowDownLeft className="w-3.5 h-3.5" />
                                    <span>Ativo no site</span>
                                  </>
                                ) : (
                                  <>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                    <span>Saída registrada</span>
                                  </>
                                )}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
