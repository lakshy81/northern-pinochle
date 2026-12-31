import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type GameState, newGame, proposedMeld, view } from "@pinochle/engine";
import { FAST_BID_DELAY, FAST_MOVE_DELAY, Table } from "../src";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A seed where, with this many players, seat 0 deals, so seat 1 bids first. */
function seedWhereSeat1BidsFirst(players: number): number {
  for (let seed = 0; ; seed++) if (newGame(players, { seed }).dealer === 0) return seed;
}

/** A seed where seat 0 bids first. */
function seedWhereSeat0BidsFirst(players: number): number {
  for (let seed = 0; ; seed++) if (newGame(players, { seed }).dealer === players - 1) return seed;
}

/** Runs the clock until the game reaches a phase, or gives up. */
function runUntil(table: Table, done: (state: GameState) => boolean, step = 500): void {
  for (let i = 0; i < 10_000 && !done(table.state); i++) vi.advanceTimersByTime(step);
}

describe("computer players", () => {
  it("move on their own after their delay, and never for a person without a time limit", () => {
    const table = new Table({ computers: [false, true, true, true], seed: seedWhereSeat1BidsFirst(4), moveDelay: 500 });
    vi.advanceTimersByTime(499);
    expect(table.state.bids).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(table.state.bids).toHaveLength(1);
    runUntil(table, (s) => s.turn === 0 || s.phase !== "bidding");
    if (table.state.turn === 0) {
      vi.advanceTimersByTime(600_000);
      expect(table.state.turn).toBe(0);
      expect(table.status().turnEndsAt).toBeNull();
    }
    table.close();
  });

  it("can't be moved for by a person", () => {
    const table = new Table({ computers: [false, true, true, true], seed: seedWhereSeat1BidsFirst(4) });
    expect(table.move(1, { type: "pass" })).toBe("That seat is a computer player");
    table.close();
  });

  it("declare their meld together while the person takes their time", () => {
    const table = new Table({ computers: [false, true, true, true], seed: seedWhereSeat0BidsFirst(4), moveDelay: 100 });
    expect(table.move(0, { type: "pass" })).toBeNull();
    runUntil(table, (s) => s.phase === "meld" || (s.phase !== "bidding" && s.bidWinner === 0), 100);
    if (table.state.bidWinner === 0) return table.close(); // The dealer was stuck with the bid: not this test.
    vi.advanceTimersByTime(100);
    expect(table.state.melds.map((m) => m !== null)).toEqual([false, true, true, true]);
    vi.advanceTimersByTime(600_000);
    expect(table.state.phase).toBe("meld");
    expect(table.move(0, { type: "declareMeld", meld: proposedMeld(table.state, 0) })).toBeNull();
    expect(table.state.phase).toBe("burying");
    table.close();
  });

  it("play whole games on their own", () => {
    for (const players of [4, 6, 8]) {
      const table = new Table({ computers: Array(players).fill(true), seed: players, moveDelay: 1, trickDelay: 1, nextHandDelay: 1 });
      runUntil(table, (s) => s.phase === "gameOver", 1000);
      expect(table.state.phase).toBe("gameOver");
      // The last trick is shown for a moment, then the game is over.
      vi.advanceTimersByTime(1);
      expect(table.status().showingTrick).toBe(false);
      table.close();
    }
  });
});

describe("showing each bid", () => {
  it("pauses after a bid before the next player's turn, with no one highlighted", () => {
    const table = new Table({ computers: [false, true, true, true], seed: seedWhereSeat0BidsFirst(4), moveDelay: 500, bidDelay: 1000 });
    // The person bids and is still in the bidding, so the waits are the usual ones.
    expect(table.move(0, { type: "bid", bid: 50, pass: false })).toBeNull();
    expect(table.status().showingBid).toBe(true);
    vi.advanceTimersByTime(999);
    expect(table.status().showingBid).toBe(true);
    vi.advanceTimersByTime(1);
    expect(table.status().showingBid).toBe(false);
    // Then the next player, a computer, takes its own time.
    vi.advanceTimersByTime(499);
    expect(table.state.bids).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(table.state.bids).toHaveLength(2);
    expect(table.status().showingBid).toBe(true);
    table.close();
  });
});

describe("showing everyone's meld", () => {
  it("waits, once all have declared, until the person has looked at it", () => {
    const table = new Table({ computers: [false, true, true, true], seed: 1, moveDelay: 10 });
    table.pause();
    (table as unknown as { game: GameState }).game = { ...table.state, phase: "meld", turn: null, bidWinner: 1, bid: 50, trump: "hearts" };
    table.resume();
    vi.advanceTimersByTime(10);
    expect(table.move(0, { type: "declareMeld", meld: proposedMeld(table.state, 0) })).toBeNull();
    expect(table.state.phase).toBe("burying");
    expect(table.status().showingMeld).toBe(true);
    // The bid winner, a computer player, waits to bury.
    vi.advanceTimersByTime(600_000);
    expect(table.state.phase).toBe("burying");
    table.meldLooked(0);
    expect(table.status().showingMeld).toBe(false);
    vi.advanceTimersByTime(10);
    expect(table.state.phase).toBe("playing");
    table.close();
  });
});

