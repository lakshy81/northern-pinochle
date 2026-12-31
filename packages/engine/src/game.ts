// The rules of Northern Pinochle (see RULES.md) as functions over a game state.
//
// Seats are numbered 0 to playerCount - 1 in playing order, so "to the left" is the next seat and
// "to the right" the previous one. Even seats are one team and odd seats the other. Nothing here
// changes a state in place: each move returns a new state.

import {
  BURY_SIZE,
  type Card,
  MAX_RAISE,
  type Suit,
  SUITS,
  winningScore,
  callsAllowed,
  cardId,
  cardKind,
  cardsFor,
  handSize,
  isCounter,
  isValidPlayerCount,
  lastTrickBonus,
  lowestBid,
  parseCardKind,
  rankStrength,
  sortCards,
  teamOf,
} from "./cards";
import {
  AROUND_RANKS,
  type Combination,
  type MeldUnit,
  bestMeld,
  checkMeld,
  combinationKinds,
  maxLevel,
  scoreMeld,
} from "./meld";
import { randomInt, randomSeed, shuffle } from "./random";

export type Phase = "bidding" | "trump" | "calling" | "meld" | "burying" | "playing" | "handOver" | "gameOver";
export type Team = 0 | 1;

/** One turn of the bidding: a bid (`pass` true for a raise and pass), or a pass. */
export interface BidEntry {
  seat: number;
  bid: number | null;
  pass: boolean;
}

export interface Call {
  combination: Combination;
  /** The kind of card called, like "A-hearts". */
  kind: string;
  /** The teammates asked who didn't have it, in order. */
  asked: number[];
  /** The teammate who produced it, and the card's id; null if no one had it. */
  from: number | null;
  card: string | null;
}

export interface Play {
  seat: number;
  card: Card;
}

export interface Trick {
  /** The seat that led the trick. */
  leader: number;
  /** The cards in the order they were played. */
  plays: Play[];
  /** The seat that won it, once complete. */
  winner: number | null;
}

export interface TeamResult {
  team: Team;
  meld: number;
  /** Points from the buried cards: only the bid winner's team has any. */
  buried: number;
  /** Points from tricks, with the last-trick bonus. */
  tricks: number;
  tookTrick: boolean;
  /** Meld, buried cards and tricks together. */
  total: number;
  /** For the bid winner's team, whether it made the bid; null for the other team. */
  made: boolean | null;
  /** What the hand added to the team's score (negative if it went set). */
  points: number;
}

export interface HandResult {
  bidWinner: number;
  bid: number;
  trump: Suit;
  buried: Card[];
  teams: [TeamResult, TeamResult];
}

export interface GameState {
  playerCount: number;
  /** Each team's score: team 0 is the even seats. */
  scores: [number, number];
  /** Counts from 1. */
  handNumber: number;
  dealer: number;
  /** Each seat's cards, sorted for showing. Called cards stay in their owner's hand. */
  hands: Card[][];
  /** The 4 cards left over: hidden during the bidding, then shown and added to the bid winner's hand. */
  blind: Card[];
  /** The bidding, in order. */
  bids: BidEntry[];
  currentBid: number | null;
  highBidder: number | null;
  /** Who is out of the bidding. */
  passed: boolean[];
  bidWinner: number | null;
  bid: number | null;
  trump: Suit | null;
  calls: Call[];
  /** The teammates who may still be asked for a called card, in order. */
  askQueue: number[];
  /** With 8 players, the second card of a combination that was missing two. */
  pendingCall: { combination: Combination; kind: string } | null;
  /** Each seat's declared meld, once declared. */
  melds: (MeldUnit[] | null)[];
  /** Each seat's meld points, once everyone has declared. */
  meldPoints: number[];
  buried: Card[];
  buriedTrump: number | null;
  /** The completed tricks of this hand. */
  tricks: Trick[];
  currentTrick: Trick | null;
  /** Each team's points from tricks so far this hand, with the last-trick bonus once taken. */
  trickPoints: [number, number];
  tricksTaken: [number, number];
  phase: Phase;
  /** Whose turn it is; null while everyone declares meld, between hands and after the game. */
  turn: number | null;
  /** Each seat's vote to concede. */
  concede: boolean[];
  /** The team that conceded, if one did. */
  conceded: Team | null;
  /** The results of the hand just finished, shown between hands. */
  lastHand: HandResult | null;
  winner: Team | null;
  /** The random number generator's state, for the next deal. Never shown to players. */
  rng: number;
}

