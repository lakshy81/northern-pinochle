// The computer players. A computer player is given only what its seat may see (a PlayerView)
// and returns one of its legal actions. COMPUTER-PLAYERS.md describes how they decide.
//
// This file has the Standard level: rules of thumb, simple enough to check by reading.

import {
  type Action,
  BURY_SIZE,
  type Card,
  type MeldUnit,
  type PlayerView,
  SUITS,
  type Suit,
  bestMeld,
  callChoices,
  cardId,
  cardKind,
  cardsFor,
  handSize,
  heldForCalls,
  isCounter,
  lastTrickBonus,
  lowestBid,
  parseCardKind,
  rankStrength,
  scoreMeld,
  teamOf,
  trickWinner,
} from "@pinochle/engine";
import { chooseBuryStrong, choosePlayStrong } from "./strong";

export { STRONG, STRONG_COUNTS, knowledge } from "./strong";

export const LEVELS = ["standard", "strong"] as const;
export type Level = (typeof LEVELS)[number];

/** Numbers the bidding depends on, measured in simulated games (see scripts/measure.ts). */
export const TUNING = {
  /** Points of trick share for each Ace outside trump above the average hand's. */
  perAce: 2,
  /** Points of trick share for each trump above the average length. */
  perTrump: 1.5,
  /** Meld a teammate is taken to bring, by what they did in the bidding (a raise and pass says how much). */
  teammateBid: 14,
  teammatePassed: 5,
  teammateUnknown: 5,
  /** The share of all trick points the bid winner's team can expect, with an average hand. */
  share: 0.5,
  /** What the blind adds for the bid winner, on average. */
  blind: 4,
  /**
   * How far below its estimate a player stops raising, by number of players. Negative where the
   * estimate runs low (signals report only the meld a teammate can count on), so players go above it.
   */
  margin4: -3,
  margin6: -10,
  margin8: -18,
  /** A hand is strong if its best call would add this much meld, or it holds this much already. */
  strong: 60,
  /** A hand is very strong if, with its best call, it would have this much meld (a double run). */
  veryStrong: 150,
  /**
   * The least meld a call must add to be worth making: calling just a marriage (2 or 4) risks
   * taking a card out of a teammate's more valuable meld.
   */
  minCall: 10,
  /**
   * The raise of the last of a team still bidding while the bid is at least `fastRoom` below its
   * limit, so the bidding gets to its level quickly.
   */
  fastRaise: 5,
  fastRoom: 15,
};

/** The raise and pass that says "I hold a double pinochle", so the bid winner doesn't call for one. */
export const DOUBLE_PINOCHLE_SIGNAL = 3;
/** What a teammate loses by giving up a card of a double pinochle: 30 down to 4. */
const DOUBLE_PINOCHLE_LOSS = 26;
const PINOCHLE_KINDS = ["Q-spades", "J-diamonds"];

/** Chooses a move for the seat whose view this is. */
export function chooseAction(view: PlayerView, level: Level = "standard"): Action {
  const actions = view.legalActions;
  const first = actions[0];
  if (!first) throw new Error("No move to make");
  switch (view.phase) {
    case "bidding":
      return chooseBid(view);
    case "trump":
      return { type: "chooseTrump", suit: bestTrump(view.hand, view.playerCount).suit };
    case "calling":
      return chooseCall(view);
    case "meld":
      return first; // the proposed meld, which is the best
    case "burying":
      return { type: "bury", cards: level === "strong" ? chooseBuryStrong(view) : chooseBury(view) };
    case "playing":
      return level === "strong" ? choosePlayStrong(view) : choosePlay(view);
    default:
      return first;
  }
}

// ---------------------------------------------------------------------------------------------
// What a hand is worth

const meldPoints = (cards: readonly Card[], trump: Suit, units?: MeldUnit[]) =>
  scoreMeld(units ?? bestMeld(cards, trump), trump).points;

