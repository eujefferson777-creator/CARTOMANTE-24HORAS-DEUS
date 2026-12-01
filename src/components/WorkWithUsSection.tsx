import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
  Award,
  Camera,
  CheckCircle2,
  Clock,
  Mail,
  Phone,
  QrCode,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ADMIN_EMAIL, db, handleFirestoreError, logFirestoreError, OperationType } from '../firebase';
import {
  ADMIN_AD_FEE_DURATION_DAYS,
  ADMIN_AD_FEE_MONTHLY_BRL,
  ADMIN_AD_PIX_KEY,
  CARTOMANTE_SPECIALTIES,
  CartomantePayoutAccount,
  CartomanteProfile,
  DEFAULT_EMAIL_CONSULTATION_PRICE,
  DEFAULT_PRICE_PER_MINUTE,
  PixKeyType,
  STANDARD_PRICE_1_QUESTION,
  STANDARD_PRICE_3_QUESTIONS,
} from '../data/mysticData';
import { formatBRL, normalizeWhatsappLink } from '../utils/imageResize';
import { uploadImageToFirebase } from '../utils/firebaseUpload';
import { PIX_KEY_TYPE_LABELS } from '../utils/paymentHelpers';
import { writeLocalCache } from '../utils/localCache';
import { SafeImage } from './SafeImage';
import { AdminAdPixBox } from './AdminAdPixBox';

interface CartomanteApplicationDoc {
  id: string;
  uid: string;
  applicantEmail: string;
  contactEmail?: string;
  applicantName: string;
  photoURL?: string;
  title: string;
  specialty: CartomanteProfile['specialty'];
  experienceYears: string;
  experienceSummary: string;
  questionApproach: string;
  questionMotivation: string;
  questionEthics: string;
  availability: string;
  whatsappLink: string;
  fullReadingPrice: number;
  pixKey?: string;
  pixKeyType?: PixKeyType;
  pixBeneficiaryName?: string;
  paymentConfirmationMethod?: 'pix';
  adFeeAccepted?: boolean;
  adFeeMonthlyBRL?: number;
  adFeePaymentStatus?: 'aguardando_pagamento' | 'aguardando_aprovacao' | 'aprovado';
  adFeePixReceiptNote?: string;
  status: 'pendente' | 'aprovada' | 'recusada';
  adminNote?: string;
  reviewedByEmail?: string;
  reviewedAt?: Timestamp | null;
  approvedCartomanteId?: string;
  createdAt?: Timestamp | null;
}

interface WorkWithUsSectionProps {
  user: User | null;
  isAdmin?: boolean;
  userPhoto?: string;
  userName?: string;
  onRequireLogin: () => void;
}

const STATUS_META: Record<
  CartomanteApplicationDoc['status'],
  { label: string; tone: string }
> = {
  pendente: {
    label: 'Aguardando aprovação do ADM',
    tone: 'text-[#B07D16] bg-[#FDF8EC] border-[#E8D5A7]',
  },
  aprovada: {
    label: 'Aprovada e publicada',
    tone: 'text-[#1C7C74] bg-[#EDF7F5] border-[#BDE4DC]',
  },
  recusada: {
    label: 'Não aprovada',
    tone: 'text-[#9B2C2C] bg-[#FDF2F2] border-[#F5C6CB]',
  },
};

