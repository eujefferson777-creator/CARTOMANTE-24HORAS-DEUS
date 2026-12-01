import { Timestamp } from 'firebase/firestore';

export type ZodiacSign =
  | 'Áries'
  | 'Touro'
  | 'Gêmeos'
  | 'Câncer'
  | 'Leão'
  | 'Virgem'
  | 'Libra'
  | 'Escorpião'
  | 'Sagitário'
  | 'Capricórnio'
  | 'Aquário'
  | 'Peixes';

export type ZodiacElement = 'Fogo' | 'Terra' | 'Ar' | 'Água';

export const SIGN_ELEMENTS: Record<ZodiacSign, ZodiacElement> = {
  Áries: 'Fogo',
  Leão: 'Fogo',
  Sagitário: 'Fogo',
  Touro: 'Terra',
  Virgem: 'Terra',
  Capricórnio: 'Terra',
  Gêmeos: 'Ar',
  Libra: 'Ar',
  Aquário: 'Ar',
  Câncer: 'Água',
  Escorpião: 'Água',
  Peixes: 'Água',
};

export const ZODIAC_SIGNS = Object.keys(SIGN_ELEMENTS) as ZodiacSign[];

export type CartomanteSpecialty =
  | 'Tarot'
  | 'Baralho Cigano'
  | 'Astrologia'
  | 'Vidência'
  | 'Numerologia'
  | 'Runas & Aura';

export const CARTOMANTE_SPECIALTIES: CartomanteSpecialty[] = [
  'Tarot',
  'Baralho Cigano',
  'Astrologia',
  'Vidência',
  'Numerologia',
  'Runas & Aura',
];

export type ConsultationChannel = 'chat' | 'audio' | 'video' | 'email' | 'whatsapp';

export type ConsultationPackageType =
  | 'por_minuto'
  | 'pacote_15'
  | 'pacote_30'
  | 'pacote_60'
  | '1_pergunta'
  | '3_perguntas'
  | 'jogo_completo'
  | 'email_resposta';

export type PaymentMethod = 'pix';
export type LegacyPaymentMethod = 'pix' | 'credito' | 'boleto' | 'carteira';
export type PaymentStatus = 'pago' | 'aguardando_pagamento' | 'cancelado';
export type PixKeyType = 'cpf_cnpj' | 'email' | 'telefone' | 'aleatoria';

export interface SavedPixKey {
  id: string;
  type: PixKeyType;
  value: string;
  beneficiaryName?: string;
  billingCode?: string;
}

export interface CartomantePayoutAccount {
  id: string;
  cartomanteId: string;
  ownerUid: string;
  pixKey: string;
  pixKeyType: PixKeyType;
  pixBeneficiaryName: string;
  pixCity?: string;
  pixBillingCode?: string;
  pixKeys?: SavedPixKey[];
  acceptedMethods?: PaymentMethod[];
  paymentInstructions?: string;
  visibility?: 'checkout_only';
  createdAt?: Timestamp | number | null;
  updatedAt?: Timestamp | number | null;
}

export type AdFeeStatus = 'pendente' | 'aguardando_aprovacao' | 'ativo' | 'vencido';

export const ADMIN_AD_FEE_MONTHLY_BRL = 12.99;
export const ADMIN_AD_PIX_KEY = '71992323275';
export const ADMIN_AD_PIX_KEY_TYPE: PixKeyType = 'telefone';
export const ADMIN_AD_PIX_BENEFICIARY = 'Cartomantes 24h Admin';
export const ADMIN_AD_FEE_DURATION_DAYS = 30;

export interface CartomanteProfile {
  id: string;
  ownerUid: string;
  name: string;
  title: string;
  specialty: CartomanteSpecialty;
  experience: string;
  availability: string;
  description: string;
  modalities: string[];
  whatsappLink: string;
  pricePerMinuteBRL: number;
  emailConsultationPriceBRL: number;
  singleQuestionPrice: number;
  threeQuestionsPrice: number;
  fullReadingPrice: number;
  supportsChat: boolean;
  supportsAudio: boolean;
  supportsVideo: boolean;
  supportsEmail?: boolean;
  statusBadge?: 'online' | 'em_consulta' | 'indisponivel';
  totalConsultations?: number;
  canPublishCommunity: boolean;
  hasDirectPix?: boolean;
  adFeeMonthlyBRL?: number;
  adFeeStatus?: AdFeeStatus;
  adFeePaidUntil?: Timestamp | number | null;
  adFeeLastReportedAt?: Timestamp | number | null;
  adFeeLastApprovedAt?: Timestamp | number | null;
  adFeePaymentNote?: string;
  photoURL?: string;
  initials: string;
  auraHue: string;
}

