import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Lock,
  Mail,
  MessageSquare,
  Mic,
  Phone,
  Plus,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { ADMIN_EMAIL, db, handleFirestoreError, logFirestoreError, OperationType } from '../firebase';
import {
  ADMIN_AD_FEE_MONTHLY_BRL,
  ADMIN_AD_PIX_KEY,
  ASTRO_MINUTE_PACKS,
  CARTOMANTE_SPECIALTIES,
  CartomanteFeedbackRecord,
  CartomanteProfile,
  CartomanteSpecialty,
  ConsultationChannel,
  ConsultationPackageType,
  ConsultationRecord,
  DEFAULT_EMAIL_CONSULTATION_PRICE,
  DEFAULT_PRICE_PER_MINUTE,
  getCartomanteAdFeeInfo,
  isCartomanteAdActive,
  matchesCartomanteQuery,
  PaymentOrder,
  SitePricingSettings,
  STANDARD_PRICE_1_QUESTION,
  STANDARD_PRICE_3_QUESTIONS,
} from '../data/mysticData';
import { formatBRL } from '../utils/imageResize';
import { readLocalCache, writeLocalCache } from '../utils/localCache';
import { SafeImage } from './SafeImage';
import {
  isValidEmailAddress,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
} from '../utils/paymentHelpers';
import { PendingConsultationCheckout } from './AstroCheckoutModal';
import { ActiveConsultationSession } from './LiveSessionModal';
import { CartomanteAdminEditorModal } from './CartomanteAdminEditorModal';

export type SpecialtyFilter = 'Todos' | CartomanteSpecialty;

interface CartomantesDirectoryProps {
  user: User | null;
  userName?: string;
  isAdmin?: boolean;
  consultations: ConsultationRecord[];
  feedbacks?: CartomanteFeedbackRecord[];
  paymentOrders?: PaymentOrder[];
  receivedPaymentOrders?: PaymentOrder[];
  unreadIds: Set<string>;
  browserPermission: NotificationPermission | 'unsupported';
  onEnableBrowserNotifications: () => void;
  onOpenSession: (session: ActiveConsultationSession, mode: 'chat' | 'audio' | 'video') => void;
  onRequireLogin: () => void;
  onStartConsultationCheckout?: (pending: PendingConsultationCheckout) => void;
  onCartomantesLoaded?: (list: CartomanteProfile[]) => void;
  onEvaluateCartomante?: (
    guideId: string,
    preferredChannel?: ConsultationChannel,
    consultationId?: string
  ) => void;
  searchQuery?: string;
  onSearchQueryChange?: (value: string) => void;
  externalSpecialtyFilter?: { specialty: SpecialtyFilter; nonce: number } | null;
  externalGuideSelection?: { guideId: string; nonce: number } | null;
  onGoToWorkWithUs?: () => void;
  isCartomanteUser?: boolean;
  myCartomante?: CartomanteProfile | null;
  onOpenPayoutSettings?: () => void;
  onOpenCartomantePanel?: () => void;
  unreadStaffChatCount?: number;
  onOpenStaffChat?: () => void;
}

type ChannelFilter = 'todos' | 'chat' | 'audio' | 'video' | 'email';
type PackageType = ConsultationPackageType;
type ChannelType = ConsultationChannel;

const STATUS_LABELS: Record<ConsultationRecord['status'], string> = {
  solicitada: 'Solicitada',
  em_atendimento: 'Em Atendimento',
  concluida: 'Concluída',
};

const CHANNEL_LABELS: Record<ChannelType, string> = {
  chat: 'Chat ao Vivo',
  audio: 'Telefone / Áudio',
  video: 'Chamada de Vídeo',
  email: 'E-mail Espiritual',
  whatsapp: 'WhatsApp',
};

const STATUS_BADGE_META: Record<
  NonNullable<CartomanteProfile['statusBadge']>,
  { label: string; dotClass: string; badgeClass: string }
> = {
  online: {
    label: 'Online Agora',
    dotClass: 'bg-[#1C7C74]',
    badgeClass: 'bg-[#EDF7F5] text-[#1C7C74] border-[#BDE4DC]',
  },
  em_consulta: {
    label: 'Em Atendimento',
    dotClass: 'bg-[#B07D16]',
    badgeClass: 'bg-[#FDF8EC] text-[#8C5F0B] border-[#E8D5A7]',
  },
  indisponivel: {
    label: 'Indisponível',
    dotClass: 'bg-[#8E7FA5]',
    badgeClass: 'bg-[#FAF8FC] text-[#5C4D73] border-[#D8CCE8]',
  },
};

