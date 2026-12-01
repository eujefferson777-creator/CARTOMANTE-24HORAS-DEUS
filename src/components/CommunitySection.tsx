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
  where,
} from 'firebase/firestore';
import {
  Camera,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  Link2,
  MessageCircle,
  Repeat2,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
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
import { COMMUNITY_SANCTUARY_IMAGE, ZodiacSign } from '../data/mysticData';
import { getYoutubeEmbedUrl } from '../utils/imageResize';
import { uploadImageToFirebase, uploadVideoToFirebase } from '../utils/firebaseUpload';
import { readLocalCache, writeLocalCache } from '../utils/localCache';
import { SafeImage } from './SafeImage';

type PostCategory = 'Reflexão' | 'Depoimento' | 'Dúvida Oracular' | 'Energia do Dia';

interface CommunityPostRecord {
  id: string;
  uid: string;
  cartomanteId?: string;
  authorName: string;
  authorPhoto?: string;
  authorRole: 'Membro' | 'Cartomante';
  category: PostCategory;
  content: string;
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
  visibility: 'public';
  createdAt?: Timestamp | null;
}

interface CommunityCommentRecord {
  id: string;
  uid: string;
  authorName: string;
  authorPhoto?: string;
  authorRole: 'Membro' | 'Cartomante';
  text: string;
  createdAt?: Timestamp | null;
}

interface CommunitySectionProps {
  user: User | null;
  isAdmin?: boolean;
  userPhoto: string;
  userName: string;
  userSign?: ZodiacSign | '';
  isCartomanteUser: boolean;
  canCartomantePublishCommunity: boolean;
  myCartomanteId: string | null;
  onRequireLogin: () => void;
  onOpenMyProfile: () => void;
  onViewAuthorProfile: (uid: string, fallbackName: string, fallbackPhoto?: string) => void;
  bannerImageUrl?: string;
}

const CATEGORIES: PostCategory[] = [
  'Reflexão',
  'Energia do Dia',
  'Dúvida Oracular',
  'Depoimento',
];

const FACEBOOK_PROFILE_URL = 'https://www.facebook.com/profile.php?id=61572153489935';
const FACEBOOK_LIVES_IMAGE = '/src/assets/images/facebook_lives_cartomante_1796066538357.jpg';

function buildWhatsappShareUrl(post: CommunityPostRecord): string {
  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}${
          post.cartomanteId ? `?cartomante=${encodeURIComponent(post.cartomanteId)}` : ''
        }#comunidade`
      : '#comunidade';

  const excerpt =
    post.content.length > 220 ? `${post.content.slice(0, 217)}...` : post.content;
  const mediaHint =
    post.mediaType === 'video'
      ? '\n🎥 Confira o vídeo publicado na comunidade.'
      : post.mediaType === 'image'
        ? '\n🖼️ Confira a foto publicada na comunidade.'
        : '';

  const text = `✨ *Cartomantes 24h — Comunidade*\n*${post.authorName}* (${post.category}):\n"${excerpt}"${mediaHint}\n\nAcesse: ${baseUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export const CommunitySection: React.FC<CommunitySectionProps> = ({
  user,
  isAdmin: isAdminProp,
  userPhoto,
  userName,
  userSign,
  isCartomanteUser,
  canCartomantePublishCommunity,
  myCartomanteId,
  onRequireLogin,
  onOpenMyProfile,
  onViewAuthorProfile,
  bannerImageUrl,
}) => {
  const [posts, setPosts] = useState<CommunityPostRecord[]>(() =>
    readLocalCache<CommunityPostRecord[]>('community_posts', [])
  );
  const [likesByPost, setLikesByPost] = useState<Record<string, string[]>>({});
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommunityCommentRecord[]>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentSubmitting, setCommentSubmitting] = useState<Record<string, boolean>>({});
  const [commentErrors, setCommentErrors] = useState<Record<string, string | null>>({});

  const [filter, setFilter] = useState<'Todas' | PostCategory>('Todas');
  const [category, setCategory] = useState<PostCategory>('Reflexão');
  const [content, setContent] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [mediaProcessing, setMediaProcessing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [mediaLabel, setMediaLabel] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [repostingPostId, setRepostingPostId] = useState<string | null>(null);
  const [repostedPostId, setRepostedPostId] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const loadedMetaPostIdsRef = useRef<Set<string>>(new Set());

  const isAdmin = Boolean(isAdminProp ?? (user?.email === ADMIN_EMAIL && user?.emailVerified));
  const canPublish = Boolean(user && (isAdmin || (isCartomanteUser && canCartomantePublishCommunity)));

  useEffect(() => {
    const q = query(
      collection(db, 'communityPosts'),
      where('visibility', '==', 'public'),
      limit(24)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: CommunityPostRecord[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CommunityPostRecord, 'id'>),
        }));
        items.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setPosts(items);
        writeLocalCache('community_posts', items.slice(0, 20));
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, 'communityPosts');
      }
    );

    return () => unsubscribe();
  }, []);

  // Load likes/comments once per visible post ID (avoids 40 open onSnapshot streams)
  useEffect(() => {
    if (posts.length === 0 || isFirestoreQuotaExceeded()) return;
    let cancelled = false;
    const topPosts = posts.slice(0, 12).filter((p) => !loadedMetaPostIdsRef.current.has(p.id));
    if (topPosts.length === 0) return;

    topPosts.forEach((p) => loadedMetaPostIdsRef.current.add(p.id));

    void Promise.all(
      topPosts.map(async (post) => {
        if (cancelled) return;
        try {
          const commentsSnap = await getDocs(
            query(collection(db, 'communityPosts', post.id, 'comments'), limit(25))
          );
          if (!cancelled) {
            const cItems: CommunityCommentRecord[] = commentsSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<CommunityCommentRecord, 'id'>),
            }));
            cItems.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
            setCommentsByPost((prev) => ({ ...prev, [post.id]: cItems }));
          }
          if (user) {
            const likesSnap = await getDocs(
              query(collection(db, 'communityPosts', post.id, 'likes'), limit(100))
            );
            if (!cancelled) {
              setLikesByPost((prev) => ({
                ...prev,
                [post.id]: likesSnap.docs.map((d) => d.id),
              }));
            }
          }
        } catch (err) {
          logFirestoreError(err, OperationType.LIST, `communityPosts/${post.id}/comments`);
        }
      })
    );

    return () => {
      cancelled = true;
    };
  }, [user, posts]);

  const clearMedia = () => {
    setMediaType(null);
    setMediaUrl('');
    setMediaUrlInput('');
    setMediaLabel(null);
    setShowUrlInput(false);
    if (imageInputRef.current) imageInputRef.current.value = '';
    if (videoInputRef.current) videoInputRef.current.value = '';
  };

  const handleSelectImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setErrorMsg(null);
    setMediaProcessing(true);
    setUploadProgress(0);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'community',
        ownerId: user.uid,
        squareCrop: false,
        maxDimension: 1280,
        quality: 0.85,
        onProgress: setUploadProgress,
      });
      setMediaType('image');
      setMediaUrl(result.url);
      setMediaLabel(result.usedFirebaseStorage ? `${file.name} (Firebase)` : file.name);
      setShowUrlInput(false);
      setMediaUrlInput('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar a foto.');
    } finally {
      setMediaProcessing(false);
      e.target.value = '';
    }
  };

  const handleSelectVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setErrorMsg(null);
    setMediaProcessing(true);
    setUploadProgress(0);
    try {
      const result = await uploadVideoToFirebase({
        file,
        folder: 'community',
        ownerId: user.uid,
        onProgress: setUploadProgress,
      });
      setMediaType('video');
      setMediaUrl(result.url);
      setMediaLabel(result.usedFirebaseStorage ? `${file.name} (Firebase)` : file.name);
      setShowUrlInput(false);
      setMediaUrlInput('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar o vídeo.');
    } finally {
      setMediaProcessing(false);
      e.target.value = '';
    }
  };

  const handleApplyExternalUrl = (forcedType?: 'image' | 'video') => {
    setErrorMsg(null);
    const trimmed = mediaUrlInput.trim();
    if (!trimmed.startsWith('https://') || trimmed.length < 10) {
      setErrorMsg('Informe um link válido iniciado por https://');
      return;
    }
    if (trimmed.length > 750000) {
      setErrorMsg('O link informado excede o tamanho máximo permitido.');
      return;
    }
    const looksLikeVideo =
      forcedType === 'video' ||
      Boolean(getYoutubeEmbedUrl(trimmed)) ||
      /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(trimmed);

    setMediaType(forcedType || (looksLikeVideo ? 'video' : 'image'));
    setMediaUrl(trimmed);
    setMediaLabel('Link externo anexado');
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!user) {
      onRequireLogin();
      return;
    }

    if (!canPublish) {
      setErrorMsg('Somente cartomantes credenciadas podem publicar na comunidade.');
      return;
    }

    const cleanContent = content.trim().slice(0, 600);
    if (cleanContent.length < 3) {
      setErrorMsg('Escreva uma mensagem ou legenda com pelo menos 3 caracteres.');
      return;
    }

    if (mediaUrl && (mediaUrl.length > 750000 || !mediaType)) {
      setErrorMsg('A mídia anexada excede o limite suportado. Escolha outro arquivo ou link.');
      return;
    }

    const postId = `post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safeName = (userName || user.displayName || 'Cartomante').slice(0, 120);
    const safePhoto = (userPhoto || user.photoURL || '').slice(0, 100000);

    setPosting(true);
    try {
      await setDoc(doc(db, 'communityPosts', postId), {
        uid: user.uid,
        ...(myCartomanteId ? { cartomanteId: myCartomanteId } : {}),
        authorName: safeName,
        ...(safePhoto ? { authorPhoto: safePhoto } : {}),
        authorRole: 'Cartomante',
        category,
        content: cleanContent,
        ...(mediaUrl && mediaType ? { mediaType, mediaUrl } : {}),
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setContent('');
      clearMedia();
    } catch (err) {
      setErrorMsg('Não foi possível publicar na comunidade. Verifique sua permissão.');
      try {
        handleFirestoreError(err, OperationType.CREATE, `communityPosts/${postId}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setPosting(false);
    }
  };

  const handleToggleLike = async (postId: string) => {
    setActionError(null);
    if (!user) {
      onRequireLogin();
      return;
    }

    const currentLikes = likesByPost[postId] || [];
    const alreadyLiked = currentLikes.includes(user.uid);
    const likeRef = doc(db, 'communityPosts', postId, 'likes', user.uid);

    // Optimistic update
    setLikesByPost((prev) => ({
      ...prev,
      [postId]: alreadyLiked
        ? currentLikes.filter((id) => id !== user.uid)
        : [...currentLikes, user.uid],
    }));

    try {
      if (alreadyLiked) {
        await deleteDoc(likeRef);
      } else {
        await setDoc(likeRef, {
          uid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      // Revert on failure
      setLikesByPost((prev) => ({ ...prev, [postId]: currentLikes }));
      setActionError('Não foi possível registrar sua curtida.');
      try {
        handleFirestoreError(
          err,
          alreadyLiked ? OperationType.DELETE : OperationType.CREATE,
          `communityPosts/${postId}/likes/${user.uid}`
        );
      } catch {
        // Logged
      }
    }
  };

  const handleRepostToProfile = async (post: CommunityPostRecord) => {
    setActionError(null);
    if (!user) {
      onRequireLogin();
      return;
    }

    const newPostId = `ppost_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safeName = (userName || user.displayName || user.email || 'Membro').slice(0, 120);
    const safePhoto = (userPhoto || user.photoURL || '').slice(0, 100000);

    setRepostingPostId(post.id);
    try {
      await setDoc(doc(db, 'profilePosts', newPostId), {
        uid: user.uid,
        authorName: safeName,
        ...(safePhoto ? { authorPhoto: safePhoto } : {}),
        ...(userSign ? { authorSign: userSign } : {}),
        content: post.content.slice(0, 600),
        ...(post.mediaUrl && post.mediaType
          ? { mediaType: post.mediaType, mediaUrl: post.mediaUrl }
          : {}),
        repostOfPostId: post.id,
        repostOfUid: post.uid,
        repostOfAuthorName: post.authorName.slice(0, 120),
        ...(post.authorPhoto ? { repostOfAuthorPhoto: post.authorPhoto.slice(0, 100000) } : {}),
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setRepostedPostId(post.id);
    } catch (err) {
      setActionError('Não foi possível repostar esta publicação no seu perfil.');
      try {
        handleFirestoreError(err, OperationType.CREATE, `profilePosts/${newPostId}`);
      } catch {
        // Logged
      }
    } finally {
      setRepostingPostId(null);
    }
  };

  const handleToggleComments = (postId: string) => {
    const nextOpen = !expandedComments[postId];
    setExpandedComments((prev) => ({ ...prev, [postId]: nextOpen }));
    if (nextOpen && !loadedMetaPostIdsRef.current.has(postId) && !isFirestoreQuotaExceeded()) {
      loadedMetaPostIdsRef.current.add(postId);
      void getDocs(query(collection(db, 'communityPosts', postId, 'comments'), limit(25)))
        .then((snap) => {
          const cItems: CommunityCommentRecord[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CommunityCommentRecord, 'id'>),
          }));
          cItems.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
          setCommentsByPost((prev) => ({ ...prev, [postId]: cItems }));
        })
        .catch(() => {});
    }
  };

  const handleSubmitComment = async (e: React.FormEvent, postId: string) => {
    e.preventDefault();
    setCommentErrors((prev) => ({ ...prev, [postId]: null }));

    if (!user) {
      onRequireLogin();
      return;
    }

    const rawText = (commentDrafts[postId] || '').trim().slice(0, 400);
    if (!rawText) {
      setCommentErrors((prev) => ({ ...prev, [postId]: 'Escreva um comentário antes de enviar.' }));
      return;
    }

    const commentId = `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safeName = (userName || user.displayName || 'Visitante').slice(0, 120);
    const safePhoto = (userPhoto || user.photoURL || '').slice(0, 100000);
    const role: 'Membro' | 'Cartomante' =
      myCartomanteId || isCartomanteUser || isAdmin ? 'Cartomante' : 'Membro';

    setCommentSubmitting((prev) => ({ ...prev, [postId]: true }));
    try {
      await setDoc(doc(db, 'communityPosts', postId, 'comments', commentId), {
        uid: user.uid,
        authorName: safeName,
        ...(safePhoto ? { authorPhoto: safePhoto } : {}),
        authorRole: role,
        text: rawText,
        createdAt: serverTimestamp(),
      });
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: [
          ...(prev[postId] || []),
          {
            id: commentId,
            uid: user.uid,
            authorName: safeName,
            ...(safePhoto ? { authorPhoto: safePhoto } : {}),
            authorRole: role,
            text: rawText,
            createdAt: null,
          },
        ],
      }));
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      setExpandedComments((prev) => ({ ...prev, [postId]: true }));
    } catch (err) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: 'Não foi possível enviar o comentário.',
      }));
      try {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `communityPosts/${postId}/comments/${commentId}`
        );
      } catch {
        // Logged
      }
    } finally {
      setCommentSubmitting((prev) => ({ ...prev, [postId]: false }));
    }
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    setActionError(null);
    const previous = commentsByPost[postId] || [];
    setCommentsByPost((prev) => ({
      ...prev,
      [postId]: previous.filter((c) => c.id !== commentId),
    }));
    try {
      await deleteDoc(doc(db, 'communityPosts', postId, 'comments', commentId));
    } catch (err) {
      setCommentsByPost((prev) => ({ ...prev, [postId]: previous }));
      setActionError('Não foi possível excluir o comentário.');
      try {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `communityPosts/${postId}/comments/${commentId}`
        );
      } catch {
        // Logged
      }
    }
  };

  const handleDeletePost = async (postId: string) => {
    setActionError(null);
    try {
      await deleteDoc(doc(db, 'communityPosts', postId));
    } catch (err) {
      setActionError('Não foi possível excluir esta publicação.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `communityPosts/${postId}`);
      } catch {
        // Logged
      }
    }
  };

  const visiblePosts =
    filter === 'Todas' ? posts : posts.filter((p) => p.category === filter);

  return (
    <section id="comunidade" className="py-16 md:py-20 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#B07D16] mb-2">
              Autorização Exclusiva do Administrador
            </p>
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#241738] text-balance">
              Comunidade Espiritual Cartomantes 24h
            </h2>
            <p className="mt-3 text-base text-[#5C4D73] leading-relaxed">
              Apenas o administrador libera cartomantes para publicar mensagens, fotos e vídeos na
              comunidade. Todos os usuários podem curtir, comentar, compartilhar no WhatsApp e
              publicar em seus próprios perfis.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filtrar publicações da comunidade"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE] self-start"
          >
            {(['Todas', ...CATEGORIES] as ('Todas' | PostCategory)[]).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={filter === tab}
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab
                    ? 'bg-white text-[#241738] shadow-sm'
                    : 'text-[#5C4D73] hover:text-[#241738]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Configurable Community Sanctuary Cover */}
        <div className="mb-6 relative rounded-2xl overflow-hidden border border-[#E3D9EE] h-44 sm:h-56 bg-[#160E24]">
          <SafeImage
            src={bannerImageUrl || COMMUNITY_SANCTUARY_IMAGE}
            alt="Círculo espiritual da comunidade Cartomantes 24h"
            fallbackSrc={COMMUNITY_SANCTUARY_IMAGE}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#120A20]/90 via-[#120A20]/45 to-transparent p-4 sm:p-5 text-white flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E6B85C]">
                Mural &amp; Mensagens Diárias
              </p>
              <p className="font-display text-lg sm:text-xl font-semibold text-white">
                Partilhas espirituais de Tarot, Baralho Cigano e vibração do dia
              </p>
            </div>
          </div>
        </div>

        {/* Official Facebook Lives & Community Spotlight */}
        <div className="mb-8 rounded-2xl bg-[#FAF8FC] border border-[#D8CCE8] overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
          <a
            href={FACEBOOK_PROFILE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Abrir perfil Cartomante 24 Horas no Facebook para acompanhar as lives"
            className="md:col-span-5 relative min-h-[210px] bg-[#160E24] overflow-hidden group block"
          >
            <SafeImage
              src={FACEBOOK_LIVES_IMAGE}
              alt="Lives pelo Facebook do perfil Cartomante 24 Horas com leitura de tarot ao vivo"
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              fallbackNode={
                <div className="w-full h-full min-h-[210px] bg-gradient-to-br from-[#241738] to-[#6D3EC2] flex flex-col items-center justify-center p-6 text-white text-center gap-2">
                  <Video className="w-8 h-8 text-[#F5D58E]" />
                  <span className="font-display text-lg font-semibold">Lives pelo Facebook</span>
                </div>
              }
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0D0817]/90 via-[#0D0817]/45 to-transparent p-4 text-white">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F5D58E]">
                Transmissões ao Vivo · Facebook
              </p>
              <p className="text-xs text-[#EAE2F8] mt-0.5">
                Perfil Cartomante 24 Horas
              </p>
            </div>
          </a>

          <div className="md:col-span-7 p-6 flex flex-col justify-between gap-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B07D16]">
                Lives pelo Facebook · Comunidade Oficial
              </p>
              <h3 className="font-display text-2xl font-semibold text-[#241738] mt-1">
                Acompanhe nossas lives de Tarot no perfil Cartomante 24 Horas
              </h3>
              <p className="text-sm text-[#5C4D73] mt-2 leading-relaxed">
                Participe das transmissões ao vivo, tiragens coletivas e recados espirituais
                diários diretamente na página oficial do Facebook.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <a
                href={FACEBOOK_PROFILE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] transition-colors whitespace-nowrap shrink-0"
              >
                <Video className="w-3.5 h-3.5" />
                <span>Assistir Lives no Facebook</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Panel: Cartomante-Only Composer OR Member Participation Guide */}
          <div className="lg:col-span-5">
            {canPublish ? (
              <form
                onSubmit={handlePublish}
                className="relative parchment-surface border border-[#E3D9EE] rounded-2xl p-6"
              >
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {user && (userPhoto || user.photoURL) ? (
                      <SafeImage
                        src={userPhoto || user.photoURL || ''}
                        alt={userName || 'Perfil'}
                        className="w-11 h-11 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                        fallbackNode={
                          <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-lg font-semibold text-[#6D3EC2] shrink-0">
                            <Sparkles className="w-5 h-5" />
                          </div>
                        }
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-lg font-semibold text-[#6D3EC2] shrink-0">
                        <Sparkles className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="font-display text-2xl font-semibold text-[#241738]">
                        Publicar na Comunidade
                      </h3>
                      <p className="text-xs text-[#1C7C74] truncate">
                        Cartomante · {userName || user?.displayName}
                      </p>
                    </div>
                  </div>

                  {user && (
                    <button
                      type="button"
                      onClick={onOpenMyProfile}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#6D3EC2]" />
                      <span>Perfil</span>
                    </button>
                  )}
                </div>

                <div className="mb-4">
                  <label
                    htmlFor="community-category"
                    className="block text-xs font-medium text-[#241738] mb-1.5"
                  >
                    Tema da publicação
                  </label>
                  <select
                    id="community-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PostCategory)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mb-4">
                  <label
                    htmlFor="community-content"
                    className="block text-xs font-medium text-[#241738] mb-1.5"
                  >
                    Mensagem, tiragem ou orientação do dia
                  </label>
                  <textarea
                    id="community-content"
                    rows={4}
                    maxLength={600}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Compartilhe uma orientação espiritual, foto da mesa ou vídeo curto com a comunidade..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  />
                </div>

                {/* Upload Photo / Video / Link */}
                <div className="mb-4 space-y-3">
                  <p className="text-xs font-medium text-[#241738]">
                    Anexar Foto ou Vídeo (opcional)
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleSelectImageFile}
                      className="hidden"
                    />
                    <input
                      ref={videoInputRef}
                      type="file"
                      accept="video/*"
                      onChange={handleSelectVideoFile}
                      className="hidden"
                    />

                    <button
                      type="button"
                      disabled={mediaProcessing}
                      onClick={() => imageInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors disabled:opacity-60"
                    >
                      <ImageIcon className="w-4 h-4 text-[#6D3EC2]" />
                      <span>Enviar Foto</span>
                    </button>

                    <button
                      type="button"
                      disabled={mediaProcessing}
                      onClick={() => videoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors disabled:opacity-60"
                    >
                      <Video className="w-4 h-4 text-[#1C7C74]" />
                      <span>Enviar Vídeo</span>
                    </button>

                    <button
                      type="button"
                      disabled={mediaProcessing}
                      onClick={() => setShowUrlInput((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs font-medium text-[#5C4D73] hover:border-[#6D3EC2] hover:text-[#241738] transition-colors disabled:opacity-60"
                    >
                      <Link2 className="w-4 h-4" />
                      <span>Link</span>
                    </button>
                  </div>

                  {mediaProcessing && (
                    <p className="text-xs text-[#6D3EC2] bg-[#F3EEF9] border border-[#E3D9EE] rounded-lg px-3 py-2">
                      Enviando foto ou vídeo para o Firebase... {uploadProgress}%
                    </p>
                  )}

                  {showUrlInput && (
                    <div className="p-3 rounded-xl bg-white border border-[#D8CCE8] space-y-2">
                      <input
                        type="url"
                        value={mediaUrlInput}
                        onChange={(e) => setMediaUrlInput(e.target.value)}
                        placeholder="https://... (link de foto, vídeo MP4 ou YouTube)"
                        className="w-full px-3 py-2 rounded-lg bg-[#FAF7F2] border border-[#E3D9EE] text-xs text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleApplyExternalUrl('image')}
                          className="px-2.5 py-1.5 rounded-md bg-[#EFE9F7] text-[11px] font-medium text-[#241738] hover:bg-[#E3D9EE]"
                        >
                          Usar como Foto
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyExternalUrl('video')}
                          className="px-2.5 py-1.5 rounded-md bg-[#EBF5F3] text-[11px] font-medium text-[#1C7C74] hover:bg-[#D9ECE8]"
                        >
                          Usar como Vídeo
                        </button>
                      </div>
                    </div>
                  )}

                  {mediaUrl && mediaType && (
                    <div className="relative rounded-xl overflow-hidden border border-[#D8CCE8] bg-white p-2">
                      <div className="flex items-center justify-between gap-2 px-1 pb-2">
                        <span className="text-[11px] font-medium text-[#5C4D73] truncate">
                          {mediaType === 'video' ? 'Vídeo anexado' : 'Foto anexada'}
                          {mediaLabel ? ` · ${mediaLabel}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={clearMedia}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9B2C2C] hover:underline shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                          Remover
                        </button>
                      </div>

                      {mediaType === 'image' ? (
                        <SafeImage
                          src={mediaUrl}
                          alt="Pré-visualização da foto"
                          className="w-full max-h-60 object-cover rounded-lg"
                        />
                      ) : getYoutubeEmbedUrl(mediaUrl) ? (
                        <div className="aspect-video w-full rounded-lg overflow-hidden bg-black">
                          <iframe
                            src={getYoutubeEmbedUrl(mediaUrl) || ''}
                            title="Pré-visualização do vídeo"
                            className="w-full h-full"
                            allowFullScreen
                          />
                        </div>
                      ) : (
                        <video
                          src={mediaUrl}
                          controls
                          playsInline
                          className="w-full max-h-60 rounded-lg bg-black"
                        />
                      )}
                    </div>
                  )}
                </div>

                {errorMsg && (
                  <p className="mb-3 text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={posting || mediaProcessing}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{posting ? 'Publicando...' : 'Publicar na Comunidade'}</span>
                </button>
              </form>
            ) : (
              <div className="parchment-surface border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] flex items-center justify-center text-[#6D3EC2] shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-2xl font-semibold text-[#241738]">
                      {isCartomanteUser
                        ? 'Aguardando Liberação do Administrador'
                        : 'Publicações Liberadas Pelo Administrador'}
                    </h3>
                    <p className="mt-1 text-sm text-[#5C4D73] leading-relaxed">
                      {isCartomanteUser
                        ? 'Somente o administrador pode autorizar sua conta de cartomante a publicar no mural da comunidade. Enquanto isso, você pode publicar fotos e vídeos no seu próprio Perfil.'
                        : 'Apenas cartomantes autorizadas pelo administrador publicam nesta comunidade. Você pode publicar fotos e vídeos no seu próprio Perfil para outros usuários curtirem e comentarem!'}
                    </p>
                  </div>
                </div>

                <div className="bg-white/80 border border-[#E3D9EE] rounded-xl p-4 space-y-2 text-xs text-[#5C4D73]">
                  <p className="font-semibold text-[#241738]">Como você pode participar:</p>
                  <p>• Curta e comente as publicações da comunidade ou dos perfis dos usuários.</p>
                  <p>• Publique fotos e vídeos no seu próprio Perfil para receber curtidas e comentários.</p>
                  <p>• Compartilhe qualquer publicação pelo WhatsApp com um clique.</p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {!user ? (
                    <button
                      type="button"
                      onClick={onRequireLogin}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
                    >
                      <span>Entrar para Curtir, Comentar e Repostar</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenMyProfile}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Abrir Meu Perfil &amp; Publicar</span>
                    </button>
                  )}

                  <a
                    href="#trabalhe-conosco"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#6D3EC2] hover:border-[#6D3EC2] transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Sou Cartomante · Inscrever-se</span>
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Community Feed */}
          <div className="lg:col-span-7 space-y-5">
            {actionError && (
              <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-4 py-2.5">
                {actionError}
              </p>
            )}
            {visiblePosts.length === 0 ? (
              <div className="bg-white border border-[#E3D9EE] rounded-2xl p-8 text-center">
                <p className="font-display text-2xl font-semibold text-[#241738] mb-2">
                  Mural das Cartomantes
                </p>
                <p className="text-sm text-[#5C4D73]">
                  Nenhuma publicação nesta categoria ainda. Assim que uma cartomante credenciada
                  publicar uma mensagem, foto ou vídeo, ela aparecerá aqui em tempo real.
                </p>
              </div>
            ) : (
              visiblePosts.map((post) => {
                const postLikes = likesByPost[post.id] || [];
                const likedByMe = Boolean(user && postLikes.includes(user.uid));
                const postComments = commentsByPost[post.id] || [];
                const isCommentsOpen = Boolean(expandedComments[post.id]);
                const canDelete = Boolean(user && (post.uid === user.uid || isAdmin));
                const ytEmbed = post.mediaUrl ? getYoutubeEmbedUrl(post.mediaUrl) : null;
                const whatsappHref = buildWhatsappShareUrl(post);
                const commentDraft = commentDrafts[post.id] || '';
                const commentError = commentErrors[post.id];
                const isSendingComment = Boolean(commentSubmitting[post.id]);

                return (
                  <article
                    key={post.id}
                    className="mystic-card bg-white border border-[#E3D9EE] rounded-2xl p-6"
                  >
                    {/* Author Header */}
                    <div className="flex items-start justify-between gap-4 mb-3">
                      <button
                        type="button"
                        onClick={() =>
                          onViewAuthorProfile(post.uid, post.authorName, post.authorPhoto)
                        }
                        className="flex items-center gap-3 min-w-0 text-left group"
                      >
                        {post.authorPhoto ? (
                          <SafeImage
                            src={post.authorPhoto}
                            alt={post.authorName}
                            className="w-11 h-11 rounded-full object-cover border border-[#D8CCE8] group-hover:border-[#6D3EC2] transition-colors shrink-0"
                            fallbackNode={
                              <div className="w-11 h-11 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] group-hover:border-[#6D3EC2] flex items-center justify-center text-sm font-semibold text-[#6D3EC2] shrink-0">
                                {post.authorName.slice(0, 2).toUpperCase()}
                              </div>
                            }
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-full bg-[#EDE7F6] border border-[#D8CCE8] group-hover:border-[#6D3EC2] flex items-center justify-center text-sm font-semibold text-[#6D3EC2] shrink-0">
                            {post.authorName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#241738] group-hover:text-[#6D3EC2] truncate transition-colors">
                            {post.authorName}
                          </p>
                          <p className="text-xs text-[#5C4D73]">
                            {post.authorRole} · {post.category} ·{' '}
                            <span className="font-mono tabular-nums">
                              {post.createdAt?.toDate
                                ? post.createdAt.toDate().toLocaleString('pt-BR', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })
                                : 'Agora'}
                            </span>
                          </p>
                        </div>
                      </button>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeletePost(post.id)}
                          aria-label="Excluir publicação"
                          className="p-1.5 text-[#8E7FA5] hover:text-[#9B2C2C] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* Text Content */}
                    <p className="text-sm text-[#241738] leading-relaxed whitespace-pre-line">
                      {post.content}
                    </p>

                    {/* Photo or Video Media */}
                    {post.mediaUrl && (
                      <div className="mt-4 rounded-xl overflow-hidden border border-[#E3D9EE] bg-[#FAF7F2]">
                        {post.mediaType === 'video' ? (
                          ytEmbed ? (
                            <div className="aspect-video w-full bg-black">
                              <iframe
                                src={ytEmbed}
                                title={`Vídeo de ${post.authorName}`}
                                className="w-full h-full"
                                allowFullScreen
                              />
                            </div>
                          ) : (
                            <video
                              src={post.mediaUrl}
                              controls
                              playsInline
                              preload="metadata"
                              className="w-full max-h-[440px] bg-black"
                            />
                          )
                        ) : (
                          <SafeImage
                            src={post.mediaUrl}
                            alt={`Foto publicada por ${post.authorName}`}
                            className="w-full max-h-[460px] object-cover"
                          />
                        )}
                      </div>
                    )}

                    {/* Actions: Like, Comment, Repost to Profile, Share on WhatsApp */}
                    <div className="mt-4 pt-3 border-t border-[#F0EAF7] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(post.id)}
                          className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                            likedByMe ? 'text-[#6D3EC2]' : 'text-[#5C4D73] hover:text-[#241738]'
                          }`}
                        >
                          <Heart
                            className={`w-4 h-4 ${
                              likedByMe ? 'fill-[#6D3EC2] text-[#6D3EC2]' : ''
                            }`}
                          />
                          <span>
                            {likedByMe ? 'Curtiu' : 'Curtir'}{' '}
                            <span className="font-mono tabular-nums">
                              {postLikes.length > 0 ? `(${postLikes.length})` : ''}
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleComments(post.id)}
                          className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                            isCommentsOpen
                              ? 'text-[#6D3EC2]'
                              : 'text-[#5C4D73] hover:text-[#241738]'
                          }`}
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>
                            Comentar{' '}
                            <span className="font-mono tabular-nums">
                              {postComments.length > 0 ? `(${postComments.length})` : ''}
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={repostingPostId === post.id}
                          onClick={() => handleRepostToProfile(post)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C4D73] hover:text-[#6D3EC2] transition-colors disabled:opacity-50"
                        >
                          <Repeat2 className="w-4 h-4" />
                          <span>
                            {repostingPostId === post.id
                              ? 'Repostando...'
                              : 'Repostar no Perfil'}
                          </span>
                        </button>
                      </div>

                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EBF5F3] border border-[#C6E5DF] text-xs font-medium text-[#1C7C74] hover:bg-[#DCF0EC] transition-colors whitespace-nowrap"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Compartilhar no WhatsApp</span>
                      </a>
                    </div>

                    {repostedPostId === post.id && user && (
                      <div className="mt-2.5 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#EDF7F5] border border-[#BDE4DC] text-[11px] text-[#1C7C74]">
                        <span>Publicação repostada no seu perfil!</span>
                        <button
                          type="button"
                          onClick={() =>
                            onViewAuthorProfile(
                              user.uid,
                              userName || user.displayName || 'Meu Perfil',
                              userPhoto || user.photoURL || undefined
                            )
                          }
                          className="font-semibold underline hover:text-[#145C56]"
                        >
                          Ver no meu perfil
                        </button>
                      </div>
                    )}

                    {/* Comments Thread (shown when toggled or when comments already exist) */}
                    {(isCommentsOpen || postComments.length > 0) && (
                      <div className="mt-4 pt-3 border-t border-[#F4EFFA] space-y-3">
                        {postComments.length > 0 && (
                          <div className="space-y-2.5">
                            {(isCommentsOpen ? postComments : postComments.slice(-2)).map(
                              (comment) => {
                                const canDeleteComment = Boolean(
                                  user && (comment.uid === user.uid || isAdmin)
                                );
                                return (
                                  <div
                                    key={comment.id}
                                    className="flex items-start justify-between gap-2.5 bg-[#FAF7F2] border border-[#ECE4F5] rounded-xl px-3.5 py-2.5"
                                  >
                                    <div className="flex items-start gap-2.5 min-w-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onViewAuthorProfile(
                                            comment.uid,
                                            comment.authorName,
                                            comment.authorPhoto
                                          )
                                        }
                                        className="shrink-0 mt-0.5"
                                      >
                                        {comment.authorPhoto ? (
                                          <SafeImage
                                            src={comment.authorPhoto}
                                            alt={comment.authorName}
                                            className="w-7 h-7 rounded-full object-cover border border-[#D8CCE8]"
                                            fallbackNode={
                                              <div className="w-7 h-7 rounded-full bg-[#EDE7F6] flex items-center justify-center text-[10px] font-semibold text-[#6D3EC2]">
                                                {comment.authorName.slice(0, 2).toUpperCase()}
                                              </div>
                                            }
                                          />
                                        ) : (
                                          <div className="w-7 h-7 rounded-full bg-[#EDE7F6] flex items-center justify-center text-[10px] font-semibold text-[#6D3EC2]">
                                            {comment.authorName.slice(0, 2).toUpperCase()}
                                          </div>
                                        )}
                                      </button>
                                      <div className="min-w-0">
                                        <p className="text-xs font-semibold text-[#241738]">
                                          {comment.authorName}{' '}
                                          <span className="font-normal text-[#8E7FA5]">
                                            · {comment.authorRole}
                                          </span>
                                        </p>
                                        <p className="text-xs text-[#241738] leading-relaxed mt-0.5 break-words">
                                          {comment.text}
                                        </p>
                                      </div>
                                    </div>

                                    {canDeleteComment && (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteComment(post.id, comment.id)}
                                        aria-label="Excluir comentário"
                                        className="p-1 text-[#8E7FA5] hover:text-[#9B2C2C] transition-colors shrink-0"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                );
                              }
                            )}

                            {!isCommentsOpen && postComments.length > 2 && (
                              <button
                                type="button"
                                onClick={() => handleToggleComments(post.id)}
                                className="text-xs font-medium text-[#6D3EC2] hover:underline"
                              >
                                Ver todos os {postComments.length} comentários
                              </button>
                            )}
                          </div>
                        )}

                        {user ? (
                          <form
                            onSubmit={(e) => handleSubmitComment(e, post.id)}
                            className="flex items-center gap-2"
                          >
                            <input
                              type="text"
                              maxLength={400}
                              value={commentDraft}
                              onChange={(e) =>
                                setCommentDrafts((prev) => ({
                                  ...prev,
                                  [post.id]: e.target.value,
                                }))
                              }
                              placeholder="Escreva um comentário..."
                              className="flex-1 min-w-0 px-3.5 py-2 rounded-lg bg-[#FAF7F2] border border-[#D8CCE8] text-xs text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                            />
                            <button
                              type="submit"
                              disabled={isSendingComment}
                              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60 shrink-0"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{isSendingComment ? '...' : 'Enviar'}</span>
                            </button>
                          </form>
                        ) : (
                          isCommentsOpen && (
                            <button
                              type="button"
                              onClick={onRequireLogin}
                              className="text-xs font-medium text-[#6D3EC2] hover:underline"
                            >
                              Entre na sua conta para comentar nesta publicação
                            </button>
                          )
                        )}

                        {commentError && (
                          <p className="text-[11px] text-[#9B2C2C]">{commentError}</p>
                        )}
                      </div>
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