export type Action =
  | { type: "bid"; bid: number; pass: boolean }
  | { type: "pass" }
  | { type: "chooseTrump"; suit: Suit }
  | { type: "call"; combination: Combination; kind: string }
  | { type: "noCall" }
  | { type: "declareMeld"; meld: MeldUnit[] }
  | { type: "bury"; cards: string[] }
  | { type: "play"; card: string }
  | { type: "concede"; concede: boolean };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };

export interface NewGameOptions {
  /** Fixes the shuffles and the first dealer, for tests and replays. */
  seed?: number;
}

const next = (seat: number, players: number) => (seat + 1) % players;

/** The bid winner's teammates, starting with the one to their right and going on to the right. */
export function teammatesToRight(seat: number, players: number): number[] {
  return Array.from({ length: players / 2 - 1 }, (_, i) => (seat - 2 * (i + 1) + 2 * players) % players);
}

/** Starts a game: picks the first dealer at random and deals the first hand. */
export function newGame(playerCount: number, options: NewGameOptions = {}): GameState {
  if (!isValidPlayerCount(playerCount)) throw new RangeError("Northern Pinochle is for 4, 6 or 8 players");
  const [dealer, rng] = randomInt((options.seed ?? randomSeed()) >>> 0, playerCount);
  return deal({
    playerCount,
    scores: [0, 0],
    handNumber: 1,
    dealer,
    hands: [],
    blind: [],
    bids: [],
    currentBid: null,
    highBidder: null,
    passed: [],
    bidWinner: null,
    bid: null,
    trump: null,
    calls: [],
    askQueue: [],
    pendingCall: null,
    melds: [],
    meldPoints: [],
    buried: [],
    buriedTrump: null,
    tricks: [],
    currentTrick: null,
    trickPoints: [0, 0],
    tricksTaken: [0, 0],
    phase: "bidding",
    turn: null,
    concede: Array(playerCount).fill(false),
    conceded: null,
    lastHand: null,
    winner: null,
    rng,
  });
}

/** After a hand is over: the deal passes to the left and the next hand is dealt. */
export function startNextHand(state: GameState): GameState {
  if (state.phase !== "handOver") throw new Error("The hand isn't over");
  return deal({ ...state, handNumber: state.handNumber + 1, dealer: next(state.dealer, state.playerCount) });
}

/** Shuffles, deals, sets the blind aside, and starts the bidding to the dealer's left. */
function deal(state: GameState): GameState {
  const players = state.playerCount;
  const size = handSize(players);
  const [cards, rng] = shuffle(cardsFor(players), state.rng);
  return {
    ...state,
    hands: Array.from({ length: players }, (_, seat) => sortCards(cards.slice(seat * size, (seat + 1) * size))),
    blind: cards.slice(players * size),
    bids: [],
    currentBid: null,
    highBidder: null,
    passed: Array(players).fill(false),
    bidWinner: null,
    bid: null,
    trump: null,
    calls: [],
    askQueue: [],
    pendingCall: null,
    melds: Array(players).fill(null),
    meldPoints: Array(players).fill(0),
    buried: [],
    buriedTrump: null,
    tricks: [],
    currentTrick: null,
    trickPoints: [0, 0],
    tricksTaken: [0, 0],
    phase: "bidding",
    turn: next(state.dealer, players),
    rng,
  };
}

// ---------------------------------------------------------------------------------------------
// What a seat may do

/** The bids a seat may make now: the lowest bid up to 10 more first, then raises of 1 to 10. */
export function bidRange(state: GameState): [low: number, high: number] {
  if (state.currentBid === null) {
    const low = lowestBid(state.playerCount);
    return [low, low + MAX_RAISE];
  }
  return [state.currentBid + 1, state.currentBid + MAX_RAISE];
}

