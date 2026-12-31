// A game in progress at a table: the rules engine plus everything about time. Computer players
// move after a short wait; each bid and each finished trick is shown for a moment; once everyone
// has declared, the meld is shown until every person has looked at it; a person can have the
// bidding done for them up to a limit, and the bidding hurries along while no person has a
// decision to make in it; a person's turn can have a time limit, after which a computer player
// moves for them; and the game can be paused.
//
// Used by the practice game in the browser, and later by the game server, so they behave the
// same. It knows nothing about screens or networks.

import { type Level, chooseAction } from "@pinochle/bots";
import {
  type Action,
  type GameState,
  type PlayerView,
  apply,
  legalActions,
  newGame,
  startNextHand,
  teamOf,
  view,
} from "@pinochle/engine";

export interface TableOptions {
  /** One entry per seat, in playing order: true for a computer player, false for a person. */
  computers: boolean[];
  /** How well the computer players play, and the one that moves for a person whose time runs out. */
  level?: Level;
  /** Fixes the deals, to replay a game. */
  seed?: number;
  /** How long a computer player takes to move, in milliseconds. */
  moveDelay?: number;
  /**
   * How long a finished trick is shown, in milliseconds, before the game goes on: before the
   * next leader is highlighted (and, if a computer player, starts its move) or the hand ends.
   */
  trickDelay?: number;
  /** How long a bid or pass is shown, in milliseconds, before the next player's turn. */
  bidDelay?: number;
  /**
   * How long a person has for a bid or a card, in milliseconds, before a computer player moves
   * for them. Null for no limit.
   */
  turnLimit?: number | null;
  /** The same for the longer decisions: trump, calling, declaring meld and burying. */
  decisionLimit?: number | null;
  /**
   * How long after a hand is over the next one starts on its own, in milliseconds. Null to wait
   * until every person who is present is ready.
   */
  nextHandDelay?: number | null;
}

export interface TableStatus {
  paused: boolean;
  /** A finished trick is being shown: no one is highlighted for a moment. */
  showingTrick: boolean;
  /** The last bid or pass is being shown: no one is highlighted for a moment. */
  showingBid: boolean;
  /**
   * Everyone's meld is being shown, once all have declared: the game waits until every person
   * who is present has looked at it.
   */
  showingMeld: boolean;
  /** Seats whose person has finished looking at the meld. */
  meldSeen: number[];
  /** When the current person's turn runs out (Date.now() milliseconds), or null. */
  turnEndsAt: number | null;
  /** When the next hand starts on its own (Date.now() milliseconds), or null. */
  nextHandAt: number | null;
  /** Seats whose person is away (not connected). */
  away: number[];
  /** Seats whose last move was made for them by a computer player, because their time ran out. */
  playedFor: number[];
  /** Seats whose person is ready for the next hand. */
  ready: number[];
}

/** Names for computer players, in the order seats are filled. */
export const COMPUTER_NAMES = ["Ada", "Bo", "Cleo", "Dev", "Ezra", "Fay", "Gus"];

export const DEFAULT_MOVE_DELAY = 2000;
export const DEFAULT_TRICK_DELAY = 2000;
export const DEFAULT_BID_DELAY = 2000;
/** The waits while no person has a decision to make in the bidding, so it moves along. */
export const FAST_MOVE_DELAY = 300;
export const FAST_BID_DELAY = 500;

/** The phases where a turn is one of the longer decisions. */
const DECISIONS = new Set(["trump", "calling", "meld", "burying"]);

