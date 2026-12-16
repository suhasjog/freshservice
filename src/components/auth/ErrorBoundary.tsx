import React from 'react';
import {AlertTriangle, RotateCcw} from 'lucide-react';
import type {FirestoreErrorInfo} from '../../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  firestoreInfo: FirestoreErrorInfo | null;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: '', firestoreInfo: null};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let firestoreInfo: FirestoreErrorInfo | null = null;
    try {
      const parsed = JSON.parse(error.message) as Partial<FirestoreErrorInfo>;
      if (parsed && typeof parsed.operationType === 'string' && typeof parsed.error === 'string') {
        firestoreInfo = parsed as FirestoreErrorInfo;
      }
    } catch {
      // Standard runtime error
    }
    return {
      hasError: true,
      message: firestoreInfo
        ? firestoreInfo.error.toLowerCase().includes('permission')
          ? 'Your account does not have permission to perform this action or view this record.'
          : 'A database error occurred while loading FreshOps Analytics.'
        : 'Something went wrong while rendering the workspace.',
      firestoreInfo,
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-md-bg text-md-on-surface flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-md-surface-lowest border border-md-outline-variant/75 rounded-3xl p-8 space-y-5">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-6 h-6 text-md-error shrink-0" />
            <h1 className="text-lg font-display font-semibold text-md-on-surface">
              Unable to continue
            </h1>
          </div>
          <p className="text-sm text-md-on-surface-variant leading-relaxed">{this.state.message}</p>
          {this.state.firestoreInfo && (
            <details className="text-xs text-md-on-surface-variant border-t border-md-outline-variant/60 pt-3">
              <summary className="cursor-pointer font-medium hover:text-md-on-surface">
                Technical details
              </summary>
              <pre className="mt-2 p-3 rounded-xl bg-md-surface-low font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-all">
                {`${this.state.firestoreInfo.operationType.toUpperCase()} ${this.state.firestoreInfo.path ?? ''}\n${this.state.firestoreInfo.error}`}
              </pre>
            </details>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 transition-all cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Reload workspace
          </button>
        </div>
      </div>
    );
  }
}