/** The cards a seat may play now (see "Tricks" in RULES.md). */
export function playableCards(hand: readonly Card[], trick: Trick | null, trump: Suit | null): Card[] {
  const plays = trick?.plays ?? [];
  const first = plays[0];
  if (!first) return [...hand];
  const led = first.card.suit;
  const highest = (suit: Suit) =>
    Math.max(0, ...plays.filter((p) => p.card.suit === suit).map((p) => rankStrength(p.card.rank)));
  const beatOrAny = (cards: Card[], suit: Suit) => {
    const beating = cards.filter((card) => rankStrength(card.rank) > highest(suit));
    return beating.length > 0 ? beating : cards;
  };

  const following = hand.filter((card) => card.suit === led);
  if (following.length > 0) {
    const trumped = led !== trump && plays.some((p) => p.card.suit === trump);
    return trumped ? following : beatOrAny(following, led);
  }
  const trumps = hand.filter((card) => card.suit === trump);
  if (trump && trumps.length > 0) return beatOrAny(trumps, trump);
  return [...hand];
}

/** The ids of the cards in each seat's hand that were called away to the bid winner's meld. */
function calledAway(state: GameState, seat: number): Set<string> {
  return new Set(state.calls.filter((c) => c.from === seat && c.card).map((c) => c.card as string));
}

/**
 * The cards of `hand` held for some calls: the rest of each combination called for, which the
 * bidder showed the table. Of identical copies, the lowest numbered are taken.
 */
export function heldForCalls(hand: readonly Card[], calls: readonly Pick<Call, "combination" | "kind">[], trump: Suit): string[] {
  // How many of each kind are held: the most any one called combination needs, less the cards
  // called for it (which come from a teammate, if anyone has them).
  const held = new Map<string, number>();
  const byCombination = new Map<string, Pick<Call, "combination" | "kind">[]>();
  for (const call of calls) {
    const key = JSON.stringify(call.combination);
    byCombination.set(key, [...(byCombination.get(key) ?? []), call]);
  }
  for (const group of byCombination.values()) {
    const needed = new Map<string, number>();
    for (const kind of combinationKinds(group[0]!.combination, trump) ?? []) needed.set(kind, (needed.get(kind) ?? 0) + 1);
    for (const call of group) needed.set(call.kind, (needed.get(call.kind) ?? 0) - 1);
    for (const [kind, count] of needed) held.set(kind, Math.max(held.get(kind) ?? 0, count));
  }
  const ids: string[] = [];
  for (const card of sortCards(hand)) {
    const left = held.get(cardKind(card)) ?? 0;
    if (left <= 0) continue;
    ids.push(cardId(card));
    held.set(cardKind(card), left - 1);
  }
  return ids;
}

/**
 * The bid winner's cards kept back by their calls, whether or not a teammate had the called card.
 * They can be in the meld but can't be buried.
 */
export function callKeptCards(state: GameState): string[] {
  if (state.bidWinner === null || !state.trump) return [];
  return heldForCalls(state.hands[state.bidWinner] ?? [], state.calls, state.trump);
}

/**
 * The cards a seat may meld with, and which of them are its own: not called cards and, for the bid
 * winner, not cards kept back by a call. Only `own` cards outside the meld can be buried.
 */
export function meldCards(state: GameState, seat: number): { available: Card[]; own: string[] } {
  const away = calledAway(state, seat);
  const ownCards = (state.hands[seat] ?? []).filter((card) => !away.has(cardId(card)));
  const kept = new Set(seat === state.bidWinner ? callKeptCards(state) : []);
  const called: Card[] = [];
  if (seat === state.bidWinner) {
    for (const call of state.calls) {
      if (call.from === null || !call.card) continue;
      const card = state.hands[call.from]?.find((c) => cardId(c) === call.card);
      if (card) called.push(card);
    }
  }
  return { available: [...ownCards, ...called], own: ownCards.map(cardId).filter((id) => !kept.has(id)) };
}

/** The best meld for a seat, as the game proposes it. */
export function proposedMeld(state: GameState, seat: number): MeldUnit[] {
  if (!state.trump) return [];
  const { available, own } = meldCards(state, seat);
  return bestMeld(available, state.trump, { own, keepFree: seat === state.bidWinner ? BURY_SIZE : 0 });
}

/** The cards the bid winner may bury: their own cards outside their declared meld and their calls. */
export function buryableCards(state: GameState): Card[] {
  if (state.bidWinner === null) return [];
  const used = new Set([...(state.melds[state.bidWinner] ?? []).flatMap((unit) => unit.cards), ...callKeptCards(state)]);
  return (state.hands[state.bidWinner] ?? []).filter((card) => !used.has(cardId(card)));
}

