// ErrorBoundary — catch render errors, show recoverable fallback.
import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { if (import.meta.env.DEV) console.error('ErrorBoundary', error, info); }
  render() {
    if (this.state.error) {
      return (
        <div className="m-4 rounded-xl border border-red-300 bg-red-50 dark:bg-red-900/30 p-6 text-red-800 dark:text-red-200">
          <h2 className="text-lg font-bold">Something went wrong</h2>
          <p className="mt-1 text-sm">{String(this.state.error.message || this.state.error)}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => this.setState({ error: null })} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Try again</button>
            <a href="/" className="rounded-lg border border-red-400 px-4 py-2 text-sm font-semibold hover:bg-red-100 dark:hover:bg-red-900/40">Back to dashboard</a>
          </div>
          <p className="mt-3 text-xs opacity-80">If this keeps happening, use “Reset demo data” in the top bar to restore the default grid.</p>
        </div>
      );
    }
    return this.props.children;
  }
}

