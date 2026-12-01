import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Loader2,
  MessageCircleQuestion,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import {
  CartomanteProfile,
  CartomanteSpecialty,
  SitePricingSettings,
} from '../data/mysticData';
import { formatBRL } from '../utils/imageResize';
import { SafeImage } from './SafeImage';

export interface SupportActionSuggestion {
  label: string;
  actionType: 'scroll_section' | 'filter_specialty';
  target: string;
}

interface SupportMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  recommendedSpecialistIds?: string[];
  suggestedActions?: SupportActionSuggestion[];
}

interface SupportChatWidgetProps {
  cartomantes: CartomanteProfile[];
  pricing: SitePricingSettings;
  raiseForNotificationBar?: boolean;
  onSelectSpecialist: (guideId: string) => void;
  onFilterSpecialty: (specialty: CartomanteSpecialty) => void;
  onNavigateSection: (hash: string) => void;
}

const QUICK_PROMPTS = [
  'Como funciona o pagamento via PIX?',
  'Quais pacotes por minutos existem?',
  'Qual especialista está online para Tarot no amor?',
  'Quando a chamada de vídeo é liberada?',
];

const SPECIALIST_STATUS_TEXT: Record<NonNullable<CartomanteProfile['statusBadge']>, string> = {
  online: 'Online agora',
  em_consulta: 'Em atendimento',
  indisponivel: 'Indisponível',
};

const INITIAL_WELCOME_MESSAGE: SupportMessage = {
  id: 'welcome',
  role: 'assistant',
  text: 'Olá! Sou o Guia de Suporte do Cartomantes 24h. Posso tirar dúvidas sobre pacotes, pagamento via PIX, liberação da sala ou indicar especialistas ideais antes da sua consulta oficial.',
};

