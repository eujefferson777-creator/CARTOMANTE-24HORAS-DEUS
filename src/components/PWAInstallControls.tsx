import React, { useEffect, useState } from 'react';
import { Download, MonitorSmartphone, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  variant?: 'header' | 'footer';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);

  useEffect(() => {
    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }
  }, []);

  useEffect(() => {
    if (!guideOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGuideOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [guideOpen]);

  // Already running in installed standalone app mode
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={handleClick}
          title="Instalar Cartomantes 24h como aplicativo no celular ou computador"
          aria-label="Instalar aplicativo"
          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 sm:px-3 py-2 rounded-lg border border-[#1C7C74]/40 bg-[#EDF7F5] text-xs font-medium text-[#1C7C74] hover:border-[#1C7C74] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C7C74] transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden xl:inline">Instalar App</span>
          <span className="hidden sm:inline xl:hidden">App</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C7C74] hover:underline transition-colors text-left"
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>Instalar como Aplicativo (Celular e PC)</span>
        </button>
      )}

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#241738]/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Como instalar o aplicativo Cartomantes 24h"
        >
          <div className="w-full max-w-md parchment-surface border border-[#E3D9EE] rounded-2xl p-6 shadow-2xl relative my-auto">
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              aria-label="Fechar guia de instalação"
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white border border-[#D8CCE8] text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 pr-8">
              <img
                src="/pwa-192x192.png"
                alt="Ícone do app Cartomantes 24h"
                className="w-12 h-12 rounded-xl border border-[#D8CCE8] shrink-0 object-cover"
              />
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#B07D16]">
                  Aplicativo Instalável (PWA)
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#241738]">
                  Cartomantes 24h no seu Aparelho
                </h3>
              </div>
            </div>

            {isIOS ? (
              <div className="mt-5 space-y-3 text-xs text-[#5C4D73] leading-relaxed">
                <p className="font-medium text-[#241738]">
                  Para instalar no iPhone ou iPad (Safari):
                </p>
                <ol className="space-y-2 list-decimal list-inside">
                  <li>
                    Toque no botão{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[#6D3EC2]">
                      <Share className="w-3.5 h-3.5 inline" /> Compartilhar
                    </span>{' '}
                    na barra do Safari.
                  </li>
                  <li>
                    Role para baixo e toque em{' '}
                    <strong className="text-[#241738]">Adicionar à Tela de Início</strong>.
                  </li>
                  <li>
                    Confirme tocando em <strong className="text-[#241738]">Adicionar</strong> no
                    canto superior direito.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="mt-5 space-y-3 text-xs text-[#5C4D73] leading-relaxed">
                <p>
                  O portal já está configurado como aplicativo instalável (PWA), com ícone próprio
                  na tela inicial e abertura em janela dedicada.
                </p>
                <div className="rounded-xl bg-white border border-[#E3D9EE] p-3.5 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-[#241738]">
                    <Smartphone className="w-4 h-4 text-[#6D3EC2] shrink-0" />
                    <span>No Celular (Android · Chrome)</span>
                  </div>
                  <p>
                    Toque no menu <strong>⋮</strong> do navegador e escolha{' '}
                    <strong>Instalar aplicativo</strong> ou{' '}
                    <strong>Adicionar à tela inicial</strong>.
                  </p>
                </div>
                <div className="rounded-xl bg-white border border-[#E3D9EE] p-3.5 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-[#241738]">
                    <MonitorSmartphone className="w-4 h-4 text-[#1C7C74] shrink-0" />
                    <span>No Computador (Chrome / Edge)</span>
                  </div>
                  <p>
                    Clique no ícone de instalação na lateral direita da barra de endereço ou no
                    menu do navegador em <strong>Instalar Cartomantes 24h</strong>.
                  </p>
                </div>
                {isInIframe && (
                  <p className="text-[11px] text-[#8C5F0B] bg-[#FDF8EC] border border-[#E8D5A7] rounded-lg px-3 py-2">
                    Você está visualizando dentro de uma janela incorporada; ao abrir o endereço do
                    site diretamente na aba do navegador, o botão automático de instalação aparece na
                    hora.
                  </p>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="mt-5 w-full py-2.5 rounded-xl bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6] transition-colors"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-[#E8D5A7] bg-[#FDF8EC] px-3.5 py-2 text-xs font-medium text-[#7D5710] shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#B07D16] shrink-0" />
      <span>Modo Offline — Conteúdo em cache ativo</span>
    </div>
  );
};
