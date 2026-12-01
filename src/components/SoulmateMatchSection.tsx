import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  Edit3,
  Heart,
  MapPin,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Send,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, logFirestoreError, OperationType } from '../firebase';
import { SOULMATE_SANCTUARY_IMAGE } from '../data/mysticData';
import { playNotificationChime } from '../utils/notificationSound';
import { SafeImage } from './SafeImage';

type ZodiacSign =
  | 'Áries'
  | 'Touro'
  | 'Gêmeos'
  | 'Câncer'
  | 'Leão'
  | 'Virgem'
  | 'Libra'
  | 'Escorpião'
  | 'Sagitário'
  | 'Capricórnio'
  | 'Aquário'
  | 'Peixes';

type ZodiacElement = 'Fogo' | 'Terra' | 'Ar' | 'Água';
type SoulmateIntention =
  | 'Alma Gêmea'
  | 'Conexão Espiritual'
  | 'Amizade Mística'
  | 'Relacionamento Sério';

interface SoulmateProfileRecord {
  id: string;
  uid: string;
  displayName: string;
  photoURL?: string;
  sign: ZodiacSign;
  element: ZodiacElement;
  intention: SoulmateIntention;
  cityOrRegion: string;
  bio: string;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface SoulmateSwipeRecord {
  id: string;
  fromUid: string;
  toUid: string;
  action: 'like' | 'pass';
  createdAt?: Timestamp | null;
}

interface SoulmateMatchRecord {
  id: string;
  user1Uid: string;
  user2Uid: string;
  user1Name: string;
  user2Name: string;
  user1Photo?: string;
  user2Photo?: string;
  compatibilityScore: number;
  lastMessageText?: string;
  lastMessageSenderUid?: string;
  lastMessageAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface SoulmateMessageRecord {
  id: string;
  uid: string;
  matchUser1Uid: string;
  matchUser2Uid: string;
  senderName: string;
  senderPhoto?: string;
  text: string;
  createdAt?: Timestamp | null;
}

interface SoulmateMatchSectionProps {
  user: User | null;
  userName: string;
  userPhoto: string;
  userSign?: ZodiacSign | '';
  soundEnabled: boolean;
  onRequireLogin: () => void;
  onViewMemberProfile: (uid: string, fallbackName: string, fallbackPhoto?: string) => void;
  bannerImageUrl?: string;
}

const SIGN_ELEMENTS: Record<ZodiacSign, ZodiacElement> = {
  Áries: 'Fogo',
  Leão: 'Fogo',
  Sagitário: 'Fogo',
  Touro: 'Terra',
  Virgem: 'Terra',
  Capricórnio: 'Terra',
  Gêmeos: 'Ar',
  Libra: 'Ar',
  Aquário: 'Ar',
  Câncer: 'Água',
  Escorpião: 'Água',
  Peixes: 'Água',
};

const SIGNS = Object.keys(SIGN_ELEMENTS) as ZodiacSign[];
const INTENTIONS: SoulmateIntention[] = [
  'Alma Gêmea',
  'Conexão Espiritual',
  'Relacionamento Sério',
  'Amizade Mística',
];

function computeCompatibility(signA?: ZodiacSign, signB?: ZodiacSign): number {
  if (!signA || !signB) return 86;
  const elA = SIGN_ELEMENTS[signA];
  const elB = SIGN_ELEMENTS[signB];
  const hash =
    (signA.charCodeAt(0) * 7 + signB.charCodeAt(0) * 11 + signA.length + signB.length) % 6;

  if (elA === elB) return 93 + hash;
  const complementary =
    (elA === 'Fogo' && elB === 'Ar') ||
    (elA === 'Ar' && elB === 'Fogo') ||
    (elA === 'Terra' && elB === 'Água') ||
    (elA === 'Água' && elB === 'Terra');

  if (complementary) return 90 + hash;
  return 78 + (hash % 8);
}

export const SoulmateMatchSection: React.FC<SoulmateMatchSectionProps> = ({
  user,
  userName,
  userPhoto,
  userSign,
  soundEnabled,
  onRequireLogin,
  onViewMemberProfile,
  bannerImageUrl,
}) => {
  const [subTab, setSubTab] = useState<'descobrir' | 'chat'>('descobrir');
  const [profiles, setProfiles] = useState<SoulmateProfileRecord[]>([]);
  const [onlineUids, setOnlineUids] = useState<Set<string>>(new Set());
  const [sentSwipes, setSentSwipes] = useState<SoulmateSwipeRecord[]>([]);
  const [receivedSwipes, setReceivedSwipes] = useState<SoulmateSwipeRecord[]>([]);
  const [matchesAsUser1, setMatchesAsUser1] = useState<SoulmateMatchRecord[]>([]);
  const [matchesAsUser2, setMatchesAsUser2] = useState<SoulmateMatchRecord[]>([]);

  // Profile editor state
  const [editingProfile, setEditingProfile] = useState(false);
  const [formSign, setFormSign] = useState<ZodiacSign>(userSign || 'Libra');
  const [formIntention, setFormIntention] = useState<SoulmateIntention>('Alma Gêmea');
  const [formCity, setFormCity] = useState('');
  const [formBio, setFormBio] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Swipe / match celebration state
  const [swiping, setSwiping] = useState(false);
  const [celebrationMatch, setCelebrationMatch] = useState<{
    matchId: string;
    partnerName: string;
    partnerPhoto?: string;
    score: number;
  } | null>(null);
  const [intentionFilter, setIntentionFilter] = useState<'Todas' | SoulmateIntention>('Todas');

  // Chat state
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SoulmateMessageRecord[]>([]);
  const [messageDraft, setMessageDraft] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!user) {
      setProfiles([]);
      setOnlineUids(new Set());
      setSentSwipes([]);
      setReceivedSwipes([]);
      setMatchesAsUser1([]);
      setMatchesAsUser2([]);
      return;
    }

