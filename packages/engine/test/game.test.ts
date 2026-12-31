import { describe, expect, it } from "vitest";
import {
  type Action,
  type Card,
  type GameState,
  type Suit,
  apply,
  buryableCards,
  callKeptCards,
  cardId,
  cardsFor,
  handSize,
  lastTrickBonus,
  legalActions,
  newGame,
  playableCards,
  proposedMeld,
  randomInt,
  startNextHand,
  teammatesToRight,
  trickWinner,
  view,
  winningScore,
} from "../src";
import { cards, hands, ids } from "./helpers";

/** Makes a move that must be allowed, and returns the new state. */
function move(state: GameState, seat: number, action: Action): GameState {
  const result = apply(state, seat, action);
  if (!result.ok) throw new Error(`${JSON.stringify(action)} refused: ${result.error}`);
  return result.state;
}

const pass: Action = { type: "pass" };
const bid = (amount: number, andPass = false): Action => ({ type: "bid", bid: amount, pass: andPass });

/** A game ready for the bid winner's call, with the given hands. */
function atCalling(players: number, bidWinner: number, trump: Suit, handList: Card[][]): GameState {
  const state = newGame(players, { seed: 1 });
  return {
    ...state,
    hands: handList,
    blind: [],
    bidWinner,
    bid: 60,
    currentBid: 60,
    highBidder: bidWinner,
    trump,
    phase: "calling",
    turn: bidWinner,
    askQueue: teammatesToRight(bidWinner, players),
  };
}

const empty = (n: number) => Array.from({ length: n }, () => [] as Card[]);

describe("cards and dealing", () => {
  it("uses one deck of A to J per player, and 9s only with 6 or 8", () => {
    expect(cardsFor(4)).toHaveLength(80);
    expect(cardsFor(6)).toHaveLength(124);
    expect(cardsFor(8)).toHaveLength(164);
    expect(cardsFor(4).some((c) => c.rank === "9")).toBe(false);
    expect(cardsFor(8).filter((c) => c.rank === "9")).toHaveLength(4);
  });

  it("deals 19 or 20 cards each and 4 to the blind, every card once", () => {
    for (const players of [4, 6, 8]) {
      const state = newGame(players, { seed: players });
      expect(state.hands.every((h) => h.length === handSize(players))).toBe(true);
      expect(state.blind).toHaveLength(4);
      const all = [...state.hands.flat(), ...state.blind].map(cardId);
      expect(new Set(all).size).toBe(cardsFor(players).length);
    }
  });

  it("gives 2, 3 or 4 points for the last trick, with 4, 6 or 8 players", () => {
    expect([4, 6, 8].map(lastTrickBonus)).toEqual([2, 3, 4]);
  });

  it("refuses other numbers of players", () => {
    expect(() => newGame(5)).toThrow();
  });

  it("passes the deal to the left after each hand", () => {
    const state = { ...newGame(4, { seed: 3 }), phase: "handOver" as const };
    expect(startNextHand(state).dealer).toBe((state.dealer + 1) % 4);
    expect(startNextHand(state).turn).toBe((state.dealer + 2) % 4);
  });
});

