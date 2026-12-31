// What one seat may see of a game. Other players' cards are never in it, nor the blind before the
// bidding ends, nor the buried cards before the hand is over (except to the bid winner), so they
// are never in anything a player's device receives.

import { type Card, type Suit, cardId } from "./cards";
import {
  type Action,
  type BidEntry,
  type Call,
  type GameState,
  type HandResult,
  type Phase,
  type Team,
  type Trick,
  buryableCards,
  callKeptCards,
  meldCards,
  legalActions,
} from "./game";
import type { MeldUnit } from "./meld";

export interface PlayerView {
  seat: number;
  playerCount: number;
  phase: Phase;
  turn: number | null;
  handNumber: number;
  dealer: number;
  /** This seat's own cards. */
  hand: Card[];
  /** How many cards each seat holds. */
  handSizes: number[];
  /** The blind, once the bidding is over. */
  blind: Card[] | null;
  bids: BidEntry[];
  currentBid: number | null;
  highBidder: number | null;
  passed: boolean[];
  bidWinner: number | null;
  bid: number | null;
  trump: Suit | null;
  calls: Call[];
  /** Who has declared meld. */
  meldDeclared: boolean[];
  /** Everyone's meld once all have declared; before that, only this seat's own. */
  melds: (MeldUnit[] | null)[];
  meldPoints: number[] | null;
  /** The buried cards: for the bid winner once buried, and for everyone at the end of the hand. */
  buried: Card[] | null;
  buriedTrump: number | null;
  /** For the bid winner while burying, the cards they may bury. */
  buryable: string[];
  /**
   * The bid winner's cards kept back by their calls, which can't be buried. Everyone sees them: the
   * bid winner shows them to the table when calling.
   */
  callKept: string[];
  /**
   * While this seat declares meld: the cards it may meld with (its own, less any called away, and
   * for the bid winner the called cards), and which of them may be left out to bury (see meldCards).
   */
  meldable: { cards: Card[]; own: string[] } | null;
  /** The completed tricks of this hand, which everyone saw played. */
  tricks: Trick[];
  currentTrick: Trick | null;
  trickPoints: [number, number];
  tricksTaken: [number, number];
  scores: [number, number];
  /** The votes to concede of this seat's own team (null for the other team's seats). */
  concede: (boolean | null)[];
  conceded: Team | null;
  lastHand: HandResult | null;
  winner: Team | null;
  /** What this seat may do now (see legalActions). */
  legalActions: Action[];
}

export function view(state: GameState, seat: number): PlayerView {
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.playerCount) throw new RangeError("No such seat");
  const bidding = state.phase === "bidding";
  const meldShown = !bidding && !["trump", "calling", "meld"].includes(state.phase);
  const isBidWinner = seat === state.bidWinner;
  const handDone = state.phase === "handOver" || state.phase === "gameOver";
  return structuredClone({
    seat,
    playerCount: state.playerCount,
    phase: state.phase,
    turn: state.turn,
    handNumber: state.handNumber,
    dealer: state.dealer,
    hand: state.hands[seat] ?? [],
    handSizes: state.hands.map((hand) => hand.length),
    blind: bidding ? null : state.blind,
    bids: state.bids,
    currentBid: state.currentBid,
    highBidder: state.highBidder,
    passed: state.passed,
    bidWinner: state.bidWinner,
    bid: state.bid,
    trump: state.trump,
    calls: state.calls,
    meldDeclared: state.melds.map((m) => m !== null),
    melds: state.melds.map((m, s) => (meldShown || s === seat ? m : null)),
    meldPoints: meldShown ? state.meldPoints : null,
    buried: state.buried.length > 0 && (isBidWinner || handDone) ? state.buried : null,
    buriedTrump: state.buriedTrump,
    buryable: state.phase === "burying" && isBidWinner ? buryableCards(state).map(cardId) : [],
    callKept: callKeptCards(state),
    meldable:
      state.phase === "meld" && state.melds[seat] === null
        ? (({ available, own }) => ({ cards: available, own }))(meldCards(state, seat))
        : null,
    tricks: state.tricks,
    currentTrick: state.currentTrick,
    trickPoints: state.trickPoints,
    tricksTaken: state.tricksTaken,
    scores: state.scores,
    concede: state.concede.map((vote, s) => (s % 2 === seat % 2 ? vote : null)),
    conceded: state.conceded,
    lastHand: state.lastHand,
    winner: state.winner,
    legalActions: legalActions(state, seat),
  });
}