export interface SitePricingSettings {
  singleQuestionPrice: number;
  threeQuestionsPrice: number;
}

export interface SiteGalleryImage {
  id: string;
  url: string;
  caption?: string;
}

export interface SiteBrandingSettings {
  heroImageUrl?: string;
  brandPhotoUrl?: string;
  radioImageUrl?: string;
  communityImageUrl?: string;
  howItWorksImageUrl?: string;
  soulmateImageUrl?: string;
  galleryImages?: SiteGalleryImage[];
}

export function isValidBrandingImageUrl(url: string): boolean {
  const clean = url.trim();
  return /^(https:\/\/.*|data:image\/.*|\/src\/assets\/images\/[a-zA-Z0-9_.-]+)$/.test(clean);
}

export function buildBrandingFirestorePayload(
  branding: SiteBrandingSettings,
  updatedByEmail: string
): Record<string, unknown> | null {
  const cleanBrand = branding.brandPhotoUrl?.trim() || '';
  const cleanHero = branding.heroImageUrl?.trim() || '';
  const cleanRadio = branding.radioImageUrl?.trim() || '';
  const cleanCommunity = branding.communityImageUrl?.trim() || '';
  const cleanHowItWorks = branding.howItWorksImageUrl?.trim() || '';
  const cleanSoulmate = branding.soulmateImageUrl?.trim() || '';
  const cleanGallery = (branding.galleryImages || [])
    .filter((item) => item && item.url && isValidBrandingImageUrl(item.url))
    .slice(0, 12)
    .map((item, idx) => ({
      id: (item.id || `gal_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || `gal_${idx + 1}`,
      url: item.url.trim().slice(0, 350000),
      ...(item.caption?.trim() ? { caption: item.caption.trim().slice(0, 140) } : {}),
    }));

  if (
    !cleanBrand &&
    !cleanHero &&
    !cleanRadio &&
    !cleanCommunity &&
    !cleanHowItWorks &&
    !cleanSoulmate &&
    cleanGallery.length === 0
  ) {
    return null;
  }

  return {
    ...(cleanBrand ? { brandPhotoUrl: cleanBrand.slice(0, 150000) } : {}),
    ...(cleanHero ? { heroImageUrl: cleanHero.slice(0, 750000) } : {}),
    ...(cleanRadio ? { radioImageUrl: cleanRadio.slice(0, 750000) } : {}),
    ...(cleanCommunity ? { communityImageUrl: cleanCommunity.slice(0, 750000) } : {}),
    ...(cleanHowItWorks ? { howItWorksImageUrl: cleanHowItWorks.slice(0, 750000) } : {}),
    ...(cleanSoulmate ? { soulmateImageUrl: cleanSoulmate.slice(0, 750000) } : {}),
    ...(cleanGallery.length > 0 ? { galleryImages: cleanGallery } : {}),
    visibility: 'public',
    updatedByEmail: updatedByEmail.slice(0, 256),
  };
}

export interface SiteAdSenseSettings {
  enabled: boolean;
  clientId: string;
  displaySlot: string;
  inArticleSlot: string;
  inFeedSlot: string;
  multiplexSlot: string;
  showHouseFallback: boolean;
}

export const DEFAULT_ADSENSE_SETTINGS: SiteAdSenseSettings = {
  enabled: true,
  clientId: 'ca-pub-5627860084226194',
  displaySlot: '9136233269',
  inArticleSlot: '9136233269',
  inFeedSlot: '1079768945',
  multiplexSlot: '2233194823',
  showHouseFallback: true,
};

export interface ConsultationRecord {
  id: string;
  uid: string;
  userEmail: string;
  replyEmail?: string;
  userName: string;
  cartomanteId: string;
  cartomanteOwnerUid: string;
  cartomanteName: string;
  modality: string;
  packageType: ConsultationPackageType;
  priceBRL: number;
  minutesIncluded?: number;
  paymentMethod?: LegacyPaymentMethod;
  paymentStatus?: PaymentStatus;
  paymentOrderId?: string;
  approvedAt?: Timestamp | null;
  sessionStartedAt?: Timestamp | null;
  sessionEndedAt?: Timestamp | null;
  channel: ConsultationChannel;
  topic: string;
  status: 'solicitada' | 'em_atendimento' | 'concluida';
  lastMessageText?: string;
  lastMessageSenderUid?: string;
  lastMessageSenderName?: string;
  lastMessageAt?: Timestamp | null;
  clientLastReadAt?: Timestamp | null;
  cartomanteLastReadAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface PaymentOrder {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  kind: 'pacote_minutos' | 'consulta_direta';
  paymentMethod: LegacyPaymentMethod;
  amountBRL: number;
  minutesGranted: number;
  installments: number;
  pixCode?: string;
  status: PaymentStatus;
  consultationId?: string;
  cartomanteId?: string;
  cartomanteOwnerUid?: string;
  cartomanteName?: string;
  recipientPixKey?: string;
  recipientPixKeyType?: PixKeyType;
  recipientName?: string;
  description: string;
  createdAt?: Timestamp | number | null;
  updatedAt?: Timestamp | number | null;
}

export interface AstroMinutePack {
  id: 'pacote_15' | 'pacote_30' | 'pacote_60';
  label: string;
  minutes: number;
  bonusMinutes: number;
  priceBRL: number;
  badge?: string;
}

export const ASTRO_MINUTE_PACKS: AstroMinutePack[] = [
  {
    id: 'pacote_15',
    label: 'Pacote 15 Minutos',
    minutes: 15,
    bonusMinutes: 2,
    priceBRL: 59,
    badge: 'Iniciante',
  },
  {
    id: 'pacote_30',
    label: 'Pacote 30 Minutos',
    minutes: 30,
    bonusMinutes: 5,
    priceBRL: 109,
    badge: 'Mais Popular',
  },
  {
    id: 'pacote_60',
    label: 'Pacote 60 Minutos',
    minutes: 60,
    bonusMinutes: 12,
    priceBRL: 189,
    badge: 'Melhor Valor',
  },
];

export interface CartomanteFeedbackRecord {
  id: string;
  uid: string;
  authorName: string;
  authorPhoto?: string;
  authorSign?: ZodiacSign;
  cartomanteId: string;
  cartomanteName: string;
  consultationId?: string;
  channel: ConsultationChannel;
  rating: number;
  comment: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const STANDARD_PRICE_1_QUESTION = 7;
export const STANDARD_PRICE_3_QUESTIONS = 30;
export const DEFAULT_PRICE_PER_MINUTE = 4.9;
export const DEFAULT_EMAIL_CONSULTATION_PRICE = 29.9;

export const DEFAULT_BRAND_LOGO_IMAGE = '/brand-logo.png';
export const HERO_SANCTUARY_IMAGE = '/hero-logo-cover.png';
export const RADIO_SANCTUARY_IMAGE = '/src/assets/images/hero_mystic_sanctuary_1795381603701.jpg';
export const HOW_IT_WORKS_SANCTUARY_IMAGE =
  '/src/assets/images/sanctuary_altar_consultations_1796068375877.jpg';
export const COMMUNITY_SANCTUARY_IMAGE =
  '/src/assets/images/sanctuary_community_circle_1796068375943.jpg';
export const SOULMATE_SANCTUARY_IMAGE =
  '/src/assets/images/sanctuary_soulmate_stars_1796068376419.jpg';

export const DEFAULT_SITE_GALLERY_IMAGES: SiteGalleryImage[] = [
  {
    id: 'gal_preset_altar',
    url: '/src/assets/images/sanctuary_altar_consultations_1796068375877.jpg',
    caption: 'Mesa de Tarot & Pêndulo · Consultas ao Vivo 24h',
  },
  {
    id: 'gal_preset_cigano',
    url: '/src/assets/images/sanctuary_cigano_table_1796068376909.jpg',
    caption: 'Baralho Cigano Dourado & Pétalas · Caminhos no Amor',
  },
  {
    id: 'gal_preset_runas',
    url: '/src/assets/images/sanctuary_runes_crystals_1796068377952.jpg',
    caption: 'Runas Esculpidas, Selenita & Pedra da Lua',
  },
  {
    id: 'gal_preset_incense',
    url: '/src/assets/images/sanctuary_crystals_incense_1796068378281.jpg',
    caption: 'Taça Tibetana, Palo Santo & Cristais do Santuário',
  },
  {
    id: 'gal_preset_community',
    url: '/src/assets/images/sanctuary_community_circle_1796068375943.jpg',
    caption: 'Círculo de Acolhimento & Comunidade Espiritual',
  },
  {
    id: 'gal_preset_soulmate',
    url: '/src/assets/images/sanctuary_soulmate_stars_1796068376419.jpg',
    caption: 'Constelações Gêmeas & Quartzo Rosa · Afinidade Astral',
  },
];

export const SITE_PRESET_IMAGES: { id: string; label: string; url: string }[] = [
  {
    id: 'preset_altar_consult',
    label: 'Altar de Tarot & Velas',
    url: '/src/assets/images/sanctuary_altar_consultations_1796068375877.jpg',
  },
  {
    id: 'preset_cigano',
    label: 'Mesa Baralho Cigano',
    url: '/src/assets/images/sanctuary_cigano_table_1796068376909.jpg',
  },
  {
    id: 'preset_runes',
    label: 'Runas & Cristais',
    url: '/src/assets/images/sanctuary_runes_crystals_1796068377952.jpg',
  },
  {
    id: 'preset_crystals',
    label: 'Taça & Palo Santo',
    url: '/src/assets/images/sanctuary_crystals_incense_1796068378281.jpg',
  },
  {
    id: 'preset_community',
    label: 'Círculo Espiritual',
    url: '/src/assets/images/sanctuary_community_circle_1796068375943.jpg',
  },
  {
    id: 'preset_soulmate',
    label: 'Céu Alma Gêmea',
    url: '/src/assets/images/sanctuary_soulmate_stars_1796068376419.jpg',
  },
  {
    id: 'preset_hero_mystic',
    label: 'Santuário Místico Clássico',
    url: '/src/assets/images/hero_mystic_sanctuary_1795381603701.jpg',
  },
  {
    id: 'preset_radio_wicca',
    label: 'Santuário Rádio Sagrada',
    url: '/src/assets/images/wicca_radio_sanctuary_1795727957461.jpg',
  },
  {
    id: 'preset_fb_lives',
    label: 'Mesa Lives Facebook',
    url: '/src/assets/images/facebook_lives_cartomante_1796066538357.jpg',
  },
];

export interface LunarPhaseInfo {
  name: string;
  energy: string;
  ritualFocus: string;
}

export function getCurrentMoonPhase(date: Date = new Date()): LunarPhaseInfo {
  // Known new moon reference: 2000-01-06 18:14 UTC
  const synodicMonth = 29.53058867;
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14, 0);
  const diffDays = (date.getTime() - knownNewMoon) / 86400000;
  const phase = ((diffDays % synodicMonth) + synodicMonth) % synodicMonth;
  const ratio = phase / synodicMonth;

  if (ratio < 0.0625 || ratio >= 0.9375) {
    return {
      name: 'Lua Nova',
      energy: 'Semente & Intenção',
      ritualFocus: 'Plantio de intenções, leituras de abertura e silêncio sagrado',
    };
  }
  if (ratio < 0.4375) {
    return {
      name: 'Lua Crescente',
      energy: 'Expansão & Força',
      ritualFocus: 'Prosperidade, oráculos de direcionamento e caminhos em movimento',
    };
  }
  if (ratio < 0.5625) {
    return {
      name: 'Lua Cheia',
      energy: 'Plenitude & Clarividência',
      ritualFocus: 'Energização de cristais, meditação luminosa e intuição ampliada',
    };
  }
  return {
    name: 'Lua Minguante',
    energy: 'Limpeza & Proteção',
    ritualFocus: 'Limpeza energética suave, preces de proteção e renovação espiritual',
  };
}

export interface OracleSeasonInfo {
  name: string;
  seasonLabel: string;
  elementFocus: string;
}

export function getCurrentOracleSeason(date: Date = new Date()): OracleSeasonInfo {
  // Estações simbólicas no Hemisfério Sul (Brasil) para Magia & Oráculo
  const month = date.getMonth() + 1;

  if (month === 12 || month <= 2) {
    return {
      name: 'Ciclo Solar de Verão',
      seasonLabel: 'Luz & Vitalidade',
      elementFocus: 'Clareza nos caminhos, vitalidade espiritual e gratidão',
    };
  }
  if (month >= 3 && month <= 5) {
    return {
      name: 'Ciclo de Outono',
      seasonLabel: 'Equilíbrio & Colheita',
      elementFocus: 'Harmonia interior, discernimento oracular e serenidade',
    };
  }
  if (month >= 6 && month <= 8) {
    return {
      name: 'Ciclo de Inverno',
      seasonLabel: 'Intuição & Profundidade',
      elementFocus: 'Oráculos profundos, introspecção e acolhimento espiritual',
    };
  }
  return {
    name: 'Ciclo de Primavera',
    seasonLabel: 'Renovação & Florescer',
    elementFocus: 'Novos começos, amor, criatividade e abertura de caminhos',
  };
}

export const INTERFAITH_SANCTUARY_PATHS: { name: string; focus: string }[] = [
  { name: 'Magia & Oráculo', focus: 'Tarot, Baralho Cigano, Runas, Cristais & Velas' },
  { name: 'Umbanda & Candomblé', focus: 'Orixás, Guias de Luz, Curimba & Axé' },
  { name: 'Espiritismo & Cristianismo', focus: 'Evangelho, Caridade, Salmos & Orações' },
  { name: 'Mantras, Judaísmo, Sufismo & Xamanismo', focus: 'Compaixão, Cabala, Paz & Mãe Terra' },
];

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function matchesCartomanteQuery(guide: CartomanteProfile, rawQuery: string): boolean {
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (!normalizedQuery) return true;

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  const searchableFields = normalizeSearchText(
    [guide.name, guide.specialty, guide.title, ...guide.modalities].join(' ')
  );

  return terms.every((term) => searchableFields.includes(term));
}

export function getAdTimestampMillis(
  value?: Timestamp | number | { seconds?: number; nanoseconds?: number } | null
): number | null {
  if (!value) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'object') {
    if (typeof (value as Timestamp).toMillis === 'function') {
      return (value as Timestamp).toMillis();
    }
    if (typeof value.seconds === 'number' && Number.isFinite(value.seconds)) {
      return value.seconds * 1000;
    }
  }
  return null;
}

export interface CartomanteAdFeeInfo {
  effectiveStatus: AdFeeStatus | 'legado';
  isActiveOnSite: boolean;
  needsMonthlyReminder: boolean;
  daysRemaining: number | null;
  paidUntilMs: number | null;
  paidUntilLabel: string | null;
}

export function getCartomanteAdFeeInfo(
  guide: Pick<CartomanteProfile, 'adFeeStatus' | 'adFeePaidUntil'> | null | undefined,
  nowMs: number = Date.now()
): CartomanteAdFeeInfo {
  if (!guide) {
    return {
      effectiveStatus: 'pendente',
      isActiveOnSite: false,
      needsMonthlyReminder: true,
      daysRemaining: null,
      paidUntilMs: null,
      paidUntilLabel: null,
    };
  }

  const paidUntilMs = getAdTimestampMillis(guide.adFeePaidUntil);
  const paidUntilLabel = paidUntilMs
    ? new Date(paidUntilMs).toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : null;

  const daysRemaining = paidUntilMs !== null ? Math.ceil((paidUntilMs - nowMs) / 86400000) : null;

  if (!guide.adFeeStatus && paidUntilMs === null) {
    return {
      effectiveStatus: 'legado',
      isActiveOnSite: true,
      needsMonthlyReminder: true,
      daysRemaining: null,
      paidUntilMs: null,
      paidUntilLabel: null,
    };
  }

  if (guide.adFeeStatus === 'ativo') {
    if (paidUntilMs !== null && paidUntilMs <= nowMs) {
      return {
        effectiveStatus: 'vencido',
        isActiveOnSite: false,
        needsMonthlyReminder: true,
        daysRemaining: 0,
        paidUntilMs,
        paidUntilLabel,
      };
    }
    return {
      effectiveStatus: 'ativo',
      isActiveOnSite: true,
      needsMonthlyReminder: daysRemaining === null || daysRemaining <= 7,
      daysRemaining,
      paidUntilMs,
      paidUntilLabel,
    };
  }

  if (guide.adFeeStatus === 'aguardando_aprovacao') {
    return {
      effectiveStatus: 'aguardando_aprovacao',
      isActiveOnSite: false,
      needsMonthlyReminder: true,
      daysRemaining,
      paidUntilMs,
      paidUntilLabel,
    };
  }

  if (guide.adFeeStatus === 'vencido') {
    return {
      effectiveStatus: 'vencido',
      isActiveOnSite: false,
      needsMonthlyReminder: true,
      daysRemaining: 0,
      paidUntilMs,
      paidUntilLabel,
    };
  }

  return {
    effectiveStatus: 'pendente',
    isActiveOnSite: false,
    needsMonthlyReminder: true,
    daysRemaining,
    paidUntilMs,
    paidUntilLabel,
  };
}

export function isCartomanteAdActive(
  guide: Pick<CartomanteProfile, 'adFeeStatus' | 'adFeePaidUntil'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return getCartomanteAdFeeInfo(guide, nowMs).isActiveOnSite;
}

