import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  onIdTokenChanged,
  sendEmailVerification,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowUp,
  Bell,
  Camera,
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Heart,
  Image as ImageIcon,
  LogOut,
  Maximize2,
  Menu,
  MessageSquare,
  Moon,
  QrCode,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  auth,
  db,
  FIRESTORE_CONSOLE_UPGRADE_URL,
  googleProvider,
  isFirestoreQuotaExceeded,
  logFirestoreError,
  OperationType,
  subscribeFirestoreQuota,
} from './firebase';
import {
  ADMIN_AD_FEE_MONTHLY_BRL,
  ADMIN_AD_PIX_KEY,
  CARTOMANTE_SPECIALTIES,
  CartomanteFeedbackRecord,
  CartomanteProfile,
  ConsultationChannel,
  ConsultationRecord,
  DEFAULT_BRAND_LOGO_IMAGE,
  DEFAULT_SITE_GALLERY_IMAGES,
  getCartomanteAdFeeInfo,
  getCurrentMoonPhase,
  getCurrentOracleSeason,
  HERO_SANCTUARY_IMAGE,
  HOW_IT_WORKS_SANCTUARY_IMAGE,
  INTERFAITH_SANCTUARY_PATHS,
  matchesCartomanteQuery,
  PaymentOrder,
  RADIO_SANCTUARY_IMAGE,
  SiteBrandingSettings,
  SiteGalleryImage,
  SitePricingSettings,
  STANDARD_PRICE_1_QUESTION,
  STANDARD_PRICE_3_QUESTIONS,
  ZodiacSign,
} from './data/mysticData';
import { formatBRL } from './utils/imageResize';
import { readLocalCache, writeLocalCache } from './utils/localCache';
import { CartomantesDirectory, SpecialtyFilter } from './components/CartomantesDirectory';
import { AstroCheckoutModal, PendingConsultationCheckout } from './components/AstroCheckoutModal';
import { CommunitySection } from './components/CommunitySection';
import { SoulmateMatchSection } from './components/SoulmateMatchSection';
import { AccessDatabaseSection } from './components/AccessDatabaseSection';
import { WorkWithUsSection } from './components/WorkWithUsSection';
import { AdminControlPage } from './components/AdminControlPage';
import { AdminOnlineUsersPanel } from './components/AdminOnlineUsersPanel';
import { SiteBrandingModal } from './components/SiteBrandingModal';
import { AuthModal, AuthRole } from './components/AuthModal';
import { UserProfileModal } from './components/UserProfileModal';
import {
  MemberProfileViewData,
  MemberProfileViewModal,
} from './components/MemberProfileViewModal';
import { ActiveConsultationSession, LiveSessionModal } from './components/LiveSessionModal';
import {
  AdminBroadcastRecord,
  AdminBroadcastToast,
  MessageToast,
  NotificationCenter,
} from './components/NotificationCenter';
import { CURATED_RADIO_STATIONS, normalizeRadioTradition, RadioStation } from './data/radioStations';
import { SacredRadioSection } from './components/SacredRadioSection';
import { SacredRadioMiniPlayer } from './components/SacredRadioMiniPlayer';
import { CartomanteFeedbackSection } from './components/CartomanteFeedbackSection';
import { FooterDisclosureModal, FooterDisclosureTab } from './components/FooterDisclosureModal';
import { StaffChatModal } from './components/StaffChatPanel';
import { CartomantePayoutModal } from './components/CartomantePayoutModal';
import { CartomanteControlPage } from './components/CartomanteControlPage';
import { CelestialCursorAndStars } from './components/CelestialCursorAndStars';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallControls';
import { SupportChatWidget } from './components/SupportChatWidget';
import { SafeImage } from './components/SafeImage';
import { NatureAmbienceMode, sacredRadioAudio } from './utils/sacredRadioAudio';
import {
  getBrowserNotificationPermission,
  playNotificationChime,
  requestBrowserNotificationPermission,
  triggerBrowserNotification,
} from './utils/notificationSound';
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_MIN_FORCE_GAP_MS,
  isPresenceTrulyOnline,
  sendKeepaliveOfflineExit,
} from './utils/presenceUtils';

const SESSION_LOG_KEY = 'cartomantes24h_active_log_id';
const SESSION_UID_KEY = 'cartomantes24h_active_uid';
const RADIO_FAVORITES_KEY = 'cartomantes24h_radio_favorites';
const READ_BROADCASTS_KEY = 'cartomantes24h_read_broadcasts';
const STAFF_CHAT_LAST_READ_PREFIX = 'cartomantes24h_staff_chat_last_read_';

type PortalExperienceTab =
  | 'comunidade'
  | 'radio'
  | 'alma-gemea'
  | 'presenca'
  | 'trabalhe-conosco';