describe("bidding", () => {
  const start = (): GameState => ({ ...newGame(4, { seed: 7 }), dealer: 3, turn: 0 });

  it("starts at the lowest bid, up to 10 more, and then raises by 1 to 10", () => {
    let state = start();
    expect(apply(state, 0, bid(49)).ok).toBe(false);
    expect(apply(state, 0, bid(61)).ok).toBe(false);
    state = move(state, 0, bid(55));
    expect(apply(state, 1, bid(55)).ok).toBe(false);
    expect(apply(state, 1, bid(66)).ok).toBe(false);
    state = move(state, 1, bid(65));
    expect(state.turn).toBe(2);
    expect(apply(state, 3, bid(70)).ok).toBe(false);
  });

  it("ends when everyone but the high bidder has passed, and adds the blind to their hand", () => {
    let state = start();
    const blind = state.blind;
    state = move(state, 0, bid(50));
    state = move(state, 1, bid(52));
    state = move(state, 2, pass);
    state = move(state, 3, pass);
    expect(state.turn).toBe(0);
    state = move(state, 0, pass);
    expect(state).toMatchObject({ phase: "trump", bidWinner: 1, bid: 52, turn: 1 });
    expect(state.hands[1]).toHaveLength(23);
    expect(ids(state.hands[1] ?? [])).toEqual(expect.arrayContaining(ids(blind)));
  });

  it("skips a player who raised and passed, who wins if everyone after passes", () => {
    let state = start();
    state = move(state, 0, bid(50));
    state = move(state, 1, bid(53, true));
    state = move(state, 2, bid(55));
    state = move(state, 3, pass);
    state = move(state, 0, pass);
    // Seat 2 is the high bidder, and everyone else is out (seat 1 raised and passed).
    expect(state).toMatchObject({ phase: "trump", bidWinner: 2, bid: 55 });

    let other = start();
    other = move(other, 0, bid(50));
    other = move(other, 1, bid(60, true));
    other = move(other, 2, pass);
    other = move(other, 3, pass);
    other = move(other, 0, pass);
    expect(other).toMatchObject({ phase: "trump", bidWinner: 1, bid: 60 });
  });

  it("goes past a player who raised and passed when the bidding comes round", () => {
    let state = start();
    state = move(state, 0, bid(50, true));
    state = move(state, 1, bid(51));
    state = move(state, 2, pass);
    state = move(state, 3, bid(52));
    expect(state.turn).toBe(1);
  });

  it("gives the dealer the lowest bid if everyone passes", () => {
    let state = start();
    state = move(state, 0, pass);
    state = move(state, 1, pass);
    state = move(state, 2, pass);
    expect(state).toMatchObject({ phase: "trump", bidWinner: 3, bid: 50 });
  });

  it("refuses moves out of turn", () => {
    expect(apply(start(), 2, bid(50)).ok).toBe(false);
  });
});

