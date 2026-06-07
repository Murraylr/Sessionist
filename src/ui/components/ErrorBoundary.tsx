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
      // Render only the error *name*, never its message — a thrown error could
      // embed a cookie/storage value, which must not be painted to the DOM
      // (PRD §14.3). The full error is available in the console for debugging.
      return (
        <div className="p-4 text-sm">
          <p className="font-semibold text-red-600">Something went wrong.</p>
          <p className="text-gray-500 mt-1">
            An unexpected error occurred ({this.state.error.name}). Try again.
          </p>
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
