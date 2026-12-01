import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'Ocorreu uma instabilidade espiritual inesperada.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.includes('Quota exceeded')) {
          readable =
            'O limite diário gratuito do banco de dados foi atingido. O acesso será restabelecido amanhã.';
        } else if (parsed.error.includes('Missing or insufficient permissions')) {
          readable =
            'Permissão insuficiente para acessar este registro. Verifique se você está autenticado com seu Gmail verificado.';
        } else {
          readable = parsed.error;
        }
      }
    } catch {
      // Keep raw message if not JSON
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen sanctuary-aura-bg flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E3D9EE] rounded-2xl p-8 text-center">
            <p className="text-xs tracking-[0.2em] uppercase text-[#B07D16] font-medium mb-3">
              Cartomantes 24h
            </p>
            <h2 className="font-display text-3xl font-semibold text-[#241738] mb-3">
              Proteção do Santuário Ativada
            </h2>
            <p className="text-sm text-[#5C4D73] leading-relaxed mb-6">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-6 py-2.5 rounded-lg bg-[#6D3EC2] text-white text-sm font-medium hover:bg-[#5B31A6] transition-colors whitespace-nowrap"
            >
              Recarregar Santuário
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