/** Every combination there is, at every level, for listing the calls the bid winner may make. */
function allCombinations(trump: Suit): Combination[] {
  const list: Combination[] = [];
  const add = (kind: Combination["kind"], extra: Partial<Combination> = {}) => {
    for (let level = 1; level <= maxLevel(kind, trump, extra.suit); level++) list.push({ kind, level, ...extra });
  };
  add("run");
  for (const suit of SUITS) add("marriage", { suit });
  add("pinochle");
  for (const rank of AROUND_RANKS) add("around", { rank });
  add("roundhouse");
  add("trumpNine");
  return list;
}

/** The kinds a combination needs that aren't among `held`, with repeats. */
function missingKinds(combination: Combination, trump: Suit, held: readonly Card[]): string[] {
  const left = new Map<string, number>();
  for (const card of held) left.set(cardKind(card), (left.get(cardKind(card)) ?? 0) + 1);
  const missing: string[] = [];
  for (const kind of combinationKinds(combination, trump) ?? []) {
    const n = left.get(kind) ?? 0;
    if (n > 0) left.set(kind, n - 1);
    else missing.push(kind);
  }
  return missing;
}

/**
 * The calls a hand could make for combinations missing `gaps` cards (1, or 1 or 2 for a first
 * call with 8 players): each combination with a card it could call.
 */
export function callChoices(
  held: readonly Card[],
  trump: Suit,
  players: number,
  gaps: readonly number[] = [1],
): { combination: Combination; kind: string }[] {
  const choices: { combination: Combination; kind: string }[] = [];
  for (const combination of allCombinations(trump)) {
    const missing = missingKinds(combination, trump, held);
    if (!gaps.includes(missing.length)) continue;
    // With 4 players there are no 9s to call.
    if (players === 4 && missing.some((kind) => kind.startsWith("9-"))) continue;
    for (const kind of new Set(missing)) choices.push({ combination, kind });
  }
  return choices;
}

/** The calls the bid winner may make now (see "Calling for cards" in RULES.md). */
function callActions(state: GameState): Action[] {
  const trump = state.trump;
  const bidder = state.bidWinner;
  if (!trump || bidder === null) return [];
  if (state.pendingCall) return [{ type: "call", ...state.pendingCall }];
  const held = meldCards(state, bidder).available;
  const gaps = state.calls.length === 0 && callsAllowed(state.playerCount) === 2 ? [1, 2] : [1];
  return callChoices(held, trump, state.playerCount, gaps).map((choice) => ({ type: "call", ...choice }));
}

/**
 * What that seat may do now. Every bid, trump, call and card is listed. For meld and burying,
 * which have too many choices to list, it gives one: the proposed meld, or the first 4 cards
 * that may be buried. Conceding, allowed at any time, isn't listed.
 */
