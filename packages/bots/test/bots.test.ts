import { describe, expect, it } from "vitest";
import {
  type Card,
  type GameState,
  type PlayerView,
  apply,
  callChoices,
  newGame,
  startNextHand,
  view,
  winningScore,
} from "@pinochle/engine";
import {
  callGains,
  chooseAction,
  expectedCallGain,
  shownStrength,
  signals,
  teamEstimate,
  teammateDoublePinochle,
  teammateHoldsChance,
} from "../src";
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
        expect(Math.max(...state.scores)).toBeGreaterThanOrEqual(winningScore(players));
      }
    }
  });
});

describe("bidding", () => {
  const strong = "AH AH 10H 10H KH KH QH QH JH JH AS AD AC KS QS JD 9S 9C 9D";
  const weak = "JS JS JD 9H QC JC 9S 10D KS JH 9C QD JC 10S 9D QH JS 10C KD";

  it("bids with a strong hand, and a weak one passes over a higher bid", () => {
    const [mine] = hands(strong);
    expect(chooseAction(viewWith({ hands: [mine as Card[], [], [], []], turn: 0, dealer: 3 })).type).toBe("bid");
    // A weak hand may open at the lowest bid (a team makes about 80 on average), but doesn't chase.
    const [poor] = hands(weak);
    const over60 = { bids: [{ seat: 3, bid: 60, pass: false }], currentBid: 60, highBidder: 3, turn: 0, dealer: 2 };
    expect(chooseAction(viewWith({ hands: [poor as Card[], [], [], []], ...over60 }))).toEqual({ type: "pass" });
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

  // Its best meld is 39 with spades trump, its best call adds 15, and it can count on 26 whoever names trump.
  const ordinary = "AH 10H KH QH JH AS AD AC KS QS JD 10S 10C KC QC JS 10D QD 9C";

  /** Seat 0's move, after these bids, with seat 3 (the dealer's right) having passed. */
  function bidAfter(hand: string, bids: { seat: number; bid: number | null; pass: boolean }[]) {
    const [mine] = hands(hand);
    const passed = [false, false, false, false];
    let currentBid: number | null = null;
    let highBidder: number | null = null;
    for (const b of bids) {
      if (b.pass) passed[b.seat] = true;
      if (b.bid !== null) [currentBid, highBidder] = [b.bid, b.seat];
    }
    return chooseAction(viewWith({ hands: [mine as Card[], [], [], []], bids, currentBid, highBidder, passed, turn: 0 }));
  }

  // One Ace short of double Aces around: calling it would add about 90. Strong, not very strong.
  const strongHand = "AH AH AS AS AD AD AC 10S 10C KC QC JS 10D QD 10H KH JH JC KD";
  // Two Queens of spades and two Jacks of diamonds, and 36 meld it can count on in all.
  const doublePinochle = "QS QS JD JD 10H 10S 10C 10D AH KC JS JC 10H AS KD JH QC 10C AD";

  it("with a strong hand, opens 2 above the lowest bid, to show its strength", () => {
    expect(bidAfter(strongHand, [])).toEqual({ type: "bid", bid: 52, pass: false });
    expect(shownStrength({ playerCount: 4, bids: [{ seat: 0, bid: 52, pass: false }] })[0]).toBe(2);
    expect(shownStrength({ playerCount: 4, bids: [{ seat: 0, bid: 51, pass: false }] })[0]).toBe(1);
    expect(shownStrength({ playerCount: 4, bids: [{ seat: 0, bid: 55, pass: false }] })[0]).toBe(3);
    // A raise and pass shows meld, not strength.
    expect(shownStrength({ playerCount: 4, bids: [{ seat: 0, bid: 53, pass: true }] })[0]).toBe(0);
  });

  it("with a strong hand, raises by 2 over the other team and over a teammate with an ordinary hand", () => {
    expect(bidAfter(strongHand, [{ seat: 1, bid: 55, pass: false }])).toEqual({ type: "bid", bid: 57, pass: false });
    expect(bidAfter(strongHand, [{ seat: 2, bid: 50, pass: false }])).toEqual({ type: "bid", bid: 52, pass: false });
  });

  it("jumps to show its strength only once, and not at all once its teammates are out", () => {
    const shownAlready = [
      { seat: 0, bid: 52, pass: false },
      { seat: 1, bid: 53, pass: false },
    ];
    expect(bidAfter(strongHand, shownAlready)).toEqual({ type: "bid", bid: 54, pass: false });
    const teammateOut = [
      { seat: 2, bid: null, pass: true },
      { seat: 1, bid: 55, pass: false },
    ];
    // As the last of its team, far below its limit, it raises by 5 to get on with the bidding.
    expect(bidAfter(strongHand, teammateOut)).toEqual({ type: "bid", bid: 60, pass: false });
  });

  it("with a very strong hand, such as a double run, raises by 3, and a strong teammate steps aside for it", () => {
    expect(bidAfter(strong, [{ seat: 1, bid: 55, pass: false }])).toEqual({ type: "bid", bid: 58, pass: false });
    // It takes over from a strong teammate...
    expect(bidAfter(strong, [{ seat: 2, bid: 52, pass: false }])).toEqual({ type: "bid", bid: 55, pass: false });
    // ...and a strong hand doesn't outbid a teammate who showed a very strong one; it signals instead.
    expect(bidAfter(strongHand, [{ seat: 2, bid: 53, pass: false }])).toEqual({ type: "bid", bid: 54, pass: true });
  });

  it("with an ordinary hand, drops out for a teammate who is bidding, signalling the meld it can count on", () => {
    // 26 meld it can count on whoever names trump would be a raise of 3, but 3 means a double pinochle: so 2.
    expect(bidAfter(ordinary, [{ seat: 2, bid: 50, pass: false }])).toEqual({ type: "bid", bid: 52, pass: true });
    // The same when the teammate is bidding but the other team has the bid now.
    expect(
      bidAfter(ordinary, [
        { seat: 2, bid: 50, pass: false },
        { seat: 1, bid: 51, pass: false },
      ]),
    ).toEqual({ type: "bid", bid: 53, pass: true });
  });

  it("signals a double pinochle with a raise of exactly 3", () => {
    expect(bidAfter(doublePinochle, [{ seat: 2, bid: 50, pass: false }])).toEqual({ type: "bid", bid: 53, pass: true });
  });

  it("signals the meld it can count on, not the meld with its own trump", () => {
    // With hearts trump it has 166 (a double run), but only 21 with another trump: a raise of 2.
    expect(bidAfter(strong, [{ seat: 2, bid: 55, pass: false }])).toEqual({ type: "bid", bid: 57, pass: true });
  });

  it("as the last of its team still bidding, bids on toward its limit: by 5 while far below it, then by 1", () => {
    const after = (bid: number) =>
      bidAfter(ordinary, [
        { seat: 2, bid: null, pass: true },
        { seat: 1, bid, pass: false },
      ]);
    expect(after(60)).toEqual({ type: "bid", bid: 65, pass: false });
    const [mine] = hands(ordinary);
    const passed = [false, false, true, false];
    const { total } = teamEstimate(viewWith({ hands: [mine as Card[], [], [], []], passed, bids: [{ seat: 2, bid: null, pass: true }], turn: 0 }));
    expect(after(total - 5)).toEqual({ type: "bid", bid: total - 4, pass: false });
    expect(after(total)).toEqual({ type: "pass" });
  });

  it("doesn't call a card that adds only a marriage", () => {
    // Its only possible gains are small: calling isn't worth taking a card from a teammate's meld.
    const [hand] = hands("KC AS 10S 10C JS 10D JC 10H 10S KD 10C AS 10D JS JC 10H 10D JC 10C");
    expect(callChoices(hand as Card[], "hearts", 4).length).toBeGreaterThan(0);
    expect(callGains(hand as Card[], "hearts", 4).most).toBe(0);
  });

  it("doesn't count on calling a card of a teammate's double pinochle", () => {
    // One Queen of spades short of a double pinochle: calling it would add 26 (4 up to 30).
    const [hand] = hands("QS JD JD AH 10H KH QH JH AS AD AC 10S 10C KC QC JS 10D QD KD");
    expect(callGains(hand as Card[], "hearts", 4).most).toBeGreaterThanOrEqual(26);
    const v = { playerCount: 4, seat: 0 };
    expect(teammateDoublePinochle({ ...v, bids: [{ seat: 2, bid: 53, pass: true }] })).toBe(true);
    expect(teammateDoublePinochle({ ...v, bids: [{ seat: 1, bid: 53, pass: true }] })).toBe(false); // the other team
    expect(teammateDoublePinochle({ ...v, bids: [{ seat: 2, bid: 54, pass: true }] })).toBe(false);
    expect(callGains(hand as Card[], "hearts", 4, 26).most).toBeLessThan(callGains(hand as Card[], "hearts", 4).most);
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
