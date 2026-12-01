import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  Clock,
  Copy,
  Lock,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  TimerOff,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../firebase';
import {
  ConsultationChannel,
  ConsultationPackageType,
  LegacyPaymentMethod,
  PaymentStatus,
} from '../data/mysticData';
import { formatBRL } from '../utils/imageResize';
import { playNotificationChime } from '../utils/notificationSound';
import { SafeImage } from './SafeImage';

export interface ActiveConsultationSession {
  id: string;
  uid: string;
  userName: string;
  replyEmail?: string;
  cartomanteId: string;
  cartomanteOwnerUid: string;
  cartomanteName: string;
  modality: string;
  packageType: ConsultationPackageType;
  priceBRL: number;
  pricePerMinuteBRL?: number;
  minutesIncluded?: number;
  channel: ConsultationChannel;
  whatsappLink: string;
  cartomantePhoto?: string;
  paymentMethod?: LegacyPaymentMethod;
  paymentStatus?: PaymentStatus;
  status?: 'solicitada' | 'em_atendimento' | 'concluida';
  sessionStartedAt?: Timestamp | null;
  sessionEndedAt?: Timestamp | null;
}

interface ChatMessageDoc {
  id: string;
  uid: string;
  consultationOwnerUid: string;
  cartomanteOwnerUid: string;
  senderName: string;
  senderRole: 'cliente' | 'cartomante';
  text: string;
  createdAt?: Timestamp | null;
}

interface LiveSessionModalProps {
  user: User;
  userName?: string;
  isAdmin?: boolean;
  session: ActiveConsultationSession;
  initialMode: 'chat' | 'audio' | 'video';
  soundEnabled?: boolean;
  onClose: () => void;
}

const PACKAGE_LABELS: Record<ConsultationPackageType, string> = {
  por_minuto: 'Pacote por Minutos',
  pacote_15: 'Pacote 15 Min',
  pacote_30: 'Pacote 30 Min',
  pacote_60: 'Pacote 60 Min',
  '1_pergunta': '1 Pergunta',
  '3_perguntas': '3 Perguntas',
  jogo_completo: 'Jogo Completo',
  email_resposta: 'Resposta por E-mail',
};

