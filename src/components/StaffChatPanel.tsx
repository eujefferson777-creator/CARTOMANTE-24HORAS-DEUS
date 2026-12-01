import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import {
  Lock,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db, logFirestoreError, OperationType } from '../firebase';
import { CartomanteProfile } from '../data/mysticData';
import { playNotificationChime } from '../utils/notificationSound';
import { SafeImage } from './SafeImage';

export interface StaffChatMessageRecord {
  id: string;
  uid: string;
  senderName: string;
  senderPhoto?: string;
  senderRole: 'admin' | 'cartomante';
  cartomanteId?: string;
  text: string;
  createdAt?: Timestamp | null;
}

interface StaffChatPanelProps {
  user: User;
  isAdmin: boolean;
  myCartomante: CartomanteProfile | null;
  staffAccessReady: boolean;
  userName: string;
  userPhoto?: string;
  cartomantesCount?: number;
  soundEnabled?: boolean;
  compactHeight?: boolean;
  onMessagesRead?: () => void;
}

function formatMessageTime(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'agora';
  const date = ts.toDate();
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  return sameDay
    ? date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
}

export const StaffChatPanel: React.FC<StaffChatPanelProps> = ({
  user,
  isAdmin,
  myCartomante,
  staffAccessReady,
  userName,
  userPhoto,
  cartomantesCount,
  soundEnabled = true,
  compactHeight = false,
  onMessagesRead,
}) => {
  const [messages, setMessages] = useState<StaffChatMessageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const initialLoadedRef = useRef(false);
  const knownIdsRef = useRef<Set<string>>(new Set());

  const canAccess = isAdmin || Boolean(myCartomante && staffAccessReady);

  useEffect(() => {
    initialLoadedRef.current = false;
    knownIdsRef.current = new Set();

    if (!canAccess) {
      setMessages([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'staffChatMessages'),
      (snap) => {
        const list: StaffChatMessageRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StaffChatMessageRecord, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return ta - tb;
        });

        if (!initialLoadedRef.current) {
          list.forEach((m) => knownIdsRef.current.add(m.id));
          initialLoadedRef.current = true;
        } else {
          let hasIncomingFromOther = false;
          list.forEach((m) => {
            if (!knownIdsRef.current.has(m.id)) {
              knownIdsRef.current.add(m.id);
              if (m.uid !== user.uid) {
                hasIncomingFromOther = true;
              }
            }
          });
          if (hasIncomingFromOther && soundEnabled) {
            playNotificationChime();
          }
        }

        setMessages(list);
        setLoading(false);
        onMessagesRead?.();
      },
      (err) => {
        setLoading(false);
        setErrorMsg('Não foi possível sincronizar o chat da equipe no momento.');
        logFirestoreError(err, OperationType.LIST, 'staffChatMessages');
      }
    );

    return () => unsub();
  }, [canAccess, user.uid, soundEnabled, onMessagesRead]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const effectiveRole: 'admin' | 'cartomante' = isAdmin ? 'admin' : 'cartomante';
  const effectiveSenderName = useMemo(() => {
    if (isAdmin) {
      return (userName || user.displayName || 'Administrador').trim().slice(0, 120);
    }
    return (myCartomante?.name || userName || user.displayName || 'Cartomante').trim().slice(0, 120);
  }, [isAdmin, myCartomante, userName, user.displayName]);

  const effectiveSenderPhoto = useMemo(() => {
    const raw = isAdmin ? userPhoto || user.photoURL || '' : myCartomante?.photoURL || userPhoto || user.photoURL || '';
    return raw && raw.length <= 100000 ? raw : '';
  }, [isAdmin, myCartomante, userPhoto, user.photoURL]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);

    if (!canAccess) {
      setErrorMsg('Aguardando validação de credencial da equipe...');
      return;
    }

    const text = draft.trim();
    if (!text) return;
    if (text.length > 800) {
      setErrorMsg('A mensagem deve ter no máximo 800 caracteres.');
      return;
    }

    const messageId = `staff_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setSending(true);

    try {
      const payload: Record<string, unknown> = {
        id: messageId,
        uid: user.uid,
        senderName: effectiveSenderName,
        senderRole: effectiveRole,
        text: text.slice(0, 800),
        createdAt: serverTimestamp(),
      };
      if (effectiveSenderPhoto) {
        payload.senderPhoto = effectiveSenderPhoto;
      }
      if (!isAdmin && myCartomante?.id) {
        payload.cartomanteId = myCartomante.id;
      }

      await setDoc(doc(db, 'staffChatMessages', messageId), payload);
      setDraft('');
      onMessagesRead?.();
    } catch (err) {
      setErrorMsg('Não foi possível enviar sua mensagem. Tente novamente.');
      logFirestoreError(err, OperationType.CREATE, `staffChatMessages/${messageId}`);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msg: StaffChatMessageRecord) => {
    if (!isAdmin && msg.uid !== user.uid) return;
    setDeletingId(msg.id);
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'staffChatMessages', msg.id));
    } catch (err) {
      setErrorMsg('Não foi possível excluir a mensagem.');
      logFirestoreError(err, OperationType.DELETE, `staffChatMessages/${msg.id}`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="parchment-surface border border-[#E3D9EE] rounded-2xl overflow-hidden flex flex-col">
      {/* Staff-Only Privacy Header */}
      <div className="px-5 py-4 bg-white border-b border-[#E3D9EE] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#FDF8EC] border border-[#E8D5A7] flex items-center justify-center text-[#B07D16] shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#B07D16]">
              Sala Privada · Acesso Restrito
            </p>
            <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#241738] truncate">
              Chat Exclusivo: Cartomantes &amp; Admin
            </h3>
            <p className="text-xs text-[#5C4D73] mt-0.5">
              Visível somente para Admin e Cartomantes credenciadas. Consulentes não têm acesso.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#5C4D73] shrink-0">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#241738]">
            {isAdmin ? (
              <ShieldCheck className="w-4 h-4 text-[#B07D16]" />
            ) : (
              <Sparkles className="w-4 h-4 text-[#6D3EC2]" />
            )}
            <span>{isAdmin ? 'Entrou como Admin' : 'Entrou como Cartomante'}</span>
          </span>
          {typeof cartomantesCount === 'number' && (
            <span className="font-mono tabular-nums text-[#7D6E96]">
              · {cartomantesCount} credenciadas
            </span>
          )}
        </div>
      </div>

      {/* Message Stream */}
      <div
        className={`flex-1 overflow-y-auto p-5 space-y-4 bg-[#FAF7F2]/60 ${
          compactHeight ? 'max-h-[420px] min-h-[280px]' : 'max-h-[500px] min-h-[340px]'
        }`}
      >
        {!canAccess ? (
          <div className="py-12 text-center text-sm text-[#5C4D73]">
            Validando credencial da equipe junto ao servidor...
          </div>
        ) : loading ? (
          <div className="py-12 text-center text-sm text-[#5C4D73]">
            Carregando mensagens da sala privada...
          </div>
        ) : messages.length === 0 ? (
          <div className="py-12 text-center space-y-2 max-w-md mx-auto">
            <MessageSquare className="w-7 h-7 text-[#6D3EC2] mx-auto" />
            <p className="font-display text-xl font-semibold text-[#241738]">
              Sala pronta para a equipe
            </p>
            <p className="text-xs text-[#5C4D73] leading-relaxed">
              Combine escalas, alinhamentos de atendimento, orientações do administrador e recados
              internos entre cartomantes aqui.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.uid === user.uid;
            const isSenderAdmin = msg.senderRole === 'admin';
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-3 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}
              >
                {msg.senderPhoto ? (
                  <SafeImage
                    src={msg.senderPhoto}
                    alt={msg.senderName}
                    className="w-9 h-9 rounded-full object-cover border border-[#D8CCE8] shrink-0 mt-0.5"
                    fallbackNode={
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold border shrink-0 mt-0.5 ${
                          isSenderAdmin
                            ? 'bg-[#FDF8EC] border-[#E8D5A7] text-[#8C5F0B]'
                            : 'bg-[#EDE7F6] border-[#D8CCE8] text-[#6D3EC2]'
                        }`}
                      >
                        {msg.senderName.slice(0, 1).toUpperCase()}
                      </div>
                    }
                  />
                ) : (
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold border shrink-0 mt-0.5 ${
                      isSenderAdmin
                        ? 'bg-[#FDF8EC] border-[#E8D5A7] text-[#8C5F0B]'
                        : 'bg-[#EDE7F6] border-[#D8CCE8] text-[#6D3EC2]'
                    }`}
                  >
                    {msg.senderName.slice(0, 1).toUpperCase()}
                  </div>
                )}

                <div
                  className={`max-w-[82%] sm:max-w-[74%] rounded-2xl px-4 py-3 border ${
                    isOwn
                      ? 'bg-[#F3EEF9] border-[#D4C3EA] text-[#241738]'
                      : isSenderAdmin
                        ? 'bg-[#FDF8EC] border-[#E8D5A7] text-[#241738]'
                        : 'bg-white border-[#E3D9EE] text-[#241738]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-[#241738]">{msg.senderName}</span>
                      <span
                        className={`font-medium ${
                          isSenderAdmin ? 'text-[#8C5F0B]' : 'text-[#6D3EC2]'
                        }`}
                      >
                        · {isSenderAdmin ? 'Admin' : 'Cartomante'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[#7D6E96] font-mono tabular-nums">
                        {formatMessageTime(msg.createdAt)}
                      </span>
                      {(isOwn || isAdmin) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(msg)}
                          disabled={deletingId === msg.id}
                          aria-label="Excluir mensagem"
                          title="Excluir mensagem"
                          className="p-1 rounded text-[#7D6E96] hover:text-[#9B2C2C] transition-colors disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-[#241738] leading-relaxed whitespace-pre-wrap break-words">
                    {msg.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="p-4 bg-white border-t border-[#E3D9EE] space-y-2.5"
      >
        {errorMsg && (
          <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
          <div className="flex-1">
            <textarea
              rows={2}
              maxLength={800}
              disabled={!canAccess || sending}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                isAdmin
                  ? 'Escreva um recado privado para todas as cartomantes...'
                  : 'Escreva para o Admin e colegas cartomantes...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF7F2] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30 focus:border-[#6D3EC2] resize-none"
            />
          </div>

          <div className="flex items-center justify-between sm:flex-col sm:items-end gap-2 shrink-0">
            <span className="text-[11px] text-[#7D6E96] font-mono tabular-nums">
              {draft.length}/800
            </span>
            <button
              type="submit"
              disabled={!canAccess || sending || !draft.trim()}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 rounded-xl bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5 shrink-0" />
              <span>{sending ? 'Enviando...' : 'Enviar Mensagem'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

interface StaffChatModalProps extends StaffChatPanelProps {
  onClose: () => void;
}

export const StaffChatModal: React.FC<StaffChatModalProps> = ({
  onClose,
  ...panelProps
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#241738]/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Chat exclusivo para Cartomantes e Administrador"
    >
      <div className="w-full max-w-3xl relative my-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar chat da equipe"
          className="absolute -top-3 -right-3 z-10 w-9 h-9 rounded-full bg-white border border-[#D8CCE8] text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] shadow-md flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
        <StaffChatPanel {...panelProps} />
      </div>
    </div>
  );
};
