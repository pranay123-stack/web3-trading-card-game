import { getCard } from '@aetherforge/cards';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CardBack, GameCard } from './GameCard';

describe('GameCard', () => {
  it('renders the printed cost, attack and health', () => {
    const card = getCard(8); // Bulwark Colossus, 6-cost 5/8
    render(<GameCard card={card} />);
    expect(screen.getByText(card.name)).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
  });

  /** On the board a creature shows its *current* stats, not what was printed. */
  it('prefers overridden stats over the card definition', () => {
    render(<GameCard card={8} attack={9} health={2} maxHealth={8} cost={3} />);
    expect(screen.getByText('9')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('accepts a card id as well as a definition', () => {
    render(<GameCard card={1} />);
    expect(screen.getByText('Wandering Scout')).toBeInTheDocument();
  });

  it('describes itself to assistive technology', () => {
    render(<GameCard card={8} />);
    const element = screen.getByRole('img');
    expect(element).toHaveAccessibleName(
      /Bulwark Colossus.*rare creature.*cost 6.*5 attack.*8 health/i,
    );
  });

  it('is a button only when it can be clicked', async () => {
    const onClick = vi.fn();
    const { rerender } = render(<GameCard card={1} onClick={onClick} />);
    const button = screen.getByRole('button');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();

    rerender(<GameCard card={1} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('exposes selection state as aria-pressed', () => {
    render(<GameCard card={1} onClick={() => undefined} selected />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows an owned count when there is one', () => {
    render(<GameCard card={1} owned={2} />);
    expect(screen.getByText('×2')).toBeInTheDocument();
  });

  it('lists keywords with an explanation on hover', () => {
    render(<GameCard card={8} />); // Taunt
    const keyword = screen.getByTitle(/must attack this before/i);
    expect(keyword).toHaveTextContent('TAUNT');
  });

  it('points at the generated artwork for its own slug', () => {
    const { container } = render(<GameCard card={18} />);
    const image = container.querySelector('img');
    expect(image).toHaveAttribute('src', '/cards/ignarrok-emberforge-tyrant.svg');
    // Decorative: the accessible name is on the frame, not duplicated here.
    expect(image).toHaveAttribute('alt', '');
  });

  it('renders a spell without a stat line', () => {
    render(<GameCard card={13} />); // Scorch
    expect(screen.getByText('Scorch')).toBeInTheDocument();
    expect(screen.getByRole('img')).toHaveAccessibleName(/cost 2/i);
    expect(screen.getByRole('img')).not.toHaveAccessibleName(/attack/i);
  });
});

describe('CardBack', () => {
  it('is decorative and reveals nothing', () => {
    const { container } = render(<CardBack />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('');
  });
});
