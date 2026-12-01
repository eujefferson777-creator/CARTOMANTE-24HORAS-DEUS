import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  Camera,
  Check,
  Image as ImageIcon,
  Images,
  Link2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../firebase';
import {
  buildBrandingFirestorePayload,
  COMMUNITY_SANCTUARY_IMAGE,
  DEFAULT_BRAND_LOGO_IMAGE,
  DEFAULT_SITE_GALLERY_IMAGES,
  HERO_SANCTUARY_IMAGE,
  HOW_IT_WORKS_SANCTUARY_IMAGE,
  isValidBrandingImageUrl,
  RADIO_SANCTUARY_IMAGE,
  SITE_PRESET_IMAGES,
  SiteBrandingSettings,
  SiteGalleryImage,
  SOULMATE_SANCTUARY_IMAGE,
} from '../data/mysticData';
import { uploadImageToFirebase } from '../utils/firebaseUpload';
import { SafeImage } from './SafeImage';

interface SiteBrandingModalProps {
  user: User;
  isAdmin?: boolean;
  branding: SiteBrandingSettings;
  onClose: () => void;
}

type BrandingSlotKey =
  | 'brandPhotoUrl'
  | 'heroImageUrl'
  | 'radioImageUrl'
  | 'howItWorksImageUrl'
  | 'communityImageUrl'
  | 'soulmateImageUrl';

const SLOT_CONFIG: {
  key: BrandingSlotKey;
  title: string;
  subtitle: string;
  defaultImage: string;
  square?: boolean;
  maxBytesLength: number;
}[] = [
  {
    key: 'brandPhotoUrl',
    title: 'Logo / Foto de Perfil do Site',
    subtitle: 'Exibida no topo ao lado de Cartomantes 24h e no rodapé.',
    defaultImage: DEFAULT_BRAND_LOGO_IMAGE,
    square: true,
    maxBytesLength: 150000,
  },
  {
    key: 'heroImageUrl',
    title: 'Capa Principal do Santuário (Hero)',
    subtitle: 'Imagem de destaque na abertura do portal.',
    defaultImage: HERO_SANCTUARY_IMAGE,
    maxBytesLength: 750000,
  },
  {
    key: 'radioImageUrl',
    title: 'Imagem da Rádio Sagrada 24h',
    subtitle: 'Arte exibida junto ao sintonizador na aba Rádio Sagrada.',
    defaultImage: RADIO_SANCTUARY_IMAGE,
    maxBytesLength: 750000,
  },
  {
    key: 'howItWorksImageUrl',
    title: 'Altar da Seção Como Funciona',
    subtitle: 'Fotografia ilustrativa do ritual de consulta na página inicial.',
    defaultImage: HOW_IT_WORKS_SANCTUARY_IMAGE,
    maxBytesLength: 750000,
  },
  {
    key: 'communityImageUrl',
    title: 'Banner da Comunidade Espiritual',
    subtitle: 'Imagem de abertura na aba Comunidade Espiritual.',
    defaultImage: COMMUNITY_SANCTUARY_IMAGE,
    maxBytesLength: 750000,
  },
  {
    key: 'soulmateImageUrl',
    title: 'Banner do Espaço Alma Gêmea',
    subtitle: 'Arte celestial de destaque na aba Alma Gêmea & Match.',
    defaultImage: SOULMATE_SANCTUARY_IMAGE,
    maxBytesLength: 750000,
  },
];

