import React, { useState } from 'react';
import { Timestamp } from 'firebase/firestore';
import {
  ArrowUpRight,
  Bell,
  Check,
  Megaphone,
  MessageSquare,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

export interface MessageToast {
  id: string;
  consultationId: string;
  title: string;
  subtitle: string;
  preview: string;
  kind: 'message' | 'consultation';
}

export interface AdminBroadcastRecord {
  id: string;
  title: string;
  message: string;
  targetSection?: string;
  senderUid: string;
  senderName: string;
  createdAt?: Timestamp | null;
}

export interface AdminBroadcastToast {
  id: string;
  broadcastId: string;
  title: string;
  message: string;
  senderName: string;
  targetSection?: string;
}

interface NotificationCenterProps {
  isSignedIn: boolean;
  toasts: MessageToast[];
  unreadCount: number;
  broadcastToasts: AdminBroadcastToast[];
  unreadBroadcasts: AdminBroadcastRecord[];
  soundEnabled: boolean;
  browserPermission: NotificationPermission | 'unsupported';
  onToggleSound: () => void;
  onEnableBrowserNotifications: () => void;
  onDismissToast: (toastId: string) => void;
  onOpenToast: (consultationId: string, toastId?: string) => void;
  onOpenLatestUnread: () => void;
  onDismissBroadcastToast: (toastId: string, broadcastId?: string) => void;
  onMarkBroadcastRead: (broadcastId: string) => void;
  onMarkAllBroadcastsRead: () => void;
  onNavigateSection: (hash: string) => void;
}

const SECTION_ACTION_LABELS: Record<string, string> = {
  '#inicio': 'Ir para Início',
  '#cartomantes': 'Ver Cartomantes',
  '#comunidade': 'Abrir Comunidade',
  '#radio': 'Ouvir Rádio Sagrada',
  '#alma-gemea': 'Abrir Alma Gêmea',
  '#presenca': 'Ver Perfis',
  '#trabalhe-conosco': 'Trabalhe Conosco',
};

function formatBroadcastTime(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Agora';
  return ts.toDate().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  isSignedIn,
  toasts,
  unreadCount,
  broadcastToasts,
  unreadBroadcasts,
  soundEnabled,
  browserPermission,
  onToggleSound,
  onEnableBrowserNotifications,
  onDismissToast,
  onOpenToast,
  onOpenLatestUnread,
  onDismissBroadcastToast,
  onMarkBroadcastRead,
  onMarkAllBroadcastsRead,
  onNavigateSection,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const hasBroadcastContent = broadcastToasts.length > 0 || unreadBroadcasts.length > 0;
  const hasSignedInControls =
    isSignedIn && (toasts.length > 0 || unreadCount > 0 || browserPermission === 'default');

  if (!hasBroadcastContent && !hasSignedInControls) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-40 w-[calc(100vw-2.5rem)] max-w-sm flex flex-col gap-3 pointer-events-none"
      aria-live="polite"
      aria-label="Notificações e comunicados do portal"
    >
      {/* Newly Arrived Admin Broadcast Toasts (visible to ALL users) */}
      {broadcastToasts.map((toast) => {
        const actionLabel = toast.targetSection
          ? SECTION_ACTION_LABELS[toast.targetSection] || 'Acessar Seção'
          : null;

        return (
          <div
            key={toast.id}
            className="pointer-events-auto bg-white border border-[#B07D16]/45 rounded-2xl p-4 shadow-xl transition-all"
            role="alert"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#FDF8EC] border border-[#E8D5A7] flex items-center justify-center shrink-0">
                <Megaphone className="w-4 h-4 text-[#B07D16]" />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B07D16]">
                    Aviso do Administrador
                  </p>
                  <button
                    type="button"
                    onClick={() => onDismissBroadcastToast(toast.id, toast.broadcastId)}
                    aria-label="Fechar aviso"
                    className="text-[#8E7FA5] hover:text-[#241738] p-0.5 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-sm font-semibold text-[#241738] leading-snug mt-0.5">
                  {toast.title}
                </p>
                <p className="text-xs text-[#5C4D73] mt-1 leading-relaxed whitespace-pre-line line-clamp-4">
                  {toast.message}
                </p>
                <p className="text-[11px] text-[#7D6E96] mt-1">
                  Enviado por {toast.senderName}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {toast.targetSection && actionLabel && (
                    <button
                      type="button"
                      onClick={() => {
                        onNavigateSection(toast.targetSection!);
                        onDismissBroadcastToast(toast.id, toast.broadcastId);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors"
                    >
                      <span>{actionLabel}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDismissBroadcastToast(toast.id, toast.broadcastId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#5C4D73] hover:bg-[#F3EEF9]"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Entendido</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {/* Incoming Consultation Message Toasts (for signed-in users) */}
      {isSignedIn &&
        toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto bg-white border border-[#6D3EC2]/35 rounded-2xl p-4 shadow-xl transition-all"
            role="alert"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#F3EEF9] border border-[#D8CCE8] flex items-center justify-center shrink-0">
                {toast.kind === 'message' ? (
                  <MessageSquare className="w-4 h-4 text-[#6D3EC2]" />
                ) : (
                  <Bell className="w-4 h-4 text-[#B07D16]" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold text-[#241738] leading-snug">
                    {toast.title}
                  </p>
                  <button
                    type="button"
                    onClick={() => onDismissToast(toast.id)}
                    aria-label="Fechar notificação"
                    className="text-[#8E7FA5] hover:text-[#241738] p-0.5 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-[#6D3EC2] font-medium truncate mt-0.5">
                  {toast.subtitle}
                </p>
                <p className="text-xs text-[#5C4D73] mt-1.5 line-clamp-2 leading-relaxed">
                  {toast.preview}
                </p>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenToast(toast.consultationId, toast.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Responder Agora</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissToast(toast.id)}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-[#5C4D73] hover:bg-[#F3EEF9]"
                  >
                    Dispensar
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}

      {/* Expandable Drawer for Unread Admin Announcements */}
      {drawerOpen && unreadBroadcasts.length > 0 && (
        <div className="pointer-events-auto bg-white border border-[#D8CCE8] rounded-2xl p-4 shadow-xl space-y-3 max-h-72 overflow-y-auto">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#ECE4F5]">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#B07D16]" />
              <span className="text-xs font-semibold text-[#241738]">
                Comunicados Recentes ({unreadBroadcasts.length})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onMarkAllBroadcastsRead();
                  setDrawerOpen(false);
                }}
                className="text-[11px] font-medium text-[#6D3EC2] hover:underline"
              >
                Marcar tudo como lido
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fechar comunicados"
                className="text-[#8E7FA5] hover:text-[#241738] p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {unreadBroadcasts.map((item) => {
              const actionLabel = item.targetSection
                ? SECTION_ACTION_LABELS[item.targetSection] || 'Acessar Seção'
                : null;
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-xl bg-[#FAF7F2] border border-[#E3D9EE] space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-[#241738] leading-snug">
                      {item.title}
                    </p>
                    <span className="text-[10px] font-mono text-[#7D6E96] whitespace-nowrap">
                      {formatBroadcastTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-[#5C4D73] leading-relaxed whitespace-pre-line">
                    {item.message}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    {item.targetSection && actionLabel ? (
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateSection(item.targetSection!);
                          onMarkBroadcastRead(item.id);
                          setDrawerOpen(false);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6D3EC2] hover:underline"
                      >
                        <span>{actionLabel}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    ) : (
                      <span className="text-[10px] text-[#7D6E96]">Por {item.senderName}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => onMarkBroadcastRead(item.id)}
                      className="text-[11px] font-medium text-[#5C4D73] hover:text-[#241738]"
                    >
                      Marcar como lido
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Persistent Compact Bar: Admin Announcements + Unread Messages + Browser/Sound Controls */}
      {(unreadBroadcasts.length > 0 ||
        (isSignedIn && (unreadCount > 0 || browserPermission === 'default'))) && (
        <div className="pointer-events-auto parchment-surface border border-[#D8CCE8] rounded-xl px-4 py-2.5 shadow-md flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`inline-flex rounded-full h-2.5 w-2.5 shrink-0 ${
                unreadBroadcasts.length > 0
                  ? 'bg-[#B07D16]'
                  : unreadCount > 0
                    ? 'bg-[#6D3EC2]'
                    : 'bg-[#1C7C74]'
              }`}
            />

            {unreadBroadcasts.length > 0 ? (
              <button
                type="button"
                onClick={() => setDrawerOpen((prev) => !prev)}
                className="text-xs font-semibold text-[#241738] hover:text-[#6D3EC2] truncate text-left"
              >
                {unreadBroadcasts.length === 1
                  ? '1 aviso do administrador'
                  : `${unreadBroadcasts.length} avisos do administrador`}
              </button>
            ) : isSignedIn && unreadCount > 0 ? (
              <button
                type="button"
                onClick={onOpenLatestUnread}
                className="text-xs font-semibold text-[#241738] hover:text-[#6D3EC2] truncate text-left"
              >
                {unreadCount === 1
                  ? '1 nova mensagem aguardando'
                  : `${unreadCount} novas mensagens aguardando`}
              </button>
            ) : (
              <button
                type="button"
                onClick={onEnableBrowserNotifications}
                className="text-xs font-medium text-[#241738] hover:text-[#6D3EC2] truncate text-left"
              >
                Ativar alertas no navegador
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {unreadBroadcasts.length > 0 && (
              <button
                type="button"
                onClick={() => setDrawerOpen((prev) => !prev)}
                className="px-2.5 py-1 rounded-md bg-[#B07D16] text-white text-[11px] font-medium hover:bg-[#96680F]"
              >
                {drawerOpen ? 'Ocultar' : 'Ler Avisos'}
              </button>
            )}
            {isSignedIn && unreadCount > 0 && (
              <button
                type="button"
                onClick={onOpenLatestUnread}
                className="px-2.5 py-1 rounded-md bg-[#6D3EC2] text-white text-[11px] font-medium hover:bg-[#5B31A6]"
              >
                Chat ({unreadCount})
              </button>
            )}
            {isSignedIn && (
              <button
                type="button"
                onClick={onToggleSound}
                title={soundEnabled ? 'Silenciar som de notificação' : 'Ativar som de notificação'}
                aria-label={
                  soundEnabled ? 'Silenciar som de notificação' : 'Ativar som de notificação'
                }
                className="p-1.5 rounded-md text-[#5C4D73] hover:bg-white hover:text-[#241738] transition-colors"
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
