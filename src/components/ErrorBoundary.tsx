import React, { Component, ErrorInfo, ReactNode } from 'react';
import { signOut } from 'firebase/auth';
import { AlertTriangle, LogOut, RefreshCw } from 'lucide-react';
import { auth } from '../firebase';
import { getStoredLanguage } from '../utils/i18n';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('LahoreTask ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const isUr = getStoredLanguage() === 'ur';
      let friendly = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed && typeof parsed.error === 'string') {
          const pathSuffix = parsed.path ? ` on ${parsed.path}` : '';
          friendly = `Database access error (${parsed.operationType || 'operation'}${pathSuffix}): ${parsed.error}`;
        }
      } catch {
        // Keep raw message
      }

      return (
        <div className="min-h-screen bg-[#06070A] flex items-center justify-center p-6 text-white">
          <div className="max-w-md w-full bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/40 p-8 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/50 flex items-center justify-center mx-auto mb-4 text-[#D4AF37]">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-bold text-white">
              {isUr ? 'Rabta Masla — Dobara Koshish Karein' : 'Connection Issue'}
            </h1>
            <p className="mt-2 text-sm text-slate-300 break-words">{friendly}</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{isUr ? 'App Dobara Kholein' : 'Reload App'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void signOut(auth)
                    .catch(() => undefined)
                    .finally(() => window.location.reload());
                }}
                className="min-h-[46px] px-5 py-2.5 rounded-xl border border-white/25 hover:bg-white/10 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <LogOut className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'Sign out' : 'Sign out'}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
