import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Check,
  Edit3,
  MessageSquare,
  Send,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CartomanteFeedbackRecord,
  CartomanteProfile,
  ConsultationChannel,
  ConsultationRecord,
  ZodiacSign,
} from '../data/mysticData';
import { SafeImage } from './SafeImage';

interface CartomanteFeedbackSectionProps {
  user: User | null;
  userName: string;
  userPhoto: string;
  userSign: ZodiacSign | '';
  isAdmin: boolean;
  cartomantes: CartomanteProfile[];
  consultations: ConsultationRecord[];
  feedbacks: CartomanteFeedbackRecord[];
  preselectedCartomanteId: string | null;
  preselectedChannel: ConsultationChannel | null;
  preselectedConsultationId: string | null;
  onRequireLogin: () => void;
  onViewAuthorProfile: (uid: string, fallbackName: string, fallbackPhoto?: string) => void;
}

type ChannelType = ConsultationChannel;

const CHANNEL_LABELS: Record<ChannelType, string> = {
  chat: 'Chat ao Vivo',
  audio: 'Telefone / Áudio',
  video: 'Chamada de Vídeo',
  email: 'E-mail Espiritual',
  whatsapp: 'WhatsApp',
};

const RATING_LABELS: Record<number, string> = {
  1: 'Precisa melhorar',
  2: 'Regular',
  3: 'Bom atendimento',
  4: 'Muito bom',
  5: 'Excelente atendimento',
};

function formatDatePtBr(ts?: { toDate?: () => Date } | null): string {
  if (!ts?.toDate) return 'Agora';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(ts.toDate());
  } catch {
    return 'Recente';
  }
}