/** The chance that a teammate holds at least one copy of a card kind that isn't in this hand. */
export function teammateHoldsChance(hand: readonly Card[], kind: string, players: number): number {
  const deck = cardsFor(players);
  const out = deck.filter((c) => cardKind(c) === kind).length - hand.filter((c) => cardKind(c) === kind).length;
  const unseen = deck.length - hand.length;
  const teammates = (players / 2 - 1) * handSize(players);
  let none = 1;
  for (let i = 0; i < out; i++) none *= Math.max(0, unseen - teammates - i) / (unseen - i);
  return 1 - none;
}

/**
 * What calling could add: `expected` is the best call's gain times the chance a teammate has the
 * card, and `most` the most any one call would add if a teammate has it.
 */
export function callGains(
  hand: readonly Card[],
  trump: Suit,
  players: number,
  /** Set when a teammate has signalled a double pinochle: calling a card of it costs them this. */
  pinochleLoss = 0,
): { expected: number; most: number } {
  const base = meldPoints(hand, trump);
  let expected = 0;
  let most = 0;
  for (const kind of new Set(callChoices(hand, trump, players).map((choice) => choice.kind))) {
    const card = parseCardKind(kind);
    if (!card) continue;
    const gain = meldPoints([...hand, { ...card, copy: 99 }], trump) - base - (PINOCHLE_KINDS.includes(kind) ? pinochleLoss : 0);
    if (gain < TUNING.minCall) continue;
    expected = Math.max(expected, gain * teammateHoldsChance(hand, kind, players));
    most = Math.max(most, gain);
  }
  return { expected, most };
}

/** The meld a call is expected to add: the best call's gain, times the chance a teammate has the card. */
export function expectedCallGain(hand: readonly Card[], trump: Suit, players: number): number {
  return callGains(hand, trump, players).expected;
}

/**
 * The trump suit that gives the most meld (with what a call is expected to add) and the strongest
 * hand for tricks. `meld` is the meld in the hand; `call` what a call is expected to add.
 */
export function bestTrump(
  hand: readonly Card[],
  players: number,
  pinochleLoss = 0,
): { suit: Suit; meld: number; call: number; mostCall: number; safeMeld: number; score: number } {
  // A hand doesn't change during the bidding, so its value is worked out once.
  const key = `${players}:${pinochleLoss}:${hand.map(cardId).join(",")}`;
  const known = trumpCache.get(key);
  if (known) return known;
  let best = { suit: SUITS[0] as Suit, meld: -1, call: 0, mostCall: 0, safeMeld: 0, score: -Infinity };
  const melds = new Map<Suit, number>();
  for (const suit of SUITS) {
    const meld = meldPoints(hand, suit);
    melds.set(suit, meld);
    const { expected: call, most: mostCall } = callGains(hand, suit, players, pinochleLoss);
    const score = meld + call + trickShare(hand, suit, players);
    if (score > best.score) best = { suit, meld, call, mostCall, safeMeld: 0, score };
  }
  // The meld it can count on if a teammate names trump: the least with any other suit.
  best.safeMeld = Math.min(...SUITS.filter((suit) => suit !== best.suit).map((suit) => melds.get(suit) ?? 0));
  if (trumpCache.size > 200) trumpCache.clear();
  trumpCache.set(key, best);
  return best;
}
const trumpCache = new Map<string, ReturnType<typeof bestTrump>>();

/** Totals for the whole deck: average Aces and trump in a hand, and all the trick points. */
function averages(players: number) {
  const deck = cardsFor(players);
  const size = handSize(players);
  const aces = (deck.filter((c) => c.rank === "A").length * size) / deck.length;
  const trumps = size / SUITS.length;
  const trickPoints = deck.filter(isCounter).length + lastTrickBonus(players);
  return { aces, trumps, trickPoints };
}

/** The trick points a player's team can expect: half the total, more with Aces and long trump. */
export function trickShare(hand: readonly Card[], trump: Suit, players: number): number {
  const avg = averages(players);
  const aces = hand.filter((c) => c.rank === "A" && c.suit !== trump).length;
  const trumps = hand.filter((c) => c.suit === trump).length;
  return avg.trickPoints * TUNING.share + TUNING.perAce * (aces - avg.aces) + TUNING.perTrump * (trumps - avg.trumps);
}

// ---------------------------------------------------------------------------------------------
// Bidding