export class Table {
  private game: GameState;
  private readonly computers: boolean[];
  private readonly level: Level;
  private readonly moveDelay: number;
  private readonly trickDelay: number;
  private readonly bidDelay: number;
  private readonly turnLimit: number | null;
  private readonly decisionLimit: number | null;
  private readonly nextHandDelay: number | null;
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private paused = false;
  private closed = false;
  private showingTrick = false;
  private showingBid = false;
  private showingMeld = false;
  private readonly meldSeen = new Set<number>();
  /** The bid up to which a computer player bids for a person, by seat. Not shown to others. */
  private readonly autoBids = new Map<number, number>();
  /** Seats whose automatic bidding stopped because the bidding went past it, with its limit. */
  private readonly autoBidsEnded = new Map<number, number>();
  private turnEndsAt: number | null = null;
  private nextHandAt: number | null = null;
  private readonly away = new Set<number>();
  /** Away seats whose turn already ran out once: later turns are moved for them at once. */
  private readonly timedOutAway = new Set<number>();
  private readonly playedFor = new Set<number>();
  private readonly ready = new Set<number>();

  constructor(options: TableOptions) {
    this.computers = [...options.computers];
    this.level = options.level ?? "standard";
    this.game = newGame(this.computers.length, options.seed === undefined ? {} : { seed: options.seed });
    this.moveDelay = options.moveDelay ?? DEFAULT_MOVE_DELAY;
    this.trickDelay = options.trickDelay ?? DEFAULT_TRICK_DELAY;
    this.bidDelay = options.bidDelay ?? DEFAULT_BID_DELAY;
    this.turnLimit = options.turnLimit ?? null;
    this.decisionLimit = options.decisionLimit === undefined ? this.turnLimit : options.decisionLimit;
    this.nextHandDelay = options.nextHandDelay ?? null;
    this.scheduleNext();
  }

  get state(): GameState {
    return this.game;
  }

  get playerCount(): number {
    return this.computers.length;
  }

  isComputer(seat: number): boolean {
    return this.computers[seat] === true;
  }

  view(seat: number): PlayerView {
    return view(this.game, seat);
  }

