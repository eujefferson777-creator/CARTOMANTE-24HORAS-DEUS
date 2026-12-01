import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Camera,
  Check,
  Clock,
  Copy,
  Edit3,
  Heart,
  Image as ImageIcon,
  Link2,
  MessageCircle,
  Repeat2,
  Send,
  Share2,
  Sparkles,
  Trash2,
  UserCheck,
  Video,
  X,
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
  CartomanteProfile,
  SIGN_ELEMENTS,
  ZodiacSign,
} from '../data/mysticData';
import { getYoutubeEmbedUrl } from '../utils/imageResize';
import { uploadImageToFirebase, uploadVideoToFirebase } from '../utils/firebaseUpload';
import { SafeImage } from './SafeImage';
import { isPresenceTrulyOnline } from '../utils/presenceUtils';

export interface MemberProfileViewData {
  uid: string;
  displayName: string;
  photoURL?: string;
  bio?: string;
  sign?: ZodiacSign;
  status?: 'online' | 'offline';
  lastEntryAt?: Timestamp | null;
  lastExitAt?: Timestamp | null;
}

interface ProfilePostRecord {
  id: string;
  uid: string;
  authorName: string;
  authorPhoto?: string;
  authorSign?: ZodiacSign;
  content: string;
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
  repostOfPostId?: string;
  repostOfUid?: string;
  repostOfAuthorName?: string;
  repostOfAuthorPhoto?: string;
  repostOfAuthorSign?: ZodiacSign;
  visibility: 'public';
  createdAt?: Timestamp | null;
}

interface ProfilePostCommentRecord {
  id: string;
  uid: string;
  authorName: string;
  authorPhoto?: string;
  authorSign?: ZodiacSign;
  text: string;
  createdAt?: Timestamp | null;
}

interface MemberProfileViewModalProps {
  member: MemberProfileViewData;
  currentUser: User | null;
  isAdmin?: boolean;
  currentUserName: string;
  currentUserPhoto: string;
  currentUserSign?: ZodiacSign | '';
  isOwnProfile: boolean;
  linkedCartomante?: CartomanteProfile | null;
  onClose: () => void;
  onEditOwnProfile: () => void;
  onAdminEditProfile?: () => void;
  onBioUpdated?: (nextBio: string) => void;
  onSwitchMember?: (uid: string, fallbackName: string, fallbackPhoto?: string) => void;
  onRequireLogin: () => void;
}