export const CartomanteFeedbackSection: React.FC<CartomanteFeedbackSectionProps> = ({
  user,
  userName,
  userPhoto,
  userSign,
  isAdmin,
  cartomantes,
  consultations,
  feedbacks,
  preselectedCartomanteId,
  preselectedChannel,
  preselectedConsultationId,
  onRequireLogin,
  onViewAuthorProfile,
}) => {
  const [filterGuideId, setFilterGuideId] = useState<string>('all');
  const [selectedGuideId, setSelectedGuideId] = useState<string>('');
  const [selectedConsultationId, setSelectedConsultationId] = useState<string>('');
  const [channel, setChannel] = useState<ChannelType>('chat');
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRating, setEditRating] = useState<number>(5);
  const [editChannel, setEditChannel] = useState<ChannelType>('chat');
  const [editComment, setEditComment] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Sync default selected cartomante when list loads
  useEffect(() => {
    if (cartomantes.length === 0) {
      setSelectedGuideId('');
      return;
    }
    if (!cartomantes.some((g) => g.id === selectedGuideId)) {
      setSelectedGuideId(cartomantes[0].id);
    }
  }, [cartomantes, selectedGuideId]);

  // Apply external preselection when user clicks "Avaliar" on a guide or consultation
  useEffect(() => {
    if (preselectedCartomanteId && cartomantes.some((g) => g.id === preselectedCartomanteId)) {
      setSelectedGuideId(preselectedCartomanteId);
      setFilterGuideId(preselectedCartomanteId);
    }
    if (preselectedChannel) {
      setChannel(preselectedChannel);
    }
    if (preselectedConsultationId) {
      setSelectedConsultationId(preselectedConsultationId);
    }
  }, [preselectedCartomanteId, preselectedChannel, preselectedConsultationId, cartomantes]);

  const userMatchingConsultations = useMemo(() => {
    if (!user || !selectedGuideId) return [];
    return consultations.filter(
      (c) => c.uid === user.uid && c.cartomanteId === selectedGuideId
    );
  }, [consultations, user, selectedGuideId]);

  // Keep selectedConsultationId valid for the chosen cartomante
  useEffect(() => {
    if (!selectedConsultationId) return;
    if (!userMatchingConsultations.some((c) => c.id === selectedConsultationId)) {
      setSelectedConsultationId('');
    }
  }, [userMatchingConsultations, selectedConsultationId]);

  const filteredFeedbacks = useMemo(() => {
    if (filterGuideId === 'all') return feedbacks;
    return feedbacks.filter((f) => f.cartomanteId === filterGuideId);
  }, [feedbacks, filterGuideId]);

  const stats = useMemo(() => {
    const source = filteredFeedbacks;
    if (source.length === 0) {
      return { count: 0, average: null as number | null };
    }
    const sum = source.reduce((acc, item) => acc + item.rating, 0);
    return {
      count: source.length,
      average: sum / source.length,
    };
  }, [filteredFeedbacks]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!user) {
      onRequireLogin();
      return;
    }

    const guide = cartomantes.find((g) => g.id === selectedGuideId);
    if (!guide) {
      setErrorMsg('Selecione a cartomante que realizou seu atendimento.');
      return;
    }

    const cleanComment = comment.trim().slice(0, 500);
    if (cleanComment.length < 10) {
      setErrorMsg('Conte um pouco mais sobre como foi o atendimento (mínimo de 10 caracteres).');
      return;
    }

    const safeRating = Math.min(5, Math.max(1, Math.round(rating)));
    const safeAuthorName =
      (userName || user.displayName || user.email?.split('@')[0] || 'Visitante')
        .trim()
        .slice(0, 120) || 'Visitante';
    const safePhoto = userPhoto && userPhoto.length <= 100000 ? userPhoto : '';
    const feedbackId = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    setSubmitting(true);
    try {
      await setDoc(doc(db, 'cartomanteFeedbacks', feedbackId), {
        id: feedbackId,
        uid: user.uid,
        authorName: safeAuthorName,
        ...(safePhoto ? { authorPhoto: safePhoto } : {}),
        ...(userSign ? { authorSign: userSign } : {}),
        cartomanteId: guide.id,
        cartomanteName: guide.name.slice(0, 80),
        ...(selectedConsultationId ? { consultationId: selectedConsultationId } : {}),
        channel,
        rating: safeRating,
        comment: cleanComment,
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setComment('');
      setRating(5);
      setSelectedConsultationId('');
      setFilterGuideId(guide.id);
      setSuccessMsg(`Obrigado! Sua avaliação sobre ${guide.name} foi publicada.`);
    } catch (err) {
      setErrorMsg('Não foi possível publicar seu feedback agora. Tente novamente.');
      try {
        handleFirestoreError(err, OperationType.CREATE, `cartomanteFeedbacks/${feedbackId}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (item: CartomanteFeedbackRecord) => {
    setEditingId(item.id);
    setEditRating(item.rating);
    setEditChannel(item.channel);
    setEditComment(item.comment);
    setErrorMsg(null);
  };

  const handleSaveEdit = async (item: CartomanteFeedbackRecord) => {
    if (!user) return;
    const cleanComment = editComment.trim().slice(0, 500);
    if (cleanComment.length < 10) {
      setErrorMsg('O comentário precisa ter pelo menos 10 caracteres.');
      return;
    }

    setSavingEdit(true);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'cartomanteFeedbacks', item.id), {
        rating: Math.min(5, Math.max(1, Math.round(editRating))),
        channel: editChannel,
        comment: cleanComment,
        updatedAt: serverTimestamp(),
      });
      setEditingId(null);
    } catch (err) {
      setErrorMsg('Não foi possível atualizar a avaliação.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `cartomanteFeedbacks/${item.id}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (feedbackId: string) => {
    if (!user) return;
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'cartomanteFeedbacks', feedbackId));
    } catch (err) {
      setErrorMsg('Não foi possível excluir a avaliação.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `cartomanteFeedbacks/${feedbackId}`);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  };

  return (
    <section id="avaliacoes" className="py-12 md:py-16 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-6">
        {/* Section Header + Clean Tabular Stats */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8 pb-6 border-b border-white/15">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#E6B85C] mb-2">
              Avaliações Reais · Experiência dos Consulentes
            </p>
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-white text-balance">
              Feedbacks sobre o Atendimento com as Cartomantes
            </h2>
            <p className="mt-3 text-base text-[#D8CBEA] leading-relaxed">
              Leia relatos enviados por usuários após suas consultas e compartilhe como foi o seu
              atendimento por Chat, Áudio, Vídeo ou WhatsApp.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 shrink-0">
            <div>
              <p className="text-xs text-[#D8CBEA]">Média geral</p>
              <p className="font-display text-3xl font-semibold text-white font-mono tabular-nums">
                {stats.average !== null ? `${stats.average.toFixed(1)} / 5.0` : '—'}
              </p>
            </div>
            <div className="h-10 w-px bg-white/15" aria-hidden="true" />
            <div>
              <p className="text-xs text-[#D8CBEA]">Avaliações publicadas</p>
              <p className="font-display text-3xl font-semibold text-[#CBB2FF] font-mono tabular-nums">
                {stats.count}
              </p>
            </div>
          </div>
        </div>

        {/* Cartomante Filter Bar */}
        {cartomantes.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
            <div className="flex items-center gap-2 text-xs text-[#D8CBEA]">
              <span className="font-medium text-white">Filtrar avaliações:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFilterGuideId('all')}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  filterGuideId === 'all'
                    ? 'bg-[#6D3EC2] border-[#6D3EC2] text-white'
                    : 'bg-white border-[#D8CCE8] text-[#241738] hover:border-[#6D3EC2]'
                }`}
              >
                Todas ({feedbacks.length})
              </button>
              {cartomantes.map((g) => {
                const guideCount = feedbacks.filter((f) => f.cartomanteId === g.id).length;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setFilterGuideId(g.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                      filterGuideId === g.id
                        ? 'bg-[#6D3EC2] border-[#6D3EC2] text-white'
                        : 'bg-white border-[#D8CCE8] text-[#241738] hover:border-[#6D3EC2]'
                    }`}
                  >
                    {g.name} ({guideCount})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 5 Columns: Real Feedback Submission Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 relative parchment-surface border border-[#E3D9EE] rounded-2xl p-6 md:p-7 space-y-4"
          >
            <div>
              <p className="text-xs font-medium tracking-[0.18em] uppercase text-[#B07D16] mb-1">
                Deixe seu Depoimento
              </p>
              <h3 className="font-display text-2xl font-semibold text-[#241738]">
                Avaliar Atendimento
              </h3>
            </div>

            {cartomantes.length === 0 ? (
              <p className="text-sm text-[#5C4D73] leading-relaxed">
                Assim que houver cartomantes cadastradas no portal, você poderá enviar sua
                avaliação aqui.
              </p>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="feedback-cartomante"
                    className="block text-xs font-medium text-[#241738] mb-1.5"
                  >
                    Cartomante atendida
                  </label>
                  <select
                    id="feedback-cartomante"
                    value={selectedGuideId}
                    onChange={(e) => {
                      setSelectedGuideId(e.target.value);
                      setSelectedConsultationId('');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  >
                    {cartomantes.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.specialty})
                      </option>
                    ))}
                  </select>
                </div>

                {user && userMatchingConsultations.length > 0 && (
                  <div>
                    <label
                      htmlFor="feedback-consultation"
                      className="block text-xs font-medium text-[#241738] mb-1.5"
                    >
                      Vincular atendimento do portal (opcional)
                    </label>
                    <select
                      id="feedback-consultation"
                      value={selectedConsultationId}
                      onChange={(e) => setSelectedConsultationId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    >
                      <option value="">Sem vínculo específico (ex.: atendimento direto)</option>
                      {userMatchingConsultations.map((c) => (
                        <option key={c.id} value={c.id}>
                          {CHANNEL_LABELS[c.channel || 'chat']} · {c.topic.slice(0, 48)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <span className="block text-xs font-medium text-[#241738] mb-1.5">
                    Nota do atendimento
                  </span>
                  <div className="flex items-center justify-between gap-3 bg-white border border-[#D8CCE8] rounded-lg px-3.5 py-2.5">
                    <div className="flex items-center gap-1" role="group" aria-label="Nota de 1 a 5 estrelas">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRating(star)}
                          aria-label={`${star} estrela${star > 1 ? 's' : ''}`}
                          className="p-1 rounded hover:bg-[#FAF7FD] transition-colors"
                        >
                          <Star
                            className={`w-5 h-5 ${
                              star <= rating
                                ? 'fill-[#B07D16] text-[#B07D16]'
                                : 'text-[#D8CCE8]'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <span className="text-xs font-medium text-[#5C4D73] font-mono tabular-nums">
                      {rating}.0 · {RATING_LABELS[rating]}
                    </span>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#241738] mb-1.5">
                    Canal do atendimento
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(['chat', 'audio', 'video', 'email', 'whatsapp'] as ChannelType[]).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => setChannel(ch)}
                        className={`px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                          channel === ch
                            ? 'bg-[#6D3EC2] border-[#6D3EC2] text-white'
                            : 'bg-white border-[#D8CCE8] text-[#241738] hover:border-[#6D3EC2]'
                        }`}
                      >
                        {ch === 'chat'
                          ? 'Chat'
                          : ch === 'audio'
                            ? 'Áudio'
                            : ch === 'video'
                              ? 'Vídeo'
                              : ch === 'email'
                                ? 'E-mail'
                                : 'WhatsApp'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="feedback-comment"
                      className="text-xs font-medium text-[#241738]"
                    >
                      Como foi sua consulta?
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-[#7D6E96]">
                      {comment.trim().length}/500
                    </span>
                  </div>
                  <textarea
                    id="feedback-comment"
                    rows={4}
                    minLength={10}
                    maxLength={500}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Compartilhe como foi a clareza, acolhimento e precisão da leitura com a cartomante."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  />
                </div>

                {errorMsg && (
                  <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2.5">
                    {errorMsg}
                  </p>
                )}

                {successMsg && (
                  <p className="text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2.5">
                    {successMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {user
                      ? submitting
                        ? 'Publicando avaliação...'
                        : 'Publicar Feedback'
                      : 'Entrar na Conta para Avaliar'}
                  </span>
                </button>
              </>
            )}
          </form>

          {/* Right 7 Columns: Published User Feedbacks */}
          <div className="lg:col-span-7 space-y-4">
            {filteredFeedbacks.length === 0 ? (
              <div className="bg-white border border-[#E3D9EE] rounded-2xl p-8 text-center space-y-2">
                <MessageSquare className="w-8 h-8 text-[#6D3EC2] mx-auto" />
                <h3 className="font-display text-2xl font-semibold text-[#241738]">
                  Nenhuma avaliação publicada neste filtro ainda
                </h3>
                <p className="text-sm text-[#5C4D73] max-w-md mx-auto leading-relaxed">
                  Exibimos apenas depoimentos reais enviados por usuários autenticados após seus
                  atendimentos. Seja o primeiro a compartilhar sua experiência.
                </p>
              </div>
            ) : (
              filteredFeedbacks.map((item) => {
                const canModify = Boolean(user && (user.uid === item.uid || isAdmin));
                const isEditing = editingId === item.id;

                return (
                  <article
                    key={item.id}
                    className="bg-white border border-[#E3D9EE] rounded-2xl p-5 md:p-6 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() =>
                            onViewAuthorProfile(item.uid, item.authorName, item.authorPhoto)
                          }
                          className="shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/40"
                          title={`Ver perfil de ${item.authorName}`}
                        >
                          {item.authorPhoto ? (
                            <SafeImage
                              src={item.authorPhoto}
                              alt={item.authorName}
                              className="w-11 h-11 rounded-full object-cover border border-[#D8CCE8]"
                              fallbackNode={
                                <div className="w-11 h-11 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] flex items-center justify-center font-display text-lg font-semibold text-[#6D3EC2]">
                                  {item.authorName.slice(0, 1).toUpperCase()}
                                </div>
                              }
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] flex items-center justify-center font-display text-lg font-semibold text-[#6D3EC2]">
                              {item.authorName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                        </button>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                onViewAuthorProfile(item.uid, item.authorName, item.authorPhoto)
                              }
                              className="text-sm font-semibold text-[#241738] hover:text-[#6D3EC2] hover:underline truncate"
                            >
                              {item.authorName}
                            </button>
                            {item.authorSign && (
                              <>
                                <span aria-hidden="true" className="text-xs text-[#8E7FA5]">
                                  ·
                                </span>
                                <span className="text-xs text-[#5C4D73]">{item.authorSign}</span>
                              </>
                            )}
                            <span aria-hidden="true" className="text-xs text-[#8E7FA5]">
                              ·
                            </span>
                            <span className="text-xs text-[#7D6E96] font-mono tabular-nums">
                              {formatDatePtBr(item.createdAt)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5C4D73] mt-0.5">
                            <span>
                              Atendimento com{' '}
                              <strong className="font-medium text-[#241738]">
                                {item.cartomanteName}
                              </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{CHANNEL_LABELS[item.channel]}</span>
                            {item.consultationId && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#1C7C74] font-medium">
                                  Atendimento registrado no portal
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div
                          className="inline-flex items-center gap-1"
                          aria-label={`Avaliação ${item.rating} de 5 estrelas`}
                        >
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-3.5 h-3.5 ${
                                star <= item.rating
                                  ? 'fill-[#B07D16] text-[#B07D16]'
                                  : 'text-[#E3D9EE]'
                              }`}
                            />
                          ))}
                          <span className="ml-1 text-xs font-mono tabular-nums font-semibold text-[#241738]">
                            {item.rating}.0
                          </span>
                        </div>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="pt-2 space-y-3 border-t border-[#ECE4F5]">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => setEditRating(star)}
                                aria-label={`Alterar para ${star} estrelas`}
                                className="p-1"
                              >
                                <Star
                                  className={`w-4 h-4 ${
                                    star <= editRating
                                      ? 'fill-[#B07D16] text-[#B07D16]'
                                      : 'text-[#D8CCE8]'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>

                          <select
                            value={editChannel}
                            onChange={(e) => setEditChannel(e.target.value as ChannelType)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-xs text-[#241738]"
                          >
                            <option value="chat">Chat ao Vivo</option>
                            <option value="audio">Telefone / Áudio</option>
                            <option value="video">Chamada de Vídeo</option>
                            <option value="email">E-mail Espiritual</option>
                            <option value="whatsapp">WhatsApp</option>
                          </select>
                        </div>

                        <textarea
                          rows={3}
                          minLength={10}
                          maxLength={500}
                          value={editComment}
                          onChange={(e) => setEditComment(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738]"
                        />

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-[#5C4D73] hover:text-[#241738]"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Cancelar</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => void handleSaveEdit(item)}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] disabled:opacity-60"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{savingEdit ? 'Salvando...' : 'Salvar'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm text-[#241738] leading-relaxed">
                          “{item.comment}”
                        </p>

                        {canModify && (
                          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#F4EFFA] text-xs">
                            <button
                              type="button"
                              onClick={() => handleStartEdit(item)}
                              className="inline-flex items-center gap-1 text-[#5C4D73] hover:text-[#6D3EC2] transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(item.id)}
                              className="inline-flex items-center gap-1 text-[#8E7FA5] hover:text-[#9B2C2C] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Excluir</span>
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