describe("calling", () => {
  it("asks the teammate to the right, who must produce the card", () => {
    // 4 players: seat 0's only teammate is seat 2.
    const [bidder, , teammate] = hands("AH 10H KH QH JC JC JC JC", "", "JH JH", "JH");
    let state = atCalling(4, 0, "hearts", [bidder, [], teammate, cards("JH", new Map([["J-hearts", 3]]))] as Card[][]);
    state = move(state, 0, { type: "call", combination: { kind: "run", level: 1 }, kind: "J-hearts" });
    expect(state.calls).toEqual([
      expect.objectContaining({ kind: "J-hearts", from: 2, card: "J-hearts-1", asked: [] }),
    ]);
    expect(state.phase).toBe("meld");
    // The called card counts in the bid winner's meld, not its owner's.
    expect(proposedMeld(state, 0).map((u) => u.kind)).toContain("run");
    const ownerMeld = proposedMeld(state, 2).flatMap((u) => u.cards);
    expect(ownerMeld).not.toContain("J-hearts-1");
  });

  it("goes on to the right until someone has it, then stops", () => {
    // 6 players: seat 1's teammates to the right are 5, then 3.
    expect(teammatesToRight(1, 6)).toEqual([5, 3]);
    const list = hands("", "KC", "", "QC", "", "");
    let state = atCalling(6, 1, "spades", list);
    state = move(state, 1, { type: "call", combination: { kind: "marriage", level: 1, suit: "clubs" }, kind: "Q-clubs" });
    expect(state.calls[0]).toMatchObject({ asked: [5], from: 3, card: "Q-clubs-1" });

    let none = atCalling(6, 1, "spades", hands("", "KC", "", "", "", ""));
    none = move(none, 1, { type: "call", combination: { kind: "marriage", level: 1, suit: "clubs" }, kind: "Q-clubs" });
    expect(none.calls[0]).toMatchObject({ asked: [5, 3], from: null, card: null });
    expect(none.phase).toBe("meld");
  });

  it("allows a call only for a combination missing just that card", () => {
    const state = atCalling(4, 0, "hearts", hands("AH 10H KH", "", "QH JH", ""));
    expect(apply(state, 0, { type: "call", combination: { kind: "run", level: 1 }, kind: "Q-hearts" }).ok).toBe(false);
    const calls = legalActions(state, 0).filter((a) => a.type === "call");
    // A10K of trump: no run (two missing), but Kings around? No: one K. Marriage of hearts: Q missing.
    expect(calls).toContainEqual({ type: "call", combination: { kind: "marriage", level: 1, suit: "hearts" }, kind: "Q-hearts" });
    expect(calls.every((a) => a.type === "call" && a.combination.kind !== "run")).toBe(true);
  });

  it("allows another copy of a card already held, for a double run", () => {
    const state = atCalling(4, 0, "hearts", hands("AH 10H KH QH JH 10H KH QH JH JC JC JC JC", "", "AH", ""));
    const after = move(state, 0, { type: "call", combination: { kind: "run", level: 2 }, kind: "A-hearts" });
    expect(after.calls[0]).toMatchObject({ from: 2, card: "A-hearts-2" });
    expect(proposedMeld(after, 0).filter((u) => u.kind === "run")).toHaveLength(2);
  });

  it("with 8 players, calls the second missing card of the same combination next", () => {
    // Seat 0's teammates to the right: 6, 4, 2.
    const list = hands("AH 10H KH JC JC JC JC", "", "JH", "", "QH", "", "", "");
    let state = atCalling(8, 0, "hearts", list);
    state = move(state, 0, { type: "call", combination: { kind: "run", level: 1 }, kind: "Q-hearts" });
    expect(state.calls[0]).toMatchObject({ asked: [6], from: 4 });
    expect(state.phase).toBe("calling");
    // Only the other missing card may be called now.
    expect(legalActions(state, 0)).toEqual([
      { type: "call", combination: { kind: "run", level: 1 }, kind: "J-hearts" },
      { type: "noCall" },
    ]);
    state = move(state, 0, { type: "call", combination: { kind: "run", level: 1 }, kind: "J-hearts" });
    expect(state.calls[1]).toMatchObject({ asked: [], from: 2 });
    expect(state.phase).toBe("meld");
    expect(proposedMeld(state, 0).map((u) => u.kind)).toEqual(["run"]);
  });

  it("with 8 players, asks no one passed over, and ends the calling when no one is left", () => {
    const list = hands("AH 10H KH", "", "QH JH", "", "", "", "", "");
    let state = atCalling(8, 0, "hearts", list);
    state = move(state, 0, { type: "call", combination: { kind: "run", level: 1 }, kind: "Q-hearts" });
    // Seat 2 was the last teammate to ask, so the second card can't be called.
    expect(state.calls[0]).toMatchObject({ asked: [6, 4], from: 2 });
    expect(state.phase).toBe("meld");
  });

  it("with 8 players, lets a second call complete another combination", () => {
    const list = hands("KC KS QS", "", "", "", "", "", "QC", "JD");
    let state = atCalling(8, 0, "hearts", list);
    state = move(state, 0, { type: "call", combination: { kind: "marriage", level: 1, suit: "clubs" }, kind: "Q-clubs" });
    expect(state.calls[0]).toMatchObject({ from: 6 });
    expect(state.phase).toBe("calling");
    // J♦ is with seat 7, not a teammate: no one left (4 and 2) has it.
    state = move(state, 0, { type: "call", combination: { kind: "pinochle", level: 1 }, kind: "J-diamonds" });
    expect(state.calls[1]).toMatchObject({ asked: [4, 2], from: null });
    expect(state.phase).toBe("meld");
  });

  it("may call nothing", () => {
    const state = move(atCalling(4, 0, "hearts", empty(4)), 0, { type: "noCall" });
    expect(state.phase).toBe("meld");
  });
});