export const WorkWithUsSection: React.FC<WorkWithUsSectionProps> = ({
  user,
  isAdmin: isAdminProp,
  userPhoto,
  userName,
  onRequireLogin,
}) => {
  const [applications, setApplications] = useState<CartomanteApplicationDoc[]>([]);
  const [adminFilter, setAdminFilter] = useState<'pendente' | 'aprovada' | 'todas'>('pendente');
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [adminActionError, setAdminActionError] = useState<string | null>(null);

  // Application form fields
  const [applicantName, setApplicantName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [title, setTitle] = useState('Cartomante & Orientadora Espiritual');
  const [specialty, setSpecialty] = useState<CartomanteProfile['specialty']>('Tarot');
  const [experienceYears, setExperienceYears] = useState('');
  const [experienceSummary, setExperienceSummary] = useState('');
  const [questionApproach, setQuestionApproach] = useState('');
  const [questionMotivation, setQuestionMotivation] = useState('');
  const [questionEthics, setQuestionEthics] = useState('');
  const [availability, setAvailability] = useState('Noite e Madrugada · 24h');
  const [whatsapp, setWhatsapp] = useState('');
  const [fullReadingPrice, setFullReadingPrice] = useState('120');
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>('cpf_cnpj');
  const [pixKey, setPixKey] = useState('');
  const [pixBeneficiaryName, setPixBeneficiaryName] = useState('');
  const [adFeePaymentChoice, setAdFeePaymentChoice] = useState<'pago_agora' | 'pagar_depois'>(
    'pago_agora'
  );
  const [adFeePixReceiptNote, setAdFeePixReceiptNote] = useState('');
  const [adFeeAccepted, setAdFeeAccepted] = useState(false);
  const [photoURL, setPhotoURL] = useState('');

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isAdmin = Boolean(isAdminProp ?? (user?.email === ADMIN_EMAIL && user?.emailVerified));

  useEffect(() => {
    if (user) {
      setApplicantName((prev) => prev || userName || user.displayName || '');
      setContactEmail((prev) => prev || user.email || '');
      setPixBeneficiaryName((prev) => prev || userName || user.displayName || '');
      setPhotoURL((prev) => prev || userPhoto || user.photoURL || '');
    }
  }, [user, userName, userPhoto]);

  useEffect(() => {
    if (!user) {
      setApplications([]);
      return;
    }

    const q = isAdmin
      ? query(collection(db, 'cartomanteApplications'), limit(40))
      : query(
          collection(db, 'cartomanteApplications'),
          where('uid', '==', user.uid),
          limit(20)
        );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: CartomanteApplicationDoc[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<CartomanteApplicationDoc, 'id'>),
        }));
        items.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setApplications(items);
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, 'cartomanteApplications');
      }
    );

    return () => unsubscribe();
  }, [user, isAdmin]);

  const myApplications = useMemo(
    () => (user ? applications.filter((a) => a.uid === user.uid) : []),
    [applications, user]
  );

  const hasPendingApplication = myApplications.some((a) => a.status === 'pendente');

  const pendingCount = useMemo(
    () => applications.filter((a) => a.status === 'pendente').length,
    [applications]
  );

  const filteredAdminApps = useMemo(() => {
    if (adminFilter === 'todas') return applications;
    return applications.filter((a) => a.status === adminFilter);
  }, [applications, adminFilter]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setUploadingPhoto(true);
    setUploadProgress(0);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'applications',
        ownerId: user.uid,
        squareCrop: true,
        maxDimension: 420,
        quality: 0.85,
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

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!user) {
      onRequireLogin();
      return;
    }

    const cleanName = applicantName.trim().slice(0, 80);
    const cleanContactEmail = contactEmail.trim().toLowerCase().slice(0, 256);
    const cleanTitle = title.trim().slice(0, 120);
    const cleanYears = experienceYears.trim().slice(0, 80);
    const cleanSummary = experienceSummary.trim().slice(0, 600);
    const cleanApproach = questionApproach.trim().slice(0, 500);
    const cleanMotivation = questionMotivation.trim().slice(0, 500);
    const cleanEthics = questionEthics.trim().slice(0, 500);
    const cleanAvailability = availability.trim().slice(0, 80);
    const parsedPrice = Number(fullReadingPrice.replace(',', '.'));

    if (cleanName.length < 2 || cleanTitle.length < 2 || cleanYears.length < 2) {
      setErrorMsg('Preencha seu nome espiritual, título de atendimento e tempo de experiência.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanContactEmail)) {
      setErrorMsg('Informe um Gmail válido para contato (ex.: seuemail@gmail.com).');
      return;
    }

    if (cleanSummary.length < 15) {
      setErrorMsg(
        'Descreva sua experiência com oráculos e atendimentos (mínimo de 15 caracteres).'
      );
      return;
    }

    if (
      cleanApproach.length < 10 ||
      cleanMotivation.length < 10 ||
      cleanEthics.length < 10
    ) {
      setErrorMsg('Responda todas as 3 perguntas de avaliação com pelo menos 10 caracteres cada.');
      return;
    }

    let whatsappLink = '';
    try {
      whatsappLink = normalizeWhatsappLink(whatsapp, cleanName);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Informe um número de WhatsApp válido com DDD ou link https://wa.me/...'
      );
      return;
    }

    if (!Number.isFinite(parsedPrice) || parsedPrice < 40 || parsedPrice > 5000) {
      setErrorMsg('O valor do Jogo Completo deve estar entre R$ 40,00 e R$ 5.000,00.');
      return;
    }

    const cleanPixKey = pixKey.trim().slice(0, 140);
    const cleanBeneficiary = (pixBeneficiaryName.trim() || cleanName).slice(0, 120);

    if (cleanPixKey.length < 3 || cleanBeneficiary.length < 2) {
      setErrorMsg(
        'Informe sua Chave PIX e o nome completo do titular para receber os pagamentos dos clientes (somente PIX).'
      );
      return;
    }

    if (!adFeeAccepted) {
      setErrorMsg(
        `Confirme ciência da taxa mensal de Ads de Publicação (${formatBRL(
          ADMIN_AD_FEE_MONTHLY_BRL
        )}/mês via PIX ${ADMIN_AD_PIX_KEY}) para ativação do perfil pelo Administrador.`
      );
      return;
    }

    const cleanReceiptNote = adFeePixReceiptNote.trim().slice(0, 200);
    const initialAdPaymentStatus: CartomanteApplicationDoc['adFeePaymentStatus'] =
      adFeePaymentChoice === 'pago_agora' ? 'aguardando_aprovacao' : 'aguardando_pagamento';

    const appId = `app_${Date.now()}_${user.uid.slice(0, 6)}`;
    setSubmitting(true);
    try {
      await setDoc(doc(db, 'cartomanteApplications', appId), {
        id: appId,
        uid: user.uid,
        applicantEmail: (user.email || cleanContactEmail).slice(0, 256),
        contactEmail: cleanContactEmail,
        applicantName: cleanName,
        ...(photoURL ? { photoURL: photoURL.slice(0, 100000) } : {}),
        title: cleanTitle,
        specialty,
        experienceYears: cleanYears,
        experienceSummary: cleanSummary,
        questionApproach: cleanApproach,
        questionMotivation: cleanMotivation,
        questionEthics: cleanEthics,
        availability: cleanAvailability || 'Disponível 24h',
        whatsappLink,
        fullReadingPrice: parsedPrice,
        pixKey: cleanPixKey,
        pixKeyType,
        pixBeneficiaryName: cleanBeneficiary,
        paymentConfirmationMethod: 'pix',
        adFeeAccepted: true,
        adFeeMonthlyBRL: ADMIN_AD_FEE_MONTHLY_BRL,
        adFeePaymentStatus: initialAdPaymentStatus,
        ...(cleanReceiptNote ? { adFeePixReceiptNote: cleanReceiptNote } : {}),
        status: 'pendente',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setExperienceYears('');
      setExperienceSummary('');
      setQuestionApproach('');
      setQuestionMotivation('');
      setQuestionEthics('');
      setWhatsapp('');
      setPixKey('');
      setAdFeePixReceiptNote('');
      setAdFeeAccepted(false);
      setSuccessMsg(
        adFeePaymentChoice === 'pago_agora'
          ? `Inscrição e aviso do PIX de ${formatBRL(
              ADMIN_AD_FEE_MONTHLY_BRL
            )} enviados! O administrador irá conferir seu pagamento na conta ${ADMIN_AD_PIX_KEY} e aprovar para ativar seu perfil no site.`
          : `Inscrição enviada via PIX! Após a análise do administrador, realize o PIX mensal de ${formatBRL(
              ADMIN_AD_FEE_MONTHLY_BRL
            )} para ${ADMIN_AD_PIX_KEY} para ativar seu perfil no site.`
      );
    } catch (err) {
      setErrorMsg('Não foi possível enviar sua inscrição. Tente novamente.');
      try {
        handleFirestoreError(err, OperationType.CREATE, `cartomanteApplications/${appId}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveApplication = async (
    app: CartomanteApplicationDoc,
    activateWithAdPayment = true
  ) => {
    if (!user || !isAdmin) return;

    const slugBase = app.applicantName
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const cartomanteId =
      app.approvedCartomanteId ||
      `${slugBase || 'cartomante'}_${app.uid.slice(0, 6)}`.slice(0, 75);
    const note = (adminNotes[app.id] || '').trim().slice(0, 300);

    const modalitiesList =
      app.specialty === 'Baralho Cigano'
        ? ['Baralho Cigano', 'Mandala do Amor', 'Caminhos Abertos']
        : app.specialty === 'Astrologia'
          ? ['Mapa Astral', 'Sinastria Amorosa', 'Trânsitos Planetários']
          : app.specialty === 'Vidência'
            ? ['Vidência Direta', 'Clarividência', 'Orientação Intuitiva']
            : app.specialty === 'Numerologia'
              ? ['Numerologia Cabalística', 'Ano Pessoal', 'Mapa Natal']
              : app.specialty === 'Runas & Aura'
                ? ['Runas Nórdicas', 'Leitura de Aura', 'Pêndulo']
                : ['Tarot de Marselha', 'Mesa Real', 'Tarot Terapêutico'];

    const nextAdFeeStatus = activateWithAdPayment
      ? 'ativo'
      : app.adFeePaymentStatus === 'aguardando_aprovacao'
        ? 'aguardando_aprovacao'
        : 'pendente';

    const nextPaidUntil = activateWithAdPayment
      ? Timestamp.fromMillis(Date.now() + ADMIN_AD_FEE_DURATION_DAYS * 86400_000)
      : null;

    setAdminActionError(null);
    setProcessingId(app.id);
    try {
      const cartomanteRef = doc(db, 'cartomantes', cartomanteId);
      const existingSnap = await getDoc(cartomanteRef);
      const batch = writeBatch(db);

      const hasAppPix = Boolean(app.pixKey);

      if (existingSnap.exists()) {
        const existingData = existingSnap.data();
        batch.update(cartomanteRef, {
          name: app.applicantName,
          title: app.title,
          specialty: app.specialty,
          experience: app.experienceYears,
          availability: app.availability,
          statusBadge: activateWithAdPayment ? 'online' : existingData.statusBadge || 'indisponivel',
          description: app.experienceSummary.slice(0, 500),
          modalities: modalitiesList,
          whatsappLink: app.whatsappLink,
          pricePerMinuteBRL: Number(existingData.pricePerMinuteBRL ?? DEFAULT_PRICE_PER_MINUTE),
          emailConsultationPriceBRL: Number(
            existingData.emailConsultationPriceBRL ?? DEFAULT_EMAIL_CONSULTATION_PRICE
          ),
          fullReadingPrice: app.fullReadingPrice,
          singleQuestionPrice: existingData.singleQuestionPrice ?? STANDARD_PRICE_1_QUESTION,
          threeQuestionsPrice: existingData.threeQuestionsPrice ?? STANDARD_PRICE_3_QUESTIONS,
          supportsChat: true,
          supportsAudio: true,
          supportsVideo: true,
          supportsEmail: true,
          canPublishCommunity: Boolean(existingData.canPublishCommunity ?? false),
          hasDirectPix: hasAppPix ? true : Boolean(existingData.hasDirectPix),
          adFeeMonthlyBRL: ADMIN_AD_FEE_MONTHLY_BRL,
          adFeeStatus: nextAdFeeStatus,
          ...(nextPaidUntil ? { adFeePaidUntil: nextPaidUntil, adFeeLastApprovedAt: serverTimestamp() } : {}),
          ...(app.adFeePixReceiptNote ? { adFeePaymentNote: app.adFeePixReceiptNote.slice(0, 200) } : {}),
          ...(app.photoURL ? { photoURL: app.photoURL.slice(0, 100000) } : {}),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(cartomanteRef, {
          id: cartomanteId,
          ownerUid: app.uid,
          name: app.applicantName,
          title: app.title,
          specialty: app.specialty,
          experience: app.experienceYears,
          availability: app.availability,
          statusBadge: activateWithAdPayment ? 'online' : 'indisponivel',
          totalConsultations: 0,
          description: app.experienceSummary.slice(0, 500),
          modalities: modalitiesList,
          whatsappLink: app.whatsappLink,
          pricePerMinuteBRL: DEFAULT_PRICE_PER_MINUTE,
          emailConsultationPriceBRL: DEFAULT_EMAIL_CONSULTATION_PRICE,
          fullReadingPrice: app.fullReadingPrice,
          singleQuestionPrice: STANDARD_PRICE_1_QUESTION,
          threeQuestionsPrice: STANDARD_PRICE_3_QUESTIONS,
          supportsChat: true,
          supportsAudio: true,
          supportsVideo: true,
          supportsEmail: true,
          canPublishCommunity: false,
          hasDirectPix: hasAppPix,
          adFeeMonthlyBRL: ADMIN_AD_FEE_MONTHLY_BRL,
          adFeeStatus: nextAdFeeStatus,
          ...(nextPaidUntil ? { adFeePaidUntil: nextPaidUntil, adFeeLastApprovedAt: serverTimestamp() } : {}),
          ...(app.adFeePixReceiptNote ? { adFeePaymentNote: app.adFeePixReceiptNote.slice(0, 200) } : {}),
          ...(app.photoURL ? { photoURL: app.photoURL.slice(0, 100000) } : {}),
          visibility: 'public',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (hasAppPix && app.pixKey) {
        const cleanBeneficiary = (app.pixBeneficiaryName || app.applicantName).slice(0, 120);
        const payoutRef = doc(db, 'cartomantePayouts', cartomanteId);
        const existingPayoutSnap = await getDoc(payoutRef);
        const pixEntry = {
          id: 'pix_primary',
          type: app.pixKeyType || 'cpf_cnpj',
          value: app.pixKey.slice(0, 140),
          beneficiaryName: cleanBeneficiary,
        };
        if (existingPayoutSnap.exists()) {
          batch.update(payoutRef, {
            pixKey: app.pixKey.slice(0, 140),
            pixKeyType: app.pixKeyType || 'cpf_cnpj',
            pixBeneficiaryName: cleanBeneficiary,
            pixKeys: [pixEntry],
            acceptedMethods: ['pix'],
            updatedAt: serverTimestamp(),
          });
        } else {
          const payoutPayload: Record<string, unknown> = {
            id: cartomanteId,
            cartomanteId,
            ownerUid: app.uid,
            pixKey: app.pixKey.slice(0, 140),
            pixKeyType: app.pixKeyType || 'cpf_cnpj',
            pixBeneficiaryName: cleanBeneficiary,
            pixKeys: [pixEntry],
            acceptedMethods: ['pix'],
            visibility: 'checkout_only',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          batch.set(payoutRef, payoutPayload);
        }
      }

      batch.update(doc(db, 'cartomanteApplications', app.id), {
        status: 'aprovada',
        adFeePaymentStatus: activateWithAdPayment
          ? 'aprovado'
          : app.adFeePaymentStatus || 'aguardando_pagamento',
        ...(note ? { adminNote: note } : {}),
        reviewedByEmail: (user.email || ADMIN_EMAIL).slice(0, 256),
        reviewedAt: serverTimestamp(),
        approvedCartomanteId: cartomanteId,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      if (hasAppPix && app.pixKey) {
        const cleanBeneficiary = (app.pixBeneficiaryName || app.applicantName).slice(0, 120);
        writeLocalCache<CartomantePayoutAccount>(`payout_${cartomanteId}`, {
          id: cartomanteId,
          cartomanteId,
          ownerUid: app.uid,
          pixKey: app.pixKey,
          pixKeyType: app.pixKeyType || 'cpf_cnpj',
          pixBeneficiaryName: cleanBeneficiary,
          pixKeys: [
            {
              id: 'pix_primary',
              type: app.pixKeyType || 'cpf_cnpj',
              value: app.pixKey,
              beneficiaryName: cleanBeneficiary,
            },
          ],
          acceptedMethods: ['pix'],
          visibility: 'checkout_only',
          updatedAt: Date.now(),
        });
      }
    } catch (err) {
      setAdminActionError('Não foi possível aprovar esta inscrição. Verifique sua permissão.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `cartomanteApplications/${app.id}`);
      } catch {
        // Logged
      }
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectApplication = async (app: CartomanteApplicationDoc) => {
    if (!user || !isAdmin) return;
    const note = (adminNotes[app.id] || '').trim().slice(0, 300);

    setAdminActionError(null);
    setProcessingId(app.id);
    try {
      await updateDoc(doc(db, 'cartomanteApplications', app.id), {
        status: 'recusada',
        ...(note ? { adminNote: note } : {}),
        reviewedByEmail: (user.email || ADMIN_EMAIL).slice(0, 256),
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setAdminActionError('Não foi possível recusar esta inscrição.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `cartomanteApplications/${app.id}`);
      } catch {
        // Logged
      }
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteApplication = async (appId: string) => {
    setAdminActionError(null);
    setProcessingId(appId);
    try {
      await deleteDoc(doc(db, 'cartomanteApplications', appId));
    } catch (err) {
      setAdminActionError('Não foi possível excluir este registro.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `cartomanteApplications/${appId}`);
      } catch {
        // Logged
      }
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <section id="trabalhe-conosco" className="py-16 md:py-20 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-6">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#B07D16] mb-2">
            Trabalhe Conosco · Seleção Espiritual
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#241738] text-balance">
            Inscrição para Cartomantes
          </h2>
          <p className="mt-3 text-base text-[#5C4D73] leading-relaxed">
            Compartilhe sua experiência com os oráculos e responda às perguntas de avaliação. Para
            garantir um atendimento ético e verdadeiro,{' '}
            <strong className="text-[#241738]">somente o administrador aprova</strong> novos perfis
            no portal.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Application Form */}
          <div className="lg:col-span-7 parchment-surface border border-[#E3D9EE] rounded-2xl p-6 md:p-8">
            <div className="flex items-center gap-2 text-xs font-medium text-[#6D3EC2] mb-4">
              <Award className="w-4 h-4" />
              <span>Formulário de Candidatura · Experiência &amp; Perguntas</span>
            </div>

            {!user ? (
              <div className="bg-white border border-[#E3D9EE] rounded-xl p-6">
                <p className="text-sm text-[#5C4D73] mb-4 leading-relaxed">
                  Entre com sua conta (E-mail e senha ou Google/Gmail) para preencher sua
                  experiência, informar seu Gmail para contato e enviar sua candidatura ao
                  administrador.
                </p>
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors"
                >
                  Entrar ou Criar Conta para se Inscrever
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitApplication} className="space-y-4">
                <div className="flex items-center gap-4">
                  {photoURL ? (
                    <SafeImage
                      src={photoURL}
                      alt={applicantName || 'Candidata'}
                      className="w-16 h-16 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                      fallbackNode={
                        <div className="w-16 h-16 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-xl font-semibold text-[#6D3EC2] shrink-0">
                          {(applicantName || 'C').slice(0, 1).toUpperCase()}
                        </div>
                      }
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-xl font-semibold text-[#6D3EC2] shrink-0">
                      {(applicantName || 'C').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs font-medium text-[#241738] hover:border-[#6D3EC2] cursor-pointer">
                    <Camera className="w-4 h-4 text-[#6D3EC2]" />
                    <span>{uploadingPhoto ? `Enviando ${uploadProgress}%` : 'Enviar Foto de Perfil'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      disabled={uploadingPhoto}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="apply-name"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      Nome ou nome espiritual
                    </label>
                    <input
                      id="apply-name"
                      type="text"
                      maxLength={80}
                      value={applicantName}
                      onChange={(e) => setApplicantName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="apply-specialty"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      Especialidade principal
                    </label>
                    <select
                      id="apply-specialty"
                      value={specialty}
                      onChange={(e) =>
                        setSpecialty(e.target.value as CartomanteProfile['specialty'])
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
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
                    <label
                      htmlFor="apply-title"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      Título profissional
                    </label>
                    <input
                      id="apply-title"
                      type="text"
                      maxLength={120}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="apply-years"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      Tempo de experiência
                    </label>
                    <input
                      id="apply-years"
                      type="text"
                      maxLength={80}
                      value={experienceYears}
                      onChange={(e) => setExperienceYears(e.target.value)}
                      placeholder="Ex.: 6 anos com Tarot e Baralho Cigano"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="apply-whatsapp"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      WhatsApp (DDD + número)
                    </label>
                    <input
                      id="apply-whatsapp"
                      type="text"
                      maxLength={256}
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      placeholder="Ex.: 11999998888"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="apply-contact-email"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      Gmail para contato
                    </label>
                    <input
                      id="apply-contact-email"
                      type="email"
                      maxLength={256}
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="seuemail@gmail.com"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="apply-availability"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      Horários de atendimento
                    </label>
                    <input
                      id="apply-availability"
                      type="text"
                      maxLength={80}
                      value={availability}
                      onChange={(e) => setAvailability(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="apply-price"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      Jogo Completo (R$)
                    </label>
                    <input
                      id="apply-price"
                      type="number"
                      min={40}
                      max={5000}
                      step="1"
                      value={fullReadingPrice}
                      onChange={(e) => setFullReadingPrice(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm font-mono text-[#241738]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="apply-exp-summary"
                    className="block text-xs font-medium text-[#241738] mb-1"
                  >
                    Conte sua experiência prática e quais oráculos utiliza
                  </label>
                  <textarea
                    id="apply-exp-summary"
                    rows={3}
                    maxLength={600}
                    value={experienceSummary}
                    onChange={(e) => setExperienceSummary(e.target.value)}
                    placeholder="Fale sobre sua trajetória, estudos, baralhos que utiliza e como realiza suas leituras."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  />
                </div>

                <div className="pt-3 border-t border-[#E3D9EE] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <QrCode className="w-4 h-4 text-[#0E7A5F]" />
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0E7A5F]">
                        Confirmação de Pagamento · Somente PIX
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-md bg-[#EDF7F5] border border-[#BDE4DC] text-[11px] font-semibold text-[#0E7A5F]">
                      Exclusivo PIX (Sem boleto / cartão)
                    </span>
                  </div>
                  <p className="text-xs text-[#5C4D73]">
                    O portal aceita <strong className="text-[#241738]">apenas PIX</strong> para
                    receber consultas e confirmar pagamentos (boleto e cartão não são utilizados).
                    Informe abaixo sua chave PIX e o nome completo do titular da conta.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#241738] mb-1">
                        Tipo de Chave PIX *
                      </label>
                      <select
                        value={pixKeyType}
                        onChange={(e) => setPixKeyType(e.target.value as PixKeyType)}
                        className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738]"
                      >
                        {(Object.keys(PIX_KEY_TYPE_LABELS) as PixKeyType[]).map((k) => (
                          <option key={k} value={k}>
                            {PIX_KEY_TYPE_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#241738] mb-1">
                        Sua Chave PIX para Receber *
                      </label>
                      <input
                        type="text"
                        maxLength={140}
                        value={pixKey}
                        onChange={(e) => setPixKey(e.target.value)}
                        placeholder="CPF, E-mail, Celular ou Chave Aleatória"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#241738] mb-1">
                      Titular da Conta PIX *
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={pixBeneficiaryName}
                      onChange={(e) => setPixBeneficiaryName(e.target.value)}
                      placeholder="Nome completo do titular"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738]"
                    />
                  </div>
                </div>

                {/* Monthly Ads Publication Fee (R$ 12,99/mês -> Admin PIX 71992323275) */}
                <div className="pt-3 border-t border-[#E3D9EE] space-y-3">
                  <div className="rounded-xl bg-[#FDF8EC] border border-[#E8D5A7] p-4 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8C5F0B]">
                      Ads Mensal de Publicação · R$ 12,99/mês (PIX Admin)
                    </p>
                    <p className="text-xs text-[#241738] leading-relaxed">
                      Para manter seu perfil publicado e ativo no site,{' '}
                      <strong>todo mês</strong> é necessário pagar a taxa de{' '}
                      <strong className="text-[#0E7A5F]">
                        {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} (Ads de Publicação)
                      </strong>{' '}
                      exclusivamente via <strong>PIX</strong> para a conta do Administrador (
                      <strong className="font-mono text-[#0E7A5F]">{ADMIN_AD_PIX_KEY}</strong>). Após
                      o pagamento, o <strong>administrador aprova e ativa</strong> sua conta no
                      site.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#241738]">
                      Escolha quando realizar o PIX de {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} para
                      ativação:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setAdFeePaymentChoice('pago_agora')}
                        className={`p-3 rounded-xl border text-left transition-colors ${
                          adFeePaymentChoice === 'pago_agora'
                            ? 'bg-[#EDF7F5] border-[#0E7A5F] text-[#0E7A5F]'
                            : 'bg-white border-[#D8CCE8] text-[#241738] hover:border-[#6D3EC2]'
                        }`}
                      >
                        <p className="text-xs font-semibold">
                          Pagar R$ 12,99 agora via PIX ({ADMIN_AD_PIX_KEY})
                        </p>
                        <p className="text-[11px] text-[#5C4D73] mt-0.5">
                          Já fiz/vou fazer o PIX na inscrição para o ADM aprovar e ativar meu perfil.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setAdFeePaymentChoice('pagar_depois')}
                        className={`p-3 rounded-xl border text-left transition-colors ${
                          adFeePaymentChoice === 'pagar_depois'
                            ? 'bg-[#FAF7FD] border-[#6D3EC2] text-[#6D3EC2]'
                            : 'bg-white border-[#D8CCE8] text-[#241738] hover:border-[#6D3EC2]'
                        }`}
                      >
                        <p className="text-xs font-semibold">
                          Pagar R$ 12,99 via PIX após análise do cadastro
                        </p>
                        <p className="text-[11px] text-[#5C4D73] mt-0.5">
                          O perfil só fica ativo no site após o PIX na conta Admin e aprovação.
                        </p>
                      </button>
                    </div>
                  </div>

                  <AdminAdPixBox
                    txSeed={`ADSINSC${user?.uid?.slice(0, 8) || '24H'}`}
                    receiptNote={adFeePixReceiptNote}
                    onReceiptNoteChange={setAdFeePixReceiptNote}
                    compact
                  />

                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-[#D8CCE8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adFeeAccepted}
                      onChange={(e) => setAdFeeAccepted(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#D8CCE8] text-[#6D3EC2] focus:ring-[#6D3EC2]"
                    />
                    <span className="text-xs text-[#241738] leading-relaxed">
                      Confirmo que a forma de pagamento no portal é{' '}
                      <strong>exclusivamente via PIX</strong> (sem boleto ou cartão) e que devo
                      pagar mensalmente <strong>{formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}</strong> de
                      Ads de Publicação na conta PIX Admin{' '}
                      <strong className="font-mono text-[#0E7A5F]">{ADMIN_AD_PIX_KEY}</strong> para
                      aprovação do administrador e manutenção do perfil ativo no site.
                    </span>
                  </label>
                </div>

                <div className="pt-2 border-t border-[#E3D9EE] space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#B07D16]">
                    Perguntas para Avaliação do Administrador
                  </p>

                  <div>
                    <label
                      htmlFor="apply-q1"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      1. Como você acolhe um consulente ansioso ou em momento de decisão difícil?
                    </label>
                    <textarea
                      id="apply-q1"
                      rows={2}
                      maxLength={500}
                      value={questionApproach}
                      onChange={(e) => setQuestionApproach(e.target.value)}
                      placeholder="Descreva sua forma de acolhimento e clareza na leitura..."
                      className="w-full px-3.5 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="apply-q2"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      2. Por que deseja atender na plataforma Cartomantes 24h?
                    </label>
                    <textarea
                      id="apply-q2"
                      rows={2}
                      maxLength={500}
                      value={questionMotivation}
                      onChange={(e) => setQuestionMotivation(e.target.value)}
                      placeholder="Conte sua motivação e compromisso com o atendimento 24h..."
                      className="w-full px-3.5 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="apply-q3"
                      className="block text-xs font-medium text-[#241738] mb-1"
                    >
                      3. Qual sua conduta ética diante de temas sensíveis (saúde, luto ou dependência emocional)?
                    </label>
                    <textarea
                      id="apply-q3"
                      rows={2}
                      maxLength={500}
                      value={questionEthics}
                      onChange={(e) => setQuestionEthics(e.target.value)}
                      placeholder="Explique seus limites éticos e respeito ao livre-arbítrio..."
                      className="w-full px-3.5 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5]"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <p className="text-sm text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-4 py-2.5">
                    {errorMsg}
                  </p>
                )}
                {successMsg && (
                  <p className="text-sm text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-4 py-2.5">
                    {successMsg}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <p className="text-xs text-[#5C4D73]">
                    Valores padrão do portal: Valor Promocional de 1 pergunta por R$ 7,00 · 3 perguntas R$ 30,00.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || uploadingPhoto || (hasPendingApplication && !isAdmin)}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors disabled:opacity-55 whitespace-nowrap"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {hasPendingApplication && !isAdmin
                        ? 'Inscrição Já Enviada (Em Análise)'
                        : submitting
                          ? 'Enviando inscrição...'
                          : 'Enviar Inscrição para Aprovação'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Right Column: Candidate Status OR Admin Approval Panel */}
          <div className="lg:col-span-5 space-y-6">
            {isAdmin ? (
              <div className="bg-white border border-[#6D3EC2]/35 rounded-2xl p-6">
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-5 h-5 text-[#6D3EC2] shrink-0" />
                    <h3 className="font-display text-2xl font-semibold text-[#241738] truncate">
                      Aprovação do Administrador
                    </h3>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-md bg-[#F3EEF9] text-[#6D3EC2] text-xs font-mono tabular-nums font-semibold shrink-0">
                    {pendingCount} pendente(s)
                  </span>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE] mb-4">
                  {(
                    [
                      { id: 'pendente', label: 'Pendentes' },
                      { id: 'aprovada', label: 'Aprovadas' },
                      { id: 'todas', label: 'Todas' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAdminFilter(tab.id)}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                        adminFilter === tab.id
                          ? 'bg-white text-[#241738] shadow-sm'
                          : 'text-[#5C4D73] hover:text-[#241738]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {adminActionError && (
                  <p className="mb-4 text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
                    {adminActionError}
                  </p>
                )}

                {filteredAdminApps.length === 0 ? (
                  <p className="text-sm text-[#5C4D73] py-4">
                    Nenhuma inscrição nesta aba no momento.
                  </p>
                ) : (
                  <div className="space-y-4 max-h-[680px] overflow-y-auto pr-1">
                    {filteredAdminApps.map((app) => {
                      const statusMeta = STATUS_META[app.status];
                      const isBusy = processingId === app.id;
                      return (
                        <article
                          key={app.id}
                          className="p-4 rounded-xl border border-[#E3D9EE] bg-[#FAF8FC] space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {app.photoURL ? (
                                <SafeImage
                                  src={app.photoURL}
                                  alt={app.applicantName}
                                  className="w-11 h-11 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                                  fallbackNode={
                                    <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-sm font-semibold text-[#6D3EC2] shrink-0">
                                      {app.applicantName.slice(0, 2).toUpperCase()}
                                    </div>
                                  }
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-full bg-[#EDE7F6] flex items-center justify-center font-display text-sm font-semibold text-[#6D3EC2] shrink-0">
                                  {app.applicantName.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#241738] truncate">
                                  {app.applicantName}
                                </p>
                                <p className="text-xs text-[#5C4D73] truncate">
                                  {app.contactEmail || app.applicantEmail}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${statusMeta.tone}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>

                          <div className="text-xs text-[#5C4D73] space-y-1 bg-white border border-[#ECE4F5] rounded-lg p-3">
                            <p>
                              <strong className="text-[#241738]">Especialidade:</strong>{' '}
                              {app.specialty} · {app.experienceYears}
                            </p>
                            <p>
                              <strong className="text-[#241738]">Disponibilidade:</strong>{' '}
                              {app.availability} · Jogo Completo{' '}
                              <span className="font-mono font-semibold text-[#6D3EC2]">
                                {formatBRL(app.fullReadingPrice)}
                              </span>
                            </p>
                            <p>
                              <strong className="text-[#241738]">Experiência:</strong>{' '}
                              {app.experienceSummary}
                            </p>
                            <p>
                              <strong className="text-[#241738]">P1 (Acolhimento):</strong>{' '}
                              {app.questionApproach}
                            </p>
                            <p>
                              <strong className="text-[#241738]">P2 (Motivação):</strong>{' '}
                              {app.questionMotivation}
                            </p>
                            <p>
                              <strong className="text-[#241738]">P3 (Ética):</strong>{' '}
                              {app.questionEthics}
                            </p>
                            {app.pixKey && (
                              <div className="mt-2 rounded-lg bg-[#F4FBF8] border border-[#CBE7DF] p-2.5 text-[#0E7A5F] space-y-0.5">
                                <p>
                                  <strong>
                                    PIX ({app.pixKeyType ? PIX_KEY_TYPE_LABELS[app.pixKeyType] : 'Chave'} · Somente PIX):
                                  </strong>{' '}
                                  {app.pixKey} · Titular: {app.pixBeneficiaryName || app.applicantName}
                                </p>
                              </div>
                            )}
                            <div className="mt-2 rounded-lg bg-[#FDF8EC] border border-[#E8D5A7] p-2.5 text-xs space-y-1">
                              <p className="font-semibold text-[#8C5F0B]">
                                Ads Mensal ({formatBRL(app.adFeeMonthlyBRL ?? ADMIN_AD_FEE_MONTHLY_BRL)} · PIX {ADMIN_AD_PIX_KEY}):{' '}
                                {app.adFeePaymentStatus === 'aprovado'
                                  ? 'Pagamento Aprovado · Conta Ativa'
                                  : app.adFeePaymentStatus === 'aguardando_aprovacao'
                                    ? 'Candidata informou PIX R$ 12,99 — Conferir e Aprovar'
                                    : 'Aguardando PIX de R$ 12,99 para ativar'}
                              </p>
                              {app.adFeePixReceiptNote && (
                                <p className="text-[11px] text-[#241738]">
                                  Comprovante/Obs: {app.adFeePixReceiptNote}
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-4 pt-1">
                              <a
                                href={app.whatsappLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#1C7C74] font-medium hover:underline"
                              >
                                <Phone className="w-3 h-3" />
                                <span>Ver WhatsApp da candidata</span>
                              </a>
                              <a
                                href={`mailto:${app.contactEmail || app.applicantEmail}`}
                                className="inline-flex items-center gap-1 text-[#6D3EC2] font-medium hover:underline"
                              >
                                <Mail className="w-3 h-3" />
                                <span>{app.contactEmail || app.applicantEmail}</span>
                              </a>
                            </div>
                          </div>

                          {app.status === 'pendente' && (
                            <div className="space-y-2.5">
                              <input
                                type="text"
                                maxLength={300}
                                value={adminNotes[app.id] || ''}
                                onChange={(e) =>
                                  setAdminNotes((prev) => ({
                                    ...prev,
                                    [app.id]: e.target.value,
                                  }))
                                }
                                placeholder="Observação opcional para a candidata..."
                                className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738]"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleApproveApplication(app, true)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C7C74] text-white text-xs font-medium hover:bg-[#16655E] disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Aprovar PIX R$ 12,99 &amp; Ativar Conta</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleApproveApplication(app, false)}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E8D5A7] bg-[#FDF8EC] text-[#8C5F0B] text-xs font-medium hover:border-[#B07D16] disabled:opacity-50"
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                  <span>Aprovar Cadastro (Pendente PIX R$ 12,99)</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleRejectApplication(app)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#F5C6CB] bg-[#FDF2F2] text-[#9B2C2C] text-xs font-medium hover:bg-[#FADBD8] disabled:opacity-50"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Recusar</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {app.status !== 'pendente' && (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C4D73]">
                              <span>
                                {app.adminNote ? `Nota ADM: ${app.adminNote}` : 'Avaliada pelo ADM'}
                              </span>
                              <div className="flex items-center gap-3">
                                {app.status === 'aprovada' &&
                                  app.adFeePaymentStatus !== 'aprovado' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleApproveApplication(app, true)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1C7C74] text-white text-[11px] font-medium hover:bg-[#16655E] disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>Aprovar PIX R$ 12,99 &amp; Ativar</span>
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDeleteApplication(app.id)}
                                  className="inline-flex items-center gap-1 text-[#9B2C2C] hover:underline"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Excluir registro</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#6D3EC2]" />
                  <h3 className="font-display text-2xl font-semibold text-[#241738]">
                    Status da Sua Inscrição
                  </h3>
                </div>

                {!user ? (
                  <p className="text-sm text-[#5C4D73] leading-relaxed">
                    Após enviar sua experiência, Gmail para contato e respostas, você acompanhará
                    aqui a análise exclusiva do administrador. Todo mês é necessário manter o Ads de
                    Publicação ({formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} via PIX {ADMIN_AD_PIX_KEY})
                    ativo no site.
                  </p>
                ) : myApplications.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#FAF8FC] border border-[#ECE4F5] text-sm text-[#5C4D73] leading-relaxed">
                    Você ainda não enviou nenhuma inscrição. Preencha o formulário ao lado para
                    solicitar aprovação como cartomante no portal (pagamento exclusivo via PIX e
                    taxa mensal de publicação de {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} no PIX{' '}
                    <strong className="font-mono text-[#0E7A5F]">{ADMIN_AD_PIX_KEY}</strong>).
                  </div>
                ) : (
                  <div className="space-y-3">
                    {myApplications.map((app) => {
                      const statusMeta = STATUS_META[app.status];
                      return (
                        <div
                          key={app.id}
                          className="p-4 rounded-xl border border-[#ECE4F5] bg-[#FAF8FC] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-[#241738]">
                              {app.applicantName} · {app.specialty}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusMeta.tone}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>
                          <p className="text-xs text-[#5C4D73] flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-[#B07D16]" />
                            <span>
                              {app.experienceYears} · Jogo Completo {formatBRL(app.fullReadingPrice)}
                            </span>
                          </p>
                          <p className="text-xs text-[#5C4D73] flex items-center gap-1.5">
                            <Mail className="w-3.5 h-3.5 text-[#6D3EC2]" />
                            <span>Gmail para contato: {app.contactEmail || app.applicantEmail}</span>
                          </p>
                          {app.pixKey && (
                            <p className="text-xs text-[#0E7A5F] flex items-center gap-1.5">
                              <QrCode className="w-3.5 h-3.5 shrink-0" />
                              <span>PIX cadastrado (Somente PIX): {app.pixKey}</span>
                            </p>
                          )}
                          <p className="text-xs text-[#8C5F0B] bg-[#FDF8EC] border border-[#E8D5A7] rounded-lg px-3 py-2">
                            <strong>Ads Mensal ({formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} · PIX {ADMIN_AD_PIX_KEY}):</strong>{' '}
                            {app.adFeePaymentStatus === 'aprovado'
                              ? 'Pagamento aprovado! Seu perfil está ativo no site.'
                              : app.adFeePaymentStatus === 'aguardando_aprovacao'
                                ? 'PIX de R$ 12,99 informado — aguardando o administrador conferir e ativar seu perfil.'
                                : 'Pague R$ 12,99 via PIX (71992323275) e aguarde o ADM aprovar para ativar seu perfil no site.'}
                          </p>
                          {app.adminNote && (
                            <p className="text-xs text-[#241738] bg-white border border-[#E3D9EE] rounded-lg px-3 py-2">
                              <strong>Retorno do Administrador:</strong> {app.adminNote}
                            </p>
                          )}
                          {app.status === 'pendente' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteApplication(app.id)}
                              className="inline-flex items-center gap-1 text-xs text-[#9B2C2C] hover:underline pt-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Cancelar inscrição pendente</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="pt-3 border-t border-[#ECE4F5] text-xs text-[#5C4D73] leading-relaxed">
                  Somente o administrador do santuário pode aprovar e publicar novas cartomantes na
                  vitrine oficial.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
