// The cards of Northern Pinochle: suits, ranks, the decks for each number of players, and the
// numbers that depend on the number of players (see RULES.md).

export const SUITS = ["spades", "hearts", "diamonds", "clubs"] as const;
export type Suit = (typeof SUITS)[number];

/** Every rank, highest first. 9s are used only with 6 or 8 players. */
export const RANKS = ["A", "10", "K", "Q", "J", "9"] as const;
export type Rank = (typeof RANKS)[number];

/** The cards worth a point when taken in tricks or buried. */
export const COUNTERS: readonly Rank[] = ["A", "10", "K"];

/**
 * A card. `copy` tells apart identical cards, since every card but the 9s appears once per
 * player: it runs from 1 to the number of players (always 1 for a 9).
 */
export interface Card {
  suit: Suit;
  rank: Rank;
  copy: number;
}

export const PLAYER_COUNTS = [4, 6, 8] as const;
export const BLIND_SIZE = 4;
export const BURY_SIZE = 4;
/** A raise adds 1 to 10 points to the current bid (or to the lowest bid, for the first bid). */
export const MAX_RAISE = 10;
/** The score that wins the game: 500 with 4 players, 1000 with 6 or 8. */
export function winningScore(players: number): number {
  return players === 4 ? 500 : 1000;
}

export function isValidPlayerCount(players: number): boolean {
  return (PLAYER_COUNTS as readonly number[]).includes(players);
}

function checkPlayers(players: number): void {
  if (!isValidPlayerCount(players)) throw new RangeError("Northern Pinochle is for 4, 6 or 8 players");
}

/** Cards dealt to each player: 19 with 4 players, 20 with 6 or 8. */
export function handSize(players: number): number {
  checkPlayers(players);
  return players === 4 ? 19 : 20;
}

/** The lowest bid: 50, 75 or 100. */
export function lowestBid(players: number): number {
  checkPlayers(players);
  return players === 4 ? 50 : players === 6 ? 75 : 100;
}

/** How many cards the bid winner may call: 1, or 2 with 8 players. */
export function callsAllowed(players: number): number {
  checkPlayers(players);
  return players === 8 ? 2 : 1;
}

/** The bonus for the last trick: 2 with 4 players, 3 with 6, 4 with 8. */
export function lastTrickBonus(players: number): number {
  checkPlayers(players);
  return players === 4 ? 2 : players === 6 ? 3 : 4;
}

/** Even seats are team 0 and odd seats team 1, so teammates alternate around the table. */
export function teamOf(seat: number): 0 | 1 {
  return (seat % 2) as 0 | 1;
}

/** A card's id, unique within a game, for example "10-hearts-3". */
export function cardId(card: Card): string {
  return `${card.rank}-${card.suit}-${card.copy}`;
}

/** A card's kind, the same for every copy, for example "10-hearts". */
export function cardKind(card: { rank: Rank; suit: Suit }): string {
  return `${card.rank}-${card.suit}`;
}

export function parseCardId(id: string): Card | null {
  const [rank, suit, copy, ...rest] = id.split("-");
  if (rest.length > 0) return null;
  if (!(RANKS as readonly string[]).includes(rank ?? "")) return null;
  if (!(SUITS as readonly string[]).includes(suit ?? "")) return null;
  if (!/^[1-8]$/.test(copy ?? "")) return null;
  return { rank: rank as Rank, suit: suit as Suit, copy: Number(copy) };
}

export function parseCardKind(kind: string): { rank: Rank; suit: Suit } | null {
  const [rank, suit, ...rest] = kind.split("-");
  if (rest.length > 0) return null;
  if (!(RANKS as readonly string[]).includes(rank ?? "")) return null;
  if (!(SUITS as readonly string[]).includes(suit ?? "")) return null;
  return { rank: rank as Rank, suit: suit as Suit };
}

/** Higher is stronger: the Ace is 6, the 9 is 1. */
export function rankStrength(rank: Rank): number {
  return RANKS.length - RANKS.indexOf(rank);
}

export function isCounter(card: { rank: Rank }): boolean {
  return COUNTERS.includes(card.rank);
}

/** Every card for a game: one deck of A to J per player, plus one 9 of each suit with 6 or 8. */
export function cardsFor(players: number): Card[] {
  checkPlayers(players);
  const cards: Card[] = [];
  for (let copy = 1; copy <= players; copy++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        if (rank !== "9") cards.push({ suit, rank, copy });
      }
    }
  }
  if (players > 4) for (const suit of SUITS) cards.push({ suit, rank: "9", copy: 1 });
  return cards;
}

/** Sorts cards for showing: by suit, then highest rank first, then copy. */
export function sortCards(cards: readonly Card[]): Card[] {
  return [...cards].sort(
    (a, b) =>
      SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) ||
      rankStrength(b.rank) - rankStrength(a.rank) ||
      a.copy - b.copy,
  );
}