export const SupportChatWidget: React.FC<SupportChatWidgetProps> = ({
  cartomantes,
  pricing,
  raiseForNotificationBar = false,
  onSelectSpecialist,
  onFilterSpecialty,
  onNavigateSection,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<SupportMessage[]>([INITIAL_WELCOME_MESSAGE]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const cartomanteById = useMemo(() => {
    const map = new Map<string, CartomanteProfile>();
    cartomantes.forEach((guide) => {
      map.set(guide.id, guide);
    });
    return map;
  }, [cartomantes]);

  const specialistPayload = useMemo(
    () =>
      cartomantes.slice(0, 40).map((g) => ({
        id: g.id,
        name: g.name,
        specialty: g.specialty,
        title: g.title,
        experience: g.experience,
        statusBadge: g.statusBadge || 'online',
        pricePerMinuteBRL: g.pricePerMinuteBRL,
        emailConsultationPriceBRL: g.emailConsultationPriceBRL,
        singleQuestionPrice: g.singleQuestionPrice,
        threeQuestionsPrice: g.threeQuestionsPrice,
        fullReadingPrice: g.fullReadingPrice,
        supportsChat: g.supportsChat,
        supportsAudio: g.supportsAudio,
        supportsVideo: g.supportsVideo,
        supportsEmail: g.supportsEmail !== false,
        modalities: g.modalities,
        description: g.description,
      })),
    [cartomantes]
  );

  useEffect(() => {
    if (!isOpen) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 80);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const sendMessage = async (rawText: string, isRetry = false) => {
    const trimmed = rawText.trim().slice(0, 1000);
    if (!trimmed || loading) return;

    setErrorMsg(null);
    setLastFailedPrompt(null);

    let nextHistory: SupportMessage[];
    if (isRetry && messages[messages.length - 1]?.role === 'user') {
      nextHistory = messages;
    } else {
      const userMessage: SupportMessage = {
        id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        role: 'user',
        text: trimmed,
      };
      nextHistory = [...messages, userMessage];
      setMessages(nextHistory);
      setDraft('');
    }

    setLoading(true);
    try {
      const apiMessages = nextHistory
        .filter((msg) => msg.id !== 'welcome')
        .map((msg) => ({
          role: msg.role,
          text: msg.text,
        }));

      const response = await fetch('/api/support-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          specialists: specialistPayload,
          pricing,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        reply?: string;
        recommendedSpecialistIds?: string[];
        suggestedActions?: SupportActionSuggestion[];
        error?: string;
      };

      if (!response.ok || !data.reply) {
        throw new Error(
          data.error || 'Não foi possível conectar ao atendimento automático no momento.'
        );
      }

      const assistantMessage: SupportMessage = {
        id: `assistant_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        role: 'assistant',
        text: data.reply,
        recommendedSpecialistIds: Array.isArray(data.recommendedSpecialistIds)
          ? data.recommendedSpecialistIds
          : [],
        suggestedActions: Array.isArray(data.suggestedActions) ? data.suggestedActions : [],
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Erro ao consultar o guia automático. Tente novamente.';
      setErrorMsg(message);
      setLastFailedPrompt(trimmed);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setMessages([INITIAL_WELCOME_MESSAGE]);
    setDraft('');
    setErrorMsg(null);
    setLastFailedPrompt(null);
  };

  const handleActionClick = (action: SupportActionSuggestion) => {
    if (action.actionType === 'filter_specialty') {
      onFilterSpecialty(action.target as CartomanteSpecialty);
      setIsOpen(false);
      return;
    }
    onNavigateSection(action.target);
    setIsOpen(false);
  };

  const handlePickSpecialist = (guideId: string) => {
    onSelectSpecialist(guideId);
    setIsOpen(false);
  };

  const bottomPositionClass = raiseForNotificationBar ? 'bottom-20' : 'bottom-5';

  return (
    <div
      className={`fixed right-5 ${bottomPositionClass} z-40 flex flex-col items-end`}
      aria-live="polite"
    >
      {isOpen && (
        <section
          aria-label="Chat de suporte automatizado"
          className="mb-3 w-[calc(100vw-2rem)] sm:w-[400px] h-[min(78vh,580px)] rounded-2xl bg-white dark:bg-[#171026] border border-[#D8CCE8] dark:border-[#32244D] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <header className="px-4 py-3.5 bg-[#160E24] text-white border-b border-white/12 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#6D3EC2] border border-[#E6B85C]/45 flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4 text-[#F5D58E]" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold leading-tight text-white truncate">
                  Guia do Santuário
                </h2>
                <p className="text-[11px] text-[#D6C9EA] truncate">
                  Triagem automática · Não substitui consulta oficial
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                title="Reiniciar conversa"
                aria-label="Reiniciar conversa"
                className="p-2 rounded-lg text-[#D6C9EA] hover:text-white hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Fechar suporte"
                aria-label="Fechar suporte"
                className="p-2 rounded-lg text-[#D6C9EA] hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#FAF8FC] dark:bg-[#120C1E]">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const recommendedGuides = (msg.recommendedSpecialistIds || [])
                .map((id) => cartomanteById.get(id))
                .filter((guide): guide is CartomanteProfile => Boolean(guide));

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-2`}
                >
                  <div
                    className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                      isUser
                        ? 'bg-[#6D3EC2] text-white'
                        : 'bg-white dark:bg-[#1C142E] text-[#241738] dark:text-[#F3EDF9] border border-[#E3D9EE] dark:border-[#32244D]'
                    }`}
                  >
                    {msg.text}
                  </div>

                  {/* Recommended Specialist Cards */}
                  {!isUser && recommendedGuides.length > 0 && (
                    <div className="w-full space-y-2">
                      {recommendedGuides.map((guide) => {
                        const statusText =
                          SPECIALIST_STATUS_TEXT[guide.statusBadge || 'online'];
                        const channelSummary = [
                          guide.supportsChat ? 'Chat' : '',
                          guide.supportsAudio ? 'Áudio' : '',
                          guide.supportsVideo ? 'Vídeo (Jogo Completo)' : '',
                          guide.supportsEmail !== false ? 'E-mail' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ');

                        return (
                          <div
                            key={guide.id}
                            className="rounded-xl bg-white dark:bg-[#1C142E] border border-[#D8CCE8] dark:border-[#433266] p-3 space-y-2"
                          >
                            <div className="flex items-start gap-2.5">
                              {guide.photoURL ? (
                                <SafeImage
                                  src={guide.photoURL}
                                  alt={guide.name}
                                  className="w-10 h-10 rounded-full object-cover border border-[#D8CCE8] shrink-0"
                                  fallbackNode={
                                    <div className="w-10 h-10 rounded-full bg-[#6D3EC2] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                                      {guide.initials}
                                    </div>
                                  }
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-full bg-[#6D3EC2] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                                  {guide.initials}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-[#241738] dark:text-white truncate">
                                  {guide.name}
                                </p>
                                <p className="text-xs text-[#5C4D73] dark:text-[#C9BDD9]">
                                  <span>{guide.specialty}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span className="text-[#1C7C74] dark:text-[#4FD1C5] font-medium">
                                    {statusText}
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  <span className="font-mono tabular-nums">
                                    {formatBRL(guide.pricePerMinuteBRL)}/min
                                  </span>
                                </p>
                                {channelSummary && (
                                  <p className="text-[11px] text-[#7D6E96] dark:text-[#B0A1C8] mt-0.5 truncate">
                                    {channelSummary}
                                  </p>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handlePickSpecialist(guide.id)}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-semibold hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
                            >
                              <span>Selecionar Especialista</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Suggested Action Buttons */}
                  {!isUser && msg.suggestedActions && msg.suggestedActions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {msg.suggestedActions.map((action, idx) => (
                        <button
                          key={`${action.target}_${idx}`}
                          type="button"
                          onClick={() => handleActionClick(action)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white dark:bg-[#221838] border border-[#D8CCE8] dark:border-[#433266] text-xs font-medium text-[#6D3EC2] dark:text-[#D2B8FF] hover:border-[#6D3EC2] transition-colors whitespace-nowrap"
                        >
                          <span>{action.label}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Quick Starter Questions */}
            {messages.length === 1 && !loading && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7D6E96] dark:text-[#B0A1C8]">
                  Perguntas Frequentes
                </p>
                <div className="flex flex-col gap-1.5">
                  {QUICK_PROMPTS.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      onClick={() => sendMessage(promptText)}
                      className="text-left px-3 py-2 rounded-xl bg-white dark:bg-[#1C142E] border border-[#E3D9EE] dark:border-[#32244D] text-xs font-medium text-[#241738] dark:text-[#EAE2F8] hover:border-[#6D3EC2] hover:text-[#6D3EC2] dark:hover:text-[#D2B8FF] transition-colors"
                    >
                      {promptText}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {loading && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#1C142E] border border-[#E3D9EE] dark:border-[#32244D] text-xs text-[#5C4D73] dark:text-[#C9BDD9]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#6D3EC2]" />
                  <span>Consultando catálogo e orientações...</span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl bg-[#FDF2F2] dark:bg-[#2B1419] border border-[#F5C6CB] dark:border-[#6E2C36] p-3 text-xs text-[#9B2C2C] dark:text-[#FCA5A5] space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">{errorMsg}</p>
                </div>
                {lastFailedPrompt && (
                  <button
                    type="button"
                    onClick={() => sendMessage(lastFailedPrompt, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#9B2C2C] text-white text-xs font-medium hover:opacity-90 transition-opacity"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Tentar novamente</span>
                  </button>
                )}
              </div>
            )}

            <div ref={listEndRef} />
          </div>

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(draft);
            }}
            className="p-3 bg-white dark:bg-[#171026] border-t border-[#E3D9EE] dark:border-[#32244D] flex items-end gap-2 shrink-0"
          >
            <textarea
              ref={inputRef}
              rows={1}
              maxLength={1000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(draft);
                }
              }}
              placeholder="Pergunte sobre PIX, pacotes ou especialistas..."
              aria-label="Digite sua dúvida para o suporte"
              className="flex-1 resize-none rounded-xl bg-[#FAF8FC] dark:bg-[#1C142E] border border-[#D8CCE8] dark:border-[#32244D] px-3 py-2.5 text-sm text-[#241738] dark:text-[#F3EDF9] placeholder:text-[#7D6E96] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]"
            />
            <button
              type="submit"
              disabled={loading || !draft.trim()}
              aria-label="Enviar dúvida"
              className="h-10 px-3.5 rounded-xl bg-[#6D3EC2] text-white inline-flex items-center justify-center gap-1.5 text-xs font-semibold hover:bg-[#5B31A6] disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Enviar</span>
            </button>
          </form>
        </section>
      )}

      {/* Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Fechar chat de suporte' : 'Abrir suporte e guia de especialistas'}
        className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#6D3EC2] text-white border border-[#E6B85C]/45 shadow-lg hover:bg-[#5B31A6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6B85C] transition-colors whitespace-nowrap shrink-0"
      >
        {isOpen ? (
          <>
            <X className="w-4 h-4 shrink-0" />
            <span className="text-xs font-semibold">Fechar Suporte</span>
          </>
        ) : (
          <>
            <MessageCircleQuestion className="w-4 h-4 text-[#F5D58E] shrink-0" />
            <span className="text-xs font-semibold">Suporte &amp; Guia</span>
          </>
        )}
      </button>
    </div>
  );
};