/** How much meld each seat has signalled by raising and passing: about ten times the raise. */
export function signals(view: PlayerView): number[] {
  const signalled = Array(view.playerCount).fill(0) as number[];
  let current: number | null = null;
  for (const entry of view.bids) {
    if (entry.bid === null) continue;
    const raise = entry.bid - (current ?? lowestBid(view.playerCount));
    if (entry.pass) signalled[entry.seat] = (signalled[entry.seat] ?? 0) + 10 * raise;
    current = entry.bid;
  }
  return signalled;
}

/** How strong a hand is: 1 ordinary, 2 strong, 3 very strong (a double run, say). */
export type Strength = 1 | 2 | 3;

/**
 * The strength each seat has shown by its biggest raise without passing: 2 for a raise of 2, 3 for
 * 3 or more, 1 otherwise (an opening bid counts from the lowest bid). 0 for a seat that hasn't bid.
 */
export function shownStrength(view: Pick<PlayerView, "bids" | "playerCount">): number[] {
  const shown = Array(view.playerCount).fill(0) as number[];
  let current: number | null = null;
  for (const entry of view.bids) {
    if (entry.bid === null) continue;
    if (!entry.pass) {
      const raise = entry.bid - (current ?? lowestBid(view.playerCount));
      shown[entry.seat] = Math.max(shown[entry.seat] ?? 0, raise >= 3 ? 3 : raise === 2 ? 2 : 1);
    }
    current = entry.bid;
  }
  return shown;
}

/** Whether a teammate of this seat has raised by exactly 3 and passed: they hold a double pinochle. */
export function teammateDoublePinochle(view: Pick<PlayerView, "bids" | "playerCount" | "seat">): boolean {
  let current: number | null = null;
  for (const entry of view.bids) {
    if (entry.bid === null) continue;
    const raise = entry.bid - (current ?? lowestBid(view.playerCount));
    if (entry.pass && raise === DOUBLE_PINOCHLE_SIGNAL && entry.seat !== view.seat && teamOf(entry.seat) === teamOf(view.seat)) {
      return true;
    }
    current = entry.bid;
  }
  return false;
}

const holdsDoublePinochle = (hand: readonly Card[]) =>
  PINOCHLE_KINDS.every((kind) => hand.filter((c) => cardKind(c) === kind).length >= 2);

/** What a teammate did in the bidding: signalled meld, bid, passed without bidding, or not yet bid. */
export function bidBehaviour(view: Pick<PlayerView, "bids">, seat: number): "signalled" | "bid" | "passed" | "unknown" {
  const own = view.bids.filter((b) => b.seat === seat);
  if (own.some((b) => b.pass && b.bid !== null)) return "signalled";
  if (own.some((b) => b.bid !== null)) return "bid";
  return own.length > 0 ? "passed" : "unknown";
}

/** The meld a teammate is taken to bring, from what they did in the bidding. */
function teammateMeld(view: PlayerView, seat: number, signalled: number): number {
  switch (bidBehaviour(view, seat)) {
    case "signalled":
      return signalled;
    case "bid":
      return TUNING.teammateBid;
    case "passed":
      return TUNING.teammatePassed;
    default:
      return TUNING.teammateUnknown;
  }
}

/** What this seat's team can expect to make if it wins the bid. */
export function teamEstimate(view: PlayerView): { total: number; meld: number; safeMeld: number; strength: Strength } {
  const players = view.playerCount;
  const trump = bestTrump(view.hand, players, teammateDoublePinochle(view) ? DOUBLE_PINOCHLE_LOSS : 0);
  const signalled = signals(view);
  let teammates = 0;
  for (let seat = 0; seat < players; seat++) {
    if (seat === view.seat || teamOf(seat) !== teamOf(view.seat)) continue;
    teammates += teammateMeld(view, seat, signalled[seat] ?? 0);
  }
  const margin = { 4: TUNING.margin4, 6: TUNING.margin6, 8: TUNING.margin8 }[players] ?? 0;
  const total = trump.meld + trump.call + teammates + trickShare(view.hand, trump.suit, players) + TUNING.blind - margin;
  const strength: Strength =
    trump.meld + trump.mostCall >= TUNING.veryStrong ? 3 : trump.mostCall >= TUNING.strong || trump.meld >= TUNING.strong ? 2 : 1;
  return { total: Math.floor(total), meld: trump.meld, safeMeld: trump.safeMeld, strength };
}