const PORTAL_TAB_HASH_MAP: Record<string, PortalExperienceTab> = {
  '#comunidade': 'comunidade',
  '#radio': 'radio',
  '#alma-gemea': 'alma-gemea',
  '#presenca': 'presenca',
  '#trabalhe-conosco': 'trabalhe-conosco',
};

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Navegador Web';
  const ua = navigator.userAgent || '';
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(ua);
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua)
      ? 'Chrome'
      : /Firefox/i.test(ua)
        ? 'Firefox'
        : /Safari/i.test(ua)
          ? 'Safari'
          : 'Web';
  return `${isMobile ? 'Celular' : 'Desktop'} · ${browser}`.slice(0, 120);
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | null>(null);
  const [authModalRole, setAuthModalRole] = useState<AuthRole>('consulente');
  const [openProfileAfterAuth, setOpenProfileAfterAuth] = useState(false);
  const roleValidationInProgressRef = useRef(false);
  const openAuthModal = useCallback(
    (
      mode: 'login' | 'register',
      role: AuthRole = 'consulente',
      options?: { openProfileAfterLogin?: boolean }
    ) => {
      setAuthModalRole(role);
      setAuthModalMode(role === 'consulente' ? mode : 'login');
      setOpenProfileAfterAuth(Boolean(options?.openProfileAfterLogin && role === 'consulente'));
    },
    []
  );
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [activeLogId, setActiveLogId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? sessionStorage.getItem(SESSION_LOG_KEY) : null
  );

  // User custom profile state (photo, name, bio, sign)
  const [profileName, setProfileName] = useState('');
  const [profilePhoto, setProfilePhoto] = useState('');
  const [profileBio, setProfileBio] = useState('');
  const [profileSign, setProfileSign] = useState<ZodiacSign | ''>('');
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [brandingModalOpen, setBrandingModalOpen] = useState(false);
  const [galleryLightboxItem, setGalleryLightboxItem] = useState<SiteGalleryImage | null>(null);
  const [disclosureModalTab, setDisclosureModalTab] = useState<FooterDisclosureTab | null>(null);
  const [siteBranding, setSiteBranding] = useState<SiteBrandingSettings>({});
  const [sitePricing, setSitePricing] = useState<SitePricingSettings>({
    singleQuestionPrice: STANDARD_PRICE_1_QUESTION,
    threeQuestionsPrice: STANDARD_PRICE_3_QUESTIONS,
  });
  const [adminEditTarget, setAdminEditTarget] = useState<MemberProfileViewData | null>(null);
  const [viewedMember, setViewedMember] = useState<MemberProfileViewData | null>(null);
  const [cartomantesList, setCartomantesList] = useState<CartomanteProfile[]>([]);
  const [cartomanteSearchQuery, setCartomanteSearchQuery] = useState('');
  const [cartomanteFeedbacks, setCartomanteFeedbacks] = useState<CartomanteFeedbackRecord[]>(() =>
    readLocalCache<CartomanteFeedbackRecord[]>('feedbacks', [])
  );
  const [feedbackPreselect, setFeedbackPreselect] = useState<{
    guideId: string | null;
    channel: ConsultationChannel | null;
    consultationId: string | null;
  }>({ guideId: null, channel: null, consultationId: null });

  // Firestore Quota Guard Banner + PIX Payment Orders & Checkout State
  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(() => isFirestoreQuotaExceeded());
  const [quotaBannerDismissed, setQuotaBannerDismissed] = useState(false);
  const [paymentOrders, setPaymentOrders] = useState<PaymentOrder[]>([]);
  const [receivedPaymentOrders, setReceivedPaymentOrders] = useState<PaymentOrder[]>([]);
  const [checkoutState, setCheckoutState] = useState<{
    pendingConsultation: PendingConsultationCheckout;
  } | null>(null);
  const [checkoutSuccessBanner, setCheckoutSuccessBanner] = useState<{
    message: string;
    whatsappUrl?: string;
  } | null>(null);

  // Real-time consultations & message notification state
  const [clientConsultations, setClientConsultations] = useState<ConsultationRecord[]>([]);
  const [receivedConsultations, setReceivedConsultations] = useState<ConsultationRecord[]>([]);
  const [consultationsReady, setConsultationsReady] = useState(false);
  const [liveSession, setLiveSession] = useState<{
    session: ActiveConsultationSession;
    mode: 'chat' | 'audio' | 'video';
  } | null>(null);
  const [toasts, setToasts] = useState<MessageToast[]>([]);
  const [adminBroadcasts, setAdminBroadcasts] = useState<AdminBroadcastRecord[]>(() =>
    readLocalCache<AdminBroadcastRecord[]>('broadcasts', [])
  );
  const [broadcastToasts, setBroadcastToasts] = useState<AdminBroadcastToast[]>([]);
  const [readBroadcastIds, setReadBroadcastIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(READ_BROADCASTS_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [browserPermission, setBrowserPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserNotificationPermission());
  const [adminSeenAt, setAdminSeenAt] = useState<Record<string, number>>({});
  const [hasAdminGrant, setHasAdminGrant] = useState(false);
  const [activeView, setActiveView] = useState<'site' | 'admin' | 'cartomante'>('site');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });
  const [savingTheme, setSavingTheme] = useState(false);
  const [copiedUserId, setCopiedUserId] = useState(false);
  const [staffChatOpen, setStaffChatOpen] = useState(false);
  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [staffAccessReady, setStaffAccessReady] = useState(false);
  const [unreadStaffChatCount, setUnreadStaffChatCount] = useState(0);
  const [activePortalTab, setActivePortalTab] = useState<PortalExperienceTab>('comunidade');
  const [heroSpecialtyRequest, setHeroSpecialtyRequest] = useState<{
    specialty: SpecialtyFilter;
    nonce: number;
  } | null>(null);
  const [supportGuideSelection, setSupportGuideSelection] = useState<{
    guideId: string;
    nonce: number;
  } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  const currentMoonPhase = useMemo(() => getCurrentMoonPhase(), []);
  const currentOracleSeason = useMemo(() => getCurrentOracleSeason(), []);

  const handleCopyUserId = useCallback(async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUserId(true);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = user.uid;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setCopiedUserId(true);
      } catch {
        // ignore clipboard failure
      }
    }
    window.setTimeout(() => setCopiedUserId(false), 2200);
  }, [user]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDarkMode);
    try {
      localStorage.setItem('cartomantes_theme', isDarkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors in restricted contexts
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDarkMode ? '#0D0817' : '#6D3EC2');
    }
  }, [isDarkMode]);

  // Sacred Radio 24h State (persists across section browsing and admin panel)
  const [customRadioStations, setCustomRadioStations] = useState<RadioStation[]>([]);
  const [selectedStationId, setSelectedStationId] = useState<string>(CURATED_RADIO_STATIONS[0].id);
  const [isRadioPlaying, setIsRadioPlaying] = useState(false);
  const [hasStartedRadio, setHasStartedRadio] = useState(false);
  const [radioVolume, setRadioVolume] = useState(0.65);
  const [radioMuted, setRadioMuted] = useState(false);
  const [radioAmbience, setRadioAmbience] = useState<NatureAmbienceMode>('off');
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState<number | null>(null);
  const [radioStreamStatus, setRadioStreamStatus] = useState<string | null>(null);
  const [spectrumBars, setSpectrumBars] = useState<number[]>(() =>
    Array.from({ length: 18 }, () => 0.16)
  );
  const [isSpeakingMantra, setIsSpeakingMantra] = useState(false);
  const [radioSpeechNotice, setRadioSpeechNotice] = useState<string | null>(null);
  const [isRadioShuffled, setIsRadioShuffled] = useState(false);
  const [favoriteRadioIds, setFavoriteRadioIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(RADIO_FAVORITES_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const radioStations = useMemo(
    () => [...customRadioStations, ...CURATED_RADIO_STATIONS],
    [customRadioStations]
  );

  const currentRadioStation = useMemo(
    () => radioStations.find((s) => s.id === selectedStationId) || CURATED_RADIO_STATIONS[0],
    [radioStations, selectedStationId]
  );

  // Listen to admin-configured site profile, hero, section covers, radio & gallery photos
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'siteSettings', 'branding'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const parsedGallery: SiteGalleryImage[] = Array.isArray(data.galleryImages)
            ? data.galleryImages
                .filter(
                  (item): item is Record<string, unknown> =>
                    Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).url === 'string')
                )
                .slice(0, 12)
                .map((item, idx) => ({
                  id:
                    typeof item.id === 'string' && item.id.trim()
                      ? item.id.slice(0, 60)
                      : `gal_${idx}`,
                  url: String(item.url),
                  ...(typeof item.caption === 'string' && item.caption.trim()
                    ? { caption: item.caption.trim().slice(0, 120) }
                    : {}),
                }))
            : [];

          setSiteBranding({
            heroImageUrl: data.heroImageUrl ? String(data.heroImageUrl) : undefined,
            brandPhotoUrl: data.brandPhotoUrl ? String(data.brandPhotoUrl) : undefined,
            radioImageUrl: data.radioImageUrl ? String(data.radioImageUrl) : undefined,
            communityImageUrl: data.communityImageUrl ? String(data.communityImageUrl) : undefined,
            howItWorksImageUrl: data.howItWorksImageUrl ? String(data.howItWorksImageUrl) : undefined,
            soulmateImageUrl: data.soulmateImageUrl ? String(data.soulmateImageUrl) : undefined,
            ...(parsedGallery.length > 0 ? { galleryImages: parsedGallery } : {}),
          });
        } else {
          setSiteBranding({});
        }
      },
      () => {}
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!galleryLightboxItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGalleryLightboxItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [galleryLightboxItem]);

  // Listen to admin-configured global objective question pricing
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'siteSettings', 'pricing'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const s = Number(data.singleQuestionPrice ?? STANDARD_PRICE_1_QUESTION);
          const t = Number(data.threeQuestionsPrice ?? STANDARD_PRICE_3_QUESTIONS);
          setSitePricing({
            singleQuestionPrice: Number.isFinite(s) && s > 0 ? s : STANDARD_PRICE_1_QUESTION,
            threeQuestionsPrice: Number.isFinite(t) && t > 0 ? t : STANDARD_PRICE_3_QUESTIONS,
          });
        }
      },
      () => {}
    );
    return () => unsub();
  }, []);

  // Listen to admin-controlled sitewide light/dark theme
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'siteSettings', 'theme'),
      (snap) => {
        if (snap.exists()) {
          const mode = snap.data().mode;
          if (mode === 'dark' || mode === 'light') {
            setIsDarkMode(mode === 'dark');
          }
        }
      },
      () => {}
    );
    return () => unsub();
  }, []);

  // Track window scroll to reveal subtle back-to-top button
  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 700);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Subscribe to global Firestore daily quota flag
  useEffect(() => {
    return subscribeFirestoreQuota((exceeded) => {
      setQuotaExceeded(exceeded);
      if (exceeded) setQuotaBannerDismissed(false);
    });
  }, []);

  // Listen to real client feedbacks on cartomante consultations (bounded + cached)
  useEffect(() => {
    const q = query(
      collection(db, 'cartomanteFeedbacks'),
      where('visibility', '==', 'public'),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: CartomanteFeedbackRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CartomanteFeedbackRecord, 'id'>),
        }));
        items.sort(
          (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setCartomanteFeedbacks(items);
        writeLocalCache('feedbacks', items);
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, 'cartomanteFeedbacks');
      }
    );
    return () => unsub();
  }, []);

  // Listen to Admin-published custom Sacred Radio stations
  useEffect(() => {
    const q = query(collection(db, 'radioStations'), where('visibility', '==', 'public'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: RadioStation[] = snap.docs.map((d) => {
          const data = d.data();
          const baseHz = typeof data.baseHz === 'number' ? data.baseHz : 108;
          return {
            id: d.id,
            name: String(data.name || 'Canal Sagrado'),
            tradition: normalizeRadioTradition(data.tradition),
            traditionDetail: String(data.traditionDetail || 'Tradição Espiritual'),
            subtitle: String(data.subtitle || ''),
            frequencyLabel: String(data.frequencyLabel || `${Math.round(baseHz)} Hz`),
            baseHz,
            chordRatios: [1, 1.25, 1.5, 2],
            pulseIntervalMs: 3800,
            soundProfile: (data.soundProfile || 'mantra') as RadioStation['soundProfile'],
            mantraTitle: String(data.mantraTitle || 'Oração do Canal'),
            mantraOriginal: data.mantraOriginal ? String(data.mantraOriginal) : undefined,
            mantraText: String(data.mantraText || ''),
            mantraMeaning: String(data.mantraMeaning || ''),
            streamUrl: data.streamUrl ? String(data.streamUrl) : undefined,
            imageUrl: data.imageUrl ? String(data.imageUrl) : undefined,
            isCustom: true,
            createdByEmail: data.createdByEmail ? String(data.createdByEmail) : undefined,
          };
        });
        setCustomRadioStations(list);
      },
      () => {}
    );
    return () => unsub();
  }, []);

  // Recover gracefully if a currently selected custom station is deleted
  useEffect(() => {
    if (!radioStations.some((s) => s.id === selectedStationId)) {
      const fallback = CURATED_RADIO_STATIONS[0];
      setSelectedStationId(fallback.id);
      if (isRadioPlaying) {
        void sacredRadioAudio.playStation(fallback);
      }
    }
  }, [radioStations, selectedStationId, isRadioPlaying]);

  useEffect(() => {
    sacredRadioAudio.setStreamStatusListener(setRadioStreamStatus);
    return () => {
      sacredRadioAudio.pause();
    };
  }, []);

  // Real-time Web Audio spectrum sampler while radio plays
  useEffect(() => {
    if (!isRadioPlaying) {
      setSpectrumBars(Array.from({ length: 18 }, () => 0.16));
      return;
    }
    const timer = window.setInterval(() => {
      setSpectrumBars(sacredRadioAudio.getSpectrumBars(18));
    }, 110);
    return () => window.clearInterval(timer);
  }, [isRadioPlaying]);

  // Sleep timer countdown
  useEffect(() => {
    if (!isRadioPlaying || sleepSecondsLeft === null) return;
    if (sleepSecondsLeft <= 0) {
      sacredRadioAudio.pause();
      setIsRadioPlaying(false);
      setIsSpeakingMantra(false);
      setSleepMinutes(null);
      setSleepSecondsLeft(null);
      return;
    }
    const timer = window.setInterval(() => {
      setSleepSecondsLeft((prev) => {
        if (prev === null) return null;
        return Math.max(0, prev - 1);
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRadioPlaying, sleepSecondsLeft]);

  const handleSelectRadioStation = useCallback((station: RadioStation, autoPlay = true) => {
    setSelectedStationId(station.id);
    setIsSpeakingMantra(false);
    setRadioSpeechNotice(null);
    if (autoPlay) {
      setHasStartedRadio(true);
      setIsRadioPlaying(true);
      void sacredRadioAudio.playStation(station);
    }
  }, []);

  const handleToggleRadioPlay = useCallback(() => {
    if (isRadioPlaying) {
      sacredRadioAudio.pause();
      setIsRadioPlaying(false);
      setIsSpeakingMantra(false);
    } else {
      setHasStartedRadio(true);
      setIsRadioPlaying(true);
      void sacredRadioAudio.playStation(currentRadioStation);
    }
  }, [isRadioPlaying, currentRadioStation]);

  const pickShuffledStation = useCallback((): RadioStation => {
    if (radioStations.length <= 1) return currentRadioStation;
    const pool = radioStations.filter((s) => s.id !== currentRadioStation.id);
    return pool[Math.floor(Math.random() * pool.length)] || radioStations[0];
  }, [radioStations, currentRadioStation]);

  const handlePrevRadioStation = useCallback(() => {
    if (isRadioShuffled) {
      handleSelectRadioStation(pickShuffledStation(), true);
      return;
    }
    const idx = radioStations.findIndex((s) => s.id === currentRadioStation.id);
    const prevIdx = idx <= 0 ? radioStations.length - 1 : idx - 1;
    handleSelectRadioStation(radioStations[prevIdx], true);
  }, [isRadioShuffled, pickShuffledStation, radioStations, currentRadioStation.id, handleSelectRadioStation]);

  const handleNextRadioStation = useCallback(() => {
    if (isRadioShuffled) {
      handleSelectRadioStation(pickShuffledStation(), true);
      return;
    }
    const idx = radioStations.findIndex((s) => s.id === currentRadioStation.id);
    const nextIdx = idx < 0 || idx >= radioStations.length - 1 ? 0 : idx + 1;
    handleSelectRadioStation(radioStations[nextIdx], true);
  }, [isRadioShuffled, pickShuffledStation, radioStations, currentRadioStation.id, handleSelectRadioStation]);

  const handleToggleRadioShuffle = useCallback(() => {
    setIsRadioShuffled((prev) => !prev);
  }, []);

  const handleChangeRadioVolume = useCallback((vol: number) => {
    setRadioVolume(vol);
    if (vol > 0 && radioMuted) {
      setRadioMuted(false);
      sacredRadioAudio.setMuted(false);
    }
    sacredRadioAudio.setVolume(vol);
  }, [radioMuted]);

  const handleToggleRadioMute = useCallback(() => {
    setRadioMuted((prev) => {
      const next = !prev;
      sacredRadioAudio.setMuted(next);
      return next;
    });
  }, []);

  const handleChangeRadioAmbience = useCallback((mode: NatureAmbienceMode) => {
    setRadioAmbience(mode);
    sacredRadioAudio.setNatureAmbience(mode);
  }, []);

  const handleSetSleepTimer = useCallback((mins: number | null) => {
    setSleepMinutes(mins);
    setSleepSecondsLeft(mins === null ? null : mins * 60);
  }, []);

  const handleToggleFavoriteRadio = useCallback((stationId: string) => {
    setFavoriteRadioIds((prev) => {
      const next = prev.includes(stationId)
        ? prev.filter((id) => id !== stationId)
        : [...prev, stationId];
      try {
        localStorage.setItem(RADIO_FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }, []);

  const handleToggleSpeakMantra = useCallback(() => {
    const res = sacredRadioAudio.toggleSpeechRecitation(
      `${currentRadioStation.mantraTitle}. ${currentRadioStation.mantraText}`,
      () => setIsSpeakingMantra(false)
    );
    setIsSpeakingMantra(res.started);
    setRadioSpeechNotice(res.error || null);
  }, [currentRadioStation]);

  const recordingRef = useRef(false);
  const recordingPromiseRef = useRef<Promise<void> | null>(null);
  const liveSessionRef = useRef(liveSession);
  liveSessionRef.current = liveSession;
  const isRadioPlayingRef = useRef(isRadioPlaying);
  isRadioPlayingRef.current = isRadioPlaying;
  const activeLogIdRef = useRef(activeLogId);
  activeLogIdRef.current = activeLogId;
  const idTokenRef = useRef<string | null>(null);
  const exitSentForUnloadRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const cartomantesListRef = useRef(cartomantesList);
  cartomantesListRef.current = cartomantesList;
  const knownLastMsgAtRef = useRef<Map<string, number>>(new Map());
  const knownConsultationsRef = useRef<Set<string>>(new Set());
  const initialConsultationsLoadedRef = useRef(false);
  const knownBroadcastIdsRef = useRef<Set<string>>(new Set());
  const initialBroadcastsLoadedRef = useRef(false);
  const staffChatOpenRef = useRef(staffChatOpen);
  staffChatOpenRef.current = staffChatOpen;
  const knownStaffChatIdsRef = useRef<Set<string>>(new Set());
  const initialStaffChatLoadedRef = useRef(false);
  const lastHeartbeatSentRef = useRef<number>(0);
  const lastAccessLogTickRef = useRef<number>(0);

  const recordUserEntry = useCallback(
    async (currentUser: User, preferredDisplayName?: string) => {
      if (!currentUser.email) return;

      if (isFirestoreQuotaExceeded()) {
        const fallbackName =
          preferredDisplayName ||
          currentUser.displayName ||
          currentUser.email.split('@')[0] ||
          'Visitante';
        setProfileName(fallbackName.trim().slice(0, 120) || 'Visitante');
        setProfilePhoto(currentUser.photoURL ? currentUser.photoURL.slice(0, 100000) : '');
        return;
      }

      if (recordingPromiseRef.current && !preferredDisplayName) {
        await recordingPromiseRef.current;
        return;
      }

      const run = async () => {
        const existingSessionLog = sessionStorage.getItem(SESSION_LOG_KEY);
        const existingSessionUid = sessionStorage.getItem(SESSION_UID_KEY);

        // Load saved profile photo/name/bio/sign from /users/{uid}
        const userRef = doc(db, 'users', currentUser.uid);
        const fallbackName =
          preferredDisplayName ||
          currentUser.displayName ||
          currentUser.email!.split('@')[0] ||
          'Visitante';
        let savedName = fallbackName.trim().slice(0, 120) || 'Visitante';
        let savedPhoto = currentUser.photoURL ? currentUser.photoURL.slice(0, 100000) : '';
        let savedBio = '';
        let savedSign: ZodiacSign | '' = '';
        let userDocExists = false;
        let userHasValidBase = false;

        try {
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            userDocExists = true;
            const data = snap.data();
            if (data.displayName) savedName = String(data.displayName).slice(0, 120);
            if (data.photoURL) savedPhoto = String(data.photoURL).slice(0, 100000);
            if (data.bio) savedBio = String(data.bio).slice(0, 500);
            if (data.sign) savedSign = data.sign as ZodiacSign;
            userHasValidBase =
              typeof data.visitCount === 'number' &&
              data.visitCount >= 1 &&
              Boolean(data.createdAt);
          }
          const preferredClean = preferredDisplayName?.trim().slice(0, 120);
          if (preferredClean) {
            savedName = preferredClean;
          }
          setProfileName(savedName);
          setProfilePhoto(savedPhoto);
          setProfileBio(savedBio);
          setProfileSign(savedSign);
        } catch {
          setProfileName(savedName);
          setProfilePhoto(savedPhoto);
          setProfileBio('');
          setProfileSign('');
        }

        if (existingSessionLog && existingSessionUid === currentUser.uid) {
          let existingLogStillActive = false;
          try {
            const logSnap = await getDoc(doc(db, 'accessLogs', existingSessionLog));
            existingLogStillActive =
              logSnap.exists() && logSnap.data().status === 'ativo';
          } catch {
            existingLogStillActive = false;
          }

          if (existingLogStillActive) {
            setActiveLogId(existingSessionLog);
            const preferredClean = preferredDisplayName?.trim().slice(0, 120);
            if (userDocExists) {
              updateDoc(userRef, {
                status: 'online',
                updatedAt: serverTimestamp(),
              }).catch(() => {});
              if (preferredClean) {
                updateDoc(userRef, {
                  displayName: preferredClean,
                  updatedAt: serverTimestamp(),
                }).catch(() => {});
              }
            }
            const presenceRef = doc(db, 'presence', currentUser.uid);
            updateDoc(presenceRef, {
              status: 'online',
              updatedAt: serverTimestamp(),
            }).catch(() => {});
            if (preferredClean) {
              updateDoc(presenceRef, {
                displayName: preferredClean,
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }
            updateDoc(doc(db, 'accessLogs', existingSessionLog), {
              updatedAt: serverTimestamp(),
            }).catch(() => {});
            return;
          }

          sessionStorage.removeItem(SESSION_LOG_KEY);
          sessionStorage.removeItem(SESSION_UID_KEY);
        }

        if (recordingRef.current) return;
        recordingRef.current = true;

        const safeEmail = currentUser.email!.trim().slice(0, 256);
        const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        try {
          try {
            if (!userDocExists) {
              await setDoc(userRef, {
                uid: currentUser.uid,
                email: safeEmail,
                displayName: savedName,
                ...(savedPhoto ? { photoURL: savedPhoto } : {}),
                ...(savedSign ? { sign: savedSign } : {}),
                status: 'online',
                visitCount: 1,
                lastEntryAt: serverTimestamp(),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else if (userHasValidBase) {
              await updateDoc(userRef, {
                displayName: savedName,
                ...(savedPhoto ? { photoURL: savedPhoto } : {}),
                ...(savedSign ? { sign: savedSign } : {}),
                status: 'online',
                visitCount: increment(1),
                lastEntryAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          } catch (err) {
            logFirestoreError(err, OperationType.WRITE, `users/${currentUser.uid}`);
          }

          const presenceRef = doc(db, 'presence', currentUser.uid);
          try {
            const presenceSnap = await getDoc(presenceRef);
            if (!presenceSnap.exists()) {
              await setDoc(presenceRef, {
                uid: currentUser.uid,
                displayName: savedName,
                ...(savedPhoto ? { photoURL: savedPhoto } : {}),
                ...(savedBio ? { bio: savedBio } : {}),
                ...(savedSign ? { sign: savedSign } : {}),
                status: 'online',
                visibility: 'public',
                lastEntryAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else {
              await updateDoc(presenceRef, {
                displayName: savedName,
                ...(savedPhoto ? { photoURL: savedPhoto } : {}),
                ...(savedBio ? { bio: savedBio } : {}),
                ...(savedSign ? { sign: savedSign } : {}),
                status: 'online',
                lastEntryAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          } catch (err) {
            logFirestoreError(err, OperationType.WRITE, `presence/${currentUser.uid}`);
          }

          try {
            await setDoc(doc(db, 'accessLogs', logId), {
              uid: currentUser.uid,
              userEmail: safeEmail,
              userName: savedName,
              ...(savedPhoto ? { userPhoto: savedPhoto } : {}),
              eventType: 'entrada',
              status: 'ativo',
              deviceInfo: getDeviceLabel(),
              enteredAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            sessionStorage.setItem(SESSION_LOG_KEY, logId);
            sessionStorage.setItem(SESSION_UID_KEY, currentUser.uid);
            setActiveLogId(logId);
          } catch (err) {
            logFirestoreError(err, OperationType.CREATE, `accessLogs/${logId}`);
          }
        } finally {
          recordingRef.current = false;
        }
      };

      const task = run().finally(() => {
        if (recordingPromiseRef.current === task) {
          recordingPromiseRef.current = null;
        }
      });
      recordingPromiseRef.current = task;
      await task;
    },
    []
  );

  const recordUserExit = useCallback(async (currentUser: User, logId: string | null) => {
    try {
      if (logId) {
        const logRef = doc(db, 'accessLogs', logId);
        const logSnap = await getDoc(logRef);
        if (logSnap.exists() && logSnap.data().status === 'ativo') {
          await updateDoc(logRef, {
            eventType: 'saida',
            status: 'encerrado',
            exitedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const userRef = doc(db, 'users', currentUser.uid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        await updateDoc(userRef, {
          status: 'offline',
          lastExitAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const presenceRef = doc(db, 'presence', currentUser.uid);
      const presenceSnap = await getDoc(presenceRef);
      if (presenceSnap.exists()) {
        await updateDoc(presenceRef, {
          status: 'offline',
          lastExitAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      logFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}`);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (roleValidationInProgressRef.current) {
        return;
      }
      setUser(firebaseUser);
      setAuthReady(true);

      if (firebaseUser) {
        exitSentForUnloadRef.current = false;
        try {
          idTokenRef.current = await firebaseUser.getIdToken();
        } catch {
          idTokenRef.current = null;
        }
        await recordUserEntry(firebaseUser);
      } else {
        idTokenRef.current = null;
        setActiveLogId(null);
        setProfileName('');
        setProfilePhoto('');
        setProfileBio('');
        setProfileSign('');
        setVerificationNotice(null);
      }
    });

    const unsubToken = onIdTokenChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        idTokenRef.current = null;
        return;
      }
      try {
        idTokenRef.current = await firebaseUser.getIdToken();
      } catch {
        // ignore token fetch error
      }
    });

    return () => {
      unsubscribe();
      unsubToken();
    };
  }, [recordUserEntry]);

  // Real-time live presence heartbeat: throttled and writes only presence/{uid} (accessLogs at most every 4m)
  useEffect(() => {
    if (!user) return;
    const uid = user.uid;

    const sendHeartbeat = (force = false) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      if (isFirestoreQuotaExceeded()) return;

      const isVisible =
        typeof document === 'undefined' || document.visibilityState === 'visible';
      const isActivelyListeningOrInCall =
        isRadioPlayingRef.current || Boolean(liveSessionRef.current);

      if (!force && !isVisible && !isActivelyListeningOrInCall) {
        return;
      }

      const now = Date.now();
      if (now - lastHeartbeatSentRef.current < HEARTBEAT_MIN_FORCE_GAP_MS) {
        return;
      }
      lastHeartbeatSentRef.current = now;
      exitSentForUnloadRef.current = false;

      updateDoc(doc(db, 'presence', uid), {
        status: 'online',
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        logFirestoreError(err, OperationType.UPDATE, `presence/${uid}`);
      });

      const currentLogId = activeLogIdRef.current || sessionStorage.getItem(SESSION_LOG_KEY);
      if (currentLogId && now - lastAccessLogTickRef.current >= 240_000) {
        lastAccessLogTickRef.current = now;
        updateDoc(doc(db, 'accessLogs', currentLogId), {
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        sendHeartbeat(true);
      }
    };

    const handlePageShow = () => {
      exitSentForUnloadRef.current = false;
      sendHeartbeat(true);
    };

    const handleWindowFocus = () => {
      sendHeartbeat(true);
    };

    const timer = window.setInterval(() => sendHeartbeat(false), HEARTBEAT_INTERVAL_MS);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('online', handleWindowFocus);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('online', handleWindowFocus);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [user]);

  useEffect(() => {
    const handleUnloadExit = () => {
      if (!auth.currentUser || exitSentForUnloadRef.current || isFirestoreQuotaExceeded()) return;
      exitSentForUnloadRef.current = true;

      const uid = auth.currentUser.uid;
      const logId = activeLogIdRef.current || sessionStorage.getItem(SESSION_LOG_KEY);

      // Guaranteed keepalive REST commit so tab/browser close marks offline immediately
      sendKeepaliveOfflineExit(uid, logId, idTokenRef.current);

      if (logId) {
        updateDoc(doc(db, 'accessLogs', logId), {
          eventType: 'saida',
          status: 'encerrado',
          exitedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      updateDoc(doc(db, 'presence', uid), {
        status: 'offline',
        lastExitAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      updateDoc(doc(db, 'users', uid), {
        status: 'offline',
        lastExitAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };

    window.addEventListener('pagehide', handleUnloadExit);
    window.addEventListener('beforeunload', handleUnloadExit);
    return () => {
      window.removeEventListener('pagehide', handleUnloadExit);
      window.removeEventListener('beforeunload', handleUnloadExit);
    };
  }, []);

  const handleLoginWithGmail = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        await recordUserEntry(result.user);
      }
    } catch (error: unknown) {
      const msg =
        error instanceof Error && error.message.includes('popup-closed-by-user')
          ? 'A janela de autenticação do Google foi fechada antes da conclusão.'
          : 'Não foi possível autenticar via Google/Gmail. Verifique se pop-ups estão permitidos.';
      setAuthError(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setResendingVerification(true);
    setVerificationNotice(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setVerificationNotice(
        `Link de confirmação reenviado para ${auth.currentUser.email}. Confira sua caixa de entrada e spam.`
      );
    } catch {
      setVerificationNotice(
        'Não foi possível reenviar agora. Aguarde alguns instantes antes de tentar novamente.'
      );
    } finally {
      setResendingVerification(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    setUser(auth.currentUser);
    if (auth.currentUser.emailVerified) {
      setVerificationNotice('E-mail confirmado com sucesso!');
    } else {
      setVerificationNotice('Ainda aguardando a confirmação pelo link enviado no seu e-mail.');
    }
  };

  const handleLogoutAndRecordExit = async () => {
    const currentUser = auth.currentUser;
    const currentLog = activeLogId || sessionStorage.getItem(SESSION_LOG_KEY);

    if (currentUser) {
      await recordUserExit(currentUser, currentLog);
    }

    sessionStorage.removeItem(SESSION_LOG_KEY);
    sessionStorage.removeItem(SESSION_UID_KEY);
    setActiveLogId(null);
    await signOut(auth);
  };

  // Listen to delegated admin role document in /admins/{uid}
  useEffect(() => {
    if (!user) {
      setHasAdminGrant(false);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'admins', user.uid),
      (snap) => {
        setHasAdminGrant(snap.exists());
      },
      () => {
        setHasAdminGrant(false);
      }
    );
    return () => unsub();
  }, [user]);

  const isAdmin = Boolean(
    user && ((user.email === ADMIN_EMAIL && user.emailVerified) || hasAdminGrant)
  );

  const handleToggleSiteTheme = useCallback(async () => {
    if (!user || !isAdmin || savingTheme) return;
    const nextDark = !isDarkMode;
    setIsDarkMode(nextDark);
    setSavingTheme(true);
    try {
      await setDoc(doc(db, 'siteSettings', 'theme'), {
        mode: nextDark ? 'dark' : 'light',
        visibility: 'public',
        updatedByEmail: (user.email || ADMIN_EMAIL).trim().slice(0, 256),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'siteSettings/theme');
    } finally {
      setSavingTheme(false);
    }
  }, [user, isAdmin, savingTheme, isDarkMode]);

  const myCartomante = useMemo(
    () => (user ? cartomantesList.find((c) => c.ownerUid === user.uid) || null : null),
    [user, cartomantesList]
  );

  const myCartomanteId = myCartomante?.id || null;
  const isCartomanteUser = Boolean(myCartomante);
  const canCartomantePublishCommunity = Boolean(myCartomante?.canPublishCommunity);

  const markStaffChatRead = useCallback(() => {
    if (!user?.uid) return;
    try {
      localStorage.setItem(`${STAFF_CHAT_LAST_READ_PREFIX}${user.uid}`, String(Date.now()));
    } catch {
      // ignore storage errors
    }
    setUnreadStaffChatCount(0);
  }, [user?.uid]);

  // Synchronize verified /cartomanteAccess/{uid} link for Firestore Rules enforcement
  useEffect(() => {
    let cancelled = false;

    if (!user) {
      setStaffAccessReady(false);
      setStaffChatOpen(false);
      setUnreadStaffChatCount(0);
      return;
    }

    if (!myCartomante) {
      setStaffAccessReady(isAdmin);
      if (!isAdmin) {
        setStaffChatOpen(false);
        setUnreadStaffChatCount(0);
      }
      return;
    }

    const syncAccess = async () => {
      try {
        const accessRef = doc(db, 'cartomanteAccess', user.uid);
        const snap = await getDoc(accessRef);
        const safeName = myCartomante.name.trim().slice(0, 80) || 'Cartomante';

        if (!snap.exists()) {
          await setDoc(accessRef, {
            uid: user.uid,
            cartomanteId: myCartomante.id,
            cartomanteName: safeName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = snap.data();
          if (data.cartomanteId !== myCartomante.id || data.cartomanteName !== safeName) {
            await updateDoc(accessRef, {
              cartomanteId: myCartomante.id,
              cartomanteName: safeName,
              updatedAt: serverTimestamp(),
            });
          }
        }
        if (!cancelled) {
          setStaffAccessReady(true);
        }
      } catch (err) {
        logFirestoreError(err, OperationType.WRITE, `cartomanteAccess/${user.uid}`);
        if (!cancelled) {
          setStaffAccessReady(isAdmin);
        }
      }
    };

    void syncAccess();

    return () => {
      cancelled = true;
    };
  }, [user, isAdmin, myCartomante]);

  // Real-time unread tracker & notification chime for private Staff Chat (Cartomantes & Admin only)
  useEffect(() => {
    knownStaffChatIdsRef.current = new Set();
    initialStaffChatLoadedRef.current = false;

    const canSubscribe = Boolean(user && (isAdmin || (isCartomanteUser && staffAccessReady)));
    if (!canSubscribe || !user) {
      setUnreadStaffChatCount(0);
      return;
    }

    const unsub = onSnapshot(
      query(collection(db, 'staffChatMessages'), limit(40)),
      (snap) => {
        let lastReadMs = 0;
        try {
          lastReadMs = Number(
            localStorage.getItem(`${STAFF_CHAT_LAST_READ_PREFIX}${user.uid}`) || 0
          );
        } catch {
          lastReadMs = 0;
        }

        let unread = 0;
        let hasNewIncoming = false;

        snap.docs.forEach((d) => {
          const data = d.data();
          const senderUid = String(data.uid || '');
          const createdMs = data.createdAt?.toMillis?.() ?? Date.now();
          if (senderUid !== user.uid && createdMs > lastReadMs) {
            unread += 1;
          }
          if (!knownStaffChatIdsRef.current.has(d.id)) {
            knownStaffChatIdsRef.current.add(d.id);
            if (initialStaffChatLoadedRef.current && senderUid !== user.uid) {
              hasNewIncoming = true;
            }
          }
        });

        initialStaffChatLoadedRef.current = true;

        if (staffChatOpenRef.current) {
          markStaffChatRead();
        } else {
          setUnreadStaffChatCount(unread);
          if (hasNewIncoming && soundEnabledRef.current) {
            playNotificationChime();
          }
        }
      },
      () => {}
    );

    return () => unsub();
  }, [user, isAdmin, isCartomanteUser, staffAccessReady, markStaffChatRead]);

  // Real-time PIX Payment Orders for signed-in user (bounded + cached)
  useEffect(() => {
    if (!user) {
      setPaymentOrders([]);
      return;
    }

    setPaymentOrders(readLocalCache<PaymentOrder[]>(`payment_orders_${user.uid}`, []));

    const unsubOrders = onSnapshot(
      query(collection(db, 'paymentOrders'), where('uid', '==', user.uid), limit(25)),
      (snap) => {
        const items: PaymentOrder[] = snap.docs.map((d) => ({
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
        writeLocalCache(`payment_orders_${user.uid}`, items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'paymentOrders')
    );

    return () => {
      unsubOrders();
    };
  }, [user]);

  // Real-time incoming paymentOrders addressed to this Cartomante so she confirms real receipt
  useEffect(() => {
    if (!user || !isCartomanteUser) {
      setReceivedPaymentOrders([]);
      return;
    }

    setReceivedPaymentOrders(
      readLocalCache<PaymentOrder[]>(`received_payment_orders_${user.uid}`, [])
    );

    const unsubReceivedOrders = onSnapshot(
      query(
        collection(db, 'paymentOrders'),
        where('cartomanteOwnerUid', '==', user.uid),
        limit(40)
      ),
      (snap) => {
        const items: PaymentOrder[] = snap.docs.map((d) => ({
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
        setReceivedPaymentOrders(items);
        writeLocalCache(`received_payment_orders_${user.uid}`, items);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'paymentOrders')
    );

    return () => unsubReceivedOrders();
  }, [user, isCartomanteUser]);

  const matchingCartomantesCount = useMemo(
    () =>
      cartomantesList.filter((guide) =>
        matchesCartomanteQuery(guide, cartomanteSearchQuery)
      ).length,
    [cartomantesList, cartomanteSearchQuery]
  );

  // Real-time listener for user consultations (bounded + cached fallback)
  useEffect(() => {
    knownLastMsgAtRef.current = new Map();
    knownConsultationsRef.current = new Set();
    initialConsultationsLoadedRef.current = false;
    setConsultationsReady(false);

    if (!user) {
      setClientConsultations([]);
      setReceivedConsultations([]);
      setToasts([]);
      return;
    }

    const cached = readLocalCache<ConsultationRecord[]>(`consultations_${user.uid}`, []);
    if (cached.length > 0) {
      setClientConsultations(cached);
    }

    if (isAdmin) {
      const q = query(collection(db, 'consultations'), limit(40));
      const unsub = onSnapshot(
        q,
        (snapshot) => {
          const items: ConsultationRecord[] = snapshot.docs.map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<ConsultationRecord, 'id'>),
          }));
          setClientConsultations(items);
          setReceivedConsultations([]);
          writeLocalCache(`consultations_${user.uid}`, items);
          setConsultationsReady(true);
        },
        (error) => {
          setConsultationsReady(true);
          logFirestoreError(error, OperationType.LIST, 'consultations');
        }
      );
      return () => unsub();
    }

    const clientQ = query(
      collection(db, 'consultations'),
      where('uid', '==', user.uid),
      limit(30)
    );
    const receivedQ = query(
      collection(db, 'consultations'),
      where('cartomanteOwnerUid', '==', user.uid),
      limit(30)
    );
    let clientSnapDone = false;
    let receivedSnapDone = false;
    const syncReady = () => {
      if (clientSnapDone && receivedSnapDone) {
        setConsultationsReady(true);
      }
    };

    const unsubClient = onSnapshot(
      clientQ,
      (snapshot) => {
        const items = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<ConsultationRecord, 'id'>),
        }));
        setClientConsultations(items);
        writeLocalCache(`consultations_${user.uid}`, items);
        clientSnapDone = true;
        syncReady();
      },
      (error) => {
        clientSnapDone = true;
        syncReady();
        logFirestoreError(error, OperationType.LIST, 'consultations');
      }
    );

    const unsubReceived = onSnapshot(
      receivedQ,
      (snapshot) => {
        setReceivedConsultations(
          snapshot.docs.map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<ConsultationRecord, 'id'>),
          }))
        );
        receivedSnapDone = true;
        syncReady();
      },
      (error) => {
        receivedSnapDone = true;
        syncReady();
        logFirestoreError(error, OperationType.LIST, 'consultations');
      }
    );

    return () => {
      unsubClient();
      unsubReceived();
    };
  }, [user, isAdmin]);

  const consultations = useMemo(() => {
    const merged = new Map<string, ConsultationRecord>();
    clientConsultations.forEach((c) => merged.set(c.id, c));
    receivedConsultations.forEach((c) => merged.set(c.id, c));
    return Array.from(merged.values()).sort((a, b) => {
      const ta = Math.max(
        a.lastMessageAt?.toMillis?.() ?? 0,
        a.createdAt?.toMillis?.() ?? 0
      );
      const tb = Math.max(
        b.lastMessageAt?.toMillis?.() ?? 0,
        b.createdAt?.toMillis?.() ?? 0
      );
      return tb - ta;
    });
  }, [clientConsultations, receivedConsultations]);

  const openConsultationByRecord = useCallback(
    (item: ConsultationRecord, mode: 'chat' | 'audio' | 'video' = 'chat') => {
      const guide = cartomantesListRef.current.find(
        (g) => g.id === item.cartomanteId || g.name === item.cartomanteName
      );
      setAdminSeenAt((prev) => ({ ...prev, [item.id]: Date.now() }));
      setToasts((prev) => prev.filter((t) => t.consultationId !== item.id));
      const requestedMode: 'chat' | 'audio' | 'video' =
        item.channel === 'audio' || item.channel === 'video' ? item.channel : mode;
      const resolvedMode: 'chat' | 'audio' | 'video' =
        requestedMode === 'video' && item.packageType !== 'jogo_completo'
          ? 'chat'
          : requestedMode;
      const resolvedChannel =
        item.channel === 'video' && item.packageType !== 'jogo_completo'
          ? 'chat'
          : item.channel || resolvedMode;
      setLiveSession({
        mode: resolvedMode,
        session: {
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
          pricePerMinuteBRL: guide?.pricePerMinuteBRL,
          minutesIncluded: item.minutesIncluded,
          channel: resolvedChannel,
          status: item.status,
          sessionStartedAt: item.sessionStartedAt ?? null,
          sessionEndedAt: item.sessionEndedAt ?? null,
          whatsappLink: guide?.whatsappLink || '',
          cartomantePhoto: guide?.photoURL,
          paymentMethod: item.paymentMethod,
          paymentStatus: item.paymentStatus,
        },
      });
    },
    []
  );

  const handleOpenSession = useCallback(
    (session: ActiveConsultationSession, mode: 'chat' | 'audio' | 'video') => {
      setAdminSeenAt((prev) => ({ ...prev, [session.id]: Date.now() }));
      setToasts((prev) => prev.filter((t) => t.consultationId !== session.id));
      const safeMode =
        mode === 'video' && session.packageType !== 'jogo_completo' ? 'chat' : mode;
      setLiveSession({ session, mode: safeMode });
    },
    []
  );

  const unreadIds = useMemo(() => {
    const ids = new Set<string>();
    if (!user) return ids;

    consultations.forEach((c) => {
      if (liveSession?.session.id === c.id) return;
      const lastMsgMs = c.lastMessageAt?.toMillis?.() ?? 0;
      if (!lastMsgMs || !c.lastMessageSenderUid || c.lastMessageSenderUid === user.uid) {
        return;
      }
      if (user.uid === c.uid) {
        const clientReadMs = c.clientLastReadAt?.toMillis?.() ?? 0;
        if (lastMsgMs > clientReadMs) ids.add(c.id);
      } else if (user.uid === c.cartomanteOwnerUid) {
        const cartomanteReadMs = c.cartomanteLastReadAt?.toMillis?.() ?? 0;
        if (lastMsgMs > cartomanteReadMs) ids.add(c.id);
      } else if (isAdmin) {
        const seenMs = adminSeenAt[c.id] ?? 0;
        if (lastMsgMs > seenMs) ids.add(c.id);
      }
    });
    return ids;
  }, [consultations, user, liveSession, isAdmin, adminSeenAt]);

  // Trigger sound, floating toast, and browser notification when a new message or request arrives
  useEffect(() => {
    if (!user || !consultationsReady) return;

    if (!initialConsultationsLoadedRef.current) {
      consultations.forEach((c) => {
        knownConsultationsRef.current.add(c.id);
        const ms = c.lastMessageAt?.toMillis?.() ?? 0;
        if (ms) knownLastMsgAtRef.current.set(c.id, ms);
      });
      initialConsultationsLoadedRef.current = true;
      return;
    }

    const pushToast = (toast: MessageToast) => {
      setToasts((prev) => {
        const filtered = prev.filter((item) => item.id !== toast.id);
        return [toast, ...filtered].slice(0, 3);
      });
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== toast.id));
      }, 10000);
    };

    consultations.forEach((c) => {
      const prevMsgMs = knownLastMsgAtRef.current.get(c.id) ?? 0;
      const currentMsgMs = c.lastMessageAt?.toMillis?.() ?? 0;
      const isNewConsultation = !knownConsultationsRef.current.has(c.id);

      const isCurrentlyOpen = liveSessionRef.current?.session.id === c.id;

      if (
        currentMsgMs > prevMsgMs &&
        c.lastMessageSenderUid &&
        c.lastMessageSenderUid !== user.uid &&
        !isCurrentlyOpen
      ) {
        const sender = c.lastMessageSenderName || 'Contato';
        const preview = c.lastMessageText || 'Você recebeu uma nova mensagem.';
        const toastId = `msg_${c.id}_${currentMsgMs}`;

        pushToast({
          id: toastId,
          consultationId: c.id,
          title: `Nova mensagem de ${sender}`,
          subtitle: `${c.cartomanteName} · ${c.modality}`,
          preview,
          kind: 'message',
        });

        if (soundEnabledRef.current) {
          playNotificationChime();
        }

        triggerBrowserNotification(
          `Nova mensagem de ${sender} · Cartomantes 24h`,
          preview,
          () => openConsultationByRecord(c, 'chat')
        );
      } else if (
        isNewConsultation &&
        c.cartomanteOwnerUid === user.uid &&
        c.uid !== user.uid &&
        !isCurrentlyOpen
      ) {
        const toastId = `cons_${c.id}`;
        pushToast({
          id: toastId,
          consultationId: c.id,
          title: `Novo atendimento de ${c.userName}`,
          subtitle: `${c.modality} · ${c.channel.toUpperCase()}`,
          preview: c.topic,
          kind: 'consultation',
        });

        if (soundEnabledRef.current) {
          playNotificationChime();
        }

        triggerBrowserNotification(
          `Novo pedido de atendimento · Cartomantes 24h`,
          `${c.userName}: ${c.topic}`,
          () => openConsultationByRecord(c, 'chat')
        );
      }

      knownConsultationsRef.current.add(c.id);
      if (currentMsgMs > prevMsgMs) {
        knownLastMsgAtRef.current.set(c.id, currentMsgMs);
      }
    });
  }, [consultations, consultationsReady, user, openConsultationByRecord]);

  // Reflect unread count in browser tab title
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (unreadIds.size > 0) {
      document.title = `(${unreadIds.size}) Cartomantes 24h — Nova mensagem`;
    } else {
      document.title = 'Cartomantes 24h — Santuário Espiritual & Oráculo 24 Horas';
    }
  }, [unreadIds.size]);

  const handleEnableBrowserNotifications = async () => {
    const result = await requestBrowserNotificationPermission();
    setBrowserPermission(result);
  };

  const handleOpenToastConsultation = (consultationId: string, toastId?: string) => {
    if (toastId) {
      setToasts((prev) => prev.filter((t) => t.id !== toastId));
    }
    const found = consultations.find((c) => c.id === consultationId);
    if (found) {
      openConsultationByRecord(found, 'chat');
    }
  };

  const handleOpenLatestUnread = () => {
    const firstUnread = consultations.find((c) => unreadIds.has(c.id));
    if (firstUnread) {
      openConsultationByRecord(firstUnread, 'chat');
    }
  };

  const handleViewAuthorProfile = useCallback(
    async (uid: string, fallbackName: string, fallbackPhoto?: string) => {
      let profile: MemberProfileViewData = {
        uid,
        displayName: fallbackName,
        photoURL: fallbackPhoto,
      };
      if (user) {
        try {
          const snap = await getDoc(doc(db, 'presence', uid));
          if (snap.exists()) {
            const data = snap.data();
            profile = {
              uid,
              displayName: String(data.displayName || fallbackName),
              photoURL: data.photoURL ? String(data.photoURL) : fallbackPhoto,
              bio: data.bio ? String(data.bio) : undefined,
              sign: data.sign ? (data.sign as ZodiacSign) : undefined,
              status: isPresenceTrulyOnline(data.status, data.updatedAt) ? 'online' : 'offline',
              lastEntryAt: data.lastEntryAt || null,
              lastExitAt: data.lastExitAt || null,
            };
          }
        } catch {
          // Fallback to post author data if presence record isn't available yet
        }
      }
      setViewedMember(profile);
    },
    [user]
  );

  // Support shareable ?perfil=<uid> URL parameter
  useEffect(() => {
    if (typeof window === 'undefined' || !authReady) return;
    const params = new URLSearchParams(window.location.search);
    const targetPerfil = params.get('perfil');
    if (targetPerfil && /^[a-zA-Z0-9_-]{1,128}$/.test(targetPerfil)) {
      handleViewAuthorProfile(targetPerfil, 'Perfil do Santuário');
    }
  }, [authReady, handleViewAuthorProfile]);

  const navigateToSection = useCallback((hash: string) => {
    setActiveView('site');
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    const mappedTab = PORTAL_TAB_HASH_MAP[hash];
    if (mappedTab) {
      setActivePortalTab(mappedTab);
    }
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const target =
          document.querySelector(hash) ||
          (mappedTab ? document.querySelector('#portal-experiencias') : null);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth' });
        }
      }, 90);
    });
  }, []);

  const handleSelectHeroSpecialty = useCallback(
    (specialty: SpecialtyFilter) => {
      setHeroSpecialtyRequest({ specialty, nonce: Date.now() });
      navigateToSection('#cartomantes');
    },
    [navigateToSection]
  );

  const handleSelectSupportGuide = useCallback(
    (guideId: string) => {
      setActiveView('site');
      setSupportGuideSelection({ guideId, nonce: Date.now() });
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          const el = document.getElementById('consulta-form');
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 90);
      });
    },
    []
  );

  const handleEvaluateCartomante = useCallback(
    (
      guideId: string,
      preferredChannel?: ConsultationChannel,
      consultationId?: string
    ) => {
      setFeedbackPreselect({
        guideId,
        channel: preferredChannel || null,
        consultationId: consultationId || null,
      });
      navigateToSection('#avaliacoes');
    },
    [navigateToSection]
  );

  const markBroadcastAsRead = useCallback((broadcastId: string) => {
    setReadBroadcastIds((prev) => {
      if (prev.includes(broadcastId)) return prev;
      const next = [...prev.slice(-99), broadcastId];
      try {
        localStorage.setItem(READ_BROADCASTS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }, []);

  const unreadBroadcasts = useMemo(() => {
    const readSet = new Set(readBroadcastIds);
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    return adminBroadcasts.filter((item) => {
      if (readSet.has(item.id)) return false;
      const createdMs = item.createdAt?.toMillis?.() ?? now;
      return now - createdMs <= fourteenDaysMs;
    });
  }, [adminBroadcasts, readBroadcastIds]);

  const hasProfileAttentionAlert = Boolean(
    user && (unreadIds.size > 0 || unreadBroadcasts.length > 0)
  );

  const markAllBroadcastsAsRead = useCallback(() => {
    const ids = adminBroadcasts.map((item) => item.id);
    setReadBroadcastIds((prev) => {
      const merged = Array.from(new Set([...prev, ...ids])).slice(-150);
      try {
        localStorage.setItem(READ_BROADCASTS_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota
      }
      return merged;
    });
    setBroadcastToasts([]);
  }, [adminBroadcasts]);

  // Global real-time listener for Administrator Broadcast Notifications (bounded + cached)
  useEffect(() => {
    const q = query(
      collection(db, 'adminBroadcasts'),
      where('visibility', '==', 'public'),
      limit(25)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: AdminBroadcastRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminBroadcastRecord, 'id'>),
        }));
        items.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setAdminBroadcasts(items);
        writeLocalCache('broadcasts', items);

        if (!initialBroadcastsLoadedRef.current) {
          items.forEach((b) => knownBroadcastIdsRef.current.add(b.id));
          initialBroadcastsLoadedRef.current = true;
          return;
        }

        items.forEach((b) => {
          if (knownBroadcastIdsRef.current.has(b.id)) return;
          knownBroadcastIdsRef.current.add(b.id);

          const toastId = `bcast_${b.id}`;
          setBroadcastToasts((prev) => [
            {
              id: toastId,
              broadcastId: b.id,
              title: b.title,
              message: b.message,
              senderName: b.senderName,
              targetSection: b.targetSection,
            },
            ...prev.filter((t) => t.id !== toastId),
          ].slice(0, 3));

          window.setTimeout(() => {
            setBroadcastToasts((prev) => prev.filter((t) => t.id !== toastId));
          }, 16000);

          if (soundEnabledRef.current) {
            playNotificationChime();
          }

          triggerBrowserNotification(
            `${b.title} · Cartomantes 24h`,
            b.message,
            b.targetSection ? () => navigateToSection(b.targetSection!) : undefined
          );
        });
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'adminBroadcasts');
      }
    );

    return () => unsub();
  }, [navigateToSection]);

  useEffect(() => {
    if (!isAdmin && activeView === 'admin') {
      setActiveView('site');
    }
    if (!isCartomanteUser && activeView === 'cartomante') {
      setActiveView('site');
    }
  }, [isAdmin, isCartomanteUser, activeView]);

  return (
    <div className="min-h-screen sanctuary-aura-bg text-[#241738] flex flex-col relative">
      <CelestialCursorAndStars isDarkMode={isDarkMode} />
      {/* Top Bar — Clean 3-Zone Website Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E3D9EE]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-6 lg:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#inicio"
            onClick={(e) => {
              e.preventDefault();
              navigateToSection('#inicio');
            }}
            className="inline-flex items-center gap-2.5 font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#241738] whitespace-nowrap shrink-0"
          >
            <SafeImage
              src={siteBranding.brandPhotoUrl || DEFAULT_BRAND_LOGO_IMAGE}
              fallbackSrc={DEFAULT_BRAND_LOGO_IMAGE}
              alt="Logo Cartomantes 24h"
              className="w-8 h-8 rounded-full object-cover border border-[#B07D16]/75 bg-[#0D0817] shrink-0"
            />
            <span>Cartomantes 24h</span>
          </a>

          {/* Zone 2: 5 Single-Line Website Nav Links */}
          <nav
            aria-label="Navegação principal"
            className="hidden lg:flex items-center gap-6 text-sm font-medium text-[#5C4D73]"
          >
            <a
              href="#cartomantes"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('#cartomantes');
              }}
              className="hover:text-[#241738] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Especialistas
            </a>
            <a
              href="#pacotes"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('#pacotes');
              }}
              className="hover:text-[#241738] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Planos
            </a>
            <a
              href="#avaliacoes"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('#avaliacoes');
              }}
              className="hover:text-[#241738] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Avaliações
            </a>
            <a
              href="#portal-experiencias"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('#portal-experiencias');
              }}
              className="hover:text-[#241738] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Explorar Portal
            </a>
          </nav>

          {/* Zone 3: Theme Toggle + Mobile Menu + PWA + 1 Primary Account Control */}
          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#D8CCE8] bg-white text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors shrink-0"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>

            {isAdmin && (
              <button
                type="button"
                disabled={savingTheme}
                onClick={() => void handleToggleSiteTheme()}
                aria-pressed={isDarkMode}
                aria-label={
                  isDarkMode
                    ? 'Ativar modo claro do site (ADM)'
                    : 'Ativar modo escuro do site (ADM)'
                }
                title={
                  isDarkMode
                    ? 'Ativar modo claro para todo o site (somente ADM)'
                    : 'Ativar modo escuro para todo o site (somente ADM)'
                }
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#D8CCE8] bg-white text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D3EC2] transition-colors shrink-0 disabled:opacity-60"
              >
                {isDarkMode ? (
                  <Sun className="w-4 h-4 text-[#B07D16]" />
                ) : (
                  <Moon className="w-4 h-4 text-[#6D3EC2]" />
                )}
              </button>
            )}
            <PWAInstallButton variant="header" />

            {user ? (
              <div className="relative" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-2 min-h-[40px] pl-2 pr-3 py-1.5 rounded-lg border border-[#D8CCE8] bg-[#FAF8FC] text-xs font-medium text-[#241738] hover:border-[#6D3EC2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D3EC2] transition-colors whitespace-nowrap shrink-0"
                >
                  {profilePhoto || user.photoURL ? (
                    <SafeImage
                      src={profilePhoto || user.photoURL || ''}
                      alt={profileName || 'Minha Conta'}
                      className="w-6 h-6 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                      fallbackNode={
                        <span className="w-6 h-6 rounded-full bg-[#6D3EC2] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
                          {(profileName || user.email || 'C').slice(0, 1).toUpperCase()}
                        </span>
                      }
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#6D3EC2] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
                      {(profileName || user.email || 'C').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden sm:inline max-w-[130px] truncate">
                    {profileName || user.displayName || 'Minha Conta'}
                  </span>
                  {(unreadIds.size > 0 || unreadStaffChatCount > 0) && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#6D3EC2] text-white text-[10px] font-mono tabular-nums leading-none">
                      {unreadIds.size + unreadStaffChatCount}
                    </span>
                  )}
                  <ChevronDown className="w-3.5 h-3.5 text-[#5C4D73] shrink-0" />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Menu da conta"
                    className="absolute right-0 mt-2 w-72 rounded-xl bg-white border border-[#E3D9EE] shadow-xl py-2 z-50"
                  >
                    <div className="px-4 py-2.5 border-b border-[#F0EAF7]">
                      <p className="text-xs font-semibold text-[#241738] truncate">
                        {profileName || user.displayName || 'Visitante'}
                      </p>
                      <p className="text-[11px] text-[#5C4D73] truncate">{user.email}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#1C7C74]">
                          {isAdmin
                            ? 'Administrador'
                            : isCartomanteUser
                              ? 'Cartomante Credenciada'
                              : 'Consulente'}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyUserId}
                          className="inline-flex items-center gap-1 text-[11px] text-[#6D3EC2] hover:underline"
                        >
                          {copiedUserId ? (
                            <>
                              <Check className="w-3 h-3 text-[#1C7C74]" />
                              <span className="text-[#1C7C74]">ID copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copiar ID</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="py-1.5">

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setViewedMember({
                            uid: user.uid,
                            displayName: profileName || user.displayName || 'Visitante',
                            photoURL: profilePhoto || user.photoURL || undefined,
                            bio: profileBio || undefined,
                            sign: profileSign || undefined,
                            status: 'online',
                          });
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#241738] hover:bg-[#FAF7FD] flex items-center gap-2"
                      >
                        <UserIcon className="w-3.5 h-3.5 text-[#6D3EC2]" />
                        <span>Meu Perfil &amp; Publicações</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setProfileModalOpen(true);
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#241738] hover:bg-[#FAF7FD] flex items-center gap-2"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#6D3EC2]" />
                        <span>Editar Foto, Signo &amp; Biografia</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          if (unreadIds.size > 0) {
                            handleOpenLatestUnread();
                          } else {
                            navigateToSection('#consultas');
                          }
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#241738] hover:bg-[#FAF7FD] flex items-center justify-between gap-2"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Sparkles className="w-3.5 h-3.5 text-[#B07D16]" />
                          <span>Minhas Consultas</span>
                        </span>
                        {unreadIds.size > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#6D3EC2] text-white text-[10px] font-mono tabular-nums">
                            {unreadIds.size}
                          </span>
                        )}
                      </button>

                      {myCartomante && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAccountMenuOpen(false);
                              setActiveView((prev) =>
                                prev === 'cartomante' ? 'site' : 'cartomante'
                              );
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="w-full px-4 py-2 text-left text-xs font-semibold text-[#1C7C74] hover:bg-[#EDF7F5] flex items-center justify-between gap-2"
                          >
                            <span className="inline-flex items-center gap-2">
                              <QrCode className="w-3.5 h-3.5 text-[#1C7C74]" />
                              <span>
                                {activeView === 'cartomante'
                                  ? 'Voltar ao Site'
                                  : 'Painel do Cartomante (Chaves PIX)'}
                              </span>
                            </span>
                            {!myCartomante.hasDirectPix && (
                              <span className="text-[10px] font-semibold text-[#8C5F0B]">
                                Configurar
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAccountMenuOpen(false);
                              setPayoutModalOpen(true);
                            }}
                            className="w-full px-4 py-2 text-left text-xs font-medium text-[#241738] hover:bg-[#FAF7FD] flex items-center gap-2"
                          >
                            <QrCode className="w-3.5 h-3.5 text-[#6D3EC2]" />
                            <span>Configurar Minha Chave PIX</span>
                          </button>
                        </>
                      )}

                      {(isAdmin || isCartomanteUser) && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            markStaffChatRead();
                            setStaffChatOpen(true);
                          }}
                          className="w-full px-4 py-2 text-left text-xs font-medium text-[#241738] hover:bg-[#FAF7FD] flex items-center justify-between gap-2"
                        >
                          <span className="inline-flex items-center gap-2">
                            <MessageSquare className="w-3.5 h-3.5 text-[#6D3EC2]" />
                            <span>Chat Equipe</span>
                          </span>
                          {unreadStaffChatCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#6D3EC2] text-white text-[10px] font-mono tabular-nums">
                              {unreadStaffChatCount}
                            </span>
                          )}
                        </button>
                      )}

                      {isAdmin && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setActiveView((prev) => (prev === 'admin' ? 'site' : 'admin'));
                          }}
                          className="w-full px-4 py-2 text-left text-xs font-semibold text-[#8C5F0B] hover:bg-[#FDF8EC] flex items-center gap-2"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-[#B07D16]" />
                          <span>{activeView === 'admin' ? 'Voltar ao Site' : 'Painel Admin'}</span>
                        </button>
                      )}
                    </div>

                    <div className="pt-1.5 mt-1 border-t border-[#F0EAF7]">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          void handleLogoutAndRecordExit();
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#9B2C2C] hover:bg-[#FDF2F2] flex items-center gap-2"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sair do Portal</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal('login', 'consulente')}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D3EC2] transition-colors whitespace-nowrap shrink-0"
              >
                <UserIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Entrar</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Menu de navegação móvel"
            className="lg:hidden border-t border-[#E3D9EE] bg-white px-4 py-3 space-y-1"
          >
            {[
              { hash: '#cartomantes', label: 'Especialistas Online 24h' },
              { hash: '#pacotes', label: 'Planos & Pacotes c/ Bônus' },
              { hash: '#como-funciona', label: 'Como Funciona' },
              { hash: '#avaliacoes', label: 'Avaliações Reais' },
              { hash: '#portal-experiencias', label: 'Comunidade, Rádio & Alma Gêmea' },
              { hash: '#galeria', label: 'Galeria Sagrada de Imagens' },
              { hash: '#trabalhe-conosco', label: 'Trabalhe Conosco / Divulgue' },
            ].map((item) => (
              <a
                key={item.hash}
                href={item.hash}
                onClick={(e) => {
                  e.preventDefault();
                  navigateToSection(item.hash);
                }}
                className="block px-3 py-2.5 rounded-lg text-sm font-medium text-[#241738] hover:bg-[#FAF7FD] hover:text-[#6D3EC2] transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>
        )}
      </header>

      <main className="flex-1 relative z-10">
        {quotaExceeded && !quotaBannerDismissed && (
          <div className="bg-[#FDF8EC] border-b border-[#E8D5A7]">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#7D5710]">
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#B07D16] shrink-0 mt-0.5 sm:mt-0" />
                <p className="leading-relaxed">
                  <strong>Limite diário gratuito do Firebase atingido:</strong> o portal continua
                  funcionando normalmente com os dados em cache local e a cota gratuita é renovada
                  automaticamente no próximo dia.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={FIRESTORE_CONSOLE_UPGRADE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-md bg-[#B07D16] text-white font-medium hover:bg-[#8C5F0B] transition-colors whitespace-nowrap"
                >
                  Ampliar Cota no Firebase
                </a>
                <button
                  type="button"
                  onClick={() => setQuotaBannerDismissed(true)}
                  aria-label="Fechar aviso de cota"
                  className="p-1 rounded hover:bg-[#E8D5A7]/50 text-[#7D5710]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {checkoutSuccessBanner && (
          <div className="bg-[#EDF7F5] border-b border-[#BDE4DC]">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#1C7C74]">
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span className="font-medium">{checkoutSuccessBanner.message}</span>
              </div>
              <div className="flex items-center gap-2">
                {checkoutSuccessBanner.whatsappUrl && (
                  <a
                    href={checkoutSuccessBanner.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1 rounded-md bg-[#1C7C74] text-white font-medium hover:bg-[#16645D] whitespace-nowrap"
                  >
                    Abrir WhatsApp da Cartomante
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setCheckoutSuccessBanner(null)}
                  aria-label="Fechar confirmação"
                  className="p-1 rounded hover:bg-[#BDE4DC]/50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {activeView === 'admin' && user && isAdmin ? (
          <AdminControlPage
            user={user}
            isAdmin={isAdmin}
            siteBranding={siteBranding}
            cartomantesList={cartomantesList}
            consultations={consultations}
            myCartomante={myCartomante}
            staffAccessReady={staffAccessReady}
            userName={profileName}
            userPhoto={profilePhoto}
            soundEnabled={soundEnabled}
            unreadStaffChatCount={unreadStaffChatCount}
            onStaffChatRead={markStaffChatRead}
            onBackToSite={() => setActiveView('site')}
            onGoToSection={navigateToSection}
            onViewMember={(member) => setViewedMember(member)}
            onOwnProfileUpdated={({ displayName, photoURL, bio, sign }) => {
              setProfileName(displayName);
              setProfilePhoto(photoURL);
              setProfileBio(bio);
              setProfileSign(sign);
            }}
          />
        ) : activeView === 'cartomante' && user && myCartomante ? (
          <CartomanteControlPage
            user={user}
            cartomante={myCartomante}
            consultations={consultations}
            receivedOrders={receivedPaymentOrders}
            unreadIds={unreadIds}
            unreadStaffChatCount={unreadStaffChatCount}
            onOrderStatusChanged={(orderId, nextStatus, consultationId) => {
              setReceivedPaymentOrders((prev) =>
                prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o))
              );
              setPaymentOrders((prev) =>
                prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o))
              );
              if (consultationId) {
                setReceivedConsultations((prev) =>
                  prev.map((c) =>
                    c.id === consultationId ? { ...c, paymentStatus: nextStatus } : c
                  )
                );
                setClientConsultations((prev) =>
                  prev.map((c) =>
                    c.id === consultationId ? { ...c, paymentStatus: nextStatus } : c
                  )
                );
              }
            }}
            onOpenStaffChat={() => {
              markStaffChatRead();
              setStaffChatOpen(true);
            }}
            onOpenSession={openConsultationByRecord}
            onBackToSite={() => setActiveView('site')}
          />
        ) : (
          <>
            {user && isAdmin && (
              <AdminOnlineUsersPanel
                user={user}
                isAdmin={isAdmin}
                onOpenFullAdminPanel={() => {
                  setActiveView('admin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onViewMember={(member) => setViewedMember(member)}
                onEditMember={(member) => {
                  if (member.uid === user.uid) {
                    setProfileModalOpen(true);
                  } else {
                    setAdminEditTarget(member);
                  }
                }}
              />
            )}

            {/* Deep Nocturnal Editorial Website Hero (#inicio) */}
            <section
              id="inicio"
              className="bg-[#0B061A]/52 text-white border-b border-white/12 scroll-mt-20"
            >
              <div className="max-w-6xl mx-auto px-6 pt-10 pb-8 md:pt-14 md:pb-10">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                  {/* Left Editorial Headline, Search, Specialties & Primary CTA */}
                  <div className="lg:col-span-7 flex flex-col justify-between">
                    <div>
                      <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#E6B85C] mb-3">
                        Oráculos &amp; Esoterismo · Atendimento 24 Horas
                      </p>

                      <h1
                        className="font-display font-semibold text-white leading-[1.08] tracking-tight text-balance"
                        style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.5rem)' }}
                      >
                        Consultas espirituais imediatas com especialistas verificados
                      </h1>

                      <p className="mt-4 text-base text-[#D6C9EA] leading-relaxed max-w-xl">
                        Converse por Chat, Telefone, Vídeo, E-mail ou WhatsApp em Tarot, Baralho
                        Cigano, Astrologia, Vidência e Runas. Perguntas a partir de{' '}
                        <strong className="text-white font-semibold font-mono tabular-nums">
                          {formatBRL(sitePricing.singleQuestionPrice)}
                        </strong>{' '}
                        ou pacotes por minutos com pagamento direto via PIX.
                      </p>

                      {/* Integrated Hero Search Bar */}
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          navigateToSection('#cartomantes');
                        }}
                        className="mt-6 flex flex-col sm:flex-row gap-2.5 max-w-xl"
                      >
                        <div className="relative flex-1">
                          <Search className="w-4 h-4 text-[#7D6E96] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            role="searchbox"
                            value={cartomanteSearchQuery}
                            onChange={(e) => setCartomanteSearchQuery(e.target.value)}
                            aria-label="Buscar especialista, Tarot, Baralho Cigano ou Amor"
                            placeholder="Buscar especialista, Tarot, Baralho Cigano, Amor..."
                            className="w-full pl-10 pr-9 py-3 rounded-xl bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#7D6E96] focus:outline-none focus:ring-2 focus:ring-[#E6B85C]/60"
                          />
                          {cartomanteSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setCartomanteSearchQuery('')}
                              aria-label="Limpar busca"
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#7D6E96] hover:text-[#241738]"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <button
                          type="submit"
                          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#6D3EC2] text-white text-sm font-semibold hover:bg-[#7F52D4] transition-colors whitespace-nowrap shrink-0"
                        >
                          <Search className="w-4 h-4" />
                          <span>
                            {cartomanteSearchQuery.trim()
                              ? `Ver (${matchingCartomantesCount})`
                              : 'Buscar'}
                          </span>
                        </button>
                      </form>

                      {/* 6 Specialty Quick-Filters */}
                      <div className="mt-4 flex flex-wrap items-center gap-2 max-w-xl">
                        {CARTOMANTE_SPECIALTIES.map((specialty) => (
                          <button
                            key={specialty}
                            type="button"
                            onClick={() => handleSelectHeroSpecialty(specialty)}
                            className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#EAE2F8] hover:border-[#E6B85C] hover:text-white transition-colors whitespace-nowrap"
                          >
                            {specialty}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Primary Hero CTA + Secondary Text Links */}
                    <div className="mt-7 flex flex-wrap items-center gap-5">
                      <a
                        href="#cartomantes"
                        onClick={(e) => {
                          e.preventDefault();
                          navigateToSection('#cartomantes');
                        }}
                        className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#6D3EC2] text-white text-sm font-semibold hover:bg-[#7F52D4] transition-colors whitespace-nowrap"
                      >
                        <span>Consultar Especialistas</span>
                      </a>

                      <a
                        href="#pacotes"
                        onClick={(e) => {
                          e.preventDefault();
                          navigateToSection('#pacotes');
                        }}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E6B85C] hover:underline underline-offset-4 whitespace-nowrap"
                      >
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>Pacotes por Minutos no PIX</span>
                      </a>

                      <a
                        href="#radio"
                        onClick={(e) => {
                          e.preventDefault();
                          navigateToSection('#radio');
                        }}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D6C9EA] hover:text-white hover:underline underline-offset-4 whitespace-nowrap"
                      >
                        <Radio className="w-4 h-4 text-[#E6B85C] shrink-0" />
                        <span>Rádio Sagrada 24h</span>
                      </a>

                      <a
                        href="https://www.facebook.com/profile.php?id=61572153489935"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D6C9EA] hover:text-white hover:underline underline-offset-4 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#E6B85C] shrink-0" />
                        <span>Lives no Facebook</span>
                      </a>
                    </div>
                  </div>

                  {/* Right Framed Brand Sanctuary Artwork */}
                  <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-white/15 min-h-[300px] lg:min-h-[410px] bg-[#0D0817]">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setBrandingModalOpen(true)}
                        className="absolute top-3.5 right-3.5 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#160E24]/85 backdrop-blur-sm text-white text-xs font-medium border border-white/20 hover:bg-[#6D3EC2] transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Gerenciar Imagens (ADM)</span>
                      </button>
                    )}
                    <SafeImage
                      src={siteBranding.heroImageUrl || HERO_SANCTUARY_IMAGE}
                      fallbackSrc={HERO_SANCTUARY_IMAGE}
                      alt="Logo oficial Cartomantes 24h com gato místico e atendimento 24 horas"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0D0817]/95 via-[#0D0817]/55 to-transparent p-5 text-white">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E6B85C] mb-1">
                        Atendimento Seguro &amp; Sigiloso
                      </p>
                      <p className="font-display text-lg font-medium text-white leading-snug">
                        Pagamento Exclusivo via PIX · Sala Cronometrada após Confirmação
                      </p>
                    </div>
                  </div>
                </div>

                {/* Slim Sub-Hero Bar: Member Quick-Strip (Logged In) OR 4-Column Trust Strip (Logged Out) */}
                <div className="mt-8 pt-6 border-t border-white/15">
                  {!authReady ? (
                    <p className="text-xs text-[#D6C9EA]">Carregando sua sessão...</p>
                  ) : user ? (
                    <div className="space-y-3">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          {profilePhoto || user.photoURL ? (
                            <SafeImage
                              src={profilePhoto || user.photoURL || ''}
                              alt={profileName || 'Perfil'}
                              className="w-11 h-11 rounded-full border border-white/25 object-cover shrink-0"
                              fallbackNode={
                                <div className="w-11 h-11 rounded-full bg-[#6D3EC2] flex items-center justify-center text-sm font-semibold text-white shrink-0">
                                  {(profileName || user.email || 'C').slice(0, 1).toUpperCase()}
                                </div>
                              }
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-[#6D3EC2] flex items-center justify-center text-sm font-semibold text-white shrink-0">
                              {(profileName || user.email || 'C').slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              Olá, {profileName || user.displayName || 'Visitante'}
                            </p>
                            <p className="text-xs text-[#D6C9EA] truncate">
                              {isAdmin
                                ? 'Administrador'
                                : isCartomanteUser
                                  ? 'Cartomante Credenciada'
                                  : 'Consulente'}
                              {profileSign ? ` · ${profileSign}` : ''} · {user.email}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {hasProfileAttentionAlert && (
                            <button
                              type="button"
                              onClick={() => {
                                if (unreadIds.size > 0) {
                                  handleOpenLatestUnread();
                                } else {
                                  const target = unreadBroadcasts[0]?.targetSection;
                                  markAllBroadcastsAsRead();
                                  if (target) navigateToSection(target);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#E6B85C] text-[#160E24] text-xs font-semibold hover:bg-[#F5D58E] transition-colors whitespace-nowrap"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              <span>
                                {unreadIds.size > 0
                                  ? `${unreadIds.size} nova(s) mensagem(ns)`
                                  : `${unreadBroadcasts.length} aviso(s) do portal`}
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => navigateToSection('#consultas')}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/20 bg-white/10 text-xs font-semibold text-white hover:border-[#E6B85C] transition-colors whitespace-nowrap"
                          >
                            <QrCode className="w-3.5 h-3.5 text-[#E6B85C]" />
                            <span>Meus Atendimentos PIX</span>
                          </button>

                          {myCartomante && (() => {
                            const pendingIncoming = receivedPaymentOrders.filter(
                              (o) => o.status === 'aguardando_pagamento'
                            ).length;
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveView('cartomante');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                                  pendingIncoming > 0
                                    ? 'border-[#E6B85C] bg-[#E6B85C] text-[#160E24] hover:bg-[#F5D58E]'
                                    : 'border-[#7CE6DB]/45 bg-[#1C7C74]/25 text-[#7CE6DB] hover:bg-[#1C7C74]/40'
                                }`}
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>
                                  {pendingIncoming > 0
                                    ? `Confirmar Pagamentos (${pendingIncoming})`
                                    : myCartomante.hasDirectPix
                                      ? 'Painel do Cartomante · Chaves PIX'
                                      : 'Painel do Cartomante · Salvar PIX'}
                                </span>
                              </button>
                            );
                          })()}

                          <button
                            type="button"
                            onClick={() =>
                              setViewedMember({
                                uid: user.uid,
                                displayName: profileName || user.displayName || 'Visitante',
                                photoURL: profilePhoto || user.photoURL || undefined,
                                bio: profileBio || undefined,
                                sign: profileSign || undefined,
                                status: 'online',
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/20 bg-white/5 text-xs font-medium text-white hover:border-white/40 transition-colors whitespace-nowrap"
                          >
                            <UserIcon className="w-3.5 h-3.5" />
                            <span>Meu Perfil</span>
                          </button>

                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setActiveView('admin')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E6B85C]/50 bg-[#E6B85C]/15 text-xs font-semibold text-[#E6B85C] hover:bg-[#E6B85C]/25 transition-colors whitespace-nowrap"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Painel Admin</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {myCartomante && (() => {
                        const adFeeInfo = getCartomanteAdFeeInfo(myCartomante);
                        const needsUrgent =
                          !adFeeInfo.isActiveOnSite || adFeeInfo.needsMonthlyReminder;
                        return (
                          <div
                            className={`rounded-lg border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                              !adFeeInfo.isActiveOnSite
                                ? 'bg-[#3D1D24]/70 border-[#FCA5A5]/45 text-[#FFE4E6]'
                                : 'bg-[#2C1F42]/80 border-[#E6B85C]/45 text-[#F5D58E]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="font-semibold">
                                Lembrete Mensal de Ads ({formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}/mês ·
                                Somente PIX {ADMIN_AD_PIX_KEY}):
                              </span>{' '}
                              <span className="text-white/90">
                                {adFeeInfo.effectiveStatus === 'aguardando_aprovacao'
                                  ? 'Seu aviso de PIX já foi enviado. Aguardando aprovação do ADM para ativar no site.'
                                  : !adFeeInfo.isActiveOnSite
                                    ? 'Perfil oculto na vitrine até pagar R$ 12,99 via PIX para o ADM aprovar.'
                                    : adFeeInfo.effectiveStatus === 'ativo' && adFeeInfo.paidUntilLabel
                                      ? `Perfil ativo até ${adFeeInfo.paidUntilLabel}. Todo mês você pode renovar via PIX para manter ativo.`
                                      : 'Escolha todo mês a opção de pagar R$ 12,99 via PIX para manter seu perfil ativo no site.'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveView('cartomante');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-semibold shrink-0 transition-colors ${
                                needsUrgent
                                  ? 'bg-[#E6B85C] text-[#160E24] hover:bg-[#F5D58E]'
                                  : 'bg-white/15 text-white hover:bg-white/25'
                              }`}
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              <span>Pagar {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} PIX / Ver Painel</span>
                            </button>
                          </div>
                        );
                      })()}

                      {!user.emailVerified && (
                        <div className="rounded-lg bg-white/10 border border-[#E6B85C]/40 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F5D58E]">
                          <span>
                            Confirme seu e-mail ({user.email}) pelo link enviado para proteger sua
                            conta.
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <button
                              type="button"
                              onClick={handleResendVerification}
                              disabled={resendingVerification}
                              className="font-semibold text-white hover:underline disabled:opacity-50"
                            >
                              {resendingVerification ? 'Enviando...' : 'Reenviar e-mail'}
                            </button>
                            <button
                              type="button"
                              onClick={handleRefreshVerification}
                              className="font-semibold text-[#E6B85C] hover:underline"
                            >
                              Já confirmei
                            </button>
                          </div>
                        </div>
                      )}

                      {verificationNotice && (
                        <p className="text-xs text-[#7CE6DB]">{verificationNotice}</p>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 items-start">
                      <div>
                        <p className="text-xs font-semibold text-[#E6B85C]">
                          01. Especialistas Reais
                        </p>
                        <p className="mt-1 text-xs text-[#D6C9EA] leading-relaxed">
                          Consultores verificados em Tarot, Baralho Cigano, Astrologia e Runas.
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#E6B85C]">
                          02. 5 Canais ao Vivo
                        </p>
                        <p className="mt-1 text-xs text-[#D6C9EA] leading-relaxed">
                          Atendimento por Chat, Áudio, Vídeo, Resposta por E-mail e WhatsApp.
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#E6B85C]">
                          03. Pacotes por Minutos
                        </p>
                        <p className="mt-1 text-xs text-[#D6C9EA] leading-relaxed">
                          Escolha seu pacote de minutos; o tempo só inicia quando você entra na sala.
                        </p>
                      </div>
                      <div className="flex flex-col items-start gap-2">
                        <p className="text-xs font-semibold text-[#E6B85C]">
                          04. Pagamento Exclusivo PIX
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-[#D6C9EA]">
                          <button
                            type="button"
                            onClick={() => openAuthModal('register', 'consulente')}
                            className="font-semibold text-white hover:underline"
                          >
                            Criar conta grátis
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={handleLoginWithGmail}
                            disabled={authLoading}
                            className="hover:text-white hover:underline disabled:opacity-60"
                          >
                            {authLoading ? 'Conectando...' : 'Entrar com Gmail'}
                          </button>
                        </div>
                        {authError && <p className="text-[11px] text-[#FCA5A5]">{authError}</p>}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Band 1: Storefront Specialists Grid + #pacotes + #consultas */}
            <CartomantesDirectory
              user={user}
              userName={profileName}
              isAdmin={isAdmin}
              consultations={consultations}
              feedbacks={cartomanteFeedbacks}
              paymentOrders={paymentOrders}
              receivedPaymentOrders={receivedPaymentOrders}
              unreadIds={unreadIds}
              browserPermission={browserPermission}
              onEnableBrowserNotifications={handleEnableBrowserNotifications}
              onOpenSession={handleOpenSession}
              onRequireLogin={() => openAuthModal('login', 'consulente')}
              onStartConsultationCheckout={(pending) => {
                if (!user) {
                  openAuthModal('login', 'consulente');
                  return;
                }
                setCheckoutState({ pendingConsultation: pending });
              }}
              onCartomantesLoaded={setCartomantesList}
              onEvaluateCartomante={handleEvaluateCartomante}
              searchQuery={cartomanteSearchQuery}
              onSearchQueryChange={setCartomanteSearchQuery}
              externalSpecialtyFilter={heroSpecialtyRequest}
              externalGuideSelection={supportGuideSelection}
              onGoToWorkWithUs={() => navigateToSection('#trabalhe-conosco')}
              isCartomanteUser={isCartomanteUser}
              myCartomante={myCartomante}
              onOpenPayoutSettings={() => setPayoutModalOpen(true)}
              onOpenCartomantePanel={() => {
                setActiveView('cartomante');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              unreadStaffChatCount={unreadStaffChatCount}
              onOpenStaffChat={() => {
                markStaffChatRead();
                setStaffChatOpen(true);
              }}
            />

            {/* Band 2: Como Funciona & Sabedoria Lunar (#como-funciona) */}
            <section
              id="como-funciona"
              className="py-16 md:py-20 bg-[#0D071E]/46 dark:bg-[#080414]/58 border-y border-white/12 scroll-mt-20"
            >
              <div className="max-w-6xl mx-auto px-6 space-y-12">
                <div>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center mb-8">
                    <div className="lg:col-span-7">
                      <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#E6B85C] mb-2">
                        Passo a Passo do Atendimento
                      </p>
                      <h2 className="font-display text-3xl md:text-4xl font-semibold text-white text-balance">
                        Como funciona sua consulta online no Cartomantes 24h
                      </h2>
                      <p className="mt-3 text-sm text-[#D8CBEA] leading-relaxed max-w-xl">
                        Escolha seu especialista, realize o PIX direto na chave da cartomante e
                        entre na sala privativa cronometrada assim que o pagamento for liberado.
                      </p>
                    </div>

                    <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-white/15 h-44 sm:h-48 bg-[#120A20]">
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setBrandingModalOpen(true)}
                          className="absolute top-3 right-3 z-10 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#160E24]/85 backdrop-blur-sm text-white text-[11px] font-medium border border-white/20 hover:bg-[#6D3EC2] transition-colors"
                        >
                          <Camera className="w-3 h-3" />
                          <span>Trocar Imagem</span>
                        </button>
                      )}
                      <SafeImage
                        src={siteBranding.howItWorksImageUrl || HOW_IT_WORKS_SANCTUARY_IMAGE}
                        fallbackSrc={HOW_IT_WORKS_SANCTUARY_IMAGE}
                        alt="Altar sagrado de Tarot com cartas iluminadas à luz de velas"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="bg-white rounded-xl border border-[#E3D9EE] p-6">
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B07D16] mb-2">
                        01. Escolha seu Especialista
                      </p>
                      <h3 className="font-display text-2xl font-semibold text-[#241738] mb-2">
                        Filtre por Oráculo e Canal
                      </h3>
                      <p className="text-sm text-[#5C4D73] leading-relaxed">
                        Compare experiência, avaliações reais de consulentes e tarifa por minuto em
                        Tarot, Baralho Cigano, Astrologia, Vidência, Numerologia ou Runas.
                      </p>
                    </div>

                    <div className="bg-white rounded-xl border border-[#E3D9EE] p-6">
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B07D16] mb-2">
                        02. Pacote &amp; Pagamento PIX
                      </p>
                      <h3 className="font-display text-2xl font-semibold text-[#241738] mb-2">
                        Pagamento Exclusivo via PIX
                      </h3>
                      <p className="text-sm text-[#5C4D73] leading-relaxed">
                        Contrate por minutos, pacotes de 15, 30 ou 60 minutos com bônus, perguntas
                        objetivas ou Jogo Completo direto na chave PIX da cartomante.
                      </p>
                    </div>

                    <div className="bg-white rounded-xl border border-[#E3D9EE] p-6">
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B07D16] mb-2">
                        03. Liberação &amp; Tempo em Sala
                      </p>
                      <h3 className="font-display text-2xl font-semibold text-[#241738] mb-2">
                        Chat, Áudio, E-mail ou Vídeo
                      </h3>
                      <p className="text-sm text-[#5C4D73] leading-relaxed">
                        Assim que a cartomante confirmar o PIX, você entra na sala privativa, o
                        relógio do pacote começa a rodar e fecha ao término do tempo.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Ciclo Lunar & Respeito a Todas as Tradições */}
                <div className="bg-white border border-[#E3D9EE] rounded-xl p-6 md:p-8">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                    <div className="lg:col-span-5 space-y-3">
                      <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#B07D16]">
                        Ciclo Lunar · Magia e Oráculo
                      </p>
                      <h3 className="font-display text-2xl md:text-3xl font-semibold text-[#241738] text-balance">
                        {currentMoonPhase.name} · {currentOracleSeason.name}
                      </h3>
                      <p className="text-xs font-medium text-[#1C7C74]">
                        {currentMoonPhase.energy} · {currentOracleSeason.seasonLabel}
                      </p>
                      <p className="text-sm text-[#5C4D73] leading-relaxed">
                        {currentMoonPhase.ritualFocus}. Energia do ciclo:{' '}
                        {currentOracleSeason.elementFocus}.
                      </p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => navigateToSection('#radio')}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#B07D16]/45 bg-[#FDF8EC] text-[#8C5F0B] text-xs font-medium hover:border-[#B07D16] transition-colors whitespace-nowrap"
                        >
                          <Radio className="w-3.5 h-3.5 shrink-0" />
                          <span>Ouvir Rádio Sagrada &amp; Frequências</span>
                        </button>
                      </div>
                    </div>

                    <div className="lg:col-span-7 border-t lg:border-t-0 lg:border-l border-[#E3D9EE] pt-5 lg:pt-0 lg:pl-8">
                      <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#6D3EC2]">
                        Acolhimento e Respeito a Todas as Tradições
                      </p>
                      <p className="mt-1.5 text-sm text-[#5C4D73] leading-relaxed">
                        Nosso portal une a tradição dos oráculos e da espiritualidade à convivência
                        fraterna com diferentes fés — com ética, escuta e acolhimento.
                      </p>
                      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                        {INTERFAITH_SANCTUARY_PATHS.map((path) => (
                          <div key={path.name} className="pt-2.5 border-t border-[#ECE4F5]">
                            <p className="text-xs font-semibold text-[#241738]">{path.name}</p>
                            <p className="text-xs text-[#5C4D73] mt-0.5 leading-relaxed">
                              {path.focus}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Band 3: Real Client Testimonials (#avaliacoes) */}
            <div className="bg-[#0A0518]/38 dark:bg-[#070312]/52 border-b border-white/12">
              <CartomanteFeedbackSection
                user={user}
                userName={profileName}
                userPhoto={profilePhoto}
                userSign={profileSign}
                isAdmin={isAdmin}
                cartomantes={cartomantesList}
                consultations={consultations}
                feedbacks={cartomanteFeedbacks}
                preselectedCartomanteId={feedbackPreselect.guideId}
                preselectedChannel={feedbackPreselect.channel}
                preselectedConsultationId={feedbackPreselect.consultationId}
                onRequireLogin={() => openAuthModal('login', 'consulente')}
                onViewAuthorProfile={handleViewAuthorProfile}
              />
            </div>

            {/* Band 4: Cohesive 5-Tab Portal Showcase (#portal-experiencias) */}
            <section
              id="portal-experiencias"
              className="py-16 md:py-20 bg-[#0D071E]/46 dark:bg-[#080414]/58 scroll-mt-20"
            >
              <div className="max-w-6xl mx-auto px-6">
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
                  <div className="max-w-2xl">
                    <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#E6B85C] mb-2">
                      Universo Cartomantes 24h
                    </p>
                    <h2 className="font-display text-3xl md:text-4xl font-semibold text-white text-balance">
                      Comunidade, Rádio Sagrada, Conexões &amp; Parcerias
                    </h2>
                    <p className="mt-2.5 text-sm text-[#D8CBEA] leading-relaxed">
                      Alterne entre os espaços do portal sem sair da página. A Rádio Sagrada
                      continua tocando no reprodutor inferior mesmo quando você navega por outras
                      abas.
                    </p>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Espaços do Portal Cartomantes 24h"
                    className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#EFE9F7] border border-[#E3D9EE] rounded-xl"
                  >
                    {(
                      [
                        { id: 'comunidade', label: 'Comunidade', icon: Sparkles },
                        { id: 'radio', label: 'Rádio Sagrada 24h', icon: Radio },
                        { id: 'alma-gemea', label: 'Alma Gêmea', icon: Heart },
                        { id: 'presenca', label: 'Perfis & Membros', icon: Users },
                        { id: 'trabalhe-conosco', label: 'Trabalhe Conosco', icon: UserPlus },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => {
                      const active = activePortalTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setActivePortalTab(id)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-white text-[#241738] shadow-sm font-semibold'
                              : 'text-[#5C4D73] hover:text-[#241738]'
                          }`}
                        >
                          <Icon
                            className={`w-3.5 h-3.5 ${active ? 'text-[#6D3EC2]' : 'text-[#7D6E96]'}`}
                          />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Active Portal Tab Content */}
                <div className="rounded-2xl bg-white border border-[#E3D9EE] overflow-hidden">
                  {activePortalTab === 'comunidade' && (
                    <CommunitySection
                      user={user}
                      isAdmin={isAdmin}
                      userPhoto={profilePhoto}
                      userName={profileName}
                      userSign={profileSign}
                      isCartomanteUser={isCartomanteUser}
                      canCartomantePublishCommunity={canCartomantePublishCommunity}
                      myCartomanteId={myCartomanteId}
                      bannerImageUrl={siteBranding.communityImageUrl}
                      onRequireLogin={() => openAuthModal('login', 'consulente')}
                      onOpenMyProfile={() => setProfileModalOpen(true)}
                      onViewAuthorProfile={handleViewAuthorProfile}
                    />
                  )}

                  {activePortalTab === 'radio' && (
                    <SacredRadioSection
                      user={user}
                      isAdmin={isAdmin}
                      siteBranding={siteBranding}
                      stations={radioStations}
                      currentStation={currentRadioStation}
                      isPlaying={isRadioPlaying}
                      volume={radioVolume}
                      isMuted={radioMuted}
                      ambienceMode={radioAmbience}
                      sleepMinutes={sleepMinutes}
                      sleepSecondsLeft={sleepSecondsLeft}
                      streamStatus={radioStreamStatus}
                      spectrumBars={spectrumBars}
                      isSpeakingMantra={isSpeakingMantra}
                      speechNotice={radioSpeechNotice}
                      isShuffled={isRadioShuffled}
                      favoriteIds={favoriteRadioIds}
                      onSelectStation={handleSelectRadioStation}
                      onTogglePlay={handleToggleRadioPlay}
                      onPrev={handlePrevRadioStation}
                      onNext={handleNextRadioStation}
                      onToggleShuffle={handleToggleRadioShuffle}
                      onChangeVolume={handleChangeRadioVolume}
                      onToggleMute={handleToggleRadioMute}
                      onChangeAmbience={handleChangeRadioAmbience}
                      onSetSleepTimer={handleSetSleepTimer}
                      onToggleFavorite={handleToggleFavoriteRadio}
                      onToggleSpeakMantra={handleToggleSpeakMantra}
                    />
                  )}

                  {activePortalTab === 'alma-gemea' && (
                    <SoulmateMatchSection
                      user={user}
                      userName={profileName}
                      userPhoto={profilePhoto}
                      userSign={profileSign}
                      soundEnabled={soundEnabled}
                      bannerImageUrl={siteBranding.soulmateImageUrl}
                      onRequireLogin={() => openAuthModal('login', 'consulente')}
                      onViewMemberProfile={handleViewAuthorProfile}
                    />
                  )}

                  {activePortalTab === 'presenca' && (
                    <AccessDatabaseSection
                      user={user}
                      isAdmin={isAdmin}
                      activeLogId={activeLogId}
                      onRequireLogin={() => openAuthModal('login', 'consulente')}
                      onLogoutAndRecordExit={handleLogoutAndRecordExit}
                      onOpenMyProfile={() => setProfileModalOpen(true)}
                      onSelectMember={(member) => setViewedMember(member)}
                    />
                  )}

                  {activePortalTab === 'trabalhe-conosco' && (
                    <WorkWithUsSection
                      user={user}
                      isAdmin={isAdmin}
                      userPhoto={profilePhoto}
                      userName={profileName}
                      onRequireLogin={() => openAuthModal('login', 'consulente')}
                    />
                  )}
                </div>
              </div>
            </section>

            {/* Band 5: Sacred Images Gallery (#galeria) */}
            <section
              id="galeria"
              className="py-16 md:py-20 bg-[#0A0518]/38 dark:bg-[#070312]/52 border-t border-white/12 scroll-mt-20"
            >
              <div className="max-w-6xl mx-auto px-6">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
                  <div className="max-w-2xl">
                    <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#E6B85C] mb-2">
                      Altares, Oráculos &amp; Artes do Santuário
                    </p>
                    <h2 className="font-display text-3xl md:text-4xl font-semibold text-white text-balance">
                      Galeria Sagrada de Imagens
                    </h2>
                    <p className="mt-2.5 text-sm text-[#D8CBEA] leading-relaxed">
                      Conheça as mesas reais de Tarot, Baralho Cigano, Runas, Cristais e rituais de
                      luz do portal Cartomantes 24h. Clique em qualquer imagem para ampliar.
                    </p>
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setBrandingModalOpen(true)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] transition-colors self-start shrink-0"
                    >
                      <ImageIcon className="w-4 h-4" />
                      <span>Enviar Fotos / Gerenciar Galeria (ADM)</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {(siteBranding.galleryImages && siteBranding.galleryImages.length > 0
                    ? siteBranding.galleryImages
                    : DEFAULT_SITE_GALLERY_IMAGES
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setGalleryLightboxItem(item)}
                      className="group text-left rounded-2xl overflow-hidden bg-white/95 border border-[#E3D9EE] shadow-md hover:border-[#B07D16] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6B85C]"
                    >
                      <div className="relative aspect-[4/3] overflow-hidden bg-[#120A20]">
                        <SafeImage
                          src={item.url}
                          alt={item.caption || 'Imagem do Santuário Cartomantes 24h'}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        <span className="absolute top-3 right-3 inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#160E24]/75 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                          <Maximize2 className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="px-4 py-3.5 flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-[#241738] line-clamp-1">
                          {item.caption || 'Imagem do Santuário Cartomantes 24h'}
                        </p>
                        <span className="text-[11px] font-medium text-[#6D3EC2] shrink-0">
                          Ampliar
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Deep Nocturnal Editorial Website Footer */}
      <footer className="relative z-10 border-t border-white/12 bg-[#090517]/78 backdrop-blur-sm text-[#D6C9EA] pt-14 pb-10">
        <div className="max-w-6xl mx-auto px-6 space-y-10">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-10">
            {/* Column 1: Portal Brand & Google Participation Disclosure */}
            <div className="md:col-span-5 space-y-4">
              <div>
                <div className="inline-flex items-center gap-2.5 font-display text-2xl font-semibold text-white">
                  <SafeImage
                    src={siteBranding.brandPhotoUrl || DEFAULT_BRAND_LOGO_IMAGE}
                    fallbackSrc={DEFAULT_BRAND_LOGO_IMAGE}
                    alt="Logo Cartomantes 24h"
                    className="w-8 h-8 rounded-full object-cover border border-[#E6B85C]/75 bg-[#0D0817] shrink-0"
                  />
                  <span>Cartomantes 24h</span>
                </div>
                <p className="text-xs text-[#C9BDD9] mt-2 leading-relaxed max-w-md">
                  Portal brasileiro de cartomancia, Tarot, Baralho Cigano, Astrologia, comunidade
                  espiritual e Rádio Sagrada 24 horas com pagamento exclusivo via PIX e pacotes por
                  minutos cronometrados.
                </p>
              </div>

              <div className="rounded-xl bg-white/5 border border-white/15 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Globe className="w-3.5 h-3.5 text-[#E6B85C] shrink-0" />
                  <span>Divulgação de Publicação &amp; Participação Google</span>
                </div>
                <p className="text-[11px] text-[#C9BDD9] leading-relaxed">
                  Esta publicação participa do ecossistema Google (Google AdSense para anúncios,
                  Pesquisa Google com dados estruturados Schema.org, autenticação Google/Gmail via
                  Firebase e Google Analytics).
                </p>
                <button
                  type="button"
                  onClick={() => setDisclosureModalTab('google')}
                  className="text-[11px] font-semibold text-[#E6B85C] hover:underline"
                >
                  Ler Declaração de Participação Google &amp; Anúncios →
                </button>
              </div>
            </div>

            {/* Column 2: Website Navigation */}
            <div className="md:col-span-3 space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E6B85C]">
                Explorar o Portal
              </p>
              <nav
                aria-label="Links do rodapé"
                className="flex flex-col items-start gap-2 text-xs font-medium text-[#D6C9EA]"
              >
                <a
                  href="#inicio"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#inicio');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Início do Portal
                </a>
                <a
                  href="#cartomantes"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#cartomantes');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Especialistas Online 24h
                </a>
                <a
                  href="#pacotes"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#pacotes');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Planos &amp; Pacotes c/ Bônus
                </a>
                <a
                  href="#avaliacoes"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#avaliacoes');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Avaliações de Atendimento
                </a>
                <a
                  href="#comunidade"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#comunidade');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Comunidade Espiritual
                </a>
                <a
                  href="#radio"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#radio');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Rádio Sagrada 24h
                </a>
                <a
                  href="#alma-gemea"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#alma-gemea');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Alma Gêmea
                </a>
                <a
                  href="#presenca"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#presenca');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Perfis &amp; Membros
                </a>
                <a
                  href="#galeria"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#galeria');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Galeria Sagrada de Imagens
                </a>
                <a
                  href="#trabalhe-conosco"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToSection('#trabalhe-conosco');
                  }}
                  className="hover:text-white hover:underline transition-colors"
                >
                  Divulgue / Trabalhe Conosco
                </a>
                <a
                  href="https://www.facebook.com/profile.php?id=61572153489935"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[#E6B85C] hover:underline transition-colors pt-0.5"
                >
                  <span>Lives no Facebook · Cartomante 24h</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('admin');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="text-[#E6B85C] font-semibold hover:underline pt-1"
                  >
                    Painel do Admin
                  </button>
                )}
              </nav>
            </div>

            {/* Column 3: Publication Transparency, Privacy & Terms */}
            <div className="md:col-span-4 space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E6B85C]">
                Publicação, Privacidade &amp; Termos
              </p>
              <div className="flex flex-col items-start gap-2 text-xs font-medium text-[#D6C9EA]">
                <button
                  type="button"
                  onClick={() => setDisclosureModalTab('divulgacao')}
                  className="hover:text-white hover:underline transition-colors text-left"
                >
                  Sobre o Portal &amp; Divulgação Editorial
                </button>
                <button
                  type="button"
                  onClick={() => setDisclosureModalTab('google')}
                  className="hover:text-white hover:underline transition-colors text-left"
                >
                  Participação Google, Cookies &amp; Anúncios
                </button>
                <button
                  type="button"
                  onClick={() => setDisclosureModalTab('privacidade')}
                  className="hover:text-white hover:underline transition-colors text-left"
                >
                  Política de Privacidade (LGPD)
                </button>
                <button
                  type="button"
                  onClick={() => setDisclosureModalTab('termos')}
                  className="hover:text-white hover:underline transition-colors text-left"
                >
                  Termos de Uso &amp; Responsabilidade
                </button>
                <PWAInstallButton variant="footer" />
              </div>
              <p className="text-[11px] text-[#B0A1C8] leading-relaxed pt-1">
                Atendimento espiritual e cultural para maiores de 18 anos. Não substitui
                acompanhamento médico, psicológico ou jurídico.
              </p>
            </div>
          </div>

          {/* Bottom Legal & Google Publication Attribution Strip */}
          <div className="pt-6 border-t border-white/15 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[11px] text-[#B0A1C8]">
            <p>
              © {new Date().getFullYear()} Cartomantes 24h · cartomante24horas.com · Todos os
              direitos reservados.
            </p>
            <p>
              Publicação integrada com Pesquisa Google, Firebase &amp; Google Analytics.
            </p>
          </div>
        </div>
      </footer>

      <NotificationCenter
        isSignedIn={Boolean(user)}
        toasts={toasts}
        unreadCount={unreadIds.size}
        broadcastToasts={broadcastToasts}
        unreadBroadcasts={unreadBroadcasts}
        soundEnabled={soundEnabled}
        browserPermission={browserPermission}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        onEnableBrowserNotifications={handleEnableBrowserNotifications}
        onDismissToast={(toastId) =>
          setToasts((prev) => prev.filter((item) => item.id !== toastId))
        }
        onOpenToast={handleOpenToastConsultation}
        onOpenLatestUnread={handleOpenLatestUnread}
        onDismissBroadcastToast={(toastId, broadcastId) => {
          setBroadcastToasts((prev) => prev.filter((item) => item.id !== toastId));
          if (broadcastId) {
            markBroadcastAsRead(broadcastId);
          }
        }}
        onMarkBroadcastRead={markBroadcastAsRead}
        onMarkAllBroadcastsRead={markAllBroadcastsAsRead}
        onNavigateSection={navigateToSection}
      />

      {hasStartedRadio && (
        <SacredRadioMiniPlayer
          station={currentRadioStation}
          radioImageUrl={
            siteBranding.radioImageUrl || RADIO_SANCTUARY_IMAGE || siteBranding.heroImageUrl
          }
          isPlaying={isRadioPlaying}
          isMuted={radioMuted}
          spectrumBars={spectrumBars}
          sleepSecondsLeft={sleepSecondsLeft}
          onTogglePlay={handleToggleRadioPlay}
          onToggleMute={handleToggleRadioMute}
          onPrev={handlePrevRadioStation}
          onNext={handleNextRadioStation}
          onGoToRadio={() => navigateToSection('#radio')}
          onClose={() => {
            sacredRadioAudio.pause();
            setIsRadioPlaying(false);
            setIsSpeakingMantra(false);
            setHasStartedRadio(false);
          }}
        />
      )}

      {user && liveSession && (
        <LiveSessionModal
          user={user}
          userName={profileName}
          isAdmin={isAdmin}
          session={liveSession.session}
          initialMode={liveSession.mode}
          soundEnabled={soundEnabled}
          onClose={() => setLiveSession(null)}
        />
      )}

      {user && profileModalOpen && (
        <UserProfileModal
          user={user}
          currentName={profileName || user.displayName || ''}
          currentPhoto={profilePhoto || user.photoURL || ''}
          currentBio={profileBio}
          currentSign={profileSign}
          roleLabel={
            isAdmin ? 'Administrador' : isCartomanteUser ? 'Cartomante' : 'Membro do Santuário'
          }
          onClose={() => setProfileModalOpen(false)}
          onSaved={({ displayName, photoURL, bio, sign }) => {
            setProfileName(displayName);
            setProfilePhoto(photoURL);
            setProfileBio(bio);
            setProfileSign(sign);
            setViewedMember((prev) =>
              prev && prev.uid === user.uid
                ? {
                    ...prev,
                    displayName,
                    photoURL: photoURL || undefined,
                    bio: bio || undefined,
                    sign: sign || undefined,
                  }
                : prev
            );
          }}
        />
      )}

      {viewedMember && (
        <MemberProfileViewModal
          member={viewedMember}
          currentUser={user}
          isAdmin={isAdmin}
          currentUserName={profileName || user?.displayName || ''}
          currentUserPhoto={profilePhoto || user?.photoURL || ''}
          currentUserSign={profileSign}
          isOwnProfile={Boolean(user && user.uid === viewedMember.uid)}
          linkedCartomante={
            cartomantesList.find((c) => c.ownerUid === viewedMember.uid) || null
          }
          onClose={() => {
            setViewedMember(null);
            if (typeof window !== 'undefined' && window.location.search.includes('perfil=')) {
              window.history.replaceState(null, '', window.location.pathname);
            }
          }}
          onEditOwnProfile={() => setProfileModalOpen(true)}
          onAdminEditProfile={() => setAdminEditTarget(viewedMember)}
          onBioUpdated={(nextBio) => {
            setProfileBio(nextBio);
            setViewedMember((prev) =>
              prev && user && prev.uid === user.uid
                ? { ...prev, bio: nextBio || undefined }
                : prev
            );
          }}
          onSwitchMember={handleViewAuthorProfile}
          onRequireLogin={() => openAuthModal('login', 'consulente')}
        />
      )}

      {user && isAdmin && adminEditTarget && (
        <UserProfileModal
          user={user}
          targetUid={adminEditTarget.uid}
          currentName={adminEditTarget.displayName}
          currentPhoto={adminEditTarget.photoURL || ''}
          currentBio={adminEditTarget.bio || ''}
          currentSign={adminEditTarget.sign || ''}
          roleLabel="Edição Administrativa"
          onClose={() => setAdminEditTarget(null)}
          onSaved={({ displayName, photoURL, bio, sign }) => {
            if (adminEditTarget.uid === user.uid) {
              setProfileName(displayName);
              setProfilePhoto(photoURL);
              setProfileBio(bio);
              setProfileSign(sign);
            }
            setViewedMember((prev) =>
              prev && prev.uid === adminEditTarget.uid
                ? {
                    ...prev,
                    displayName,
                    photoURL: photoURL || undefined,
                    bio: bio || undefined,
                    sign: sign || undefined,
                  }
                : prev
            );
          }}
        />
      )}

      {user && isAdmin && brandingModalOpen && (
        <SiteBrandingModal
          user={user}
          isAdmin={isAdmin}
          branding={siteBranding}
          onClose={() => setBrandingModalOpen(false)}
        />
      )}

      {disclosureModalTab && (
        <FooterDisclosureModal
          initialTab={disclosureModalTab}
          onClose={() => setDisclosureModalTab(null)}
          onNavigateSection={navigateToSection}
        />
      )}

      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          initialRole={authModalRole}
          openProfileAfterLogin={openProfileAfterAuth}
          onClose={() => {
            setAuthModalMode(null);
            setOpenProfileAfterAuth(false);
          }}
          onAuthValidationStart={() => {
            roleValidationInProgressRef.current = true;
          }}
          onAuthValidationEnd={() => {
            roleValidationInProgressRef.current = false;
          }}
          onGoToWorkWithUs={() => navigateToSection('#trabalhe-conosco')}
          onAuthenticated={async (authenticatedUser, preferredDisplayName, authenticatedRole) => {
            setUser(authenticatedUser);
            setAuthReady(true);
            await recordUserEntry(authenticatedUser, preferredDisplayName);

            if (authenticatedRole === 'admin') {
              setActiveView('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } else if (authenticatedRole === 'cartomante') {
              setActiveView('site');
              navigateToSection('#cartomantes');
            } else if (openProfileAfterAuth) {
              let nextProfile: MemberProfileViewData = {
                uid: authenticatedUser.uid,
                displayName:
                  preferredDisplayName || authenticatedUser.displayName || 'Visitante',
                photoURL: authenticatedUser.photoURL || undefined,
                status: 'online',
              };
              try {
                const snap = await getDoc(doc(db, 'presence', authenticatedUser.uid));
                if (snap.exists()) {
                  const data = snap.data();
                  nextProfile = {
                    uid: authenticatedUser.uid,
                    displayName: String(data.displayName || nextProfile.displayName),
                    photoURL: data.photoURL ? String(data.photoURL) : nextProfile.photoURL,
                    bio: data.bio ? String(data.bio) : undefined,
                    sign: data.sign ? (data.sign as ZodiacSign) : undefined,
                    status: 'online',
                    lastEntryAt: data.lastEntryAt || null,
                    lastExitAt: data.lastExitAt || null,
                  };
                }
              } catch {
                // fallback to basic authenticated profile
              }
              setViewedMember(nextProfile);
            }
            setOpenProfileAfterAuth(false);
          }}
        />
      )}

      {user && (isAdmin || isCartomanteUser) && staffChatOpen && (
        <StaffChatModal
          user={user}
          isAdmin={isAdmin}
          myCartomante={myCartomante}
          staffAccessReady={isAdmin || staffAccessReady}
          userName={profileName || user.displayName || ''}
          userPhoto={profilePhoto || user.photoURL || ''}
          cartomantesCount={cartomantesList.length}
          soundEnabled={soundEnabled}
          onMessagesRead={markStaffChatRead}
          onClose={() => {
            markStaffChatRead();
            setStaffChatOpen(false);
          }}
        />
      )}

      {user && checkoutState && (
        <AstroCheckoutModal
          user={user}
          userName={profileName || user.displayName || 'Consulente'}
          existingOrders={paymentOrders}
          pendingConsultation={checkoutState.pendingConsultation}
          onClose={() => setCheckoutState(null)}
          onSuccess={({ order, consultationCreated }) => {
            setPaymentOrders((prev) => [
              order,
              ...prev.filter((item) => item.id !== order.id),
            ]);
            setCheckoutState(null);

            setClientConsultations((prev) =>
              prev.some((c) => c.id === consultationCreated.id)
                ? prev
                : [consultationCreated, ...prev]
            );

            const replyNote = consultationCreated.replyEmail
              ? ` A resposta será enviada para ${consultationCreated.replyEmail}.`
              : '';
            const guide = cartomantesListRef.current.find(
              (g) => g.id === consultationCreated.cartomanteId
            );
            const msg = encodeURIComponent(
              `Olá ${consultationCreated.cartomanteName}, acabei de enviar meu PIX (${order.id}) para ${consultationCreated.modality} sobre: ${consultationCreated.topic}`
            );
            const waHref = guide?.whatsappLink
              ? `${guide.whatsappLink}${guide.whatsappLink.includes('?') ? '&' : '?'}text=${msg}`
              : undefined;
            setCheckoutSuccessBanner({
              message: `Pedido PIX ${order.id} enviado (${formatBRL(order.amountBRL)})! Aguardando ${consultationCreated.cartomanteName} confirmar o recebimento na conta dela para liberar a sala.${replyNote}`,
              ...(consultationCreated.channel === 'whatsapp' && waHref ? { whatsappUrl: waHref } : {}),
            });
          }}
        />
      )}

      {user && myCartomante && payoutModalOpen && (
        <CartomantePayoutModal
          user={user}
          cartomante={myCartomante}
          onClose={() => setPayoutModalOpen(false)}
        />
      )}

      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Voltar ao topo da página"
          title="Voltar ao topo"
          className={`fixed left-4 z-30 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#160E24]/90 text-white border border-white/20 text-xs font-medium shadow-lg hover:bg-[#6D3EC2] transition-colors ${
            hasStartedRadio ? 'bottom-24' : 'bottom-5'
          }`}
        >
          <ArrowUp className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Topo</span>
        </button>
      )}

      {activeView === 'site' && !liveSession && (
        <SupportChatWidget
          cartomantes={cartomantesList}
          pricing={sitePricing}
          raiseForNotificationBar={
            unreadBroadcasts.length > 0 ||
            broadcastToasts.length > 0 ||
            (Boolean(user) &&
              (toasts.length > 0 || unreadIds.size > 0 || browserPermission === 'default'))
          }
          onSelectSpecialist={handleSelectSupportGuide}
          onFilterSpecialty={(specialty) => handleSelectHeroSpecialty(specialty)}
          onNavigateSection={navigateToSection}
        />
      )}

      {galleryLightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-[#0D0817]/88 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={galleryLightboxItem.caption || 'Visualização de imagem da galeria'}
          onClick={() => setGalleryLightboxItem(null)}
        >
          <div
            className="relative w-full max-w-3xl bg-[#160E24] border border-white/20 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setGalleryLightboxItem(null)}
              aria-label="Fechar visualização"
              className="absolute top-3.5 right-3.5 z-10 p-2 rounded-full bg-[#0D0817]/80 text-white hover:bg-[#6D3EC2] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <SafeImage
              src={galleryLightboxItem.url}
              alt={galleryLightboxItem.caption || 'Imagem do Santuário'}
              className="w-full max-h-[76vh] object-contain bg-[#0D0817]"
            />
            {galleryLightboxItem.caption && (
              <div className="px-5 py-3.5 border-t border-white/15 bg-[#120A20] text-sm text-[#EAE2F8]">
                {galleryLightboxItem.caption}
              </div>
            )}
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