  status(): TableStatus {
    const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);
    return {
      paused: this.paused,
      showingTrick: this.showingTrick,
      showingBid: this.showingBid,
      showingMeld: this.showingMeld,
      meldSeen: sorted(this.meldSeen),
      turnEndsAt: this.turnEndsAt,
      nextHandAt: this.nextHandAt,
      away: sorted(this.away),
      playedFor: sorted(this.playedFor),
      ready: sorted(this.ready),
    };
  }

  /** Calls `listener` after every change. Returns a function that stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A person's move. Returns why it isn't allowed, or null. */
  move(seat: number, action: Action): string | null {
    if (this.closed) return "The game has ended";
    if (this.isComputer(seat)) return "That seat is a computer player";
    if (action.type === "concede") return this.concede(seat, action.concede);
    const result = apply(this.game, seat, action);
    if (!result.ok) return result.error;
    this.playedFor.delete(seat);
    this.autoBidsEnded.delete(seat);
    this.update(result.state);
    return null;
  }

  /**
   * Bids for a person, up to `limit`, raising by the least over the other team; null to stop.
   * It stops by itself when the bid would go past the limit or a teammate has the bid, and the
   * person decides again. Returns why it can't be set, or null.
   */
  setAutoBid(seat: number, limit: number | null): string | null {
    if (this.closed || this.isComputer(seat)) return "That seat can't bid automatically";
    if (limit === null) {
      this.autoBids.delete(seat);
    } else {
      if (this.game.phase !== "bidding" || this.game.passed[seat]) return "You can bid automatically only while you are bidding";
      if (!Number.isInteger(limit)) return "That isn't a bid";
      this.autoBids.set(seat, limit);
    }
    this.autoBidsEnded.delete(seat);
    this.scheduleNext();
    this.notify();
    return null;
  }

  /** The limit this person's automatic bidding is set to, or null. */
  autoBid(seat: number): number | null {
    return this.autoBids.get(seat) ?? null;
  }

  /** The limit at which this person's automatic bidding stopped, until they move, or null. */
  autoBidEnded(seat: number): number | null {
    return this.autoBidsEnded.get(seat) ?? null;
  }

  /** A person has finished looking at everyone's meld. The game goes on once all present have. */
  meldLooked(seat: number): void {
    if (this.closed || !this.showingMeld || this.isComputer(seat)) return;
    this.meldSeen.add(seat);
    if (this.people().every((s) => this.away.has(s) || this.meldSeen.has(s))) this.endMeldShowing();
    else this.notify();
  }

  private endMeldShowing(): void {
    this.showingMeld = false;
    this.meldSeen.clear();
    this.scheduleNext();
    this.notify();
  }

  /**
   * A person's vote to concede, or to take it back. Computer players on their team vote with the
   * majority of its people, so in a practice game the person's vote decides.
   */
  private concede(seat: number, vote: boolean): string | null {
    let state = this.game;
    const result = apply(state, seat, { type: "concede", concede: vote });
    if (!result.ok) return result.error;
    state = result.state;
    const team = teamOf(seat);
    const people = this.people().filter((s) => teamOf(s) === team);
    const yes = people.filter((s) => state.concede[s]).length * 2 > people.length;
    for (let s = 0; s < this.playerCount && state.phase !== "gameOver"; s++) {
      if (!this.isComputer(s) || teamOf(s) !== team) continue;
      const followed = apply(state, s, { type: "concede", concede: yes });
      if (followed.ok) state = followed.state;
    }
    this.update(state);
    return null;
  }

  /** A person is ready for the next hand. It starts when everyone present is ready. */
  nextHand(seat: number): void {
    if (this.closed || this.game.phase !== "handOver" || this.isComputer(seat)) return;
    this.ready.add(seat);
    const waitingFor = this.people().filter((s) => !this.away.has(s) && !this.ready.has(s));
    if (waitingFor.length === 0) this.startNextHand();
    else this.notify();
  }

  pause(): void {
    if (this.paused || this.closed) return;
    this.paused = true;
    this.cancelTimer();
    this.notify();
  }

  /** The game goes on, with every clock starting again from its full time. */
  resume(): void {
    if (!this.paused || this.closed) return;
    this.paused = false;
    this.scheduleNext();
    this.notify();
  }

  /** A person has left (lost connection) or come back. */
  setAway(seat: number, away: boolean): void {
    if (this.closed || this.isComputer(seat) || this.away.has(seat) === away) return;
    if (away) {
      this.away.add(seat);
    } else {
      this.away.delete(seat);
      this.timedOutAway.delete(seat);
      // Coming back on their own turn gives them the full time for it.
      if (this.waitingOn().includes(seat)) this.scheduleNext();
    }
    // Everyone else may now be ready for the next hand.
    if (away && this.game.phase === "handOver" && this.ready.size > 0) {
      const waitingFor = this.people().filter((s) => !this.away.has(s) && !this.ready.has(s));
      if (waitingFor.length === 0) return this.startNextHand();
    }
    this.notify();
  }

  close(): void {
    this.closed = true;
    this.cancelTimer();
    this.listeners.clear();
  }

  private people(): number[] {
    return this.computers.flatMap((computer, seat) => (computer ? [] : [seat]));
  }

  /** The seats the game is waiting on: whose turn it is, or everyone yet to declare meld. */
  private waitingOn(): number[] {
    if (this.game.phase === "meld") return this.game.melds.flatMap((m, seat) => (m === null ? [seat] : []));
    return this.game.turn === null ? [] : [this.game.turn];
  }

  /** The bid to make for a person bidding automatically up to `limit`, or null to stop. */
  private autoBidFor(seat: number, limit: number): number | null {
    const high = this.game.highBidder;
    if (high !== null && teamOf(high) === teamOf(seat)) return null;
    const lowest = legalActions(this.game, seat).find((a) => a.type === "bid");
    return lowest?.type === "bid" && lowest.bid <= limit ? lowest.bid : null;
  }

  /** In the bidding, no person has a decision to make: each has passed or bids automatically. */
  private fastBidding(): boolean {
    if (this.game.phase !== "bidding" && !(this.showingBid && this.game.phase === "trump")) return false;
    return this.people().every((s) => this.game.passed[s] || this.autoBids.has(s));
  }

  private startNextHand(): void {
    this.ready.clear();
    this.autoBids.clear();
    this.autoBidsEnded.clear();
    this.update(startNextHand(this.game));
  }

  /** Computer players move for these seats: computer players' own, or people's whose time ran out. */
  private moveFor(seats: number[]): void {
    let state = this.game;
    for (const seat of seats) {
      const result = apply(state, seat, chooseAction(view(state, seat), this.level));
      if (!result.ok) throw new Error(`Computer move for seat ${seat}: ${result.error}`);
      if (!this.isComputer(seat)) this.playedFor.add(seat);
      state = result.state;
    }
    this.update(state);
  }

  private update(state: GameState): void {
    // A move that finished a trick starts showing it; any other move ends the showing.
    this.showingTrick = state.tricks.length > this.game.tricks.length;
    // So does a bid or pass, so everyone can see it before the next player's turn.
    this.showingBid = state.handNumber === this.game.handNumber && state.bids.length > this.game.bids.length;
    // Once everyone has declared, their meld is shown until every person has looked at it.
    if (this.game.phase === "meld" && state.phase !== "meld" && this.people().length > 0) {
      this.showingMeld = true;
      this.meldSeen.clear();
    }
    if (state.phase !== "bidding") this.autoBids.clear();
    this.game = state;
    this.scheduleNext();
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.turnEndsAt = null;
    this.nextHandAt = null;
  }

  private after(delay: number, then: () => void): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      this.turnEndsAt = null;
      this.nextHandAt = null;
      then();
    }, delay);
  }

  /** Sets up what happens next on its own, if anything. */
  private scheduleNext(): void {
    this.cancelTimer();
    if (this.closed || this.paused) return;

    // The last trick of the game is shown too, before the game is over.
    if (this.showingTrick) {
      return this.after(this.trickDelay, () => {
        this.showingTrick = false;
        this.scheduleNext();
        this.notify();
      });
    }
    const fast = this.fastBidding();
    if (this.showingBid) {
      return this.after(fast ? Math.min(this.bidDelay, FAST_BID_DELAY) : this.bidDelay, () => {
        this.showingBid = false;
        this.scheduleNext();
        this.notify();
      });
    }
    if (this.game.phase === "gameOver") return;

    if (this.showingMeld) {
      if (this.people().every((s) => this.away.has(s))) return this.endMeldShowing();
      // Online, a time limit keeps one person from holding up the game.
      if (this.decisionLimit !== null) this.after(this.decisionLimit, () => this.endMeldShowing());
      return;
    }

    if (this.game.phase === "handOver") {
      if (this.nextHandDelay === null) return;
      this.nextHandAt = Date.now() + this.nextHandDelay;
      return this.after(this.nextHandDelay, () => this.startNextHand());
    }

    const waiting = this.waitingOn();
    if (waiting.length === 0) return;
    // Computer players first, and away people whose time already ran out once.
    const automatic = waiting.filter((s) => this.isComputer(s) || (this.away.has(s) && this.timedOutAway.has(s)));
    if (automatic.length > 0) return this.after(fast ? Math.min(this.moveDelay, FAST_MOVE_DELAY) : this.moveDelay, () => this.moveFor(automatic));

    // A person bidding automatically: bid for them, or stop and let them decide.
    const auto = this.game.turn !== null && this.game.phase === "bidding" ? this.autoBids.get(this.game.turn) : undefined;
    if (auto !== undefined) {
      const seat = this.game.turn as number;
      const bid = this.autoBidFor(seat, auto);
      if (bid !== null) {
        return this.after(Math.min(this.moveDelay, FAST_MOVE_DELAY), () => {
          const result = apply(this.game, seat, { type: "bid", bid, pass: false });
          if (result.ok) this.update(result.state);
        });
      }
      this.autoBids.delete(seat);
      this.autoBidsEnded.set(seat, auto);
    }

    const limit = DECISIONS.has(this.game.phase) ? this.decisionLimit : this.turnLimit;
    if (limit === null) return;
    this.turnEndsAt = Date.now() + limit;
    this.after(limit, () => {
      for (const seat of waiting) if (this.away.has(seat)) this.timedOutAway.add(seat);
      this.moveFor(waiting);
    });
  }
}
