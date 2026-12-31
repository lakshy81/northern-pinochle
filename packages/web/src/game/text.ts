// Words for the screens: card names, combination names and team names.

import {
  type Card,
  type Combination,
  type MeldUnit,
  type PlayerView,
  type Suit,
  type Team,
  combinationName,
  lowestBid,
  parseCardId,
  parseCardKind,
  scoreMeld,
  sortCards,
  teamOf,
} from "@pinochle/engine";
import type { Seat } from "./client";

export const SUIT_SYMBOL: Record<Suit, string> = { spades: "♠", hearts: "♥", diamonds: "♦", clubs: "♣" };

/** A card or card kind in short, like "A♥". */
export function cardText(card: { rank: string; suit: Suit } | string): string {
  const parsed = typeof card === "string" ? parseCardKind(card.split("-").slice(0, 2).join("-")) : card;
  return parsed ? `${parsed.rank}${SUIT_SYMBOL[parsed.suit]}` : "?";
}

/** The name of one declared unit, like "Run" or "Marriage of hearts". */
export function unitName(unit: Omit<MeldUnit, "cards">): string {
  return combinationName({ kind: unit.kind, level: 1, ...(unit.suit ? { suit: unit.suit } : {}), ...(unit.rank ? { rank: unit.rank } : {}) });
}

/** "You" for this player, else the seat's number and name, like "(4) Cleo". */
export function nameOf(seats: readonly Seat[], seat: number, me: number): string {
  return seat === me ? "You" : seatName(seats, seat);
}

/** A seat's number and name, like "(4) Cleo"; with `me`, "(1) You" for this player, for lists of seats. */
export function seatName(seats: readonly Seat[], seat: number, me?: number): string {
  return `(${seat + 1}) ${seat === me ? "You" : (seats[seat]?.name ?? "?")}`;
}

/** The players in a team, like "You and Bo" or "Ada, Cleo and Ezra". */
export function teamMembers(seats: readonly Seat[], team: Team, me: number): string {
  const names = seats.flatMap((_, seat) => (teamOf(seat) === team ? [nameOf(seats, seat, me)] : []));
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "Your team" or "Their team". */
export function teamName(team: Team, me: number): string {
  return team === teamOf(me) ? "Your team" : "Their team";
}

/**
 * A bid in words, like "Cleo raises the bid by 1 to 102.", "You open the bidding at 50 and pass."
 * or "Dev passes.". `index` is its place in the hand's bids.
 */
export function bidText(view: PlayerView, index: number, seats: readonly Seat[], me: number): string {
  const entry = view.bids[index];
  if (!entry) return "";
  const who = nameOf(seats, entry.seat, me);
  const you = entry.seat === me;
  const pass = you ? "pass" : "passes";
  if (entry.bid === null) return `${who} ${pass}.`;
  const before = view.bids.slice(0, index).reduce<number | null>((high, b) => (b.bid !== null && (high === null || b.bid > high) ? b.bid : high), null);
  const bid =
    before === null
      ? `${who} ${you ? "open" : "opens"} the bidding at ${entry.bid}`
      : `${who} ${you ? "raise" : "raises"} the bid by ${entry.bid - before} to ${entry.bid}`;
  return entry.pass ? `${bid} and ${pass}.` : `${bid}.`;
}

/**
 * How much the bid at `index` raised the bid by: from the bid before it, or for the first bid from
 * the lowest bid (so opening at the lowest bid raises it by 0).
 */
export function raiseOf(view: PlayerView, index: number): number | null {
  const entry = view.bids[index];
  if (!entry || entry.bid === null) return null;
  const before = view.bids.slice(0, index).reduce<number | null>((high, b) => (b.bid !== null && (high === null || b.bid > high) ? b.bid : high), null);
  return entry.bid - (before ?? lowestBid(view.playerCount));
}

/**
 * What a seat did in the bidding, for its box: "Bid 55 (+2)", "Bid 55 (+3) & passed" (a raise
 * and pass), "Bid 55, passed" (passed later), "Passed", or nothing before its first turn.
 */
export function biddingText(view: PlayerView, seat: number): string {
  const own = view.bids.flatMap((b, index) => (b.seat === seat ? [{ ...b, index }] : []));
  const last = [...own].reverse().find((b) => b.bid !== null);
  const passed = own.some((b) => b.pass);
  if (!last) return passed ? "Passed" : "";
  const raised = `Bid ${last.bid} (+${raiseOf(view, last.index)})`;
  if (!passed) return raised;
  return last.pass ? `${raised} & passed` : `Bid ${last.bid}, passed`;
}

/** Card ids as cards, sorted by suit and then rank, highest first. */
export function sortedCards(ids: readonly string[]): Card[] {
  return sortCards(ids.flatMap((id) => {
    const card = parseCardId(id);
    return card ? [card as Card] : [];
  }));
}

export interface MeldGroup {
  /** What it scores as, like a double aces around. */
  combination: Combination;
  points: number;
  /** The declared units it is made of: two Aces arounds, say. */
  units: MeldUnit[];
}

/** A declared meld as the combinations it scores as, each with the units that make it. */
export function meldGroups(units: readonly MeldUnit[], trump: Suit): MeldGroup[] {
  const key = (kind: string, suit?: string, rank?: string) => `${kind}/${suit ?? ""}/${rank ?? ""}`;
  const left = new Map<string, MeldUnit[]>();
  for (const unit of units) {
    const k = key(unit.kind, unit.kind === "marriage" ? unit.suit : undefined, unit.kind === "around" ? unit.rank : undefined);
    left.set(k, [...(left.get(k) ?? []), unit]);
  }
  return scoreMeld(units, trump).combinations.map(({ combination, points }) => {
    const group = left.get(key(combination.kind, combination.suit, combination.rank)) ?? [];
    return { combination, points, units: group.splice(0, combination.level) };
  });
}
