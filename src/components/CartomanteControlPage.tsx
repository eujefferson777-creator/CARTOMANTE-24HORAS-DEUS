import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Loader2,
  Mail,
  MessageSquare,
  Mic,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import {
  db,
  handleFirestoreError,
  isFirestoreQuotaExceeded,
  OperationType,
} from '../firebase';
import {
  ADMIN_AD_FEE_MONTHLY_BRL,
  ADMIN_AD_PIX_KEY,
  CartomantePayoutAccount,
  CartomanteProfile,
  ConsultationChannel,
  ConsultationRecord,
  getCartomanteAdFeeInfo,
  PaymentOrder,
  PaymentStatus,
  PixKeyType,
  SavedPixKey,
} from '../data/mysticData';
import { formatBRL } from '../utils/imageResize';
import { uploadImageToFirebase } from '../utils/firebaseUpload';
import { readLocalCache, writeLocalCache } from '../utils/localCache';
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  PIX_KEY_TYPE_LABELS,
  sanitizeCustomBillingCode,
} from '../utils/paymentHelpers';
import { AdminAdPixBox } from './AdminAdPixBox';
import { SafeImage } from './SafeImage';

interface CartomanteControlPageProps {
  user: User;
  cartomante: CartomanteProfile;
  consultations: ConsultationRecord[];
  receivedOrders?: PaymentOrder[];
  unreadIds: Set<string>;
  unreadStaffChatCount?: number;
  onOrderStatusChanged?: (
    orderId: string,
    nextStatus: PaymentStatus,
    consultationId?: string
  ) => void;
  onOpenStaffChat?: () => void;
  onOpenSession: (session: ConsultationRecord, mode: 'chat' | 'audio' | 'video') => void;
  onBackToSite: () => void;
}

const PIX_PLACEHOLDERS: Record<PixKeyType, string> = {
  cpf_cnpj: 'Ex.: 123.456.789-00 ou CNPJ',
  email: 'Ex.: atendimentos@seudominio.com',
  telefone: 'Ex.: +55 (11) 99999-9999',
  aleatoria: 'Ex.: 8f2b1c4d-0000-4a1b-9c2d-1234567890ab',
};

const CHANNEL_LABELS: Record<ConsultationChannel, string> = {
  chat: 'Chat ao Vivo',
  audio: 'Telefone / Áudio',
  video: 'Chamada de Vídeo',
  email: 'E-mail Espiritual',
  whatsapp: 'WhatsApp',
};

const STATUS_LABELS: Record<ConsultationRecord['status'], string> = {
  solicitada: 'Solicitada',
  em_atendimento: 'Em atendimento',
  concluida: 'Concluída',
};

