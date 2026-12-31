import { describe, expect, it } from "vitest";
import {
  type Card,
  type GameState,
  type PlayerView,
  apply,
  newGame,
  startNextHand,
  view,
} from "@pinochle/engine";
import { chooseAction, expectedCallGain, signals, teamEstimate, teammateHoldsChance } from "../src";
import { cards, hands } from "../../engine/test/helpers";

/** A view of a 4-player game, with the given changes. */
function viewWith(changes: Partial<GameState>, seat = 0): PlayerView {
  return view({ ...newGame(4, { seed: 3 }), ...changes }, seat);
}

describe("whole games between Standard players", () => {
  it("finish with only legal moves, for 4, 6 and 8 players", { timeout: 60_000 }, () => {
    for (const players of [4, 6, 8]) {
      for (let game = 0; game < 4; game++) {
        let state = newGame(players, { seed: 1000 * players + game });
        let moves = 0;
        while (state.phase !== "gameOver") {
          if (++moves > 200_000) throw new Error("The game didn't end");
          if (state.phase === "handOver") {
            state = startNextHand(state);
            continue;
          }
          const seat = state.phase === "meld" ? state.melds.findIndex((m) => m === null) : (state.turn as number);
          const result = apply(state, seat, chooseAction(view(state, seat)));
          if (!result.ok) throw new Error(result.error);
          state = result.state;
        }
        expect(state.winner).not.toBeNull();
        expect(Math.max(...state.scores)).toBeGreaterThanOrEqual(1000);
      }
    }
  });
});

describe("bidding", () => {
  const strong = "AH AH 10H 10H KH KH QH QH JH JH AS AD AC KS QS JD 9S 9C 9D";
  const weak = "JS JS JD 9H QC JC 9S 10D KS JH 9C QD JC 10S 9D QH JS 10C KD";

  it("bids with a strong hand and passes with a weak one", () => {
    const [mine] = hands(strong);
    expect(chooseAction(viewWith({ hands: [mine as Card[], [], [], []], turn: 0, dealer: 3 })).type).toBe("bid");
    const [poor] = hands(weak);
    expect(chooseAction(viewWith({ hands: [poor as Card[], [], [], []], turn: 0, dealer: 3 }))).toEqual({ type: "pass" });
  });

  it("counts what a called card would add, weighed by the chance a teammate has it", () => {
    // Two each of A, 10, K, Q of hearts and one J: the best meld is a double marriage (30), and
    // calling the J♥ would make a double run (150), adding 120.
    const [hand] = hands("AH 10H KH QH JH AH 10H KH QH 9S 9C JC JC QD QD JS JS 10C 10D");
    const gain = expectedCallGain(hand as Card[], "hearts", 4);
    const chance = teammateHoldsChance(hand as Card[], "J-hearts", 4);
    expect(chance).toBeGreaterThan(0.6);
    expect(chance).toBeLessThan(1);
    expect(gain).toBeCloseTo(120 * chance, 5);
    // With 8 players, three teammates make it far more likely.
    expect(teammateHoldsChance(hand as Card[], "J-hearts", 8)).toBeGreaterThan(0.95);
  });

  it("counts a teammate's raise and pass as ten times the raise in meld", () => {
    const bids = [{ seat: 2, bid: 53, pass: true }];
    expect(signals(viewWith({ bids, currentBid: 53, highBidder: 2 }))[2]).toBe(30);
  });

  it("expects less from a teammate who passed than from one who bid", () => {
    const [mine] = hands(weak);
    const base = { hands: [mine as Card[], [], [], []], turn: 0 };
    const passed = teamEstimate(viewWith({ ...base, bids: [{ seat: 2, bid: null, pass: true }] })).total;
    const bid = teamEstimate(viewWith({ ...base, bids: [{ seat: 2, bid: 50, pass: false }] })).total;
    expect(bid).toBeGreaterThan(passed);
  });

  it("doesn't outbid its teammate, but signals its meld by raising and passing", () => {
    const [mine] = hands(strong);
    const v = viewWith({
      hands: [mine as Card[], [], [], []],
      bids: [{ seat: 2, bid: 50, pass: false }, { seat: 3, bid: null, pass: true }],
      currentBid: 50,
      highBidder: 2,
      passed: [false, false, false, true],
      turn: 0,
    });
    const action = chooseAction(v);
    expect(action).toMatchObject({ type: "bid", pass: true });
  });
});

describe("burying and playing", () => {
  it("buries side-suit counters and low cards, not trump or Aces", () => {
    const [mine] = hands("AH 10H KH QH JH 9C 10C KD AS JS QD JC KS 10S 9D JD QC 10D AC KC JS QS 9S");
    const state: GameState = {
      ...newGame(4, { seed: 3 }),
      hands: [mine as Card[], [], [], []],
      bidWinner: 0,
      bid: 50,
      trump: "hearts",
      phase: "burying",
      turn: 0,
      melds: [[{ kind: "run", cards: ["A-hearts-1", "10-hearts-1", "K-hearts-1", "Q-hearts-1", "J-hearts-1"] }], [], [], []],
    };
    const action = chooseAction(view(state, 0));
    expect(action.type).toBe("bury");
    const buried = action.type === "bury" ? action.cards : [];
    expect(buried.some((id) => id.includes("hearts") || id.startsWith("A-"))).toBe(false);
  });

  const trickState = (hand: string, plays: [number, string][], turn: number): GameState => {
    const own = cards(hand, new Map([["x", 0]]));
    return {
      ...newGame(4, { seed: 3 }),
      hands: [[], [], [], []].map((h, s) => (s === turn ? own : h)) as Card[][],
      bidWinner: 0,
      bid: 50,
      trump: "hearts",
      phase: "playing",
      turn,
      currentTrick: {
        leader: plays[0]?.[0] ?? turn,
        plays: plays.map(([seat, text]) => ({ seat, card: cards(text, new Map([[text, 5]]))[0] as Card })),
        winner: null,
      },
    };
  };

  it("gives a counter to a teammate sure to win the trick", () => {
    // Seat 1 led, seat 2 (seat 0's teammate) won with the Ace, seat 3 followed low; seat 0 is last.
    const state = trickState("KS 9S QS", [[1, "QS"], [2, "AS"], [3, "JS"]], 0);
    expect(chooseAction(view(state, 0))).toEqual({ type: "play", card: "K-spades-1" });
  });

  it("takes a trick with counters in it as cheaply as it can, and otherwise plays low", () => {
    const take = trickState("10D AD 9H JH", [[3, "KC"]], 0);
    // No clubs: must trump, and the 9 is the cheapest trump that wins.
    expect(chooseAction(view(take, 0))).toEqual({ type: "play", card: "9-hearts-1" });
    const low = trickState("10D AD JD QD", [[3, "AD"]], 0);
    // Can't beat the Ace: plays its lowest, keeping counters.
    expect(chooseAction(view(low, 0))).toEqual({ type: "play", card: "J-diamonds-1" });
  });
});
