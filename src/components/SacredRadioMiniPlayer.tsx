import React from 'react';
import { Pause, Play, Radio, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { RadioStation } from '../data/radioStations';
import { SafeImage } from './SafeImage';

interface SacredRadioMiniPlayerProps {
  station: RadioStation;
  radioImageUrl?: string;
  isPlaying: boolean;
  isMuted: boolean;
  spectrumBars: number[];
  sleepSecondsLeft: number | null;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onPrev: () => void;
  onNext: () => void;
  onGoToRadio: () => void;
  onClose: () => void;
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const SacredRadioMiniPlayer: React.FC<SacredRadioMiniPlayerProps> = ({
  station,
  radioImageUrl,
  isPlaying,
  isMuted,
  spectrumBars,
  sleepSecondsLeft,
  onTogglePlay,
  onToggleMute,
  onPrev,
  onNext,
  onGoToRadio,
  onClose,
}) => {
  const thumbUrl = station.imageUrl || radioImageUrl;

  return (
    <aside
      aria-label="Reprodutor compacto da Rádio Sagrada"
      className="fixed bottom-20 sm:bottom-4 left-4 z-30 w-[calc(100vw-2rem)] max-w-[380px] parchment-surface border border-[#D8CCE8] rounded-xl px-3.5 py-2.5 shadow-[0_14px_34px_-14px_rgba(36,23,56,0.32)] flex items-center justify-between gap-2.5"
    >
      <button
        type="button"
        onClick={onGoToRadio}
        className="flex items-center gap-2.5 min-w-0 text-left group"
        title="Ir para a Rádio Sagrada"
      >
        <div className="relative w-9 h-9 rounded-lg bg-[#F3EEF9] border border-[#E3D9EE] overflow-hidden flex items-center justify-center shrink-0 text-[#6D3EC2]">
          {thumbUrl ? (
            <>
              <SafeImage
                src={thumbUrl}
                alt={station.name}
                className="w-full h-full object-cover"
                fallbackNode={<Radio className="w-4 h-4 text-[#6D3EC2]" />}
              />
              {isPlaying && (
                <span className="absolute inset-0 bg-[#241738]/45 flex items-end justify-center gap-[2px] pb-1.5">
                  {spectrumBars.slice(0, 4).map((val, idx) => (
                    <span
                      key={idx}
                      className="w-[2px] rounded-full bg-white transition-all duration-100"
                      style={{ height: `${Math.max(20, Math.round(val * 70))}%` }}
                    />
                  ))}
                </span>
              )}
            </>
          ) : isPlaying ? (
            <div className="flex items-end gap-[2px] h-3.5" aria-hidden="true">
              {spectrumBars.slice(0, 4).map((val, idx) => (
                <span
                  key={idx}
                  className="w-[2.5px] rounded-full bg-[#6D3EC2] transition-all duration-100"
                  style={{ height: `${Math.max(20, Math.round(val * 100))}%` }}
                />
              ))}
            </div>
          ) : (
            <Radio className="w-4 h-4" />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#241738] truncate group-hover:text-[#6D3EC2] transition-colors">
            {station.name}
          </p>
          <p className="text-[11px] text-[#5C4D73] truncate">
            {station.traditionDetail}
            {sleepSecondsLeft !== null ? ` · ${formatCountdown(sleepSecondsLeft)}` : ''}
          </p>
        </div>
      </button>

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Ativar som da rádio' : 'Silenciar rádio'}
          className="p-1.5 rounded-lg text-[#5C4D73] hover:text-[#241738] hover:bg-[#F3EEF9] transition-colors"
        >
          {isMuted ? <VolumeX className="w-3.5 h-3.5 text-[#9B2C2C]" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={onPrev}
          aria-label="Canal anterior"
          className="p-1.5 rounded-lg text-[#5C4D73] hover:text-[#241738] hover:bg-[#F3EEF9] transition-colors"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pausar rádio' : 'Reproduzir rádio'}
          className="w-8 h-8 mx-0.5 rounded-lg bg-[#6D3EC2] text-white flex items-center justify-center hover:bg-[#5B31A6] transition-colors"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
        </button>
        <button
          type="button"
          onClick={onNext}
          aria-label="Próximo canal"
          className="p-1.5 rounded-lg text-[#5C4D73] hover:text-[#241738] hover:bg-[#F3EEF9] transition-colors"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar reprodutor"
          className="p-1.5 rounded-lg text-[#8E7FA5] hover:text-[#241738] hover:bg-[#F3EEF9] transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </aside>
  );
};
