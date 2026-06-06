/**
 * Tests for TeamView (src/ui/views/TeamView.tsx).
 *
 * Covers: P2 gated UI (buttons disabled/pointer-events-none), zero-knowledge
 * caveat text, heading.
 */

import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TeamView } from '@/ui/views/TeamView';

describe('TeamView: renders P2 gated UI', () => {
  it('shows the heading "Team (coming later)"', () => {
    render(<TeamView />);
    expect(screen.getByRole('heading', { name: /Team \(coming later\)/i })).toBeInTheDocument();
  });

  it('shows the zero-knowledge caveat text', () => {
    render(<TeamView />);
    expect(screen.getByText(/zero-knowledge sync/i)).toBeInTheDocument();
  });

  it('shows the P2 gated message', () => {
    render(<TeamView />);
    expect(screen.getByText(/P2 feature/i)).toBeInTheDocument();
  });

  it('the action buttons are wrapped in a pointer-events-none / opacity container', () => {
    render(<TeamView />);
    // The buttons exist in the DOM but their container has pointer-events-none.
    const signInBtn = screen.getByRole('button', { name: /Sign in with Google/i });
    expect(signInBtn).toBeInTheDocument();
    // The parent div has opacity-50 and pointer-events-none.
    const wrapper = signInBtn.closest('div');
    expect(wrapper?.className).toMatch(/pointer-events-none/);
    expect(wrapper?.className).toMatch(/opacity-50/);
  });

  it('the zero-knowledge note mentions authorized teammate', () => {
    render(<TeamView />);
    expect(screen.getByText(/authorized teammate/i)).toBeInTheDocument();
  });
});
