// How the table screen talks to a game. It only uses this interface, so the same screen can show
// a practice game (everything in the browser) and an online one (through the server).

import type { Action, PlayerView } from "@pinochle/engine";
import type { MeldSetting, Reaction } from "@pinochle/protocol";

export type { MeldSetting };

export interface Seat {
  name: string;
  computer: boolean;
}

export interface ClientStatus {
  paused: boolean;
  /** A finished trick is being shown: no one is highlighted for a moment. */
  showingTrick: boolean;
  /** The last bid or pass is being shown: no one is highlighted for a moment. */
  showingBid: boolean;
  /** Everyone's meld is being shown, until every person has looked at it. */
  showingMeld: boolean;
  /** Seats whose person has finished looking at the meld. */
  meldSeen: number[];
  /** The bid up to which this player's bids are made for them, or null. */
  autoBid: number | null;
  /** The limit at which this player's automatic bidding stopped, until they bid or pass, or null. */
  autoBidEnded: number | null;
  /** When the current person's turn runs out (this device's Date.now() milliseconds), or null. */
  turnEndsAt: number | null;
  /** When the next hand starts on its own (this device's Date.now() milliseconds), or null. */
  nextHandAt: number | null;
  /** Seats whose person isn't connected. */
  away: number[];
  /** Seats whose last move was made for them by a computer player. */
  playedFor: number[];
  /** Seats ready for the next hand. */
  ready: number[];
}

export interface GameClient {
  /** An online game: other people are playing, so only the host pauses, and there are reactions. */
  readonly online: boolean;
  /** The seats, in playing order. */
  readonly seats: readonly Seat[];
  /** The seat of the person using this device. */
  readonly mySeat: number;
  /** Whether this person can pause the game. */
  readonly canPause: boolean;
  /** Whether this person can start a new game once this one is over. */
  readonly canPlayAgain: boolean;
  readonly meldSetting: MeldSetting;
  /** The game as this player sees it now. */
  current(): PlayerView;
  status(): ClientStatus;
  /** Calls `listener` after every change. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
  /** Makes a move for this player. Returns why it isn't allowed, or null. */
  send(action: Action): string | null;
  /** Has this player's bids made for them up to `limit`, or stops it (null). Returns why not, or null. */
  setAutoBid(limit: number | null): string | null;
  /** This player has finished looking at everyone's meld. */
  meldLooked(): void;
  /** After a hand is over, this player is ready for the next one. */
  nextHand(): void;
  pause(): void;
  resume(): void;
  /** Online: sends a reaction to everyone. */
  react?(reaction: Reaction): void;
  /** Online: calls `listener` for each player's reaction. Returns a function that stops it. */
  onReaction?(listener: (seat: number, reaction: Reaction) => void): () => void;
}