export function legalActions(state: GameState, seat: number): Action[] {
  if (state.phase === "meld") {
    return state.melds[seat] === null ? [{ type: "declareMeld", meld: proposedMeld(state, seat) }] : [];
  }
  if (seat !== state.turn) return [];
  switch (state.phase) {
    case "bidding": {
      const [low, high] = bidRange(state);
      const bids: Action[] = [];
      for (let bid = low; bid <= high; bid++) {
        bids.push({ type: "bid", bid, pass: false }, { type: "bid", bid, pass: true });
      }
      return [...bids, { type: "pass" }];
    }
    case "trump":
      return SUITS.map((suit) => ({ type: "chooseTrump", suit }));
    case "calling":
      return [...callActions(state), { type: "noCall" }];
    case "burying":
      return [{ type: "bury", cards: buryableCards(state).slice(0, BURY_SIZE).map(cardId) }];
    case "playing":
      return playableCards(state.hands[seat] ?? [], state.currentTrick, state.trump).map((card) => ({
        type: "play",
        card: cardId(card),
      }));
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------------------------
// Making a move

/**
 * The seat winning these cards so far: the highest trump or, if there is none, the highest card
 * of the suit led. Of identical cards, the one played first wins.
 */
export function trickWinner(plays: readonly Play[], trump: Suit | null): number {
  const first = plays[0];
  if (!first) throw new Error("No cards played");
  let best = first;
  for (const play of plays.slice(1)) {
    const beatsWithTrump = play.card.suit === trump && best.card.suit !== trump;
    const beatsInSuit =
      play.card.suit === best.card.suit && rankStrength(play.card.rank) > rankStrength(best.card.rank);
    if (beatsWithTrump || beatsInSuit) best = play;
  }
  return best.seat;
}

/** The points in some cards: 1 for each A, 10 and K. */
export function counterPoints(cards: readonly Card[]): number {
  return cards.filter(isCounter).length;
}

/** Makes a move for a seat, or says why it isn't allowed. */
export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  if (state.phase === "gameOver") return { ok: false, error: "The game is over" };
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.playerCount) return { ok: false, error: "No such seat" };
  if (action.type === "concede") return concede(state, seat, action.concede === true);
  if (state.phase === "handOver") return { ok: false, error: "The hand is over" };
  if (action.type === "declareMeld") return declareMeld(state, seat, action.meld);
  if (seat !== state.turn) return { ok: false, error: "It isn't your turn" };

  switch (action.type) {
    case "bid":
      return bid(state, seat, action.bid, action.pass === true);
    case "pass":
      return bid(state, seat, null, true);
    case "chooseTrump":
      return chooseTrump(state, seat, action.suit);
    case "call":
      return call(state, seat, action);
    case "noCall":
      if (state.phase !== "calling") return { ok: false, error: "It isn't time to call" };
      return { ok: true, state: startMeld(state) };
    case "bury":
      return bury(state, seat, action.cards);
    case "play":
      return play(state, seat, action.card);
    default:
      return { ok: false, error: "Unknown move" };
  }
}

function bid(state: GameState, seat: number, amount: number | null, pass: boolean): ApplyResult {
  if (state.phase !== "bidding") return { ok: false, error: "It isn't time to bid" };
  let { currentBid, highBidder } = state;
  if (amount !== null) {
    const [low, high] = bidRange(state);
    if (!Number.isInteger(amount) || amount < low || amount > high) {
      return { ok: false, error: `A bid must be from ${low} to ${high}` };
    }
    currentBid = amount;
    highBidder = seat;
  }
  const passed = state.passed.map((p, s) => p || (s === seat && pass));
  const bids = [...state.bids, { seat, bid: amount, pass }];
  const bidding = { ...state, bids, currentBid, highBidder, passed };

  // The bidding ends when everyone but the high bidder has passed (the high bidder may have
  // raised and passed). If no one bid at all, the dealer wins at the lowest bid.
  const stillIn = passed.flatMap((p, s) => (p ? [] : [s]));
  if (highBidder !== null && stillIn.every((s) => s === highBidder)) {
    return { ok: true, state: winBid(bidding, highBidder, currentBid as number) };
  }
  if (highBidder === null && stillIn.length <= 1) {
    return { ok: true, state: winBid(bidding, state.dealer, lowestBid(state.playerCount)) };
  }
  let turn = next(seat, state.playerCount);
  while (passed[turn]) turn = next(turn, state.playerCount);
  return { ok: true, state: { ...bidding, turn } };
}

/** The blind is shown to everyone and joins the bid winner's hand; they name trump next. */
function winBid(state: GameState, seat: number, amount: number): GameState {
  const hands = state.hands.map((hand, s) => (s === seat ? sortCards([...hand, ...state.blind]) : hand));
  return { ...state, hands, bidWinner: seat, bid: amount, currentBid: amount, phase: "trump", turn: seat };
}

function chooseTrump(state: GameState, seat: number, suit: Suit): ApplyResult {
  if (state.phase !== "trump") return { ok: false, error: "It isn't time to choose trump" };
  if (!SUITS.includes(suit)) return { ok: false, error: "That isn't a suit" };
  return {
    ok: true,
    state: { ...state, trump: suit, phase: "calling", askQueue: teammatesToRight(seat, state.playerCount), turn: seat },
  };
}

function sameCombination(a: Combination, b: Combination): boolean {
  return a.kind === b.kind && a.level === b.level && a.suit === b.suit && a.rank === b.rank;
}

