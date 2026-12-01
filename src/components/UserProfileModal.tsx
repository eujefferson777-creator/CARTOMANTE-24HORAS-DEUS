import React, { useState } from 'react';
import { updateProfile, User } from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Camera, Check, Sparkles, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { SIGN_ELEMENTS, ZODIAC_SIGNS, ZodiacSign } from '../data/mysticData';
import { uploadImageToFirebase } from '../utils/firebaseUpload';
import { SafeImage } from './SafeImage';

interface UserProfileModalProps {
  user: User;
  targetUid?: string;
  targetEmail?: string;
  currentName: string;
  currentPhoto: string;
  currentBio: string;
  currentSign: ZodiacSign | '';
  roleLabel?: string;
  onClose: () => void;
  onSaved: (next: {
    displayName: string;
    photoURL: string;
    bio: string;
    sign: ZodiacSign | '';
  }) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  user,
  targetUid,
  targetEmail,
  currentName,
  currentPhoto,
  currentBio,
  currentSign,
  roleLabel = 'Membro do Santuário',
  onClose,
  onSaved,
}) => {
  const effectiveUid = targetUid || user.uid;
  const isEditingSelf = effectiveUid === user.uid;
  const displayEmail = targetEmail || (isEditingSelf ? user.email : 'Usuário autenticado');
  const [displayName, setDisplayName] = useState(currentName);
  const [photoURL, setPhotoURL] = useState(currentPhoto);
  const [bio, setBio] = useState(currentBio);
  const [sign, setSign] = useState<ZodiacSign | ''>(currentSign);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setUploadProgress(0);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'avatars',
        ownerId: effectiveUid,
        squareCrop: true,
        maxDimension: 400,
        quality: 0.84,
        onProgress: setUploadProgress,
      });
      setPhotoURL(result.url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar foto.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanName = displayName.trim().slice(0, 120);
    const cleanBio = bio.trim().slice(0, 500);
    const cleanPhoto = photoURL.trim();
    const cleanSign = sign;

    if (cleanName.length < 1) {
      setErrorMsg('Informe um nome de exibição.');
      return;
    }

    if (cleanPhoto && cleanPhoto.length > 100000) {
      setErrorMsg('A foto selecionada ficou muito pesada. Escolha outra imagem.');
      return;
    }

    setSaving(true);
    try {
      const userPayload: Record<string, unknown> = {
        displayName: cleanName,
        bio: cleanBio,
        photoURL: cleanPhoto ? cleanPhoto : deleteField(),
        sign: cleanSign ? cleanSign : deleteField(),
        updatedAt: serverTimestamp(),
      };

      try {
        await updateDoc(doc(db, 'users', effectiveUid), userPayload);
      } catch {
        if (isEditingSelf && user.email) {
          await setDoc(doc(db, 'users', effectiveUid), {
            uid: effectiveUid,
            email: user.email.trim().slice(0, 256),
            displayName: cleanName,
            ...(cleanPhoto ? { photoURL: cleanPhoto } : {}),
            ...(cleanBio ? { bio: cleanBio } : {}),
            ...(cleanSign ? { sign: cleanSign } : {}),
            status: 'online',
            visitCount: 1,
            lastEntryAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          throw new Error('users-doc-missing');
        }
      }

      const presenceRef = doc(db, 'presence', effectiveUid);
      try {
        await updateDoc(presenceRef, userPayload);
      } catch {
        await setDoc(presenceRef, {
          uid: effectiveUid,
          displayName: cleanName,
          ...(cleanPhoto ? { photoURL: cleanPhoto } : {}),
          ...(cleanBio ? { bio: cleanBio } : {}),
          ...(cleanSign ? { sign: cleanSign } : {}),
          status: isEditingSelf ? 'online' : 'offline',
          visibility: 'public',
          lastEntryAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Sync updated profile photo & name to authored community posts
      const communityPostsSnap = await getDocs(
        query(
          collection(db, 'communityPosts'),
          where('uid', '==', effectiveUid),
          where('visibility', '==', 'public')
        )
      );
      await Promise.all(
        communityPostsSnap.docs.map((d) =>
          updateDoc(d.ref, {
            authorName: cleanName,
            authorPhoto: cleanPhoto ? cleanPhoto : deleteField(),
            updatedAt: serverTimestamp(),
          }).catch(() => {})
        )
      );

      // Sync updated profile photo, name & sign to personal profile posts
      const profilePostsSnap = await getDocs(
        query(
          collection(db, 'profilePosts'),
          where('uid', '==', effectiveUid),
          where('visibility', '==', 'public')
        )
      );
      await Promise.all(
        profilePostsSnap.docs.map((d) =>
          updateDoc(d.ref, {
            authorName: cleanName,
            authorPhoto: cleanPhoto ? cleanPhoto : deleteField(),
            authorSign: cleanSign ? cleanSign : deleteField(),
            updatedAt: serverTimestamp(),
          }).catch(() => {})
        )
      );

      // Sync updated profile photo, name & sign to authored cartomante feedbacks
      const feedbacksSnap = await getDocs(
        query(
          collection(db, 'cartomanteFeedbacks'),
          where('uid', '==', effectiveUid),
          where('visibility', '==', 'public')
        )
      ).catch(() => null);
      if (feedbacksSnap) {
        await Promise.all(
          feedbacksSnap.docs.map((d) =>
            updateDoc(d.ref, {
              authorName: cleanName,
              authorPhoto: cleanPhoto ? cleanPhoto : deleteField(),
              authorSign: cleanSign ? cleanSign : deleteField(),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      }

      // Sync updated profile photo, name & sign to soulmate profile if active
      await updateDoc(doc(db, 'soulmateProfiles', effectiveUid), {
        displayName: cleanName,
        photoURL: cleanPhoto ? cleanPhoto : deleteField(),
        ...(cleanSign
          ? { sign: cleanSign, element: SIGN_ELEMENTS[cleanSign] }
          : {}),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      if (isEditingSelf) {
        await updateProfile(user, { displayName: cleanName }).catch(() => {});
      }

      onSaved({
        displayName: cleanName,
        photoURL: cleanPhoto,
        bio: cleanBio,
        sign: cleanSign,
      });
      onClose();
    } catch (err) {
      setErrorMsg('Não foi possível salvar as alterações do perfil. Tente novamente.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `users/${effectiveUid}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#241738]/40 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Editar perfil espiritual"
    >
      <div className="w-full max-w-lg bg-white border border-[#E3D9EE] rounded-2xl p-6 md:p-8 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-medium tracking-[0.18em] uppercase text-[#B07D16]">
              {roleLabel} · {displayEmail}
            </p>
            <h3 className="font-display text-2xl font-semibold text-[#241738]">
              {isEditingSelf
                ? 'Seu Perfil, Foto, Signo & Biografia'
                : `Editar Perfil e Biografia: ${currentName}`}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="p-2 rounded-lg text-[#5C4D73] hover:bg-[#F3EEF9] hover:text-[#241738] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="flex items-center gap-5">
            {photoURL ? (
              <SafeImage
                src={photoURL}
                alt={displayName || 'Foto de perfil'}
                className="w-20 h-20 rounded-full object-cover border-2 border-[#D8CCE8] shrink-0"
                fallbackNode={
                  <div className="w-20 h-20 rounded-full bg-[#EDE7F6] border-2 border-[#D8CCE8] flex items-center justify-center font-display text-2xl font-semibold text-[#6D3EC2] shrink-0">
                    {(displayName || 'V').slice(0, 1).toUpperCase()}
                  </div>
                }
              />
            ) : (
              <div className="w-20 h-20 rounded-full bg-[#EDE7F6] border-2 border-[#D8CCE8] flex items-center justify-center font-display text-2xl font-semibold text-[#6D3EC2] shrink-0">
                {(displayName || 'V').slice(0, 1).toUpperCase()}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] cursor-pointer transition-colors">
                  <Camera className="w-4 h-4" />
                  <span>{uploadingPhoto ? `Enviando ${uploadProgress}%` : 'Alterar Foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    disabled={uploadingPhoto}
                    className="sr-only"
                  />
                </label>

                {photoURL && (
                  <button
                    type="button"
                    onClick={() => setPhotoURL('')}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#E3D9EE] text-xs font-medium text-[#9B2C2C] hover:bg-[#FDF2F2] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remover</span>
                  </button>
                )}
              </div>

              {isEditingSelf && user.photoURL && photoURL !== user.photoURL && (
                <button
                  type="button"
                  onClick={() => setPhotoURL(user.photoURL || '')}
                  className="block text-xs text-[#6D3EC2] hover:underline"
                >
                  Restaurar foto original do Gmail
                </button>
              )}
              <p className="text-[11px] text-[#7D6E96]">
                Sua foto, signo e biografia atualizam no seu Perfil, Publicações, Presença e Alma Gêmea.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1.5">
                Nome de exibição
              </label>
              <input
                type="text"
                maxLength={120}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1.5">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-[#B07D16]" />
                  <span>Seu Signo</span>
                </span>
              </label>
              <select
                value={sign}
                onChange={(e) => setSign(e.target.value as ZodiacSign | '')}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
              >
                <option value="">Selecione seu signo</option>
                {ZODIAC_SIGNS.map((s) => (
                  <option key={s} value={s}>
                    {s} ({SIGN_ELEMENTS[s]})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label htmlFor="profile-bio-input" className="block text-xs font-medium text-[#241738]">
                Biografia do Perfil (sobre você)
              </label>
              <span className="text-[11px] text-[#7D6E96] font-mono tabular-nums">
                {bio.length}/500
              </span>
            </div>
            <textarea
              id="profile-bio-input"
              rows={3}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Escreva sua biografia: conte sobre você, sua energia, interesses ou intenção no santuário..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
            />
          </div>

          {errorMsg && (
            <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || uploadingPhoto}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Salvando...' : 'Salvar Perfil'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