describe("meld and burying", () => {
  /** A 4-player game at meld: seat 0 won the bid with hearts as trump. */
  function atMeld(): GameState {
    const list = hands("AH 10H KH QH JH QS JD 9S 9C KC 10C", "KS QS", "AD", "QC");
    return { ...atCalling(4, 0, "hearts", list), phase: "meld", turn: null, melds: [null, null, null, null] };
  }

  it("lets everyone declare at once, and lays the meld out when all have", () => {
    let state = atMeld();
    state = move(state, 2, { type: "declareMeld", meld: [] });
    expect(apply(state, 2, { type: "declareMeld", meld: [] }).ok).toBe(false);
    state = move(state, 1, { type: "declareMeld", meld: proposedMeld(state, 1) });
    state = move(state, 3, { type: "declareMeld", meld: [] });
    expect(state.phase).toBe("meld");
    state = move(state, 0, { type: "declareMeld", meld: proposedMeld(state, 0) });
    expect(state.phase).toBe("burying");
    expect(state.turn).toBe(0);
    expect(state.meldPoints).toEqual([15 + 4, 2, 0, 0]);
  });

  it("makes the bid winner leave 4 cards out of their meld", () => {
    const state = atMeld();
    const hand = state.hands[0] ?? [];
    const everything = [
      { kind: "run" as const, cards: ids(hand.filter((c) => c.suit === "hearts")) },
      { kind: "pinochle" as const, cards: ["Q-spades-1", "J-diamonds-1"] },
    ];
    // 11 cards with 7 in meld leaves 4: allowed. Adding the clubs marriage would leave 3.
    expect(apply(state, 0, { type: "declareMeld", meld: everything }).ok).toBe(true);
  });

  it("buries 4 of the bid winner's cards outside their meld, and tells how many are trump", () => {
    let state = atMeld();
    for (const seat of [1, 2, 3]) state = move(state, seat, { type: "declareMeld", meld: [] });
    const run = { kind: "run" as const, cards: ids((state.hands[0] ?? []).filter((c) => c.suit === "hearts")) };
    state = move(state, 0, { type: "declareMeld", meld: [run] });
    expect(apply(state, 0, { type: "bury", cards: ["A-hearts-1", "9-spades-1", "9-clubs-1", "K-clubs-1"] }).ok).toBe(false);
    expect(apply(state, 0, { type: "bury", cards: ["9-spades-1", "9-clubs-1", "K-clubs-1"] }).ok).toBe(false);
    state = move(state, 0, { type: "bury", cards: ["9-spades-1", "9-clubs-1", "K-clubs-1", "10-clubs-1"] });
    expect(state).toMatchObject({ phase: "playing", turn: 0, buriedTrump: 0 });
    expect(state.hands[0]).toHaveLength(7);
    expect(state.currentTrick?.leader).toBe(0);
  });
});

