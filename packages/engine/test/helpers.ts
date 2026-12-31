import { type Card, type Rank, type Suit, cardId } from "../src";

const SUIT_LETTERS: Record<string, Suit> = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" };

/**
 * Cards from a short notation: "AH 10H KH QS JD" (rank, then S, H, D or C). Identical cards get
 * copies 1, 2, 3... in order, continuing from `copies` when given, so cards for several hands
 * can share one counter and stay distinct.
 */
export function cards(text: string, copies: Map<string, number> = new Map()): Card[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const match = /^(A|10|K|Q|J|9)([SHDC])$/.exec(token);
      if (!match) throw new Error(`Not a card: ${token}`);
      const rank = match[1] as Rank;
      const suit = SUIT_LETTERS[match[2] as string] as Suit;
      const key = `${rank}-${suit}`;
      const copy = (copies.get(key) ?? 0) + 1;
      copies.set(key, copy);
      return { rank, suit, copy };
    });
}

/** Several hands at once, with no card id repeated across them. */
export function hands(...texts: string[]): Card[][] {
  const copies = new Map<string, number>();
  return texts.map((text) => cards(text, copies));
}

export const ids = (list: readonly Card[]) => list.map(cardId);
