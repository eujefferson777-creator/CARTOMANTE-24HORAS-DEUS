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
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit3,
  Heart,
  Image as ImageIcon,
  Lock,
  Megaphone,
  MessageSquare,
  Plus,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  db,
  handleFirestoreError,
  isFirestoreQuotaExceeded,
  logFirestoreError,
  OperationType,
} from '../firebase';
import {
  ADMIN_AD_FEE_DURATION_DAYS,
  ADMIN_AD_FEE_MONTHLY_BRL,
  ADMIN_AD_PIX_KEY,
  CartomantePayoutAccount,
  CartomanteProfile,
  ConsultationRecord,
  DEFAULT_BRAND_LOGO_IMAGE,
  getCartomanteAdFeeInfo,
  HERO_SANCTUARY_IMAGE,
  PaymentOrder,
  SiteBrandingSettings,
  SitePricingSettings,
  STANDARD_PRICE_1_QUESTION,
  STANDARD_PRICE_3_QUESTIONS,
  ZodiacSign,
} from '../data/mysticData';
import { formatBRL } from '../utils/imageResize';
import { SafeImage } from './SafeImage';
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  PIX_KEY_TYPE_LABELS,
} from '../utils/paymentHelpers';
import { AccessLogRecord, PresenceRecord } from './AccessDatabaseSection';
import {
  formatHeartbeatAge,
  getTimestampMillis,
  isAccessLogTrulyActive,
  isPresenceTrulyOnline,
  STALE_CLEANUP_THRESHOLD_MS,
} from '../utils/presenceUtils';
import { CartomanteAdminEditorModal } from './CartomanteAdminEditorModal';
import { MemberProfileViewData } from './MemberProfileViewModal';
import { AdminBroadcastRecord } from './NotificationCenter';
import { SiteBrandingModal } from './SiteBrandingModal';
import { StaffChatPanel } from './StaffChatPanel';
import { UserProfileModal } from './UserProfileModal';

interface AdminUserRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  bio?: string;
  sign?: ZodiacSign;
  status: 'online' | 'offline';
  visitCount: number;
  lastEntryAt?: Timestamp | null;
  lastExitAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface AdminApplicationSummary {
  id: string;
  uid: string;
  applicantName: string;
  applicantEmail: string;
  specialty: string;
  status: 'pendente' | 'aprovada' | 'recusada';
  createdAt?: Timestamp | null;
}

interface AdminCommunityPost {
  id: string;
  uid: string;
  authorName: string;
  category: string;
  content: string;
  mediaType?: 'image' | 'video';
  createdAt?: Timestamp | null;
}

interface AdminProfilePost {
  id: string;
  uid: string;
  authorName: string;
  authorSign?: ZodiacSign;
  content: string;
  mediaType?: 'image' | 'video';
  createdAt?: Timestamp | null;
}

interface AdminSoulmateProfile {
  id: string;
  uid: string;
  displayName: string;
  photoURL?: string;
  sign: string;
  intention: string;
  cityOrRegion: string;
  isActive: boolean;
}

interface AdminSoulmateMatch {
  id: string;
  user1Uid: string;
  user2Uid: string;
  user1Name: string;
  user2Name: string;
  compatibilityScore: number;
  lastMessageText?: string;
  createdAt?: Timestamp | null;
}

interface AdminRoleRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  grantedByUid: string;
  grantedByEmail: string;
  createdAt?: Timestamp | null;
}

interface AdminControlPageProps {
  user: User;
  isAdmin?: boolean;
  siteBranding: SiteBrandingSettings;
  cartomantesList: CartomanteProfile[];
  consultations: ConsultationRecord[];
  myCartomante?: CartomanteProfile | null;
  staffAccessReady?: boolean;
  userName?: string;
  userPhoto?: string;
  soundEnabled?: boolean;
  unreadStaffChatCount?: number;
  onStaffChatRead?: () => void;
  onBackToSite: () => void;
  onGoToSection: (hash: string) => void;
  onViewMember: (member: MemberProfileViewData) => void;
  onOwnProfileUpdated?: (next: {
    displayName: string;
    photoURL: string;
    bio: string;
    sign: ZodiacSign | '';
  }) => void;
}

type AdminTab =
  | 'online'
  | 'usuarios'
  | 'cartomantes'
  | 'pagamentos'
  | 'moderacao'
  | 'notificacoes'
  | 'staff_chat';

const BROADCAST_SECTION_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Sem atalho específico (apenas informativo)' },
  { value: '#cartomantes', label: 'Cartomantes 24h' },
  { value: '#comunidade', label: 'Comunidade Espiritual' },
  { value: '#radio', label: 'Rádio Sagrada 24h' },
  { value: '#alma-gemea', label: 'Alma Gêmea' },
  { value: '#presenca', label: 'Perfis do Santuário' },
  { value: '#trabalhe-conosco', label: 'Trabalhe Conosco' },
  { value: '#inicio', label: 'Início do Santuário' },
];

