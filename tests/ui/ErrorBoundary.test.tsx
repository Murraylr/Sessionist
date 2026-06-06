/**
 * Dedicated tests for ErrorBoundary (src/ui/components/ErrorBoundary.tsx).
 *
 * PRD §14.3: the fallback MUST render only error.name, never error.message,
 * because a thrown error can embed a cookie or storage value that must not
 * be painted to the DOM. The "Try again" button resets error state.
 *
 * Mutation-hardened against:
 *   MEB1: fallback renders error.message instead of error.name
 *   MEB2: "Try again" is missing or does not reset state
 *   MEB3: children are not rendered when there is no error
 *   MEB4: a token/cookie embedded in error.message leaks to DOM
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ErrorBoundary } from '@/ui/components/ErrorBoundary';
import { resetStore } from './helpers';

beforeEach(() => {
  resetStore();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

// ---------------------------------------------------------------------------
// Fallback renders — name not message (§14.3)
// ---------------------------------------------------------------------------

describe('ErrorBoundary: fallback renders error.name, not error.message (§14.3)', () => {
  // MEB1: main regression guard — error.name shown, error.message NOT shown.
  it('renders "Something went wrong" and shows error.name in parentheses', () => {
    function Bomb() {
      throw new Error('secret-value');
    }
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    // "Error" is the name; it should appear in the parenthetical.
    expect(screen.getByText(/\(Error\)/i)).toBeInTheDocument();
  });

  // MEB4: cookie-like error.message must NOT reach the DOM.
  it('does NOT render error.message when it contains a cookie/token (MEB4)', () => {
    function Bomb() {
      throw new Error('cookie=eyJsecret');
    }
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.queryByText(/eyJsecret/)).not.toBeInTheDocument();
    expect(screen.queryByText(/cookie=/)).not.toBeInTheDocument();
  });

  it('renders error.name for a TypeError (not the message)', () => {
    function Bomb() {
      throw new TypeError('Cannot read property of undefined');
    }
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    // TypeError is the .name; "Cannot read" is the .message.
    expect(screen.getByText(/TypeError/i)).toBeInTheDocument();
    expect(screen.queryByText(/Cannot read property/i)).not.toBeInTheDocument();
  });

  it('renders error.name for a RangeError (not the message)', () => {
    function Bomb() {
      throw new RangeError('stack overflow');
    }
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/RangeError/i)).toBeInTheDocument();
    expect(screen.queryByText(/stack overflow/)).not.toBeInTheDocument();
  });

  it('renders a generic "unexpected error" note in the copy', () => {
    function Bomb() {
      throw new Error('whatever');
    }
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/unexpected error/i)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// "Try again" recovery (MEB2)
// ---------------------------------------------------------------------------

describe('ErrorBoundary: "Try again" button resets error state', () => {
  it('renders the "Try again" button in the fallback', () => {
    function Bomb() {
      throw new Error('boom');
    }
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('button', { name: /Try again/i })).toBeInTheDocument();
  });

  it('"Try again" click resets the boundary so children can re-render', async () => {
    let shouldThrow = true;
    function MaybeBomb() {
      if (shouldThrow) throw new Error('transient');
      return <span>all-clear</span>;
    }
    const user = userEvent.setup();
    const { rerender } = render(
      <ErrorBoundary>
        <MaybeBomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: /Try again/i }));
    rerender(
      <ErrorBoundary>
        <MaybeBomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText('all-clear')).toBeInTheDocument();
    expect(screen.queryByText(/Something went wrong/i)).not.toBeInTheDocument();
  });

  it('"Try again" does not navigate away — stays in the same subtree', async () => {
    let fail = true;
    function Toggler() {
      if (fail) throw new Error('fail');
      return <p>recovered content</p>;
    }
    const user = userEvent.setup();
    const { rerender } = render(
      <ErrorBoundary>
        <Toggler />
      </ErrorBoundary>,
    );
    fail = false;
    await user.click(screen.getByRole('button', { name: /Try again/i }));
    rerender(
      <ErrorBoundary>
        <Toggler />
      </ErrorBoundary>,
    );
    expect(screen.getByText('recovered content')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Normal render — no error (MEB3)
// ---------------------------------------------------------------------------

describe('ErrorBoundary: renders children normally when no error', () => {
  it('renders child content when no error is thrown (MEB3)', () => {
    render(
      <ErrorBoundary>
        <span>safe content</span>
      </ErrorBoundary>,
    );
    expect(screen.getByText('safe content')).toBeInTheDocument();
  });

  it('does NOT show the fallback when children render successfully', () => {
    render(
      <ErrorBoundary>
        <p>fine</p>
      </ErrorBoundary>,
    );
    expect(screen.queryByText(/Something went wrong/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again/i })).not.toBeInTheDocument();
  });
});
