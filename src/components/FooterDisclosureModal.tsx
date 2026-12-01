import React, { useEffect } from 'react';
import { BookOpen, Globe, ShieldCheck, Sparkles, X } from 'lucide-react';
import { CelestialCrescentMark } from './SacredOrnaments';

export type FooterDisclosureTab = 'divulgacao' | 'google' | 'privacidade' | 'termos';

interface FooterDisclosureModalProps {
  initialTab: FooterDisclosureTab;
  onClose: () => void;
  onNavigateSection: (hash: string) => void;
}

const TABS: { id: FooterDisclosureTab; label: string }[] = [
  { id: 'divulgacao', label: 'Sobre & Divulgação' },
  { id: 'google', label: 'Participação Google' },
  { id: 'privacidade', label: 'Privacidade (LGPD)' },
  { id: 'termos', label: 'Termos de Uso' },
];

export const FooterDisclosureModal: React.FC<FooterDisclosureModalProps> = ({
  initialTab,
  onClose,
  onNavigateSection,
}) => {
  const [activeTab, setActiveTab] = React.useState<FooterDisclosureTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const jumpTo = (hash: string) => {
    onClose();
    onNavigateSection(hash);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#241738]/45 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Divulgação, Publicação e Participação Google — Cartomantes 24h"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-[#E3D9EE] rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#ECE4F5] bg-[#FAF7F2] flex items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium tracking-[0.16em] uppercase text-[#B07D16]">
              <CelestialCrescentMark className="w-3.5 h-3.5" />
              <span>Transparência, Publicação &amp; Divulgação</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#241738] mt-1">
              Cartomantes 24h · Informações Oficiais
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela informativa"
            className="p-2 rounded-lg text-[#5C4D73] hover:text-[#241738] hover:bg-[#EFE9F7] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div
          role="tablist"
          aria-label="Seções de divulgação e transparência"
          className="px-6 pt-3 pb-0 border-b border-[#ECE4F5] flex flex-wrap gap-2 bg-white"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#6D3EC2] text-[#6D3EC2]'
                    : 'border-transparent text-[#5C4D73] hover:text-[#241738]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Editorial Body */}
        <div className="p-6 md:p-7 overflow-y-auto space-y-5 text-sm text-[#5C4D73] leading-relaxed">
          {activeTab === 'divulgacao' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[#241738] font-display text-xl font-semibold">
                <Sparkles className="w-4 h-4 text-[#B07D16]" />
                <h3>Missão Editorial &amp; Divulgação do Portal</h3>
              </div>
              <p>
                O portal <strong>Cartomantes 24h</strong> é uma publicação digital brasileira dedicada
                à orientação espiritual, cartomancia, Tarot, Baralho Cigano, Runas, convivência
                comunitária e sintonização sonora multirreligiosa 24 horas por dia.
              </p>
              <div className="rounded-xl bg-[#FAF7F2] border border-[#E3D9EE] p-4 space-y-2 text-xs">
                <p className="font-semibold text-[#241738]">
                  Pilares de Publicação e Atendimento Transparente:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Valores exibidos com clareza:</strong> cada perfil apresenta os valores
                    oficiais para 1 Pergunta Objetiva, 3 Perguntas Objetivas e Jogo Completo antes
                    do atendimento por WhatsApp, Chat, Áudio ou Vídeo.
                  </li>
                  <li>
                    <strong>Rádio Sagrada Multirreligiosa:</strong> canais separados com respeito às
                    tradições de Umbanda, Candomblé, Espiritismo, Cristianismo, Mantras e Outras
                    Religiões.
                  </li>
                  <li>
                    <strong>Divulgação para profissionais e parceiros:</strong> cartomantes e
                    orientadores espirituais interessados em divulgar seu atendimento podem enviar
                    inscrição pela seção{' '}
                    <button
                      type="button"
                      onClick={() => jumpTo('#trabalhe-conosco')}
                      className="text-[#6D3EC2] font-semibold hover:underline"
                    >
                      Trabalhe Conosco
                    </button>
                    .
                  </li>
                </ul>
              </div>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => jumpTo('#cartomantes')}
                  className="px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
                >
                  Conhecer Cartomantes
                </button>
                <button
                  type="button"
                  onClick={() => jumpTo('#trabalhe-conosco')}
                  className="px-4 py-2 rounded-lg border border-[#D8CCE8] bg-white text-xs font-medium text-[#241738] hover:border-[#6D3EC2]"
                >
                  Divulgar / Trabalhe Conosco
                </button>
              </div>
            </div>
          )}

          {activeTab === 'google' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[#241738] font-display text-xl font-semibold">
                <Globe className="w-4 h-4 text-[#6D3EC2]" />
                <h3>Declaração de Participação Google, Publicação &amp; Anúncios</h3>
              </div>
              <p>
                Em conformidade com as boas práticas de transparência digital e divulgação web,
                informamos como o portal <strong>Cartomantes 24h</strong> participa e utiliza
                tecnologias do ecossistema Google para operar, autenticar contas, mensurar
                audiência e disponibilizar sua publicação online:
              </p>

              <div className="space-y-3 text-xs">
                <div className="rounded-xl bg-[#FAF8FC] border border-[#E3D9EE] p-4 space-y-1.5">
                  <p className="font-semibold text-[#241738]">
                    1. Publicação na Pesquisa Google &amp; Dados Estruturados
                  </p>
                  <p>
                    Este site utiliza metadados padronizados (OpenGraph, Schema.org{' '}
                    <code>WebApplication</code> e diretrizes <code>robots.txt</code>) para facilitar
                    a indexação orgânica correta e transparente nos resultados da Pesquisa Google.
                  </p>
                </div>

                <div className="rounded-xl bg-[#FAF8FC] border border-[#E3D9EE] p-4 space-y-1.5">
                  <p className="font-semibold text-[#241738]">
                    2. Infraestrutura Google Firebase &amp; Login Gmail
                  </p>
                  <p>
                    A autenticação via Google/Gmail, a proteção de sessão, o armazenamento em tempo
                    real (Cloud Firestore) e o envio de imagens utilizam infraestrutura segura do
                    Google Firebase.
                  </p>
                </div>

                <div className="rounded-xl bg-[#FAF8FC] border border-[#E3D9EE] p-4 space-y-1.5">
                  <p className="font-semibold text-[#241738]">
                    3. Google AdSense, Google Analytics &amp; Cookies de Anúncios
                  </p>
                  <p>
                    Este portal é habilitado para exibição de anúncios via{' '}
                    <strong>Google AdSense</strong> e medição via Google Analytics. Fornecedores
                    terceiros, incluindo o Google, utilizam cookies para veicular anúncios com base
                    em visitas anteriores do usuário a este ou a outros sites na web. Você pode
                    desativar a publicidade personalizada a qualquer momento nas Configurações de
                    Anúncios do Google.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'privacidade' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[#241738] font-display text-xl font-semibold">
                <ShieldCheck className="w-4 h-4 text-[#1C7C74]" />
                <h3>Política de Privacidade &amp; Proteção de Dados (LGPD)</h3>
              </div>
              <p>
                Respeitamos a privacidade de todos os visitantes e membros autenticados de acordo
                com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD):
              </p>
              <ul className="list-disc pl-5 space-y-2 text-xs">
                <li>
                  <strong>E-mails protegidos:</strong> endereços de e-mail usados no login via
                  Gmail ou senha nunca são exibidos publicamente nos perfis abertos da comunidade ou
                  nos cartões de membros.
                </li>
                <li>
                  <strong>Dados públicos opcionais:</strong> nome de exibição, foto de perfil, signo,
                  biografia e publicações com fotos/vídeos são exibidos conforme a escolha do
                  próprio usuário ao editar seu perfil.
                </li>
                <li>
                  <strong>Cookies de Publicidade (Google AdSense):</strong> o Google e seus
                  parceiros utilizam cookies e identificadores para exibir anúncios relevantes e
                  limitar repetições. O visitante pode gerenciar ou desativar cookies e anúncios
                  personalizados diretamente nas preferências do navegador ou de sua Conta Google.
                </li>
                <li>
                  <strong>Auditoria restrita:</strong> registros técnicos de sessão e moderação são
                  acessíveis exclusivamente aos administradores autorizados do portal para
                  segurança e suporte.
                </li>
                <li>
                  <strong>Controle local:</strong> favoritos da Rádio Sagrada e confirmação de
                  leitura de avisos ficam armazenados apenas no navegador do usuário e podem ser
                  limpos a qualquer momento.
                </li>
              </ul>
            </div>
          )}

          {activeTab === 'termos' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[#241738] font-display text-xl font-semibold">
                <BookOpen className="w-4 h-4 text-[#B07D16]" />
                <h3>Termos de Uso, Ética &amp; Responsabilidade</h3>
              </div>
              <ul className="list-disc pl-5 space-y-2 text-xs">
                <li>
                  <strong>Natureza espiritual e aconselhamento:</strong> as leituras de Tarot,
                  Baralho Cigano, Runas e orientações espirituais têm caráter reflexivo, cultural e
                  de bem-estar pessoal, não substituindo atendimento médico, psicológico,
                  psiquiátrico ou jurídico profissional.
                </li>
                <li>
                  <strong>Respeito multirreligioso:</strong> a comunidade e a Rádio Sagrada acolhem
                  todas as tradições com respeito mútuo. Conteúdos ofensivos, discriminatórios ou
                  ilícitos estão sujeitos à remoção imediata pela moderação.
                </li>
                <li>
                  <strong>Uso por maiores de 18 anos:</strong> a contratação de atendimentos e a
                  participação nos recursos de conexão do portal destinam-se a maiores de 18 anos.
                </li>
              </ul>
            </div>
          )}
        </div>

        {/* Footer Action */}
        <div className="px-6 py-4 border-t border-[#ECE4F5] bg-[#FAF7F2] flex items-center justify-between gap-3">
          <p className="text-[11px] text-[#5C4D73]">
            Portal Cartomantes 24h · Divulgação Digital Transparente
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#6D3EC2] text-white text-xs font-medium hover:bg-[#5B31A6]"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