/**
 * A bid, as a team. A player raises by 2 to show a strong hand, or by 3 to show a very strong one
 * (once, while a teammate is still in to be told), and otherwise by 1. It steps aside for a teammate
 * who has bid showing a hand at least as strong; the last of a team still bidding goes on to its
 * limit. Dropping out, a player with meld raises and passes: by 3 exactly for a double pinochle,
 * when that is most of its meld, and otherwise by 1 for each 10 points of meld it can count on
 * whoever names trump (never 3).
 */
function chooseBid(view: PlayerView): Action {
  const bids = view.legalActions.filter((a): a is Extract<Action, { type: "bid" }> => a.type === "bid");
  const lowest = bids[0]?.bid ?? Infinity;
  const highest = bids.at(-1)?.bid ?? -Infinity;
  const { total, safeMeld, strength } = teamEstimate(view);
  const team = teamOf(view.seat);
  const signalledAlready = view.bids.some((b) => b.seat === view.seat && b.pass && b.bid !== null);
  const current = view.currentBid ?? lowestBid(view.playerCount);
  const shown = shownStrength(view);
  const teammatesIn = view.passed.flatMap((p, seat) => (!p && seat !== view.seat && teamOf(seat) === team ? [seat] : []));
  // Teammates still in who have bid showing a hand at least as strong as this one.
  const asStrong = teammatesIn.filter((seat) => (shown[seat] ?? 0) >= strength);

  if (asStrong.length === 0) {
    // Jump to show its strength, once, if there is a teammate still in to tell; else the least raise.
    const tell = strength > 1 && (shown[view.seat] ?? 0) < strength && teammatesIn.length > 0;
    // The last of its team, far below its limit, raises in bigger steps (no teammate reads them).
    const room = total - current;
    const step = tell ? strength : teammatesIn.length === 0 && view.currentBid !== null && room >= TUNING.fastRoom ? TUNING.fastRaise : 1;
    const wanted = view.currentBid === null ? current + (step > 1 ? step : 0) : current + step;
    const raise = Math.min(Math.max(lowest, wanted), highest);
    const raiseTo = raise <= total ? raise : lowest <= total ? lowest : null;
    // It outbids a teammate only to take over the bidding with a stronger hand.
    const teammateHigh = view.highBidder !== null && teamOf(view.highBidder) === team;
    if (raiseTo !== null && (!teammateHigh || strength > (shown[view.highBidder!] ?? 0))) {
      return { type: "bid", bid: raiseTo, pass: false };
    }
  }
  let signal = Math.min(10, Math.round(safeMeld / 10));
  if (holdsDoublePinochle(view.hand) && signal <= DOUBLE_PINOCHLE_SIGNAL + 1) signal = DOUBLE_PINOCHLE_SIGNAL;
  else if (signal === DOUBLE_PINOCHLE_SIGNAL) signal = 2;
  if (signal >= 1 && !signalledAlready && teammatesIn.length > 0 && current + signal <= total && current + signal >= lowest) {
    return { type: "bid", bid: current + signal, pass: true };
  }
  return { type: "pass" };
}

// ---------------------------------------------------------------------------------------------
// Calling and burying

function chooseCall(view: PlayerView): Action {
  const trump = view.trump as Suit;
  const own = view.hand.map(cardId);
  const now = meldPoints(view.hand, trump, bestMeld(view.hand, trump, { own, keepFree: BURY_SIZE }));
  let best: { action: Action; gain: number } = { action: { type: "noCall" }, gain: 0 };
  for (const action of view.legalActions) {
    if (action.type !== "call") continue;
    const kind = parseCardKind(action.kind);
    if (!kind) continue;
    const called = { ...kind, copy: 99 };
    const cards = [...view.hand, called];
    // The cards held for the call can't be buried, so the meld must leave 4 others out.
    const held = new Set(heldForCalls(view.hand, [action], trump));
    const free = own.filter((id) => !held.has(id));
    // A card of a teammate's double pinochle costs them more than it would add.
    const cost = PINOCHLE_KINDS.includes(action.kind) && teammateDoublePinochle(view) ? DOUBLE_PINOCHLE_LOSS : 0;
    const gain = meldPoints(cards, trump, bestMeld(cards, trump, { own: free, keepFree: BURY_SIZE })) - now - cost;
    if (gain >= TUNING.minCall && gain > best.gain) best = { action, gain };
  }
  return best.action;
}

