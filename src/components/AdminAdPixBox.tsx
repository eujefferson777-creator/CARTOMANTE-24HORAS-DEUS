import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Loader2, QrCode, ShieldCheck } from 'lucide-react';
import {
  ADMIN_AD_FEE_MONTHLY_BRL,
  ADMIN_AD_PIX_BENEFICIARY,
  ADMIN_AD_PIX_KEY,
} from '../data/mysticData';
import { formatBRL } from '../utils/imageResize';
import { generatePixCopiaECola } from '../utils/paymentHelpers';

interface AdminAdPixBoxProps {
  txSeed?: string;
  receiptNote?: string;
  onReceiptNoteChange?: (value: string) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export const AdminAdPixBox: React.FC<AdminAdPixBoxProps> = ({
  txSeed = 'ADSMENSAL24H',
  receiptNote,
  onReceiptNoteChange,
  title = 'Pagamento Mensal do Ads de Publicação · Somente PIX',
  subtitle = 'Para ativar e manter seu perfil ativo no site todos os meses, o valor de R$ 12,99 é pago exclusivamente via PIX (sem boleto e sem cartão) na conta do Administrador. Após o pagamento, o ADM aprova e ativa sua conta.',
  compact = false,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const pixPayload = useMemo(
    () =>
      generatePixCopiaECola(txSeed, ADMIN_AD_FEE_MONTHLY_BRL, {
        pixKey: ADMIN_AD_PIX_KEY,
        merchantName: ADMIN_AD_PIX_BENEFICIARY,
        merchantCity: 'SALVADOR',
      }),
    [txSeed]
  );

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(pixPayload, {
      width: 220,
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

  const handleCopy = async (text: string, type: 'key' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'key') {
        setCopiedKey(true);
        window.setTimeout(() => setCopiedKey(false), 2400);
      } else {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2400);
      }
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className={`rounded-xl border border-[#CBE7DF] bg-[#F5FBF9] ${
        compact ? 'p-4 space-y-3' : 'p-4 sm:p-5 space-y-4'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0E7A5F]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{title}</span>
          </p>
          <p className="mt-1 text-xs text-[#5C4D73] leading-relaxed">{subtitle}</p>
        </div>
        <span className="px-2.5 py-1 rounded-lg bg-[#0E7A5F] text-white text-xs font-mono font-semibold tabular-nums whitespace-nowrap shrink-0">
          {formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)}/mês · PIX
        </span>
      </div>

      {/* Admin PIX Key Row */}
      <div className="rounded-lg bg-white border border-[#CBE7DF] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] text-[#5C4D73]">
            Conta PIX do Administrador ·{' '}
            <strong className="text-[#241738]">Celular / Telefone</strong> (Somente PIX · Sem
            boleto ou cartão)
          </p>
          <p className="text-sm font-mono font-bold text-[#0E7A5F] tracking-wide">
            {ADMIN_AD_PIX_KEY}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy(ADMIN_AD_PIX_KEY, 'key')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7A5F] text-white text-xs font-medium hover:bg-[#0A614B] whitespace-nowrap"
        >
          {copiedKey ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>Chave Copiada</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copiar Chave 71992323275</span>
            </>
          )}
        </button>
      </div>

      {/* QR Code + Copia e Cola */}
      <div className="flex flex-col sm:flex-row items-center gap-4">
        <div className="p-2 bg-white rounded-xl border border-[#D8CCE8] shrink-0 flex items-center justify-center w-28 h-28">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="QR Code PIX R$ 12,99 para ativação do perfil"
              className="w-full h-full object-contain"
            />
          ) : (
            <Loader2 className="w-5 h-5 animate-spin text-[#0E7A5F]" />
          )}
        </div>

        <div className="flex-1 w-full min-w-0 space-y-2">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1C7C74] uppercase tracking-wider">
            <QrCode className="w-3.5 h-3.5 shrink-0" />
            <span>PIX Copia e Cola ({formatBRL(ADMIN_AD_FEE_MONTHLY_BRL)})</span>
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={pixPayload}
              aria-label="Código PIX Copia e Cola da taxa mensal de publicação"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-[11px] font-mono text-[#241738] truncate"
            />
            <button
              type="button"
              onClick={() => void handleCopy(pixPayload, 'code')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C7C74] text-white text-xs font-medium hover:bg-[#16655E] whitespace-nowrap shrink-0"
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

      {onReceiptNoteChange && (
        <div>
          <label className="block text-xs font-medium text-[#241738] mb-1">
            Comprovante / ID ou horário do PIX enviado (opcional — agiliza aprovação do ADM)
          </label>
          <input
            type="text"
            maxLength={200}
            value={receiptNote || ''}
            onChange={(e) => onReceiptNoteChange(e.target.value)}
            placeholder="Ex.: PIX de R$ 12,99 enviado hoje às 14h20 · ID E123456..."
            className="w-full px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#0E7A5F]/30"
          />
        </div>
      )}
    </div>
  );
};
