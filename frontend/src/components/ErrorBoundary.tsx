import React from 'react';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<React.PropsWithChildren, State> {
  constructor(props: React.PropsWithChildren) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('CloudHospital UI error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="bg-white rounded-xl border border-red-200 shadow-sm p-6 max-w-2xl w-full">
            <h2 className="text-lg font-bold text-red-700">Something broke on this page</h2>
            <p className="text-sm text-slate-600 mt-1">
              The screen could not be rendered. Your data is safe. Try again, or go back to the dashboard.
            </p>
            <pre className="mt-3 text-xs bg-red-50 text-red-700 p-3 rounded-lg overflow-auto max-h-64 whitespace-pre-wrap">
              {String(this.state.error.stack || this.state.error.message || this.state.error)}
            </pre>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold"
              >
                Try again
              </button>
              <a href="/" className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700">
                Go to Dashboard
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}