export const CartomanteControlPage: React.FC<CartomanteControlPageProps> = ({
  user,
  cartomante,
  consultations,
  receivedOrders = [],
  unreadIds,
  unreadStaffChatCount = 0,
  onOrderStatusChanged,
  onOpenStaffChat,
  onOpenSession,
  onBackToSite,
}) => {
  const [loading, setLoading] = useState(true);
  const [savingPix, setSavingPix] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [pixError, setPixError] = useState<string | null>(null);
  const [pixSuccess, setPixSuccess] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configSuccess, setConfigSuccess] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [copiedReplyEmailId, setCopiedReplyEmailId] = useState<string | null>(null);
  const [orderActionId, setOrderActionId] = useState<string | null>(null);
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);
  const [orderActionError, setOrderActionError] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoUploadProgress, setPhotoUploadProgress] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoSavedNotice, setPhotoSavedNotice] = useState<string | null>(null);
  const [justConfirmedOrderIds, setJustConfirmedOrderIds] = useState<Set<string>>(() => new Set());
  const [justConfirmedConsultationIds, setJustConfirmedConsultationIds] = useState<Set<string>>(
    () => new Set()
  );
  const [adPaymentNote, setAdPaymentNote] = useState(cartomante.adFeePaymentNote || '');
  const [reportingAdFee, setReportingAdFee] = useState(false);
  const [adFeeFeedback, setAdFeeFeedback] = useState<string | null>(null);
  const [adFeeError, setAdFeeError] = useState<string | null>(null);
  const prevOrderStatusRef = useRef<Map<string, PaymentStatus>>(new Map());
  const prevConsultationPayStatusRef = useRef<Map<string, PaymentStatus | undefined>>(new Map());
  const highlightTimersRef = useRef<number[]>([]);

  const pixFormRef = useRef<HTMLFormElement | null>(null);
  const [editingPixKeyId, setEditingPixKeyId] = useState<string | null>(null);

  // Saved PIX keys + primary key + custom billing code state
  const [savedPixKeys, setSavedPixKeys] = useState<SavedPixKey[]>([]);
  const [primaryPixKeyValue, setPrimaryPixKeyValue] = useState('');
  const [newPixKeyType, setNewPixKeyType] = useState<PixKeyType>('cpf_cnpj');
  const [newPixKeyValue, setNewPixKeyValue] = useState('');
  const [newPixBillingCode, setNewPixBillingCode] = useState('');
  const [beneficiaryName, setBeneficiaryName] = useState(
    cartomante.name || user.displayName || ''
  );
  const [pixCity, setPixCity] = useState('');
  const [pixBillingCode, setPixBillingCode] = useState('');
  const [paymentInstructions, setPaymentInstructions] = useState('');

  useEffect(() => {
    let active = true;
    const applyLoaded = (data: Partial<CartomantePayoutAccount>) => {
      if (data.pixBeneficiaryName) setBeneficiaryName(data.pixBeneficiaryName);
      setPrimaryPixKeyValue(data.pixKey || '');
      setPixCity(typeof data.pixCity === 'string' ? data.pixCity : '');
      setPixBillingCode(typeof data.pixBillingCode === 'string' ? data.pixBillingCode : '');

      if (Array.isArray(data.pixKeys) && data.pixKeys.length > 0) {
        setSavedPixKeys(data.pixKeys);
      } else if (data.pixKey) {
        setSavedPixKeys([
          {
            id: 'pix_primary',
            type: data.pixKeyType || 'cpf_cnpj',
            value: data.pixKey,
            beneficiaryName: data.pixBeneficiaryName || cartomante.name,
            ...(data.pixBillingCode ? { billingCode: data.pixBillingCode } : {}),
          },
        ]);
      } else {
        setSavedPixKeys([]);
      }

      setPaymentInstructions(
        typeof data.paymentInstructions === 'string' ? data.paymentInstructions : ''
      );
    };

    const cached = readLocalCache<CartomantePayoutAccount | null>(
      `payout_${cartomante.id}`,
      null
    );
    if (cached && active) {
      applyLoaded(cached);
    }

    if (isFirestoreQuotaExceeded()) {
      setLoading(false);
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'cartomantePayouts', cartomante.id),
      (snap) => {
        if (!active) return;
        if (snap.exists()) {
          const raw = snap.data() as Record<string, unknown>;
          const rawPixType: PixKeyType =
            raw.pixKeyType === 'cpf_cnpj' ||
            raw.pixKeyType === 'email' ||
            raw.pixKeyType === 'telefone' ||
            raw.pixKeyType === 'aleatoria'
              ? raw.pixKeyType
              : 'cpf_cnpj';

          const parsedList: SavedPixKey[] = Array.isArray(raw.pixKeys)
            ? raw.pixKeys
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

          const loadedAccount: CartomantePayoutAccount = {
            id: cartomante.id,
            cartomanteId: cartomante.id,
            ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : cartomante.ownerUid || user.uid,
            pixKey: typeof raw.pixKey === 'string' ? raw.pixKey : '',
            pixKeyType: rawPixType,
            pixBeneficiaryName:
              typeof raw.pixBeneficiaryName === 'string' ? raw.pixBeneficiaryName : cartomante.name,
            ...(typeof raw.pixCity === 'string' ? { pixCity: raw.pixCity } : {}),
            ...(typeof raw.pixBillingCode === 'string' ? { pixBillingCode: raw.pixBillingCode } : {}),
            pixKeys:
              parsedList.length > 0
                ? parsedList
                : typeof raw.pixKey === 'string' && raw.pixKey.trim().length >= 3
                  ? [
                      {
                        id: 'pix_primary',
                        type: rawPixType,
                        value: raw.pixKey,
                        beneficiaryName:
                          typeof raw.pixBeneficiaryName === 'string'
                            ? raw.pixBeneficiaryName
                            : cartomante.name,
                        ...(typeof raw.pixBillingCode === 'string'
                          ? { billingCode: raw.pixBillingCode }
                          : {}),
                      },
                    ]
                  : [],
            acceptedMethods: ['pix'],
            ...(typeof raw.paymentInstructions === 'string'
              ? { paymentInstructions: raw.paymentInstructions }
              : {}),
            visibility: 'checkout_only',
            updatedAt: Date.now(),
          };

          applyLoaded(loadedAccount);
          writeLocalCache(`payout_${cartomante.id}`, loadedAccount);
        }
        setLoading(false);
      },
      () => {
        if (active) setLoading(false);
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, [cartomante.id, cartomante.name, cartomante.ownerUid, user.uid]);

  const myConsultations = useMemo(
    () =>
      consultations.filter(
        (c) => c.cartomanteId === cartomante.id || c.cartomanteOwnerUid === user.uid
      ),
    [consultations, cartomante.id, user.uid]
  );

  const pendingOrders = useMemo(
    () => receivedOrders.filter((o) => o.status === 'aguardando_pagamento'),
    [receivedOrders]
  );

  const recentResolvedOrders = useMemo(
    () => receivedOrders.filter((o) => o.status !== 'aguardando_pagamento').slice(0, 6),
    [receivedOrders]
  );

  const confirmedSummary = useMemo(() => {
    const paid = receivedOrders.filter((o) => o.status === 'pago');
    return {
      count: paid.length,
      totalBRL: paid.reduce((sum, o) => sum + (Number(o.amountBRL) || 0), 0),
    };
  }, [receivedOrders]);

  const ordersByConsultationId = useMemo(() => {
    const map = new Map<string, PaymentOrder>();
    receivedOrders.forEach((o) => {
      if (o.consultationId) {
        map.set(o.consultationId, o);
      }
    });
    return map;
  }, [receivedOrders]);

  const consultationsById = useMemo(() => {
    const map = new Map<string, ConsultationRecord>();
    myConsultations.forEach((c) => map.set(c.id, c));
    return map;
  }, [myConsultations]);

  const triggerConfirmedHighlight = useCallback(
    (targetId: string, kind: 'order' | 'consultation') => {
      if (!targetId) return;
      const setter =
        kind === 'order' ? setJustConfirmedOrderIds : setJustConfirmedConsultationIds;
      setter((prev) => {
        if (prev.has(targetId)) return prev;
        const next = new Set(prev);
        next.add(targetId);
        return next;
      });
      const timerId = window.setTimeout(() => {
        setter((prev) => {
          if (!prev.has(targetId)) return prev;
          const next = new Set(prev);
          next.delete(targetId);
          return next;
        });
      }, 4200);
      highlightTimersRef.current.push(timerId);
    },
    []
  );

  useEffect(() => {
    return () => {
      highlightTimersRef.current.forEach((id) => window.clearTimeout(id));
      highlightTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    const nextMap = new Map<string, PaymentStatus>();
    receivedOrders.forEach((ord) => {
      const prev = prevOrderStatusRef.current.get(ord.id);
      if (prev === 'aguardando_pagamento' && ord.status === 'pago') {
        triggerConfirmedHighlight(ord.id, 'order');
        if (ord.consultationId) {
          triggerConfirmedHighlight(ord.consultationId, 'consultation');
        }
      }
      nextMap.set(ord.id, ord.status);
    });
    prevOrderStatusRef.current = nextMap;
  }, [receivedOrders, triggerConfirmedHighlight]);

  useEffect(() => {
    const nextMap = new Map<string, PaymentStatus | undefined>();
    myConsultations.forEach((item) => {
      const prev = prevConsultationPayStatusRef.current.get(item.id);
      if (prev === 'aguardando_pagamento' && item.paymentStatus === 'pago') {
        triggerConfirmedHighlight(item.id, 'consultation');
      }
      nextMap.set(item.id, item.paymentStatus);
    });
    prevConsultationPayStatusRef.current = nextMap;
  }, [myConsultations, triggerConfirmedHighlight]);

  const persistPayoutDocument = async (
    nextKeys: SavedPixKey[],
    nextPrimary: SavedPixKey,
    nextBeneficiary: string,
    overrides?: {
      pixCityOverride?: string;
      pixBillingCodeOverride?: string;
      paymentInstructionsOverride?: string;
    }
  ) => {
    const cleanCity = (overrides?.pixCityOverride !== undefined ? overrides.pixCityOverride : pixCity)
      .trim()
      .slice(0, 40);
    const resolvedBillingCode = sanitizeCustomBillingCode(
      overrides?.pixBillingCodeOverride !== undefined
        ? overrides.pixBillingCodeOverride
        : nextPrimary.billingCode || '',
      500
    );
    const cleanInstructions = (
      overrides?.paymentInstructionsOverride !== undefined
        ? overrides.paymentInstructionsOverride
        : paymentInstructions
    )
      .trim()
      .slice(0, 300);

    const normalizedKeys: SavedPixKey[] = nextKeys.slice(0, 5).map((k) => {
      const cleanKeyCode = k.billingCode ? sanitizeCustomBillingCode(k.billingCode, 500) : '';
      return {
        id: (k.id || `pix_${Date.now()}`).slice(0, 64),
        type: k.type,
        value: k.value.trim().slice(0, 140),
        ...(k.beneficiaryName && k.beneficiaryName.trim().length >= 2
          ? { beneficiaryName: k.beneficiaryName.trim().slice(0, 120) }
          : {}),
        ...(cleanKeyCode.length >= 10 ? { billingCode: cleanKeyCode } : {}),
      };
    });

    const cleanPrimaryKey = nextPrimary.value.trim().slice(0, 140);
    const cleanPrimaryBeneficiary = nextBeneficiary.trim().slice(0, 120);

    if (!isFirestoreQuotaExceeded()) {
      const payoutRef = doc(db, 'cartomantePayouts', cartomante.id);
      const liveSnap = await getDoc(payoutRef);

      if (liveSnap.exists()) {
        await updateDoc(payoutRef, {
          pixKey: cleanPrimaryKey,
          pixKeyType: nextPrimary.type,
          pixBeneficiaryName: cleanPrimaryBeneficiary,
          pixKeys: normalizedKeys,
          acceptedMethods: ['pix'],
          pixCity: cleanCity.length >= 2 ? cleanCity : deleteField(),
          pixBillingCode: resolvedBillingCode.length >= 10 ? resolvedBillingCode : deleteField(),
          paymentInstructions:
            cleanInstructions.length >= 2 ? cleanInstructions : deleteField(),
          payoutBankName: deleteField(),
          payoutAccountType: deleteField(),
          payoutBankBranch: deleteField(),
          payoutBankAccount: deleteField(),
          cardPayoutLink: deleteField(),
          boletoBillingCode: deleteField(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const payoutPayload: Record<string, unknown> = {
          id: cartomante.id,
          cartomanteId: cartomante.id,
          ownerUid: cartomante.ownerUid || user.uid,
          pixKey: cleanPrimaryKey,
          pixKeyType: nextPrimary.type,
          pixBeneficiaryName: cleanPrimaryBeneficiary,
          pixKeys: normalizedKeys,
          acceptedMethods: ['pix'],
          visibility: 'checkout_only',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanCity.length >= 2) payoutPayload.pixCity = cleanCity;
        if (resolvedBillingCode.length >= 10) payoutPayload.pixBillingCode = resolvedBillingCode;
        if (cleanInstructions.length >= 2) payoutPayload.paymentInstructions = cleanInstructions;
        await setDoc(payoutRef, payoutPayload);
      }

      if (!cartomante.hasDirectPix) {
        try {
          await updateDoc(doc(db, 'cartomantes', cartomante.id), {
            hasDirectPix: true,
            hasCardPayout: deleteField(),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking: cartomantePayouts is already saved and used by checkout
        }
      }
    }

    const cachedDoc: CartomantePayoutAccount = {
      id: cartomante.id,
      cartomanteId: cartomante.id,
      ownerUid: cartomante.ownerUid || user.uid,
      pixKey: cleanPrimaryKey,
      pixKeyType: nextPrimary.type,
      pixBeneficiaryName: cleanPrimaryBeneficiary,
      ...(cleanCity.length >= 2 ? { pixCity: cleanCity } : {}),
      ...(resolvedBillingCode.length >= 10 ? { pixBillingCode: resolvedBillingCode } : {}),
      pixKeys: normalizedKeys,
      acceptedMethods: ['pix'],
      ...(cleanInstructions.length >= 2 ? { paymentInstructions: cleanInstructions } : {}),
      visibility: 'checkout_only',
      updatedAt: Date.now(),
    };

    writeLocalCache(`payout_${cartomante.id}`, cachedDoc);
    setSavedPixKeys(normalizedKeys);
    setPrimaryPixKeyValue(cachedDoc.pixKey);
    setPixBillingCode(resolvedBillingCode.length >= 10 ? resolvedBillingCode : '');
  };

  const handleStartEditPixKey = (key: SavedPixKey) => {
    setPixError(null);
    setPixSuccess(null);
    setEditingPixKeyId(key.id);
    setNewPixKeyType(key.type);
    setNewPixKeyValue(key.value);
    setBeneficiaryName(key.beneficiaryName || beneficiaryName || cartomante.name);
    setNewPixBillingCode(
      key.billingCode || (key.value === primaryPixKeyValue ? pixBillingCode : '')
    );
    pixFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleCancelEditPixKey = () => {
    setEditingPixKeyId(null);
    setNewPixKeyValue('');
    setNewPixBillingCode('');
    setPixError(null);
  };

  const handleAddPixKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setPixError(null);
    setPixSuccess(null);

    const cleanValue = newPixKeyValue.trim().slice(0, 140);
    const cleanOwnerName = (beneficiaryName.trim() || cartomante.name).slice(0, 120);
    const cleanKeyBillingCode = sanitizeCustomBillingCode(newPixBillingCode, 500);

    if (cleanValue.length < 3) {
      setPixError('Informe uma Chave PIX válida com pelo menos 3 caracteres.');
      return;
    }
    if (cleanOwnerName.length < 2) {
      setPixError('Informe o nome completo do titular da conta PIX.');
      return;
    }
    if (cleanKeyBillingCode.length > 0 && cleanKeyBillingCode.length < 10) {
      setPixError('O código PIX Copia e Cola deve ter ao menos 10 caracteres (ou ficar vazio para gerar automaticamente).');
      return;
    }

    const editingTarget = editingPixKeyId
      ? savedPixKeys.find((k) => k.id === editingPixKeyId)
      : undefined;

    const existingIdx = savedPixKeys.findIndex(
      (k) => k.value.toLowerCase() === cleanValue.toLowerCase() && k.id !== editingTarget?.id
    );

    if (!editingTarget && existingIdx === -1 && savedPixKeys.length >= 5) {
      setPixError('Você pode manter até 5 chaves PIX salvas no perfil. Altere ou remova uma chave antes de adicionar outra.');
      return;
    }

    const nextKey: SavedPixKey = {
      id:
        editingTarget?.id ||
        (existingIdx >= 0
          ? savedPixKeys[existingIdx].id
          : `pix_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
      type: newPixKeyType,
      value: cleanValue,
      beneficiaryName: cleanOwnerName,
      ...(cleanKeyBillingCode.length >= 10 ? { billingCode: cleanKeyBillingCode } : {}),
    };

    const remainingKeys = savedPixKeys.filter(
      (k) => k.id !== nextKey.id && k.value.toLowerCase() !== cleanValue.toLowerCase()
    );
    const nextList = [nextKey, ...remainingKeys].slice(0, 5);

    setSavingPix(true);
    try {
      await persistPayoutDocument(nextList, nextKey, cleanOwnerName, {
        pixBillingCodeOverride: cleanKeyBillingCode,
      });
      setEditingPixKeyId(null);
      setNewPixKeyValue('');
      setNewPixBillingCode('');
      setPixSuccess(
        editingTarget
          ? 'Chave PIX alterada e definida como principal! O QR Code e o PIX dos clientes já estão atualizados.'
          : cleanKeyBillingCode.length >= 10
            ? 'Chave PIX e Código de Cobrança salvos! O PIX Instantâneo e o QR Code dos clientes já usam exatamente o seu código.'
            : 'Chave PIX salva no seu perfil! O PIX Instantâneo e o QR Code no checkout dos clientes já usam automaticamente esta chave.'
      );
    } catch (err) {
      setPixError('Não foi possível salvar a chave PIX agora. Confira sua conexão e tente novamente.');
      try {
        handleFirestoreError(err, OperationType.WRITE, `cartomantePayouts/${cartomante.id}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSavingPix(false);
    }
  };

  const handleSetPrimaryPixKey = async (target: SavedPixKey) => {
    setPixError(null);
    setPixSuccess(null);
    const cleanOwnerName = (target.beneficiaryName || beneficiaryName.trim() || cartomante.name).slice(
      0,
      120
    );
    const reordered = [target, ...savedPixKeys.filter((k) => k.id !== target.id)];

    setSavingPix(true);
    try {
      await persistPayoutDocument(reordered, target, cleanOwnerName, {
        pixBillingCodeOverride: target.billingCode || '',
      });
      setPixSuccess(
        `Chave "${target.value}" definida como principal no checkout dos seus clientes.`
      );
    } catch (err) {
      setPixError('Erro ao definir chave principal.');
      try {
        handleFirestoreError(err, OperationType.WRITE, `cartomantePayouts/${cartomante.id}`);
      } catch {
        // Logged
      }
    } finally {
      setSavingPix(false);
    }
  };

  const handleRemovePixKey = async (target: SavedPixKey) => {
    setPixError(null);
    setPixSuccess(null);
    if (savedPixKeys.length <= 1) {
      setPixError(
        'Mantenha ao menos 1 chave PIX ativa no perfil. Clique em "Alterar" se quiser trocar esta chave.'
      );
      return;
    }

    const nextList = savedPixKeys.filter((k) => k.id !== target.id);
    const nextPrimary = nextList[0];
    const cleanOwnerName = (
      nextPrimary.beneficiaryName ||
      beneficiaryName.trim() ||
      cartomante.name
    ).slice(0, 120);

    setSavingPix(true);
    try {
      await persistPayoutDocument(nextList, nextPrimary, cleanOwnerName, {
        pixBillingCodeOverride: nextPrimary.billingCode || '',
      });
      if (editingPixKeyId === target.id) {
        setEditingPixKeyId(null);
        setNewPixKeyValue('');
        setNewPixBillingCode('');
      }
      setPixSuccess('Chave PIX removida do seu perfil.');
    } catch (err) {
      setPixError('Erro ao remover chave PIX.');
      try {
        handleFirestoreError(err, OperationType.WRITE, `cartomantePayouts/${cartomante.id}`);
      } catch {
        // Logged
      }
    } finally {
      setSavingPix(false);
    }
  };

  const handleSavePixConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    setConfigSuccess(null);

    if (savedPixKeys.length === 0 || !primaryPixKeyValue.trim()) {
      setConfigError('Salve primeiro pelo menos 1 Chave PIX no formulário acima.');
      return;
    }

    const cleanPixCode = sanitizeCustomBillingCode(pixBillingCode, 500);
    const cleanInstructions = paymentInstructions.trim().slice(0, 300);

    if (cleanPixCode.length > 0 && cleanPixCode.length < 10) {
      setConfigError('O código PIX Copia e Cola deve ter ao menos 10 caracteres (ou ficar vazio).');
      return;
    }

    const activePrimary =
      savedPixKeys.find((k) => k.value === primaryPixKeyValue) || savedPixKeys[0];
    const updatedPrimary: SavedPixKey = {
      id: activePrimary.id,
      type: activePrimary.type,
      value: activePrimary.value,
      ...(activePrimary.beneficiaryName ? { beneficiaryName: activePrimary.beneficiaryName } : {}),
      ...(cleanPixCode.length >= 10 ? { billingCode: cleanPixCode } : {}),
    };
    const updatedKeys = savedPixKeys.map((k) =>
      k.id === activePrimary.id ? updatedPrimary : k
    );
    const cleanOwnerName = (beneficiaryName.trim() || cartomante.name).slice(0, 120);

    setSavingConfig(true);
    try {
      await persistPayoutDocument(updatedKeys, updatedPrimary, cleanOwnerName, {
        pixCityOverride: pixCity,
        pixBillingCodeOverride: cleanPixCode,
        paymentInstructionsOverride: cleanInstructions,
      });
      setConfigSuccess(
        'Código PIX Copia e Cola e instruções salvos! O checkout dos clientes foi atualizado imediatamente.'
      );
    } catch (err) {
      setConfigError('Erro ao salvar configurações do PIX.');
      try {
        handleFirestoreError(err, OperationType.WRITE, `cartomantePayouts/${cartomante.id}`);
      } catch {
        // Logged
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCopyKey = async (key: SavedPixKey) => {
    try {
      await navigator.clipboard.writeText(key.value);
      setCopiedKeyId(key.id);
      window.setTimeout(() => setCopiedKeyId(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleAdvanceStatus = async (item: ConsultationRecord) => {
    const nextStatus =
      item.status === 'solicitada'
        ? 'em_atendimento'
        : item.status === 'em_atendimento'
          ? 'concluida'
          : 'concluida';
    if (nextStatus === item.status || isFirestoreQuotaExceeded()) return;
    try {
      await updateDoc(doc(db, 'consultations', item.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Silent fallback
    }
  };

  const handleConfirmOrRejectOrder = async (
    order: PaymentOrder,
    nextStatus: 'pago' | 'cancelado'
  ) => {
    if (orderActionId || order.status !== 'aguardando_pagamento') return;
    setOrderActionError(null);
    setOrderFeedback(null);
    setOrderActionId(order.id);
    try {
      if (!isFirestoreQuotaExceeded()) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'paymentOrders', order.id), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        if (order.consultationId) {
          batch.update(doc(db, 'consultations', order.consultationId), {
            paymentStatus: nextStatus,
            ...(nextStatus === 'pago' ? { approvedAt: serverTimestamp() } : {}),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      const nextCache = receivedOrders.map((o) =>
        o.id === order.id ? { ...o, status: nextStatus } : o
      );
      writeLocalCache(`received_payment_orders_${user.uid}`, nextCache);
      if (nextStatus === 'pago') {
        triggerConfirmedHighlight(order.id, 'order');
        if (order.consultationId) {
          triggerConfirmedHighlight(order.consultationId, 'consultation');
        }
      }
      onOrderStatusChanged?.(order.id, nextStatus, order.consultationId);
      setOrderFeedback(
        nextStatus === 'pago'
          ? `PIX de ${formatBRL(order.amountBRL)} (${order.userName}) confirmado! A sala foi liberada para o cliente entrar.`
          : `Pedido de ${order.userName} (${formatBRL(order.amountBRL)}) marcado como não recebido / cancelado.`
      );
    } catch (err) {
      setOrderActionError(
        'Não foi possível salvar a confirmação do pagamento agora. Tente novamente.'
      );
      try {
        handleFirestoreError(err, OperationType.UPDATE, `paymentOrders/${order.id}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setOrderActionId(null);
    }
  };

  const handleConfirmConsultationFallback = async (
    item: ConsultationRecord,
    nextStatus: 'pago' | 'cancelado'
  ) => {
    const linked =
      ordersByConsultationId.get(item.id) ||
      (item.paymentOrderId
        ? receivedOrders.find((o) => o.id === item.paymentOrderId)
        : undefined);
    if (linked && linked.status === 'aguardando_pagamento') {
      await handleConfirmOrRejectOrder(linked, nextStatus);
      return;
    }
    if (orderActionId || item.paymentStatus !== 'aguardando_pagamento') return;
    setOrderActionError(null);
    setOrderFeedback(null);
    setOrderActionId(item.id);
    try {
      if (!isFirestoreQuotaExceeded()) {
        await updateDoc(doc(db, 'consultations', item.id), {
          paymentStatus: nextStatus,
          ...(nextStatus === 'pago' ? { approvedAt: serverTimestamp() } : {}),
          updatedAt: serverTimestamp(),
        });
      }
      if (nextStatus === 'pago') {
        if (item.paymentOrderId) {
          triggerConfirmedHighlight(item.paymentOrderId, 'order');
        }
        triggerConfirmedHighlight(item.id, 'consultation');
      }
      onOrderStatusChanged?.(item.paymentOrderId || item.id, nextStatus, item.id);
      setOrderFeedback(
        nextStatus === 'pago'
          ? `PIX de ${item.userName} (${formatBRL(item.priceBRL)}) confirmado na sua conta!`
          : `Atendimento de ${item.userName} marcado como pagamento não recebido / cancelado.`
      );
    } catch (err) {
      setOrderActionError('Não foi possível atualizar a confirmação da consulta.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `consultations/${item.id}`);
      } catch {
        // Logged
      }
    } finally {
      setOrderActionId(null);
    }
  };

  const adFeeInfo = useMemo(() => getCartomanteAdFeeInfo(cartomante), [cartomante]);

  const handleReportMonthlyAdPix = async () => {
    if (reportingAdFee) return;
    setAdFeeError(null);
    setAdFeeFeedback(null);

    if (isFirestoreQuotaExceeded()) {
      setAdFeeError('Serviço temporariamente limitado. Tente novamente em instantes.');
      return;
    }

    const cleanNote = adPaymentNote.trim().slice(0, 200);
    setReportingAdFee(true);
    try {
      await updateDoc(doc(db, 'cartomantes', cartomante.id), {
        adFeeStatus: 'aguardando_aprovacao',
        adFeeMonthlyBRL: ADMIN_AD_FEE_MONTHLY_BRL,
        adFeeLastReportedAt: serverTimestamp(),
        adFeePaymentNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
      setAdFeeFeedback(
        `Aviso de pagamento PIX de ${formatBRL(
          ADMIN_AD_FEE_MONTHLY_BRL
        )} enviado ao Administrador (chave ${ADMIN_AD_PIX_KEY})! Assim que o ADM aprovar, sua conta fica ativa no site.`
      );
    } catch (err) {
      setAdFeeError(
        'Não foi possível registrar o aviso do pagamento agora. Confira sua conexão e tente novamente.'
      );
      try {
        handleFirestoreError(err, OperationType.UPDATE, `cartomantes/${cartomante.id}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setReportingAdFee(false);
    }
  };

  const handleUploadOwnPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError(null);
    setPhotoSavedNotice(null);
    setUploadingPhoto(true);
    setPhotoUploadProgress(0);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'avatars',
        ownerId: user.uid,
        squareCrop: true,
        maxDimension: 420,
        quality: 0.84,
        onProgress: setPhotoUploadProgress,
      });
      await updateDoc(doc(db, 'cartomantes', cartomante.id), {
        photoURL: result.url.slice(0, 100000),
        updatedAt: serverTimestamp(),
      });
      setPhotoSavedNotice(result.notice || 'Sua foto de vitrine foi atualizada com sucesso!');
    } catch (err) {
      setPhotoError(
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar sua foto agora.'
      );
      try {
        handleFirestoreError(err, OperationType.UPDATE, `cartomantes/${cartomante.id}`);
      } catch {
        // Logged
      }
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  return (
    <section
      aria-label="Painel do Cartomante"
      className="py-10 md:py-14 bg-[#0B061A]/42 min-h-[75vh]"
    >
      <div className="max-w-6xl mx-auto px-6 space-y-8">
        {/* Top Bar */}
        <div className="bg-[#160E24] text-white rounded-2xl border border-[#2D1E47] p-6 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="relative shrink-0">
                <SafeImage
                  src={cartomante.photoURL}
                  alt={cartomante.name}
                  className="w-14 h-14 rounded-full object-cover border border-[#E6B85C]/60 shrink-0"
                  fallbackNode={
                    <div className="w-14 h-14 rounded-full bg-[#6D3EC2] flex items-center justify-center text-base font-semibold text-white shrink-0">
                      {cartomante.initials}
                    </div>
                  }
                />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#E6B85C]">
                  Painel do Cartomante · Recebimentos &amp; Atendimentos
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white truncate">
                  {cartomante.name}
                </h1>
                <p className="text-xs text-[#D6C9EA] truncate">
                  {cartomante.specialty} · {cartomante.availability} · {myConsultations.length}{' '}
                  atendimento(s)
                  {pendingOrders.length > 0
                    ? ` · ${pendingOrders.length} pagamento(s) aguardando confirmação`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/25 bg-white/10 text-white text-xs font-medium hover:border-[#E6B85C] cursor-pointer transition-colors">
                <Camera className="w-3.5 h-3.5 text-[#E6B85C]" />
                <span>
                  {uploadingPhoto ? `Enviando ${photoUploadProgress}%` : 'Trocar Minha Foto'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadOwnPhoto}
                  disabled={uploadingPhoto}
                  className="sr-only"
                />
              </label>
              {onOpenStaffChat && (
                <button
                  type="button"
                  onClick={onOpenStaffChat}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E6B85C]/45 bg-[#E6B85C]/15 text-[#E6B85C] text-xs font-semibold hover:bg-[#E6B85C]/25 transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Chat Equipe</span>
                  {unreadStaffChatCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#E6B85C] text-[#160E24] text-[10px] font-mono tabular-nums">
                      {unreadStaffChatCount}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onBackToSite}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-[#241738] text-xs font-semibold hover:bg-[#EFE9F7] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar ao Site</span>
              </button>
            </div>
          </div>

          {photoError && (
            <p className="text-xs text-[#FCA5A5] bg-[#2B1419] border border-[#6E2C36] rounded-lg px-3.5 py-2">
              {photoError}
            </p>
          )}
          {photoSavedNotice && (
            <p className="text-xs text-[#7CE6DB] bg-[#102424] border border-[#224E4B] rounded-lg px-3.5 py-2">
              {photoSavedNotice}
            </p>
          )}
        </div>

        {/* Monthly Publication Ads Fee Reminder & PIX-only Payment to Admin */}
        <div
          className={`rounded-2xl border p-6 space-y-4 ${
            !adFeeInfo.isActiveOnSite
              ? 'bg-[#FDF8EC] border-[#E8D5A7]'
              : adFeeInfo.effectiveStatus === 'legado' || adFeeInfo.needsMonthlyReminder
                ? 'bg-white border-[#D8CCE8]'
                : 'bg-[#FAF8FC] border-[#E3D9EE]'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#ECE4F5] pb-4">
            <div className="space-y-1 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B07D16]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Lembrete Mensal · Ads de Publicação no Site (Somente PIX)</span>
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#241738]">
                Mensalidade para Manter Perfil Ativo: {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}/mês
              </h2>
              <p className="text-xs text-[#5C4D73] leading-relaxed">
                Todo mês é necessário escolher a opção de pagar{' '}
                <strong className="text-[#241738]">{formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}</strong>{' '}
                exclusivamente via <strong className="text-[#1C7C74]">PIX</strong> para a conta do
                Administrador (<strong className="font-mono text-[#241738]">{ADMIN_AD_PIX_KEY}</strong>
                ). O ADM confere e aprova o pagamento para ativar e manter seu perfil visível no site
                (sem boleto ou cartão).
              </p>
            </div>

            <div className="shrink-0">
              {adFeeInfo.effectiveStatus === 'ativo' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EDF7F5] border border-[#BDE4DC] text-xs font-semibold text-[#1C7C74]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    Ativo no Site
                    {adFeeInfo.paidUntilLabel ? ` até ${adFeeInfo.paidUntilLabel}` : ''}
                    {adFeeInfo.daysRemaining !== null ? ` (${adFeeInfo.daysRemaining}d)` : ''}
                  </span>
                </span>
              )}
              {adFeeInfo.effectiveStatus === 'legado' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FDF8EC] border border-[#E8D5A7] text-xs font-semibold text-[#8C5F0B]">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Lembrete Mensal · Pagar {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} via PIX</span>
                </span>
              )}
              {adFeeInfo.effectiveStatus === 'aguardando_aprovacao' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5F1FB] border border-[#D8CCE8] text-xs font-semibold text-[#6D3EC2]">
                  <Clock className="w-3.5 h-3.5" />
                  <span>PIX Informado · Aguardando Aprovação do ADM</span>
                </span>
              )}
              {(adFeeInfo.effectiveStatus === 'pendente' ||
                adFeeInfo.effectiveStatus === 'vencido') && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FDF2F2] border border-[#F5C6CB] text-xs font-semibold text-[#9B2C2C]">
                  <XCircle className="w-3.5 h-3.5" />
                  <span>
                    {adFeeInfo.effectiveStatus === 'vencido'
                      ? 'Mensalidade Vencida (Perfil Oculto na Vitrine)'
                      : 'Pendente PIX R$ 12,99 (Aguardando Ativação)'}
                  </span>
                </span>
              )}
            </div>
          </div>

          <AdminAdPixBox
            txSeed={`ADSMENSAL${cartomante.id.slice(0, 10)}`}
            receiptNote={adPaymentNote}
            onReceiptNoteChange={setAdPaymentNote}
            compact
          />

          {adFeeError && (
            <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2.5">
              {adFeeError}
            </p>
          )}
          {adFeeFeedback && (
            <p className="text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2.5">
              {adFeeFeedback}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-[#5C4D73]">
              Após transferir{' '}
              <strong className="text-[#241738]">{formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}</strong> para a
              chave PIX <strong className="font-mono text-[#241738]">{ADMIN_AD_PIX_KEY}</strong>,
              clique ao lado para avisar o ADM e liberar ou renovar seus 30 dias no site.
            </p>
            <button
              type="button"
              disabled={reportingAdFee}
              onClick={handleReportMonthlyAdPix}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] transition-colors disabled:opacity-60"
            >
              {reportingAdFee ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Enviando aviso ao ADM...</span>
                </>
              ) : (
                <>
                  <QrCode className="w-3.5 h-3.5" />
                  <span>
                    Escolher Pagar {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)} via PIX ({ADMIN_AD_PIX_KEY})
                    · Já Paguei, Avisar ADM
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Incoming Payment Verification Queue (Cartomante confirms payment actually landed in account) */}
        <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE9F7] pb-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B07D16] mb-1">
                <Banknote className="w-3.5 h-3.5" />
                <span>Conferência de PIX em Tempo Real</span>
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#241738]">
                Confirmação de Pagamentos Recebidos no PIX
              </h2>
                <p className="text-xs text-[#5C4D73] mt-1">
                Confira no aplicativo do seu PIX se o pagamento realmente caiu na sua conta antes de
                confirmar e liberar a entrada do cliente no chat.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {pendingOrders.length > 0 && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FDF8EC] border border-[#E8D5A7] text-xs font-semibold text-[#8C5F0B]">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{pendingOrders.length} aguardando confirmação</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EDF7F5] border border-[#BDE4DC] text-xs font-semibold text-[#1C7C74] font-mono tabular-nums">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {confirmedSummary.count} confirmado(s) · {formatBRL(confirmedSummary.totalBRL)}
                </span>
              </span>
            </div>
          </div>

          {orderActionError && (
            <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2.5">
              {orderActionError}
            </p>
          )}

          {orderFeedback && (
            <p className="inline-flex items-center gap-1.5 text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{orderFeedback}</span>
            </p>
          )}

          {pendingOrders.length === 0 ? (
            <p className="text-xs text-[#5C4D73] bg-[#FAF8FC] border border-[#ECE4F5] rounded-xl px-4 py-3">
              Nenhum pagamento PIX aguardando sua conferência no momento. Novos pedidos de PIX
              enviados por clientes aparecerão aqui automaticamente.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {pendingOrders.map((ord) => {
                const isBusy = orderActionId === ord.id;
                const linkedCons = ord.consultationId
                  ? consultationsById.get(ord.consultationId)
                  : undefined;
                const pendingReplyEmail =
                  linkedCons &&
                  (linkedCons.channel === 'email' ||
                    linkedCons.packageType === 'email_resposta' ||
                    Boolean(linkedCons.replyEmail))
                    ? linkedCons.replyEmail || linkedCons.userEmail
                    : null;
                return (
                  <div
                    key={ord.id}
                    className="rounded-xl border border-[#E8D5A7] bg-[#FDF8EC]/75 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#241738] truncate">
                          {ord.userName}
                        </p>
                        <p className="text-[11px] text-[#5C4D73] truncate">{ord.userEmail}</p>
                      </div>
                      <span className="text-base font-mono tabular-nums font-bold text-[#1C7C74] shrink-0">
                        {formatBRL(ord.amountBRL)}
                      </span>
                    </div>

                    <div className="text-xs text-[#241738] space-y-1">
                      <p className="font-medium">{ord.description}</p>
                      <p className="text-[11px] text-[#5C4D73] font-mono">
                        {PAYMENT_METHOD_LABELS[ord.paymentMethod]} · Pedido {ord.id}
                      </p>
                      {pendingReplyEmail && (
                        <p className="text-[11px] text-[#6D3EC2] break-all inline-flex items-center gap-1">
                          <Mail className="w-3 h-3 shrink-0" />
                          <span>
                            Responder no e-mail:{' '}
                            <strong className="text-[#241738]">{pendingReplyEmail}</strong>
                          </span>
                        </p>
                      )}
                      {ord.recipientPixKey && (
                        <p className="text-[11px] text-[#0E7A5F] break-all">
                          Chave PIX destino: <strong>{ord.recipientPixKey}</strong>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E8D5A7]/70">
                      <button
                        type="button"
                        disabled={Boolean(orderActionId)}
                        onClick={() => void handleConfirmOrRejectOrder(ord, 'pago')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C7C74] text-white text-xs font-semibold hover:bg-[#16655E] disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Confirmar que caiu na conta</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(orderActionId)}
                        onClick={() => void handleConfirmOrRejectOrder(ord, 'cancelado')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F5C6CB] bg-white text-[#9B2C2C] text-xs font-medium hover:bg-[#FDF2F2] disabled:opacity-60"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Não caiu / Cancelar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {recentResolvedOrders.length > 0 && (
            <div className="pt-2 border-t border-[#EFE9F7]">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5C4D73] mb-2">
                Últimas Confirmações Registradas
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {recentResolvedOrders.map((ord) => {
                  const isJustConfirmed =
                    ord.status === 'pago' && justConfirmedOrderIds.has(ord.id);
                  return (
                    <div
                      key={ord.id}
                      className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs transition-all duration-300 ${
                        isJustConfirmed
                          ? 'pix-confirmed-glow bg-[#EDF7F5] border-[#1C7C74]'
                          : 'bg-[#FAF8FC] border-[#ECE4F5]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#241738] truncate">{ord.userName}</p>
                        <p className="text-[11px] text-[#5C4D73] font-mono tabular-nums">
                          {PAYMENT_METHOD_LABELS[ord.paymentMethod]} · {formatBRL(ord.amountBRL)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded whitespace-nowrap transition-colors duration-300 ${
                          ord.status === 'pago'
                            ? isJustConfirmed
                              ? 'bg-[#1C7C74] text-white'
                              : 'bg-[#EDF7F5] text-[#1C7C74]'
                            : 'bg-[#FDF2F2] text-[#9B2C2C]'
                        }`}
                      >
                        {isJustConfirmed && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                        <span>{ord.status === 'pago' ? 'Confirmado' : 'Cancelado'}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: PIX Keys Section + Bank/Card Account */}
          <div className="lg:col-span-7 space-y-6">
            {/* PIX Keys Profile Section */}
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE9F7] pb-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#1C7C74] mb-1">
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Recebimento Direto no Perfil</span>
                  </div>
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Chaves PIX do Perfil
                  </h2>
                  <p className="text-xs text-[#5C4D73] mt-1 leading-relaxed">
                    Salve suas chaves PIX (tipo e valor) no seu perfil. Quando o cliente escolher{' '}
                    <strong>PIX</strong> no modal de checkout, suas informações serão preenchidas
                    automaticamente.
                  </p>
                </div>

                {savedPixKeys.length > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EDF7F5] border border-[#BDE4DC] text-[11px] font-semibold text-[#1C7C74] whitespace-nowrap">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Ativo no Checkout ({savedPixKeys.length})</span>
                  </span>
                )}
              </div>

              {loading ? (
                <div className="flex items-center gap-2 py-6 text-xs text-[#5C4D73]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#6D3EC2]" />
                  <span>Carregando chaves PIX salvas no perfil...</span>
                </div>
              ) : (
                <>
                  {/* Add / Edit / Save PIX Key Form */}
                  <form
                    ref={pixFormRef}
                    onSubmit={handleAddPixKey}
                    className={`rounded-xl border p-4 space-y-4 ${
                      editingPixKeyId
                        ? 'bg-[#F5FBF9] border-[#1C7C74]'
                        : 'bg-[#FAF8FC] border-[#E3D9EE]'
                    }`}
                  >
                    {editingPixKeyId && (
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#BDE4DC]">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C7C74]">
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Editando Chave PIX do Perfil</span>
                        </span>
                        <button
                          type="button"
                          onClick={handleCancelEditPixKey}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5C4D73] hover:text-[#241738]"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancelar edição</span>
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="panel-pix-type"
                          className="block text-xs font-medium text-[#241738] mb-1"
                        >
                          Tipo da Chave PIX *
                        </label>
                        <select
                          id="panel-pix-type"
                          value={newPixKeyType}
                          onChange={(e) => setNewPixKeyType(e.target.value as PixKeyType)}
                          className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                        >
                          {(Object.keys(PIX_KEY_TYPE_LABELS) as PixKeyType[]).map((keyType) => (
                            <option key={keyType} value={keyType}>
                              {PIX_KEY_TYPE_LABELS[keyType]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="panel-pix-value"
                          className="block text-xs font-medium text-[#241738] mb-1"
                        >
                          Valor da Chave PIX *
                        </label>
                        <input
                          id="panel-pix-value"
                          type="text"
                          required
                          maxLength={140}
                          value={newPixKeyValue}
                          onChange={(e) => setNewPixKeyValue(e.target.value)}
                          placeholder={PIX_PLACEHOLDERS[newPixKeyType]}
                          className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="panel-pix-beneficiary"
                          className="block text-xs font-medium text-[#241738] mb-1"
                        >
                          Nome do Titular no Comprovante PIX *
                        </label>
                        <input
                          id="panel-pix-beneficiary"
                          type="text"
                          required
                          maxLength={120}
                          value={beneficiaryName}
                          onChange={(e) => setBeneficiaryName(e.target.value)}
                          placeholder="Nome completo exatamente como aparece no comprovante PIX"
                          className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="panel-pix-city"
                          className="block text-xs font-medium text-[#241738] mb-1"
                        >
                          Cidade no PIX (opcional)
                        </label>
                        <input
                          id="panel-pix-city"
                          type="text"
                          maxLength={40}
                          value={pixCity}
                          onChange={(e) => setPixCity(e.target.value)}
                          placeholder="Ex.: São Paulo"
                          className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="panel-pix-billing-code"
                        className="block text-xs font-medium text-[#241738] mb-1"
                      >
                        Código PIX Copia e Cola / Cobrança Próprio desta Chave (opcional)
                      </label>
                      <textarea
                        id="panel-pix-billing-code"
                        rows={2}
                        maxLength={500}
                        value={newPixBillingCode}
                        onChange={(e) => setNewPixBillingCode(e.target.value)}
                        placeholder="Cole aqui o código PIX Copia e Cola gerado no seu aplicativo PIX (00020126...). Se deixar vazio, o PIX Instantâneo e o QR Code serão gerados automaticamente da sua chave."
                        className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs font-mono text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                      />
                    </div>

                    {pixError && (
                      <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3 py-2">
                        {pixError}
                      </p>
                    )}

                    {pixSuccess && (
                      <p className="inline-flex items-center gap-1.5 text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3 py-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{pixSuccess}</span>
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-[#5C4D73]">
                        {editingPixKeyId
                          ? 'Ao salvar, a chave alterada passa a ser sua chave PIX principal no checkout.'
                          : 'Você pode salvar até 5 chaves PIX diferentes no seu perfil.'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {editingPixKeyId && (
                          <button
                            type="button"
                            disabled={savingPix}
                            onClick={handleCancelEditPixKey}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#5C4D73] hover:text-[#241738] disabled:opacity-60"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Cancelar</span>
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={savingPix}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1C7C74] text-white text-xs font-semibold hover:bg-[#16655E] disabled:opacity-60"
                        >
                          {savingPix ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Salvando...</span>
                            </>
                          ) : editingPixKeyId ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Salvar Alteração do PIX</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" />
                              <span>Salvar Chave PIX no Perfil</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </form>

                  {/* Saved PIX Keys List */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#5C4D73]">
                      Chaves PIX Salvas ({savedPixKeys.length}/5)
                    </h3>

                    {savedPixKeys.length === 0 ? (
                      <p className="text-xs text-[#8C5F0B] bg-[#FDF8EC] border border-[#E8D5A7] rounded-xl px-4 py-3">
                        Nenhuma chave PIX cadastrada ainda. Adicione sua primeira chave acima para
                        liberar o PIX direto no checkout do cliente.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {savedPixKeys.map((key, index) => {
                          const isPrimary =
                            primaryPixKeyValue
                              ? key.value === primaryPixKeyValue
                              : index === 0;
                          const isBeingEdited = editingPixKeyId === key.id;

                          return (
                            <div
                              key={key.id}
                              className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                isBeingEdited
                                  ? 'bg-[#EDF7F5] border-[#1C7C74]'
                                  : isPrimary
                                    ? 'bg-[#F5FBF9] border-[#BDE4DC]'
                                    : 'bg-[#FAF7F2] border-[#E3D9EE]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6D3EC2]">
                                    {PIX_KEY_TYPE_LABELS[key.type]}
                                  </span>
                                  {isPrimary && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1C7C74] text-white text-[10px] font-semibold">
                                      <Star className="w-2.5 h-2.5 fill-current" />
                                      Principal no Checkout
                                    </span>
                                  )}
                                </div>
                                <p className="text-sm font-mono font-semibold text-[#241738] break-all mt-0.5">
                                  {key.value}
                                </p>
                                <p className="text-[11px] text-[#5C4D73]">
                                  Titular: {key.beneficiaryName || beneficiaryName || cartomante.name}
                                </p>
                                {key.billingCode && (
                                  <p className="text-[10px] font-mono text-[#1C7C74] mt-0.5 truncate max-w-md">
                                    Código PIX de cobrança próprio configurado
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {!isPrimary && (
                                  <button
                                    type="button"
                                    disabled={savingPix}
                                    onClick={() => handleSetPrimaryPixKey(key)}
                                    className="px-2.5 py-1.5 rounded-lg border border-[#D8CCE8] bg-white text-[11px] font-medium text-[#241738] hover:border-[#1C7C74] hover:text-[#1C7C74] disabled:opacity-60"
                                  >
                                    Usar como Principal
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={savingPix}
                                  onClick={() => handleStartEditPixKey(key)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#BDE4DC] bg-white text-[11px] font-semibold text-[#1C7C74] hover:bg-[#EDF7F5] disabled:opacity-60"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>Alterar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyKey(key)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D8CCE8] bg-white text-[11px] font-medium text-[#241738] hover:border-[#6D3EC2]"
                                >
                                  {copiedKeyId === key.id ? (
                                    <>
                                      <Check className="w-3 h-3 text-[#1C7C74]" />
                                      <span className="text-[#1C7C74]">Copiada</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copiar</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={savingPix}
                                  onClick={() => handleRemovePixKey(key)}
                                  aria-label={`Remover chave ${key.value}`}
                                  className="p-1.5 rounded-lg border border-[#F5C6CB] bg-[#FDF2F2] text-[#9B2C2C] hover:bg-[#FADBD8] disabled:opacity-60"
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
                </>
              )}
            </div>

            {/* PIX Custom Billing Code & Checkout Instructions Section */}
            <form
              onSubmit={handleSavePixConfig}
              className="bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[#EFE9F7] pb-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6D3EC2] mb-1">
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Código PIX Copia e Cola &amp; Instruções</span>
                  </div>
                  <h2 className="font-display text-2xl font-semibold text-[#241738]">
                    Cobrança Exclusiva via PIX
                  </h2>
                  <p className="text-xs text-[#5C4D73] mt-1">
                    Os pagamentos no portal são feitos somente via PIX direto para sua chave manual.
                    Se quiser, informe abaixo um código PIX Copia e Cola fixo e avisos para seus
                    clientes.
                  </p>
                </div>
                {pixBillingCode.trim() && (
                  <span className="text-[11px] font-medium text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] px-2.5 py-1 rounded-md whitespace-nowrap">
                    Ativo no Checkout
                  </span>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#241738] mb-1">
                  Código PIX Copia e Cola / Código de Cobrança Instantâneo (opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={pixBillingCode}
                  onChange={(e) => setPixBillingCode(e.target.value)}
                  placeholder="Cole aqui o código PIX Copia e Cola do seu aplicativo PIX (ex.: 00020126...). Se preenchido, substitui o código automático no PIX Instantâneo e gera o QR Code direto dele."
                  className="w-full px-3 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-xs font-mono text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                />
                <p className="mt-1 text-[11px] text-[#5C4D73]">
                  Deixe em branco para gerar o PIX Instantâneo automaticamente com o valor exato de
                  cada pacote usando sua Chave PIX principal.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#241738] mb-1">
                  Instruções de Pagamento PIX para o Cliente (opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={paymentInstructions}
                  onChange={(e) => setPaymentInstructions(e.target.value)}
                  placeholder="Ex.: Após fazer o PIX, clique em Já Paguei via PIX e aguarde alguns instantes para eu confirmar e liberar a sala."
                  className="w-full px-3 py-2 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-xs text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                />
              </div>

              {configError && (
                <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3 py-2">
                  {configError}
                </p>
              )}

              {configSuccess && (
                <p className="inline-flex items-center gap-1.5 text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3 py-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{configSuccess}</span>
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] disabled:opacity-60"
                >
                  {savingConfig ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Salvando...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Salvar Configurações PIX</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Right Column: Received Consultations */}
          <div className="lg:col-span-5 bg-white border border-[#E3D9EE] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#EFE9F7] pb-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B07D16] mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Agenda ao Vivo</span>
                </div>
                <h2 className="font-display text-2xl font-semibold text-[#241738]">
                  Meus Atendimentos ({myConsultations.length})
                </h2>
              </div>
            </div>

            {myConsultations.length === 0 ? (
              <p className="text-sm text-[#5C4D73] leading-relaxed">
                Nenhum atendimento recebido ainda. Assim que um cliente finalizar o pagamento via
                PIX, a consulta aparecerá aqui para você confirmar e atender em tempo real.
              </p>
            ) : (
              <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
                {myConsultations.map((item) => {
                  const hasUnread = unreadIds.has(item.id);
                  const isJustConfirmed =
                    item.paymentStatus === 'pago' && justConfirmedConsultationIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`p-4 rounded-xl border transition-all duration-300 ${
                        isJustConfirmed
                          ? 'pix-confirmed-glow border-[#1C7C74] bg-[#EDF7F5]'
                          : hasUnread
                            ? 'border-[#6D3EC2] bg-[#F7F3FD]'
                            : 'border-[#E3D9EE] bg-[#FAF8FC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs mb-1">
                        <span className="font-semibold text-[#241738] truncate">
                          Cliente: {item.userName}
                        </span>
                        <span className="text-[11px] font-medium text-[#1C7C74] shrink-0">
                          {STATUS_LABELS[item.status]}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#5C4D73] font-mono tabular-nums mb-1.5">
                        <span>
                          {formatBRL(item.priceBRL)} · {CHANNEL_LABELS[item.channel]}
                        </span>
                        {item.paymentMethod && (
                          <span className="px-1.5 py-0.5 rounded bg-white border border-[#E3D9EE] text-[10px] text-[#241738]">
                            {PAYMENT_METHOD_LABELS[item.paymentMethod]}
                            {item.paymentStatus
                              ? ` · ${PAYMENT_STATUS_LABELS[item.paymentStatus]}`
                              : ''}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[#241738] leading-snug mb-2.5">{item.topic}</p>

                      {(item.channel === 'email' ||
                        item.packageType === 'email_resposta' ||
                        Boolean(item.replyEmail)) && (
                        <div className="mb-2.5 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 text-[#5C4D73] min-w-0">
                            <Mail className="w-3.5 h-3.5 text-[#6D3EC2] shrink-0" />
                            <span className="truncate">
                              Responder para:{' '}
                              <strong className="text-[#241738]">
                                {item.replyEmail || item.userEmail}
                              </strong>
                            </span>
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(
                                    item.replyEmail || item.userEmail
                                  );
                                  setCopiedReplyEmailId(item.id);
                                  window.setTimeout(() => setCopiedReplyEmailId(null), 2000);
                                } catch {
                                  // ignore clipboard failure
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D8CCE8] bg-[#FAF8FC] text-[#241738] hover:border-[#6D3EC2]"
                            >
                              {copiedReplyEmailId === item.id ? (
                                <>
                                  <Check className="w-3 h-3 text-[#1C7C74]" />
                                  <span>Copiado</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3 text-[#6D3EC2]" />
                                  <span>Copiar</span>
                                </>
                              )}
                            </button>
                            {(item.paymentStatus === 'pago' || !item.paymentStatus) && (
                              <a
                                href={`mailto:${item.replyEmail || item.userEmail}?subject=${encodeURIComponent(`Resposta da sua consulta - ${cartomante.name}`)}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#6D3EC2] text-white font-medium hover:bg-[#5B31A6]"
                              >
                                <Mail className="w-3 h-3" />
                                <span>Enviar E-mail</span>
                              </a>
                            )}
                          </div>
                        </div>
                      )}

                      {item.paymentStatus === 'aguardando_pagamento' && (
                        <div className="mb-2.5 p-2.5 rounded-lg bg-[#FDF8EC] border border-[#E8D5A7] flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#8C5F0B]">
                            Aguardando você confirmar que caiu na conta
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(orderActionId)}
                              onClick={() =>
                                void handleConfirmConsultationFallback(item, 'pago')
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1C7C74] text-white text-[11px] font-semibold hover:bg-[#16655E] disabled:opacity-60"
                            >
                              <Check className="w-3 h-3" />
                              <span>Confirmar na Conta</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(orderActionId)}
                              onClick={() =>
                                void handleConfirmConsultationFallback(item, 'cancelado')
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#F5C6CB] bg-white text-[#9B2C2C] text-[11px] font-medium hover:bg-[#FDF2F2] disabled:opacity-60"
                            >
                              <span>Não caiu</span>
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#ECE4F5]">
                        <button
                          type="button"
                          onClick={() => onOpenSession(item, 'chat')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>{hasUnread ? 'Responder' : 'Chat'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenSession(item, 'audio')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                        >
                          <Mic className="w-3 h-3 text-[#6D3EC2]" />
                          <span>Áudio</span>
                        </button>
                        {item.packageType === 'jogo_completo' && (
                          <button
                            type="button"
                            onClick={() => onOpenSession(item, 'video')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                          >
                            <Video className="w-3 h-3 text-[#6D3EC2]" />
                            <span>Vídeo</span>
                          </button>
                        )}
                        {item.status !== 'concluida' && (
                          <button
                            type="button"
                            onClick={() => handleAdvanceStatus(item)}
                            className="ml-auto text-[11px] font-medium text-[#6D3EC2] hover:underline"
                          >
                            Avançar status
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