/** Buries counters it would likely lose, then low cards of short suits; trump and Aces last. */
function chooseBury(view: PlayerView): string[] {
  const trump = view.trump as Suit;
  const length = (suit: Suit) => view.hand.filter((c) => c.suit === suit).length;
  const score = (card: Card) => {
    if (card.suit === trump) return -10 - rankStrength(card.rank);
    if (card.rank === "A") return -5;
    if (isCounter(card)) return 3;
    return 1 + Math.max(0, 4 - length(card.suit)) * 0.5;
  };
  const buryable = view.hand.filter((c) => view.buryable.includes(cardId(c)));
  return [...buryable]
    .sort((a, b) => score(b) - score(a))
    .slice(0, BURY_SIZE)
    .map(cardId);
}

// ---------------------------------------------------------------------------------------------
// Playing a card

function choosePlay(view: PlayerView): Action {
  const trump = view.trump as Suit;
  const legal = view.legalActions.flatMap((a) =>
    a.type === "play" ? view.hand.filter((c) => cardId(c) === a.card) : [],
  );
  const play = (card: Card | undefined): Action => ({ type: "play", card: cardId(card ?? (legal[0] as Card)) });
  const plays = view.currentTrick?.plays ?? [];

  // Cheapest first: plain cards before counters, side suits before trump, low before high.
  const cheapness = (card: Card) =>
    (isCounter(card) ? 100 : 0) + (card.suit === trump ? 50 : 0) + rankStrength(card.rank);
  const lowest = () => [...legal].sort((a, b) => cheapness(a) - cheapness(b))[0];

  if (plays.length === 0) {
    const length = (suit: Suit) => view.hand.filter((c) => c.suit === suit).length;
    const aces = legal.filter((c) => c.rank === "A" && c.suit !== trump);
    if (aces.length > 0) return play(aces.sort((a, b) => length(b.suit) - length(a.suit))[0]);
    const side = legal.filter((c) => c.suit !== trump && !isCounter(c));
    if (side.length > 0) {
      return play(side.sort((a, b) => length(b.suit) - length(a.suit) || rankStrength(a.rank) - rankStrength(b.rank))[0]);
    }
    return play(lowest());
  }

  const winner = trickWinner(plays, trump);
  const winning = plays.find((p) => p.seat === winner)?.card as Card;
  const after = view.playerCount - plays.length - 1;
  const led = plays[0]?.card.suit;
  const trumped = led !== trump && plays.some((p) => p.card.suit === trump);
  const teammateWinning = teamOf(winner) === teamOf(view.seat);
  const teammateSafe =
    teammateWinning && (after === 0 || (winning.rank === "A" && winning.suit === led && !trumped));

  if (teammateSafe) {
    // Give counters to the teammate: Kings, then 10s, then Aces, never trump.
    const order = ["K", "10", "A"];
    const counters = legal
      .filter((c) => isCounter(c) && c.suit !== trump)
      .sort((a, b) => order.indexOf(a.rank) - order.indexOf(b.rank));
    return play(counters[0] ?? lowest());
  }

  const wins = legal.filter((card) => trickWinner([...plays, { seat: view.seat, card }], trump) === view.seat);
  const counters = plays.filter((p) => isCounter(p.card)).length;
  if (!teammateWinning && wins.length > 0 && counters > 0) {
    return play(wins.sort((a, b) => cheapness(a) - cheapness(b) || rankStrength(a.rank) - rankStrength(b.rank))[0]);
  }
  return play(lowest());
}
