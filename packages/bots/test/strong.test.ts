import { describe, expect, it } from "vitest";
import { type Card, type GameState, type PlayerView, apply, newGame, startNextHand, view } from "@pinochle/engine";
import { STRONG, chooseAction, knowledge } from "../src";
import { cards } from "../../engine/test/helpers";

/** A 4-player game in the tricks, with seat 0's hand and the tricks given. */
function inTricks(changes: Partial<GameState>, seat = 0): PlayerView {
  const base = newGame(4, { seed: 5 });
  return view(
    {
      ...base,
      phase: "playing",
      trump: "hearts",
      bidWinner: 0,
      bid: 50,
      melds: [[], [], [], []],
      meldPoints: [0, 0, 0, 0],
      buriedTrump: 0,
      ...changes,
    },
    seat,
  );
}

describe("Strong's card counting", () => {
  it("counts every copy it hasn't seen", () => {
    const k = knowledge(inTricks({ hands: [cards("AS AS"), cards("KS"), cards("QS"), cards("JS")] }));
    // Four copies of each card with 4 players: two Aces of spades are in its own hand.
    expect(k.unseen.get("A-spades")).toBe(2);
    expect(k.unseen.get("K-spades")).toBe(4);
  });

  it("knows the cards an opponent showed in meld, until they are played", () => {
    const meld = [{ kind: "around" as const, rank: "A" as const, cards: ["A-spades-2", "A-hearts-2", "A-diamonds-2", "A-clubs-2"] }];
    const k = knowledge(inTricks({ hands: [cards("KS"), cards("AS AH AD AC"), [], []], melds: [[], meld, [], []] }));
    expect(k.known[1]?.get("A-spades")).toBe(1);
    expect(k.unseen.get("A-spades")).toBe(3);
  });

  it("learns that a player who didn't follow suit is out of it, and out of trump if they didn't trump", () => {
    const trick = {
      leader: 0,
      plays: [
        { seat: 0, card: cards("KS")[0] as Card },
        { seat: 1, card: cards("JC")[0] as Card },
        { seat: 2, card: cards("QS")[0] as Card },
        { seat: 3, card: cards("JH")[0] as Card },
      ],
      winner: 3,
    };
    const k = knowledge(inTricks({ hands: [cards("AS"), cards("9C"), cards("9D"), cards("9C")], tricks: [trick] }));
    expect([...(k.void[1] ?? [])].sort()).toEqual(["hearts", "spades"]);
    expect([...(k.void[3] ?? [])]).toEqual(["spades"]);
    // Seat 2 followed with a Q under the K, so it has no A or 10 of spades.
    expect(k.ceiling[2]?.get("spades")).toBeDefined();
  });

  it("leads an Ace outside trump that no one can trump", () => {
    const v = inTricks({ hands: [cards("AS QS JD"), cards("KS QD"), cards("KS QD"), cards("KS QD")], turn: 0, currentTrick: { leader: 0, plays: [], winner: null } });
    expect(chooseAction(v, "strong")).toEqual({ type: "play", card: "A-spades-1" });
  });
});

describe("Strong's short-suit bury (the shortest side suit, all but its Aces)", () => {
  function buryFrom(hand: string): string[] {
    const v = view(
      { ...newGame(4, { seed: 5 }), phase: "burying", trump: "hearts", bidWinner: 0, bid: 50, turn: 0, hands: [cards(hand), [], [], []], melds: [[], [], [], []], meldPoints: [0, 0, 0, 0] },
      0,
    );
    const before = STRONG.shortSuit;
    STRONG.shortSuit = 2;
    try {
      const action = chooseAction(v, "strong");
      return action.type === "bury" ? [...action.cards].sort() : [];
    } finally {
      STRONG.shortSuit = before;
    }
  }
  const trump = "AH AH 10H KH QH JH ";
  const long = "AS 10S KS QS JS JS QD QD JD JD 9D AD ";

  it("buries the non-Ace cards of a short suit with an Ace in it", () => {
    // Clubs, 5 cards with an Ace, is the shortest side suit: its other 4 are buried.
    expect(buryFrom(trump + long + "AC 10C KC QC JC")).toEqual(["10-clubs-1", "J-clubs-1", "K-clubs-1", "Q-clubs-1"]);
  });

  it("with two Aces and three others, buries the three and a point card from another suit", () => {
    const buried = buryFrom(trump + long + "AC AC 10C QC JC");
    expect(buried.filter((id) => id.includes("clubs")).sort()).toEqual(["10-clubs-1", "J-clubs-1", "Q-clubs-1"]);
    expect(buried.some((id) => !id.includes("clubs"))).toBe(true);
  });

  it("with six cards and an Ace, buries the 10s and Kings first", () => {
    // Spades and diamonds are 7 cards each here, so clubs (6) is the shortest.
    const buried = buryFrom(trump + long + "KD JS " + "AC 10C 10C KC QC JC");
    expect(buried.filter((id) => id.includes("clubs"))).toEqual(expect.arrayContaining(["10-clubs-1", "10-clubs-2", "K-clubs-1"]));
  });
});

describe("whole games between Strong and Standard players", () => {
  it("finish with only legal moves, for 4, 6 and 8 players", { timeout: 60_000 }, () => {
    for (const players of [4, 6, 8]) {
      let state = newGame(players, { seed: 77 * players });
      let moves = 0;
      while (state.phase !== "gameOver") {
        if (++moves > 200_000) throw new Error("The game didn't end");
        if (state.phase === "handOver") {
          state = startNextHand(state);
          continue;
        }
        const seat = state.phase === "meld" ? state.melds.findIndex((m) => m === null) : (state.turn as number);
        const result = apply(state, seat, chooseAction(view(state, seat), seat % 2 === 0 ? "strong" : "standard"));
        if (!result.ok) throw new Error(result.error);
        state = result.state;
      }
    }
  });
});
