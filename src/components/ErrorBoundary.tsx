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
    return {
      hasError: true,
      message: error?.message || 'Erro inesperado durante a execução.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Poiseuille Studio ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#07090E] p-6">
          <div className="max-w-md w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 space-y-4">
            <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Ocorreu um erro na estação de cálculo
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 break-words font-mono bg-slate-50 dark:bg-slate-900 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 dark:bg-cyan-600 text-white hover:opacity-90"
            >
              Restaurar aplicativo
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