export const CartomantesDirectory: React.FC<CartomantesDirectoryProps> = ({
  user,
  isAdmin: isAdminProp,
  consultations,
  feedbacks = [],
  paymentOrders = [],
  receivedPaymentOrders = [],
  unreadIds,
  browserPermission,
  onEnableBrowserNotifications,
  onOpenSession,
  onRequireLogin,
  onStartConsultationCheckout,
  onCartomantesLoaded,
  onEvaluateCartomante,
  searchQuery = '',
  onSearchQueryChange,
  externalSpecialtyFilter = null,
  externalGuideSelection = null,
  onGoToWorkWithUs,
  isCartomanteUser = false,
  myCartomante = null,
  onOpenPayoutSettings,
  onOpenCartomantePanel,
  unreadStaffChatCount = 0,
  onOpenStaffChat,
}) => {
  const [firestoreCartomantes, setFirestoreCartomantes] = useState<CartomanteProfile[]>(() =>
    readLocalCache<CartomanteProfile[]>('cartomantes', [])
  );
  const [filter, setFilter] = useState<SpecialtyFilter>('Todos');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('todos');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [showOrdersHistory, setShowOrdersHistory] = useState(false);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  const [selectedGuideId, setSelectedGuideId] = useState<string>('');
  const [packageType, setPackageType] = useState<PackageType>('por_minuto');
  const [selectedMinuteDuration, setSelectedMinuteDuration] = useState<5 | 10 | 15 | 20 | 30>(10);
  const [channel, setChannel] = useState<ChannelType>('chat');
  const [modality, setModality] = useState<string>('Tarot de Marselha');
  const [topic, setTopic] = useState('');
  const [replyEmail, setReplyEmail] = useState<string>(() => user?.email || '');
  const [replyEmailEdited, setReplyEmailEdited] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [profileModalGuideId, setProfileModalGuideId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [globalPricing, setGlobalPricing] = useState<SitePricingSettings>({
    singleQuestionPrice: STANDARD_PRICE_1_QUESTION,
    threeQuestionsPrice: STANDARD_PRICE_3_QUESTIONS,
  });

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingGuide, setEditingGuide] = useState<CartomanteProfile | null>(null);

  const isAdmin = Boolean(isAdminProp ?? (user?.email === ADMIN_EMAIL && user?.emailVerified));
  const isEmailConsultation = channel === 'email' || packageType === 'email_resposta';

  useEffect(() => {
    if (!replyEmailEdited && user?.email) {
      setReplyEmail(user.email);
    }
  }, [user?.email, replyEmailEdited]);

  const profileModalGuide = useMemo(
    () =>
      profileModalGuideId
        ? firestoreCartomantes.find(
            (g) =>
              g.id === profileModalGuideId &&
              (isCartomanteAdActive(g) || isAdmin || (user?.uid && g.ownerUid === user.uid))
          ) || null
        : null,
    [firestoreCartomantes, profileModalGuideId, isAdmin, user?.uid]
  );

  // Listen to admin-controlled objective question pricing
  useEffect(() => {
    const pricingRef = doc(db, 'siteSettings', 'pricing');
    const unsub = onSnapshot(
      pricingRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setGlobalPricing({
            singleQuestionPrice: Number(data.singleQuestionPrice ?? STANDARD_PRICE_1_QUESTION),
            threeQuestionsPrice: Number(data.threeQuestionsPrice ?? STANDARD_PRICE_3_QUESTIONS),
          });
        }
      },
      () => {}
    );
    return () => unsub();
  }, []);

  // Load real cartomante profiles from Firestore with limit(40) + local fallback cache
  useEffect(() => {
    const q = query(
      collection(db, 'cartomantes'),
      where('visibility', '==', 'public'),
      limit(40)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: CartomanteProfile[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          const name = String(data.name || 'Cartomante');
          const initials = name
            .split(' ')
            .filter(Boolean)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() || '')
            .join('');
          return {
            id: docSnap.id,
            ownerUid: String(data.ownerUid || ''),
            name,
            title: String(data.title || 'Guia Espiritual'),
            specialty: (data.specialty as CartomanteProfile['specialty']) || 'Tarot',
            experience: String(data.experience || 'Atendimento 24h'),
            availability: String(data.availability || 'Disponível 24h'),
            description: String(data.description || ''),
            modalities: Array.isArray(data.modalities) ? data.modalities : ['Tarot'],
            whatsappLink: String(data.whatsappLink || ''),
            pricePerMinuteBRL: Number(data.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE),
            emailConsultationPriceBRL: Number(
              data.emailConsultationPriceBRL ?? DEFAULT_EMAIL_CONSULTATION_PRICE
            ),
            singleQuestionPrice: Number(data.singleQuestionPrice ?? STANDARD_PRICE_1_QUESTION),
            threeQuestionsPrice: Number(data.threeQuestionsPrice ?? STANDARD_PRICE_3_QUESTIONS),
            fullReadingPrice: Number(data.fullReadingPrice ?? 120),
            supportsChat: Boolean(data.supportsChat ?? true),
            supportsAudio: Boolean(data.supportsAudio ?? true),
            supportsVideo: Boolean(data.supportsVideo ?? true),
            supportsEmail: data.supportsEmail !== false,
            statusBadge: (data.statusBadge as CartomanteProfile['statusBadge']) || 'online',
            totalConsultations: Number(data.totalConsultations ?? 0),
            canPublishCommunity: Boolean(data.canPublishCommunity ?? false),
            hasDirectPix: Boolean(data.hasDirectPix ?? false),
            adFeeMonthlyBRL:
              data.adFeeMonthlyBRL !== undefined
                ? Number(data.adFeeMonthlyBRL)
                : ADMIN_AD_FEE_MONTHLY_BRL,
            adFeeStatus:
              data.adFeeStatus === 'pendente' ||
              data.adFeeStatus === 'aguardando_aprovacao' ||
              data.adFeeStatus === 'ativo' ||
              data.adFeeStatus === 'vencido'
                ? data.adFeeStatus
                : undefined,
            adFeePaidUntil: data.adFeePaidUntil ?? null,
            adFeeLastReportedAt: data.adFeeLastReportedAt ?? null,
            adFeeLastApprovedAt: data.adFeeLastApprovedAt ?? null,
            adFeePaymentNote: data.adFeePaymentNote ? String(data.adFeePaymentNote) : undefined,
            photoURL: data.photoURL ? String(data.photoURL) : undefined,
            initials: initials || 'CT',
            auraHue: 'from-[#F3EEF9] to-[#FAF7F2]',
          };
        });
        setFirestoreCartomantes(items);
        writeLocalCache('cartomantes', items);
        onCartomantesLoaded?.(items);
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, 'cartomantes');
      }
    );
    return () => unsubscribe();
  }, [onCartomantesLoaded]);

  const activeStorefrontGuides = useMemo(
    () => firestoreCartomantes.filter((g) => isCartomanteAdActive(g)),
    [firestoreCartomantes]
  );

  // Keep selectedGuideId synchronized with active guides on storefront
  useEffect(() => {
    if (activeStorefrontGuides.length === 0) {
      setSelectedGuideId('');
      return;
    }
    const stillExists = activeStorefrontGuides.some((g) => g.id === selectedGuideId);
    if (!stillExists) {
      setSelectedGuideId(activeStorefrontGuides[0].id);
      setModality(activeStorefrontGuides[0].modalities[0] || 'Tarot');
    }
  }, [activeStorefrontGuides, selectedGuideId]);

  // Support direct shareable URL ?cartomante=<id>
  useEffect(() => {
    if (typeof window === 'undefined' || firestoreCartomantes.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const targetSlug = params.get('cartomante');
    if (targetSlug) {
      const found =
        activeStorefrontGuides.find((g) => g.id === targetSlug) ||
        firestoreCartomantes.find(
          (g) => g.id === targetSlug && (isAdmin || (user?.uid && g.ownerUid === user.uid))
        );
      if (found) {
        setProfileModalGuideId(found.id);
        setSelectedGuideId(found.id);
        setModality(found.modalities[0] || 'Tarot');
      }
    }
  }, [activeStorefrontGuides, firestoreCartomantes, isAdmin, user?.uid]);

  const selectedGuide = useMemo(
    () => activeStorefrontGuides.find((g) => g.id === selectedGuideId) || activeStorefrontGuides[0] || null,
    [activeStorefrontGuides, selectedGuideId]
  );

  const selectedPriceBRL = useMemo(() => {
    const ratePerMin = selectedGuide?.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE;
    if (packageType === 'por_minuto') {
      return Number((ratePerMin * selectedMinuteDuration).toFixed(2));
    }
    if (packageType === 'pacote_15') return ASTRO_MINUTE_PACKS[0].priceBRL;
    if (packageType === 'pacote_30') return ASTRO_MINUTE_PACKS[1].priceBRL;
    if (packageType === 'pacote_60') return ASTRO_MINUTE_PACKS[2].priceBRL;
    if (packageType === 'email_resposta') {
      return selectedGuide?.emailConsultationPriceBRL ?? DEFAULT_EMAIL_CONSULTATION_PRICE;
    }
    if (packageType === '1_pergunta') {
      return selectedGuide?.singleQuestionPrice ?? globalPricing.singleQuestionPrice;
    }
    if (packageType === '3_perguntas') {
      return selectedGuide?.threeQuestionsPrice ?? globalPricing.threeQuestionsPrice;
    }
    return selectedGuide?.fullReadingPrice ?? 120;
  }, [packageType, selectedMinuteDuration, selectedGuide, globalPricing]);

  const selectedMinutesIncluded = useMemo(() => {
    if (packageType === 'por_minuto') return selectedMinuteDuration;
    if (packageType === 'pacote_15') {
      return ASTRO_MINUTE_PACKS[0].minutes + ASTRO_MINUTE_PACKS[0].bonusMinutes;
    }
    if (packageType === 'pacote_30') {
      return ASTRO_MINUTE_PACKS[1].minutes + ASTRO_MINUTE_PACKS[1].bonusMinutes;
    }
    if (packageType === 'pacote_60') {
      return ASTRO_MINUTE_PACKS[2].minutes + ASTRO_MINUTE_PACKS[2].bonusMinutes;
    }
    return 0;
  }, [packageType, selectedMinuteDuration]);

  // Sync specialty selection triggered from Hero quick-links
  useEffect(() => {
    if (externalSpecialtyFilter) {
      setFilter(externalSpecialtyFilter.specialty);
    }
  }, [externalSpecialtyFilter]);

  // Sync specialist selection triggered from Support Chat Widget
  useEffect(() => {
    if (!externalGuideSelection) return;
    const targetGuide = activeStorefrontGuides.find((g) => g.id === externalGuideSelection.guideId);
    if (!targetGuide) return;
    setSelectedGuideId(targetGuide.id);
    setModality(targetGuide.modalities[0] || 'Tarot');
    const formEl = document.getElementById('consulta-form');
    if (formEl) {
      formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [externalGuideSelection, activeStorefrontGuides]);

  // Reset specialty tab to 'Todos' whenever user updates top search query so matches aren't hidden by a prior tab
  useEffect(() => {
    if (searchQuery.trim()) {
      setFilter('Todos');
    }
  }, [searchQuery]);

  const onlineGuidesCount = useMemo(
    () => activeStorefrontGuides.filter((g) => (g.statusBadge || 'online') === 'online').length,
    [activeStorefrontGuides]
  );

  const filteredGuides = useMemo(() => {
    const rankStatus = (status?: CartomanteProfile['statusBadge']) => {
      if (!status || status === 'online') return 0;
      if (status === 'em_consulta') return 1;
      return 2;
    };
    return activeStorefrontGuides
      .filter((guide) => {
        const matchesTab = filter === 'Todos' || guide.specialty === filter;
        const matchesChannel =
          channelFilter === 'todos' ||
          (channelFilter === 'chat' && guide.supportsChat) ||
          (channelFilter === 'audio' && guide.supportsAudio) ||
          (channelFilter === 'video' && guide.supportsVideo) ||
          (channelFilter === 'email' && guide.supportsEmail !== false);
        const matchesOnline = !onlineOnly || (guide.statusBadge || 'online') === 'online';
        const matchesQuery = matchesCartomanteQuery(guide, searchQuery);
        return matchesTab && matchesChannel && matchesOnline && matchesQuery;
      })
      .sort((a, b) => rankStatus(a.statusBadge) - rankStatus(b.statusBadge));
  }, [activeStorefrontGuides, filter, channelFilter, onlineOnly, searchQuery]);

  const feedbackStatsByGuide = useMemo(() => {
    const map = new Map<string, { count: number; avg: number; items: CartomanteFeedbackRecord[] }>();
    feedbacks.forEach((fb) => {
      const existing = map.get(fb.cartomanteId) || { count: 0, avg: 0, items: [] };
      existing.items.push(fb);
      existing.count += 1;
      map.set(fb.cartomanteId, existing);
    });
    map.forEach((entry) => {
      const sum = entry.items.reduce((acc, item) => acc + item.rating, 0);
      entry.avg = entry.count > 0 ? sum / entry.count : 0;
    });
    return map;
  }, [feedbacks]);

  const getShareLink = (guideId: string) => {
    if (typeof window === 'undefined') return `?cartomante=${guideId}`;
    return `${window.location.origin}${window.location.pathname}?cartomante=${guideId}`;
  };

  const handleCopyProfileLink = async (guideId: string) => {
    const link = getShareLink(guideId);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(guideId);
      window.setTimeout(() => setCopiedId(null), 2500);
    } catch {
      window.history.replaceState(null, '', `?cartomante=${guideId}`);
    }
  };

  const handleOpenProfile = (guide: CartomanteProfile) => {
    setProfileModalGuideId(guide.id);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `?cartomante=${guide.id}`);
    }
  };

  const handleCloseProfile = () => {
    setProfileModalGuideId(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname);
    }
  };

  const handleSelectGuideForBooking = (guide: CartomanteProfile, preferredChannel?: ChannelType) => {
    setSelectedGuideId(guide.id);
    setModality(guide.modalities[0] || 'Tarot');
    if (preferredChannel) {
      setChannel(preferredChannel);
      if (preferredChannel === 'email') {
        setPackageType('email_resposta');
      } else if (preferredChannel === 'video') {
        setPackageType('jogo_completo');
      } else if (packageType === 'email_resposta') {
        setPackageType('por_minuto');
      }
    }
    setProfileModalGuideId(null);
    const formEl = document.getElementById('consulta-form');
    if (formEl) {
      formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const openEditorForCreate = () => {
    if (!isAdmin) return;
    setEditingGuide(null);
    setEditorOpen(true);
  };

  const openEditorForGuide = (guide: CartomanteProfile) => {
    if (!isAdmin) return;
    setEditingGuide(guide);
    setProfileModalGuideId(null);
    setEditorOpen(true);
  };

  const handleDeleteCartomanteProfile = async (guideId: string) => {
    if (!isAdmin) return;
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'cartomantes', guideId));
      setProfileModalGuideId(null);
    } catch (err) {
      setErrorMsg('Não foi possível remover este perfil de cartomante.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `cartomantes/${guideId}`);
      } catch {
        // Logged
      }
    }
  };

  const handleCopyOrderCode = async (orderId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedOrderId(orderId);
      window.setTimeout(() => setCopiedOrderId(null), 2200);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCreateConsultation = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!user) {
      onRequireLogin();
      return;
    }

    if (!selectedGuide) {
      setErrorMsg('Aguarde ou cadastre um perfil real de cartomante antes de iniciar a consulta.');
      return;
    }

    const cleanTopic = topic.trim().slice(0, 300);
    if (cleanTopic.length < 5) {
      setErrorMsg('Descreva brevemente o tema da sua consulta (mínimo de 5 caracteres).');
      return;
    }

    let cleanReplyEmail: string | undefined;
    if (isEmailConsultation) {
      const candidate = (replyEmail || user.email || '').trim().slice(0, 256);
      if (!isValidEmailAddress(candidate)) {
        setErrorMsg('Informe um endereço de e-mail válido para receber a resposta da cartomante.');
        return;
      }
      cleanReplyEmail = candidate;
    }

    const resolvedChannel: ChannelType =
      channel === 'video' && packageType !== 'jogo_completo' ? 'chat' : channel;

    onStartConsultationCheckout?.({
      guide: selectedGuide,
      modality,
      packageType,
      channel: resolvedChannel,
      topic: cleanTopic,
      priceBRL: selectedPriceBRL,
      minutesIncluded: selectedMinutesIncluded,
      ...(cleanReplyEmail ? { replyEmail: cleanReplyEmail } : {}),
    });
  };

  const handleOpenConsultationRoom = (
    item: ConsultationRecord,
    mode: 'chat' | 'audio' | 'video'
  ) => {
    const guide = firestoreCartomantes.find(
      (g) => g.id === item.cartomanteId || g.name === item.cartomanteName
    );
    const safeMode: 'chat' | 'audio' | 'video' =
      mode === 'video' && item.packageType !== 'jogo_completo' ? 'chat' : mode;
    const safeChannel =
      item.channel === 'video' && item.packageType !== 'jogo_completo'
        ? 'chat'
        : item.channel || safeMode;

    onOpenSession(
      {
        id: item.id,
        uid: item.uid,
        userName: item.userName,
        replyEmail: item.replyEmail || item.userEmail,
        cartomanteId: item.cartomanteId,
        cartomanteOwnerUid: item.cartomanteOwnerUid || guide?.ownerUid || '',
        cartomanteName: item.cartomanteName,
        modality: item.modality,
        packageType: item.packageType || '1_pergunta',
        priceBRL: item.priceBRL || 15,
        pricePerMinuteBRL: guide?.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE,
        minutesIncluded: item.minutesIncluded,
        channel: safeChannel,
        status: item.status,
        sessionStartedAt: item.sessionStartedAt ?? null,
        sessionEndedAt: item.sessionEndedAt ?? null,
        whatsappLink: guide?.whatsappLink || '',
        cartomantePhoto: guide?.photoURL,
        paymentMethod: item.paymentMethod,
        paymentStatus: item.paymentStatus,
      },
      safeMode
    );
  };

  const handleAdvanceStatus = async (item: ConsultationRecord) => {
    const canManage =
      user && (isAdmin || item.cartomanteOwnerUid === user.uid);
    if (!canManage) return;

    const nextStatus: ConsultationRecord['status'] =
      item.status === 'solicitada'
        ? 'em_atendimento'
        : item.status === 'em_atendimento'
          ? 'concluida'
          : 'solicitada';

    try {
      await updateDoc(doc(db, 'consultations', item.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setErrorMsg('Não foi possível atualizar o status da consulta.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `consultations/${item.id}`);
      } catch {
        // Logged
      }
    }
  };

  return (
    <section
      id="cartomantes"
      className="py-16 md:py-20 bg-[#0A0518]/36 dark:bg-[#070312]/50 border-b border-white/12 scroll-mt-20"
    >
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#E6B85C] mb-2">
              Atendimento Online 24 Horas
              {activeStorefrontGuides.length > 0 && (
                <span className="text-[#5EEAD4] ml-2">
                  · {onlineGuidesCount} online agora
                </span>
              )}
            </p>
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-white text-balance">
              Escolha sua Cartomante ou Oraculista
            </h2>
            <p className="mt-2.5 text-base text-[#D8CBEA] leading-relaxed">
              Especialistas reais em Tarot, Baralho Cigano, Astrologia, Vidência, Numerologia e
              Runas. Consulte por minuto, pacote com bônus ou perguntas objetivas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start shrink-0">
            {isCartomanteUser && (onOpenCartomantePanel || onOpenPayoutSettings) && (
              <button
                type="button"
                onClick={onOpenCartomantePanel || onOpenPayoutSettings}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  receivedPaymentOrders.some((o) => o.status === 'aguardando_pagamento')
                    ? 'border-[#E8D5A7] bg-[#FDF8EC] text-[#8C5F0B] hover:border-[#B07D16]'
                    : myCartomante?.hasDirectPix
                      ? 'border-[#1C7C74]/40 bg-[#EDF7F5] text-[#1C7C74] hover:border-[#1C7C74]'
                      : 'border-[#6D3EC2] bg-[#6D3EC2] text-white hover:bg-[#5B31A6]'
                }`}
              >
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {receivedPaymentOrders.some((o) => o.status === 'aguardando_pagamento')
                    ? `Confirmar Pagamentos (${
                        receivedPaymentOrders.filter((o) => o.status === 'aguardando_pagamento')
                          .length
                      })`
                    : myCartomante?.hasDirectPix
                      ? 'Painel do Cartomante · PIX Ativo'
                      : 'Painel do Cartomante · Salvar PIX'}
                </span>
              </button>
            )}

            {(isAdmin || isCartomanteUser) && onOpenStaffChat && (
              <button
                type="button"
                onClick={onOpenStaffChat}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#B07D16]/45 bg-[#FDF8EC] text-[#8C5F0B] text-xs font-medium hover:border-[#B07D16] transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span>Chat Cartomantes &amp; Admin</span>
                {unreadStaffChatCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-[#B07D16] text-white text-[10px] font-mono tabular-nums leading-none">
                    {unreadStaffChatCount}
                  </span>
                )}
              </button>
            )}

            {isAdmin ? (
              <button
                type="button"
                onClick={openEditorForCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Cadastrar Cartomante (ADM)</span>
              </button>
            ) : (
              <a
                href="#trabalhe-conosco"
                onClick={(e) => {
                  if (onGoToWorkWithUs) {
                    e.preventDefault();
                    onGoToWorkWithUs();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#D8CCE8] bg-white text-[#241738] text-xs font-medium hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5 text-[#6D3EC2]" />
                <span>Atender no Portal</span>
              </a>
            )}
          </div>
        </div>

        {isCartomanteUser && myCartomante && (() => {
          const myAdFeeInfo = getCartomanteAdFeeInfo(myCartomante);
          if (!myAdFeeInfo.needsMonthlyReminder && myAdFeeInfo.isActiveOnSite) return null;
          return (
            <div className="mb-6 rounded-xl border border-[#E8D5A7] bg-[#FDF8EC] px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8C5F0B]">
                  Lembrete Mensal de Ads · {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}/mês (Somente PIX)
                </p>
                <p className="text-xs text-[#241738] mt-1 leading-relaxed">
                  {myAdFeeInfo.effectiveStatus === 'aguardando_aprovacao'
                    ? `Seu aviso de PIX (${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}) já foi enviado ao Administrador. Assim que ele aprovar, seu perfil fica ativo na vitrine.`
                    : !myAdFeeInfo.isActiveOnSite
                      ? `Seu perfil está oculto na vitrine até pagar ${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} via PIX (${ADMIN_AD_PIX_KEY}) para o Administrador aprovar e ativar sua conta.`
                      : `Lembrete mensal: escolha pagar ${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} via PIX (${ADMIN_AD_PIX_KEY}) todo mês para manter seu perfil ativo no site.`}
                </p>
              </div>
              {(onOpenCartomantePanel || onOpenPayoutSettings) && (
                <button
                  type="button"
                  onClick={onOpenCartomantePanel || onOpenPayoutSettings}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] transition-colors shrink-0 self-start md:self-auto"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Pagar {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} PIX ao ADM</span>
                </button>
              )}
            </div>
          );
        })()}

        {/* Sleek PIX Packages & Orders Strip */}
        <div className="mb-8 rounded-xl bg-[#FAF8FC] dark:bg-[#1C142E] border border-[#E3D9EE] dark:border-[#32244D] px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-[#1C7C74] text-white flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1C7C74]">
                Pagamento Exclusivo via PIX · Pacotes por Minutos
              </p>
              <p className="text-sm text-[#241738] dark:text-[#EAE2F8]">
                Contrate seu pacote no PIX; assim que a cartomante confirmar o recebimento, a sala
                abre e o tempo começa a correr.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="#pacotes"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors whitespace-nowrap"
            >
              <span>Ver Pacotes por Minutos</span>
            </a>

            {user && (
              <button
                type="button"
                onClick={() => setShowOrdersHistory((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] whitespace-nowrap"
              >
                <QrCode className="w-4 h-4 text-[#1C7C74]" />
                <span>Meus Pedidos PIX ({paymentOrders.length})</span>
              </button>
            )}

            <a
              href="#consulta-form"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
            >
              <Clock className="w-4 h-4" />
              <span>Escolher Pacote</span>
            </a>
          </div>
        </div>

        {/* Collapsible User Payment Orders History */}
        {user && showOrdersHistory && (
          <div className="mb-8 bg-[#FAF8FC] border border-[#E3D9EE] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6D3EC2]">
                Histórico de Pedidos &amp; Pagamentos PIX
              </p>
              <button
                type="button"
                onClick={() => setShowOrdersHistory(false)}
                className="text-xs text-[#5C4D73] hover:text-[#241738]"
              >
                Fechar
              </button>
            </div>
            {paymentOrders.length === 0 ? (
              <p className="text-xs text-[#5C4D73]">
                Você ainda não realizou nenhum pedido via PIX.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
                {paymentOrders.map((ord) => {
                  const statusTone =
                    ord.status === 'pago'
                      ? 'text-[#1C7C74]'
                      : ord.status === 'aguardando_pagamento'
                        ? 'text-[#8C5F0B]'
                        : 'text-[#9B2C2C]';
                  const copyTarget = ord.pixCode || '';
                  return (
                    <div
                      key={ord.id}
                      className="p-3.5 rounded-xl bg-white border border-[#ECE4F5] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#241738] truncate">
                          {ord.description}
                        </span>
                        <span className={`text-[11px] font-semibold whitespace-nowrap ${statusTone}`}>
                          {PAYMENT_STATUS_LABELS[ord.status]}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C4D73] font-mono tabular-nums">
                        <span>{PAYMENT_METHOD_LABELS[ord.paymentMethod]}</span>
                        <strong className="text-[#241738]">{formatBRL(ord.amountBRL)}</strong>
                      </div>
                      {ord.status === 'aguardando_pagamento' && copyTarget && (
                        <button
                          type="button"
                          onClick={() => void handleCopyOrderCode(ord.id, copyTarget)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6D3EC2] hover:underline"
                        >
                          {copiedOrderId === ord.id ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Código PIX copiado!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copiar PIX Copia e Cola</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Filters Bar: 6 Specialties + Channels + Online Agora */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-7">
          <div
            role="tablist"
            aria-label="Filtrar por especialidade"
            className="flex flex-wrap items-center gap-1 p-1 bg-[#EFE9F7] rounded-xl border border-[#E3D9EE]"
          >
            {(['Todos', ...CARTOMANTE_SPECIALTIES] as SpecialtyFilter[]).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={filter === tab}
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab
                    ? 'bg-white text-[#241738] shadow-sm'
                    : 'text-[#5C4D73] hover:text-[#241738]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por canal de atendimento"
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value as ChannelFilter)}
              className="px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738]"
            >
              <option value="todos">Todos os canais</option>
              <option value="chat">Chat ao Vivo</option>
              <option value="audio">Telefone / Áudio</option>
              <option value="video">Chamada de Vídeo</option>
              <option value="email">E-mail Espiritual</option>
            </select>

            <button
              type="button"
              onClick={() => setOnlineOnly((prev) => !prev)}
              aria-pressed={onlineOnly}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                onlineOnly
                  ? 'bg-[#EDF7F5] border-[#1C7C74] text-[#1C7C74]'
                  : 'bg-white border-[#D8CCE8] text-[#5C4D73] hover:text-[#241738]'
              }`}
            >
              <span>Somente Online Agora</span>
            </button>
          </div>
        </div>

        {/* Active Search Indicator */}
        {searchQuery.trim() && (
          <div className="mb-6 px-4 py-3 rounded-xl bg-[#FAF7FD] border border-[#D8CCE8] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#241738]">
              <Search className="w-4 h-4 text-[#6D3EC2] shrink-0" />
              <span>
                Mostrando <strong className="font-semibold">{filteredGuides.length}</strong>{' '}
                {filteredGuides.length === 1 ? 'especialista' : 'especialistas'} para{' '}
                <strong className="text-[#6D3EC2]">&ldquo;{searchQuery.trim()}&rdquo;</strong>
                {filter !== 'Todos' ? ` em ${filter}` : ''}
              </span>
            </div>
            {onSearchQueryChange && (
              <button
                type="button"
                onClick={() => {
                  onSearchQueryChange('');
                  setFilter('Todos');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#6D3EC2] hover:underline"
              >
                <X className="w-3.5 h-3.5" />
                <span>Limpar busca</span>
              </button>
            )}
          </div>
        )}

        {/* Storefront 3-Column Specialists Grid */}
        {filteredGuides.length === 0 ? (
          <div className="bg-[#FAF8FC] border border-[#E3D9EE] rounded-xl p-10 text-center">
            {searchQuery.trim() ? (
              <>
                <Search className="w-9 h-9 text-[#6D3EC2] mx-auto mb-3" />
                <h3 className="font-display text-2xl font-semibold text-[#241738] mb-2">
                  Nenhuma Cartomante Encontrada para &ldquo;{searchQuery.trim()}&rdquo;
                </h3>
                <p className="text-sm text-[#5C4D73] max-w-xl mx-auto mb-6 leading-relaxed">
                  Tente buscar por outro nome ou especialidade (Tarot, Baralho Cigano ou Runas &amp;
                  Aura), ou limpe a busca para visualizar todas as cartomantes disponíveis.
                </p>
                {onSearchQueryChange && (
                  <button
                    type="button"
                    onClick={() => {
                      onSearchQueryChange('');
                      setFilter('Todos');
                    }}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors"
                  >
                    <X className="w-4 h-4" />
                    <span>Limpar Busca</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <UserPlus className="w-9 h-9 text-[#6D3EC2] mx-auto mb-3" />
                <h3 className="font-display text-2xl font-semibold text-[#241738] mb-2">
                  Nenhuma Cartomante Real Cadastrada Nesta Categoria Ainda
                </h3>
                <p className="text-sm text-[#5C4D73] max-w-xl mx-auto mb-6 leading-relaxed">
                  Este espaço exibe exclusivamente especialistas reais aprovadas pelo administrador.
                  Se você é cartomante, envie sua inscrição com experiência e respostas na seção
                  Trabalhe Conosco.
                </p>
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={openEditorForCreate}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Cadastrar Cartomante (ADM)</span>
                  </button>
                ) : (
                  <a
                    href="#trabalhe-conosco"
                    onClick={(e) => {
                      if (onGoToWorkWithUs) {
                        e.preventDefault();
                        onGoToWorkWithUs();
                      }
                    }}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Enviar Inscrição em Trabalhe Conosco</span>
                  </a>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredGuides.map((guide) => {
              const isSelected = selectedGuide?.id === guide.id;
              const canEdit = isAdmin;
              const badge = STATUS_BADGE_META[guide.statusBadge || 'online'];
              const ratePerMin = guide.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE;
              const emailPrice =
                guide.emailConsultationPriceBRL ?? DEFAULT_EMAIL_CONSULTATION_PRICE;
              const stats = feedbackStatsByGuide.get(guide.id);

              return (
                <article
                  key={guide.id}
                  className={`mystic-card bg-white rounded-xl border p-6 transition-colors flex flex-col justify-between ${
                    isSelected
                      ? 'border-[#6D3EC2] ring-1 ring-[#6D3EC2]/20'
                      : 'border-[#E3D9EE]'
                  }`}
                >
                  <div>
                    {/* Unboxed Metadata Status + Price Row */}
                    <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-[#F0EAF7]">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-[#5C4D73] min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${badge.dotClass}`}
                          aria-hidden="true"
                        />
                        <span
                          className={
                            guide.statusBadge === 'online'
                              ? 'text-[#1C7C74] font-semibold truncate'
                              : 'truncate'
                          }
                        >
                          {badge.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{guide.specialty}</span>
                      </div>
                      <span className="text-sm font-mono tabular-nums font-semibold text-[#6D3EC2] shrink-0">
                        {formatBRL(ratePerMin)}/min
                      </span>
                    </div>

                    {/* Specialist Portrait & Identity */}
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        {guide.photoURL ? (
                          <SafeImage
                            src={guide.photoURL}
                            alt={guide.name}
                            className="w-16 h-16 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                            fallbackNode={
                              <div
                                className={`w-16 h-16 rounded-full bg-gradient-to-br ${guide.auraHue} border border-[#E3D9EE] flex items-center justify-center shrink-0`}
                              >
                                <span className="font-display text-xl font-semibold text-[#6D3EC2]">
                                  {guide.initials}
                                </span>
                              </div>
                            }
                          />
                        ) : (
                          <div
                            className={`w-16 h-16 rounded-full bg-gradient-to-br ${guide.auraHue} border border-[#E3D9EE] flex items-center justify-center shrink-0`}
                          >
                            <span className="font-display text-xl font-semibold text-[#6D3EC2]">
                              {guide.initials}
                            </span>
                          </div>
                        )}

                        <div className="min-w-0">
                          <h3 className="font-display text-2xl font-semibold text-[#241738] leading-tight truncate">
                            {guide.name}
                          </h3>
                          <p className="text-xs text-[#5C4D73] mt-0.5 truncate">
                            {guide.title}
                          </p>
                          <div className="mt-1 flex items-center gap-2 text-xs text-[#5C4D73]">
                            <span className="truncate">{guide.experience}</span>
                            {stats && stats.count > 0 ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() => onEvaluateCartomante?.(guide.id)}
                                  className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-[#B07D16] hover:underline shrink-0"
                                >
                                  <Star className="w-3 h-3 fill-[#B07D16] text-[#B07D16]" />
                                  <span>
                                    {stats.avg.toFixed(1)} ({stats.count})
                                  </span>
                                </button>
                              </>
                            ) : (
                              <>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() => onEvaluateCartomante?.(guide.id)}
                                  className="text-[#6D3EC2] hover:underline shrink-0"
                                >
                                  Avaliar
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditorForGuide(guide)}
                            title="Editar perfil, foto, WhatsApp e valor"
                            className="p-1.5 rounded-lg text-[#5C4D73] hover:bg-[#F3EEF9] hover:text-[#6D3EC2] transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCartomanteProfile(guide.id)}
                            title="Remover perfil de cartomante"
                            className="p-1.5 rounded-lg text-[#8E7FA5] hover:bg-[#FDF2F2] hover:text-[#9B2C2C] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="text-sm text-[#5C4D73] leading-relaxed line-clamp-3 mb-4">
                      {guide.description}
                    </p>

                    {/* Clean Unboxed Price Baseline */}
                    <div className="grid grid-cols-4 gap-1 py-2.5 border-y border-[#F0EAF7] text-center mb-3.5">
                      <div>
                        <p className="text-[10px] font-semibold text-[#1C7C74]">Minuto</p>
                        <p className="text-xs font-semibold text-[#241738] font-mono tabular-nums">
                          {formatBRL(ratePerMin)}
                        </p>
                      </div>
                      <div className="border-l border-[#E3D9EE]">
                        <p className="text-[10px] font-semibold text-[#B07D16]">1 Perg.</p>
                        <p className="text-xs font-semibold text-[#241738] font-mono tabular-nums">
                          {formatBRL(guide.singleQuestionPrice)}
                        </p>
                      </div>
                      <div className="border-l border-[#E3D9EE]">
                        <p className="text-[10px] text-[#5C4D73]">E-mail</p>
                        <p className="text-xs font-semibold text-[#241738] font-mono tabular-nums">
                          {formatBRL(emailPrice)}
                        </p>
                      </div>
                      <div className="border-l border-[#E3D9EE]">
                        <p className="text-[10px] text-[#5C4D73]">Jogo</p>
                        <p className="text-xs font-semibold text-[#6D3EC2] font-mono tabular-nums">
                          {formatBRL(guide.fullReadingPrice)}
                        </p>
                      </div>
                    </div>

                    {/* Direct Channel Shortcuts */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C4D73]">
                      {guide.supportsChat && (
                        <button
                          type="button"
                          onClick={() => handleSelectGuideForBooking(guide, 'chat')}
                          className="inline-flex items-center gap-1 text-[#6D3EC2] font-medium hover:underline"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Chat</span>
                        </button>
                      )}
                      {guide.supportsAudio && (
                        <button
                          type="button"
                          onClick={() => handleSelectGuideForBooking(guide, 'audio')}
                          className="inline-flex items-center gap-1 text-[#5C4D73] hover:text-[#6D3EC2] hover:underline"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>Áudio</span>
                        </button>
                      )}
                      {guide.supportsVideo && (
                        <button
                          type="button"
                          onClick={() => handleSelectGuideForBooking(guide, 'video')}
                          className="inline-flex items-center gap-1 text-[#6D3EC2] font-medium hover:underline"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>Vídeo</span>
                        </button>
                      )}
                      {guide.supportsEmail !== false && (
                        <button
                          type="button"
                          onClick={() => handleSelectGuideForBooking(guide, 'email')}
                          className="inline-flex items-center gap-1 text-[#5C4D73] hover:text-[#6D3EC2] hover:underline"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>E-mail</span>
                        </button>
                      )}
                      {guide.hasDirectPix && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1C7C74]">
                          <QrCode className="w-3 h-3" />
                          <span>PIX Direto</span>
                        </span>
                      )}
                      {guide.totalConsultations && guide.totalConsultations > 0 ? (
                        <span className="ml-auto text-[11px] font-mono tabular-nums text-[#7D6E96]">
                          {guide.totalConsultations} atend.
                        </span>
                      ) : (
                        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-[#7D6E96]">
                          <Clock className="w-3 h-3" />
                          <span>24h</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card Action Bar */}
                  <div className="mt-5 pt-4 border-t border-[#F0EAF7] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenProfile(guide)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors whitespace-nowrap"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Perfil</span>
                      </button>

                      <a
                        href={guide.whatsappLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#1C7C74]/40 bg-[#EDF7F5] text-[#1C7C74] text-xs font-medium hover:bg-[#1C7C74] hover:text-white transition-colors whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectGuideForBooking(guide)}
                      className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#6D3EC2] text-white hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
                    >
                      Consultar Agora
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Website Section Band: Minute Packs & Objective Questions (#pacotes) */}
        <div
          id="pacotes"
          className="mt-16 pt-14 border-t border-white/15 scroll-mt-24"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7">
            <div>
              <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#E6B85C] mb-1.5">
                Pacotes por Minutos &amp; Jogos
              </p>
              <h3 className="font-display text-2xl md:text-3xl font-semibold text-white">
                Pacotes Cronometrados no PIX com Liberação na Hora
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#D8CBEA]">
              <span className="inline-flex items-center gap-1 font-medium text-[#5EEAD4]">
                <QrCode className="w-3.5 h-3.5" /> Pagamento exclusivo via PIX
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-white">
                <Clock className="w-3.5 h-3.5 text-[#E6B85C]" /> Relógio inicia ao entrar na sala
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
            {ASTRO_MINUTE_PACKS.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => {
                  setPackageType(pack.id);
                  if (channel === 'video') {
                    setChannel('chat');
                  }
                  document
                    .getElementById('consulta-form')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="mystic-card bg-[#FAF8FC] border border-[#E3D9EE] hover:border-[#6D3EC2] rounded-xl p-5 flex items-center justify-between gap-4 text-left transition-colors"
              >
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B07D16]">
                    {pack.badge} · +{pack.bonusMinutes} min bônus
                  </p>
                  <h4 className="font-display text-xl font-semibold text-[#241738] mt-0.5">
                    {pack.label}
                  </h4>
                  <p className="text-xs text-[#1C7C74] font-medium mt-0.5">
                    Total de {pack.minutes + pack.bonusMinutes} minutos ao vivo
                  </p>
                </div>
                <p className="font-display text-2xl font-semibold text-[#6D3EC2] font-mono tabular-nums shrink-0">
                  {formatBRL(pack.priceBRL)}
                </p>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => {
                setPackageType('1_pergunta');
                if (channel === 'video') setChannel('chat');
                document
                  .getElementById('consulta-form')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="mystic-card bg-white border border-[#E8D5A7] hover:border-[#6D3EC2] rounded-xl p-5 flex items-center justify-between gap-4 text-left transition-colors"
            >
              <div>
                <p className="text-xs font-semibold text-[#B07D16]">
                  Promocional · Objetiva
                </p>
                <h4 className="font-display text-2xl font-semibold text-[#241738]">1 Pergunta</h4>
                <p className="text-xs text-[#5C4D73] mt-0.5">
                  Resposta direta sobre amor ou trabalho
                </p>
              </div>
              <p className="font-display text-2xl font-semibold text-[#6D3EC2] font-mono tabular-nums shrink-0">
                {formatBRL(globalPricing.singleQuestionPrice)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setPackageType('3_perguntas');
                if (channel === 'video') setChannel('chat');
                document
                  .getElementById('consulta-form')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="mystic-card bg-white border border-[#E3D9EE] hover:border-[#6D3EC2] rounded-xl p-5 flex items-center justify-between gap-4 text-left transition-colors"
            >
              <div>
                <p className="text-xs font-medium text-[#5C4D73]">Pacote Objetivo</p>
                <h4 className="font-display text-2xl font-semibold text-[#241738]">3 Perguntas</h4>
                <p className="text-xs text-[#5C4D73] mt-0.5">
                  Três perguntas aprofundadas
                </p>
              </div>
              <p className="font-display text-2xl font-semibold text-[#6D3EC2] font-mono tabular-nums shrink-0">
                {formatBRL(globalPricing.threeQuestionsPrice)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setPackageType('por_minuto');
                if (channel === 'video') setChannel('chat');
                document
                  .getElementById('consulta-form')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="mystic-card bg-white border border-[#E3D9EE] hover:border-[#6D3EC2] rounded-xl p-5 flex items-center justify-between gap-4 text-left transition-colors"
            >
              <div>
                <p className="text-xs font-medium text-[#1C7C74]">Escolha 5 a 30 min</p>
                <h4 className="font-display text-2xl font-semibold text-[#241738]">
                  Por Minuto
                </h4>
                <p className="text-xs text-[#5C4D73] mt-0.5">Chat, Áudio ou WhatsApp</p>
              </div>
              <p className="text-sm font-semibold text-[#B07D16] font-mono tabular-nums whitespace-nowrap">
                {formatBRL(selectedGuide?.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE)}/min
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setPackageType('jogo_completo');
                document
                  .getElementById('consulta-form')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="mystic-card bg-white border border-[#6D3EC2]/35 hover:border-[#6D3EC2] rounded-xl p-5 flex items-center justify-between gap-4 text-left transition-colors"
            >
              <div>
                <p className="text-xs font-semibold text-[#6D3EC2]">Libera Chamada de Vídeo</p>
                <h4 className="font-display text-2xl font-semibold text-[#241738]">
                  Jogo Completo
                </h4>
                <p className="text-xs text-[#5C4D73] mt-0.5">Leitura ampla + Vídeo</p>
              </div>
              <p className="font-display text-2xl font-semibold text-[#6D3EC2] font-mono tabular-nums shrink-0">
                {formatBRL(selectedGuide?.fullReadingPrice ?? 120)}
              </p>
            </button>
          </div>
        </div>

        {/* Consultation Request & Live Rooms */}
        <div
          id="consultas"
          className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start scroll-mt-20"
        >
          <form
            id="consulta-form"
            onSubmit={handleCreateConsultation}
            className="lg:col-span-7 parchment-surface border border-[#E3D9EE] rounded-2xl p-6 md:p-8"
          >
            <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#B07D16] mb-2">
              Atendimento Imediato 24h
            </p>
            <h3 className="font-display text-2xl md:text-3xl font-semibold text-[#241738] mb-2">
              {selectedGuide
                ? `Iniciar Consulta com ${selectedGuide.name}`
                : 'Solicitar Atendimento com Cartomante'}
            </h3>
            <p className="text-sm text-[#5C4D73] mb-6">
              {selectedGuide
                ? `${formatBRL(selectedGuide.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE)}/min · 1 pergunta ${formatBRL(selectedGuide.singleQuestionPrice)} · E-mail ${formatBRL(selectedGuide.emailConsultationPriceBRL ?? DEFAULT_EMAIL_CONSULTATION_PRICE)}`
                : 'Assim que uma cartomante real for aprovada pelo administrador, você poderá escolher o pacote e o canal aqui.'}
            </p>

            {selectedGuide ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-medium text-[#241738] mb-1.5">
                      Cartomante escolhida
                    </label>
                    <select
                      value={selectedGuide.id}
                      onChange={(e) => {
                        const found = activeStorefrontGuides.find((g) => g.id === e.target.value);
                        if (found) {
                          setSelectedGuideId(found.id);
                          setModality(found.modalities[0] || 'Tarot');
                          if (found.supportsEmail === false && packageType === 'email_resposta') {
                            setPackageType('por_minuto');
                          }
                          if (
                            (channel === 'chat' && !found.supportsChat) ||
                            (channel === 'audio' && !found.supportsAudio) ||
                            (channel === 'video' && !found.supportsVideo) ||
                            (channel === 'email' && found.supportsEmail === false)
                          ) {
                            setChannel(
                              found.supportsChat
                                ? 'chat'
                                : found.supportsAudio
                                  ? 'audio'
                                  : found.supportsVideo
                                    ? 'video'
                                    : found.supportsEmail !== false
                                      ? 'email'
                                      : 'whatsapp'
                            );
                          }
                        }
                      }}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    >
                      {activeStorefrontGuides.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#241738] mb-1.5">
                      Modalidade da leitura
                    </label>
                    <select
                      value={modality}
                      onChange={(e) => setModality(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    >
                      {selectedGuide.modalities.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mb-4">
                  <label className="block text-xs font-medium text-[#241738] mb-2">
                    Escolha o modelo ou pacote de atendimento
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      {
                        id: 'por_minuto' as PackageType,
                        badge: `${selectedMinuteDuration} min`,
                        title: `Por Minuto (${selectedMinuteDuration}m)`,
                        price:
                          (selectedGuide.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE) *
                          selectedMinuteDuration,
                      },
                      {
                        id: 'pacote_15' as PackageType,
                        badge: '+2 min bônus',
                        title: 'Pacote 15 Min',
                        price: ASTRO_MINUTE_PACKS[0].priceBRL,
                      },
                      {
                        id: 'pacote_30' as PackageType,
                        badge: '+5 min bônus',
                        title: 'Pacote 30 Min',
                        price: ASTRO_MINUTE_PACKS[1].priceBRL,
                      },
                      {
                        id: 'pacote_60' as PackageType,
                        badge: '+12 min bônus',
                        title: 'Pacote 60 Min',
                        price: ASTRO_MINUTE_PACKS[2].priceBRL,
                      },
                      {
                        id: '1_pergunta' as PackageType,
                        badge: 'Promocional',
                        title: '1 Pergunta',
                        price: selectedGuide.singleQuestionPrice,
                      },
                      {
                        id: '3_perguntas' as PackageType,
                        badge: 'Objetivas',
                        title: '3 Perguntas',
                        price: selectedGuide.threeQuestionsPrice,
                      },
                      {
                        id: 'jogo_completo' as PackageType,
                        badge: 'Vídeo Incluso',
                        title: 'Jogo Completo',
                        price: selectedGuide.fullReadingPrice,
                      },
                      ...(selectedGuide.supportsEmail !== false
                        ? [
                            {
                              id: 'email_resposta' as PackageType,
                              badge: 'Escrito',
                              title: 'Por E-mail',
                              price:
                                selectedGuide.emailConsultationPriceBRL ??
                                DEFAULT_EMAIL_CONSULTATION_PRICE,
                            },
                          ]
                        : []),
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setPackageType(opt.id);
                          if (opt.id === 'email_resposta') {
                            setChannel('email');
                          } else if (opt.id !== 'jogo_completo' && channel === 'video') {
                            setChannel('chat');
                          }
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-colors ${
                          packageType === opt.id
                            ? 'border-[#6D3EC2] bg-white ring-1 ring-[#6D3EC2]/30'
                            : 'border-[#D8CCE8] bg-white/60 hover:bg-white'
                        }`}
                      >
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#B07D16]">
                          {opt.badge}
                        </p>
                        <p className="text-xs font-medium text-[#241738] leading-snug">
                          {opt.title}
                        </p>
                        <p className="text-sm font-semibold text-[#6D3EC2] font-mono tabular-nums mt-0.5">
                          {formatBRL(opt.price)}
                        </p>
                      </button>
                    ))}
                  </div>

                  {packageType === 'por_minuto' && (
                    <div className="mt-3 p-3.5 rounded-xl bg-white border border-[#D8CCE8] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#241738]">
                          Quantos minutos deseja contratar no PIX?
                        </span>
                        <span className="text-[11px] text-[#1C7C74] font-medium">
                          Tempo só corre após entrar na sala
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {([5, 10, 15, 20, 30] as const).map((mins) => {
                          const rate = selectedGuide.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE;
                          const active = selectedMinuteDuration === mins;
                          return (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => setSelectedMinuteDuration(mins)}
                              className={`py-2 px-1.5 rounded-lg border text-center transition-colors ${
                                active
                                  ? 'border-[#6D3EC2] bg-[#6D3EC2] text-white'
                                  : 'border-[#E3D9EE] bg-[#FAF8FC] text-[#241738] hover:border-[#6D3EC2]'
                              }`}
                            >
                              <p className="text-xs font-semibold">{mins} min</p>
                              <p
                                className={`text-[10px] font-mono tabular-nums ${
                                  active ? 'text-[#EAE2F8]' : 'text-[#5C4D73]'
                                }`}
                              >
                                {formatBRL(rate * mins)}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="mb-4">
                  <label className="block text-xs font-medium text-[#241738] mb-2">
                    Como prefere ser atendido(a)?
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(
                      [
                        {
                          key: 'chat',
                          label: 'Chat',
                          icon: MessageSquare,
                          enabled: selectedGuide.supportsChat,
                        },
                        {
                          key: 'audio',
                          label: 'Telefone/Áudio',
                          icon: Mic,
                          enabled: selectedGuide.supportsAudio,
                        },
                        {
                          key: 'video',
                          label: 'Vídeo',
                          icon: Video,
                          enabled: selectedGuide.supportsVideo && packageType === 'jogo_completo',
                        },
                        {
                          key: 'email',
                          label: 'E-mail',
                          icon: Mail,
                          enabled: selectedGuide.supportsEmail !== false,
                        },
                        { key: 'whatsapp', label: 'WhatsApp', icon: Phone, enabled: true },
                      ] as const
                    ).map(({ key, label, icon: Icon, enabled }) => (
                      <button
                        key={key}
                        type="button"
                        disabled={!enabled}
                        onClick={() => setChannel(key)}
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg border text-xs font-medium transition-colors ${
                          channel === key
                            ? 'border-[#6D3EC2] bg-[#6D3EC2] text-white'
                            : 'border-[#D8CCE8] bg-white text-[#241738] hover:border-[#6D3EC2]'
                        } disabled:opacity-40`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                  {selectedGuide.supportsVideo && packageType !== 'jogo_completo' && (
                    <p className="mt-1.5 text-[11px] text-[#5C4D73]">
                      Chamada de Vídeo exclusiva para o pacote{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setPackageType('jogo_completo');
                          setChannel('video');
                        }}
                        className="font-semibold text-[#6D3EC2] hover:underline"
                      >
                        Jogo Completo
                      </button>
                      .
                    </p>
                  )}
                </div>

                {isEmailConsultation && (
                  <div className="mb-4 rounded-xl bg-white border border-[#D8CCE8] p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="consultation-reply-email"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#241738]"
                      >
                        <Mail className="w-3.5 h-3.5 text-[#6D3EC2]" />
                        <span>E-mail onde você deseja receber a resposta *</span>
                      </label>
                      {user?.email &&
                        replyEmail.trim().toLowerCase() !== user.email.toLowerCase() && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplyEmail(user.email || '');
                              setReplyEmailEdited(false);
                            }}
                            className="text-[11px] font-medium text-[#6D3EC2] hover:underline"
                          >
                            Usar e-mail da conta ({user.email})
                          </button>
                        )}
                    </div>
                    <input
                      id="consultation-reply-email"
                      type="email"
                      maxLength={256}
                      value={replyEmail}
                      onChange={(e) => {
                        setReplyEmail(e.target.value);
                        setReplyEmailEdited(true);
                      }}
                      placeholder="Ex.: seunome@gmail.com"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    />
                    <p className="text-[11px] text-[#5C4D73]">
                      Você pode digitar qualquer e-mail (igual ou diferente do seu login) para a
                      cartomante enviar a leitura escrita. Também poderá revisar no pagamento.
                    </p>
                  </div>
                )}

                <div className="mb-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="consultation-topic"
                      className="block text-xs font-medium text-[#241738]"
                    >
                      Sua pergunta ou assunto principal
                    </label>
                    <span className="text-[11px] text-[#7D6E96]">Sugestões rápidas:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mb-2">
                    {[
                      {
                        label: 'Amor & Reconciliação',
                        text: 'Gostaria de saber sobre os sentimentos e intenções no meu relacionamento atual.',
                      },
                      {
                        label: 'Prosperidade & Finanças',
                        text: 'Quero orientação para destravar minha vida financeira e atrair novas entradas.',
                      },
                      {
                        label: 'Carreira & Decisões',
                        text: 'Estou em dúvida sobre uma decisão profissional e quero ver os melhores caminhos.',
                      },
                      {
                        label: 'Proteção Espiritual',
                        text: 'Gostaria de ver como está minha energia espiritual e orientações de proteção.',
                      },
                    ].map((starter) => (
                      <button
                        key={starter.label}
                        type="button"
                        onClick={() => setTopic(starter.text)}
                        className="px-2.5 py-1 rounded-md border border-[#D8CCE8] bg-white text-[11px] font-medium text-[#5C4D73] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors whitespace-nowrap"
                      >
                        {starter.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    id="consultation-topic"
                    rows={3}
                    maxLength={300}
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Ex.: Gostaria de saber sobre um novo ciclo profissional e caminhos afetivos."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  />
                </div>

                {errorMsg && (
                  <p className="mb-4 text-sm text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-4 py-2.5">
                    {errorMsg}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {user
                        ? `Ir para Pagamento Seguro · ${formatBRL(selectedPriceBRL)}`
                        : 'Entrar na Conta para Consultar'}
                    </span>
                  </button>

                  <a
                    href={selectedGuide.whatsappLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-[#1C7C74]/40 bg-white text-sm font-medium text-[#1C7C74] hover:bg-[#EDF5F2] transition-colors whitespace-nowrap"
                  >
                    <Phone className="w-4 h-4" />
                    <span>WhatsApp Direto</span>
                  </a>
                </div>

                <div className="mt-4 rounded-xl bg-white border border-[#E3D9EE] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C4D73]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#241738]">
                    <Sparkles className="w-3.5 h-3.5 text-[#B07D16]" />
                    Pagamento Exclusivo via PIX:
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1 font-medium text-[#1C7C74]">
                      <QrCode className="w-3.5 h-3.5" />
                      {selectedGuide.hasDirectPix
                        ? `PIX direto de ${selectedGuide.name}`
                        : 'PIX Instantâneo'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#6D3EC2]" />
                      {selectedMinutesIncluded > 0
                        ? `${selectedMinutesIncluded} min cronometrados ao abrir a sala`
                        : 'Sala liberada após confirmação do PIX'}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-6 rounded-xl bg-white border border-[#E3D9EE] text-sm text-[#5C4D73]">
                Nenhuma cartomante aprovada ainda. Caso queira atender no portal, envie sua
                candidatura na seção{' '}
                <a
                  href="#trabalhe-conosco"
                  onClick={(e) => {
                    if (onGoToWorkWithUs) {
                      e.preventDefault();
                      onGoToWorkWithUs();
                    }
                  }}
                  className="font-semibold text-[#6D3EC2] hover:underline"
                >
                  Trabalhe Conosco
                </a>{' '}
                abaixo para análise do administrador.
              </div>
            )}
          </form>

          {/* Consultations List */}
          <div className="lg:col-span-5 bg-white border border-[#E3D9EE] rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <h3 className="font-display text-2xl font-semibold text-[#241738] truncate">
                  {isAdmin ? 'Atendimentos 24h (Geral)' : 'Seus Atendimentos'}
                </h3>
                {unreadIds.size > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#6D3EC2] text-white text-[11px] font-medium whitespace-nowrap">
                    <Bell className="w-3 h-3" />
                    <span>{unreadIds.size} nova(s)</span>
                  </span>
                )}
              </div>
              <span className="text-xs font-mono tabular-nums text-[#5C4D73] shrink-0">
                {consultations.length}
              </span>
            </div>

            {isCartomanteUser && myCartomante && (onOpenCartomantePanel || onOpenPayoutSettings) && (() => {
              const pendingIncomingCount = receivedPaymentOrders.filter(
                (o) => o.status === 'aguardando_pagamento'
              ).length;
              return (
                <div
                  className={`mb-4 p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                    pendingIncomingCount > 0
                      ? 'bg-[#FDF8EC] border-[#E8D5A7]'
                      : 'bg-[#F5FBF9] border-[#BDE4DC]'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold ${
                        pendingIncomingCount > 0 ? 'text-[#8C5F0B]' : 'text-[#1C7C74]'
                      }`}
                    >
                      {pendingIncomingCount > 0
                        ? `${pendingIncomingCount} pagamento(s) aguardando você confirmar na conta`
                        : 'Painel do Cartomante · Chaves PIX no Perfil'}
                    </p>
                    <p className="text-[11px] text-[#5C4D73] mt-0.5">
                      {pendingIncomingCount > 0
                        ? 'Abra o painel para conferir se o valor caiu na sua conta e liberar a consulta.'
                        : myCartomante.hasDirectPix
                          ? 'Suas chaves PIX já aparecem automaticamente para os clientes no checkout.'
                          : 'Cadastre tipo e valor da sua chave PIX para receber automaticamente no checkout.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenCartomantePanel || onOpenPayoutSettings}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-semibold whitespace-nowrap shrink-0 ${
                      pendingIncomingCount > 0
                        ? 'bg-[#B07D16] hover:bg-[#8C5F0B]'
                        : 'bg-[#1C7C74] hover:bg-[#16655E]'
                    }`}
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>
                      {pendingIncomingCount > 0
                        ? 'Confirmar Recebimentos'
                        : myCartomante.hasDirectPix
                          ? 'Gerenciar PIX'
                          : 'Salvar Chave PIX'}
                    </span>
                  </button>
                </div>
              );
            })()}

            {user && browserPermission === 'default' && (
              <div className="mb-4 p-3 rounded-xl bg-[#FAF7FD] border border-[#E3D9EE] flex items-center justify-between gap-3">
                <p className="text-xs text-[#5C4D73]">
                  Receba alertas instantâneos quando chegar uma nova mensagem.
                </p>
                <button
                  type="button"
                  onClick={onEnableBrowserNotifications}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] whitespace-nowrap shrink-0"
                >
                  <Bell className="w-3 h-3" />
                  <span>Ativar Alertas</span>
                </button>
              </div>
            )}

            {!user ? (
              <p className="text-sm text-[#5C4D73] leading-relaxed">
                Entre com sua conta (E-mail e senha ou Google/Gmail) para acessar suas salas de
                Chat, Telefone/Áudio, Vídeo, E-mail e histórico de consultas.
              </p>
            ) : consultations.length === 0 ? (
              <p className="text-sm text-[#5C4D73] leading-relaxed">
                Nenhuma consulta registrada ainda para esta conta.
              </p>
            ) : (
              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {consultations.map((item) => {
                  const isCartomanteOwner = item.cartomanteOwnerUid === user.uid;
                  const hasUnread = unreadIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`p-4 rounded-xl border transition-colors ${
                        hasUnread
                          ? 'border-[#6D3EC2] bg-[#F7F3FD]'
                          : 'border-[#ECE4F5] bg-[#FAF8FC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-[#5C4D73] mb-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-[#241738] truncate">
                            {isCartomanteOwner
                              ? `Cliente: ${item.userName}`
                              : item.cartomanteName}
                          </span>
                          {hasUnread && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#6D3EC2] text-white text-[10px] font-semibold uppercase tracking-wider shrink-0">
                              Nova mensagem
                            </span>
                          )}
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 font-medium shrink-0 ${
                            item.status === 'concluida'
                              ? 'text-[#1C7C74]'
                              : item.status === 'em_atendimento'
                                ? 'text-[#6D3EC2]'
                                : 'text-[#B07D16]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {STATUS_LABELS[item.status]}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#5C4D73] mb-1.5 font-mono tabular-nums">
                        <span>
                          {formatBRL(item.priceBRL || 15)} ·{' '}
                          {CHANNEL_LABELS[item.channel || 'chat']}
                          {item.minutesIncluded && item.minutesIncluded > 0
                            ? ` · ${item.minutesIncluded} min`
                            : ''}
                        </span>
                        {item.paymentMethod && (
                          <span className="px-1.5 py-0.5 rounded bg-white border border-[#E3D9EE] text-[10px] text-[#241738]">
                            {PAYMENT_METHOD_LABELS[item.paymentMethod]}
                            {item.paymentStatus
                              ? ` · ${PAYMENT_STATUS_LABELS[item.paymentStatus]}`
                              : ''}
                          </span>
                        )}
                        {isAdmin || isCartomanteOwner ? <span>· {item.userEmail}</span> : null}
                      </div>
                      <p className="text-sm text-[#241738] leading-snug mb-2">{item.topic}</p>
                      {(item.channel === 'email' ||
                        item.packageType === 'email_resposta' ||
                        Boolean(item.replyEmail)) && (
                        <p className="text-xs text-[#6D3EC2] bg-white border border-[#E3D9EE] rounded-lg px-3 py-1.5 mb-2 flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            Resposta para:{' '}
                            <strong className="font-medium text-[#241738]">
                              {item.replyEmail || item.userEmail}
                            </strong>
                          </span>
                        </p>
                      )}
                      {item.paymentStatus !== 'pago' && item.paymentStatus !== 'cancelado' && (
                        <div className="mb-2.5 p-2.5 rounded-lg bg-[#FDF8EC] border border-[#E8D5A7] flex flex-wrap items-center justify-between gap-2 text-xs text-[#8C5F0B]">
                          <span>
                            {isCartomanteOwner
                              ? 'Confira na sua conta se o PIX caiu e confirme para liberar a sala.'
                              : `Aguardando ${item.cartomanteName} confirmar o recebimento do PIX na conta dela.`}
                          </span>
                          {isCartomanteOwner && onOpenCartomantePanel && (
                            <button
                              type="button"
                              onClick={onOpenCartomantePanel}
                              className="px-2.5 py-1 rounded bg-[#B07D16] text-white text-[11px] font-semibold hover:bg-[#8C5F0B] whitespace-nowrap"
                            >
                              Confirmar PIX
                            </button>
                          )}
                        </div>
                      )}
                      {item.paymentStatus === 'cancelado' && (
                        <p className="mb-2.5 p-2.5 rounded-lg bg-[#FDF2F2] border border-[#F5C6CB] text-xs text-[#9B2C2C]">
                          PIX não confirmado / cancelado porque o valor não constou na conta.
                        </p>
                      )}
                      {item.lastMessageText && (
                        <p className="text-xs text-[#5C4D73] bg-white border border-[#ECE4F5] rounded-lg px-3 py-1.5 mb-3 truncate">
                          <strong className="text-[#241738]">
                            {item.lastMessageSenderName || 'Mensagem'}:
                          </strong>{' '}
                          {item.lastMessageText}
                        </p>
                      )}

                      {(() => {
                        const isClosedConsultation = item.status === 'concluida';
                        const isPaymentLockedForClient =
                          !isAdmin && !isCartomanteOwner && item.paymentStatus !== 'pago';
                        const allowsVideo =
                          item.packageType === 'jogo_completo' && !isClosedConsultation;

                        return (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#ECE4F5]">
                            {isPaymentLockedForClient ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8C5F0B]">
                                <Lock className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  {item.paymentStatus === 'cancelado'
                                    ? 'Atendimento bloqueado (PIX não localizado)'
                                    : 'Sala bloqueada · Aguardando confirmação do PIX'}
                                </span>
                              </span>
                            ) : isClosedConsultation ? (
                              <>
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F3EEF9] border border-[#E3D9EE] text-[11px] font-medium text-[#5C4D73]">
                                  <Clock className="w-3 h-3 text-[#6D3EC2]" />
                                  <span>Tempo encerrado · Atendimento concluído</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleOpenConsultationRoom(item, 'chat')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                                >
                                  <MessageSquare className="w-3 h-3 text-[#6D3EC2]" />
                                  <span>Ver Histórico</span>
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenConsultationRoom(item, 'chat')}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors ${
                                    hasUnread
                                      ? 'bg-[#6D3EC2] border-[#6D3EC2] text-white hover:bg-[#5B31A6]'
                                      : 'bg-white border-[#D8CCE8] text-[#241738] hover:border-[#6D3EC2]'
                                  }`}
                                >
                                  <MessageSquare
                                    className={`w-3 h-3 ${hasUnread ? 'text-white' : 'text-[#6D3EC2]'}`}
                                  />
                                  <span>
                                    {hasUnread
                                      ? 'Responder'
                                      : item.channel === 'email'
                                        ? 'Abrir E-mail'
                                        : 'Entrar no Chat'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenConsultationRoom(item, 'audio')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                                >
                                  <Mic className="w-3 h-3 text-[#6D3EC2]" />
                                  <span>Áudio</span>
                                </button>
                                {allowsVideo && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenConsultationRoom(item, 'video')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                                  >
                                    <Video className="w-3 h-3 text-[#6D3EC2]" />
                                    <span>Vídeo</span>
                                  </button>
                                )}
                              </>
                            )}
                            {item.uid === user.uid && onEvaluateCartomante && (
                              <button
                                type="button"
                                onClick={() =>
                                  onEvaluateCartomante(item.cartomanteId, item.channel, item.id)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#FDF8EC] border border-[#E8D5A7] text-xs font-medium text-[#8C5F0B] hover:border-[#B07D16]"
                              >
                                <Star className="w-3 h-3 fill-[#B07D16] text-[#B07D16]" />
                                <span>Avaliar</span>
                              </button>
                            )}
                            {(isAdmin || isCartomanteOwner) && (
                              <button
                                type="button"
                                onClick={() => handleAdvanceStatus(item)}
                                className="ml-auto text-xs font-medium text-[#6D3EC2] hover:underline"
                              >
                                Avançar status
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Shareable Cartomante Profile Modal */}
      {profileModalGuide && (
        <div
          className="fixed inset-0 z-50 bg-[#241738]/40 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Perfil de ${profileModalGuide.name}`}
        >
          <div className="w-full max-w-xl bg-white border border-[#E3D9EE] rounded-2xl overflow-hidden shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 md:p-8 parchment-surface border-b border-[#E3D9EE] flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                {profileModalGuide.photoURL ? (
                  <SafeImage
                    src={profileModalGuide.photoURL}
                    alt={profileModalGuide.name}
                    className="w-20 h-20 rounded-full object-cover border-2 border-[#D8CCE8] shrink-0"
                    fallbackNode={
                      <div className="w-20 h-20 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-2xl font-semibold text-[#6D3EC2] shrink-0">
                        {profileModalGuide.initials}
                      </div>
                    }
                  />
                ) : (
                  <div className="w-20 h-20 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-2xl font-semibold text-[#6D3EC2] shrink-0">
                    {profileModalGuide.initials}
                  </div>
                )}
                <div>
                  <p className="text-xs font-medium text-[#B07D16] uppercase tracking-[0.16em]">
                    {profileModalGuide.specialty} · {profileModalGuide.availability}
                  </p>
                  <h3 className="font-display text-3xl font-semibold text-[#241738]">
                    {profileModalGuide.name}
                  </h3>
                  <p className="text-sm text-[#6D3EC2] font-medium">{profileModalGuide.title}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCloseProfile}
                aria-label="Fechar perfil"
                className="p-2 rounded-lg text-[#5C4D73] hover:bg-white hover:text-[#241738]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 md:p-8 space-y-6">
              <p className="text-sm text-[#5C4D73] leading-relaxed">
                {profileModalGuide.description}
              </p>

              <div className="p-4 rounded-xl bg-[#FAF8FC] border border-[#E3D9EE]">
                <p className="text-xs font-medium text-[#241738] mb-2">
                  Link direto do perfil da cartomante
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={getShareLink(profileModalGuide.id)}
                    className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs font-mono text-[#5C4D73] truncate"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyProfileLink(profileModalGuide.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] whitespace-nowrap"
                  >
                    {copiedId === profileModalGuide.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar Link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#241738] mb-2">Tabela de Valores</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl border border-[#BDE4DC] bg-[#EDF7F5]/60 text-center">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#1C7C74]">
                      Por Minuto
                    </p>
                    <p className="font-display text-xl font-semibold text-[#241738] font-mono tabular-nums mt-0.5">
                      {formatBRL(profileModalGuide.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-[#E8D5A7] bg-[#FDF8EC]/50 text-center">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#B07D16]">
                      1 Pergunta
                    </p>
                    <p className="font-display text-xl font-semibold text-[#241738] font-mono tabular-nums mt-0.5">
                      {formatBRL(profileModalGuide.singleQuestionPrice)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-[#E3D9EE] text-center">
                    <p className="text-[10px] text-[#5C4D73] uppercase">E-mail</p>
                    <p className="font-display text-xl font-semibold text-[#241738] font-mono tabular-nums mt-0.5">
                      {formatBRL(
                        profileModalGuide.emailConsultationPriceBRL ??
                          DEFAULT_EMAIL_CONSULTATION_PRICE
                      )}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-[#6D3EC2]/40 bg-[#FAF7FD] text-center">
                    <p className="text-[10px] text-[#6D3EC2] font-semibold uppercase">Jogo Compl.</p>
                    <p className="font-display text-xl font-semibold text-[#6D3EC2] font-mono tabular-nums mt-0.5">
                      {formatBRL(profileModalGuide.fullReadingPrice)}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-xs text-[#5C4D73] flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1 font-medium text-[#1C7C74]">
                    <QrCode className="w-3.5 h-3.5" />
                    {profileModalGuide.hasDirectPix
                      ? 'Pagamento Exclusivo via PIX Direto da Cartomante'
                      : 'Pagamento Exclusivo via PIX Instantâneo'}
                  </span>
                </p>
              </div>

              <div className="space-y-3">
                <a
                  href={profileModalGuide.whatsappLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#1C7C74] text-white text-sm font-medium hover:bg-[#16655E] transition-colors"
                >
                  <Phone className="w-4 h-4" />
                  <span>Chamar {profileModalGuide.name} no WhatsApp</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                </a>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectGuideForBooking(profileModalGuide, 'chat')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2]"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Chat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGuideForBooking(profileModalGuide, 'audio')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2]"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Telefone</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGuideForBooking(profileModalGuide, 'video')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2]"
                  >
                    <Video className="w-4 h-4" />
                    <span>Vídeo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGuideForBooking(profileModalGuide, 'email')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2]"
                  >
                    <Mail className="w-4 h-4" />
                    <span>E-mail</span>
                  </button>
                </div>

                {/* Real Client Feedbacks for this Cartomante */}
                {(() => {
                  const guideStats = feedbackStatsByGuide.get(profileModalGuide.id);
                  const recentFeedbacks = guideStats ? guideStats.items.slice(0, 3) : [];
                  return (
                    <div className="pt-4 border-t border-[#ECE4F5] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B07D16]">
                          Avaliações de Usuários
                        </p>
                        {guideStats && guideStats.count > 0 && (
                          <span className="text-xs font-mono tabular-nums font-medium text-[#241738]">
                            {guideStats.avg.toFixed(1)} ★ · {guideStats.count}{' '}
                            {guideStats.count === 1 ? 'avaliação' : 'avaliações'}
                          </span>
                        )}
                      </div>

                      {recentFeedbacks.length === 0 ? (
                        <p className="text-xs text-[#5C4D73]">
                          Ainda não há avaliações enviadas para {profileModalGuide.name}.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {recentFeedbacks.map((fb) => (
                            <div
                              key={fb.id}
                              className="p-3 rounded-xl bg-[#FAF8FC] border border-[#ECE4F5] space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-[#241738]">
                                  {fb.authorName}
                                </span>
                                <span className="font-mono tabular-nums text-[#B07D16]">
                                  {fb.rating}.0 ★
                                </span>
                              </div>
                              <p className="text-xs text-[#5C4D73] leading-relaxed">
                                “{fb.comment}”
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {onEvaluateCartomante && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetId = profileModalGuide.id;
                            handleCloseProfile();
                            onEvaluateCartomante(targetId);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6D3EC2] hover:underline"
                        >
                          <Star className="w-3.5 h-3.5 text-[#B07D16]" />
                          <span>Escrever feedback sobre {profileModalGuide.name}</span>
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin-Only Cartomante Editor Modal */}
      {isAdmin && user && editorOpen && (
        <CartomanteAdminEditorModal
          user={user}
          isAdmin={isAdmin}
          guide={editingGuide}
          defaultSinglePrice={globalPricing.singleQuestionPrice}
          defaultThreePrice={globalPricing.threeQuestionsPrice}
          onClose={() => setEditorOpen(false)}
          onSaved={(savedId) => setSelectedGuideId(savedId)}
        />
      )}
    </section>
  );
};