export const MemberProfileViewModal: React.FC<MemberProfileViewModalProps> = ({
  member,
  currentUser,
  isAdmin: isAdminProp,
  currentUserName,
  currentUserPhoto,
  currentUserSign,
  isOwnProfile,
  linkedCartomante,
  onClose,
  onEditOwnProfile,
  onAdminEditProfile,
  onBioUpdated,
  onSwitchMember,
  onRequireLogin,
}) => {
  const [posts, setPosts] = useState<ProfilePostRecord[]>([]);
  const [likesByPost, setLikesByPost] = useState<Record<string, string[]>>({});
  const [commentsByPost, setCommentsByPost] = useState<
    Record<string, ProfilePostCommentRecord[]>
  >({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});

  // Live profile sync & inline biography editing state
  const [liveProfile, setLiveProfile] = useState<{
    displayName?: string;
    photoURL?: string;
    bio?: string;
    sign?: ZodiacSign;
    status?: 'online' | 'offline';
    lastEntryAt?: Timestamp | null;
    lastExitAt?: Timestamp | null;
  } | null>(null);
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(member.bio || '');
  const [savingBio, setSavingBio] = useState(false);
  const [bioError, setBioError] = useState<string | null>(null);
  const [bioSavedNotice, setBioSavedNotice] = useState(false);

  // Composer state for own profile
  const [content, setContent] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [externalUrl, setExternalUrl] = useState('');
  const [processingMedia, setProcessingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [repostingId, setRepostingId] = useState<string | null>(null);
  const [repostedNoticeByPostId, setRepostedNoticeByPostId] = useState<Record<string, boolean>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadedMetaIdsRef = useRef<Set<string>>(new Set());

  const isAdmin = Boolean(
    isAdminProp ?? (currentUser?.email === ADMIN_EMAIL && currentUser?.emailVerified)
  );

  // Subscribe live to member's presence document when signed in so bio/photo/sign/status stay updated
  useEffect(() => {
    setLiveProfile(null);
    setEditingBio(false);
    setBioDraft(member.bio || '');
    setBioError(null);
    setBioSavedNotice(false);

    if (!currentUser) return;
    const unsub = onSnapshot(
      doc(db, 'presence', member.uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        setLiveProfile({
          displayName: data.displayName ? String(data.displayName) : undefined,
          photoURL: data.photoURL ? String(data.photoURL) : undefined,
          bio: typeof data.bio === 'string' ? data.bio : '',
          sign: data.sign ? (data.sign as ZodiacSign) : undefined,
          status: isPresenceTrulyOnline(data.status, data.updatedAt) ? 'online' : 'offline',
          lastEntryAt: data.lastEntryAt || null,
          lastExitAt: data.lastExitAt || null,
        });
      },
      () => {}
    );
    return () => unsub();
  }, [member.uid, member.bio, currentUser]);

  // Load this member's personal profile publications (bounded)
  useEffect(() => {
    loadedMetaIdsRef.current.clear();
    const q = query(
      collection(db, 'profilePosts'),
      where('uid', '==', member.uid),
      where('visibility', '==', 'public'),
      limit(15)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items: ProfilePostRecord[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ProfilePostRecord, 'id'>),
        }));
        items.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setPosts(items);
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, 'profilePosts');
      }
    );

    return () => unsub();
  }, [member.uid]);

  const loadPostMeta = async (postId: string, force = false) => {
    if (isFirestoreQuotaExceeded()) return;
    if (!force && loadedMetaIdsRef.current.has(postId)) return;
    loadedMetaIdsRef.current.add(postId);
    try {
      const [likesSnap, commentsSnap] = await Promise.all([
        getDocs(query(collection(db, 'profilePosts', postId, 'likes'), limit(40))),
        getDocs(query(collection(db, 'profilePosts', postId, 'comments'), limit(30))),
      ]);
      setLikesByPost((prev) => ({
        ...prev,
        [postId]: likesSnap.docs.map((d) => d.id),
      }));
      const items: ProfilePostCommentRecord[] = commentsSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ProfilePostCommentRecord, 'id'>),
      }));
      items.sort(
        (a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0)
      );
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: items,
      }));
    } catch {
      // Silencioso em caso de cota ou erro transitório
    }
  };

  // One-time bounded fetch for likes & comments on visible profile posts (replaces 2N real-time listeners)
  useEffect(() => {
    if (posts.length === 0 || isFirestoreQuotaExceeded()) return;
    const toLoad = posts
      .slice(0, 10)
      .filter((p) => !loadedMetaIdsRef.current.has(p.id));
    if (toLoad.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const post of toLoad) {
        if (cancelled || isFirestoreQuotaExceeded()) break;
        await loadPostMeta(post.id);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [posts]);

  const formatTs = (ts?: Timestamp | null) => {
    if (!ts || typeof ts.toDate !== 'function') return null;
    return ts.toDate().toLocaleString('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  };

  const getProfileShareUrl = () => {
    if (typeof window === 'undefined') return `?perfil=${member.uid}#presenca`;
    return `${window.location.origin}${window.location.pathname}?perfil=${member.uid}#presenca`;
  };

  const handleCopyProfileUrl = async () => {
    const url = getProfileShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      window.history.replaceState(null, '', `?perfil=${member.uid}#presenca`);
    }
  };

  const baseName = liveProfile?.displayName || member.displayName;
  const resolvedName =
    baseName === 'Perfil do Santuário' && posts[0]?.authorName
      ? posts[0].authorName
      : baseName;
  const resolvedPhoto = liveProfile?.photoURL || member.photoURL || posts[0]?.authorPhoto;
  const displaySign = liveProfile?.sign || member.sign || posts.find((p) => p.authorSign)?.authorSign;
  const resolvedBio =
    liveProfile && liveProfile.bio !== undefined ? liveProfile.bio : member.bio || '';
  const resolvedStatus = liveProfile?.status || member.status;
  const resolvedLastEntryAt = liveProfile?.lastEntryAt ?? member.lastEntryAt;
  const resolvedLastExitAt = liveProfile?.lastExitAt ?? member.lastExitAt;

  const handleSaveInlineBio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !isOwnProfile) return;
    setBioError(null);
    const cleanBio = bioDraft.trim().slice(0, 500);
    const safeName = (currentUserName || currentUser.displayName || resolvedName || 'Membro')
      .trim()
      .slice(0, 120) || 'Membro';
    const safePhoto = (currentUserPhoto || currentUser.photoURL || '').trim().slice(0, 100000);

    setSavingBio(true);
    try {
      try {
        await updateDoc(doc(db, 'users', currentUser.uid), {
          bio: cleanBio,
          updatedAt: serverTimestamp(),
        });
      } catch {
        if (currentUser.email) {
          await setDoc(doc(db, 'users', currentUser.uid), {
            uid: currentUser.uid,
            email: currentUser.email.trim().slice(0, 256),
            displayName: safeName,
            ...(safePhoto ? { photoURL: safePhoto } : {}),
            ...(cleanBio ? { bio: cleanBio } : {}),
            ...(currentUserSign ? { sign: currentUserSign } : {}),
            status: 'online',
            visitCount: 1,
            lastEntryAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await updateDoc(doc(db, 'presence', currentUser.uid), {
          bio: cleanBio,
          updatedAt: serverTimestamp(),
        });
      } catch {
        await setDoc(doc(db, 'presence', currentUser.uid), {
          uid: currentUser.uid,
          displayName: safeName,
          ...(safePhoto ? { photoURL: safePhoto } : {}),
          ...(cleanBio ? { bio: cleanBio } : {}),
          ...(currentUserSign ? { sign: currentUserSign } : {}),
          status: 'online',
          visibility: 'public',
          lastEntryAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      setLiveProfile((prev) => ({ ...(prev || {}), bio: cleanBio }));
      setBioDraft(cleanBio);
      setEditingBio(false);
      setBioSavedNotice(true);
      onBioUpdated?.(cleanBio);
      window.setTimeout(() => setBioSavedNotice(false), 3000);
    } catch (err) {
      setBioError('Não foi possível salvar sua biografia agora. Tente novamente.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSavingBio(false);
    }
  };

  const buildProfileWhatsappShareUrl = () => {
    const profileUrl = getProfileShareUrl();
    const signNote = displaySign ? ` (${displaySign})` : '';
    const message = [
      `*Perfil de ${resolvedName}${signNote}* — Cartomantes 24h`,
      resolvedBio ? resolvedBio : 'Conheça as publicações espirituais no Santuário.',
      `Veja o perfil e publicações: ${profileUrl}`,
    ].join('\n\n');
    return `https://wa.me/?text=${encodeURIComponent(message)}`;
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormError(null);
    const file = e.target.files?.[0];
    if (!file || !currentUser) return;
    setProcessingMedia(true);
    setUploadProgress(0);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'profile-posts',
        ownerId: currentUser.uid,
        squareCrop: false,
        maxDimension: 1280,
        quality: 0.85,
        onProgress: setUploadProgress,
      });
      setMediaType('image');
      setMediaUrl(result.url);
      setShowUrlInput(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao processar foto.');
    } finally {
      setProcessingMedia(false);
      e.target.value = '';
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormError(null);
    const file = e.target.files?.[0];
    if (!file || !currentUser) return;
    setProcessingMedia(true);
    setUploadProgress(0);
    try {
      const result = await uploadVideoToFirebase({
        file,
        folder: 'profile-posts',
        ownerId: currentUser.uid,
        onProgress: setUploadProgress,
      });
      setMediaType('video');
      setMediaUrl(result.url);
      setShowUrlInput(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao processar vídeo.');
    } finally {
      setProcessingMedia(false);
      e.target.value = '';
    }
  };

  const handleApplyExternalUrl = () => {
    setFormError(null);
    const trimmed = externalUrl.trim();
    if (!trimmed.startsWith('https://') || trimmed.length < 10) {
      setFormError('Informe um link válido começando com https://');
      return;
    }
    if (trimmed.length > 750000) {
      setFormError('O link informado excede o limite máximo permitido.');
      return;
    }
    const looksLikeVideo =
      /youtube\.com|youtu\.be|vimeo\.com|\.mp4($|\?)|\.webm($|\?)|\.mov($|\?)/i.test(
        trimmed
      );
    setMediaType(looksLikeVideo ? 'video' : 'image');
    setMediaUrl(trimmed);
    setShowUrlInput(false);
  };

  const clearMedia = () => {
    setMediaType(null);
    setMediaUrl('');
    setExternalUrl('');
    setShowUrlInput(false);
  };

  const handlePublishProfilePost = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    if (!isOwnProfile) return;

    const cleanContent = content.trim().slice(0, 600);
    if (cleanContent.length < 1 && !mediaUrl) {
      setFormError('Escreva uma mensagem ou envie uma foto/vídeo para publicar no seu perfil.');
      return;
    }

    const postContent =
      cleanContent ||
      (mediaType === 'video' ? 'Vídeo publicado no perfil' : 'Foto publicada no perfil');
    const postId = `ppost_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safePhoto = (currentUserPhoto || currentUser.photoURL || '').slice(0, 100000);
    const safeName = (currentUserName || currentUser.displayName || 'Membro')
      .trim()
      .slice(0, 120);

    setPublishing(true);
    try {
      await setDoc(doc(db, 'profilePosts', postId), {
        uid: currentUser.uid,
        authorName: safeName || 'Membro',
        ...(safePhoto ? { authorPhoto: safePhoto } : {}),
        ...(currentUserSign ? { authorSign: currentUserSign } : {}),
        content: postContent,
        ...(mediaType && mediaUrl ? { mediaType, mediaUrl: mediaUrl.slice(0, 750000) } : {}),
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setContent('');
      clearMedia();
    } catch (err) {
      setFormError('Não foi possível publicar no seu perfil agora. Tente novamente.');
      try {
        handleFirestoreError(err, OperationType.CREATE, `profilePosts/${postId}`);
      } catch {
        // Logged by handleFirestoreError
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleRepostToOwnProfile = async (post: ProfilePostRecord) => {
    setActionError(null);
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    if (repostingId) return;

    const repostId = `rpost_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safePhoto = (currentUserPhoto || currentUser.photoURL || '').slice(0, 100000);
    const safeName = (currentUserName || currentUser.displayName || 'Membro')
      .trim()
      .slice(0, 120);

    const originPostId = (post.repostOfPostId || post.id).slice(0, 128);
    const originUid = (post.repostOfUid || post.uid).slice(0, 128);
    const originAuthorName = (post.repostOfAuthorName || post.authorName || 'Membro')
      .trim()
      .slice(0, 120);
    const originAuthorPhoto = (post.repostOfAuthorPhoto || post.authorPhoto || '').slice(
      0,
      100000
    );
    const originAuthorSign = post.repostOfAuthorSign || post.authorSign;

    setRepostingId(post.id);
    try {
      await setDoc(doc(db, 'profilePosts', repostId), {
        uid: currentUser.uid,
        authorName: safeName || 'Membro',
        ...(safePhoto ? { authorPhoto: safePhoto } : {}),
        ...(currentUserSign ? { authorSign: currentUserSign } : {}),
        content: post.content.slice(0, 600),
        ...(post.mediaType && post.mediaUrl
          ? { mediaType: post.mediaType, mediaUrl: post.mediaUrl.slice(0, 750000) }
          : {}),
        repostOfPostId: originPostId,
        repostOfUid: originUid,
        repostOfAuthorName: originAuthorName || 'Membro',
        ...(originAuthorPhoto ? { repostOfAuthorPhoto: originAuthorPhoto } : {}),
        ...(originAuthorSign ? { repostOfAuthorSign: originAuthorSign } : {}),
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setRepostedNoticeByPostId((prev) => ({ ...prev, [post.id]: true }));
    } catch (err) {
      setActionError('Não foi possível repostar esta publicação no seu perfil agora.');
      try {
        handleFirestoreError(err, OperationType.CREATE, `profilePosts/${repostId}`);
      } catch {
        // Logged by handleFirestoreError
      }
    } finally {
      setRepostingId(null);
    }
  };

  const handleDeletePost = async (postId: string) => {
    setActionError(null);
    try {
      await deleteDoc(doc(db, 'profilePosts', postId));
    } catch (err) {
      setActionError('Não foi possível excluir esta publicação agora.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `profilePosts/${postId}`);
      } catch {
        // Logged by handleFirestoreError
      }
    }
  };

  const handleToggleLike = async (postId: string) => {
    setActionError(null);
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    const likers = likesByPost[postId] || [];
    const hasLiked = likers.includes(currentUser.uid);
    const likeRef = doc(db, 'profilePosts', postId, 'likes', currentUser.uid);

    // Optimistic local state update
    setLikesByPost((prev) => {
      const current = prev[postId] || [];
      return {
        ...prev,
        [postId]: hasLiked
          ? current.filter((u) => u !== currentUser.uid)
          : current.includes(currentUser.uid)
            ? current
            : [...current, currentUser.uid],
      };
    });

    try {
      if (hasLiked) {
        await deleteDoc(likeRef);
      } else {
        await setDoc(likeRef, {
          uid: currentUser.uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      // Revert optimistic update on failure
      setLikesByPost((prev) => {
        const current = prev[postId] || [];
        return {
          ...prev,
          [postId]: hasLiked
            ? current.includes(currentUser.uid)
              ? current
              : [...current, currentUser.uid]
            : current.filter((u) => u !== currentUser.uid),
        };
      });
      setActionError('Não foi possível registrar sua curtida agora.');
      try {
        handleFirestoreError(
          err,
          hasLiked ? OperationType.DELETE : OperationType.CREATE,
          `profilePosts/${postId}/likes/${currentUser.uid}`
        );
      } catch {
        // Logged
      }
    }
  };

  const handleToggleComments = (postId: string) => {
    const nextOpen = !expandedComments[postId];
    setExpandedComments((prev) => ({
      ...prev,
      [postId]: nextOpen,
    }));
    if (nextOpen) {
      void loadPostMeta(postId);
    }
  };

  const handleAddComment = async (e: React.FormEvent, postId: string) => {
    e.preventDefault();
    setActionError(null);
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    const text = (commentDrafts[postId] || '').trim().slice(0, 400);
    if (!text) return;

    const commentId = `pcom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safePhoto = (currentUserPhoto || currentUser.photoURL || '').slice(0, 100000);
    const safeName = (currentUserName || currentUser.displayName || 'Visitante')
      .trim()
      .slice(0, 120);

    try {
      await setDoc(doc(db, 'profilePosts', postId, 'comments', commentId), {
        uid: currentUser.uid,
        authorName: safeName || 'Visitante',
        ...(safePhoto ? { authorPhoto: safePhoto } : {}),
        ...(currentUserSign ? { authorSign: currentUserSign } : {}),
        text,
        createdAt: serverTimestamp(),
      });
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: [
          ...(prev[postId] || []),
          {
            id: commentId,
            uid: currentUser.uid,
            authorName: safeName || 'Visitante',
            ...(safePhoto ? { authorPhoto: safePhoto } : {}),
            ...(currentUserSign ? { authorSign: currentUserSign } : {}),
            text,
            createdAt: Timestamp.now(),
          },
        ],
      }));
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      setExpandedComments((prev) => ({ ...prev, [postId]: true }));
    } catch (err) {
      setActionError('Não foi possível enviar o comentário agora.');
      try {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `profilePosts/${postId}/comments/${commentId}`
        );
      } catch {
        // Logged
      }
    }
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    setActionError(null);
    const previous = commentsByPost[postId] || [];
    setCommentsByPost((prev) => ({
      ...prev,
      [postId]: (prev[postId] || []).filter((c) => c.id !== commentId),
    }));
    try {
      await deleteDoc(doc(db, 'profilePosts', postId, 'comments', commentId));
    } catch (err) {
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: previous,
      }));
      setActionError('Não foi possível remover o comentário agora.');
      try {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `profilePosts/${postId}/comments/${commentId}`
        );
      } catch {
        // Logged
      }
    }
  };

  const buildPostWhatsappShareUrl = (post: ProfilePostRecord) => {
    const profileUrl = getProfileShareUrl();
    const mediaNote =
      post.mediaType === 'video'
        ? '\n[Publicação com vídeo no perfil]'
        : post.mediaType === 'image'
          ? '\n[Publicação com foto no perfil]'
          : '';
    const signTag = post.authorSign ? ` (${post.authorSign})` : '';
    const message = [
      `*Publicação de ${post.authorName}${signTag}* — Cartomantes 24h`,
      `"${post.content}"${mediaNote}`,
      `Curta, comente e reposte no perfil: ${profileUrl}`,
    ].join('\n\n');

    return `https://wa.me/?text=${encodeURIComponent(message)}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#241738]/40 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Perfil de ${resolvedName}`}
    >
      <div className="w-full max-w-2xl bg-white border border-[#E3D9EE] rounded-2xl overflow-hidden shadow-xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="p-6 parchment-surface border-b border-[#E3D9EE] flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            {resolvedPhoto ? (
              <SafeImage
                src={resolvedPhoto}
                alt={resolvedName}
                className="w-20 h-20 rounded-full object-cover border-2 border-[#D8CCE8] shrink-0"
                fallbackNode={
                  <div className="w-20 h-20 rounded-full bg-[#EDE7F6] border-2 border-[#D8CCE8] flex items-center justify-center font-display text-2xl font-semibold text-[#6D3EC2] shrink-0">
                    {resolvedName.slice(0, 2).toUpperCase()}
                  </div>
                }
              />
            ) : (
              <div className="w-20 h-20 rounded-full bg-[#EDE7F6] border-2 border-[#D8CCE8] flex items-center justify-center font-display text-2xl font-semibold text-[#6D3EC2] shrink-0">
                {resolvedName.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <p className="text-xs font-medium text-[#B07D16] uppercase tracking-[0.16em]">
                {linkedCartomante ? 'Cartomante Aprovada' : 'Perfil do Santuário'}
              </p>
              <h3 className="font-display text-2xl md:text-3xl font-semibold text-[#241738] truncate">
                {resolvedName}
              </h3>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                {displaySign && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6D3EC2]">
                    <Sparkles className="w-3.5 h-3.5 text-[#B07D16]" />
                    <span>
                      Signo: {displaySign} ({SIGN_ELEMENTS[displaySign]})
                    </span>
                  </span>
                )}
                {resolvedStatus && (
                  <span
                    className={`text-xs font-medium inline-flex items-center gap-1 ${
                      resolvedStatus === 'online' ? 'text-[#1C7C74]' : 'text-[#5C4D73]'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>
                      {resolvedStatus === 'online' ? 'Online no santuário' : 'Offline no momento'}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar perfil"
            className="p-2 rounded-lg text-[#5C4D73] hover:bg-white hover:text-[#241738] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Biografia & Share Strip */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
            <div className="md:col-span-7 p-4 rounded-xl bg-[#FAF8FC] border border-[#ECE4F5]">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#7D6E96]">
                  Biografia
                </p>
                {isOwnProfile && currentUser && !editingBio && (
                  <button
                    type="button"
                    onClick={() => {
                      setBioDraft(resolvedBio);
                      setBioError(null);
                      setEditingBio(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#6D3EC2] hover:underline"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{resolvedBio ? 'Editar Biografia' : 'Adicionar Biografia'}</span>
                  </button>
                )}
              </div>

              {editingBio && isOwnProfile ? (
                <form onSubmit={handleSaveInlineBio} className="space-y-2.5 mt-2">
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={bioDraft}
                    onChange={(e) => setBioDraft(e.target.value)}
                    placeholder="Escreva sua biografia para aparecer no seu perfil..."
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  />
                  {bioError && (
                    <p className="text-xs text-[#9B2C2C]">{bioError}</p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#7D6E96] font-mono tabular-nums">
                      {bioDraft.length}/500
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBio(false);
                          setBioError(null);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={savingBio}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] disabled:opacity-60"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{savingBio ? 'Salvando...' : 'Salvar Biografia'}</span>
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <>
                  <p className="text-sm text-[#241738] leading-relaxed whitespace-pre-line">
                    {resolvedBio
                      ? resolvedBio
                      : isOwnProfile
                        ? 'Você ainda não adicionou uma biografia. Clique em "Adicionar Biografia" para contar um pouco sobre você.'
                        : 'Este usuário ainda não adicionou uma biografia no perfil.'}
                  </p>
                  {bioSavedNotice && (
                    <p className="inline-flex items-center gap-1 text-xs font-medium text-[#1C7C74] mt-2">
                      <Check className="w-3.5 h-3.5" />
                      <span>Biografia salva no seu perfil!</span>
                    </p>
                  )}
                </>
              )}

              {isAdmin && (resolvedLastEntryAt || resolvedLastExitAt) && (
                <div className="flex items-center gap-1.5 text-[11px] text-[#5C4D73] font-mono tabular-nums mt-2.5">
                  <Clock className="w-3 h-3 text-[#B07D16] shrink-0" />
                  <span>
                    {resolvedStatus === 'online'
                      ? `Entrou em: ${formatTs(resolvedLastEntryAt)}`
                      : `Último acesso: ${formatTs(resolvedLastExitAt || resolvedLastEntryAt)}`}
                  </span>
                </div>
              )}
            </div>

            <div className="md:col-span-5 p-4 rounded-xl bg-[#FAF8FC] border border-[#ECE4F5] flex flex-col justify-between gap-2.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#7D6E96]">
                Compartilhar Perfil
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyProfileUrl}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] whitespace-nowrap"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-[#1C7C74]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copiado' : 'Copiar Link'}</span>
                </button>
                <a
                  href={buildProfileWhatsappShareUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C7C74] text-white text-xs font-medium hover:bg-[#16655E] whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              </div>
              {isOwnProfile && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditOwnProfile();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Alterar Foto, Signo e Biografia</span>
                </button>
              )}
              {!isOwnProfile && isAdmin && onAdminEditProfile && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onAdminEditProfile();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Alterar Foto, Bio e Perfil (ADM)</span>
                </button>
              )}
            </div>
          </div>

          {linkedCartomante && (
            <a
              href={`?cartomante=${linkedCartomante.id}#cartomantes`}
              onClick={onClose}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-[#6D3EC2]/30 bg-[#FAF7FD] text-xs font-medium text-[#6D3EC2] hover:bg-[#F3EEF9] transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ver Perfil de Cartomante ({linkedCartomante.specialty})</span>
            </a>
          )}

          {/* Own Profile Publication Composer */}
          {isOwnProfile && currentUser && (
            <form
              onSubmit={handlePublishProfilePost}
              className="p-4 md:p-5 rounded-2xl parchment-surface border border-[#E3D9EE] space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#B07D16]">
                  Nova Publicação no Seu Perfil
                </p>
                {currentUserSign && (
                  <span className="text-[11px] font-medium text-[#6D3EC2]">
                    Signo: {currentUserSign}
                  </span>
                )}
              </div>

              <textarea
                rows={3}
                maxLength={600}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Compartilhe uma foto, vídeo, momento ou mensagem espiritual no seu perfil..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
              />

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] cursor-pointer">
                  <ImageIcon className="w-3.5 h-3.5 text-[#6D3EC2]" />
                  <span>Enviar Foto</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    disabled={processingMedia}
                    className="sr-only"
                  />
                </label>

                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] cursor-pointer">
                  <Video className="w-3.5 h-3.5 text-[#1C7C74]" />
                  <span>Enviar Vídeo</span>
                  <input
                    type="file"
                    accept="video/*"
                    onChange={handleVideoUpload}
                    disabled={processingMedia}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowUrlInput((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#B07D16]" />
                  <span>Link Foto/Vídeo</span>
                </button>
              </div>

              {processingMedia && (
                <p className="text-xs text-[#6D3EC2] bg-[#F3EEF9] border border-[#E3D9EE] rounded-lg px-3 py-2">
                  Enviando foto ou vídeo para o Firebase... {uploadProgress}%
                </p>
              )}

              {showUrlInput && (
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                    placeholder="https://... (imagem, MP4 ou YouTube)"
                    className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738]"
                  />
                  <button
                    type="button"
                    onClick={handleApplyExternalUrl}
                    className="px-3 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
                  >
                    Anexar
                  </button>
                </div>
              )}

              {mediaUrl && (
                <div className="relative rounded-xl overflow-hidden border border-[#D8CCE8] bg-white">
                  <button
                    type="button"
                    onClick={clearMedia}
                    aria-label="Remover mídia"
                    className="absolute top-2 right-2 z-10 p-1.5 rounded-full bg-[#241738]/75 text-white hover:bg-[#241738]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  {mediaType === 'image' ? (
                    <SafeImage
                      src={mediaUrl}
                      alt="Prévia da foto"
                      className="w-full max-h-56 object-cover"
                    />
                  ) : getYoutubeEmbedUrl(mediaUrl) ? (
                    <iframe
                      src={getYoutubeEmbedUrl(mediaUrl) || ''}
                      title="Prévia de vídeo"
                      className="w-full aspect-video"
                      allowFullScreen
                    />
                  ) : (
                    <video src={mediaUrl} controls className="w-full max-h-56 bg-black" />
                  )}
                </div>
              )}

              {formError && (
                <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={publishing || processingMedia}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{publishing ? 'Publicando...' : 'Publicar no Meu Perfil'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Profile Publications Feed */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-xl font-semibold text-[#241738]">
                Publicações de Fotos &amp; Vídeos ({posts.length})
              </h4>
              {!currentUser && (
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="text-xs font-medium text-[#6D3EC2] hover:underline"
                >
                  Entrar para curtir, comentar e repostar
                </button>
              )}
            </div>

            {actionError && (
              <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3 py-2">
                {actionError}
              </p>
            )}

            {posts.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#FAF8FC] border border-[#ECE4F5] text-center">
                <p className="text-sm text-[#5C4D73]">
                  {isOwnProfile
                    ? 'Você ainda não publicou fotos ou vídeos no seu perfil. Use o quadro acima para postar ou reposte alguma publicação de outro perfil.'
                    : `${resolvedName} ainda não publicou fotos ou vídeos no perfil.`}
                </p>
              </div>
            ) : (
              posts.map((post) => {
                const likers = likesByPost[post.id] || [];
                const hasLiked = Boolean(currentUser && likers.includes(currentUser.uid));
                const comments = commentsByPost[post.id] || [];
                const isCommentsOpen = Boolean(expandedComments[post.id]);
                const canDeletePost = Boolean(
                  currentUser && (currentUser.uid === post.uid || isAdmin)
                );
                const ytEmbed =
                  post.mediaType === 'video' && post.mediaUrl
                    ? getYoutubeEmbedUrl(post.mediaUrl)
                    : null;
                const justReposted = Boolean(repostedNoticeByPostId[post.id]);

                return (
                  <article
                    key={post.id}
                    className="p-4 md:p-5 rounded-2xl bg-white border border-[#E3D9EE] space-y-3"
                  >
                    {post.repostOfAuthorName && (
                      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#FAF7FD] border border-[#ECE4F5] text-[11px] text-[#5C4D73]">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <Repeat2 className="w-3.5 h-3.5 text-[#6D3EC2] shrink-0" />
                          <span>
                            Repostado do perfil de{' '}
                            {post.repostOfUid && onSwitchMember ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onSwitchMember(
                                    post.repostOfUid!,
                                    post.repostOfAuthorName || 'Membro',
                                    post.repostOfAuthorPhoto
                                  )
                                }
                                className="font-semibold text-[#6D3EC2] hover:underline"
                              >
                                {post.repostOfAuthorName}
                              </button>
                            ) : (
                              <strong className="text-[#241738]">
                                {post.repostOfAuthorName}
                              </strong>
                            )}
                            {post.repostOfAuthorSign ? ` · ${post.repostOfAuthorSign}` : ''}
                          </span>
                        </span>
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {post.authorPhoto || resolvedPhoto ? (
                          <SafeImage
                            src={post.authorPhoto || resolvedPhoto || ''}
                            alt={post.authorName}
                            className="w-10 h-10 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                            fallbackNode={
                              <div className="w-10 h-10 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                                {post.authorName.slice(0, 2).toUpperCase()}
                              </div>
                            }
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#EDE7F6] flex items-center justify-center text-xs font-semibold text-[#6D3EC2] shrink-0">
                            {post.authorName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#241738] truncate">
                            {post.authorName}
                            {post.authorSign ? (
                              <span className="text-xs font-normal text-[#B07D16] ml-1.5">
                                · {post.authorSign}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-[#7D6E96] font-mono tabular-nums">
                            {formatTs(post.createdAt) || 'Agora mesmo'}
                          </p>
                        </div>
                      </div>

                      {canDeletePost && (
                        <button
                          type="button"
                          onClick={() => handleDeletePost(post.id)}
                          aria-label="Excluir publicação"
                          className="p-1.5 rounded-lg text-[#8E7FA5] hover:bg-[#FDF2F2] hover:text-[#9B2C2C]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <p className="text-sm text-[#241738] leading-relaxed whitespace-pre-line">
                      {post.content}
                    </p>

                    {post.mediaUrl && post.mediaType === 'image' && (
                      <div className="rounded-xl overflow-hidden border border-[#E3D9EE] bg-[#FAF8FC]">
                        <SafeImage
                          src={post.mediaUrl}
                          alt={`Foto publicada por ${post.authorName}`}
                          className="w-full max-h-[380px] object-cover"
                        />
                      </div>
                    )}

                    {post.mediaUrl && post.mediaType === 'video' && (
                      <div className="rounded-xl overflow-hidden border border-[#E3D9EE] bg-black">
                        {ytEmbed ? (
                          <iframe
                            src={ytEmbed}
                            title={`Vídeo de ${post.authorName}`}
                            className="w-full aspect-video"
                            allowFullScreen
                          />
                        ) : (
                          <video
                            src={post.mediaUrl}
                            controls
                            playsInline
                            className="w-full max-h-[380px]"
                          />
                        )}
                      </div>
                    )}

                    {/* Actions: Like, Comment, Repost to Own Profile, Share WhatsApp */}
                    <div className="pt-2.5 border-t border-[#F0EAF7] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(post.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            hasLiked
                              ? 'bg-[#F3EEF9] text-[#6D3EC2]'
                              : 'text-[#5C4D73] hover:bg-[#FAF8FC] hover:text-[#241738]'
                          }`}
                        >
                          <Heart
                            className={`w-3.5 h-3.5 ${hasLiked ? 'fill-[#6D3EC2] text-[#6D3EC2]' : ''}`}
                          />
                          <span>
                            Curtir{likers.length > 0 ? ` (${likers.length})` : ''}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleComments(post.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#5C4D73] hover:bg-[#FAF8FC] hover:text-[#241738] transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>
                            Comentar{comments.length > 0 ? ` (${comments.length})` : ''}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={repostingId === post.id}
                          onClick={() => handleRepostToOwnProfile(post)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            justReposted
                              ? 'bg-[#EDF7F5] text-[#1C7C74]'
                              : 'text-[#5C4D73] hover:bg-[#FAF7FD] hover:text-[#6D3EC2]'
                          } disabled:opacity-55`}
                        >
                          <Repeat2 className="w-3.5 h-3.5" />
                          <span>
                            {repostingId === post.id
                              ? 'Repostando...'
                              : justReposted
                                ? 'Repostado no perfil'
                                : 'Repostar'}
                          </span>
                        </button>
                      </div>

                      <a
                        href={buildPostWhatsappShareUrl(post)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EBF5F3] text-[#1C7C74] text-xs font-medium hover:bg-[#DCF0EC] transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    </div>

                    {justReposted && currentUser && !isOwnProfile && onSwitchMember && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#EDF7F5] border border-[#BDE4DC] text-xs text-[#1C7C74]">
                        <span>Publicação repostada no seu perfil!</span>
                        <button
                          type="button"
                          onClick={() =>
                            onSwitchMember(
                              currentUser.uid,
                              currentUserName || currentUser.displayName || 'Meu Perfil',
                              currentUserPhoto || currentUser.photoURL || undefined
                            )
                          }
                          className="font-semibold text-[#6D3EC2] hover:underline shrink-0"
                        >
                          Ver no meu perfil
                        </button>
                      </div>
                    )}

                    {/* Comments Thread */}
                    {(isCommentsOpen || comments.length > 0) && (
                      <div className="pt-2.5 border-t border-[#F6F1FC] space-y-2.5">
                        {comments.map((c) => {
                          const canDeleteComment = Boolean(
                            currentUser && (currentUser.uid === c.uid || isAdmin)
                          );
                          return (
                            <div
                              key={c.id}
                              className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-[#FAF8FC] border border-[#F0EAF7]"
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSwitchMember?.(c.uid, c.authorName, c.authorPhoto)
                                  }
                                  className="shrink-0"
                                >
                                  {c.authorPhoto ? (
                                    <SafeImage
                                      src={c.authorPhoto}
                                      alt={c.authorName}
                                      className="w-7 h-7 rounded-full object-cover border border-[#D8CCE8]"
                                      fallbackNode={
                                        <div className="w-7 h-7 rounded-full bg-[#EDE7F6] flex items-center justify-center text-[10px] font-semibold text-[#6D3EC2]">
                                          {c.authorName.slice(0, 2).toUpperCase()}
                                        </div>
                                      }
                                    />
                                  ) : (
                                    <div className="w-7 h-7 rounded-full bg-[#EDE7F6] flex items-center justify-center text-[10px] font-semibold text-[#6D3EC2]">
                                      {c.authorName.slice(0, 2).toUpperCase()}
                                    </div>
                                  )}
                                </button>
                                <div className="min-w-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSwitchMember?.(c.uid, c.authorName, c.authorPhoto)
                                    }
                                    className="text-xs font-semibold text-[#241738] hover:text-[#6D3EC2] text-left"
                                  >
                                    {c.authorName}
                                    {c.authorSign ? (
                                      <span className="font-normal text-[#B07D16] ml-1">
                                        · {c.authorSign}
                                      </span>
                                    ) : null}
                                  </button>
                                  <p className="text-xs text-[#5C4D73] leading-snug mt-0.5 break-words">
                                    {c.text}
                                  </p>
                                </div>
                              </div>
                              {canDeleteComment && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(post.id, c.id)}
                                  aria-label="Remover comentário"
                                  className="p-1 text-[#8E7FA5] hover:text-[#9B2C2C] shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}

                        <form
                          onSubmit={(e) => handleAddComment(e, post.id)}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            maxLength={400}
                            value={commentDrafts[post.id] || ''}
                            onChange={(e) =>
                              setCommentDrafts((prev) => ({
                                ...prev,
                                [post.id]: e.target.value,
                              }))
                            }
                            placeholder={
                              currentUser
                                ? 'Escreva um comentário carinhoso...'
                                : 'Entre para comentar...'
                            }
                            className="flex-1 px-3 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-xs text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                          />
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] shrink-0"
                          >
                            <Send className="w-3 h-3" />
                            <span>Enviar</span>
                          </button>
                        </form>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