describe("burying the cards of a call", () => {
  // Seat 0 holds A, 10, K, Q of hearts and calls the J♥ for a run; no teammate has it.
  function afterFailedCall(): GameState {
    const [bidder] = hands("AH 10H KH QH 9S 9C KC 10C JC QC AD");
    let state = atCalling(4, 0, "hearts", [bidder as Card[], [], cards("JS"), []]);
    state = move(state, 0, { type: "call", combination: { kind: "run", level: 1 }, kind: "J-hearts" });
    expect(state.calls[0]).toMatchObject({ from: null, card: null });
    return state;
  }

  it("keeps back the cards the bid winner holds for a call, even if no one had the called card", () => {
    const state = afterFailedCall();
    expect(callKeptCards(state).sort()).toEqual(["10-hearts-1", "A-hearts-1", "K-hearts-1", "Q-hearts-1"]);
  });

  it("shows them to the whole table from the call, as the bid winner shows them when calling", () => {
    const state = afterFailedCall();
    for (const seat of [0, 1, 2, 3]) {
      expect(view(state, seat).callKept.sort()).toEqual(["10-hearts-1", "A-hearts-1", "K-hearts-1", "Q-hearts-1"]);
    }
  });

  it("doesn't let them be buried, though they are outside the meld", () => {
    let state = afterFailedCall();
    for (const seat of [1, 2, 3]) state = move(state, seat, { type: "declareMeld", meld: [] });
    // Just the hearts marriage in meld: the A♥ and 10♥ are outside it, but kept back by the call.
    state = move(state, 0, { type: "declareMeld", meld: [{ kind: "marriage", suit: "hearts", cards: ["K-hearts-1", "Q-hearts-1"] }] });
    expect(buryableCards(state).map(cardId)).not.toContain("A-hearts-1");
    expect(buryableCards(state).map(cardId)).not.toContain("10-hearts-1");
    const refused = apply(state, 0, { type: "bury", cards: ["A-hearts-1", "9-spades-1", "9-clubs-1", "K-clubs-1"] });
    expect(refused).toMatchObject({ ok: false });
    expect(apply(state, 0, { type: "bury", cards: ["9-spades-1", "9-clubs-1", "K-clubs-1", "10-clubs-1"] }).ok).toBe(true);
  });

  it("makes the bid winner leave 4 cards to bury besides the call's cards", () => {
    // 8 cards: the 4 hearts are kept back by the failed call, so only the other 4 can be buried.
    const [bidder] = hands("AH 10H KH QH 9S 9C KC QC");
    let state = atCalling(4, 0, "hearts", [bidder as Card[], [], cards("JS"), []]);
    state = move(state, 0, { type: "call", combination: { kind: "run", level: 1 }, kind: "J-hearts" });
    for (const seat of [1, 2, 3]) state = move(state, seat, { type: "declareMeld", meld: [] });
    const hearts = { kind: "marriage" as const, suit: "hearts" as const, cards: ["K-hearts-1", "Q-hearts-1"] };
    const clubs = { kind: "marriage" as const, suit: "clubs" as const, cards: ["K-clubs-1", "Q-clubs-1"] };
    // The clubs marriage would leave only 2 cards to bury.
    expect(apply(state, 0, { type: "declareMeld", meld: [hearts, clubs] })).toMatchObject({ ok: false });
    expect(proposedMeld(state, 0).flatMap((u) => u.cards)).not.toContain("K-clubs-1");
    state = move(state, 0, { type: "declareMeld", meld: [hearts] });
    expect(buryableCards(state).map(cardId).sort()).toEqual(["9-clubs-1", "9-spades-1", "K-clubs-1", "Q-clubs-1"]);
  });
});