function formatDateTime(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminControlPage: React.FC<AdminControlPageProps> = ({
  user,
  isAdmin: isAdminProp,
  siteBranding,
  cartomantesList,
  consultations,
  myCartomante = null,
  staffAccessReady = false,
  userName = '',
  userPhoto = '',
  soundEnabled = true,
  unreadStaffChatCount = 0,
  onStaffChatRead,
  onBackToSite,
  onGoToSection,
  onViewMember,
  onOwnProfileUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('online');
  const [logFilter, setLogFilter] = useState<'todos' | 'ativo' | 'encerrado'>('todos');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const cleanedStaleKeysRef = React.useRef<Set<string>>(new Set());

  const [usersList, setUsersList] = useState<AdminUserRecord[]>([]);
  const [adminRoles, setAdminRoles] = useState<Record<string, AdminRoleRecord>>({});
  const [presenceList, setPresenceList] = useState<PresenceRecord[]>([]);
  const [accessLogs, setAccessLogs] = useState<AccessLogRecord[]>([]);
  const [applications, setApplications] = useState<AdminApplicationSummary[]>([]);
  const [communityPosts, setCommunityPosts] = useState<AdminCommunityPost[]>([]);
  const [profilePosts, setProfilePosts] = useState<AdminProfilePost[]>([]);
  const [soulmateProfiles, setSoulmateProfiles] = useState<AdminSoulmateProfile[]>([]);
  const [soulmateMatches, setSoulmateMatches] = useState<AdminSoulmateMatch[]>([]);
  const [paymentOrders, setPaymentOrders] = useState<PaymentOrder[]>([]);
  const [payoutsByCartomanteId, setPayoutsByCartomanteId] = useState<
    Record<string, CartomantePayoutAccount>
  >({});
  const [orderActionId, setOrderActionId] = useState<string | null>(null);
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'todos' | 'aguardando_pagamento' | 'pago' | 'cancelado'
  >('todos');
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);

  // Admin pricing & cartomante editing state
  const [globalPricing, setGlobalPricing] = useState<SitePricingSettings>({
    singleQuestionPrice: STANDARD_PRICE_1_QUESTION,
    threeQuestionsPrice: STANDARD_PRICE_3_QUESTIONS,
  });
  const [singlePriceInput, setSinglePriceInput] = useState(String(STANDARD_PRICE_1_QUESTION));
  const [threePriceInput, setThreePriceInput] = useState(String(STANDARD_PRICE_3_QUESTIONS));
  const [savingPricing, setSavingPricing] = useState(false);
  const [pricingFeedback, setPricingFeedback] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingGuide, setEditingGuide] = useState<CartomanteProfile | null>(null);
  const [togglingPermId, setTogglingPermId] = useState<string | null>(null);
  const [roleBusyUid, setRoleBusyUid] = useState<string | null>(null);
  const [roleFeedback, setRoleFeedback] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [brandingModalOpen, setBrandingModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<AdminUserRecord | null>(null);

  // Admin broadcast notification state
  const [broadcasts, setBroadcasts] = useState<AdminBroadcastRecord[]>([]);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastSection, setBroadcastSection] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [broadcastFeedback, setBroadcastFeedback] = useState<string | null>(null);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);
  const [deletingBroadcastId, setDeletingBroadcastId] = useState<string | null>(null);
  const [adFeeActionId, setAdFeeActionId] = useState<string | null>(null);
  const [adFeeFeedback, setAdFeeFeedback] = useState<string | null>(null);
  const [sendingMonthlyReminder, setSendingMonthlyReminder] = useState(false);

  const isAdmin = Boolean(isAdminProp ?? (user.email === ADMIN_EMAIL && user.emailVerified));

  useEffect(() => {
    if (!isAdmin) return;

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(60)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminUserRecord, 'id'>),
        }));
        items.sort((a, b) => {
          if (a.status !== b.status) return a.status === 'online' ? -1 : 1;
          return (b.lastEntryAt?.toMillis?.() ?? 0) - (a.lastEntryAt?.toMillis?.() ?? 0);
        });
        setUsersList(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'users')
    );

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

    const unsubApps = onSnapshot(
      query(collection(db, 'cartomanteApplications'), limit(40)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminApplicationSummary, 'id'>),
        }));
        items.sort(
          (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setApplications(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'cartomanteApplications')
    );

    const unsubPosts = onSnapshot(
      query(collection(db, 'communityPosts'), limit(30)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminCommunityPost, 'id'>),
        }));
        items.sort(
          (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setCommunityPosts(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'communityPosts')
    );

    const unsubProfilePosts = onSnapshot(
      query(collection(db, 'profilePosts'), limit(30)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminProfilePost, 'id'>),
        }));
        items.sort(
          (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setProfilePosts(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'profilePosts')
    );

    const unsubSoulProfiles = onSnapshot(
      query(collection(db, 'soulmateProfiles'), limit(50)),
      (snap) => {
        setSoulmateProfiles(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AdminSoulmateProfile, 'id'>),
          }))
        );
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'soulmateProfiles')
    );

    const unsubSoulMatches = onSnapshot(
      query(collection(db, 'soulmateMatches'), limit(40)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminSoulmateMatch, 'id'>),
        }));
        items.sort(
          (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setSoulmateMatches(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'soulmateMatches')
    );

    const unsubAdmins = onSnapshot(
      query(collection(db, 'admins'), limit(30)),
      (snap) => {
        const next: Record<string, AdminRoleRecord> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<AdminRoleRecord, 'id'>;
          next[d.id] = { id: d.id, ...data };
        });
        setAdminRoles(next);
      },
      () => {}
    );

    const unsubPricing = onSnapshot(
      doc(db, 'siteSettings', 'pricing'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const s = Number(data.singleQuestionPrice ?? STANDARD_PRICE_1_QUESTION);
          const t = Number(data.threeQuestionsPrice ?? STANDARD_PRICE_3_QUESTIONS);
          setGlobalPricing({ singleQuestionPrice: s, threeQuestionsPrice: t });
          setSinglePriceInput(String(s));
          setThreePriceInput(String(t));
        }
      },
      () => {}
    );

    const unsubBroadcasts = onSnapshot(
      query(collection(db, 'adminBroadcasts'), limit(25)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminBroadcastRecord, 'id'>),
        }));
        items.sort(
          (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setBroadcasts(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'adminBroadcasts')
    );

    const unsubOrders = onSnapshot(
      query(collection(db, 'paymentOrders'), limit(50)),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PaymentOrder, 'id'>),
        }));
        items.sort((a, b) => {
          const ta =
            typeof a.createdAt === 'number'
              ? a.createdAt
              : a.createdAt?.toMillis?.() ?? 0;
          const tb =
            typeof b.createdAt === 'number'
              ? b.createdAt
              : b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setPaymentOrders(items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'paymentOrders')
    );

    const unsubPayouts = onSnapshot(
      query(collection(db, 'cartomantePayouts'), limit(40)),
      (snap) => {
        const next: Record<string, CartomantePayoutAccount> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<CartomantePayoutAccount, 'cartomanteId'>;
          next[d.id] = {
            cartomanteId: d.id,
            ...data,
          };
        });
        setPayoutsByCartomanteId(next);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'cartomantePayouts')
    );

    return () => {
      unsubUsers();
      unsubPresence();
      unsubLogs();
      unsubApps();
      unsubPosts();
      unsubProfilePosts();
      unsubSoulProfiles();
      unsubSoulMatches();
      unsubAdmins();
      unsubPricing();
      unsubBroadcasts();
      unsubOrders();
      unsubPayouts();
    };
  }, [isAdmin]);

  // Tick live clock every 5s so stale sessions expire in real time on the admin dashboard
  useEffect(() => {
    if (!isAdmin) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isAdmin]);

  // Reconcile stale "online" / "ativo" documents in Firestore whose heartbeat expired (> 420s)
  useEffect(() => {
    if (!isAdmin || isFirestoreQuotaExceeded()) return;
    const batch = writeBatch(db);
    let ops = 0;

    presenceList.forEach((p) => {
      if (p.uid === user.uid || p.status !== 'online') return;
      const lastSignal = getTimestampMillis(p.updatedAt) || getTimestampMillis(p.lastEntryAt);
      if (lastSignal && nowMs - lastSignal > STALE_CLEANUP_THRESHOLD_MS) {
        const key = `presence:${p.id}:${lastSignal}`;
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
        const key = `users:${u.id}:${lastSignal}`;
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
        const key = `log:${l.id}:${lastSignal}`;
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

  const onlineUidSet = useMemo(
    () => new Set(onlinePresence.map((p) => p.uid)),
    [onlinePresence]
  );

  const userEmailByUid = useMemo(() => {
    const map = new Map<string, AdminUserRecord>();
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

  const pendingApps = useMemo(
    () => applications.filter((a) => a.status === 'pendente'),
    [applications]
  );

  const filteredLogs = useMemo(() => {
    if (logFilter === 'todos') return accessLogs;
    if (logFilter === 'ativo') {
      return accessLogs.filter((l) =>
        isAccessLogTrulyActive(l.status, l.updatedAt, l.enteredAt, nowMs)
      );
    }
    return accessLogs.filter(
      (l) => !isAccessLogTrulyActive(l.status, l.updatedAt, l.enteredAt, nowMs)
    );
  }, [accessLogs, logFilter, nowMs]);

  const handleSaveGlobalPricing = async (applyToAllCartomantes: boolean) => {
    if (!isAdmin) return;
    setPricingError(null);
    setPricingFeedback(null);

    const parsedSingle = Number(singlePriceInput.replace(',', '.'));
    const parsedThree = Number(threePriceInput.replace(',', '.'));

    if (
      !Number.isFinite(parsedSingle) ||
      parsedSingle < 1 ||
      parsedSingle > 5000 ||
      !Number.isFinite(parsedThree) ||
      parsedThree < 1 ||
      parsedThree > 5000
    ) {
      setPricingError(
        'Os valores de 1 Pergunta e 3 Perguntas devem estar entre R$ 1,00 e R$ 5.000,00.'
      );
      return;
    }

    setSavingPricing(true);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'siteSettings', 'pricing'), {
        singleQuestionPrice: parsedSingle,
        threeQuestionsPrice: parsedThree,
        visibility: 'public',
        updatedByEmail: (user.email || ADMIN_EMAIL).slice(0, 256),
        updatedAt: serverTimestamp(),
      });

      if (applyToAllCartomantes) {
        cartomantesList.forEach((guide) => {
          batch.update(doc(db, 'cartomantes', guide.id), {
            singleQuestionPrice: parsedSingle,
            threeQuestionsPrice: parsedThree,
            updatedAt: serverTimestamp(),
          });
        });
      }

      await batch.commit();
      setPricingFeedback(
        applyToAllCartomantes
          ? `Valores salvos (${formatBRL(parsedSingle)} / ${formatBRL(parsedThree)}) e aplicados em todas as ${cartomantesList.length} cartomantes.`
          : `Tabela padrão atualizada (${formatBRL(parsedSingle)} / ${formatBRL(parsedThree)}).`
      );
    } catch (err) {
      setPricingError('Não foi possível salvar a tabela de preços. Verifique suas permissões de administrador.');
      try {
        handleFirestoreError(err, OperationType.WRITE, 'siteSettings/pricing');
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSavingPricing(false);
    }
  };

  const handleToggleCommunityPermission = async (guide: CartomanteProfile) => {
    if (!isAdmin) return;
    setActionError(null);
    setTogglingPermId(guide.id);
    try {
      await updateDoc(doc(db, 'cartomantes', guide.id), {
        canPublishCommunity: !guide.canPublishCommunity,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setActionError('Não foi possível alterar a permissão na comunidade.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `cartomantes/${guide.id}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setTogglingPermId(null);
    }
  };

  const handleDeleteCartomante = async (guide: CartomanteProfile) => {
    if (!isAdmin) return;
    setActionError(null);
    try {
      await deleteDoc(doc(db, 'cartomantes', guide.id));
    } catch (err) {
      setActionError('Não foi possível remover esta cartomante.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `cartomantes/${guide.id}`);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  };

  const handleToggleAdminRole = async (target: AdminUserRecord) => {
    if (!isAdmin) return;
    setRoleError(null);
    setRoleFeedback(null);

    if (target.email === ADMIN_EMAIL) {
      setRoleError('O administrador principal não pode ser removido.');
      return;
    }

    const currentlyDelegatedAdmin = Boolean(adminRoles[target.uid]);
    if (currentlyDelegatedAdmin && target.uid === user.uid) {
      setRoleError('Por segurança, você não pode remover seu próprio cargo de administrador.');
      return;
    }

    setRoleBusyUid(target.uid);
    try {
      if (currentlyDelegatedAdmin) {
        await deleteDoc(doc(db, 'admins', target.uid));
        setRoleFeedback(`Cargo de administrador removido de ${target.displayName}.`);
      } else {
        await setDoc(doc(db, 'admins', target.uid), {
          uid: target.uid,
          email: (target.email || 'sem-email@portal').slice(0, 256),
          displayName: (target.displayName || target.email || 'Administrador').slice(0, 120),
          grantedByUid: user.uid,
          grantedByEmail: (user.email || ADMIN_EMAIL).slice(0, 256),
          createdAt: serverTimestamp(),
        });
        setRoleFeedback(`${target.displayName} agora possui cargo de Administrador!`);
      }
    } catch (err) {
      setRoleError('Não foi possível atualizar o cargo administrativo.');
      try {
        handleFirestoreError(err, OperationType.WRITE, `admins/${target.uid}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setRoleBusyUid(null);
    }
  };

  const handleDeletePost = async (postId: string) => {
    setActionError(null);
    try {
      await deleteDoc(doc(db, 'communityPosts', postId));
    } catch (err) {
      setActionError('Não foi possível excluir a publicação da comunidade.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `communityPosts/${postId}`);
      } catch {
        // Logged
      }
    }
  };

  const handleDeleteProfilePost = async (postId: string) => {
    setActionError(null);
    try {
      await deleteDoc(doc(db, 'profilePosts', postId));
    } catch (err) {
      setActionError('Não foi possível excluir a publicação de perfil.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `profilePosts/${postId}`);
      } catch {
        // Logged
      }
    }
  };

  const handleDeleteSoulmateProfile = async (uid: string) => {
    setActionError(null);
    try {
      await deleteDoc(doc(db, 'soulmateProfiles', uid));
    } catch (err) {
      setActionError('Não foi possível remover o perfil Alma Gêmea.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `soulmateProfiles/${uid}`);
      } catch {
        // Logged
      }
    }
  };

  const handleDeleteSoulmateMatch = async (matchId: string) => {
    setActionError(null);
    try {
      await deleteDoc(doc(db, 'soulmateMatches', matchId));
    } catch (err) {
      setActionError('Não foi possível desfazer o match.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `soulmateMatches/${matchId}`);
      } catch {
        // Logged
      }
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setBroadcastError(null);
    setBroadcastFeedback(null);

    const cleanTitle = broadcastTitle.trim().slice(0, 100);
    const cleanMessage = broadcastMessage.trim().slice(0, 500);

    if (cleanTitle.length < 2) {
      setBroadcastError('Informe um título com pelo menos 2 caracteres.');
      return;
    }
    if (cleanMessage.length < 4) {
      setBroadcastError('Escreva uma mensagem com pelo menos 4 caracteres para os usuários.');
      return;
    }

    const broadcastId = `aviso_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const senderName = (
      user.displayName ||
      usersList.find((u) => u.uid === user.uid)?.displayName ||
      'Administração do Santuário'
    ).slice(0, 120);

    setSendingBroadcast(true);
    try {
      const payload: Record<string, unknown> = {
        id: broadcastId,
        title: cleanTitle,
        message: cleanMessage,
        senderUid: user.uid,
        senderName,
        visibility: 'public',
        createdAt: serverTimestamp(),
      };
      if (broadcastSection) {
        payload.targetSection = broadcastSection;
      }

      await setDoc(doc(db, 'adminBroadcasts', broadcastId), payload);
      setBroadcastTitle('');
      setBroadcastMessage('');
      setBroadcastSection('');
      setBroadcastFeedback('Notificação enviada ao vivo para todos os usuários do site!');
    } catch (err) {
      setBroadcastError(
        'Não foi possível enviar a notificação. Verifique sua conexão e permissões de administrador.'
      );
      try {
        handleFirestoreError(err, OperationType.CREATE, `adminBroadcasts/${broadcastId}`);
      } catch {
        // Logged
      }
    } finally {
      setSendingBroadcast(false);
    }
  };

  const handleDeleteBroadcast = async (broadcastId: string) => {
    if (!isAdmin) return;
    setActionError(null);
    setDeletingBroadcastId(broadcastId);
    try {
      await deleteDoc(doc(db, 'adminBroadcasts', broadcastId));
    } catch (err) {
      setActionError('Não foi possível remover esta notificação enviada.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `adminBroadcasts/${broadcastId}`);
      } catch {
        // Logged
      }
    } finally {
      setDeletingBroadcastId(null);
    }
  };

  const pendingOrdersCount = useMemo(
    () => paymentOrders.filter((o) => o.status === 'aguardando_pagamento').length,
    [paymentOrders]
  );

  const approvedRevenueBRL = useMemo(
    () =>
      paymentOrders
        .filter((o) => o.status === 'pago')
        .reduce((sum, o) => sum + (Number(o.amountBRL) || 0), 0),
    [paymentOrders]
  );

  const filteredPaymentOrders = useMemo(
    () =>
      orderStatusFilter === 'todos'
        ? paymentOrders
        : paymentOrders.filter((o) => o.status === orderStatusFilter),
    [paymentOrders, orderStatusFilter]
  );

  const handleApprovePaymentOrder = async (order: PaymentOrder) => {
    if (!isAdmin || order.status === 'pago' || orderActionId) return;
    setActionError(null);
    setOrderFeedback(null);
    setOrderActionId(order.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'paymentOrders', order.id), {
        status: 'pago',
        updatedAt: serverTimestamp(),
      });

      if (order.consultationId) {
        batch.update(doc(db, 'consultations', order.consultationId), {
          paymentStatus: 'pago',
          paymentOrderId: order.id,
          approvedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setOrderFeedback(
        `PIX do pedido ${order.id} aprovado e consulta liberada para ${order.userName}!`
      );
    } catch (err) {
      setActionError('Não foi possível aprovar o pedido agora.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `paymentOrders/${order.id}`);
      } catch {
        // Logged
      }
    } finally {
      setOrderActionId(null);
    }
  };

  const handleCancelPaymentOrder = async (order: PaymentOrder) => {
    if (!isAdmin || order.status === 'cancelado' || orderActionId) return;
    setActionError(null);
    setOrderFeedback(null);
    setOrderActionId(order.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'paymentOrders', order.id), {
        status: 'cancelado',
        updatedAt: serverTimestamp(),
      });
      if (order.consultationId) {
        batch.update(doc(db, 'consultations', order.consultationId), {
          paymentStatus: 'cancelado',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setOrderFeedback(`Pedido ${order.id} marcado como cancelado.`);
    } catch (err) {
      setActionError('Não foi possível cancelar o pedido agora.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `paymentOrders/${order.id}`);
      } catch {
        // Logged
      }
    } finally {
      setOrderActionId(null);
    }
  };

  const handleApproveCartomanteAdFee = async (guide: CartomanteProfile) => {
    if (!isAdmin || adFeeActionId) return;
    setActionError(null);
    setAdFeeFeedback(null);
    setAdFeeActionId(guide.id);
    try {
      const paidUntilTs = Timestamp.fromMillis(
        Date.now() + ADMIN_AD_FEE_DURATION_DAYS * 86400_000
      );
      await updateDoc(doc(db, 'cartomantes', guide.id), {
        adFeeStatus: 'ativo',
        adFeeMonthlyBRL: ADMIN_AD_FEE_MONTHLY_BRL,
        adFeePaidUntil: paidUntilTs,
        adFeeLastApprovedAt: serverTimestamp(),
        statusBadge: 'online',
        updatedAt: serverTimestamp(),
      });
      setAdFeeFeedback(
        `Pagamento PIX de ${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} aprovado para ${guide.name}! Perfil ativado por ${ADMIN_AD_FEE_DURATION_DAYS} dias.`
      );
    } catch (err) {
      setActionError('Não foi possível aprovar a mensalidade de Ads agora.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `cartomantes/${guide.id}`);
      } catch {
        // Logged
      }
    } finally {
      setAdFeeActionId(null);
    }
  };

  const handleExpireCartomanteAdFee = async (guide: CartomanteProfile) => {
    if (!isAdmin || adFeeActionId) return;
    setActionError(null);
    setAdFeeFeedback(null);
    setAdFeeActionId(guide.id);
    try {
      await updateDoc(doc(db, 'cartomantes', guide.id), {
        adFeeStatus: 'vencido',
        statusBadge: 'indisponivel',
        updatedAt: serverTimestamp(),
      });
      setAdFeeFeedback(
        `Mensalidade de ${guide.name} marcada como vencida/pausada. O perfil ficou oculto na vitrine até novo PIX de ${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}.`
      );
    } catch (err) {
      setActionError('Não foi possível pausar o perfil de Ads agora.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `cartomantes/${guide.id}`);
      } catch {
        // Logged
      }
    } finally {
      setAdFeeActionId(null);
    }
  };

  const handleSendMonthlyAdFeeBroadcast = async () => {
    if (!isAdmin || sendingMonthlyReminder) return;
    setActionError(null);
    setAdFeeFeedback(null);
    setSendingMonthlyReminder(true);
    const broadcastId = `aviso_ads_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const senderName = (
      user.displayName ||
      usersList.find((u) => u.uid === user.uid)?.displayName ||
      'Administração do Santuário'
    ).slice(0, 120);
    try {
      await setDoc(doc(db, 'adminBroadcasts', broadcastId), {
        id: broadcastId,
        title: `Lembrete Mensal Cartomantes: Ads ${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} (PIX)`,
        message: `Lembrando a todas as cartomantes: todo mês escolha a opção de pagar ${formatBRL(
          ADMIN_AD_FEE_MONTHLY_BRL
        )} exclusivamente via PIX para a conta do ADM (${ADMIN_AD_PIX_KEY}) para ativar e manter seu perfil ativo no site.`,
        targetSection: '#cartomantes',
        senderUid: user.uid,
        senderName,
        visibility: 'public',
        createdAt: serverTimestamp(),
      });
      setAdFeeFeedback(
        `Lembrete mensal de ${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} (PIX ${ADMIN_AD_PIX_KEY}) enviado nas notificações do site para todas as cartomantes!`
      );
    } catch (err) {
      setActionError('Não foi possível enviar o lembrete mensal agora.');
      try {
        handleFirestoreError(err, OperationType.CREATE, `adminBroadcasts/${broadcastId}`);
      } catch {
        // Logged
      }
    } finally {
      setSendingMonthlyReminder(false);
    }
  };

  if (!isAdmin) {
    return (
      <section className="py-16 max-w-4xl mx-auto px-6">
        <div className="bg-white border border-[#E3D9EE] rounded-2xl p-8 text-center">
          <p className="font-display text-2xl font-semibold text-[#241738] mb-2">
            Acesso Restrito ao Administrador
          </p>
          <p className="text-sm text-[#5C4D73] mb-6">
            Esta página de controle é exclusiva do administrador autenticado ({ADMIN_EMAIL}).
          </p>
          <button
            type="button"
            onClick={onBackToSite}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao Site</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="py-10 md:py-14 relative z-10">
      <div className="max-w-6xl mx-auto px-6 space-y-8">
        {/* Top Control Banner */}
        <div className="relative bg-white border border-[#E3D9EE] rounded-xl p-6 md:p-8">

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-medium tracking-[0.18em] uppercase text-[#B07D16] mb-1.5">
                <ShieldCheck className="w-4 h-4 text-[#6D3EC2]" />
                <span>Painel Exclusivo do Administrador · {user.email}</span>
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#241738]">
                Página de Controle do Santuário
              </h1>
              <p className="mt-2 text-sm text-[#5C4D73] max-w-2xl">
                Controle total: veja quem está online, gerencie fotos e valores das perguntas
                objetivas das cartomantes, autorize quem publica na Comunidade e modere perfis.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
              <button
                type="button"
                onClick={() => setActiveTab('notificacoes')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#E8D5A7] bg-[#FDF8EC] text-[#8C5F0B] text-xs font-medium hover:border-[#B07D16] transition-colors whitespace-nowrap"
              >
                <Bell className="w-4 h-4 text-[#B07D16]" />
                <span>Notificar Todos</span>
              </button>
              <button
                type="button"
                onClick={() => setBrandingModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D8CCE8] bg-white text-[#241738] text-xs font-medium hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors whitespace-nowrap"
              >
                <ImageIcon className="w-4 h-4 text-[#B07D16]" />
                <span>Gerenciar Imagens &amp; Galeria</span>
              </button>
              <button
                type="button"
                onClick={onBackToSite}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Voltar ao Santuário</span>
              </button>
            </div>
          </div>

          {/* Site Branding & Profile Photo Quick Preview */}
          <div className="mt-5 pt-4 border-t border-[#ECE4F5] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <SafeImage
                src={siteBranding.heroImageUrl || HERO_SANCTUARY_IMAGE}
                alt="Capa atual do site"
                className="w-16 h-11 rounded-lg object-cover border border-[#D8CCE8] bg-[#0D0817] shrink-0"
              />
              <SafeImage
                src={siteBranding.brandPhotoUrl || DEFAULT_BRAND_LOGO_IMAGE}
                alt="Logo de perfil do site"
                className="w-11 h-11 rounded-full object-cover border border-[#B07D16] bg-[#0D0817] shrink-0"
              />
              <div>
                <p className="text-xs font-semibold text-[#241738]">
                  Identidade Visual, Capas de Seções &amp; Galeria do Site
                </p>
                <p className="text-[11px] text-[#5C4D73]">
                  Personalize o logo, capa principal, rádio, banners e envie múltiplas fotos para a galeria pública ({siteBranding.galleryImages?.length ?? 0}/12).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBrandingModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-xs font-medium text-[#6D3EC2] hover:border-[#6D3EC2]"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Enviar / Trocar Imagens do Site</span>
            </button>
          </div>
        </div>

        {/* Real-Time KPI Summary Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          <div className="mystic-card bg-white border border-[#BDE4DC] rounded-xl p-5">
            <div className="flex items-center justify-between text-[#1C7C74] mb-1.5">
              <span className="text-xs font-medium">Pessoas Online Agora</span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#1C7C74]" />
            </div>
            <p className="font-display text-3xl font-semibold text-[#1C7C74] font-mono tabular-nums">
              {onlinePresence.length}
            </p>
            <p className="text-[11px] text-[#5C4D73] mt-1">Conectadas ao vivo</p>
          </div>

          <div className="mystic-card bg-white border border-[#E3D9EE] rounded-xl p-5">
            <div className="flex items-center justify-between text-[#6D3EC2] mb-1.5">
              <span className="text-xs font-medium">Contas Cadastradas</span>
              <Users className="w-4 h-4" />
            </div>
            <p className="font-display text-3xl font-semibold text-[#241738] font-mono tabular-nums">
              {usersList.length}
            </p>
            <p className="text-[11px] text-[#5C4D73] mt-1">
              {Object.keys(adminRoles).length + 1} administrador(es)
            </p>
          </div>

          <div className="mystic-card bg-white border border-[#E3D9EE] rounded-xl p-5">
            <div className="flex items-center justify-between text-[#B07D16] mb-1.5">
              <span className="text-xs font-medium">Cartomantes Reais</span>
              <Sparkles className="w-4 h-4" />
            </div>
            <p className="font-display text-3xl font-semibold text-[#241738] font-mono tabular-nums">
              {cartomantesList.length}
            </p>
            <p className="text-[11px] text-[#5C4D73] mt-1">
              {cartomantesList.filter((c) => c.canPublishCommunity).length} autorizadas na comunidade
            </p>
          </div>

          <div className="mystic-card bg-white border border-[#E3D9EE] rounded-xl p-5">
            <div className="flex items-center justify-between text-[#B07D16] mb-1.5">
              <span className="text-xs font-medium">Inscrições Pendentes</span>
              <UserCheck className="w-4 h-4" />
            </div>
            <p className="font-display text-3xl font-semibold text-[#B07D16] font-mono tabular-nums">
              {pendingApps.length}
            </p>
            <p className="text-[11px] text-[#5C4D73] mt-1">Aguardando aprovação</p>
          </div>

          <div className="mystic-card bg-white border border-[#E3D9EE] rounded-xl p-5">
            <div className="flex items-center justify-between text-[#6D3EC2] mb-1.5">
              <span className="text-xs font-medium">Consultas no Site</span>
              <MessageSquare className="w-4 h-4" />
            </div>
            <p className="font-display text-3xl font-semibold text-[#241738] font-mono tabular-nums">
              {consultations.length}
            </p>
            <p className="text-[11px] text-[#5C4D73] mt-1">Total registrado</p>
          </div>

          <div className="mystic-card bg-white border border-[#E3D9EE] rounded-xl p-5">
            <div className="flex items-center justify-between text-[#6D3EC2] mb-1.5">
              <span className="text-xs font-medium">Matches Alma Gêmea</span>
              <Heart className="w-4 h-4" />
            </div>
            <p className="font-display text-3xl font-semibold text-[#6D3EC2] font-mono tabular-nums">
              {soulmateMatches.length}
            </p>
            <p className="text-[11px] text-[#5C4D73] mt-1">
              {soulmateProfiles.length} perfis ativos
            </p>
          </div>
        </div>

        {/* Navigation Tabs Inside Admin Page */}
        <div
          role="tablist"
          aria-label="Seções do painel administrativo"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE]"
        >
          {(
            [
              { id: 'online', label: `Online Agora (${onlinePresence.length}) & Entradas/Saídas` },
              { id: 'usuarios', label: `Contas & Cargos ADM (${usersList.length})` },
              {
                id: 'cartomantes',
                label: `Cartomantes (${cartomantesList.length}) · Valores & Permissões`,
              },
              {
                id: 'pagamentos',
                label:
                  pendingOrdersCount > 0
                    ? `Pagamentos (${pendingOrdersCount} pend.)`
                    : `Pagamentos (${paymentOrders.length})`,
              },
              {
                id: 'moderacao',
                label: `Comunidade (${communityPosts.length}) · Perfis (${profilePosts.length}) · Alma Gêmea`,
              },
              {
                id: 'notificacoes',
                label: `Notificações p/ Todos (${broadcasts.length})`,
              },
              {
                id: 'staff_chat',
                label:
                  unreadStaffChatCount > 0
                    ? `Chat Cartomantes & Admin (${unreadStaffChatCount} nova${unreadStaffChatCount > 1 ? 's' : ''})`
                    : 'Chat Cartomantes & Admin',
              },
            ] as { id: AdminTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'staff_chat') {
                  onStaffChatRead?.();
                }
              }}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-white text-[#241738] shadow-sm'
                  : 'text-[#5C4D73] hover:text-[#241738]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: Live Online Users + Entry/Exit Audit Table */}
        {activeTab === 'online' && (
          <div className="space-y-6">
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-2.5">
                  <Activity className="w-5 h-5 text-[#1C7C74]" />
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Quem Está Online Neste Momento ({onlinePresence.length})
                  </h2>
                </div>
                <span className="text-xs text-[#5C4D73]">
                  Somente sessões com sinal ativo nos últimos 50s (atualizado ao vivo)
                </span>
              </div>

              {onlinePresence.length === 0 ? (
                <p className="text-sm text-[#5C4D73]">
                  Nenhum usuário conectado no momento.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {onlinePresence.map((person) => {
                    const userMeta = userEmailByUid.get(person.uid);
                    const activeLog = activeLogByUid.get(person.uid);
                    return (
                      <div
                        key={person.id}
                        className="p-4 rounded-xl border border-[#BDE4DC] bg-[#F5FBF9] flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {person.photoURL ? (
                            <SafeImage
                              src={person.photoURL}
                              alt={person.displayName}
                              className="w-11 h-11 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                              fallbackNode={
                                <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                                  {person.displayName.slice(0, 2).toUpperCase()}
                                </div>
                              }
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                              {person.displayName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#241738] truncate">
                              {person.displayName}
                            </p>
                            <p className="text-xs text-[#5C4D73] font-mono truncate">
                              {userMeta?.email || 'E-mail verificado'}
                            </p>
                            {(person.sign || userMeta?.sign) && (
                              <p className="text-[11px] font-medium text-[#B07D16]">
                                Signo: {person.sign || userMeta?.sign}
                              </p>
                            )}
                            {(person.bio || userMeta?.bio) && (
                              <p className="text-xs text-[#5C4D73] mt-0.5 line-clamp-2 leading-snug">
                                {person.bio || userMeta?.bio}
                              </p>
                            )}
                            <p className="text-[11px] text-[#1C7C74] mt-1 font-mono tabular-nums">
                              Online desde {formatDateTime(person.lastEntryAt)} ·{' '}
                              {formatHeartbeatAge(person.updatedAt, nowMs)}
                            </p>
                            {activeLog?.deviceInfo && (
                              <p className="text-[11px] text-[#7D6E96] truncate">
                                {activeLog.deviceInfo}
                              </p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onViewMember({
                              uid: person.uid,
                              displayName: person.displayName,
                              photoURL: person.photoURL || userMeta?.photoURL,
                              bio: person.bio || userMeta?.bio,
                              sign: person.sign || userMeta?.sign,
                              status: 'online',
                              lastEntryAt: person.lastEntryAt,
                              lastExitAt: person.lastExitAt,
                            })
                          }
                          className="text-xs font-medium text-[#6D3EC2] hover:underline shrink-0"
                        >
                          Perfil
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Full Entry & Exit Audit Log */}
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-[#B07D16]" />
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Registro Geral de Entradas e Saídas ({filteredLogs.length})
                  </h2>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE] self-start">
                  {(
                    [
                      { key: 'todos', label: 'Todos' },
                      { key: 'ativo', label: 'Ativos' },
                      { key: 'encerrado', label: 'Saídas' },
                    ] as { key: 'todos' | 'ativo' | 'encerrado'; label: string }[]
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setLogFilter(item.key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                        logFilter === item.key
                          ? 'bg-white text-[#241738] shadow-sm'
                          : 'text-[#5C4D73] hover:text-[#241738]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E3D9EE] text-xs font-medium text-[#5C4D73]">
                      <th className="py-3 pr-4">Usuário</th>
                      <th className="py-3 pr-4">Gmail</th>
                      <th className="py-3 pr-4">Dispositivo</th>
                      <th className="py-3 pr-4">Entrada</th>
                      <th className="py-3 pr-4">Saída</th>
                      <th className="py-3 pr-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EAF7] text-xs">
                    {filteredLogs.slice(0, 60).map((log) => {
                      const trulyActive = isAccessLogTrulyActive(
                        log.status,
                        log.updatedAt,
                        log.enteredAt,
                        nowMs
                      );
                      return (
                        <tr key={log.id} className="hover:bg-[#FAF7FD]">
                          <td className="py-3 pr-4 font-medium text-[#241738] whitespace-nowrap">
                            {log.userName}
                          </td>
                          <td className="py-3 pr-4 font-mono text-[#5C4D73] whitespace-nowrap">
                            {log.userEmail}
                          </td>
                          <td className="py-3 pr-4 text-[#5C4D73] whitespace-nowrap">
                            {log.deviceInfo}
                          </td>
                          <td className="py-3 pr-4 font-mono tabular-nums text-[#241738] whitespace-nowrap">
                            {formatDateTime(log.enteredAt)}
                          </td>
                          <td className="py-3 pr-4 font-mono tabular-nums text-[#5C4D73] whitespace-nowrap">
                            {log.exitedAt
                              ? formatDateTime(log.exitedAt)
                              : trulyActive
                                ? 'Online'
                                : formatDateTime(log.updatedAt || log.enteredAt)}
                          </td>
                          <td className="py-3 pr-4 whitespace-nowrap">
                            <span
                              className={
                                trulyActive ? 'font-medium text-[#1C7C74]' : 'text-[#5C4D73]'
                              }
                            >
                              {trulyActive ? 'Ativo agora' : 'Saída registrada'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Registered Users & Admin Role Delegation */}
        {activeTab === 'usuarios' && (
          <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#241738]">
                  Todas as Contas &amp; Cargos de Administrador ({usersList.length})
                </h2>
                <p className="text-xs text-[#5C4D73] mt-1">
                  Promova membros de confiança ao cargo de Administrador ou edite fotos e perfis.
                </p>
              </div>
            </div>

            {roleError && (
              <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
                {roleError}
              </p>
            )}
            {roleFeedback && (
              <p className="inline-flex items-center gap-2 text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{roleFeedback}</span>
              </p>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E3D9EE] text-xs font-medium text-[#5C4D73]">
                    <th className="py-3 pr-4">Nome</th>
                    <th className="py-3 pr-4">E-mail</th>
                    <th className="py-3 pr-4">Cargo</th>
                    <th className="py-3 pr-4">Signo</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 pr-4">Visitas</th>
                    <th className="py-3 pr-4">Última Entrada</th>
                    <th className="py-3 pr-4">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EAF7] text-xs">
                  {usersList.map((u) => {
                    const isPrimary = u.email === ADMIN_EMAIL;
                    const isDelegatedAdmin = Boolean(adminRoles[u.uid]);
                    const isSelf = u.uid === user.uid;
                    const busyRole = roleBusyUid === u.uid;
                    const isTrulyOnline =
                      onlineUidSet.has(u.uid) ||
                      isPresenceTrulyOnline(u.status, u.updatedAt, nowMs);

                    return (
                      <tr key={u.id} className="hover:bg-[#FAF7FD]">
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            {u.photoURL ? (
                              <SafeImage
                                src={u.photoURL}
                                alt={u.displayName}
                                className="w-7 h-7 rounded-full object-cover border border-[#D8CCE8]"
                                fallbackNode={
                                  <div className="w-7 h-7 rounded-full bg-[#EDE7F6] flex items-center justify-center text-[10px] font-semibold text-[#6D3EC2]">
                                    {u.displayName.slice(0, 2).toUpperCase()}
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-[#EDE7F6] flex items-center justify-center text-[10px] font-semibold text-[#6D3EC2]">
                                {u.displayName.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <span className="font-medium text-[#241738]">{u.displayName}</span>
                          </div>
                        </td>
                        <td className="py-3 pr-4 font-mono text-[#5C4D73] whitespace-nowrap">
                          {u.email}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          {isPrimary ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FDF8EC] border border-[#E8D5A7] text-[#B07D16] font-semibold">
                              <ShieldCheck className="w-3 h-3" />
                              Admin Principal
                            </span>
                          ) : isDelegatedAdmin ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F3EEF9] border border-[#D8CCE8] text-[#6D3EC2] font-semibold">
                              <ShieldCheck className="w-3 h-3" />
                              Admin
                            </span>
                          ) : (
                            <span className="text-[#5C4D73]">Membro</span>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-[#B07D16] font-medium whitespace-nowrap">
                          {u.sign || '—'}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              isTrulyOnline ? 'text-[#1C7C74]' : 'text-[#5C4D73]'
                            }`}
                          >
                            {isTrulyOnline ? 'Online' : 'Offline'}
                          </span>
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-[#241738]">
                          {u.visitCount}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-[#5C4D73] whitespace-nowrap">
                          {formatDateTime(u.lastEntryAt)}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                onViewMember({
                                  uid: u.uid,
                                  displayName: u.displayName,
                                  photoURL: u.photoURL,
                                  bio: u.bio,
                                  sign: u.sign,
                                  status: isTrulyOnline ? 'online' : 'offline',
                                  lastEntryAt: u.lastEntryAt,
                                  lastExitAt: u.lastExitAt,
                                })
                              }
                              className="text-xs font-medium text-[#6D3EC2] hover:underline"
                            >
                              Ver Perfil
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMember(u)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#B07D16] hover:underline"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>Alterar Foto</span>
                            </button>
                            {!isPrimary && !(isDelegatedAdmin && isSelf) && (
                              <button
                                type="button"
                                disabled={busyRole}
                                onClick={() => handleToggleAdminRole(u)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                  isDelegatedAdmin
                                    ? 'border-[#F5C6CB] bg-[#FDF2F2] text-[#9B2C2C] hover:bg-[#FADBD8]'
                                    : 'border-[#D8CCE8] bg-[#FAF8FC] text-[#6D3EC2] hover:border-[#6D3EC2]'
                                }`}
                              >
                                <ShieldCheck className="w-3 h-3" />
                                <span>
                                  {busyRole
                                    ? 'Salvando...'
                                    : isDelegatedAdmin
                                      ? 'Remover Cargo ADM'
                                      : 'Dar Cargo Admin'}
                                </span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: Cartomantes, Objective Pricing & Community Authorization */}
        {activeTab === 'cartomantes' && (
          <div className="space-y-6">
            {/* Global Objective Questions Pricing Control (Admin-ONLY) */}
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#B07D16] mb-1">
                    <DollarSign className="w-3.5 h-3.5 text-[#6D3EC2]" />
                    <span>Tabela Oficial Controlada Apenas pelo ADM</span>
                  </div>
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Valores das Perguntas Objetivas (1 Pergunta e 3 Perguntas)
                  </h2>
                  <p className="text-xs text-[#5C4D73] mt-1">
                    Somente o administrador pode alterar os valores de perguntas objetivas e
                    aplicar em todas as cartomantes ou editar individualmente cada perfil.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEditingGuide(null);
                    setEditorOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] whitespace-nowrap self-start md:self-auto"
                >
                  <Plus className="w-4 h-4" />
                  <span>Cadastrar Nova Cartomante</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1.5">
                    1 Pergunta Objetiva (R$)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    step="0.5"
                    value={singlePriceInput}
                    onChange={(e) => setSinglePriceInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1.5">
                    3 Perguntas Objetivas (R$)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    step="0.5"
                    value={threePriceInput}
                    onChange={(e) => setThreePriceInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] font-mono"
                  />
                </div>

                <button
                  type="button"
                  disabled={savingPricing}
                  onClick={() => handleSaveGlobalPricing(false)}
                  className="px-4 py-2.5 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] disabled:opacity-60"
                >
                  Salvar Tabela Global
                </button>

                <button
                  type="button"
                  disabled={savingPricing}
                  onClick={() => handleSaveGlobalPricing(true)}
                  className="px-4 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] disabled:opacity-60"
                >
                  {savingPricing ? 'Aplicando...' : 'Salvar e Aplicar em Todas'}
                </button>
              </div>

              {pricingError && (
                <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
                  {pricingError}
                </p>
              )}
              {pricingFeedback && (
                <p className="inline-flex items-center gap-2 text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{pricingFeedback}</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Pending Applications */}
              <div className="lg:col-span-5 bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Inscrições Pendentes ({pendingApps.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => onGoToSection('#trabalhe-conosco')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#6D3EC2] hover:underline"
                  >
                    <span>Trabalhe Conosco</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {pendingApps.length === 0 ? (
                  <p className="text-sm text-[#5C4D73]">
                    Nenhuma inscrição pendente no momento.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {pendingApps.map((app) => (
                      <div
                        key={app.id}
                        className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E3D9EE] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#241738] truncate">
                            {app.applicantName}
                          </p>
                          <p className="text-xs text-[#5C4D73] truncate">
                            {app.specialty} · {app.applicantEmail}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onGoToSection('#trabalhe-conosco')}
                          className="px-3 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] shrink-0"
                        >
                          Avaliar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Full Cartomantes Management (Photo, Prices, Monthly Ads PIX & Community Authorization) */}
              <div className="lg:col-span-7 bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Cartomantes Credenciadas ({cartomantesList.length})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={sendingMonthlyReminder}
                      onClick={handleSendMonthlyAdFeeBroadcast}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8D5A7] bg-[#FDF8EC] text-[#8C5F0B] text-xs font-semibold hover:border-[#B07D16] transition-colors disabled:opacity-60"
                    >
                      <Megaphone className="w-3.5 h-3.5" />
                      <span>
                        {sendingMonthlyReminder
                          ? 'Enviando lembrete...'
                          : `Lembrar Cartomantes: PIX ${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} (${ADMIN_AD_PIX_KEY})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onGoToSection('#cartomantes')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#6D3EC2] hover:underline"
                    >
                      <span>Ver no Site</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {(() => {
                  const awaitingAdCount = cartomantesList.filter((guide) => {
                    const info = getCartomanteAdFeeInfo(guide, nowMs);
                    return (
                      info.effectiveStatus === 'aguardando_aprovacao' ||
                      info.effectiveStatus === 'pendente' ||
                      info.effectiveStatus === 'vencido'
                    );
                  }).length;
                  return (
                    <div className="rounded-xl bg-[#FAF8FC] border border-[#E3D9EE] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C4D73]">
                      <span>
                        <strong className="text-[#241738]">
                          Ads Mensal de Publicação ({formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}/mês ·
                          Somente PIX {ADMIN_AD_PIX_KEY}):
                        </strong>{' '}
                        {awaitingAdCount > 0
                          ? `${awaitingAdCount} cartomante(s) aguardando aprovação ou renovação de pagamento.`
                          : 'Confira e aprove o PIX mensal de cada cartomante para ativar por 30 dias.'}
                      </span>
                    </div>
                  );
                })()}

                {adFeeFeedback && (
                  <p className="inline-flex items-center gap-2 text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2 w-full">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{adFeeFeedback}</span>
                  </p>
                )}

                {cartomantesList.length === 0 ? (
                  <p className="text-sm text-[#5C4D73]">Nenhuma cartomante cadastrada ainda.</p>
                ) : (
                  <div className="space-y-3">
                    {cartomantesList.map((c) => {
                      const payout = payoutsByCartomanteId[c.id];
                      const adFeeInfo = getCartomanteAdFeeInfo(c, nowMs);
                      const isAdBusy = adFeeActionId === c.id;

                      return (
                        <div
                          key={c.id}
                          className={`p-4 rounded-xl border space-y-3 ${
                            adFeeInfo.effectiveStatus === 'aguardando_aprovacao'
                              ? 'bg-[#FDF8EC] border-[#E8D5A7]'
                              : 'bg-[#FAF7F2] border-[#E3D9EE]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {c.photoURL ? (
                                <SafeImage
                                  src={c.photoURL}
                                  alt={c.name}
                                  className="w-12 h-12 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                                  fallbackNode={
                                    <div className="w-12 h-12 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                                      {c.initials}
                                    </div>
                                  }
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                                  {c.initials}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold text-[#241738] truncate">
                                    {c.name}
                                  </p>
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                      adFeeInfo.effectiveStatus === 'ativo'
                                        ? 'bg-[#EDF7F5] border-[#BDE4DC] text-[#1C7C74]'
                                        : adFeeInfo.effectiveStatus === 'aguardando_aprovacao'
                                          ? 'bg-[#F5F1FB] border-[#D8CCE8] text-[#6D3EC2]'
                                          : adFeeInfo.effectiveStatus === 'legado'
                                            ? 'bg-white border-[#D8CCE8] text-[#5C4D73]'
                                            : 'bg-[#FDF2F2] border-[#F5C6CB] text-[#9B2C2C]'
                                    }`}
                                  >
                                    {adFeeInfo.effectiveStatus === 'ativo'
                                      ? `Ads Ativo${adFeeInfo.paidUntilLabel ? ` até ${adFeeInfo.paidUntilLabel}` : ''}`
                                      : adFeeInfo.effectiveStatus === 'aguardando_aprovacao'
                                        ? 'PIX R$ 12,99 Informado · Aprovar'
                                        : adFeeInfo.effectiveStatus === 'legado'
                                          ? 'Legado · Renovar PIX R$ 12,99'
                                          : adFeeInfo.effectiveStatus === 'vencido'
                                            ? 'Ads Vencido (Oculto)'
                                            : 'Pendente PIX R$ 12,99 (Oculto)'}
                                  </span>
                                </div>
                                <p className="text-xs text-[#5C4D73] truncate">
                                  {c.specialty} · 1P {formatBRL(c.singleQuestionPrice)} · 3P{' '}
                                  {formatBRL(c.threeQuestionsPrice)} · Completo{' '}
                                  {formatBRL(c.fullReadingPrice)}
                                </p>
                                {c.adFeePaymentNote && (
                                  <p className="mt-1 text-[11px] text-[#6D3EC2] font-medium">
                                    Comprovante/Obs. PIX: {c.adFeePaymentNote}
                                  </p>
                                )}
                                {payout && payout.pixKey ? (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#1C7C74]">
                                    <span className="inline-flex items-center gap-1 font-mono">
                                      <QrCode className="w-3 h-3 shrink-0" />
                                      <span>
                                        PIX ({PIX_KEY_TYPE_LABELS[payout.pixKeyType] || payout.pixKeyType}):{' '}
                                        {payout.pixKey}
                                        {payout.pixBeneficiaryName ? ` · ${payout.pixBeneficiaryName}` : ''}
                                      </span>
                                    </span>
                                  </div>
                                ) : (
                                  <p className="mt-1.5 text-[11px] text-[#8C5F0B]">
                                    Sem chave PIX cadastrada — clique em Editar Tudo
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#ECE4F5]">
                          <button
                            type="button"
                            disabled={isAdBusy}
                            onClick={() => handleApproveCartomanteAdFee(c)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C7C74] text-white text-xs font-semibold hover:bg-[#16655E] transition-colors disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {isAdBusy
                                ? 'Salvando...'
                                : `Aprovar PIX ${formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} & Ativar (+30d)`}
                            </span>
                          </button>

                          {adFeeInfo.isActiveOnSite && (
                            <button
                              type="button"
                              disabled={isAdBusy}
                              onClick={() => handleExpireCartomanteAdFee(c)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F5C6CB] bg-white text-[#9B2C2C] text-xs font-medium hover:bg-[#FDF2F2] transition-colors disabled:opacity-60"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Pausar / Vencido</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={togglingPermId === c.id}
                            onClick={() => handleToggleCommunityPermission(c)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                              c.canPublishCommunity
                                ? 'bg-[#EBF5F3] border-[#BDE4DC] text-[#1C7C74] hover:bg-[#DCF0EC]'
                                : 'bg-white border-[#D8CCE8] text-[#5C4D73] hover:border-[#6D3EC2] hover:text-[#6D3EC2]'
                            } disabled:opacity-60`}
                          >
                            {c.canPublishCommunity ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" />
                                <span>Comunidade: Autorizada</span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5" />
                                <span>Comunidade: Bloqueada</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingGuide(c);
                              setEditorOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] ml-auto"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar Tudo (Foto e Valores)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCartomante(c)}
                            aria-label={`Remover ${c.name}`}
                            title="Remover perfil da cartomante"
                            className="p-1.5 rounded-lg border border-[#F5C6CB] bg-[#FDF2F2] text-[#9B2C2C] hover:bg-[#FADBD8]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3B: Pagamentos Exclusivos via PIX */}
        {activeTab === 'pagamentos' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white border border-[#BDE4DC] rounded-xl p-5">
                <div className="flex items-center justify-between text-[#1C7C74] mb-1">
                  <span className="text-xs font-medium">Receita PIX Aprovada</span>
                  <QrCode className="w-4 h-4" />
                </div>
                <p className="font-display text-3xl font-semibold text-[#1C7C74] font-mono tabular-nums">
                  {formatBRL(approvedRevenueBRL)}
                </p>
                <p className="text-[11px] text-[#5C4D73] mt-1">
                  Pagamentos confirmados via PIX
                </p>
              </div>

              <div className="bg-white border border-[#E8D5A7] rounded-xl p-5">
                <div className="flex items-center justify-between text-[#B07D16] mb-1">
                  <span className="text-xs font-medium">Pedidos PIX Pendentes</span>
                  <Clock className="w-4 h-4" />
                </div>
                <p className="font-display text-3xl font-semibold text-[#B07D16] font-mono tabular-nums">
                  {pendingOrdersCount}
                </p>
                <p className="text-[11px] text-[#5C4D73] mt-1">
                  Aguardando baixa do PIX
                </p>
              </div>

              <div className="bg-white border border-[#E3D9EE] rounded-xl p-5">
                <div className="flex items-center justify-between text-[#6D3EC2] mb-1">
                  <span className="text-xs font-medium">Total de Pedidos PIX</span>
                  <DollarSign className="w-4 h-4" />
                </div>
                <p className="font-display text-3xl font-semibold text-[#241738] font-mono tabular-nums">
                  {paymentOrders.length}
                </p>
                <p className="text-[11px] text-[#5C4D73] mt-1">Últimos 50 registros</p>
              </div>
            </div>

            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Gestão de Pagamentos PIX ({filteredPaymentOrders.length})
                  </h2>
                  <p className="text-xs text-[#5C4D73] mt-1">
                    Aprove pedidos PIX pendentes para liberar o acesso dos clientes às salas cronometradas.
                  </p>
                </div>

                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE] self-start">
                  {(
                    [
                      { id: 'todos', label: 'Todos' },
                      { id: 'aguardando_pagamento', label: 'Pendentes' },
                      { id: 'pago', label: 'Aprovados' },
                      { id: 'cancelado', label: 'Cancelados' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setOrderStatusFilter(st.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                        orderStatusFilter === st.id
                          ? 'bg-white text-[#241738] shadow-sm'
                          : 'text-[#5C4D73] hover:text-[#241738]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {orderFeedback && (
                <p className="inline-flex items-center gap-2 text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{orderFeedback}</span>
                </p>
              )}

              {filteredPaymentOrders.length === 0 ? (
                <p className="text-sm text-[#5C4D73]">
                  Nenhum pedido PIX registrado neste filtro ainda.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E3D9EE] text-xs font-medium text-[#5C4D73]">
                        <th className="py-3 pr-4">Cliente</th>
                        <th className="py-3 pr-4">Descrição</th>
                        <th className="py-3 pr-4">Pagamento</th>
                        <th className="py-3 pr-4">Valor</th>
                        <th className="py-3 pr-4">Status</th>
                        <th className="py-3 pr-4">Data</th>
                        <th className="py-3 pr-4">Ações ADM</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EAF7] text-xs">
                      {filteredPaymentOrders.map((order) => {
                        const createdDate =
                          typeof order.createdAt === 'number'
                            ? new Date(order.createdAt).toLocaleString('pt-BR', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : formatDateTime(order.createdAt);
                        const isBusy = orderActionId === order.id;

                        return (
                          <tr key={order.id} className="hover:bg-[#FAF7FD]">
                            <td className="py-3 pr-4 whitespace-nowrap">
                              <p className="font-medium text-[#241738]">{order.userName}</p>
                              <p className="text-[11px] text-[#5C4D73] font-mono">
                                {order.userEmail}
                              </p>
                            </td>
                            <td className="py-3 pr-4">
                              <p className="font-medium text-[#241738]">{order.description}</p>
                              <p className="text-[11px] text-[#5C4D73]">
                                {order.kind === 'pacote_minutos'
                                  ? `Pacote (${order.minutesGranted} min) · ${order.cartomanteName || 'Cartomante'}`
                                  : `Consulta · ${order.cartomanteName || 'Cartomante'}`}
                              </p>
                            </td>
                            <td className="py-3 pr-4">
                              <p className="font-medium text-[#241738] whitespace-nowrap">
                                {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                              </p>
                              {(order.recipientPixKey || order.recipientName) && (
                                <p className="text-[11px] text-[#1C7C74] mt-0.5 max-w-[260px] break-words">
                                  {order.recipientPixKey
                                    ? `PIX: ${order.recipientPixKey}`
                                    : order.recipientName
                                      ? `Titular: ${order.recipientName}`
                                      : ''}
                                </p>
                              )}
                            </td>
                            <td className="py-3 pr-4 font-mono tabular-nums font-semibold text-[#241738] whitespace-nowrap">
                              {formatBRL(order.amountBRL)}
                            </td>
                            <td className="py-3 pr-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                                  order.status === 'pago'
                                    ? 'bg-[#EDF7F5] text-[#1C7C74] border-[#BDE4DC]'
                                    : order.status === 'aguardando_pagamento'
                                      ? 'bg-[#FDF8EC] text-[#8C5F0B] border-[#E8D5A7]'
                                      : 'bg-[#FDF2F2] text-[#9B2C2C] border-[#F5C6CB]'
                                }`}
                              >
                                {PAYMENT_STATUS_LABELS[order.status]}
                              </span>
                            </td>
                            <td className="py-3 pr-4 font-mono tabular-nums text-[#5C4D73] whitespace-nowrap">
                              {createdDate}
                            </td>
                            <td className="py-3 pr-4 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                {order.status !== 'pago' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleApprovePaymentOrder(order)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1C7C74] text-white text-[11px] font-medium hover:bg-[#16645D] disabled:opacity-60"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Aprovar PIX</span>
                                  </button>
                                )}
                                {order.status === 'aguardando_pagamento' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleCancelPaymentOrder(order)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#F5C6CB] bg-[#FDF2F2] text-[#9B2C2C] text-[11px] font-medium hover:bg-[#FADBD8] disabled:opacity-60"
                                  >
                                    <XCircle className="w-3 h-3" />
                                    <span>Cancelar</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: Community, User Profile Posts & Soulmate Moderation */}
        {activeTab === 'moderacao' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Community Moderation */}
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-2xl font-semibold text-[#241738]">
                Comunidade ({communityPosts.length})
              </h2>
              {communityPosts.length === 0 ? (
                <p className="text-sm text-[#5C4D73]">Nenhuma publicação na comunidade.</p>
              ) : (
                <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                  {communityPosts.map((p) => (
                    <div
                      key={p.id}
                      className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E3D9EE] flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#241738]">
                          {p.authorName} · <span className="text-[#6D3EC2]">{p.category}</span>
                          {p.mediaType ? ` · [${p.mediaType === 'video' ? 'Vídeo' : 'Foto'}]` : ''}
                        </p>
                        <p className="text-xs text-[#5C4D73] mt-1 line-clamp-2">{p.content}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeletePost(p.id)}
                        aria-label="Excluir publicação"
                        className="p-1.5 text-[#8E7FA5] hover:text-[#9B2C2C] shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Personal Profile Posts Moderation */}
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-2xl font-semibold text-[#241738]">
                Publicações de Perfis ({profilePosts.length})
              </h2>
              {profilePosts.length === 0 ? (
                <p className="text-sm text-[#5C4D73]">
                  Nenhuma publicação nos perfis dos usuários ainda.
                </p>
              ) : (
                <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                  {profilePosts.map((pp) => (
                    <div
                      key={pp.id}
                      className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E3D9EE] flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#241738]">
                          {pp.authorName}
                          {pp.authorSign ? (
                            <span className="text-[#B07D16] font-normal"> · {pp.authorSign}</span>
                          ) : null}
                          {pp.mediaType
                            ? ` · [${pp.mediaType === 'video' ? 'Vídeo' : 'Foto'}]`
                            : ''}
                        </p>
                        <p className="text-xs text-[#5C4D73] mt-1 line-clamp-2">{pp.content}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteProfilePost(pp.id)}
                        aria-label="Excluir publicação de perfil"
                        className="p-1.5 text-[#8E7FA5] hover:text-[#9B2C2C] shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Soulmate Profiles & Matches Moderation */}
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-5">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#241738] mb-3">
                  Alma Gêmea ({soulmateProfiles.length} perfis · {soulmateMatches.length} matches)
                </h2>

                {soulmateMatches.length > 0 && (
                  <div className="space-y-2 mb-4">
                    <p className="text-xs font-semibold text-[#6D3EC2]">Matches Formados</p>
                    {soulmateMatches.map((m) => (
                      <div
                        key={m.id}
                        className="p-3 rounded-xl bg-[#FAF7FD] border border-[#E3D9EE] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#241738] truncate">
                            {m.user1Name} ♥ {m.user2Name} · {m.compatibilityScore}%
                          </p>
                          <p className="text-[11px] text-[#5C4D73] truncate">
                            {m.lastMessageText || 'Sem mensagens ainda'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSoulmateMatch(m.id)}
                          aria-label="Remover match"
                          className="p-1 text-[#8E7FA5] hover:text-[#9B2C2C] shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-xs font-semibold text-[#241738] mb-2">Perfis Cadastrados</p>
                {soulmateProfiles.length === 0 ? (
                  <p className="text-sm text-[#5C4D73]">Nenhum perfil Alma Gêmea criado ainda.</p>
                ) : (
                  <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                    {soulmateProfiles.map((sp) => (
                      <div
                        key={sp.id}
                        className="p-3 rounded-xl bg-[#FAF7F2] border border-[#E3D9EE] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#241738] truncate">
                            {sp.displayName} · {sp.sign} ({sp.intention})
                          </p>
                          <p className="text-[11px] text-[#5C4D73] truncate">
                            {sp.cityOrRegion} · {sp.isActive ? 'Ativo no Match' : 'Pausado'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSoulmateProfile(sp.id)}
                          aria-label="Remover perfil alma gêmea"
                          className="p-1 text-[#8E7FA5] hover:text-[#9B2C2C] shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {/* TAB 5: Broadcast Notifications to All Users */}
        {activeTab === 'notificacoes' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Compose Broadcast Form */}
            <form
              onSubmit={handleSendBroadcast}
              className="lg:col-span-6 bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4"
            >
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#B07D16] mb-1">
                  <Megaphone className="w-3.5 h-3.5 text-[#6D3EC2]" />
                  <span>Comunicado em Tempo Real</span>
                </div>
                <h2 className="font-display text-2xl font-semibold text-[#241738]">
                  Enviar Notificação para Todos os Usuários
                </h2>
                <p className="text-xs text-[#5C4D73] mt-1">
                  Quem estiver online recebe o aviso instantaneamente com alerta sonoro, e quem
                  entrar depois vê o comunicado na barra de notificações.
                </p>
              </div>

              <div>
                <label
                  htmlFor="broadcast-title"
                  className="block text-xs font-medium text-[#241738] mb-1.5"
                >
                  Título da Notificação
                </label>
                <input
                  id="broadcast-title"
                  type="text"
                  maxLength={100}
                  value={broadcastTitle}
                  onChange={(e) => setBroadcastTitle(e.target.value)}
                  placeholder="Ex.: Promoção Especial de Tarot Hoje às 20h"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="broadcast-message"
                    className="block text-xs font-medium text-[#241738]"
                  >
                    Mensagem para Todos os Usuários
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-[#7D6E96]">
                    {broadcastMessage.length}/500
                  </span>
                </div>
                <textarea
                  id="broadcast-message"
                  rows={4}
                  maxLength={500}
                  value={broadcastMessage}
                  onChange={(e) => setBroadcastMessage(e.target.value)}
                  placeholder="Escreva o aviso, orientação espiritual, novidade na Rádio ou promoção..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2] resize-y"
                />
              </div>

              <div>
                <label
                  htmlFor="broadcast-section"
                  className="block text-xs font-medium text-[#241738] mb-1.5"
                >
                  Atalho para Seção do Site (opcional)
                </label>
                <select
                  id="broadcast-section"
                  value={broadcastSection}
                  onChange={(e) => setBroadcastSection(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                >
                  {BROADCAST_SECTION_OPTIONS.map((opt) => (
                    <option key={opt.value || 'none'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {broadcastError && (
                <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
                  {broadcastError}
                </p>
              )}
              {broadcastFeedback && (
                <p className="inline-flex items-center gap-2 text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{broadcastFeedback}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={sendingBroadcast}
                className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                <span>
                  {sendingBroadcast ? 'Enviando Notificação...' : 'Enviar Notificação para Todos'}
                </span>
              </button>
            </form>

            {/* Sent Broadcast History */}
            <div className="lg:col-span-6 bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#B07D16]" />
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Notificações Enviadas ({broadcasts.length})
                  </h2>
                </div>
              </div>

              {broadcasts.length === 0 ? (
                <p className="text-sm text-[#5C4D73]">
                  Nenhuma notificação geral enviada ainda. Use o formulário ao lado para enviar um
                  comunicado a todos os usuários.
                </p>
              ) : (
                <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                  {broadcasts.map((item) => {
                    const sectionLabel = item.targetSection
                      ? BROADCAST_SECTION_OPTIONS.find((o) => o.value === item.targetSection)?.label
                      : null;

                    return (
                      <div
                        key={item.id}
                        className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E3D9EE] flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[#241738]">{item.title}</p>
                            <span className="text-[11px] font-mono tabular-nums text-[#7D6E96]">
                              {formatDateTime(item.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs text-[#5C4D73] leading-relaxed whitespace-pre-line">
                            {item.message}
                          </p>
                          <p className="text-[11px] text-[#7D6E96]">
                            Enviado por {item.senderName}
                            {sectionLabel ? ` · Atalho: ${sectionLabel}` : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={deletingBroadcastId === item.id}
                          onClick={() => handleDeleteBroadcast(item.id)}
                          aria-label="Excluir notificação enviada"
                          title="Remover aviso do portal"
                          className="p-1.5 rounded-lg text-[#8E7FA5] hover:text-[#9B2C2C] hover:bg-[#FDF2F2] disabled:opacity-50 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 6: Private Staff Chat (Admin & Accredited Cartomantes Only) */}
        {activeTab === 'staff_chat' && (
          <StaffChatPanel
            user={user}
            isAdmin={isAdmin}
            myCartomante={myCartomante}
            staffAccessReady={isAdmin || staffAccessReady}
            userName={userName || user.displayName || 'Administrador'}
            userPhoto={userPhoto || user.photoURL || ''}
            cartomantesCount={cartomantesList.length}
            soundEnabled={soundEnabled}
            onMessagesRead={onStaffChatRead}
          />
        )}

        {actionError && (
          <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-4 py-2.5">
            {actionError}
          </p>
        )}
      </div>

      {/* Admin-Only Full Cartomante Editor Modal */}
      {isAdmin && editorOpen && (
        <CartomanteAdminEditorModal
          user={user}
          isAdmin={isAdmin}
          guide={editingGuide}
          defaultSinglePrice={globalPricing.singleQuestionPrice}
          defaultThreePrice={globalPricing.threeQuestionsPrice}
          onClose={() => setEditorOpen(false)}
        />
      )}

      {/* Admin-Only Site Branding & Hero Photo Modal */}
      {isAdmin && brandingModalOpen && (
        <SiteBrandingModal
          user={user}
          isAdmin={isAdmin}
          branding={siteBranding}
          onClose={() => setBrandingModalOpen(false)}
        />
      )}

      {/* Admin-Only Edit Any User Photo & Profile Modal */}
      {isAdmin && editingMember && (
        <UserProfileModal
          user={user}
          targetUid={editingMember.uid}
          targetEmail={editingMember.email}
          currentName={editingMember.displayName}
          currentPhoto={editingMember.photoURL || ''}
          currentBio={editingMember.bio || ''}
          currentSign={editingMember.sign || ''}
          roleLabel="Edição Administrativa"
          onClose={() => setEditingMember(null)}
          onSaved={(next) => {
            if (editingMember.uid === user.uid) {
              onOwnProfileUpdated?.(next);
            }
          }}
        />
      )}
    </section>
  );
};