function call(state: GameState, seat: number, action: { combination: Combination; kind: string }): ApplyResult {
  if (state.phase !== "calling") return { ok: false, error: "It isn't time to call" };
  const trump = state.trump as Suit;
  const allowed = callActions(state).some(
    (a) => a.type === "call" && a.kind === action.kind && sameCombination(a.combination, action.combination),
  );
  if (!allowed || !parseCardKind(action.kind)) {
    return { ok: false, error: "You can call only a card that completes a combination you hold the rest of" };
  }
  const missing = state.pendingCall ? [] : missingKinds(action.combination, trump, meldCards(state, seat).available);

  // Ask the teammates to the right in turn; the first with an uncalled copy must produce it.
  const asked: number[] = [];
  let from: number | null = null;
  let card: string | null = null;
  for (const teammate of state.askQueue) {
    const away = calledAway(state, teammate);
    const copy = (state.hands[teammate] ?? []).find((c) => cardKind(c) === action.kind && !away.has(cardId(c)));
    if (copy) {
      from = teammate;
      card = cardId(copy);
      break;
    }
    asked.push(teammate);
  }
  const askQueue = from === null ? [] : state.askQueue.slice(state.askQueue.indexOf(from) + 1);
  const calls = [...state.calls, { combination: action.combination, kind: action.kind, asked, from, card }];

  // A combination missing two cards gets its second call next, if anyone is left to ask.
  const second = missing.length === 2 ? missing.find((_, i) => i !== missing.indexOf(action.kind)) : undefined;
  const pendingCall = second ? { combination: action.combination, kind: second } : null;
  const called = { ...state, calls, askQueue, pendingCall };
  if (calls.length < callsAllowed(state.playerCount) && askQueue.length > 0) {
    return { ok: true, state: called };
  }
  return { ok: true, state: startMeld(called) };
}

/** Everyone declares meld at once. */
function startMeld(state: GameState): GameState {
  return {
    ...state,
    pendingCall: null,
    askQueue: [],
    melds: Array(state.playerCount).fill(null),
    phase: "meld",
    turn: null,
  };
}

function declareMeld(state: GameState, seat: number, meld: MeldUnit[]): ApplyResult {
  if (state.phase !== "meld") return { ok: false, error: "It isn't time to declare meld" };
  if (state.melds[seat] !== null) return { ok: false, error: "You have already declared your meld" };
  if (!Array.isArray(meld)) return { ok: false, error: "That isn't a meld" };
  const { available, own } = meldCards(state, seat);
  const keepFree = seat === state.bidWinner ? BURY_SIZE : 0;
  const check = checkMeld(meld, state.trump as Suit, available, { own, keepFree });
  if (!check.ok) return check;

  const melds = state.melds.map((m, s) => (s === seat ? structuredClone(meld) : m));
  if (melds.some((m) => m === null)) return { ok: true, state: { ...state, melds } };
  // Everyone has declared: the meld is laid out, and the bid winner buries.
  const meldPoints = melds.map((m) => scoreMeld(m ?? [], state.trump as Suit).points);
  return { ok: true, state: { ...state, melds, meldPoints, phase: "burying", turn: state.bidWinner } };
}

function bury(state: GameState, seat: number, ids: string[]): ApplyResult {
  if (state.phase !== "burying") return { ok: false, error: "It isn't time to bury" };
  if (!Array.isArray(ids) || ids.length !== BURY_SIZE || new Set(ids).size !== BURY_SIZE) {
    return { ok: false, error: `Bury ${BURY_SIZE} different cards` };
  }
  const buryable = new Map(buryableCards(state).map((card) => [cardId(card), card]));
  const buried: Card[] = [];
  for (const id of ids) {
    const card = buryable.get(id);
    if (!card) return { ok: false, error: "You can't bury cards of your meld or held for a call, or other players' cards" };
    buried.push(card);
  }
  const hands = state.hands.map((hand, s) => (s === seat ? hand.filter((card) => !ids.includes(cardId(card))) : hand));
  return {
    ok: true,
    state: {
      ...state,
      hands,
      buried: sortCards(buried),
      buriedTrump: buried.filter((card) => card.suit === state.trump).length,
      phase: "playing",
      currentTrick: { leader: seat, plays: [], winner: null },
      turn: seat,
    },
  };
}