describe("tricks", () => {
  const play = (seat: number, text: string) => ({ seat, card: cards(text)[0] as Card });

  it("makes a player follow suit and beat the trick if they can", () => {
    const hand = cards("10S KS 9S AH");
    const trick = { leader: 0, plays: [play(0, "QS")], winner: null };
    expect(ids(playableCards(hand, trick, "hearts"))).toEqual(["10-spades-1", "K-spades-1"]);
    const high = { leader: 0, plays: [play(0, "AS")], winner: null };
    expect(ids(playableCards(hand, high, "hearts"))).toEqual(["10-spades-1", "K-spades-1", "9-spades-1"]);
  });

  it("lets a player follow with any card of the suit once the trick is trumped", () => {
    const hand = cards("10S KS 9S AH");
    const trick = { leader: 0, plays: [play(0, "QS"), play(1, "9H")], winner: null };
    expect(ids(playableCards(hand, trick, "hearts"))).toEqual(["10-spades-1", "K-spades-1", "9-spades-1"]);
  });

  it("makes a player without the suit trump, beating a trump already played if they can", () => {
    const hand = cards("10H JH AC");
    const trick = { leader: 0, plays: [play(0, "QS")], winner: null };
    expect(ids(playableCards(hand, trick, "hearts"))).toEqual(["10-hearts-1", "J-hearts-1"]);
    const trumped = { leader: 0, plays: [play(0, "QS"), play(1, "KH")], winner: null };
    expect(ids(playableCards(hand, trumped, "hearts"))).toEqual(["10-hearts-1"]);
    const high = { leader: 0, plays: [play(0, "QS"), play(1, "AH")], winner: null };
    expect(ids(playableCards(hand, high, "hearts"))).toEqual(["10-hearts-1", "J-hearts-1"]);
  });

  it("lets a player with neither play anything, and a leader lead anything", () => {
    const hand = cards("AC JD");
    expect(playableCards(hand, { leader: 0, plays: [play(0, "QS")], winner: null }, "hearts")).toHaveLength(2);
    expect(playableCards(hand, { leader: 0, plays: [], winner: null }, "hearts")).toHaveLength(2);
  });

  it("is won by the highest trump, else the highest of the suit led, the first of identical cards", () => {
    const [a, b] = cards("AS AS");
    const plays = [
      { seat: 0, card: a as Card },
      { seat: 1, card: b as Card },
      play(2, "10S"),
      play(3, "KD"),
    ];
    expect(trickWinner(plays, "hearts")).toBe(0);
    expect(trickWinner([...plays.slice(0, 3), play(3, "9H")], "hearts")).toBe(3);
  });
});

describe("scoring a hand", () => {
  /** A 4-player hand down to its last trick, with each seat holding one card. */
  function lastTrick(last: string[], setup: Partial<GameState>): GameState {
    const base = newGame(4, { seed: 2 });
    const filler = { leader: 0, plays: [], winner: 1 };
    return {
      ...base,
      hands: last.map((text) => cards(text)),
      bidWinner: 0,
      bid: 50,
      trump: "hearts",
      phase: "playing",
      tricks: Array.from({ length: 18 }, () => filler),
      currentTrick: { leader: 0, plays: [], winner: null },
      turn: 0,
      melds: [[], [], [], []],
      ...setup,
    };
  }
  const finish = (state: GameState) => [0, 1, 2, 3].reduce((s, seat) => move(s, seat, { type: "play", card: cardId(s.hands[seat]?.[0] as Card) }), state);

  it("adds the last-trick bonus, and scores what the bid winner's team made", () => {
    const state = lastTrick(["AS", "9S", "KS", "QS"], {
      meldPoints: [30, 5, 10, 0],
      buried: cards("10C KC QC JC"),
      trickPoints: [3, 20],
      tricksTaken: [5, 13],
      scores: [100, 200],
    });
    const done = finish(state);
    // Team 0: meld 40, buried 2, tricks 3 + 2 counters + 2 for the last trick = 7: 49 < 50, set.
    expect(done.lastHand?.teams[0]).toMatchObject({ meld: 40, buried: 2, tricks: 7, total: 49, made: false, points: -50 });
    expect(done.lastHand?.teams[1]).toMatchObject({ meld: 5, tricks: 20, points: 25 });
    expect(done.scores).toEqual([50, 225]);
    expect(done.phase).toBe("handOver");
  });

  it("gives a team that took no trick nothing, and the bid winner's team goes set", () => {
    const state = lastTrick(["9S", "AS", "QS", "JS"], {
      meldPoints: [100, 30, 0, 0],
      trickPoints: [0, 40],
      tricksTaken: [0, 18],
    });
    const done = finish(state);
    expect(done.lastHand?.teams[0]).toMatchObject({ tookTrick: false, made: false, points: -50 });

    const other = lastTrick(["AS", "9S", "QS", "JS"], {
      meldPoints: [10, 30, 0, 20],
      trickPoints: [46, 0],
      tricksTaken: [18, 0],
    });
    const result = finish(other).lastHand;
    expect(result?.teams[0]).toMatchObject({ made: true, total: 10 + 46 + 1 + 2 });
    expect(result?.teams[1]).toMatchObject({ tookTrick: false, points: 0 });
  });

  it("ends the game at 500 with 4 players, and the bid winner's team wins if both reach it", () => {
    const state = lastTrick(["AS", "9S", "KS", "QS"], {
      meldPoints: [60, 30, 0, 0],
      trickPoints: [10, 10],
      tricksTaken: [5, 13],
      scores: [490, 490],
      bidWinner: 1,
    });
    // Team 1 won the bid (seat 1) and went set: 30 + 10 = 40 < 50. So only team 0 reaches 500.
    const done = finish(state);
    expect(done).toMatchObject({ phase: "gameOver", winner: 0 });

    const both = finish({ ...state, meldPoints: [60, 60, 0, 0] });
    expect(both.scores.every((s) => s >= 500)).toBe(true);
    expect(both.winner).toBe(1);

    // Short of 500, the game goes on.
    expect(finish({ ...state, scores: [400, 400] }).phase).toBe("handOver");
  });

  it("is played to 1000 with 6 or 8 players", () => {
    expect([4, 6, 8].map(winningScore)).toEqual([500, 1000, 1000]);
  });
});