export const LiveSessionModal: React.FC<LiveSessionModalProps> = ({
  user,
  userName,
  isAdmin: isAdminProp,
  session,
  initialMode,
  soundEnabled = true,
  onClose,
}) => {
  const [livePaymentStatus, setLivePaymentStatus] = useState<PaymentStatus | undefined>(
    session.paymentStatus
  );
  const [liveStatus, setLiveStatus] = useState<'solicitada' | 'em_atendimento' | 'concluida'>(
    session.status || 'solicitada'
  );
  const [liveMinutesIncluded, setLiveMinutesIncluded] = useState<number>(
    session.minutesIncluded || 0
  );
  const [livePackageType, setLivePackageType] = useState<ConsultationPackageType>(
    session.packageType
  );
  const [liveSessionStartedAt, setLiveSessionStartedAt] = useState<Timestamp | null>(
    session.sessionStartedAt ?? null
  );

  const allowVideo = livePackageType === 'jogo_completo';
  const [mode, setMode] = useState<'chat' | 'audio' | 'video'>(
    initialMode === 'video' && session.packageType !== 'jogo_completo' ? 'chat' : initialMode
  );
  const [messages, setMessages] = useState<ChatMessageDoc[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [copiedReplyEmail, setCopiedReplyEmail] = useState(false);

  const [mediaActive, setMediaActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [roomAutoClosing, setRoomAutoClosing] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const initialLoadedRef = useRef(false);
  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const startedSessionRef = useRef(false);
  const endedSessionRef = useRef(false);
  const localEntryMsRef = useRef<number | null>(null);
  const autoCloseTimeoutRef = useRef<number | null>(null);

  const isAdmin = Boolean(isAdminProp ?? (user.email === ADMIN_EMAIL && user.emailVerified));
  const isRealCartomante = user.uid === session.cartomanteOwnerUid || isAdmin;
  const isPaymentApproved = livePaymentStatus === 'pago';
  const isClientLockedByPayment = !isAdmin && !isRealCartomante && !isPaymentApproved;
  const isSessionClosed = liveStatus === 'concluida' || roomAutoClosing;
  const canInteractInRoom = isPaymentApproved && !isSessionClosed;
  const totalAllowedSeconds = liveMinutesIncluded > 0 ? liveMinutesIncluded * 60 : 0;

  const stopMedia = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setMediaActive(false);
  }, []);

  // Live consultation state sync (payment confirmation, sessionStartedAt, status)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'consultations', session.id),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        if (
          data.paymentStatus === 'pago' ||
          data.paymentStatus === 'aguardando_pagamento' ||
          data.paymentStatus === 'cancelado'
        ) {
          setLivePaymentStatus(data.paymentStatus);
        }
        if (
          data.status === 'solicitada' ||
          data.status === 'em_atendimento' ||
          data.status === 'concluida'
        ) {
          setLiveStatus(data.status);
          if (data.status === 'concluida') {
            stopMedia();
          }
        }
        if (typeof data.minutesIncluded === 'number') {
          setLiveMinutesIncluded(data.minutesIncluded);
        }
        if (typeof data.packageType === 'string') {
          setLivePackageType(data.packageType as ConsultationPackageType);
        }
        if (data.sessionStartedAt instanceof Timestamp) {
          setLiveSessionStartedAt(data.sessionStartedAt);
        }
      },
      () => {
        // Keep initial props on transient listener error
      }
    );

    return () => unsub();
  }, [session.id, stopMedia]);

  useEffect(() => {
    if (mode === 'video' && !allowVideo) {
      stopMedia();
      setMode('chat');
    }
  }, [mode, allowVideo, stopMedia]);

  // Start package clock strictly on entering the approved chat/session room
  useEffect(() => {
    if (!isPaymentApproved || totalAllowedSeconds <= 0 || liveStatus === 'concluida') {
      return;
    }
    if (liveSessionStartedAt || startedSessionRef.current) {
      return;
    }

    startedSessionRef.current = true;
    localEntryMsRef.current = Date.now();

    updateDoc(doc(db, 'consultations', session.id), {
      status: 'em_atendimento',
      sessionStartedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // Allow local fallback clock if network write retries
    });
  }, [isPaymentApproved, totalAllowedSeconds, liveStatus, liveSessionStartedAt, session.id]);

  // Countdown tick & automatic room closure when package time finishes
  useEffect(() => {
    if (!isPaymentApproved || totalAllowedSeconds <= 0 || liveStatus === 'concluida') {
      return;
    }

    const startMs =
      liveSessionStartedAt?.toMillis?.() ?? localEntryMsRef.current ?? Date.now();
    if (!localEntryMsRef.current) {
      localEntryMsRef.current = startMs;
    }

    const syncClock = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      setElapsedSeconds(elapsed);

      if (elapsed >= totalAllowedSeconds && !endedSessionRef.current) {
        endedSessionRef.current = true;
        setRoomAutoClosing(true);
        stopMedia();

        updateDoc(doc(db, 'consultations', session.id), {
          status: 'concluida',
          sessionEndedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        if (autoCloseTimeoutRef.current !== null) {
          window.clearTimeout(autoCloseTimeoutRef.current);
        }
        autoCloseTimeoutRef.current = window.setTimeout(() => {
          onClose();
        }, 2500);
      }
    };

    syncClock();
    const timer = window.setInterval(syncClock, 1000);
    return () => window.clearInterval(timer);
  }, [
    isPaymentApproved,
    totalAllowedSeconds,
    liveStatus,
    liveSessionStartedAt,
    session.id,
    stopMedia,
    onClose,
  ]);

  // Elapsed call timer for non-minute calls (e.g., Jogo Completo audio/video)
  useEffect(() => {
    if (!mediaActive || totalAllowedSeconds > 0 || !canInteractInRoom) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mediaActive, totalAllowedSeconds, canInteractInRoom]);

  const markAsRead = useCallback(() => {
    const readUpdate: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    let hasRoleField = false;
    if (user.uid === session.uid) {
      readUpdate.clientLastReadAt = serverTimestamp();
      hasRoleField = true;
    }
    if (user.uid === session.cartomanteOwnerUid) {
      readUpdate.cartomanteLastReadAt = serverTimestamp();
      hasRoleField = true;
    }
    if (!hasRoleField) return;

    updateDoc(doc(db, 'consultations', session.id), readUpdate).catch(() => {});
  }, [session.id, session.uid, session.cartomanteOwnerUid, user.uid]);

  useEffect(() => {
    if (isPaymentApproved) {
      markAsRead();
    }
  }, [isPaymentApproved, markAsRead]);

  useEffect(() => {
    initialLoadedRef.current = false;
    knownMessageIdsRef.current = new Set();

    const messagesRef = collection(db, 'consultations', session.id, 'messages');
    const msgsQuery =
      user.uid === session.uid
        ? query(messagesRef, where('consultationOwnerUid', '==', user.uid), limit(80))
        : user.uid === session.cartomanteOwnerUid
          ? query(messagesRef, where('cartomanteOwnerUid', '==', user.uid), limit(80))
          : query(messagesRef, limit(80));
    const unsubscribe = onSnapshot(
      msgsQuery,
      (snapshot) => {
        const items: ChatMessageDoc[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessageDoc, 'id'>),
        }));
        items.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return ta - tb;
        });

        if (initialLoadedRef.current) {
          const newIncoming = items.filter(
            (m) => !knownMessageIdsRef.current.has(m.id) && m.uid !== user.uid
          );
          if (newIncoming.length > 0) {
            if (soundEnabled) {
              playNotificationChime();
            }
            markAsRead();
          }
        } else {
          initialLoadedRef.current = true;
        }

        items.forEach((m) => knownMessageIdsRef.current.add(m.id));
        setMessages(items);
      },
      (error) => {
        setMediaError('Não foi possível sincronizar todas as mensagens em tempo real.');
        try {
          handleFirestoreError(error, OperationType.LIST, `consultations/${session.id}/messages`);
        } catch {
          // Logged via handleFirestoreError without crashing listener
        }
      }
    );

    return () => unsubscribe();
  }, [session.id, session.uid, session.cartomanteOwnerUid, user.uid, soundEnabled, markAsRead]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    return () => {
      if (autoCloseTimeoutRef.current !== null) {
        window.clearTimeout(autoCloseTimeoutRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const startMediaCall = async (target: 'audio' | 'video') => {
    if (!canInteractInRoom) return;
    if (target === 'video' && !allowVideo) {
      setMediaError('Chamada de vídeo é exclusiva para o pacote Jogo Completo.');
      setMode('chat');
      return;
    }

    setMediaError(null);
    stopMedia();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaError(
        'Seu navegador não liberou acesso direto à câmera/microfone. Use o Chat ao vivo ou chame pelo WhatsApp.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: target === 'video',
      });
      streamRef.current = stream;
      setMediaActive(true);
      setMicMuted(false);
      setCamOff(target !== 'video');

      if (target === 'video' && videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setMediaError(
        'Permissão de microfone/câmera não concedida no navegador. Use o Chat ao vivo ou chame pelo WhatsApp.'
      );
    }
  };

  const toggleMic = () => {
    if (!streamRef.current) return;
    const next = !micMuted;
    streamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  };

  const toggleCam = () => {
    if (!streamRef.current) return;
    const next = !camOff;
    streamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCamOff(next);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canInteractInRoom) {
      setSendError(
        isSessionClosed
          ? 'O tempo do pacote foi encerrado e a sala foi fechada.'
          : 'O envio de mensagens só é liberado após a cartomante confirmar o PIX.'
      );
      return;
    }

    setSendError(null);
    const cleanText = draft.trim().slice(0, 600);
    if (!cleanText) return;

    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const senderName = (userName || user.displayName || user.email || 'Visitante').slice(0, 120);
    const previewText = cleanText.slice(0, 140);
    setSending(true);
    try {
      const batch = writeBatch(db);
      const msgRef = doc(db, 'consultations', session.id, 'messages', msgId);
      const consultationRef = doc(db, 'consultations', session.id);

      batch.set(msgRef, {
        uid: user.uid,
        consultationOwnerUid: session.uid,
        cartomanteOwnerUid: session.cartomanteOwnerUid,
        senderName,
        senderRole: isRealCartomante ? 'cartomante' : 'cliente',
        text: cleanText,
        createdAt: serverTimestamp(),
      });

      const consultationMetaUpdate: Record<string, unknown> = {
        lastMessageText: previewText,
        lastMessageSenderUid: user.uid,
        lastMessageSenderName: senderName,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (user.uid === session.uid) {
        consultationMetaUpdate.clientLastReadAt = serverTimestamp();
      }
      if (user.uid === session.cartomanteOwnerUid) {
        consultationMetaUpdate.cartomanteLastReadAt = serverTimestamp();
      }
      batch.update(consultationRef, consultationMetaUpdate);

      await batch.commit();
      setDraft('');
    } catch (err) {
      setSendError('Não foi possível enviar a mensagem agora.');
      try {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `consultations/${session.id}/messages/${msgId}`
        );
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSending(false);
    }
  };

  const formatTimer = (sec: number) => {
    const safeSec = Math.max(0, Math.floor(sec));
    const m = Math.floor(safeSec / 60)
      .toString()
      .padStart(2, '0');
    const s = (safeSec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const remainingSeconds =
    totalAllowedSeconds > 0 ? Math.max(0, totalAllowedSeconds - elapsedSeconds) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#241738]/45 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Sala de atendimento com ${session.cartomanteName}`}
    >
      <div className="w-full max-w-3xl bg-white border border-[#E3D9EE] rounded-2xl overflow-hidden shadow-xl flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 bg-[#FAF7F2] border-b border-[#E3D9EE] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <SafeImage
              src={session.cartomantePhoto}
              alt={session.cartomanteName}
              className="w-11 h-11 rounded-full object-cover border border-[#D8CCE8] shrink-0"
              fallbackNode={
                <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-lg font-semibold text-[#6D3EC2] shrink-0">
                  {session.cartomanteName.slice(0, 2).toUpperCase()}
                </div>
              }
            />
            <div className="min-w-0">
              <h3 className="font-display text-xl font-semibold text-[#241738] truncate">
                Sala 24h · {session.cartomanteName}
              </h3>
              <p className="text-xs text-[#5C4D73] truncate">
                Cliente: {session.userName} · {PACKAGE_LABELS[livePackageType]} (
                {formatBRL(session.priceBRL)})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {session.whatsappLink && isPaymentApproved && !isSessionClosed && (
              <a
                href={session.whatsappLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C7C74] text-white text-xs font-medium hover:bg-[#16655E] transition-colors whitespace-nowrap"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                stopMedia();
                onClose();
              }}
              aria-label="Fechar sala"
              className="p-2 rounded-lg text-[#5C4D73] hover:bg-[#EFE9F7] hover:text-[#241738]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-6 py-3 bg-white border-b border-[#F0EAF7] flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE]">
            <button
              type="button"
              disabled={!canInteractInRoom}
              onClick={() => {
                stopMedia();
                setMode('chat');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-50 ${
                mode === 'chat' ? 'bg-white text-[#241738] shadow-sm' : 'text-[#5C4D73]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat ao Vivo</span>
            </button>
            <button
              type="button"
              disabled={!canInteractInRoom}
              onClick={() => {
                setMode('audio');
                void startMediaCall('audio');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-50 ${
                mode === 'audio' ? 'bg-white text-[#241738] shadow-sm' : 'text-[#5C4D73]'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Chamada de Áudio</span>
            </button>
            {allowVideo && (
              <button
                type="button"
                disabled={!canInteractInRoom}
                onClick={() => {
                  setMode('video');
                  void startMediaCall('video');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-50 ${
                  mode === 'video' ? 'bg-white text-[#241738] shadow-sm' : 'text-[#5C4D73]'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>Chamada de Vídeo</span>
              </button>
            )}
          </div>

          {totalAllowedSeconds > 0 && isPaymentApproved && !isSessionClosed && (
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums font-semibold">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border ${
                  remainingSeconds <= 60
                    ? 'bg-[#FDF2F2] border-[#F5C6CB] text-[#9B2C2C]'
                    : 'bg-[#EDF7F5] border-[#BDE4DC] text-[#1C7C74]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Restante: {formatTimer(remainingSeconds)}</span>
              </span>
            </div>
          )}

          {totalAllowedSeconds === 0 && mediaActive && !isSessionClosed && (
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums font-medium">
              <span className="text-[#1C7C74]">Chamada ativa · {formatTimer(elapsedSeconds)}</span>
            </div>
          )}
        </div>

        {!isPaymentApproved && livePaymentStatus !== 'cancelado' && (
          <div className="px-6 py-3 bg-[#FDF8EC] border-b border-[#E8D5A7] text-xs text-[#8C5F0B] flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Acesso bloqueado até confirmação do PIX:</strong>{' '}
              {isRealCartomante
                ? 'Confira na sua conta se o PIX caiu e confirme o recebimento no Painel do Cartomante para liberar a entrada do cliente no chat.'
                : `Aguardando ${session.cartomanteName} confirmar o recebimento do PIX na conta dela para liberar sua entrada no chat.`}
            </div>
          </div>
        )}

        {livePaymentStatus === 'cancelado' && (
          <div className="px-6 py-3 bg-[#FDF2F2] border-b border-[#F5C6CB] text-xs text-[#9B2C2C]">
            <strong>PIX não confirmado / cancelado:</strong> este pedido foi cancelado porque o valor não foi localizado na conta.
          </div>
        )}

        {isSessionClosed && (
          <div className="px-6 py-3 bg-[#FDF2F2] border-b border-[#F5C6CB] text-xs text-[#9B2C2C] flex items-center gap-2">
            <TimerOff className="w-4 h-4 shrink-0" />
            <span>
              <strong>Tempo do pacote encerrado — a sala foi fechada.</strong> O atendimento foi
              concluído automaticamente ao término dos minutos contratados.
            </span>
          </div>
        )}

        {canInteractInRoom &&
          mode === 'chat' &&
          (session.channel === 'email' ||
            session.channel === 'audio' ||
            livePackageType === 'email_resposta') && (
            <div className="px-6 py-2.5 bg-[#FDF8EC] border-b border-[#E8D5A7] text-xs text-[#8C5F0B] flex flex-wrap items-center justify-between gap-2">
              <span>
                {session.channel === 'email' || livePackageType === 'email_resposta' ? (
                  <>
                    Consulta por E-mail Espiritual: deixe suas perguntas abaixo.{' '}
                    {session.replyEmail && (
                      <>
                        E-mail para resposta:{' '}
                        <strong className="text-[#241738]">{session.replyEmail}</strong>.
                      </>
                    )}
                  </>
                ) : (
                  'Atendimento por Telefone / Áudio: você pode ativar o microfone acima para falar por áudio ao vivo ou combinar a ligação pelo WhatsApp.'
                )}
              </span>
              {session.replyEmail &&
                (session.channel === 'email' || livePackageType === 'email_resposta') && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(session.replyEmail || '');
                          setCopiedReplyEmail(true);
                          window.setTimeout(() => setCopiedReplyEmail(false), 2000);
                        } catch {
                          // ignore clipboard failure
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-[#E8D5A7] text-[11px] font-medium text-[#241738] hover:border-[#6D3EC2]"
                    >
                      {copiedReplyEmail ? (
                        <>
                          <Check className="w-3 h-3 text-[#1C7C74]" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-[#6D3EC2]" />
                          <span>Copiar E-mail</span>
                        </>
                      )}
                    </button>
                    {isRealCartomante && (
                      <a
                        href={`mailto:${session.replyEmail}?subject=${encodeURIComponent(`Sua Leitura Espiritual - ${session.cartomanteName}`)}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#6D3EC2] text-white text-[11px] font-medium hover:bg-[#5B31A6]"
                      >
                        <Mail className="w-3 h-3" />
                        <span>Responder por E-mail</span>
                      </a>
                    )}
                  </div>
                )}
            </div>
          )}

        {canInteractInRoom && mode !== 'chat' && (
          <div className="p-6 bg-[#F6F2FB] border-b border-[#E3D9EE]">
            {mediaError ? (
              <div className="bg-white border border-[#E3D9EE] rounded-xl p-5 text-center">
                <p className="text-sm text-[#5C4D73] mb-4">{mediaError}</p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => void startMediaCall(mode)}
                    className="px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium"
                  >
                    Tentar Novamente
                  </button>
                  {session.whatsappLink && (
                    <a
                      href={session.whatsappLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-lg bg-[#1C7C74] text-white text-xs font-medium"
                    >
                      Chamar por Áudio no WhatsApp
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                {mode === 'video' ? (
                  <div className="w-full max-w-md aspect-video rounded-xl overflow-hidden border border-[#D8CCE8] bg-[#241738] mb-4 relative">
                    <video
                      ref={videoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`w-full h-full object-cover ${camOff ? 'opacity-20' : 'opacity-100'}`}
                    />
                    {!mediaActive && (
                      <div className="absolute inset-0 flex items-center justify-center text-white text-xs">
                        Iniciando câmera...
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="w-24 h-24 rounded-full bg-white border-2 border-[#6D3EC2]/30 flex items-center justify-center mb-4">
                    <Mic className="w-9 h-9 text-[#6D3EC2]" />
                  </div>
                )}

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={toggleMic}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium border ${
                      micMuted
                        ? 'bg-[#FDF2F2] text-[#9B2C2C] border-[#F5C6CB]'
                        : 'bg-white text-[#241738] border-[#D8CCE8]'
                    }`}
                  >
                    {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span>{micMuted ? 'Microfone Mudo' : 'Microfone Ativo'}</span>
                  </button>

                  {mode === 'video' && (
                    <button
                      type="button"
                      onClick={toggleCam}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium border ${
                        camOff
                          ? 'bg-[#FDF2F2] text-[#9B2C2C] border-[#F5C6CB]'
                          : 'bg-white text-[#241738] border-[#D8CCE8]'
                      }`}
                    >
                      {camOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                      <span>{camOff ? 'Câmera Pausada' : 'Câmera Ativa'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      stopMedia();
                      setMode('chat');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#9B2C2C] text-white text-xs font-medium"
                  >
                    <PhoneOff className="w-4 h-4" />
                    <span>Encerrar Chamada</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6 space-y-3 bg-[#FAF8FC] min-h-[240px]">
          {isClientLockedByPayment ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-2.5 max-w-md mx-auto">
              <div className="w-12 h-12 rounded-full bg-[#FDF8EC] border border-[#E8D5A7] flex items-center justify-center text-[#B07D16]">
                <Lock className="w-5 h-5" />
              </div>
              <h4 className="font-display text-xl font-semibold text-[#241738]">
                Sala Aguardando Confirmação do PIX
              </h4>
              <p className="text-xs text-[#5C4D73] leading-relaxed">
                Assim que <strong>{session.cartomanteName}</strong> confirmar o recebimento do PIX na
                conta dela, a sala abrirá automaticamente e seu pacote começará a contar a partir
                desse momento.
              </p>
            </div>
          ) : messages.length === 0 ? (
            <p className="text-sm text-center text-[#5C4D73] py-8">
              {isSessionClosed
                ? 'Esta sala de atendimento já foi encerrada.'
                : 'Pagamento PIX confirmado! Envie sua mensagem abaixo para iniciar o atendimento.'}
            </p>
          ) : (
            messages.map((msg) => {
              const isMine = msg.uid === user.uid;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <span className="text-[11px] text-[#7D6E96] mb-1">
                    {msg.senderName} ({msg.senderRole === 'cartomante' ? 'Cartomante' : 'Cliente'}) ·{' '}
                    {msg.createdAt?.toDate
                      ? msg.createdAt.toDate().toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'Agora'}
                  </span>
                  <div
                    className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                      isMine
                        ? 'bg-[#6D3EC2] text-white rounded-br-sm'
                        : 'bg-white border border-[#E3D9EE] text-[#241738] rounded-bl-sm'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {sendError && (
          <p className="px-4 py-2 bg-[#FDF2F2] border-t border-[#F5C6CB] text-xs text-[#9B2C2C]">
            {sendError}
          </p>
        )}

        <form
          onSubmit={handleSendMessage}
          className="p-4 bg-white border-t border-[#E3D9EE] flex items-center gap-3"
        >
          <input
            type="text"
            maxLength={600}
            disabled={!canInteractInRoom}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              !isPaymentApproved
                ? 'Aguardando confirmação do PIX pela cartomante...'
                : isSessionClosed
                  ? 'Tempo do pacote encerrado — sala fechada'
                  : 'Escreva sua mensagem...'
            }
            className="flex-1 px-4 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!canInteractInRoom || sending || !draft.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span>Enviar</span>
          </button>
        </form>
      </div>
    </div>
  );
};
