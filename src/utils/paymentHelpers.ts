import {
  LegacyPaymentMethod,
  PaymentStatus,
  PixKeyType,
} from '../data/mysticData';

export function isValidEmailAddress(raw: string): boolean {
  const clean = raw.trim();
  return clean.length >= 5 && clean.length <= 256 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function emvField(id: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${id}${len}${value}`;
}

function sanitizeEmvAscii(raw: string, fallback: string, maxLen: number): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 .\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, maxLen);
  return cleaned || fallback;
}

export function sanitizePixKeyForEmv(rawKey: string): string {
  return rawKey.trim().replace(/\s+/g, '').slice(0, 77);
}

export function sanitizeCustomBillingCode(raw: string, maxLen = 500): string {
  return raw.replace(/[\r\n]+/g, '').trim().slice(0, maxLen);
}

export function generatePixCopiaECola(
  orderId: string,
  amountBRL: number,
  options?: { pixKey?: string; merchantName?: string; merchantCity?: string; customBillingCode?: string }
): string {
  const customCode = options?.customBillingCode
    ? sanitizeCustomBillingCode(options.customBillingCode, 500)
    : '';
  if (customCode.length >= 10) {
    return customCode;
  }

  const cleanTxId = orderId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 22) || 'CARTOMANTE24H';
  const amountStr = Math.max(1, amountBRL).toFixed(2);
  const resolvedPixKey =
    options?.pixKey && sanitizePixKeyForEmv(options.pixKey).length >= 5
      ? sanitizePixKeyForEmv(options.pixKey)
      : 'pagamentos@cartomante24h.com';
  const resolvedMerchant = sanitizeEmvAscii(
    options?.merchantName || 'CARTOMANTES 24H',
    'CARTOMANTES 24H',
    25
  );
  const resolvedCity = sanitizeEmvAscii(
    options?.merchantCity || 'SAO PAULO',
    'SAO PAULO',
    15
  );
  const merchantDesc = options?.pixKey
    ? `Consulta ${resolvedMerchant}`.slice(0, 36)
    : 'Cartomantes 24h Portal';

  const merchantAccount =
    emvField('00', 'br.gov.bcb.pix') +
    emvField('01', resolvedPixKey) +
    emvField('02', merchantDesc);

  const basePayload =
    emvField('00', '01') +
    emvField('01', '12') +
    emvField('26', merchantAccount) +
    emvField('52', '0000') +
    emvField('53', '986') +
    emvField('54', amountStr) +
    emvField('58', 'BR') +
    emvField('59', resolvedMerchant) +
    emvField('60', resolvedCity) +
    emvField('62', emvField('05', cleanTxId)) +
    '6304';

  return basePayload + crc16Ccitt(basePayload);
}

export const PAYMENT_METHOD_LABELS: Record<LegacyPaymentMethod, string> = {
  pix: 'PIX Instantâneo',
  credito: 'Cartão (legado)',
  boleto: 'Boleto (legado)',
  carteira: 'Saldo (legado)',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pago: 'PIX Confirmado',
  aguardando_pagamento: 'Aguardando Confirmação PIX',
  cancelado: 'Cancelado / Não recebido',
};

export const PIX_KEY_TYPE_LABELS: Record<PixKeyType, string> = {
  cpf_cnpj: 'CPF / CNPJ',
  email: 'E-mail',
  telefone: 'Celular',
  aleatoria: 'Chave Aleatória',
};