export const SiteBrandingModal: React.FC<SiteBrandingModalProps> = ({
  user,
  isAdmin: isAdminProp,
  branding,
  onClose,
}) => {
  const isAdmin = Boolean(isAdminProp ?? (user.email === ADMIN_EMAIL && user.emailVerified));

  const [slots, setSlots] = useState<Record<BrandingSlotKey, string>>({
    brandPhotoUrl: branding.brandPhotoUrl || '',
    heroImageUrl: branding.heroImageUrl || '',
    radioImageUrl: branding.radioImageUrl || '',
    howItWorksImageUrl: branding.howItWorksImageUrl || '',
    communityImageUrl: branding.communityImageUrl || '',
    soulmateImageUrl: branding.soulmateImageUrl || '',
  });

  const [galleryImages, setGalleryImages] = useState<SiteGalleryImage[]>(
    branding.galleryImages && branding.galleryImages.length > 0
      ? branding.galleryImages
      : DEFAULT_SITE_GALLERY_IMAGES
  );

  const [activeTab, setActiveTab] = useState<'secoes' | 'galeria'>('secoes');
  const [urlInputs, setUrlInputs] = useState<Partial<Record<BrandingSlotKey, string>>>({});
  const [openUrlSlot, setOpenUrlSlot] = useState<BrandingSlotKey | null>(null);
  const [openPresetSlot, setOpenPresetSlot] = useState<BrandingSlotKey | null>(null);

  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [galleryCaptionInput, setGalleryCaptionInput] = useState('');
  const [showGalleryUrlBox, setShowGalleryUrlBox] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isAdmin) return null;

  const handleUploadSlotImage = async (
    slotKey: BrandingSlotKey,
    squareCrop: boolean,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    setErrorMsg(null);
    setUploadNotice(null);
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessing(true);
    setUploadProgress(0);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'site-branding',
        ownerId: user.uid,
        squareCrop,
        maxDimension: squareCrop ? 420 : 1280,
        quality: 0.84,
        onProgress: setUploadProgress,
      });
      setSlots((prev) => ({ ...prev, [slotKey]: result.url }));
      if (result.notice) setUploadNotice(result.notice);
      setOpenUrlSlot(null);
      setOpenPresetSlot(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar imagem selecionada.');
    } finally {
      setProcessing(false);
      e.target.value = '';
    }
  };

  const handleApplySlotUrl = (slotKey: BrandingSlotKey, maxBytesLength: number) => {
    setErrorMsg(null);
    const raw = (urlInputs[slotKey] || '').trim();
    if (!raw.startsWith('https://')) {
      setErrorMsg('Informe um link seguro começando com https://');
      return;
    }
    if (raw.length > maxBytesLength) {
      setErrorMsg('Link muito longo para esta imagem do site.');
      return;
    }
    setSlots((prev) => ({ ...prev, [slotKey]: raw }));
    setUrlInputs((prev) => ({ ...prev, [slotKey]: '' }));
    setOpenUrlSlot(null);
  };

  const handleUploadGalleryFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setUploadNotice(null);
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    const remainingSlots = 12 - galleryImages.length;
    if (remainingSlots <= 0) {
      setErrorMsg('A galeria comporta até 12 imagens simultâneas. Remova uma antes de enviar outra.');
      e.target.value = '';
      return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    setProcessing(true);
    setUploadProgress(0);

    try {
      const uploadedItems: SiteGalleryImage[] = [];
      let anyInlineNotice: string | undefined;

      for (let i = 0; i < filesToProcess.length; i++) {
        const file = filesToProcess[i];
        const result = await uploadImageToFirebase({
          file,
          folder: 'site-branding',
          ownerId: user.uid,
          squareCrop: false,
          maxDimension: 920,
          quality: 0.76,
          onProgress: (pct) => {
            const overall = Math.round(((i + pct / 100) / filesToProcess.length) * 100);
            setUploadProgress(overall);
          },
        });
        if (result.notice) anyInlineNotice = result.notice;
        const rawCaption = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        uploadedItems.push({
          id: `gal_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          url: result.url.slice(0, 350000),
          caption: rawCaption ? rawCaption.slice(0, 100) : 'Arte do Santuário',
        });
      }

      setGalleryImages((prev) => [...uploadedItems, ...prev].slice(0, 12));
      if (anyInlineNotice) setUploadNotice(anyInlineNotice);
      if (files.length > remainingSlots) {
        setUploadNotice(
          `Adicionadas ${filesToProcess.length} imagem(ns). O limite máximo da galeria é de 12 fotos.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível enviar uma ou mais imagens da galeria.'
      );
    } finally {
      setProcessing(false);
      e.target.value = '';
    }
  };

  const handleAddGalleryByUrl = () => {
    setErrorMsg(null);
    if (galleryImages.length >= 12) {
      setErrorMsg('Limite máximo de 12 fotos na galeria atingido.');
      return;
    }
    const cleanUrl = galleryUrlInput.trim();
    if (!cleanUrl.startsWith('https://')) {
      setErrorMsg('Informe um link seguro começando com https://');
      return;
    }
    if (cleanUrl.length > 350000) {
      setErrorMsg('Link muito longo para a galeria.');
      return;
    }
    const newItem: SiteGalleryImage = {
      id: `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      url: cleanUrl,
      caption: galleryCaptionInput.trim().slice(0, 140) || 'Santuário Cartomantes 24h',
    };
    setGalleryImages((prev) => [newItem, ...prev].slice(0, 12));
    setGalleryUrlInput('');
    setGalleryCaptionInput('');
    setShowGalleryUrlBox(false);
  };

  const handleAddGalleryPreset = (preset: { id: string; label: string; url: string }) => {
    setErrorMsg(null);
    if (galleryImages.length >= 12) {
      setErrorMsg('Limite máximo de 12 fotos na galeria atingido.');
      return;
    }
    if (galleryImages.some((g) => g.url === preset.url)) {
      setUploadNotice(`"${preset.label}" já está na galeria.`);
      return;
    }
    setGalleryImages((prev) => [
      {
        id: `gal_${Date.now()}_${preset.id}`,
        url: preset.url,
        caption: preset.label,
      },
      ...prev,
    ]);
  };

  const handleUpdateCaption = (id: string, caption: string) => {
    setGalleryImages((prev) =>
      prev.map((item) => (item.id === id ? { ...item, caption: caption.slice(0, 140) } : item))
    );
  };

  const handleRemoveGalleryItem = (id: string) => {
    setGalleryImages((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    for (const cfg of SLOT_CONFIG) {
      const val = slots[cfg.key].trim();
      if (val && !isValidBrandingImageUrl(val)) {
        setErrorMsg(`A imagem de "${cfg.title}" precisa ser válida ou um link https://.`);
        return;
      }
    }

    const nextBranding: SiteBrandingSettings = {
      brandPhotoUrl: slots.brandPhotoUrl.trim() || undefined,
      heroImageUrl: slots.heroImageUrl.trim() || undefined,
      radioImageUrl: slots.radioImageUrl.trim() || undefined,
      howItWorksImageUrl: slots.howItWorksImageUrl.trim() || undefined,
      communityImageUrl: slots.communityImageUrl.trim() || undefined,
      soulmateImageUrl: slots.soulmateImageUrl.trim() || undefined,
      galleryImages: galleryImages.slice(0, 12),
    };

    const payload = buildBrandingFirestorePayload(nextBranding, user.email || ADMIN_EMAIL);

    // Ensure combined document fits cleanly under Firestore's 1MB limit
    if (payload) {
      const approxBytes = JSON.stringify(payload).length;
      if (approxBytes > 900_000) {
        setErrorMsg(
          'O conjunto total de imagens locais excedeu o limite de 900 KB do documento. Remova algumas imagens ou ative o Firebase Storage para fotos pesadas.'
        );
        return;
      }
    }

    setSaving(true);
    try {
      const docRef = doc(db, 'siteSettings', 'branding');
      if (!payload) {
        await deleteDoc(docRef).catch(() => {});
      } else {
        await setDoc(docRef, {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      }
      onClose();
    } catch (err) {
      setErrorMsg('Não foi possível salvar as imagens do site. Tente novamente.');
      try {
        handleFirestoreError(err, OperationType.WRITE, 'siteSettings/branding');
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#241738]/45 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Gerenciador de imagens e galeria do site"
    >
      <div className="w-full max-w-3xl bg-white border border-[#E3D9EE] rounded-2xl p-6 md:p-8 shadow-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-[0.18em] uppercase text-[#B07D16]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#6D3EC2]" />
              <span>Controle Exclusivo do Administrador</span>
            </p>
            <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#241738]">
              Gerenciador de Imagens &amp; Uploader do Site
            </h3>
            <p className="text-xs text-[#5C4D73] mt-1">
              Envie fotos do celular/computador, cole links https:// ou escolha artes prontas do
              Santuário para todas as seções e para a Galeria Pública.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="p-2 rounded-lg text-[#5C4D73] hover:bg-[#F3EEF9] hover:text-[#241738]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-Tabs: Section Images vs Multi-Upload Sanctuary Gallery */}
        <div
          role="tablist"
          aria-label="Áreas de imagens do site"
          className="inline-flex flex-wrap items-center gap-1.5 p-1 bg-[#EFE9F7] border border-[#E3D9EE] rounded-xl mb-6"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'secoes'}
            onClick={() => setActiveTab('secoes')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              activeTab === 'secoes'
                ? 'bg-white text-[#241738] shadow-xs font-semibold'
                : 'text-[#5C4D73] hover:text-[#241738]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#6D3EC2]" />
            <span>Capas &amp; Seções do Site ({SLOT_CONFIG.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'galeria'}
            onClick={() => setActiveTab('galeria')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              activeTab === 'galeria'
                ? 'bg-white text-[#241738] shadow-xs font-semibold'
                : 'text-[#5C4D73] hover:text-[#241738]'
            }`}
          >
            <Images className="w-3.5 h-3.5 text-[#B07D16]" />
            <span>Galeria do Site · Upload Múltiplo ({galleryImages.length}/12)</span>
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-6">
          {activeTab === 'secoes' ? (
            <div className="space-y-4">
              {SLOT_CONFIG.map((cfg) => {
                const currentValue = slots[cfg.key];
                const previewSrc = currentValue || cfg.defaultImage;
                const isUrlOpen = openUrlSlot === cfg.key;
                const isPresetOpen = openPresetSlot === cfg.key;

                return (
                  <div
                    key={cfg.key}
                    className="p-4 rounded-xl bg-[#FAF8FC] border border-[#E3D9EE] space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#241738]">{cfg.title}</p>
                        <p className="text-xs text-[#5C4D73]">{cfg.subtitle}</p>
                      </div>
                      {currentValue && (
                        <button
                          type="button"
                          onClick={() => setSlots((prev) => ({ ...prev, [cfg.key]: '' }))}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E3D9EE] bg-white text-[11px] font-medium text-[#5C4D73] hover:text-[#241738] self-start sm:self-auto"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restaurar Padrão</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                      {cfg.square ? (
                        <SafeImage
                          src={previewSrc}
                          fallbackSrc={cfg.defaultImage}
                          alt={cfg.title}
                          className="w-16 h-16 rounded-full object-cover border-2 border-[#B07D16] bg-[#0D0817] shrink-0"
                        />
                      ) : (
                        <div className="w-full sm:w-44 h-28 rounded-xl overflow-hidden border border-[#D8CCE8] bg-[#0D0817] shrink-0">
                          <SafeImage
                            src={previewSrc}
                            fallbackSrc={cfg.defaultImage}
                            alt={cfg.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 flex-1">
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] cursor-pointer">
                          <Camera className="w-3.5 h-3.5" />
                          <span>Enviar Foto</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) =>
                              handleUploadSlotImage(cfg.key, Boolean(cfg.square), e)
                            }
                            disabled={processing}
                            className="sr-only"
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => {
                            setOpenUrlSlot(isUrlOpen ? null : cfg.key);
                            setOpenPresetSlot(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                        >
                          <Link2 className="w-3.5 h-3.5 text-[#B07D16]" />
                          <span>Link https://</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setOpenPresetSlot(isPresetOpen ? null : cfg.key);
                            setOpenUrlSlot(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#6D3EC2]" />
                          <span>Artes Prontas</span>
                        </button>
                      </div>
                    </div>

                    {isUrlOpen && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="url"
                          value={urlInputs[cfg.key] || ''}
                          onChange={(e) =>
                            setUrlInputs((prev) => ({ ...prev, [cfg.key]: e.target.value }))
                          }
                          placeholder="https://... (link direto da imagem)"
                          className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
                        />
                        <button
                          type="button"
                          onClick={() => handleApplySlotUrl(cfg.key, cfg.maxBytesLength)}
                          className="px-3.5 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
                        >
                          Aplicar
                        </button>
                      </div>
                    )}

                    {isPresetOpen && (
                      <div className="pt-2 border-t border-[#ECE4F5]">
                        <p className="text-[11px] font-medium text-[#5C4D73] mb-2">
                          Clique em uma arte do Santuário para aplicar nesta seção:
                        </p>
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                          {SITE_PRESET_IMAGES.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => {
                                setSlots((prev) => ({ ...prev, [cfg.key]: preset.url }));
                                setOpenPresetSlot(null);
                              }}
                              className="group rounded-lg overflow-hidden border border-[#D8CCE8] bg-white hover:border-[#6D3EC2] text-left transition-colors"
                            >
                              <SafeImage
                                src={preset.url}
                                alt={preset.label}
                                className="w-full h-14 object-cover"
                              />
                              <p className="p-1 text-[10px] font-medium text-[#241738] truncate">
                                {preset.label}
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Multi-upload controls for Gallery */}
              <div className="p-4 rounded-xl bg-[#FAF8FC] border border-[#E3D9EE] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#241738]">
                      Enviar Várias Imagens para a Galeria Pública do Site
                    </p>
                    <p className="text-xs text-[#5C4D73]">
                      Selecione várias fotos de uma vez (até 12 imagens) ou adicione artes prontas
                      abaixo.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Selecionar Várias Fotos</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleUploadGalleryFiles}
                        disabled={processing || galleryImages.length >= 12}
                        className="sr-only"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => setShowGalleryUrlBox((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#B07D16]" />
                      <span>Adicionar Link https://</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setGalleryImages(DEFAULT_SITE_GALLERY_IMAGES)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E3D9EE] bg-white text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restaurar Galeria Padrão</span>
                    </button>
                  </div>
                </div>

                {showGalleryUrlBox && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-[#ECE4F5]">
                    <input
                      type="url"
                      value={galleryUrlInput}
                      onChange={(e) => setGalleryUrlInput(e.target.value)}
                      placeholder="https://... (URL da imagem)"
                      className="sm:col-span-6 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
                    />
                    <input
                      type="text"
                      maxLength={140}
                      value={galleryCaptionInput}
                      onChange={(e) => setGalleryCaptionInput(e.target.value)}
                      placeholder="Legenda opcional"
                      className="sm:col-span-4 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
                    />
                    <button
                      type="button"
                      onClick={handleAddGalleryByUrl}
                      className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Incluir</span>
                    </button>
                  </div>
                )}

                {/* Quick Preset Shelf to add to gallery */}
                <div className="pt-2 border-t border-[#ECE4F5]">
                  <p className="text-[11px] font-medium text-[#5C4D73] mb-2">
                    Banco de Artes do Santuário (clique para incluir na galeria):
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {SITE_PRESET_IMAGES.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleAddGalleryPreset(preset)}
                        className="shrink-0 w-28 rounded-lg overflow-hidden border border-[#D8CCE8] bg-white hover:border-[#6D3EC2] text-left transition-colors"
                      >
                        <SafeImage
                          src={preset.url}
                          alt={preset.label}
                          className="w-full h-14 object-cover"
                        />
                        <p className="p-1 text-[10px] font-medium text-[#241738] truncate">
                          + {preset.label}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Current Gallery Items */}
              {galleryImages.length === 0 ? (
                <p className="text-xs text-[#5C4D73] text-center py-8 bg-[#FAF8FC] border border-[#E3D9EE] rounded-xl">
                  Nenhuma imagem na galeria ainda. Clique em "Selecionar Várias Fotos" ou escolha uma
                  arte acima.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {galleryImages.map((item, idx) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#E3D9EE] bg-white p-3 space-y-2.5"
                    >
                      <div className="relative h-36 rounded-lg overflow-hidden bg-[#0D0817] border border-[#ECE4F5]">
                        <SafeImage
                          src={item.url}
                          alt={item.caption || `Imagem ${idx + 1} da galeria`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveGalleryItem(item.id)}
                          aria-label={`Remover foto ${idx + 1} da galeria`}
                          className="absolute top-2 right-2 p-1.5 rounded-lg bg-[#241738]/80 text-white hover:bg-[#9B2C2C] transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        maxLength={140}
                        value={item.caption || ''}
                        onChange={(e) => handleUpdateCaption(item.id, e.target.value)}
                        placeholder="Legenda exibida na galeria..."
                        className="w-full px-3 py-1.5 rounded-lg bg-[#FAF8FC] border border-[#D8CCE8] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {processing && (
            <p className="text-xs text-[#6D3EC2] bg-[#F3EEF9] border border-[#E3D9EE] rounded-lg px-3.5 py-2">
              Enviando imagem(ns) para o Firebase... {uploadProgress}%
            </p>
          )}

          {uploadNotice && !processing && (
            <p className="text-xs text-[#5C4D73] bg-[#FAF8FC] border border-[#E3D9EE] rounded-lg px-3.5 py-2">
              {uploadNotice}
            </p>
          )}

          {errorMsg && (
            <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#ECE4F5]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || processing}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Salvando...' : 'Salvar Imagens & Galeria do Site'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
