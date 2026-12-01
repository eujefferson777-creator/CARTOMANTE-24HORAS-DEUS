import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { deleteDoc, deleteField, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  BookOpen,
  Camera,
  Check,
  Clock,
  CloudRain,
  Edit3,
  Heart,
  Headphones,
  Image as ImageIcon,
  Link2,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import { ADMIN_EMAIL, db, logFirestoreError, OperationType } from '../firebase';
import {
  buildBrandingFirestorePayload,
  HERO_SANCTUARY_IMAGE,
  RADIO_SANCTUARY_IMAGE,
  SiteBrandingSettings,
} from '../data/mysticData';
import {
  RADIO_TRADITIONS,
  RadioStation,
  RadioTradition,
  SacredSoundProfile,
} from '../data/radioStations';
import { NatureAmbienceMode } from '../utils/sacredRadioAudio';
import { uploadImageToFirebase } from '../utils/firebaseUpload';
import { SafeImage } from './SafeImage';

interface SacredRadioSectionProps {
  user: User | null;
  isAdmin: boolean;
  siteBranding: SiteBrandingSettings;
  stations: RadioStation[];
  currentStation: RadioStation;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  ambienceMode: NatureAmbienceMode;
  sleepMinutes: number | null;
  sleepSecondsLeft: number | null;
  streamStatus: string | null;
  spectrumBars: number[];
  isSpeakingMantra: boolean;
  speechNotice?: string | null;
  isShuffled?: boolean;
  favoriteIds: string[];
  onSelectStation: (station: RadioStation, autoPlay?: boolean) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleShuffle?: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangeAmbience: (mode: NatureAmbienceMode) => void;
  onSetSleepTimer: (minutes: number | null) => void;
  onToggleFavorite: (stationId: string) => void;
  onToggleSpeakMantra: () => void;
}

const SOUND_PROFILE_LABELS: { value: SacredSoundProfile; label: string }[] = [
  { value: 'mantra', label: 'Tigelas Tibetanas & Tanpura (Mantras)' },
  { value: 'atabaque', label: 'Atabaques Suaves & Harmonia (Candomblé / Umbanda)' },
  { value: 'piano', label: 'Piano Etéreo & Harpa (Espiritismo / Salmos)' },
  { value: 'organ', label: 'Órgão Sacro & Sinos (Cristianismo / Louvor)' },
  { value: 'sufi', label: 'Flauta Ney & Tambor Frame (Sufismo)' },
  { value: 'niggun', label: 'Niggun Meditativo (Judaísmo / Cabala)' },
  { value: 'flute', label: 'Harpa, Flauta & Tambor (Magia & Oráculo / Xamanismo)' },
  { value: 'solfeggio', label: 'Frequência Pura Solfeggio / Binaural' },
];

function getTraditionReadingLabels(tradition: RadioStation['tradition']): {
  kicker: string;
  listenButton: string;
} {
  switch (tradition) {
    case 'Magia & Oráculo':
      return { kicker: 'Sintonização · Magia & Oráculo', listenButton: 'Ouvir Sintonização' };
    case 'Mantras':
      return { kicker: 'Mantra do Canal', listenButton: 'Ouvir Mantra' };
    case 'Candomblé':
      return { kicker: 'Saudação & Reza do Orixá', listenButton: 'Ouvir Saudação' };
    case 'Umbanda':
      return { kicker: 'Ponto & Prece de Luz', listenButton: 'Ouvir Prece' };
    case 'Espiritismo':
      return { kicker: 'Prece & Mensagem Espírita', listenButton: 'Ouvir Prece' };
    case 'Cristianismo':
      return { kicker: 'Oração & Salmo do Canal', listenButton: 'Ouvir Oração' };
    case 'Outras Religiões':
    default:
      return { kicker: 'Prece & Sintonização Sagrada', listenButton: 'Ouvir Leitura' };
  }
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const SacredRadioSection: React.FC<SacredRadioSectionProps> = ({
  user,
  isAdmin,
  siteBranding,
  stations,
  currentStation,
  isPlaying,
  volume,
  isMuted,
  ambienceMode,
  sleepMinutes,
  sleepSecondsLeft,
  streamStatus,
  spectrumBars,
  isSpeakingMantra,
  speechNotice,
  isShuffled = false,
  favoriteIds,
  onSelectStation,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleShuffle,
  onChangeVolume,
  onToggleMute,
  onChangeAmbience,
  onSetSleepTimer,
  onToggleFavorite,
  onToggleSpeakMantra,
}) => {
  const [selectedTradition, setSelectedTradition] = useState<RadioTradition | 'Favoritas'>('Todas');
  const [searchQuery, setSearchQuery] = useState('');

  // Admin Radio Cover Image Modal State
  const [radioImgModalOpen, setRadioImgModalOpen] = useState(false);
  const [draftRadioImageUrl, setDraftRadioImageUrl] = useState('');
  const [radioUrlInput, setRadioUrlInput] = useState('');
  const [showRadioUrlInput, setShowRadioUrlInput] = useState(false);
  const [uploadingRadioImg, setUploadingRadioImg] = useState(false);
  const [uploadRadioProgress, setUploadRadioProgress] = useState(0);
  const [radioImgNotice, setRadioImgNotice] = useState<string | null>(null);
  const [radioImgError, setRadioImgError] = useState<string | null>(null);
  const [savingRadioImg, setSavingRadioImg] = useState(false);

  // Admin Add/Edit Custom Radio Station Modal State
  const [stationModalOpen, setStationModalOpen] = useState(false);
  const [editingStationId, setEditingStationId] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');
  const [customTradition, setCustomTradition] =
    useState<Exclude<RadioTradition, 'Todas'>>('Mantras');
  const [customTraditionDetail, setCustomTraditionDetail] = useState('');
  const [customSubtitle, setCustomSubtitle] = useState('');
  const [customFreqLabel, setCustomFreqLabel] = useState('432 Hz · Oração');
  const [customBaseHz, setCustomBaseHz] = useState('108');
  const [customProfile, setCustomProfile] = useState<SacredSoundProfile>('mantra');
  const [customMantraTitle, setCustomMantraTitle] = useState('');
  const [customMantraOriginal, setCustomMantraOriginal] = useState('');
  const [customMantraText, setCustomMantraText] = useState('');
  const [customMantraMeaning, setCustomMantraMeaning] = useState('');
  const [customStreamUrl, setCustomStreamUrl] = useState('');
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [customImgLinkInput, setCustomImgLinkInput] = useState('');
  const [showCustomImgLink, setShowCustomImgLink] = useState(false);
  const [uploadingCustomImg, setUploadingCustomImg] = useState(false);
  const [savingCustom, setSavingCustom] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const displayedRadioImage =
    currentStation.imageUrl ||
    siteBranding.radioImageUrl ||
    RADIO_SANCTUARY_IMAGE ||
    siteBranding.heroImageUrl ||
    HERO_SANCTUARY_IMAGE;

  const filteredStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stations.filter((st) => {
      if (selectedTradition === 'Favoritas') {
        if (!favoriteIds.includes(st.id)) return false;
      } else if (selectedTradition !== 'Todas') {
        if (st.tradition !== selectedTradition) return false;
      }

      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.tradition.toLowerCase().includes(q) ||
        st.traditionDetail.toLowerCase().includes(q) ||
        st.subtitle.toLowerCase().includes(q) ||
        st.mantraTitle.toLowerCase().includes(q) ||
        st.mantraText.toLowerCase().includes(q)
      );
    });
  }, [stations, selectedTradition, favoriteIds, searchQuery]);

  const traditionCounts = useMemo(() => {
    const counts: Record<string, number> = { Todas: stations.length };
    stations.forEach((st) => {
      counts[st.tradition] = (counts[st.tradition] || 0) + 1;
    });
    return counts;
  }, [stations]);

  const currentStationIndex = useMemo(() => {
    const idx = stations.findIndex((s) => s.id === currentStation.id);
    return idx >= 0 ? idx : 0;
  }, [stations, currentStation.id]);

  const isCurrentFavorite = favoriteIds.includes(currentStation.id);
  const readingLabels = getTraditionReadingLabels(currentStation.tradition);

  // --- Admin Radio Cover Image Handlers ---
  const openRadioImageModal = () => {
    setDraftRadioImageUrl(siteBranding.radioImageUrl || '');
    setRadioUrlInput('');
    setShowRadioUrlInput(false);
    setRadioImgNotice(null);
    setRadioImgError(null);
    setRadioImgModalOpen(true);
  };

  const handleUploadRadioBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user || !isAdmin) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setRadioImgError(null);
    setRadioImgNotice(null);
    setUploadingRadioImg(true);
    setUploadRadioProgress(0);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'site-branding',
        ownerId: user.uid,
        squareCrop: false,
        maxDimension: 1280,
        quality: 0.85,
        onProgress: setUploadRadioProgress,
      });
      setDraftRadioImageUrl(result.url);
      if (result.notice) setRadioImgNotice(result.notice);
      setShowRadioUrlInput(false);
    } catch (err) {
      setRadioImgError(
        err instanceof Error ? err.message : 'Erro ao enviar imagem para a Rádio Sagrada.'
      );
    } finally {
      setUploadingRadioImg(false);
      e.target.value = '';
    }
  };

  const applyRadioImgUrl = () => {
    setRadioImgError(null);
    const raw = radioUrlInput.trim();
    if (!raw.startsWith('https://')) {
      setRadioImgError('Informe um link seguro começando com https://');
      return;
    }
    if (raw.length > 750000) {
      setRadioImgError('Link muito longo para a imagem da Rádio Sagrada.');
      return;
    }
    setDraftRadioImageUrl(raw);
    setRadioUrlInput('');
    setShowRadioUrlInput(false);
  };

  const handleSaveRadioImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isAdmin) return;
    setRadioImgError(null);

    const cleanRadio = draftRadioImageUrl.trim();
    if (cleanRadio && !/^(https:\/\/.*|data:image\/.*)$/.test(cleanRadio)) {
      setRadioImgError('A imagem da rádio precisa ser um upload válido ou link https://.');
      return;
    }

    setSavingRadioImg(true);
    try {
      const ref = doc(db, 'siteSettings', 'branding');
      const payload = buildBrandingFirestorePayload(
        {
          ...siteBranding,
          radioImageUrl: cleanRadio || undefined,
        },
        user.email || ADMIN_EMAIL
      );

      if (!payload) {
        await deleteDoc(ref).catch(() => {});
      } else {
        await setDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      }
      setRadioImgModalOpen(false);
      setActionNotice(
        cleanRadio
          ? 'Imagem da Rádio Sagrada atualizada com sucesso!'
          : 'Imagem da Rádio Sagrada restaurada para o padrão.'
      );
    } catch (err) {
      setRadioImgError('Não foi possível salvar a imagem da rádio. Verifique sua permissão.');
      logFirestoreError(err, OperationType.WRITE, 'siteSettings/branding');
    } finally {
      setSavingRadioImg(false);
    }
  };

  // --- Admin Custom Station Create / Edit / Delete ---
  const openCreateStationModal = () => {
    setEditingStationId(null);
    setCustomName('');
    setCustomTradition('Mantras');
    setCustomTraditionDetail('');
    setCustomSubtitle('');
    setCustomFreqLabel('432 Hz · Oração');
    setCustomBaseHz('108');
    setCustomProfile('mantra');
    setCustomMantraTitle('');
    setCustomMantraOriginal('');
    setCustomMantraText('');
    setCustomMantraMeaning('');
    setCustomStreamUrl('');
    setCustomImageUrl('');
    setCustomImgLinkInput('');
    setShowCustomImgLink(false);
    setFormError(null);
    setStationModalOpen(true);
  };

  const openEditStationModal = (station: RadioStation) => {
    setEditingStationId(station.id);
    setCustomName(station.name);
    setCustomTradition(station.tradition);
    setCustomTraditionDetail(station.traditionDetail);
    setCustomSubtitle(station.subtitle);
    setCustomFreqLabel(station.frequencyLabel);
    setCustomBaseHz(String(station.baseHz));
    setCustomProfile(station.soundProfile);
    setCustomMantraTitle(station.mantraTitle);
    setCustomMantraOriginal(station.mantraOriginal || '');
    setCustomMantraText(station.mantraText);
    setCustomMantraMeaning(station.mantraMeaning);
    setCustomStreamUrl(station.streamUrl || '');
    setCustomImageUrl(station.imageUrl || '');
    setCustomImgLinkInput('');
    setShowCustomImgLink(false);
    setFormError(null);
    setStationModalOpen(true);
  };

  const handleUploadCustomStationImg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user || !isAdmin) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setUploadingCustomImg(true);
    try {
      const result = await uploadImageToFirebase({
        file,
        folder: 'site-branding',
        ownerId: user.uid,
        squareCrop: false,
        maxDimension: 960,
        quality: 0.84,
      });
      setCustomImageUrl(result.url);
      setShowCustomImgLink(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao processar imagem do canal.');
    } finally {
      setUploadingCustomImg(false);
      e.target.value = '';
    }
  };

  const handleSaveCustomStation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isAdmin) return;
    setFormError(null);
    setActionNotice(null);

    const name = customName.trim();
    const traditionDetail = customTraditionDetail.trim() || customTradition;
    const subtitle = customSubtitle.trim();
    const frequencyLabel = customFreqLabel.trim() || '432 Hz · Sagrado';
    const parsedHz = Number(customBaseHz);
    const mantraTitle = customMantraTitle.trim() || `Prece e Sintonização · ${name}`;
    const mantraText = customMantraText.trim();
    const mantraMeaning =
      customMantraMeaning.trim() || 'Sintonização espiritual para serenidade, fé e proteção.';
    const streamUrl = customStreamUrl.trim();
    const imageUrl = customImageUrl.trim();

    if (name.length < 2) {
      setFormError('Informe o nome da estação ou mantra (mínimo 2 caracteres).');
      return;
    }
    if (subtitle.length < 4) {
      setFormError('Informe uma breve descrição da estação (mínimo 4 caracteres).');
      return;
    }
    if (mantraText.length < 5) {
      setFormError('Informe a letra do mantra ou texto da oração (mínimo 5 caracteres).');
      return;
    }
    if (!Number.isFinite(parsedHz) || parsedHz < 40 || parsedHz > 1200) {
      setFormError('A frequência base em Hz deve estar entre 40 e 1200.');
      return;
    }
    if (streamUrl && !/^https:\/\/.+$/.test(streamUrl)) {
      setFormError('A URL da transmissão ao vivo deve começar com https://');
      return;
    }
    if (imageUrl && !/^(https:\/\/.*|data:image\/.*)$/.test(imageUrl)) {
      setFormError('A imagem do canal precisa ser válida ou começar com https://');
      return;
    }

    const stationId =
      editingStationId || `radio_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setSavingCustom(true);

    try {
      if (editingStationId) {
        await updateDoc(doc(db, 'radioStations', stationId), {
          name: name.slice(0, 100),
          tradition: customTradition,
          traditionDetail: traditionDetail.slice(0, 80),
          subtitle: subtitle.slice(0, 160),
          frequencyLabel: frequencyLabel.slice(0, 60),
          baseHz: parsedHz,
          soundProfile: customProfile,
          mantraTitle: mantraTitle.slice(0, 120),
          mantraOriginal: customMantraOriginal.trim()
            ? customMantraOriginal.trim().slice(0, 160)
            : deleteField(),
          mantraText: mantraText.slice(0, 600),
          mantraMeaning: mantraMeaning.slice(0, 400),
          streamUrl: streamUrl ? streamUrl.slice(0, 500) : deleteField(),
          imageUrl: imageUrl ? imageUrl.slice(0, 750000) : deleteField(),
          updatedAt: serverTimestamp(),
        });
        setActionNotice(`Canal "${name}" atualizado na Rádio Sagrada.`);
      } else {
        const payload: Record<string, unknown> = {
          id: stationId,
          name: name.slice(0, 100),
          tradition: customTradition,
          traditionDetail: traditionDetail.slice(0, 80),
          subtitle: subtitle.slice(0, 160),
          frequencyLabel: frequencyLabel.slice(0, 60),
          baseHz: parsedHz,
          soundProfile: customProfile,
          mantraTitle: mantraTitle.slice(0, 120),
          mantraText: mantraText.slice(0, 600),
          mantraMeaning: mantraMeaning.slice(0, 400),
          visibility: 'public',
          createdByUid: user.uid,
          createdByEmail: (user.email || ADMIN_EMAIL).slice(0, 256),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (customMantraOriginal.trim()) {
          payload.mantraOriginal = customMantraOriginal.trim().slice(0, 160);
        }
        if (streamUrl) {
          payload.streamUrl = streamUrl.slice(0, 500);
        }
        if (imageUrl) {
          payload.imageUrl = imageUrl.slice(0, 750000);
        }
        await setDoc(doc(db, 'radioStations', stationId), payload);
        setActionNotice(`Canal "${name}" adicionado à Rádio Sagrada.`);
      }

      setStationModalOpen(false);
    } catch (err) {
      setFormError('Não foi possível salvar o canal na Rádio Sagrada.');
      logFirestoreError(
        err,
        editingStationId ? OperationType.UPDATE : OperationType.CREATE,
        `radioStations/${stationId}`
      );
    } finally {
      setSavingCustom(false);
    }
  };

  const handleDeleteCustomStation = async (station: RadioStation) => {
    if (!isAdmin || !station.isCustom) return;
    setActionNotice(null);
    try {
      await deleteDoc(doc(db, 'radioStations', station.id));
      setActionNotice(`Canal "${station.name}" removido da rádio.`);
    } catch (err) {
      setActionNotice('Erro ao remover o canal personalizado.');
      logFirestoreError(err, OperationType.DELETE, `radioStations/${station.id}`);
    }
  };

  return (
    <section id="radio" className="py-16 md:py-20 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-6">
        {/* Editorial Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#B07D16] mb-2">
              Santuário Sonoro · Magia, Oráculo &amp; Todas as Religiões
            </p>
            <h2 className="font-display text-3xl md:text-5xl font-semibold text-[#241738] leading-[1.08] text-balance">
              Rádio Sagrada 24h
            </h2>
            <p className="text-base text-[#5C4D73] mt-3 max-w-2xl leading-relaxed">
              Sintonize canais separados para cada caminho espiritual: Magia &amp; Oráculo,
              Umbanda, Candomblé, Espiritismo, Cristianismo, Mantras e Outras Religiões, com
              orações, pontos e sintonizações em harmonia.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <span className="text-xs text-[#5C4D73] font-mono tabular-nums mr-1">
              {stations.length} canais · 24h
            </span>
            {onToggleShuffle && (
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-pressed={isShuffled}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  isShuffled
                    ? 'border-[#6D3EC2] bg-[#F3EEF9] text-[#6D3EC2]'
                    : 'border-[#D8CCE8] bg-white text-[#5C4D73] hover:border-[#6D3EC2] hover:text-[#241738]'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>{isShuffled ? 'Aleatório Ativo' : 'Modo Aleatório'}</span>
              </button>
            )}
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={openRadioImageModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5 text-[#B07D16]" />
                  <span>Imagem da Rádio (ADM)</span>
                </button>
                <button
                  type="button"
                  onClick={openCreateStationModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar Canal / Rádio</span>
                </button>
              </>
            )}
          </div>
        </div>

        {actionNotice && (
          <div className="mb-6 rounded-xl bg-[#EDF7F5] border border-[#BDE4DC] px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#1C7C74]">
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="text-[#1C7C74] hover:text-[#241738]"
              aria-label="Fechar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Main 2-Column Radio Console */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* LEFT: Radio Cover Image + Active Tuning Deck + Mantra / Prayer Reader */}
          <div className="lg:col-span-5 space-y-6">
            <div className="parchment-surface border border-[#E3D9EE] rounded-2xl overflow-hidden shadow-[0_12px_36px_-18px_rgba(109,62,194,0.22)]">
              {/* Framed Radio Artwork Cover */}
              <div className="relative h-52 sm:h-56 w-full bg-[#F3EEF9] overflow-hidden border-b border-[#E3D9EE]">
                <SafeImage
                  src={displayedRadioImage}
                  fallbackSrc={RADIO_SANCTUARY_IMAGE}
                  alt={`Arte da Rádio Sagrada — ${currentStation.name}`}
                  className="w-full h-full object-cover transition-transform duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#241738]/75 via-[#241738]/15 to-transparent" />

                {isAdmin && (
                  <button
                    type="button"
                    onClick={openRadioImageModal}
                    className="absolute top-3.5 right-3.5 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#241738]/80 backdrop-blur-sm text-white text-xs font-medium border border-white/25 hover:bg-[#6D3EC2] transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Alterar Imagem (ADM)</span>
                  </button>
                )}

                <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 text-white">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-[#F5E6C4] font-medium">
                    {currentStation.tradition} · {currentStation.traditionDetail}
                  </p>
                  <div className="flex items-end justify-between gap-3 mt-1">
                    <h3 className="font-display text-2xl sm:text-[1.7rem] font-semibold leading-tight">
                      {currentStation.name}
                    </h3>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(currentStation.id)}
                      aria-label={
                        isCurrentFavorite ? 'Remover das favoritas' : 'Salvar nas favoritas'
                      }
                      className={`p-2 rounded-lg border backdrop-blur-xs transition-colors shrink-0 ${
                        isCurrentFavorite
                          ? 'border-[#F5E6C4]/70 bg-[#B07D16]/85 text-white'
                          : 'border-white/30 bg-[#241738]/45 text-white/90 hover:bg-[#241738]/70'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isCurrentFavorite ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-6 md:p-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-mono text-[#6D3EC2] tabular-nums">
                    Canal {currentStationIndex + 1} de {stations.length} ·{' '}
                    {currentStation.frequencyLabel}
                    {currentStation.streamUrl ? ' · Transmissão Real 24h' : ' · Som do Santuário'}
                  </p>
                  {sleepSecondsLeft !== null && (
                    <span className="text-xs font-mono text-[#B07D16] tabular-nums">
                      Desliga em {formatCountdown(sleepSecondsLeft)}
                    </span>
                  )}
                </div>

                <p className="text-sm text-[#5C4D73] mt-2 leading-relaxed">
                  {currentStation.subtitle}
                </p>

                {/* Real Web Audio Spectrum Analyzer */}
                <div className="mt-4 pt-4 border-t border-[#ECE4F5]">
                  <div className="flex items-center justify-between text-[11px] text-[#5C4D73] mb-2">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Radio className="w-3.5 h-3.5 text-[#6D3EC2]" />
                      <span>
                        {isPlaying
                          ? streamStatus || 'Som contínuo do Santuário ativo'
                          : 'Sintonizador em repouso — clique em Tocar Agora'}
                      </span>
                    </span>
                  </div>

                  <div
                    className="h-12 w-full rounded-xl bg-[#F6F2FB] border border-[#E6DDF3] px-3 flex items-end justify-between gap-1.5 pb-2.5 pt-2"
                    aria-hidden="true"
                  >
                    {spectrumBars.map((val, idx) => (
                      <span
                        key={idx}
                        className={`flex-1 rounded-full transition-all duration-100 ${
                          isPlaying ? 'bg-[#6D3EC2]/80' : 'bg-[#D6CBE8]'
                        }`}
                        style={{
                          height: `${isPlaying ? Math.max(16, Math.round(val * 100)) : 18}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>

                {/* Primary Transport Controls */}
                <div className="mt-5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onPrev}
                      aria-label="Estação anterior"
                      className="p-2.5 rounded-xl border border-[#E3D9EE] bg-white text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={onTogglePlay}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors shadow-sm"
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="w-4 h-4" />
                          <span>Pausar</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 ml-0.5" />
                          <span>Tocar Agora</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onNext}
                      aria-label="Próxima estação"
                      className="p-2.5 rounded-xl border border-[#E3D9EE] bg-white text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Volume & Mute */}
                  <div className="flex items-center gap-2 flex-1 max-w-[155px] justify-end">
                    <button
                      type="button"
                      onClick={onToggleMute}
                      aria-label={isMuted ? 'Ativar som' : 'Silenciar'}
                      className="p-2 rounded-lg text-[#5C4D73] hover:text-[#241738] hover:bg-white transition-colors"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="w-4 h-4 text-[#9B2C2C]" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={isMuted ? 0 : Math.round(volume * 100)}
                      onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
                      aria-label="Volume da Rádio Sagrada"
                      className="w-full accent-[#6D3EC2] cursor-pointer"
                    />
                  </div>
                </div>

                {/* Nature Layer & Sleep Timer Controls */}
                <div className="mt-5 pt-4 border-t border-[#ECE4F5] grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C4D73] mb-2 flex items-center gap-1.5">
                      <CloudRain className="w-3.5 h-3.5 text-[#1C7C74]" />
                      <span>Camada da Natureza</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'off', label: 'Puro' },
                          { id: 'rain', label: 'Chuva' },
                          { id: 'river', label: 'Águas' },
                        ] as { id: NatureAmbienceMode; label: string }[]
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => onChangeAmbience(mode.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                            ambienceMode === mode.id
                              ? 'border-[#1C7C74] bg-[#EDF7F5] text-[#1C7C74]'
                              : 'border-[#E3D9EE] bg-white text-[#5C4D73] hover:border-[#6D3EC2]'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C4D73] mb-2 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#B07D16]" />
                      <span>Temporizador</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { mins: null, label: 'Contínuo' },
                        { mins: 15, label: '15m' },
                        { mins: 30, label: '30m' },
                        { mins: 60, label: '60m' },
                      ].map((opt) => (
                        <button
                          key={String(opt.mins)}
                          type="button"
                          onClick={() => onSetSleepTimer(opt.mins)}
                          className={`px-2.5 py-1 rounded-md text-xs font-mono border transition-colors ${
                            sleepMinutes === opt.mins
                              ? 'border-[#B07D16] bg-[#FDF8EC] text-[#8C5F0B]'
                              : 'border-[#E3D9EE] bg-white text-[#5C4D73] hover:border-[#6D3EC2]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Guided Reading / Prayer Card adapted to current religion */}
            <div className="bg-white border border-[#E3D9EE] rounded-2xl p-6 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#6D3EC2] flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{readingLabels.kicker}</span>
                  </p>
                  <h4 className="font-display text-xl font-semibold text-[#241738] mt-1">
                    {currentStation.mantraTitle}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={onToggleSpeakMantra}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                    isSpeakingMantra
                      ? 'border-[#6D3EC2] bg-[#F3EEF9] text-[#6D3EC2]'
                      : 'border-[#E3D9EE] bg-[#FAF7F2] text-[#241738] hover:border-[#6D3EC2]'
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>{isSpeakingMantra ? 'Parar Leitura' : readingLabels.listenButton}</span>
                </button>
              </div>

              {currentStation.mantraOriginal && (
                <p className="mt-3 text-sm font-medium text-[#B07D16] tracking-wide">
                  {currentStation.mantraOriginal}
                </p>
              )}

              <blockquote className="mt-3 pt-3 border-t border-[#F0EAF7] font-display text-lg md:text-xl italic text-[#241738] leading-relaxed">
                “{currentStation.mantraText}”
              </blockquote>

              <p className="mt-3 text-xs text-[#5C4D73] leading-relaxed">
                {currentStation.mantraMeaning}
              </p>

              {speechNotice && (
                <p className="mt-3 text-xs text-[#8C5F0B] bg-[#FDF8EC] border border-[#E8D5A7] rounded-lg px-3 py-2">
                  {speechNotice}
                </p>
              )}
            </div>
          </div>

          {/* RIGHT: All Traditions Filter & Station Selector */}
          <div className="lg:col-span-7 bg-white border border-[#E3D9EE] rounded-2xl p-6 md:p-7 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#241738]">
                  Canais por Religião &amp; Tradição
                </h3>
                <p className="text-xs text-[#5C4D73] mt-0.5">
                  Selecione Mantras, Candomblé, Umbanda, Espiritismo, Cristianismo ou Outras
                  Religiões.
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-[#8E7FA5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar Macumba, Candomblé, Umbanda, Espírita..."
                  className="w-full pl-9 pr-8 py-2 rounded-lg border border-[#E3D9EE] bg-[#FAF7F2] text-xs text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:border-[#6D3EC2]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpar busca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8E7FA5] hover:text-[#241738]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Tradition Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filtrar estações por religião ou estilo"
              className="flex flex-wrap gap-2 pb-4 border-b border-[#ECE4F5]"
            >
              {RADIO_TRADITIONS.map((tradition) => {
                const active = selectedTradition === tradition;
                const count = traditionCounts[tradition] || 0;
                return (
                  <button
                    key={tradition}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedTradition(tradition)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#6D3EC2] text-white'
                        : 'bg-[#FAF7F2] text-[#5C4D73] border border-[#E3D9EE] hover:border-[#6D3EC2] hover:text-[#241738]'
                    }`}
                  >
                    {tradition} ({count})
                  </button>
                );
              })}
              <button
                type="button"
                role="tab"
                aria-selected={selectedTradition === 'Favoritas'}
                onClick={() => setSelectedTradition('Favoritas')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedTradition === 'Favoritas'
                    ? 'bg-[#B07D16] text-white'
                    : 'bg-[#FDF8EC] text-[#8C5F0B] border border-[#E8D5A7] hover:border-[#B07D16]'
                }`}
              >
                <Heart className="w-3 h-3" />
                <span>Favoritas ({favoriteIds.length})</span>
              </button>
            </div>

            {/* Station List */}
            <div className="mt-4 space-y-2.5 max-h-[420px] lg:max-h-[620px] overflow-y-auto pr-1">
              {filteredStations.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <p className="text-sm text-[#5C4D73]">
                    Nenhuma estação encontrada com esse filtro.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTradition('Todas');
                      setSearchQuery('');
                    }}
                    className="px-4 py-2 rounded-lg border border-[#D8CCE8] bg-[#FAF7F2] text-xs font-medium text-[#6D3EC2] hover:border-[#6D3EC2]"
                  >
                    Mostrar Todas as Estações
                  </button>
                </div>
              ) : (
                filteredStations.map((station) => {
                  const isSelected = station.id === currentStation.id;
                  const isStationPlaying = isSelected && isPlaying;
                  const isFav = favoriteIds.includes(station.id);

                  return (
                    <div
                      key={station.id}
                      className={`group rounded-xl border p-4 transition-all flex items-center justify-between gap-4 ${
                        isSelected
                          ? 'border-[#6D3EC2] bg-[#FAF7FD]'
                          : 'border-[#ECE4F5] bg-white hover:border-[#D3C2EC]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            onTogglePlay();
                          } else {
                            onSelectStation(station, true);
                          }
                        }}
                        className="flex items-start gap-3.5 text-left flex-1 min-w-0"
                      >
                        {station.imageUrl ? (
                          <div className="relative w-11 h-11 rounded-xl overflow-hidden border border-[#E3D9EE] shrink-0 mt-0.5">
                            <SafeImage
                              src={station.imageUrl}
                              fallbackSrc={RADIO_SANCTUARY_IMAGE}
                              alt={station.name}
                              className="w-full h-full object-cover"
                            />
                            <span
                              className={`absolute inset-0 flex items-center justify-center ${
                                isStationPlaying ? 'bg-[#6D3EC2]/70 text-white' : 'bg-[#241738]/35 text-white'
                              }`}
                            >
                              {isStationPlaying ? (
                                <Pause className="w-4 h-4" />
                              ) : (
                                <Play className="w-4 h-4 ml-0.5" />
                              )}
                            </span>
                          </div>
                        ) : (
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                              isStationPlaying
                                ? 'bg-[#6D3EC2] text-white'
                                : isSelected
                                  ? 'bg-[#EDE7F6] text-[#6D3EC2]'
                                  : 'bg-[#FAF7F2] border border-[#E3D9EE] text-[#5C4D73] group-hover:text-[#6D3EC2]'
                            }`}
                          >
                            {isStationPlaying ? (
                              <Pause className="w-4 h-4" />
                            ) : (
                              <Play className="w-4 h-4 ml-0.5" />
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="font-display text-lg font-semibold text-[#241738] truncate inline-flex items-center gap-2">
                              <span className="truncate">{station.name}</span>
                              {isStationPlaying && (
                                <span
                                  className="inline-flex items-end gap-[2px] h-3 shrink-0"
                                  aria-label="Tocando agora"
                                >
                                  {spectrumBars.slice(0, 3).map((val, idx) => (
                                    <span
                                      key={idx}
                                      className="w-[2.5px] rounded-full bg-[#6D3EC2] transition-all duration-100"
                                      style={{ height: `${Math.max(25, Math.round(val * 100))}%` }}
                                    />
                                  ))}
                                </span>
                              )}
                            </p>
                            <span className="text-[11px] font-mono text-[#6D3EC2] shrink-0 tabular-nums">
                              {station.frequencyLabel}
                            </span>
                          </div>

                          <p className="text-xs text-[#B07D16] font-medium mt-0.5 truncate">
                            {station.tradition} · {station.traditionDetail}
                            {station.isCustom ? ' · Canal Adicionado (ADM)' : ''}
                          </p>

                          <p className="text-xs text-[#5C4D73] mt-1 line-clamp-1">
                            {station.subtitle}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(station.id)}
                          aria-label={
                            isFav
                              ? `Remover ${station.name} das favoritas`
                              : `Favoritar ${station.name}`
                          }
                          className={`p-2 rounded-lg transition-colors ${
                            isFav
                              ? 'text-[#B07D16] bg-[#FDF8EC]'
                              : 'text-[#A094B5] hover:text-[#B07D16] hover:bg-[#FAF7F2]'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                        </button>

                        {isAdmin && station.isCustom && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditStationModal(station)}
                              aria-label={`Editar canal ${station.name}`}
                              className="p-2 rounded-lg text-[#5C4D73] hover:text-[#6D3EC2] hover:bg-[#F3EEF9] transition-colors"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCustomStation(station)}
                              aria-label={`Remover canal ${station.name}`}
                              className="p-2 rounded-lg text-[#9B2C2C] hover:bg-[#FDF2F2] transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Admin Modal: Radio Page Cover Image */}
      {isAdmin && radioImgModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#241738]/45 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Alterar imagem da Rádio Sagrada"
        >
          <div className="bg-white border border-[#E3D9EE] rounded-2xl w-full max-w-lg p-6 md:p-7 shadow-2xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#ECE4F5]">
              <div>
                <p className="text-xs uppercase tracking-[0.16em] text-[#B07D16] font-medium">
                  Controle do Administrador
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#241738] mt-1">
                  Imagem da Página da Rádio
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRadioImgModalOpen(false)}
                aria-label="Fechar janela"
                className="p-1.5 rounded-lg text-[#5C4D73] hover:bg-[#F3EEF9]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRadioImage} className="mt-5 space-y-4">
              <div className="rounded-xl overflow-hidden border border-[#D8CCE8] bg-[#FAF8FC]">
                <SafeImage
                  src={draftRadioImageUrl || siteBranding.radioImageUrl || RADIO_SANCTUARY_IMAGE}
                  fallbackSrc={RADIO_SANCTUARY_IMAGE}
                  alt="Prévia da imagem da Rádio Sagrada"
                  className="w-full h-48 object-cover"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] cursor-pointer">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Enviar Foto do Dispositivo</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadRadioBanner}
                    disabled={uploadingRadioImg}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowRadioUrlInput((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#B07D16]" />
                  <span>Colar Link https://</span>
                </button>

                {draftRadioImageUrl && (
                  <button
                    type="button"
                    onClick={() => setDraftRadioImageUrl('')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E3D9EE] bg-white text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restaurar Padrão</span>
                  </button>
                )}
              </div>

              {showRadioUrlInput && (
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={radioUrlInput}
                    onChange={(e) => setRadioUrlInput(e.target.value)}
                    placeholder="https://... (link da imagem)"
                    className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
                  />
                  <button
                    type="button"
                    onClick={applyRadioImgUrl}
                    className="px-3 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium"
                  >
                    Aplicar
                  </button>
                </div>
              )}

              {uploadingRadioImg && (
                <p className="text-xs text-[#6D3EC2] bg-[#F3EEF9] border border-[#E3D9EE] rounded-lg px-3.5 py-2">
                  Enviando imagem... {uploadRadioProgress}%
                </p>
              )}

              {radioImgNotice && !uploadingRadioImg && (
                <p className="text-xs text-[#5C4D73] bg-[#FAF8FC] border border-[#E3D9EE] rounded-lg px-3.5 py-2">
                  {radioImgNotice}
                </p>
              )}

              {radioImgError && (
                <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2">
                  {radioImgError}
                </p>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRadioImgModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D8CCE8] text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingRadioImg || uploadingRadioImg}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  <span>{savingRadioImg ? 'Salvando...' : 'Salvar Imagem da Rádio'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Modal: Add or Edit Custom Radio / Mantra / Stream */}
      {isAdmin && stationModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#241738]/45 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            editingStationId
              ? 'Editar canal na Rádio Sagrada'
              : 'Adicionar canal na Rádio Sagrada'
          }
        >
          <div className="bg-white border border-[#E3D9EE] rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 md:p-7 shadow-2xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#ECE4F5]">
              <div>
                <p className="text-xs uppercase tracking-[0.16em] text-[#B07D16] font-medium flex items-center gap-1.5">
                  <Waves className="w-3.5 h-3.5" />
                  <span>Administração da Rádio</span>
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#241738] mt-1">
                  {editingStationId
                    ? 'Editar Canal da Rádio Sagrada'
                    : 'Adicionar Novo Canal por Religião'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setStationModalOpen(false)}
                aria-label="Fechar janela"
                className="p-1.5 rounded-lg text-[#5C4D73] hover:bg-[#F3EEF9]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomStation} className="mt-5 space-y-4">
              {formError && (
                <p className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2.5">
                  {formError}
                </p>
              )}

              {/* Optional Station Cover Image */}
              <div className="p-3.5 rounded-xl bg-[#FAF8FC] border border-[#E3D9EE] space-y-2.5">
                <p className="text-xs font-medium text-[#241738]">
                  Imagem Própria deste Canal (Opcional)
                </p>
                {customImageUrl && (
                  <SafeImage
                    src={customImageUrl}
                    alt="Capa do canal"
                    className="w-full h-32 object-cover rounded-lg border border-[#D8CCE8]"
                  />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] cursor-pointer">
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>{uploadingCustomImg ? 'Enviando...' : 'Enviar Imagem'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadCustomStationImg}
                      disabled={uploadingCustomImg}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowCustomImgLink((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D8CCE8] bg-white text-xs text-[#241738]"
                  >
                    <Link2 className="w-3.5 h-3.5 text-[#B07D16]" />
                    <span>Link https://</span>
                  </button>
                  {customImageUrl && (
                    <button
                      type="button"
                      onClick={() => setCustomImageUrl('')}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E3D9EE] bg-white text-xs text-[#9B2C2C]"
                    >
                      Remover
                    </button>
                  )}
                </div>

                {showCustomImgLink && (
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={customImgLinkInput}
                      onChange={(e) => setCustomImgLinkInput(e.target.value)}
                      placeholder="https://... (capa deste canal)"
                      className="flex-1 px-3 py-1.5 rounded-lg bg-white border border-[#D8CCE8] text-xs text-[#241738] placeholder:text-[#8E7FA5]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const raw = customImgLinkInput.trim();
                        if (!raw.startsWith('https://')) {
                          setFormError('O link da imagem deve começar com https://');
                          return;
                        }
                        setCustomImageUrl(raw.slice(0, 750000));
                        setCustomImgLinkInput('');
                        setShowCustomImgLink(false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium"
                    >
                      Aplicar
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1">
                    Nome do Canal ou Mantra *
                  </label>
                  <input
                    type="text"
                    required
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Ex: Terço da Misericórdia 24h"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1">
                    Tradição / Categoria *
                  </label>
                  <select
                    value={customTradition}
                    onChange={(e) =>
                      setCustomTradition(e.target.value as Exclude<RadioTradition, 'Todas'>)
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] bg-white focus:outline-none focus:border-[#6D3EC2]"
                  >
                    {RADIO_TRADITIONS.filter((t) => t !== 'Todas').map((tradition) => (
                      <option key={tradition} value={tradition}>
                        {tradition}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1">
                    Subtítulo da Tradição
                  </label>
                  <input
                    type="text"
                    value={customTraditionDetail}
                    onChange={(e) => setCustomTraditionDetail(e.target.value)}
                    placeholder="Ex: Católica · Umbanda · Budismo"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1">
                    Rótulo de Frequência
                  </label>
                  <input
                    type="text"
                    value={customFreqLabel}
                    onChange={(e) => setCustomFreqLabel(e.target.value)}
                    placeholder="Ex: 528 Hz · Paz"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#241738] mb-1">
                  Descrição Curta *
                </label>
                <input
                  type="text"
                  required
                  value={customSubtitle}
                  onChange={(e) => setCustomSubtitle(e.target.value)}
                  placeholder="Ex: Oração contínua com harmonia contemplativa para paz no lar"
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1">
                    Instrumentação Sonora Base *
                  </label>
                  <select
                    value={customProfile}
                    onChange={(e) => setCustomProfile(e.target.value as SacredSoundProfile)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] bg-white focus:outline-none focus:border-[#6D3EC2]"
                  >
                    {SOUND_PROFILE_LABELS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1">
                    Frequência Base (Hz: 40 a 1200)
                  </label>
                  <input
                    type="number"
                    min={40}
                    max={1200}
                    step="0.5"
                    value={customBaseHz}
                    onChange={(e) => setCustomBaseHz(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#241738] mb-1">
                  URL de Transmissão Ao Vivo (Opcional · HTTPS MP3/AAC/Stream)
                </label>
                <input
                  type="url"
                  value={customStreamUrl}
                  onChange={(e) => setCustomStreamUrl(e.target.value)}
                  placeholder="https://... (se vazio ou offline, toca a harmonia sagrada gerada)"
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1">
                    Título da Prece, Ponto ou Mantra
                  </label>
                  <input
                    type="text"
                    value={customMantraTitle}
                    onChange={(e) => setCustomMantraTitle(e.target.value)}
                    placeholder="Ex: Ponto de Oxalá · Prece de Cáritas"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#241738] mb-1">
                    Saudação ou Frase Original (Opcional)
                  </label>
                  <input
                    type="text"
                    value={customMantraOriginal}
                    onChange={(e) => setCustomMantraOriginal(e.target.value)}
                    placeholder="Ex: Epa Babá · Odoyá · Om Shanti"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#241738] mb-1">
                  Texto da Oração, Ponto, Salmo ou Mantra *
                </label>
                <textarea
                  required
                  rows={3}
                  value={customMantraText}
                  onChange={(e) => setCustomMantraText(e.target.value)}
                  placeholder="Escreva a prece, ponto cantado, salmo ou mantra..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#241738] mb-1">
                  Significado / Intenção Espiritual
                </label>
                <input
                  type="text"
                  value={customMantraMeaning}
                  onChange={(e) => setCustomMantraMeaning(e.target.value)}
                  placeholder="Ex: Promove paz interior, fé e proteção espiritual."
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CCE8] text-sm text-[#241738] focus:outline-none focus:border-[#6D3EC2]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setStationModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D8CCE8] text-xs font-medium text-[#5C4D73] hover:text-[#241738]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCustom || uploadingCustomImg}
                  className="px-5 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] disabled:opacity-60"
                >
                  {savingCustom
                    ? 'Salvando...'
                    : editingStationId
                      ? 'Salvar Alterações'
                      : 'Publicar Canal na Rádio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