describe("bidding automatically for a person", () => {
  /** A table where seat 0 bids first and the computer players are told to bid by fixed rules. */
  function table(moveDelay = 1000) {
    return new Table({ computers: [false, true, true, true], seed: seedWhereSeat0BidsFirst(4), moveDelay, bidDelay: 1000 });
  }

  it("bids the least raise over the other team up to the limit, then stops and lets the person decide", () => {
    const t = table();
    expect(t.setAutoBid(0, 52)).toBeNull();
    expect(t.autoBid(0)).toBe(52);
    vi.advanceTimersByTime(FAST_MOVE_DELAY);
    expect(t.state.bids[0]).toEqual({ seat: 0, bid: 50, pass: false });
    // Run on until it is seat 0's turn again, or the bidding is over.
    for (let i = 0; i < 200 && t.state.phase === "bidding" && t.autoBid(0) !== null; i++) vi.advanceTimersByTime(100);
    const mine = t.state.bids.filter((b) => b.seat === 0);
    expect(mine.every((b) => b.bid !== null && b.bid <= 52 && !b.pass)).toBe(true);
    if (t.state.phase === "bidding" && t.state.turn === 0) {
      // It stopped: the next raise would be past 52, or the teammate has the bid.
      expect(t.autoBidEnded(0)).toBe(52);
      expect(t.status().turnEndsAt).toBeNull();
      expect(t.move(0, { type: "pass" })).toBeNull();
      expect(t.autoBidEnded(0)).toBeNull();
    }
    t.close();
  });

  it("goes fast while no person has a decision to make in the bidding", () => {
    const t = table(2000);
    expect(t.move(0, { type: "pass" })).toBeNull();
    // The person has passed: the bid is shown and the computer players move after short waits.
    vi.advanceTimersByTime(FAST_BID_DELAY + FAST_MOVE_DELAY);
    expect(t.state.bids.length).toBeGreaterThanOrEqual(2);
    t.close();
  });

  it("can only be set while the person is bidding, and is forgotten after the bidding", () => {
    const t = table();
    expect(t.move(0, { type: "pass" })).toBeNull();
    expect(t.setAutoBid(0, 60)).toBe("You can bid automatically only while you are bidding");
    expect(t.setAutoBid(0, null)).toBeNull();
    t.close();
  });
});

describe("the turn timer", () => {
  it("gives a person their time, then a computer player moves for them, marked as played for them", () => {
    const table = new Table({ computers: [false, false, true, true], seed: seedWhereSeat0BidsFirst(4), turnLimit: 60_000 });
    expect(table.state.turn).toBe(0);
    expect(table.status().turnEndsAt).toBe(Date.now() + 60_000);
    vi.advanceTimersByTime(60_000);
    expect(table.state.bids).toHaveLength(1);
    expect(table.status().playedFor).toEqual([0]);
    expect(table.state.turn).toBe(1);
    table.close();
  });

  it("gives longer for the bigger decisions, such as declaring meld", () => {
    const table = new Table({ computers: [false, true, true, true], seed: 1, moveDelay: 10, turnLimit: 1000, decisionLimit: 5000 });
    // Jump to the meld, with seat 1 the bid winner and hearts trump.
    table.pause();
    const meld: GameState = { ...table.state, phase: "meld", turn: null, bidWinner: 1, bid: 50, trump: "hearts" };
    (table as unknown as { game: GameState }).game = meld;
    table.resume();
    vi.advanceTimersByTime(10); // The computer players declare.
    expect(table.state.melds.map((m) => m !== null)).toEqual([false, true, true, true]);
    expect(table.status().turnEndsAt).toBe(Date.now() + 5000);
    vi.advanceTimersByTime(4999);
    expect(table.state.melds[0]).toBeNull();
    vi.advanceTimersByTime(1);
    expect(table.state.melds[0]).not.toBeNull();
    expect(table.status().playedFor).toContain(0);
    table.close();
  });
});

describe("pause, conceding and the next hand", () => {
  it("stops computer players while paused", () => {
    const table = new Table({ computers: [false, true, true, true], seed: seedWhereSeat1BidsFirst(4), moveDelay: 500 });
    table.pause();
    vi.advanceTimersByTime(10_000);
    expect(table.state.bids).toHaveLength(0);
    table.resume();
    vi.advanceTimersByTime(500);
    expect(table.state.bids).toHaveLength(1);
    table.close();
  });

  it("ends a practice game when the person concedes, their computer teammate voting with them", () => {
    const table = new Table({ computers: [false, true, true, true], seed: 1 });
    expect(table.move(0, { type: "concede", concede: true })).toBeNull();
    expect(table.state).toMatchObject({ phase: "gameOver", conceded: 0, winner: 1 });
    table.close();
  });

  it("starts the next hand when the person is ready", () => {
    const table = new Table({ computers: [false, true, true, true], seed: 1 });
    const over = { ...table.state, phase: "handOver" as const, turn: null };
    (table as unknown as { game: GameState }).game = over;
    table.nextHand(0);
    expect(table.state.phase).toBe("bidding");
    expect(table.state.handNumber).toBe(2);
    expect(view(table.state, 0).hand).toHaveLength(19);
    table.close();
  });
});
