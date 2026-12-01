import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Mail,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  db,
  isFirestoreQuotaExceeded,
  isQuotaExceededError,
  logFirestoreError,
  OperationType,
} from '../firebase';
import {
  CartomantePayoutAccount,
  CartomanteProfile,
  ConsultationChannel,
  ConsultationPackageType,
  ConsultationRecord,
  PaymentOrder,
  SavedPixKey,
} from '../data/mysticData';
import { formatBRL } from '../utils/imageResize';
import { readLocalCache, writeLocalCache } from '../utils/localCache';
import {
  generatePixCopiaECola,
  isValidEmailAddress,
  PIX_KEY_TYPE_LABELS,
  sanitizeCustomBillingCode,
} from '../utils/paymentHelpers';

export interface PendingConsultationCheckout {
  guide: CartomanteProfile;
  modality: string;
  packageType: ConsultationPackageType;
  channel: ConsultationChannel;
  topic: string;
  priceBRL: number;
  minutesIncluded: number;
  replyEmail?: string;
}

interface AstroCheckoutModalProps {
  user: User;
  userName: string;
  existingOrders?: PaymentOrder[];
  pendingConsultation: PendingConsultationCheckout;
  onClose: () => void;
  onSuccess: (result: {
    order: PaymentOrder;
    consultationCreated: ConsultationRecord;
  }) => void;
}

const PACKAGE_LABELS: Record<ConsultationPackageType, string> = {
  por_minuto: 'Pacote por Minutos',
  pacote_15: 'Pacote 15 Minutos (+2 bônus)',
  pacote_30: 'Pacote 30 Minutos (+5 bônus)',
  pacote_60: 'Pacote 60 Minutos (+12 bônus)',
  '1_pergunta': '1 Pergunta Objetiva',
  '3_perguntas': '3 Perguntas Objetivas',
  jogo_completo: 'Jogo Completo',
  email_resposta: 'Resposta por E-mail',
};

const CHANNEL_LABELS: Record<ConsultationChannel, string> = {
  chat: 'Chat ao Vivo',
  audio: 'Telefone / Áudio',
  video: 'Chamada de Vídeo',
  email: 'E-mail Espiritual',
  whatsapp: 'WhatsApp',
};

