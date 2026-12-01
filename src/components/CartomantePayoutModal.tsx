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
import {
  Check,
  Loader2,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CartomantePayoutAccount,
  CartomanteProfile,
  PixKeyType,
  SavedPixKey,
} from '../data/mysticData';
import {
  PIX_KEY_TYPE_LABELS,
  sanitizeCustomBillingCode,
} from '../utils/paymentHelpers';
import { readLocalCache, writeLocalCache } from '../utils/localCache';

interface CartomantePayoutModalProps {
  user: User;
  cartomante: CartomanteProfile;
  onClose: () => void;
  onSaved?: (payout: CartomantePayoutAccount) => void;
}

export const CartomantePayoutModal: React.FC<CartomantePayoutModalProps> = ({
  user,
  cartomante,
  onClose,
  onSaved,
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [pixKeyType, setPixKeyType] = useState<PixKeyType>('cpf_cnpj');
  const [pixKey, setPixKey] = useState('');
  const [pixBeneficiaryName, setPixBeneficiaryName] = useState(
    cartomante.name || user.displayName || ''
  );
  const [pixCity, setPixCity] = useState('');
  const [pixBillingCode, setPixBillingCode] = useState('');
  const [existingPixKeys, setExistingPixKeys] = useState<SavedPixKey[]>([]);
  const [paymentInstructions, setPaymentInstructions] = useState('');

  useEffect(() => {
    let cancelled = false;
    const cacheKey = `payout_${cartomante.id}`;
    const cached = readLocalCache<CartomantePayoutAccount | null>(cacheKey, null);
    if (cached && !cancelled) {
      if (cached.pixKeyType) setPixKeyType(cached.pixKeyType);
      if (cached.pixKey) setPixKey(cached.pixKey);
      if (cached.pixBeneficiaryName) setPixBeneficiaryName(cached.pixBeneficiaryName);
      if (cached.pixCity) setPixCity(cached.pixCity);
      if (cached.pixBillingCode) setPixBillingCode(cached.pixBillingCode);
      if (Array.isArray(cached.pixKeys)) setExistingPixKeys(cached.pixKeys);
      if (cached.paymentInstructions) setPaymentInstructions(cached.paymentInstructions);
    }

    (async () => {
      try {
        const snap = await getDoc(doc(db, 'cartomantePayouts', cartomante.id));
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as Record<string, unknown>;
          if (
            data.pixKeyType === 'cpf_cnpj' ||
            data.pixKeyType === 'email' ||
            data.pixKeyType === 'telefone' ||
            data.pixKeyType === 'aleatoria'
          ) {
            setPixKeyType(data.pixKeyType);
          }
          if (typeof data.pixKey === 'string') setPixKey(data.pixKey);
          if (typeof data.pixBeneficiaryName === 'string') {
            setPixBeneficiaryName(data.pixBeneficiaryName);
          }
          if (typeof data.pixCity === 'string') setPixCity(data.pixCity);
          if (typeof data.pixBillingCode === 'string') setPixBillingCode(data.pixBillingCode);
          if (Array.isArray(data.pixKeys)) {
            const parsedList: SavedPixKey[] = data.pixKeys
              .filter(
                (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
              )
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
              .slice(0, 5);
            if (parsedList.length > 0) setExistingPixKeys(parsedList);
          }
          if (typeof data.paymentInstructions === 'string') {
            setPaymentInstructions(data.paymentInstructions);
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Erro ao carregar chave PIX da cartomante:', err);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cartomante.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const cleanPixKey = pixKey.trim().slice(0, 140);
    const cleanBeneficiary = pixBeneficiaryName.trim().slice(0, 120);
    const cleanCity = pixCity.trim().slice(0, 40);
    const cleanPixBillingCode = sanitizeCustomBillingCode(pixBillingCode, 500);
    const cleanInstructions = paymentInstructions.trim().slice(0, 300);

    if (cleanPixKey.length < 3) {
      setError('Informe sua Chave PIX válida para receber os pagamentos dos clientes.');
      return;
    }
    if (cleanBeneficiary.length < 2) {
      setError('Informe o nome do titular da conta PIX.');
      return;
    }
    if (cleanPixBillingCode.length > 0 && cleanPixBillingCode.length < 10) {
      setError(
        'O Código PIX Copia e Cola deve ter pelo menos 10 caracteres (ou ficar em branco).'
      );
      return;
    }

    const primaryEntry: SavedPixKey = {
      id:
        existingPixKeys.find((k) => k.value.toLowerCase() === cleanPixKey.toLowerCase())?.id ||
        `pix_${Date.now()}`,
      type: pixKeyType,
      value: cleanPixKey,
      beneficiaryName: cleanBeneficiary,
      ...(cleanPixBillingCode.length >= 10 ? { billingCode: cleanPixBillingCode } : {}),
    };
    const mergedPixKeys: SavedPixKey[] = [
      primaryEntry,
      ...existingPixKeys.filter((k) => k.value.toLowerCase() !== cleanPixKey.toLowerCase()),
    ].slice(0, 5);

    setSaving(true);
    try {
      const payoutRef = doc(db, 'cartomantePayouts', cartomante.id);
      const guideRef = doc(db, 'cartomantes', cartomante.id);
      const liveSnap = await getDoc(payoutRef);

      if (liveSnap.exists()) {
        await updateDoc(payoutRef, {
          pixKey: cleanPixKey,
          pixKeyType,
          pixBeneficiaryName: cleanBeneficiary,
          pixKeys: mergedPixKeys,
          acceptedMethods: ['pix'],
          pixCity: cleanCity.length >= 2 ? cleanCity : deleteField(),
          pixBillingCode: cleanPixBillingCode.length >= 10 ? cleanPixBillingCode : deleteField(),
          paymentInstructions: cleanInstructions.length >= 2 ? cleanInstructions : deleteField(),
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
          pixKey: cleanPixKey,
          pixKeyType,
          pixBeneficiaryName: cleanBeneficiary,
          pixKeys: mergedPixKeys,
          acceptedMethods: ['pix'],
          visibility: 'checkout_only',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (cleanCity.length >= 2) payoutPayload.pixCity = cleanCity;
        if (cleanPixBillingCode.length >= 10) payoutPayload.pixBillingCode = cleanPixBillingCode;
        if (cleanInstructions.length >= 2) {
          payoutPayload.paymentInstructions = cleanInstructions;
        }

        await setDoc(payoutRef, payoutPayload);
      }

      if (!cartomante.hasDirectPix) {
        try {
          await updateDoc(guideRef, {
            hasDirectPix: true,
            hasCardPayout: deleteField(),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking: payout document is already saved and authoritative in checkout
        }
      }

      const savedLocal: CartomantePayoutAccount = {
        id: cartomante.id,
        cartomanteId: cartomante.id,
        ownerUid: cartomante.ownerUid || user.uid,
        pixKey: cleanPixKey,
        pixKeyType,
        pixBeneficiaryName: cleanBeneficiary,
        ...(cleanCity.length >= 2 ? { pixCity: cleanCity } : {}),
        ...(cleanPixBillingCode.length >= 10 ? { pixBillingCode: cleanPixBillingCode } : {}),
        pixKeys: mergedPixKeys,
        acceptedMethods: ['pix'],
        ...(cleanInstructions.length >= 2 ? { paymentInstructions: cleanInstructions } : {}),
        visibility: 'checkout_only',
        updatedAt: Date.now(),
      };

      writeLocalCache(`payout_${cartomante.id}`, savedLocal);
      setExistingPixKeys(mergedPixKeys);
      setSuccess(
        'Sua Chave PIX foi salva! O QR Code e o PIX Instantâneo dos clientes já apontam diretamente para sua conta.'
      );
      if (onSaved) onSaved(savedLocal);
    } catch (err) {
      console.error('Erro ao salvar chave PIX:', err);
      try {
        handleFirestoreError(err, OperationType.WRITE, `cartomantePayouts/${cartomante.id}`);
      } catch {
        // Logged via handleFirestoreError
      }
      setError('Não foi possível salvar sua Chave PIX agora. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-[#14111E]/75 p-4 backdrop-blur-sm">
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#D9D2C5] bg-[#FFFDF9] text-[#2A2438] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E8E2D5] bg-[#14111E] px-6 py-5 text-[#F7F4EE]">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D8B45A]">
              Recebimento Direto via PIX · {cartomante.name}
            </p>
            <h3 className="font-display mt-1 text-2xl font-medium text-white">
              Configurar Chave PIX Manual
            </h3>
            <p className="mt-1 text-xs text-white/70">
              Os pagamentos são feitos exclusivamente por PIX direto para a chave que você informar
              abaixo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg border border-white/15 bg-white/5 p-2 text-white/80 transition hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="overflow-y-auto px-6 py-5 space-y-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-[#6B6257]">
              <Loader2 className="h-4 w-4 animate-spin text-[#B68D40]" />
              Carregando sua chave PIX...
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-[#D9D2C5] bg-[#FAF7F2] p-4 space-y-4">
                <div className="flex items-center gap-2 border-b border-[#E8E2D5] pb-2.5">
                  <QrCode className="h-4 w-4 text-[#0E7A5F]" />
                  <h4 className="text-sm font-semibold text-[#2A2438]">
                    Chave PIX &amp; Código Copia e Cola
                  </h4>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6257]">
                      Tipo de Chave PIX
                    </label>
                    <select
                      value={pixKeyType}
                      onChange={(e) => setPixKeyType(e.target.value as PixKeyType)}
                      className="mt-1 w-full rounded-lg border border-[#D9D2C5] bg-white px-3 py-2 text-sm text-[#2A2438] focus:border-[#5D3FD3] focus:outline-none"
                    >
                      {(Object.keys(PIX_KEY_TYPE_LABELS) as PixKeyType[]).map((key) => (
                        <option key={key} value={key}>
                          {PIX_KEY_TYPE_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6257]">
                      Chave PIX Manual *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={pixKey}
                      onChange={(e) => setPixKey(e.target.value)}
                      placeholder="CPF, E-mail, Celular ou Chave Aleatória"
                      className="mt-1 w-full rounded-lg border border-[#D9D2C5] bg-white px-3 py-2 text-sm text-[#2A2438] focus:border-[#5D3FD3] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6257]">
                      Nome Completo / Titular no PIX *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={pixBeneficiaryName}
                      onChange={(e) => setPixBeneficiaryName(e.target.value)}
                      placeholder="Nome exatamente como aparece no comprovante PIX"
                      className="mt-1 w-full rounded-lg border border-[#D9D2C5] bg-white px-3 py-2 text-sm text-[#2A2438] focus:border-[#5D3FD3] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6257]">
                      Cidade no PIX (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={pixCity}
                      onChange={(e) => setPixCity(e.target.value)}
                      placeholder="Ex.: São Paulo"
                      className="mt-1 w-full rounded-lg border border-[#D9D2C5] bg-white px-3 py-2 text-sm text-[#2A2438] focus:border-[#5D3FD3] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6257]">
                    Código PIX Copia e Cola Próprio (opcional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={pixBillingCode}
                    onChange={(e) => setPixBillingCode(e.target.value)}
                    placeholder="Cole aqui seu código PIX Copia e Cola do seu aplicativo PIX (00020126...). Se deixar em branco, o QR Code será gerado automaticamente da sua chave acima."
                    className="mt-1 w-full rounded-lg border border-[#D9D2C5] bg-white px-3 py-2 text-xs font-mono text-[#2A2438] focus:border-[#5D3FD3] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6257]">
                    Instruções para o Cliente no Checkout PIX (opcional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={paymentInstructions}
                    onChange={(e) => setPaymentInstructions(e.target.value)}
                    placeholder="Ex.: Após enviar o PIX, aguarde alguns instantes enquanto confirmo o recebimento na conta."
                    className="mt-1 w-full rounded-lg border border-[#D9D2C5] bg-white px-3 py-2 text-xs text-[#2A2438] focus:border-[#5D3FD3] focus:outline-none"
                  />
                </div>
              </div>

              {/* Live preview */}
              <div className="rounded-xl border border-[#E8E2D5] bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2A2438]">
                    <QrCode className="h-3.5 w-3.5 text-[#0E7A5F]" />
                    Prévia do que o cliente vê no PIX
                  </span>
                  <span className="flex items-center gap-1 text-[11px] font-medium text-[#0E7A5F]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Somente PIX Ativo
                  </span>
                </div>
                <div className="mt-2.5 rounded-lg bg-[#FAF7F2] px-3 py-2 text-xs">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#8C8275]">
                    PIX ({PIX_KEY_TYPE_LABELS[pixKeyType]})
                  </span>
                  <span className="font-semibold text-[#2A2438] break-all">
                    {pixKey.trim() || '—'}
                  </span>
                  <span className="block text-[11px] text-[#6B6257]">
                    Titular: {pixBeneficiaryName.trim() || '—'}
                  </span>
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              {success && (
                <div className="flex items-center gap-2 rounded-lg border border-[#0E7A5F]/30 bg-[#0E7A5F]/10 px-3 py-2.5 text-xs font-semibold text-[#0E7A5F]">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>{success}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#E8E2D5] pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#D9D2C5] px-4 py-2 text-xs font-semibold text-[#534A66] hover:bg-[#FAF7F2]"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#5D3FD3] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#4A2EB8] disabled:opacity-60"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Salvando chave PIX...
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Salvar Chave PIX
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};