    const unsubProfiles = onSnapshot(
      query(collection(db, 'soulmateProfiles'), where('isActive', '==', true), limit(50)),
      (snap) => {
        setProfiles(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SoulmateProfileRecord, 'id'>),
          }))
        );
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'soulmateProfiles')
    );

    const unsubMyOwnProfile = onSnapshot(
      query(collection(db, 'soulmateProfiles'), where('uid', '==', user.uid), limit(1)),
      (snap) => {
        if (!snap.empty) {
          const mine = snap.docs[0].data() as Omit<SoulmateProfileRecord, 'id'>;
          setProfiles((prev) => {
            const exists = prev.some((p) => p.uid === user.uid);
            const full: SoulmateProfileRecord = { id: snap.docs[0].id, ...mine };
            return exists ? prev.map((p) => (p.uid === user.uid ? full : p)) : [full, ...prev];
          });
        }
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'soulmateProfiles')
    );

    const unsubPresence = onSnapshot(
      query(collection(db, 'presence'), where('visibility', '==', 'public'), limit(60)),
      (snap) => {
        const next = new Set<string>();
        snap.docs.forEach((d) => {
          const data = d.data();
          if (data.status === 'online') next.add(String(data.uid || d.id));
        });
        setOnlineUids(next);
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'presence')
    );

    const unsubSentSwipes = onSnapshot(
      query(collection(db, 'soulmateSwipes'), where('fromUid', '==', user.uid), limit(80)),
      (snap) => {
        setSentSwipes(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SoulmateSwipeRecord, 'id'>),
          }))
        );
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'soulmateSwipes')
    );

    const unsubReceivedSwipes = onSnapshot(
      query(collection(db, 'soulmateSwipes'), where('toUid', '==', user.uid), limit(80)),
      (snap) => {
        setReceivedSwipes(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SoulmateSwipeRecord, 'id'>),
          }))
        );
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'soulmateSwipes')
    );

    const unsubMatches1 = onSnapshot(
      query(collection(db, 'soulmateMatches'), where('user1Uid', '==', user.uid), limit(40)),
      (snap) => {
        setMatchesAsUser1(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SoulmateMatchRecord, 'id'>),
          }))
        );
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'soulmateMatches')
    );

    const unsubMatches2 = onSnapshot(
      query(collection(db, 'soulmateMatches'), where('user2Uid', '==', user.uid), limit(40)),
      (snap) => {
        setMatchesAsUser2(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SoulmateMatchRecord, 'id'>),
          }))
        );
      },
      (err) => logFirestoreError(err, OperationType.LIST, 'soulmateMatches')
    );

    return () => {
      unsubProfiles();
      unsubMyOwnProfile();
      unsubPresence();
      unsubSentSwipes();
      unsubReceivedSwipes();
      unsubMatches1();
      unsubMatches2();
    };
  }, [user]);

  const myProfile = useMemo(
    () => (user ? profiles.find((p) => p.uid === user.uid) || null : null),
    [profiles, user]
  );

  useEffect(() => {
    if (myProfile) {
      setFormSign(myProfile.sign);
      setFormIntention(myProfile.intention);
      setFormCity(myProfile.cityOrRegion);
      setFormBio(myProfile.bio);
    } else if (userSign) {
      setFormSign(userSign);
    }
  }, [myProfile, userSign]);

  const matches = useMemo(() => {
    const map = new Map<string, SoulmateMatchRecord>();
    matchesAsUser1.forEach((m) => map.set(m.id, m));
    matchesAsUser2.forEach((m) => map.set(m.id, m));
    return Array.from(map.values()).sort((a, b) => {
      const ta = Math.max(a.lastMessageAt?.toMillis?.() ?? 0, a.createdAt?.toMillis?.() ?? 0);
      const tb = Math.max(b.lastMessageAt?.toMillis?.() ?? 0, b.createdAt?.toMillis?.() ?? 0);
      return tb - ta;
    });
  }, [matchesAsUser1, matchesAsUser2]);

  useEffect(() => {
    if (matches.length > 0 && (!selectedMatchId || !matches.some((m) => m.id === selectedMatchId))) {
      setSelectedMatchId(matches[0].id);
    } else if (matches.length === 0) {
      setSelectedMatchId(null);
    }
  }, [matches, selectedMatchId]);

  const activeMatch = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) || null,
    [matches, selectedMatchId]
  );

  useEffect(() => {
    if (!user || !activeMatch) {
      setMessages([]);
      return;
    }

    const messagesRef = collection(db, 'soulmateMatches', activeMatch.id, 'messages');
    const q =
      user.uid === activeMatch.user1Uid
        ? query(messagesRef, where('matchUser1Uid', '==', user.uid), limit(80))
        : user.uid === activeMatch.user2Uid
          ? query(messagesRef, where('matchUser2Uid', '==', user.uid), limit(80))
          : query(messagesRef, limit(80));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: SoulmateMessageRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SoulmateMessageRecord, 'id'>),
        }));
        items.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
        setMessages(items);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, `soulmateMatches/${activeMatch.id}/messages`);
        setActionError('Não foi possível sincronizar todas as mensagens deste match.');
      }
    );

    return () => unsub();
  }, [user, activeMatch]);

  useEffect(() => {
    if (subTab === 'chat' && messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, subTab]);

  const swipedUids = useMemo(
    () => new Set(sentSwipes.map((s) => s.toUid)),
    [sentSwipes]
  );

  const incomingLikeUids = useMemo(
    () => new Set(receivedSwipes.filter((s) => s.action === 'like').map((s) => s.fromUid)),
    [receivedSwipes]
  );

  const matchedPartnerUids = useMemo(() => {
    if (!user) return new Set<string>();
    const set = new Set<string>();
    matches.forEach((m) => {
      set.add(m.user1Uid === user.uid ? m.user2Uid : m.user1Uid);
    });
    return set;
  }, [matches, user]);

  const pendingAdmirersCount = useMemo(() => {
    let count = 0;
    incomingLikeUids.forEach((uid) => {
      if (!matchedPartnerUids.has(uid)) count += 1;
    });
    return count;
  }, [incomingLikeUids, matchedPartnerUids]);

  const discoverDeck = useMemo(() => {
    if (!user) return [];
    return profiles
      .filter((p) => p.uid !== user.uid && p.isActive && !swipedUids.has(p.uid))
      .filter((p) => (intentionFilter === 'Todas' ? true : p.intention === intentionFilter))
      .sort((a, b) => {
        // Prioritize people who already liked us or are online, without exposing who
        const aOnline = onlineUids.has(a.uid) ? 1 : 0;
        const bOnline = onlineUids.has(b.uid) ? 1 : 0;
        if (aOnline !== bOnline) return bOnline - aOnline;
        return (
          computeCompatibility(myProfile?.sign, b.sign) -
          computeCompatibility(myProfile?.sign, a.sign)
        );
      });
  }, [profiles, user, swipedUids, intentionFilter, onlineUids, myProfile]);

  const currentCandidate = discoverDeck[0] || null;
  const skippedSwipes = useMemo(
    () => sentSwipes.filter((s) => s.action === 'pass'),
    [sentSwipes]
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (!user) {
      onRequireLogin();
      return;
    }

    const cleanCity = formCity.trim().slice(0, 80);
    const cleanBio = formBio.trim().slice(0, 300);
    const safeName = (userName || user.displayName || 'Visitante').trim().slice(0, 120);
    const safePhoto = (userPhoto || user.photoURL || '').slice(0, 100000);

    if (cleanCity.length < 2) {
      setProfileError('Informe sua cidade ou região (mínimo 2 caracteres).');
      return;
    }
    if (cleanBio.length < 5) {
      setProfileError('Escreva uma apresentação espiritual com pelo menos 5 caracteres.');
      return;
    }

    setSavingProfile(true);
    try {
      const ref = doc(db, 'soulmateProfiles', user.uid);
      const payload = {
        uid: user.uid,
        displayName: safeName,
        ...(safePhoto ? { photoURL: safePhoto } : {}),
        sign: formSign,
        element: SIGN_ELEMENTS[formSign],
        intention: formIntention,
        cityOrRegion: cleanCity,
        bio: cleanBio,
        isActive: true,
        updatedAt: serverTimestamp(),
      };

      if (myProfile) {
        await updateDoc(ref, {
          ...payload,
          photoURL: safePhoto ? safePhoto : deleteField(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      setEditingProfile(false);
    } catch (err) {
      setProfileError('Não foi possível salvar seu perfil Alma Gêmea. Tente novamente.');
      try {
        handleFirestoreError(err, OperationType.WRITE, `soulmateProfiles/${user.uid}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleActive = async () => {
    if (!user || !myProfile) return;
    setActionError(null);
    try {
      await updateDoc(doc(db, 'soulmateProfiles', user.uid), {
        isActive: !myProfile.isActive,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setActionError('Não foi possível atualizar o status do seu perfil Alma Gêmea.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `soulmateProfiles/${user.uid}`);
      } catch {
        // Logged
      }
    }
  };

  const handleSwipe = async (target: SoulmateProfileRecord, action: 'like' | 'pass') => {
    if (!user || !myProfile || swiping) return;
    if (swipedUids.has(target.uid)) return;

    setActionError(null);
    setSwiping(true);

    const swipeId = `${user.uid}_${target.uid}`;
    const isMutual = action === 'like' && incomingLikeUids.has(target.uid);
    const alreadyMatched = matchedPartnerUids.has(target.uid);
    const [u1, u2] = [user.uid, target.uid].sort();
    const matchId = `${u1}_${u2}`;

    try {
      if (isMutual && !alreadyMatched) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'soulmateSwipes', swipeId), {
          id: swipeId,
          fromUid: user.uid,
          toUid: target.uid,
          action: 'like',
          createdAt: serverTimestamp(),
        });

        const score = computeCompatibility(myProfile.sign, target.sign);
        const mySafeName = (myProfile.displayName || userName || 'Visitante').slice(0, 120);
        const mySafePhoto = (myProfile.photoURL || userPhoto || '').slice(0, 100000);
        const targetSafeName = target.displayName.slice(0, 120);
        const targetSafePhoto = (target.photoURL || '').slice(0, 100000);

        const user1IsMe = u1 === user.uid;
        const u1Photo = user1IsMe ? mySafePhoto : targetSafePhoto;
        const u2Photo = user1IsMe ? targetSafePhoto : mySafePhoto;

        batch.set(doc(db, 'soulmateMatches', matchId), {
          id: matchId,
          user1Uid: u1,
          user2Uid: u2,
          user1Name: user1IsMe ? mySafeName : targetSafeName,
          user2Name: user1IsMe ? targetSafeName : mySafeName,
          ...(u1Photo ? { user1Photo: u1Photo } : {}),
          ...(u2Photo ? { user2Photo: u2Photo } : {}),
          compatibilityScore: score,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        if (soundEnabled) playNotificationChime();
        setCelebrationMatch({
          matchId,
          partnerName: target.displayName,
          partnerPhoto: target.photoURL,
          score,
        });
        setSelectedMatchId(matchId);
      } else {
        await setDoc(doc(db, 'soulmateSwipes', swipeId), {
          id: swipeId,
          fromUid: user.uid,
          toUid: target.uid,
          action,
          createdAt: serverTimestamp(),
        });
        if (isMutual && alreadyMatched) {
          setSelectedMatchId(matchId);
        }
      }
    } catch (err) {
      setActionError('Não foi possível registrar sua interação. Tente novamente.');
      try {
        handleFirestoreError(err, OperationType.CREATE, `soulmateSwipes/${swipeId}`);
      } catch {
        // Logged
      }
    } finally {
      setSwiping(false);
    }
  };

  const handleResetPasses = async () => {
    if (!user || skippedSwipes.length === 0) return;
    setActionError(null);
    try {
      await Promise.all(
        skippedSwipes.map((s) => deleteDoc(doc(db, 'soulmateSwipes', s.id)))
      );
    } catch (err) {
      setActionError('Não foi possível restaurar os perfis pulados.');
      try {
        handleFirestoreError(err, OperationType.DELETE, 'soulmateSwipes');
      } catch {
        // Logged
      }
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeMatch || sendingMsg) return;

    const cleanText = messageDraft.trim().slice(0, 600);
    if (!cleanText) return;

    setActionError(null);
    const msgId = `smsg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safeName = (myProfile?.displayName || userName || user.displayName || 'Visitante').slice(
      0,
      120
    );
    const safePhoto = (myProfile?.photoURL || userPhoto || user.photoURL || '').slice(0, 100000);

    setSendingMsg(true);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'soulmateMatches', activeMatch.id, 'messages', msgId), {
        uid: user.uid,
        matchUser1Uid: activeMatch.user1Uid,
        matchUser2Uid: activeMatch.user2Uid,
        senderName: safeName,
        ...(safePhoto ? { senderPhoto: safePhoto } : {}),
        text: cleanText,
        createdAt: serverTimestamp(),
      });

      batch.update(doc(db, 'soulmateMatches', activeMatch.id), {
        lastMessageText: cleanText.slice(0, 140),
        lastMessageSenderUid: user.uid,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setMessageDraft('');
    } catch (err) {
      setActionError('Não foi possível enviar a mensagem no chat de match.');
      try {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `soulmateMatches/${activeMatch.id}/messages/${msgId}`
        );
      } catch {
        // Logged
      }
    } finally {
      setSendingMsg(false);
    }
  };

  const handleUnmatch = async (matchId: string) => {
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

  const getPartnerInfo = (match: SoulmateMatchRecord) => {
    if (!user) {
      return { uid: match.user1Uid, name: match.user1Name, photo: match.user1Photo };
    }
    const isUser1 = match.user1Uid === user.uid;
    const partnerUid = isUser1 ? match.user2Uid : match.user1Uid;
    const liveProfile = profiles.find((p) => p.uid === partnerUid);
    return {
      uid: partnerUid,
      name: liveProfile?.displayName || (isUser1 ? match.user2Name : match.user1Name),
      photo: liveProfile?.photoURL || (isUser1 ? match.user2Photo : match.user1Photo),
      sign: liveProfile?.sign,
      city: liveProfile?.cityOrRegion,
    };
  };

  return (
    <section id="alma-gemea" className="py-16 md:py-20 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#B07D16] mb-2">
              Conexões Espirituais · Afinidade Astral
            </p>
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#241738] text-balance">
              Encontros Alma Gêmea &amp; Chat de Match
            </h2>
            <p className="mt-3 text-base text-[#5C4D73] leading-relaxed">
              Conheça pessoas reais autenticadas no santuário, descubra afinidades de signos e
              converse no chat privado sempre que houver Match mútuo.
            </p>
          </div>

          {user && (
            <div
              role="tablist"
              aria-label="Modo Alma Gêmea"
              className="inline-flex items-center gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE] self-start"
            >
              <button
                type="button"
                role="tab"
                aria-selected={subTab === 'descobrir'}
                onClick={() => setSubTab('descobrir')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  subTab === 'descobrir'
                    ? 'bg-white text-[#241738] shadow-sm'
                    : 'text-[#5C4D73] hover:text-[#241738]'
                }`}
              >
                Descobrir Almas ({discoverDeck.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subTab === 'chat'}
                onClick={() => setSubTab('chat')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  subTab === 'chat'
                    ? 'bg-white text-[#241738] shadow-sm'
                    : 'text-[#5C4D73] hover:text-[#241738]'
                }`}
              >
                Chat de Matches ({matches.length})
              </button>
            </div>
          )}
        </div>

        {/* Sanctuary Banner for Alma Gemea */}
        <div className="mb-8 relative rounded-2xl overflow-hidden border border-[#E3D9EE] h-40 sm:h-52 bg-[#160E24]">
          <SafeImage
            src={bannerImageUrl || SOULMATE_SANCTUARY_IMAGE}
            alt="Conexões Alma Gêmea sob o céu estrelado do santuário"
            fallbackSrc={SOULMATE_SANCTUARY_IMAGE}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#120A20]/90 via-[#120A20]/45 to-transparent p-4 sm:p-5 text-white">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E6B85C]">
              Sintonia Astral &amp; Encontros Reais
            </p>
            <p className="font-display text-lg font-semibold text-white">
              Descubra afinidades entre signos e converse no chat privado após o match mútuo
            </p>
          </div>
        </div>

        {!user ? (
          <div className="relative bg-white border border-[#E3D9EE] rounded-xl p-8 md:p-10 text-center">
            <Heart className="w-8 h-8 text-[#6D3EC2] mx-auto mb-3" />
            <h3 className="font-display text-2xl font-semibold text-[#241738] mb-2">
              Ative Seu Perfil Alma Gêmea
            </h3>
            <p className="text-sm text-[#5C4D73] max-w-lg mx-auto mb-6 leading-relaxed">
              Para ver perfis reais, enviar curtidas de afinidade e conversar no chat de Match Alma
              Gêmea, entre com seu e-mail e senha ou conta Google/Gmail.
            </p>
            <button
              type="button"
              onClick={onRequireLogin}
              className="px-6 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
            >
              Entrar ou Criar Conta Agora
            </button>
          </div>
        ) : !myProfile || editingProfile ? (
          /* Profile Activation / Editor */
          <form
            onSubmit={handleSaveProfile}
            className="relative bg-white border border-[#E3D9EE] rounded-xl p-6 md:p-8 max-w-2xl mx-auto"
          >

            <div className="flex items-center justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-medium tracking-[0.18em] uppercase text-[#B07D16]">
                  Seu Cartão de Afinidade
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#241738]">
                  {myProfile ? 'Editar Perfil Alma Gêmea' : 'Criar Meu Perfil Alma Gêmea'}
                </h3>
              </div>
              {myProfile && (
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
                >
                  Cancelar
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-xs font-medium text-[#241738] mb-1.5">
                  Seu Signo Solar
                </label>
                <select
                  value={formSign}
                  onChange={(e) => setFormSign(e.target.value as ZodiacSign)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                >
                  {SIGNS.map((sign) => (
                    <option key={sign} value={sign}>
                      {sign} ({SIGN_ELEMENTS[sign]})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#241738] mb-1.5">
                  O que você busca no Santuário
                </label>
                <select
                  value={formIntention}
                  onChange={(e) => setFormIntention(e.target.value as SoulmateIntention)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                >
                  {INTENTIONS.map((intent) => (
                    <option key={intent} value={intent}>
                      {intent}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-[#241738] mb-1.5">
                Cidade / Estado
              </label>
              <input
                type="text"
                maxLength={80}
                value={formCity}
                onChange={(e) => setFormCity(e.target.value)}
                placeholder="Ex.: São Paulo, SP"
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
              />
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-[#241738] mb-1.5">
                Sua sintonia espiritual (bio para o Match)
              </label>
              <textarea
                rows={3}
                maxLength={300}
                value={formBio}
                onChange={(e) => setFormBio(e.target.value)}
                placeholder="Conte um pouco sobre sua energia, valores e o que busca em uma conexão de alma..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
              />
            </div>

            {profileError && (
              <p className="mb-4 text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
                {profileError}
              </p>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60"
            >
              <Heart className="w-4 h-4" />
              <span>{savingProfile ? 'Salvando...' : 'Ativar Meu Perfil Alma Gêmea'}</span>
            </button>
          </form>
        ) : (
          <div className="space-y-6">
            {actionError && (
              <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-4 py-2.5">
                {actionError}
              </p>
            )}
            {/* Celebration Banner when mutual match occurs */}
            {celebrationMatch && (
              <div className="relative bg-gradient-to-r from-[#F3EEF9] via-[#FDF8EC] to-[#EBF5F3] border border-[#C7B2E6] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  {celebrationMatch.partnerPhoto ? (
                    <SafeImage
                      src={celebrationMatch.partnerPhoto}
                      alt={celebrationMatch.partnerName}
                      className="w-12 h-12 rounded-full object-cover border-2 border-[#B07D16]"
                      fallbackNode={
                        <div className="w-12 h-12 rounded-full bg-[#EDE7F6] border-2 border-[#B07D16] flex items-center justify-center font-semibold text-[#6D3EC2]">
                          {celebrationMatch.partnerName.slice(0, 2).toUpperCase()}
                        </div>
                      }
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[#EDE7F6] border-2 border-[#B07D16] flex items-center justify-center font-semibold text-[#6D3EC2]">
                      {celebrationMatch.partnerName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#B07D16]">
                      Deu Match Espiritual · {celebrationMatch.score}% de Afinidade
                    </p>
                    <p className="font-display text-2xl font-semibold text-[#241738]">
                      Você e {celebrationMatch.partnerName} se conectaram!
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMatchId(celebrationMatch.matchId);
                      setSubTab('chat');
                      setCelebrationMatch(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Conversar Agora</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCelebrationMatch(null)}
                    aria-label="Fechar aviso"
                    className="p-2 text-[#5C4D73] hover:text-[#241738]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {subTab === 'descobrir' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left Column: My Soulmate Card Controls & Admirers */}
                <div className="lg:col-span-4 space-y-4">
                  <div className="relative bg-white border border-[#E3D9EE] rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-4">
                      {myProfile.photoURL || userPhoto ? (
                        <SafeImage
                          src={myProfile.photoURL || userPhoto}
                          alt={myProfile.displayName}
                          className="w-12 h-12 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                          fallbackNode={
                            <div className="w-12 h-12 rounded-full bg-[#EDE7F6] flex items-center justify-center font-semibold text-[#6D3EC2] shrink-0">
                              {myProfile.displayName.slice(0, 2).toUpperCase()}
                            </div>
                          }
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-[#EDE7F6] flex items-center justify-center font-semibold text-[#6D3EC2] shrink-0">
                          {myProfile.displayName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#241738] truncate">
                          {myProfile.displayName}
                        </p>
                        <p className="text-xs text-[#6D3EC2]">
                          {myProfile.sign} ({myProfile.element}) · {myProfile.intention}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-[#5C4D73] leading-relaxed mb-4">
                      {myProfile.bio}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#ECE4F5]">
                      <button
                        type="button"
                        onClick={() => setEditingProfile(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleActive}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#D8CCE8] text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
                      >
                        {myProfile.isActive ? (
                          <>
                            <PauseCircle className="w-3.5 h-3.5 text-[#B07D16]" />
                            <span>Pausar Card</span>
                          </>
                        ) : (
                          <>
                            <PlayCircle className="w-3.5 h-3.5 text-[#1C7C74]" />
                            <span>Reativar</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Filter + Admirer Status */}
                  <div className="bg-white border border-[#E3D9EE] rounded-2xl p-5 space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-[#241738] mb-1.5">
                        Filtrar por intenção
                      </label>
                      <select
                        value={intentionFilter}
                        onChange={(e) =>
                          setIntentionFilter(e.target.value as 'Todas' | SoulmateIntention)
                        }
                        className="w-full px-3 py-2 rounded-lg bg-[#FAF7F2] border border-[#D8CCE8] text-xs text-[#241738]"
                      >
                        <option value="Todas">Todas as intenções</option>
                        {INTENTIONS.map((intent) => (
                          <option key={intent} value={intent}>
                            {intent}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="pt-2 border-t border-[#F0EAF7] flex items-center justify-between text-xs">
                      <span className="text-[#5C4D73]">Curtidas recebidas aguardando match:</span>
                      <span className="font-mono font-semibold text-[#6D3EC2]">
                        {pendingAdmirersCount}
                      </span>
                    </div>

                    {matches.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSubTab('chat')}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#EBF5F3] border border-[#BDE4DC] text-xs font-medium text-[#1C7C74] hover:bg-[#DCF0EC]"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>Abrir Meus Matches ({matches.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Right Column: Match Deck Card */}
                <div className="lg:col-span-8">
                  {currentCandidate ? (
                    <div className="mystic-card relative bg-white border border-[#E3D9EE] rounded-xl p-6 md:p-8">

                      <div className="flex flex-col md:flex-row gap-6 items-center md:items-stretch">
                        {/* Avatar / Photo */}
                        <div className="w-full md:w-64 shrink-0">
                          {currentCandidate.photoURL ? (
                            <SafeImage
                              src={currentCandidate.photoURL}
                              alt={currentCandidate.displayName}
                              className="w-full h-64 md:h-72 rounded-2xl object-cover border border-[#D8CCE8]"
                              fallbackNode={
                                <div className="w-full h-64 md:h-72 rounded-2xl bg-gradient-to-br from-[#F3EEF9] via-[#FAF7F2] to-[#EBF5F3] border border-[#D8CCE8] flex items-center justify-center font-display text-5xl font-semibold text-[#6D3EC2]">
                                  {currentCandidate.displayName.slice(0, 2).toUpperCase()}
                                </div>
                              }
                            />
                          ) : (
                            <div className="w-full h-64 md:h-72 rounded-2xl bg-gradient-to-br from-[#F3EEF9] via-[#FAF7F2] to-[#EBF5F3] border border-[#D8CCE8] flex items-center justify-center font-display text-5xl font-semibold text-[#6D3EC2]">
                              {currentCandidate.displayName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </div>

                        {/* Details & Actions */}
                        <div className="flex-1 flex flex-col justify-between min-w-0">
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[#B07D16]">
                                Afinidade Astral ·{' '}
                                {computeCompatibility(myProfile.sign, currentCandidate.sign)}%
                              </span>
                              {onlineUids.has(currentCandidate.uid) && (
                                <span className="text-xs font-medium text-[#1C7C74]">
                                  Online agora no santuário
                                </span>
                              )}
                            </div>

                            <h3 className="font-display text-3xl font-semibold text-[#241738] truncate">
                              {currentCandidate.displayName}
                            </h3>

                            <p className="text-sm text-[#6D3EC2] font-medium mt-1">
                              {currentCandidate.sign} ({currentCandidate.element}) ·{' '}
                              {currentCandidate.intention}
                            </p>

                            <p className="inline-flex items-center gap-1.5 text-xs text-[#5C4D73] mt-2">
                              <MapPin className="w-3.5 h-3.5 text-[#B07D16]" />
                              <span>{currentCandidate.cityOrRegion}</span>
                            </p>

                            <p className="mt-4 text-sm text-[#241738] leading-relaxed bg-[#FAF7F2] border border-[#ECE4F5] rounded-xl p-4">
                              {currentCandidate.bio}
                            </p>
                          </div>

                          <div className="mt-6 flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              disabled={swiping}
                              onClick={() => handleSwipe(currentCandidate, 'pass')}
                              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#D8CCE8] bg-white text-sm font-medium text-[#5C4D73] hover:border-[#9B2C2C] hover:text-[#9B2C2C] transition-colors disabled:opacity-60"
                            >
                              <X className="w-4 h-4" />
                              <span>Pular</span>
                            </button>

                            <button
                              type="button"
                              disabled={swiping}
                              onClick={() => handleSwipe(currentCandidate, 'like')}
                              className="flex-[1.5] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60"
                            >
                              <Heart className="w-4 h-4" />
                              <span>{swiping ? 'Enviando...' : 'Dar Match / Curtir'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white border border-[#E3D9EE] rounded-2xl p-10 text-center space-y-4">
                      <Users className="w-9 h-9 text-[#6D3EC2] mx-auto" />
                      <h3 className="font-display text-2xl font-semibold text-[#241738]">
                        Você já visualizou todos os perfis disponíveis agora
                      </h3>
                      <p className="text-sm text-[#5C4D73] max-w-md mx-auto">
                        Novos membros entram no Santuário a qualquer hora. Você também pode rever os
                        perfis pulados ou abrir seu chat com quem já deu Match.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                        {skippedSwipes.length > 0 && (
                          <button
                            type="button"
                            onClick={handleResetPasses}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Rever Perfis Pulados ({skippedSwipes.length})</span>
                          </button>
                        )}
                        {matches.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSubTab('chat')}
                            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
                          >
                            <MessageCircle className="w-4 h-4" />
                            <span>Ir para o Chat de Matches ({matches.length})</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Matches & Real-Time Chat Tab */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* Match Conversations List */}
                <div className="lg:col-span-4 bg-white border border-[#E3D9EE] rounded-2xl p-5 flex flex-col">
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <h3 className="font-display text-2xl font-semibold text-[#241738]">
                      Seus Matches ({matches.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSubTab('descobrir')}
                      className="text-xs font-medium text-[#6D3EC2] hover:underline"
                    >
                      Descobrir
                    </button>
                  </div>

                  {matches.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4">
                      <Sparkles className="w-7 h-7 text-[#B07D16] mb-2" />
                      <p className="text-sm font-medium text-[#241738]">Nenhum match ainda</p>
                      <p className="text-xs text-[#5C4D73] mt-1">
                        Curta perfis na aba Descobrir Almas. Quando for recíproco, o chat abre aqui
                        automaticamente.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 overflow-y-auto max-h-[460px] pr-1">
                      {matches.map((m) => {
                        const partner = getPartnerInfo(m);
                        const isSelected = activeMatch?.id === m.id;
                        const isOnline = onlineUids.has(partner.uid);

                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setSelectedMatchId(m.id)}
                            className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center gap-3 ${
                              isSelected
                                ? 'border-[#6D3EC2] bg-[#FAF7FD]'
                                : 'border-[#ECE4F5] bg-white hover:bg-[#FAF8FC]'
                            }`}
                          >
                            {partner.photo ? (
                              <SafeImage
                                src={partner.photo}
                                alt={partner.name}
                                className="w-11 h-11 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                                fallbackNode={
                                  <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                                    {partner.name.slice(0, 2).toUpperCase()}
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                                {partner.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-[#241738] truncate">
                                  {partner.name}
                                </p>
                                <span className="text-[11px] font-mono text-[#B07D16] shrink-0">
                                  {m.compatibilityScore}%
                                </span>
                              </div>
                              <p className="text-xs text-[#5C4D73] truncate mt-0.5">
                                {m.lastMessageText
                                  ? m.lastMessageText
                                  : isOnline
                                    ? 'Online agora · Diga olá!'
                                    : 'Match confirmado · Inicie a conversa'}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Active Real-Time Match Chat Pane */}
                <div className="lg:col-span-8 bg-white border border-[#E3D9EE] rounded-2xl flex flex-col min-h-[480px] max-h-[560px]">
                  {activeMatch ? (
                    (() => {
                      const partner = getPartnerInfo(activeMatch);
                      const isOnline = onlineUids.has(partner.uid);
                      return (
                        <>
                          <div className="px-6 py-4 border-b border-[#ECE4F5] flex items-center justify-between gap-4">
                            <button
                              type="button"
                              onClick={() =>
                                onViewMemberProfile(partner.uid, partner.name, partner.photo)
                              }
                              className="flex items-center gap-3 min-w-0 text-left group"
                            >
                              {partner.photo ? (
                                <SafeImage
                                  src={partner.photo}
                                  alt={partner.name}
                                  className="w-10 h-10 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                                  fallbackNode={
                                    <div className="w-10 h-10 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                                      {partner.name.slice(0, 2).toUpperCase()}
                                    </div>
                                  }
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                                  {partner.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#241738] group-hover:text-[#6D3EC2] truncate">
                                  {partner.name}
                                </p>
                                <p className="text-xs text-[#5C4D73] truncate">
                                  Match {activeMatch.compatibilityScore}%
                                  {partner.sign ? ` · ${partner.sign}` : ''}
                                  {isOnline ? ' · Online agora' : ''}
                                </p>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleUnmatch(activeMatch.id)}
                              className="text-xs text-[#8E7FA5] hover:text-[#9B2C2C] transition-colors shrink-0"
                            >
                              Desfazer Match
                            </button>
                          </div>

                          <div className="flex-1 overflow-y-auto p-6 space-y-3 bg-[#FAF7F2]/60">
                            {messages.length === 0 ? (
                              <div className="h-full flex flex-col items-center justify-center text-center py-8">
                                <Check className="w-7 h-7 text-[#1C7C74] mb-2" />
                                <p className="text-sm font-medium text-[#241738]">
                                  Conexão Alma Gêmea aberta!
                                </p>
                                <p className="text-xs text-[#5C4D73] mt-1 max-w-sm">
                                  Envie a primeira mensagem para {partner.name} e inicie uma conversa
                                  ao vivo.
                                </p>
                              </div>
                            ) : (
                              messages.map((msg) => {
                                const isMine = msg.uid === user.uid;
                                return (
                                  <div
                                    key={msg.id}
                                    className={`flex flex-col ${
                                      isMine ? 'items-end' : 'items-start'
                                    }`}
                                  >
                                    <div
                                      className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                                        isMine
                                          ? 'bg-[#6D3EC2] text-white rounded-br-sm'
                                          : 'bg-white border border-[#E3D9EE] text-[#241738] rounded-bl-sm'
                                      }`}
                                    >
                                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                                    </div>
                                    <span className="text-[10px] text-[#8E7FA5] mt-1 px-1 font-mono tabular-nums">
                                      {msg.createdAt?.toDate
                                        ? msg.createdAt.toDate().toLocaleTimeString('pt-BR', {
                                            hour: '2-digit',
                                            minute: '2-digit',
                                          })
                                        : 'Enviando...'}
                                    </span>
                                  </div>
                                );
                              })
                            )}
                            <div ref={messagesEndRef} />
                          </div>

                          <form
                            onSubmit={handleSendMessage}
                            className="p-4 border-t border-[#ECE4F5] bg-white rounded-b-2xl flex items-center gap-2.5"
                          >
                            <input
                              type="text"
                              maxLength={600}
                              value={messageDraft}
                              onChange={(e) => setMessageDraft(e.target.value)}
                              placeholder={`Escreva uma mensagem para ${partner.name}...`}
                              className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-[#FAF7F2] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                            />
                            <button
                              type="submit"
                              disabled={sendingMsg || !messageDraft.trim()}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60 shrink-0"
                            >
                              <Send className="w-4 h-4" />
                              <span>Enviar</span>
                            </button>
                          </form>
                        </>
                      );
                    })()
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
                      <MessageCircle className="w-9 h-9 text-[#6D3EC2] mb-3" />
                      <p className="font-display text-2xl font-semibold text-[#241738]">
                        Selecione um Match para conversar
                      </p>
                      <p className="text-sm text-[#5C4D73] mt-1">
                        Suas conversas em tempo real ficam salvas com privacidade apenas entre você
                        e seu Match.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
