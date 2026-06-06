/** Top-level error boundary so one view's throw doesn't blank the whole panel. */

import React from 'react';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="p-4 text-sm">
          <p className="font-semibold text-red-600">Something went wrong.</p>
          <p className="text-gray-500 mt-1">{this.state.error.message}</p>
          <button
            className="mt-3 px-3 py-1.5 rounded bg-gray-200 dark:bg-gray-700 text-sm"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