describe("conceding", () => {
  it("needs a majority of the team: both of 2, 2 of 3", () => {
    let state = newGame(4, { seed: 5 });
    state = move(state, 0, { type: "concede", concede: true });
    expect(state.phase).toBe("bidding");
    state = move(state, 0, { type: "concede", concede: false });
    state = move(state, 2, { type: "concede", concede: true });
    expect(state.phase).toBe("bidding");
    state = move(state, 0, { type: "concede", concede: true });
    expect(state).toMatchObject({ phase: "gameOver", conceded: 0, winner: 1 });

    let six = newGame(6, { seed: 5 });
    six = move(six, 1, { type: "concede", concede: true });
    six = move(six, 3, { type: "concede", concede: true });
    expect(six).toMatchObject({ phase: "gameOver", conceded: 1, winner: 0 });
  });
});

describe("random games", () => {
  it("play by the rules for 4, 6 and 8 players, every card accounted for", () => {
    for (const players of [4, 6, 8]) {
      for (let game = 0; game < 10; game++) {
        let state = newGame(players, { seed: players * 100 + game });
        let rng = game + 1;
        const pick = <T>(list: readonly T[]): T => {
          let i: number;
          [i, rng] = randomInt(rng, list.length);
          return list[i] as T;
        };
        for (let hand = 0; hand < 3 && state.phase !== "gameOver"; hand++) {
          let guard = 0;
          while (state.phase !== "handOver" && state.phase !== "gameOver") {
            if (++guard > 2000) throw new Error(`A hand didn't end: ${state.phase} ${state.turn} ${JSON.stringify(legalActions(state, state.turn ?? 0)).slice(0, 300)}`);
            const seats = state.phase === "meld" ? state.melds.flatMap((m, s) => (m ? [] : [s])) : [state.turn as number];
            const seat = seats[0] as number;
            const actions = legalActions(state, seat);
            // Bid modestly, so hands get past the bidding.
            const action = state.phase === "bidding" ? pick([...actions.slice(0, 2), pass, pass]) : pick(actions);
            state = move(state, seat, action);
            const total = state.hands.flat().length + state.buried.length + state.tricks.length * players +
              (state.currentTrick?.plays.length ?? 0) + (state.bidWinner === null ? state.blind.length : 0);
            expect(total).toBe(cardsFor(players).length);
          }
          const result = state.lastHand;
          expect(result).not.toBeNull();
          expect(state.trickPoints[0] + state.trickPoints[1]).toBe(cardsFor(players).filter((c) => ["A", "10", "K"].includes(c.rank)).length - (result?.buried.filter((c) => ["A", "10", "K"].includes(c.rank)).length ?? 0) + players / 2);
          if (state.phase === "handOver") state = startNextHand(state);
        }
      }
    }
  });
});
