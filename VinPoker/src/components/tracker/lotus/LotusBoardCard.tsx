import { useLayoutEffect, useRef, useState } from 'react';
import { PokerCard } from '@/components/cashier/tournament-live/PokerVisuals';
import { RIVER_REVEAL_MS } from '@/lib/tracker-poker/spectatorTimeline';

export function lotusBoardTiming(cardCount: number) {
  return cardCount === 5 ? { duration: RIVER_REVEAL_MS, stagger: 180 } : { duration: 520, stagger: 180 };
}

export function useLotusLiveBoard(cards: readonly string[], handKey: string | null | undefined, enabled: boolean) {
  const board = cards.filter(Boolean).join(' ');
  const count = cards.filter(Boolean).length;
  const previous = useRef({ board, count, handKey });
  const [motion, setMotion] = useState<{ board: string; handKey: string; from: number; elapsed: number } | null>(null);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { board, count, handKey };
    if (!enabled || !handKey || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || before.handKey !== handKey || count <= before.count
      || (before.count > 0 && !board.startsWith(before.board + ' '))) {
      setMotion(null);
      return;
    }
    const { duration, stagger } = lotusBoardTiming(count);
    const end = duration + (count - before.count - 1) * stagger;
    const started = performance.now();
    let frame = 0;
    const update = (elapsed: number) => setMotion({ board, handKey, from: before.count, elapsed });
    const tick = (time: number) => {
      const elapsed = document.hidden ? end : Math.min(end, time - started);
      update(elapsed);
      if (elapsed < end) frame = requestAnimationFrame(tick);
    };
    update(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [board, count, enabled, handKey]);

  return enabled && motion?.handKey === handKey && motion?.board === board ? motion : null;
}

const suits: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣', '♠': '♠', '♥': '♥', '♦': '♦', '♣': '♣' };
const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function LotusBoardCard({ card, width, elapsed, duration, peel }: {
  card: string; width: number; elapsed?: number; duration: number; peel: boolean;
}) {
  const fraction = elapsed == null ? 1 : clamp(elapsed / duration);
  const peeling = peel && fraction < 1;
  const arrival = 300 / duration;
  const opening = clamp((fraction - arrival) / (1 - arrival));
  const face = clamp((fraction - .54) / .46);
  const suit = suits[card.slice(-1).toLowerCase()];
  return <div className="lotus-board-slot"
    data-peel={peeling ? opening === 0 ? 'back' : face === 0 ? 'suit' : 'face' : undefined}
    style={{ width, height: width * 1.4,
      opacity: elapsed != null && elapsed < 0 || !peel && fraction === 0 ? 0 : 1,
      transform: peeling
        ? `translateX(${-20 * (1 - clamp(fraction / arrival))}px)`
        : fraction < 1 ? `translateX(${-36 * (1 - fraction)}px) perspective(350px) rotateY(${90 * (1 - fraction)}deg)` : undefined,
    }}>
    <div className="lotus-board-face"
      aria-hidden={peeling || fraction < 1 || undefined}
      style={peeling ? { clipPath: `inset(0 0 0 ${100 * (1 - face)}%)`, visibility: face === 0 ? 'hidden' : undefined } : undefined}>
      <PokerCard card={card} style={{ width: '100%', height: '100%' }}/>
    </div>
    {peeling && <>
      <span className="lotus-peel-suit" aria-hidden="true"
        data-red={suit === '♥' || suit === '♦'}
        style={{ clipPath: `inset(0 0 0 ${100 * (1 - opening)}%)`, opacity: 1 - face }}>
        {suit}
      </span>
      <span className="lotus-card-back lotus-peel-back" aria-hidden="true"
        style={{ width: `${100 * (1 - opening)}%` }}/>
    </>}
  </div>;
}