export const AstroCheckoutModal: React.FC<AstroCheckoutModalProps> = ({
  user,
  userName,
  existingOrders = [],
  pendingConsultation,
  onClose,
  onSuccess,
}) => {
  const amountBRL = useMemo(
    () => Number(pendingConsultation.priceBRL.toFixed(2)),
    [pendingConsultation.priceBRL]
  );

  const [orderSeed] = useState(
    () => `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  );

  const isEmailDelivery =
    pendingConsultation.channel === 'email' ||
    pendingConsultation.packageType === 'email_resposta';

  const [replyEmailInput, setReplyEmailInput] = useState<string>(
    () => pendingConsultation.replyEmail || user.email || ''
  );

  useEffect(() => {
    setReplyEmailInput(pendingConsultation.replyEmail || user.email || '');
  }, [pendingConsultation.replyEmail, user.email]);

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedPixKey, setCopiedPixKey] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [guidePayout, setGuidePayout] = useState<CartomantePayoutAccount | null>(null);
  const [selectedPixKeyId, setSelectedPixKeyId] = useState<string>('');
  const [loadingPayout, setLoadingPayout] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const guideId = pendingConsultation.guide.id;

  useEffect(() => {
    if (!guideId) {
      setGuidePayout(null);
      setLoadingPayout(false);
      return;
    }

    const cached = readLocalCache<CartomantePayoutAccount | null>(`payout_${guideId}`, null);
    if (cached) {
      setGuidePayout(cached);
    }

    if (isFirestoreQuotaExceeded()) {
      setLoadingPayout(false);
      return;
    }

    setLoadingPayout(true);
    const unsub = onSnapshot(
      doc(db, 'cartomantePayouts', guideId),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as CartomantePayoutAccount;
          setGuidePayout(data);
          writeLocalCache(`payout_${guideId}`, data);
        } else {
          setGuidePayout(null);
        }
        setLoadingPayout(false);
      },
      () => {
        setLoadingPayout(false);
      }
    );

    return () => {
      unsub();
    };
  }, [guideId]);

  const availablePixKeys = useMemo<SavedPixKey[]>(() => {
    if (!guidePayout) return [];
    if (Array.isArray(guidePayout.pixKeys) && guidePayout.pixKeys.length > 0) {
      return guidePayout.pixKeys.filter((k) => k.value && k.value.trim().length >= 3);
    }
    if (guidePayout.pixKey && guidePayout.pixKey.trim().length >= 3) {
      return [
        {
          id: 'pix_primary',
          type: guidePayout.pixKeyType,
          value: guidePayout.pixKey,
          beneficiaryName: guidePayout.pixBeneficiaryName,
          ...(guidePayout.pixBillingCode ? { billingCode: guidePayout.pixBillingCode } : {}),
        },
      ];
    }
    return [];
  }, [guidePayout]);

  useEffect(() => {
    if (availablePixKeys.length === 0) {
      setSelectedPixKeyId('');
      return;
    }
    setSelectedPixKeyId((prev) => {
      if (prev && availablePixKeys.some((k) => k.id === prev)) return prev;
      const matchingPrimary = guidePayout?.pixKey
        ? availablePixKeys.find((k) => k.value === guidePayout.pixKey)
        : undefined;
      return matchingPrimary?.id || availablePixKeys[0].id;
    });
  }, [availablePixKeys, guidePayout?.pixKey]);

  const activePixKey = useMemo<SavedPixKey | null>(() => {
    if (availablePixKeys.length === 0) return null;
    return availablePixKeys.find((k) => k.id === selectedPixKeyId) || availablePixKeys[0];
  }, [availablePixKeys, selectedPixKeyId]);

  const customPixBillingCode = useMemo(() => {
    const isPrimaryKey = !activePixKey || activePixKey.value === guidePayout?.pixKey;
    const candidate =
      activePixKey?.billingCode || (isPrimaryKey ? guidePayout?.pixBillingCode : '') || '';
    const clean = sanitizeCustomBillingCode(candidate, 500);
    return clean.length >= 10 ? clean : '';
  }, [activePixKey, guidePayout?.pixBillingCode, guidePayout?.pixKey]);

  const pixPayload = useMemo(
    () =>
      generatePixCopiaECola(
        orderSeed,
        amountBRL,
        customPixBillingCode || activePixKey?.value
          ? {
              pixKey: activePixKey?.value,
              merchantName:
                activePixKey?.beneficiaryName ||
                guidePayout?.pixBeneficiaryName ||
                pendingConsultation.guide.name,
              merchantCity: guidePayout?.pixCity,
              customBillingCode: customPixBillingCode || undefined,
            }
          : undefined
      ),
    [orderSeed, amountBRL, activePixKey, guidePayout, pendingConsultation.guide.name, customPixBillingCode]
  );

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(pixPayload, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#241738',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [pixPayload]);

  const handleCopyText = async (text: string, kind: 'code' | 'pixKey' = 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'pixKey') {
        setCopiedPixKey(true);
        window.setTimeout(() => setCopiedPixKey(false), 2400);
      } else {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2400);
      }
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCompletePixPayment = async () => {
    setErrorMsg(null);

    let cleanReplyEmail = '';
    if (isEmailDelivery) {
      cleanReplyEmail = replyEmailInput.trim().slice(0, 256);
      if (!isValidEmailAddress(cleanReplyEmail)) {
        setErrorMsg(
          'Informe um endereço de e-mail válido para receber a resposta da cartomante.'
        );
        return;
      }
    }

    const safeUserName = (userName || user.displayName || user.email || 'Visitante')
      .trim()
      .slice(0, 120);
    const safeUserEmail = (user.email || '').trim().slice(0, 256);
    const minutesGranted = pendingConsultation.minutesIncluded || 0;
    const consultationId = `cons_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const description = `${pendingConsultation.guide.name} · ${PACKAGE_LABELS[pendingConsultation.packageType]} (${CHANNEL_LABELS[pendingConsultation.channel]})${cleanReplyEmail ? ` · Resp: ${cleanReplyEmail}` : ''}`;

    const recipientFields = {
      cartomanteId: pendingConsultation.guide.id.slice(0, 80),
      cartomanteName: pendingConsultation.guide.name.slice(0, 80),
      ...(pendingConsultation.guide.ownerUid &&
      !pendingConsultation.guide.id.startsWith('sample_')
        ? { cartomanteOwnerUid: pendingConsultation.guide.ownerUid }
        : {}),
      ...(activePixKey?.value && activePixKey.value.trim().length >= 3
        ? {
            recipientPixKey: activePixKey.value.trim().slice(0, 140),
            recipientPixKeyType: activePixKey.type,
          }
        : {}),
      ...((activePixKey?.beneficiaryName || guidePayout?.pixBeneficiaryName) &&
      (activePixKey?.beneficiaryName || guidePayout?.pixBeneficiaryName || '').trim().length >= 2
        ? {
            recipientName: (
              activePixKey?.beneficiaryName ||
              guidePayout?.pixBeneficiaryName ||
              ''
            )
              .trim()
              .slice(0, 120),
          }
        : {}),
    };

    const orderPayload: PaymentOrder = {
      id: orderSeed,
      uid: user.uid,
      userEmail: safeUserEmail,
      userName: safeUserName,
      kind: 'consulta_direta',
      paymentMethod: 'pix',
      amountBRL,
      minutesGranted,
      installments: 1,
      pixCode: pixPayload.slice(0, 500),
      status: 'aguardando_pagamento',
      consultationId,
      ...recipientFields,
      description: description.slice(0, 200),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const consultationRecord: ConsultationRecord = {
      id: consultationId,
      uid: user.uid,
      userEmail: safeUserEmail,
      ...(cleanReplyEmail ? { replyEmail: cleanReplyEmail } : {}),
      userName: safeUserName,
      cartomanteId: pendingConsultation.guide.id.slice(0, 80),
      cartomanteOwnerUid: pendingConsultation.guide.ownerUid,
      cartomanteName: pendingConsultation.guide.name.slice(0, 80),
      modality: pendingConsultation.modality.slice(0, 80),
      packageType: pendingConsultation.packageType,
      priceBRL: amountBRL,
      minutesIncluded: minutesGranted,
      paymentMethod: 'pix',
      paymentStatus: 'aguardando_pagamento',
      paymentOrderId: orderSeed,
      channel: pendingConsultation.channel,
      topic: pendingConsultation.topic.trim().slice(0, 300),
      status: 'solicitada',
    };

    setProcessing(true);
    try {
      if (!isFirestoreQuotaExceeded()) {
        const batch = writeBatch(db);

        batch.set(doc(db, 'paymentOrders', orderSeed), {
          id: orderSeed,
          uid: user.uid,
          userEmail: safeUserEmail,
          userName: safeUserName,
          kind: 'consulta_direta',
          paymentMethod: 'pix',
          amountBRL,
          minutesGranted,
          installments: 1,
          pixCode: pixPayload.slice(0, 500),
          status: 'aguardando_pagamento',
          consultationId,
          ...recipientFields,
          description: description.slice(0, 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'consultations', consultationId), {
          uid: user.uid,
          userEmail: safeUserEmail,
          ...(cleanReplyEmail ? { replyEmail: cleanReplyEmail } : {}),
          userName: safeUserName,
          cartomanteId: consultationRecord.cartomanteId,
          cartomanteOwnerUid: consultationRecord.cartomanteOwnerUid,
          cartomanteName: consultationRecord.cartomanteName,
          modality: consultationRecord.modality,
          packageType: consultationRecord.packageType,
          priceBRL: consultationRecord.priceBRL,
          minutesIncluded: consultationRecord.minutesIncluded || 0,
          paymentMethod: 'pix',
          paymentStatus: 'aguardando_pagamento',
          paymentOrderId: orderSeed,
          channel: consultationRecord.channel,
          topic: consultationRecord.topic,
          status: 'solicitada',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
      }
    } catch (err) {
      if (!isQuotaExceededError(err)) {
        setErrorMsg('Não foi possível registrar o pedido PIX no servidor. Tente novamente.');
        try {
          logFirestoreError(err, OperationType.WRITE, `paymentOrders/${orderSeed}`);
        } catch {
          // Logged safely
        }
        setProcessing(false);
        return;
      }
    }

    writeLocalCache(`orders_${user.uid}`, [orderPayload, ...existingOrders].slice(0, 30));
    writeLocalCache(`payment_orders_${user.uid}`, [orderPayload, ...existingOrders].slice(0, 30));

    setProcessing(false);
    onSuccess({
      order: orderPayload,
      consultationCreated: consultationRecord,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#241738]/55 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pagamento via PIX Cartomantes 24h"
    >
      <div className="w-full max-w-2xl bg-white border border-[#E3D9EE] rounded-2xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-[#FAF7F2] border-b border-[#E3D9EE] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#B07D16]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1C7C74]" />
              <span>Pagamento Exclusivo via PIX · Cartomantes 24h</span>
            </p>
            <h3 className="font-display text-2xl font-semibold text-[#241738] truncate">
              Finalizar Pacote · {pendingConsultation.guide.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar checkout"
            className="p-2 rounded-lg text-[#5C4D73] hover:bg-[#EFE9F7] hover:text-[#241738]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Consultation Summary */}
          <div className="rounded-xl bg-[#FAF7F2] border border-[#E8D5A7] p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#B07D16] uppercase tracking-wider">
                  Resumo do Pacote Contratado
                </p>
                <p className="text-sm font-semibold text-[#241738]">
                  {pendingConsultation.guide.name} · {pendingConsultation.modality}
                </p>
              </div>
              <p className="font-display text-2xl font-semibold text-[#6D3EC2] font-mono tabular-nums">
                {formatBRL(amountBRL)}
              </p>
            </div>
            <p className="text-xs text-[#5C4D73]">
              {PACKAGE_LABELS[pendingConsultation.packageType]} · Canal:{' '}
              <strong className="text-[#241738]">
                {CHANNEL_LABELS[pendingConsultation.channel]}
              </strong>
              {pendingConsultation.minutesIncluded > 0
                ? ` · ${pendingConsultation.minutesIncluded} minutos na sala`
                : ''}
            </p>
            <p className="text-xs text-[#241738] bg-white border border-[#ECE4F5] rounded-lg px-3 py-2">
              Tema: “{pendingConsultation.topic}”
            </p>

            {pendingConsultation.minutesIncluded > 0 && (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1C7C74]">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  O tempo de {pendingConsultation.minutesIncluded} minutos só começa a contar quando a
                  cartomante confirmar o PIX e você entrar no chat. Ao fim do pacote, a sala fecha
                  automaticamente.
                </span>
              </p>
            )}

            {isEmailDelivery && (
              <div className="pt-2 border-t border-[#E8D5A7]/70 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="checkout-reply-email"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#241738]"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#6D3EC2]" />
                    <span>Qual e-mail deve receber a resposta? *</span>
                  </label>
                  {user.email &&
                    replyEmailInput.trim().toLowerCase() !== user.email.toLowerCase() && (
                      <button
                        type="button"
                        onClick={() => setReplyEmailInput(user.email || '')}
                        className="text-[11px] font-medium text-[#6D3EC2] hover:underline"
                      >
                        Usar {user.email}
                      </button>
                    )}
                </div>
                <input
                  id="checkout-reply-email"
                  type="email"
                  maxLength={256}
                  value={replyEmailInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setReplyEmailInput(e.target.value);
                  }}
                  placeholder="Digite o e-mail para receber a resposta..."
                  className="w-full px-3.5 py-2 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                />
                <p className="text-[11px] text-[#5C4D73]">
                  A cartomante enviará a resposta completa da sua mensagem para este e-mail.
                </p>
              </div>
            )}
          </div>

          {guidePayout?.paymentInstructions && (
            <p className="text-xs text-[#241738] bg-[#FAF7FD] border border-[#D8CCE8] rounded-lg px-3.5 py-2 leading-relaxed">
              <strong className="text-[#6D3EC2]">
                Aviso de {pendingConsultation.guide.name}:
              </strong>{' '}
              {guidePayout.paymentInstructions}
            </p>
          )}

          {/* PIX Payment Panel */}
          <div className="rounded-xl border border-[#BDE4DC] bg-[#F5FBF9] p-4 sm:p-5 space-y-4">
            <div className="rounded-xl border border-[#CBE7DF] bg-white px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0E7A5F]">
                  <QrCode className="w-3.5 h-3.5" />
                  <span>
                    {activePixKey?.value
                      ? `PIX Direto da Cartomante · ${pendingConsultation.guide.name}`
                      : 'PIX do Atendimento'}
                  </span>
                </span>
                {loadingPayout && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#5C4D73]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Buscando chave PIX...
                  </span>
                )}
              </div>

              {availablePixKeys.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-[#5C4D73]">Chaves PIX da cartomante:</span>
                  {availablePixKeys.map((savedKey) => {
                    const isSelected = activePixKey?.id === savedKey.id;
                    return (
                      <button
                        key={savedKey.id}
                        type="button"
                        onClick={() => setSelectedPixKeyId(savedKey.id)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          isSelected
                            ? 'bg-[#0E7A5F] border-[#0E7A5F] text-white'
                            : 'bg-[#FAF8FC] border-[#D8CCE8] text-[#241738] hover:border-[#0E7A5F]'
                        }`}
                      >
                        {PIX_KEY_TYPE_LABELS[savedKey.type]}
                      </button>
                    );
                  })}
                </div>
              )}

              {activePixKey?.value ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-[#5C4D73]">
                      Titular:{' '}
                      <strong className="text-[#241738]">
                        {activePixKey.beneficiaryName ||
                          guidePayout?.pixBeneficiaryName ||
                          pendingConsultation.guide.name}
                      </strong>{' '}
                      · Tipo:{' '}
                      <strong className="text-[#241738]">
                        {PIX_KEY_TYPE_LABELS[activePixKey.type]}
                      </strong>
                    </p>
                    <p className="text-sm font-mono font-semibold text-[#0E7A5F] break-all">
                      {activePixKey.value}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyText(activePixKey.value, 'pixKey')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7A5F] text-white text-xs font-medium hover:bg-[#0A614B] whitespace-nowrap"
                  >
                    {copiedPixKey ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Chave Copiada</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar Chave PIX</span>
                      </>
                    )}
                  </button>
                </div>
              ) : !loadingPayout ? (
                <p className="text-xs text-[#5C4D73]">
                  Esta cartomante ainda não cadastrou chave PIX própria no painel dela. O QR Code
                  abaixo direciona o PIX para o portal confirmar e repassar para ela.
                </p>
              ) : null}
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-5">
              <div className="p-2.5 bg-white rounded-xl border border-[#D8CCE8] shrink-0 flex items-center justify-center w-36 h-36">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="QR Code PIX para pagamento do pacote"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <Loader2 className="w-6 h-6 animate-spin text-[#1C7C74]" />
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-[#1C7C74] uppercase tracking-wider">
                    PIX Instantâneo · {formatBRL(amountBRL)}
                  </p>
                  {customPixBillingCode && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#0E7A5F] text-white">
                      Código de Cobrança da Cartomante
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#5C4D73] leading-relaxed">
                  {customPixBillingCode
                    ? `Escaneie o QR Code ou copie o PIX Copia e Cola configurado por ${pendingConsultation.guide.name}.`
                    : activePixKey?.value
                      ? `QR Code PIX gerado diretamente para a chave de ${pendingConsultation.guide.name}. Escaneie ou copie abaixo.`
                      : 'Escaneie o QR Code ou copie o código PIX Copia e Cola abaixo no aplicativo do seu banco.'}
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={pixPayload}
                    aria-label="Código PIX Copia e Cola"
                    className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-[11px] font-mono text-[#241738] truncate"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText(pixPayload, 'code')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C7C74] text-white text-xs font-medium hover:bg-[#16655E] whitespace-nowrap"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar PIX</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <p className="text-[11px] text-[#8C5F0B] bg-[#FDF8EC] border border-[#E8D5A7] rounded-lg px-3 py-2">
              <strong>Liberação após confirmação:</strong> após fazer o PIX no aplicativo do seu
              banco, clique no botão abaixo. Assim que <strong>{pendingConsultation.guide.name}</strong>{' '}
              confirmar que o valor caiu na conta dela, seu acesso à sala de chat será liberado.
            </p>
          </div>

          {errorMsg && (
            <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2.5">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-[#FAF8FC] border-t border-[#E3D9EE] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
          >
            Cancelar
          </button>

          <button
            type="button"
            disabled={processing}
            onClick={() => void handleCompletePixPayment()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] transition-colors disabled:opacity-55"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {processing
                ? 'Registrando pedido PIX...'
                : `Já Paguei via PIX · Enviar p/ Liberar (${formatBRL(amountBRL)})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