function play(state: GameState, seat: number, id: string): ApplyResult {
  if (state.phase !== "playing" || !state.currentTrick) return { ok: false, error: "It isn't time to play a card" };
  const hand = state.hands[seat] ?? [];
  const card = hand.find((c) => cardId(c) === id);
  if (!card) return { ok: false, error: "You don't have that card" };
  if (!playableCards(hand, state.currentTrick, state.trump).includes(card)) {
    return { ok: false, error: "That card isn't allowed: follow suit and beat the trick if you can, or else trump" };
  }

  const hands = state.hands.map((h, s) => (s === seat ? h.filter((c) => c !== card) : h));
  const plays = [...state.currentTrick.plays, { seat, card }];
  if (plays.length < state.playerCount) {
    return {
      ok: true,
      state: { ...state, hands, currentTrick: { ...state.currentTrick, plays }, turn: next(seat, state.playerCount) },
    };
  }

  // The trick is complete: its points go to the winner's team, and the winner leads next.
  const winner = trickWinner(plays, state.trump);
  const team = teamOf(winner);
  const tricks = [...state.tricks, { ...state.currentTrick, plays, winner }];
  const last = tricks.length === handSize(state.playerCount);
  const points = counterPoints(plays.map((p) => p.card)) + (last ? lastTrickBonus(state.playerCount) : 0);
  const trickPoints = state.trickPoints.map((p, t) => (t === team ? p + points : p)) as [number, number];
  const tricksTaken = state.tricksTaken.map((n, t) => (t === team ? n + 1 : n)) as [number, number];
  const played = { ...state, hands, tricks, trickPoints, tricksTaken };
  if (!last) {
    return { ok: true, state: { ...played, currentTrick: { leader: winner, plays: [], winner: null }, turn: winner } };
  }
  return { ok: true, state: finishHand({ ...played, currentTrick: null }) };
}

/** The result of a hand for each team (see "Scoring" in RULES.md). */
export function handResult(state: GameState): HandResult {
  const bidWinner = state.bidWinner as number;
  const bid = state.bid as number;
  const bidTeam = teamOf(bidWinner);
  const teams = ([0, 1] as const).map((team): TeamResult => {
    const meld = state.meldPoints.reduce((sum, points, seat) => sum + (teamOf(seat) === team ? points : 0), 0);
    const buried = team === bidTeam ? counterPoints(state.buried) : 0;
    const tricks = state.trickPoints[team];
    const tookTrick = state.tricksTaken[team] > 0;
    const total = meld + buried + tricks;
    if (team === bidTeam) {
      const made = tookTrick && total >= bid;
      return { team, meld, buried, tricks, tookTrick, total, made, points: made ? total : -bid };
    }
    return { team, meld, buried, tricks, tookTrick, total, made: null, points: tookTrick ? total : 0 };
  }) as [TeamResult, TeamResult];
  return { bidWinner, bid, trump: state.trump as Suit, buried: state.buried, teams };
}

/** Scores the hand, and ends the game if a team has reached the winning score (500 or 1000). */
function finishHand(state: GameState): GameState {
  const lastHand = handResult(state);
  const scores = state.scores.map((score, team) => score + (lastHand.teams[team]?.points ?? 0)) as [number, number];
  const reached = ([0, 1] as const).filter((team) => scores[team] >= winningScore(state.playerCount));
  // If both teams reach it in the same hand, the bid winner's team wins.
  const winner = reached.length === 2 ? teamOf(lastHand.bidWinner) : (reached[0] ?? null);
  return { ...state, scores, lastHand, winner, phase: winner === null ? "handOver" : "gameOver", turn: null };
}

/** A vote to concede, or to take the vote back. A team concedes when most of its players vote to. */
function concede(state: GameState, seat: number, vote: boolean): ApplyResult {
  const votes = state.concede.map((v, s) => (s === seat ? vote : v));
  const team = teamOf(seat);
  const teamVotes = votes.filter((v, s) => v && teamOf(s) === team).length;
  if (teamVotes * 2 > state.playerCount / 2) {
    return {
      ok: true,
      state: { ...state, concede: votes, conceded: team, winner: (1 - team) as Team, phase: "gameOver", turn: null },
    };
  }
  return { ok: true, state: { ...state, concede: votes } };
}
