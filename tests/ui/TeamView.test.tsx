/**
 * Tests for TeamView (src/ui/views/TeamView.tsx).
 *
 * Covers: P2 gated UI (buttons disabled/pointer-events-none), zero-knowledge
 * caveat text, heading.
 *
 * Mutation-hardened against:
 *   M1: opacity-50 class removed from wrapper (buttons appear fully active)
 *   M2: pointer-events-none removed (buttons become clickable)
 *   M3: zero-knowledge caveat text missing or changed
 *   M4: heading changed or missing
 *   M5: P2 gated message missing (feature looks available)
 *   M6: authorized-teammate caveat removed (misleads about zero-knowledge guarantee)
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

  // M2: pointer-events-none must be present so buttons cannot be clicked.
  it('the action buttons are wrapped in a pointer-events-none / opacity container', () => {
    render(<TeamView />);
    const signInBtn = screen.getByRole('button', { name: /Sign in with Google/i });
    expect(signInBtn).toBeInTheDocument();
    // The parent div has opacity-50 and pointer-events-none.
    const wrapper = signInBtn.closest('div');
    expect(wrapper?.className).toMatch(/pointer-events-none/);
    expect(wrapper?.className).toMatch(/opacity-50/);
  });

  // M1: opacity-50 specifically must be present (not just any opacity class).
  it('wrapper has opacity-50 class (not removed)', () => {
    render(<TeamView />);
    const signInBtn = screen.getByRole('button', { name: /Sign in with Google/i });
    const wrapper = signInBtn.closest('div');
    expect(wrapper?.className).toContain('opacity-50');
  });

  // M2: pointer-events-none specifically must be present.
  it('wrapper has pointer-events-none class (not removed)', () => {
    render(<TeamView />);
    const createBtn = screen.getByRole('button', { name: /Create a shared vault/i });
    const wrapper = createBtn.closest('div');
    expect(wrapper?.className).toContain('pointer-events-none');
  });

  // M6: the caveat about authorized teammates must remain for honest UX.
  it('the zero-knowledge note mentions authorized teammate', () => {
    render(<TeamView />);
    expect(screen.getByText(/authorized teammate/i)).toBeInTheDocument();
  });

  // M3: caveat must clarify that zero-knowledge stops server reading, not teammate exporting.
  it('clarifies that zero-knowledge does not stop an authorized teammate from exporting', () => {
    render(<TeamView />);
    expect(screen.getByText(/cannot stop an authorized teammate/i)).toBeInTheDocument();
  });

  // M5: explicit check that validation gates are mentioned.
  it('mentions "validation gates" or install/activation demand', () => {
    render(<TeamView />);
    // The P2 copy mentions "proves install, activation, and Pro-conversion demand"
    expect(screen.getByText(/Pro-conversion demand/i)).toBeInTheDocument();
  });

  it('shows all three gated action buttons', () => {
    render(<TeamView />);
    expect(screen.getByRole('button', { name: /Sign in with Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create a shared vault/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Invite a teammate/i })).toBeInTheDocument();
  });

  // All three buttons must share the same wrapper (same pointer-events-none block).
  it('all gated buttons are in the same wrapper div', () => {
    render(<TeamView />);
    const signIn = screen.getByRole('button', { name: /Sign in with Google/i });
    const createVault = screen.getByRole('button', { name: /Create a shared vault/i });
    const invite = screen.getByRole('button', { name: /Invite a teammate/i });
    expect(signIn.closest('div')).toBe(createVault.closest('div'));
    expect(signIn.closest('div')).toBe(invite.closest('div'));
  });
});
