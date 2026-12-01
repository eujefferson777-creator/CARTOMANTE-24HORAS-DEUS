import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Camera, QrCode, ShieldCheck, Trash2, X } from 'lucide-react';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../firebase';
import {
  CARTOMANTE_SPECIALTIES,
  CartomantePayoutAccount,
  CartomanteProfile,
  DEFAULT_EMAIL_CONSULTATION_PRICE,
  DEFAULT_PRICE_PER_MINUTE,
  PixKeyType,
  SavedPixKey,
  STANDARD_PRICE_1_QUESTION,
  STANDARD_PRICE_3_QUESTIONS,
} from '../data/mysticData';
import { normalizeWhatsappLink } from '../utils/imageResize';
import { uploadImageToFirebase } from '../utils/firebaseUpload';
import { PIX_KEY_TYPE_LABELS } from '../utils/paymentHelpers';
import { readLocalCache, writeLocalCache } from '../utils/localCache';
import { SafeImage } from './SafeImage';

interface CartomanteAdminEditorModalProps {
  user: User;
  isAdmin?: boolean;
  guide: CartomanteProfile | null;
  defaultSinglePrice?: number;
  defaultThreePrice?: number;
  onClose: () => void;
  onSaved?: (savedId: string) => void;
}

export const CartomanteAdminEditorModal: React.FC<CartomanteAdminEditorModalProps> = ({
  user,
  isAdmin: isAdminProp,
  guide,
  defaultSinglePrice = STANDARD_PRICE_1_QUESTION,
  defaultThreePrice = STANDARD_PRICE_3_QUESTIONS,
  onClose,
  onSaved,
}) => {
  const isAdmin = Boolean(isAdminProp ?? (user.email === ADMIN_EMAIL && user.emailVerified));

  const [formName, setFormName] = useState(guide ? guide.name : user.displayName || '');
  const [formTitle, setFormTitle] = useState(
    guide ? guide.title : 'Cartomante & Orientadora Espiritual'
  );
  const [formSpecialty, setFormSpecialty] = useState<CartomanteProfile['specialty']>(
    guide ? guide.specialty : 'Tarot'
  );
  const [formExperience, setFormExperience] = useState(
    guide ? guide.experience : 'Atendimento 24h'
  );
  const [formAvailability, setFormAvailability] = useState(
    guide ? guide.availability : 'Disponível Agora · 24h'
  );
  const [formStatusBadge, setFormStatusBadge] = useState<
    NonNullable<CartomanteProfile['statusBadge']>
  >(guide?.statusBadge || 'online');
  const [formDescription, setFormDescription] = useState(
    guide
      ? guide.description
      : 'Atendimento espiritual acolhedor com foco em clareza afetiva, profissional e equilíbrio energético.'
  );
  const [formWhatsapp, setFormWhatsapp] = useState(guide ? guide.whatsappLink : '');
  const [formPricePerMinute, setFormPricePerMinute] = useState(
    String(guide ? guide.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE : DEFAULT_PRICE_PER_MINUTE)
  );
  const [formEmailPrice, setFormEmailPrice] = useState(
    String(
      guide
        ? guide.emailConsultationPriceBRL ?? DEFAULT_EMAIL_CONSULTATION_PRICE
        : DEFAULT_EMAIL_CONSULTATION_PRICE
    )
  );
  const [formSinglePrice, setFormSinglePrice] = useState(
    String(guide ? guide.singleQuestionPrice : defaultSinglePrice)
  );
  const [formThreePrice, setFormThreePrice] = useState(
    String(guide ? guide.threeQuestionsPrice : defaultThreePrice)
  );
  const [formFullPrice, setFormFullPrice] = useState(
    String(guide ? guide.fullReadingPrice : 120)
  );
  const [formPhoto, setFormPhoto] = useState(guide?.photoURL || (guide ? '' : user.photoURL || ''));
  const [formSupportsChat, setFormSupportsChat] = useState(guide ? guide.supportsChat : true);
  const [formSupportsAudio, setFormSupportsAudio] = useState(guide ? guide.supportsAudio : true);
  const [formSupportsVideo, setFormSupportsVideo] = useState(guide ? guide.supportsVideo : true);
  const [formSupportsEmail, setFormSupportsEmail] = useState(
    guide ? guide.supportsEmail !== false : true
  );
  const [formCanPublishCommunity, setFormCanPublishCommunity] = useState(
    guide ? Boolean(guide.canPublishCommunity) : false
  );

  // Payout fields (PIX-only)
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>('cpf_cnpj');
  const [pixKey, setPixKey] = useState('');
  const [pixBeneficiaryName, setPixBeneficiaryName] = useState(
    guide ? guide.name : user.displayName || ''
  );
  const [existingPayoutData, setExistingPayoutData] =
    useState<Partial<CartomantePayoutAccount> | null>(null);

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!guide?.id) return;
    let cancelled = false;
    const cached = readLocalCache<CartomantePayoutAccount | null>(
      `payout_${guide.id}`,
      null
    );
    if (cached && !cancelled) {
      setExistingPayoutData(cached);
      if (cached.pixKeyType) setPixKeyType(cached.pixKeyType);
      if (cached.pixKey) setPixKey(cached.pixKey);
      if (cached.pixBeneficiaryName) setPixBeneficiaryName(cached.pixBeneficiaryName);
    }

    (async () => {
      try {
        const snap = await getDoc(doc(db, 'cartomantePayouts', guide.id));
        if (cancelled || !snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        const rawPixType: PixKeyType =
          data.pixKeyType === 'cpf_cnpj' ||
          data.pixKeyType === 'email' ||
          data.pixKeyType === 'telefone' ||
          data.pixKeyType === 'aleatoria'
            ? data.pixKeyType
            : 'cpf_cnpj';
        const parsedList: SavedPixKey[] = Array.isArray(data.pixKeys)
          ? data.pixKeys
              .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
              .map((item, idx) => ({
                id: typeof item.id === 'string' && item.id ? item.id : `pix_${idx}`,
                type:
                  item.type === 'cpf_cnpj' ||
                  item.type === 'email' ||
                  item.type === 'telefone' ||
                  item.type === 'aleatoria'
                    ? (item.type as PixKeyType)
                    : 'cpf_cnpj',
                value: typeof item.value === 'string' ? item.value : '',
                beneficiaryName:
                  typeof item.beneficiaryName === 'string' ? item.beneficiaryName : undefined,
                billingCode:
                  typeof item.billingCode === 'string' ? item.billingCode : undefined,
              }))
              .filter((item) => item.value.trim().length >= 3)
              .slice(0, 5)
          : [];

        setExistingPayoutData({
          pixKey: typeof data.pixKey === 'string' ? data.pixKey : undefined,
          pixKeyType: rawPixType,
          pixBeneficiaryName:
            typeof data.pixBeneficiaryName === 'string' ? data.pixBeneficiaryName : undefined,
          pixCity: typeof data.pixCity === 'string' ? data.pixCity : undefined,
          pixBillingCode: typeof data.pixBillingCode === 'string' ? data.pixBillingCode : undefined,
          pixKeys: parsedList,
          paymentInstructions:
            typeof data.paymentInstructions === 'string' ? data.paymentInstructions : undefined,
        });
        setPixKeyType(rawPixType);
        if (typeof data.pixKey === 'string') setPixKey(data.pixKey);
        if (typeof data.pixBeneficiaryName === 'string') {
          setPixBeneficiaryName(data.pixBeneficiaryName);
        }
      } catch {
        // Admin will fill fields manually if unavailable
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [guide?.id]);

  if (!isAdmin) return null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setUploadProgress(0);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'cartomantes',
        ownerId: guide?.id || user.uid,
        squareCrop: true,
        maxDimension: 480,
        quality: 0.85,
        onProgress: setUploadProgress,
      });
      setFormPhoto(result.url);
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

    const cleanName = formName.trim().slice(0, 80);
    const cleanTitle = formTitle.trim().slice(0, 120);
    const cleanDesc = formDescription.trim().slice(0, 500);
    const parsedPerMin = Number(formPricePerMinute.replace(',', '.'));
    const parsedEmailPrice = Number(formEmailPrice.replace(',', '.'));
    const parsedSingle = Number(formSinglePrice.replace(',', '.'));
    const parsedThree = Number(formThreePrice.replace(',', '.'));
    const parsedFull = Number(formFullPrice.replace(',', '.'));

    if (cleanName.length < 2 || cleanTitle.length < 2 || cleanDesc.length < 10) {
      setErrorMsg('Preencha nome, título e descrição com pelo menos 10 caracteres.');
      return;
    }

    if (!formWhatsapp.trim()) {
      setErrorMsg('Informe o número ou link do WhatsApp para receber chamadas.');
      return;
    }

    if (
      !Number.isFinite(parsedPerMin) ||
      parsedPerMin < 1 ||
      parsedPerMin > 500 ||
      !Number.isFinite(parsedEmailPrice) ||
      parsedEmailPrice < 5 ||
      parsedEmailPrice > 5000 ||
      !Number.isFinite(parsedSingle) ||
      parsedSingle < 1 ||
      parsedSingle > 5000 ||
      !Number.isFinite(parsedThree) ||
      parsedThree < 1 ||
      parsedThree > 5000 ||
      !Number.isFinite(parsedFull) ||
      parsedFull < 1 ||
      parsedFull > 5000
    ) {
      setErrorMsg(
        'Confira os valores informados (tarifa/min entre R$ 1 e R$ 500; pacotes entre R$ 1 e R$ 5.000).'
      );
      return;
    }

    const slugBase = cleanName
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const targetId =
      guide?.id ||
      `${slugBase || 'cartomante'}_${user.uid.slice(0, 6)}_${Math.random().toString(36).slice(2, 5)}`.slice(
        0,
        75
      );

    let whatsappLink = '';
    try {
      whatsappLink = normalizeWhatsappLink(formWhatsapp, cleanName);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Informe um número de WhatsApp válido com DDD ou link https://wa.me/...'
      );
      return;
    }

    const modalitiesList =
      formSpecialty === 'Baralho Cigano'
        ? ['Baralho Cigano', 'Mandala do Amor', 'Caminhos Abertos']
        : formSpecialty === 'Astrologia'
          ? ['Mapa Astral', 'Sinastria Amorosa', 'Trânsitos Planetários']
          : formSpecialty === 'Vidência'
            ? ['Vidência Direta', 'Clarividência', 'Orientação Intuitiva']
            : formSpecialty === 'Numerologia'
              ? ['Numerologia Cabalística', 'Ano Pessoal', 'Mapa Natal']
              : formSpecialty === 'Runas & Aura'
                ? ['Runas Nórdicas', 'Leitura de Aura', 'Pêndulo']
                : ['Tarot de Marselha', 'Mesa Real', 'Tarot Terapêutico'];

    const cleanPixKey = pixKey.trim().slice(0, 140);
    const cleanBeneficiary = (pixBeneficiaryName.trim() || cleanName).slice(0, 120);
    const wantsPayout = Boolean(cleanPixKey);

    if (wantsPayout && cleanPixKey.length < 3) {
      setErrorMsg('Informe uma Chave PIX válida (mínimo 3 caracteres) para esta cartomante.');
      return;
    }

    setSaving(true);
    try {
      const docRef = doc(db, 'cartomantes', targetId);
      const existingSnap = await getDoc(docRef);
      const cleanPhoto = formPhoto.trim();
      if (cleanPhoto && cleanPhoto.length > 100000) {
        setErrorMsg('A foto selecionada ficou muito pesada. Selecione outra foto.');
        setSaving(false);
        return;
      }

      const ownerUidForDoc = existingSnap.exists()
        ? String(existingSnap.data().ownerUid || user.uid)
        : user.uid;

      if (existingSnap.exists()) {
        await updateDoc(docRef, {
          name: cleanName,
          title: cleanTitle,
          specialty: formSpecialty,
          experience: formExperience.trim().slice(0, 80) || 'Atendimento 24h',
          availability: formAvailability.trim().slice(0, 80) || 'Disponível 24h',
          statusBadge: formStatusBadge,
          description: cleanDesc,
          modalities: modalitiesList,
          whatsappLink,
          pricePerMinuteBRL: parsedPerMin,
          emailConsultationPriceBRL: parsedEmailPrice,
          singleQuestionPrice: parsedSingle,
          threeQuestionsPrice: parsedThree,
          fullReadingPrice: parsedFull,
          supportsChat: formSupportsChat,
          supportsAudio: formSupportsAudio,
          supportsVideo: formSupportsVideo,
          supportsEmail: formSupportsEmail,
          canPublishCommunity: formCanPublishCommunity,
          hasDirectPix: wantsPayout ? true : Boolean(existingSnap.data().hasDirectPix),
          hasCardPayout: deleteField(),
          photoURL: cleanPhoto ? cleanPhoto : deleteField(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(docRef, {
          id: targetId,
          ownerUid: ownerUidForDoc,
          name: cleanName,
          title: cleanTitle,
          specialty: formSpecialty,
          experience: formExperience.trim().slice(0, 80) || 'Atendimento 24h',
          availability: formAvailability.trim().slice(0, 80) || 'Disponível 24h',
          statusBadge: formStatusBadge,
          totalConsultations: 0,
          description: cleanDesc,
          modalities: modalitiesList,
          whatsappLink,
          pricePerMinuteBRL: parsedPerMin,
          emailConsultationPriceBRL: parsedEmailPrice,
          singleQuestionPrice: parsedSingle,
          threeQuestionsPrice: parsedThree,
          fullReadingPrice: parsedFull,
          supportsChat: formSupportsChat,
          supportsAudio: formSupportsAudio,
          supportsVideo: formSupportsVideo,
          supportsEmail: formSupportsEmail,
          canPublishCommunity: formCanPublishCommunity,
          hasDirectPix: wantsPayout,
          ...(cleanPhoto ? { photoURL: cleanPhoto } : {}),
          visibility: 'public',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (wantsPayout) {
        const payoutRef = doc(db, 'cartomantePayouts', targetId);
        const livePayoutSnap = await getDoc(payoutRef);
        const priorKeys = Array.isArray(existingPayoutData?.pixKeys)
          ? existingPayoutData.pixKeys
          : [];
        const matchedKey = priorKeys.find(
          (k) => k.value.toLowerCase() === cleanPixKey.toLowerCase()
        );
        const sameKeyAsPrevious =
          existingPayoutData?.pixKey?.trim().toLowerCase() === cleanPixKey.toLowerCase();
        const retainedBillingCode =
          matchedKey?.billingCode ||
          (sameKeyAsPrevious ? existingPayoutData?.pixBillingCode : undefined);

        const primaryPixEntry: SavedPixKey = {
          id: matchedKey?.id || 'pix_primary',
          type: pixKeyType,
          value: cleanPixKey,
          beneficiaryName: cleanBeneficiary,
          ...(retainedBillingCode ? { billingCode: retainedBillingCode } : {}),
        };
        const secondaryKeys = priorKeys.filter(
          (k) =>
            k.id !== primaryPixEntry.id &&
            k.value.toLowerCase() !== cleanPixKey.toLowerCase()
        );
        const mergedPixKeys = [primaryPixEntry, ...secondaryKeys].slice(0, 5);

        if (livePayoutSnap.exists()) {
          await updateDoc(payoutRef, {
            pixKey: cleanPixKey,
            pixKeyType,
            pixBeneficiaryName: cleanBeneficiary,
            pixKeys: mergedPixKeys,
            acceptedMethods: ['pix'],
            pixBillingCode: retainedBillingCode ? retainedBillingCode : deleteField(),
            payoutBankName: deleteField(),
            payoutAccountType: deleteField(),
            payoutBankBranch: deleteField(),
            payoutBankAccount: deleteField(),
            cardPayoutLink: deleteField(),
            boletoBillingCode: deleteField(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(payoutRef, {
            id: targetId,
            cartomanteId: targetId,
            ownerUid: ownerUidForDoc,
            pixKey: cleanPixKey,
            pixKeyType,
            pixBeneficiaryName: cleanBeneficiary,
            pixKeys: mergedPixKeys,
            acceptedMethods: ['pix'],
            visibility: 'checkout_only',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        writeLocalCache<CartomantePayoutAccount>(`payout_${targetId}`, {
          id: targetId,
          cartomanteId: targetId,
          ownerUid: ownerUidForDoc,
          pixKey: cleanPixKey,
          pixKeyType,
          pixBeneficiaryName: cleanBeneficiary,
          ...(existingPayoutData?.pixCity ? { pixCity: existingPayoutData.pixCity } : {}),
          ...(retainedBillingCode ? { pixBillingCode: retainedBillingCode } : {}),
          pixKeys: mergedPixKeys,
          acceptedMethods: ['pix'],
          ...(existingPayoutData?.paymentInstructions
            ? { paymentInstructions: existingPayoutData.paymentInstructions }
            : {}),
          visibility: 'checkout_only',
          updatedAt: Date.now(),
        });
      }

      onSaved?.(targetId);
      onClose();
    } catch (err) {
      setErrorMsg('Não foi possível salvar os dados da cartomante. Verifique sua permissão.');
      try {
        handleFirestoreError(err, OperationType.WRITE, `cartomantes/${targetId}`);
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
      aria-label="Controle total de cartomante pelo administrador"
    >
      <div className="w-full max-w-2xl bg-white border border-[#E3D9EE] rounded-2xl p-6 md:p-8 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-[0.18em] uppercase text-[#B07D16]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#6D3EC2]" />
              <span>Controle Exclusivo do Administrador</span>
            </p>
            <h3 className="font-display text-2xl font-semibold text-[#241738]">
              {guide ? `Editar Tudo: ${guide.name}` : 'Cadastrar Nova Cartomante (ADM)'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar editor"
            className="p-2 rounded-lg text-[#5C4D73] hover:bg-[#F3EEF9]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            {formPhoto ? (
              <SafeImage
                src={formPhoto}
                alt="Foto da cartomante"
                className="w-16 h-16 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                fallbackNode={
                  <div className="w-16 h-16 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-xl font-semibold text-[#6D3EC2] shrink-0">
                    {(formName || 'C').slice(0, 1).toUpperCase()}
                  </div>
                }
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-xl font-semibold text-[#6D3EC2] shrink-0">
                {(formName || 'C').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F3EEF9] text-xs font-medium text-[#241738] hover:bg-[#E7DDF5] cursor-pointer">
                <Camera className="w-4 h-4 text-[#6D3EC2]" />
                <span>{uploadingPhoto ? `Enviando ${uploadProgress}%` : 'Alterar Foto da Cartomante'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  disabled={uploadingPhoto}
                  className="sr-only"
                />
              </label>
              {formPhoto && (
                <button
                  type="button"
                  onClick={() => setFormPhoto('')}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#E3D9EE] text-xs font-medium text-[#9B2C2C] hover:bg-[#FDF2F2]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remover Foto</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1">
                Nome espiritual
              </label>
              <input
                type="text"
                maxLength={80}
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1">
                Especialidade principal
              </label>
              <select
                value={formSpecialty}
                onChange={(e) =>
                  setFormSpecialty(e.target.value as CartomanteProfile['specialty'])
                }
                className="w-full px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
              >
                {CARTOMANTE_SPECIALTIES.map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1">
                Título / Apresentação curta
              </label>
              <input
                type="text"
                maxLength={120}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1">
                WhatsApp (link https://wa.me/... ou DDD + número)
              </label>
              <input
                type="text"
                maxLength={256}
                value={formWhatsapp}
                onChange={(e) => setFormWhatsapp(e.target.value)}
                placeholder="Ex.: 11999998888"
                className="w-full px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1">
                Experiência
              </label>
              <input
                type="text"
                maxLength={80}
                value={formExperience}
                onChange={(e) => setFormExperience(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1">
                Disponibilidade
              </label>
              <input
                type="text"
                maxLength={80}
                value={formAvailability}
                onChange={(e) => setFormAvailability(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#241738] mb-1">
                Status na Vitrine
              </label>
              <select
                value={formStatusBadge}
                onChange={(e) =>
                  setFormStatusBadge(
                    e.target.value as NonNullable<CartomanteProfile['statusBadge']>
                  )
                }
                className="w-full px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
              >
                <option value="online">Online Agora</option>
                <option value="em_consulta">Em Atendimento</option>
                <option value="indisponivel">Indisponível</option>
              </select>
            </div>
          </div>

          {/* Admin-only pricing controls for per-minute, email, objective questions, and full reading */}
          <div className="p-4 rounded-xl bg-[#FAF7FD] border border-[#E3D9EE] space-y-3">
            <p className="text-xs font-semibold text-[#6D3EC2]">
              Valores Definidos Exclusivamente pelo Administrador (R$)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#241738] mb-1">
                  Tarifa por Minuto (R$/min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  step="0.1"
                  value={formPricePerMinute}
                  onChange={(e) => setFormPricePerMinute(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#241738] mb-1">
                  Consulta por E-mail (R$)
                </label>
                <input
                  type="number"
                  min={5}
                  max={5000}
                  step="0.5"
                  value={formEmailPrice}
                  onChange={(e) => setFormEmailPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#241738] mb-1">
                  Valor Promocional · 1 Pergunta Objetiva (R$)
                </label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  step="0.5"
                  value={formSinglePrice}
                  onChange={(e) => setFormSinglePrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#241738] mb-1">
                  3 Perguntas Objetivas (R$)
                </label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  step="0.5"
                  value={formThreePrice}
                  onChange={(e) => setFormThreePrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#241738] mb-1">
                  Jogo Completo (R$)
                </label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  step="0.5"
                  value={formFullPrice}
                  onChange={(e) => setFormFullPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] font-mono"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#241738] mb-1">
              Descrição do atendimento
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
            />
          </div>

          {/* Cartomante direct PIX */}
          <div className="p-4 rounded-xl bg-[#F4FBF8] border border-[#CBE7DF] space-y-3">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#0E7A5F]" />
              <p className="text-xs font-semibold text-[#0E7A5F]">
                Chave PIX Direta da Cartomante
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#241738] mb-1">
                  Tipo de Chave PIX
                </label>
                <select
                  value={pixKeyType}
                  onChange={(e) => setPixKeyType(e.target.value as PixKeyType)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#CBE7DF] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
                >
                  {(Object.keys(PIX_KEY_TYPE_LABELS) as PixKeyType[]).map((k) => (
                    <option key={k} value={k}>
                      {PIX_KEY_TYPE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#241738] mb-1">
                  Chave PIX (recebimento direto dos clientes)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={pixKey}
                  onChange={(e) => setPixKey(e.target.value)}
                  placeholder="CPF, E-mail, Celular ou Aleatória"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#CBE7DF] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#241738] mb-1">
                Titular da Conta PIX
              </label>
              <input
                type="text"
                maxLength={120}
                value={pixBeneficiaryName}
                onChange={(e) => setPixBeneficiaryName(e.target.value)}
                placeholder="Nome completo no comprovante"
                className="w-full px-3 py-2 rounded-lg bg-white border border-[#CBE7DF] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FDF8EC] border border-[#E8D5A7]">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#241738]">
              <input
                type="checkbox"
                checked={formCanPublishCommunity}
                onChange={(e) => setFormCanPublishCommunity(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <strong>Autorizar publicação na Comunidade:</strong> somente quando marcado pelo
                administrador esta cartomante pode publicar no mural da comunidade.
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#241738]">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={formSupportsChat}
                onChange={(e) => setFormSupportsChat(e.target.checked)}
              />
              <span>Atender por Chat</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={formSupportsAudio}
                onChange={(e) => setFormSupportsAudio(e.target.checked)}
              />
              <span>Atender por Telefone / Áudio</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={formSupportsVideo}
                onChange={(e) => setFormSupportsVideo(e.target.checked)}
              />
              <span>Atender por Chamada de Vídeo</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={formSupportsEmail}
                onChange={(e) => setFormSupportsEmail(e.target.checked)}
              />
              <span>Atender por E-mail</span>
            </label>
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
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#5C4D73]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || uploadingPhoto}
              className="px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] disabled:opacity-60"
            >
              {saving ? 'Salvando...' : 'Salvar Alterações do ADM'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
