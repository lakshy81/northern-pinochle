import { describe, expect, it } from "vitest";
import {
  type Card,
  type MeldUnit,
  type Rank,
  SUITS,
  type Suit,
  bestMeld,
  cardId,
  cardKind,
  checkMeld,
  combinationKinds,
  combinationName,
  scoreMeld,
  shuffle,
} from "../src";
import { cards, ids } from "./helpers";

const best = (text: string, trump: Suit) => {
  const hand = cards(text);
  const units = bestMeld(hand, trump);
  const check = checkMeld(units, trump, hand);
  expect(check.ok).toBe(true);
  return check.ok ? check : { points: 0, combinations: [] };
};
const names = (result: { combinations: { combination: Parameters<typeof combinationName>[0] }[] }) =>
  result.combinations.map((c) => combinationName(c.combination));

describe("the meld table", () => {
  it("scores runs, double to quadruple runs, and more runs as the biggest plus the rest", () => {
    expect(best("AH 10H KH QH JH", "hearts").points).toBe(15);
    expect(best("AH 10H KH QH JH ".repeat(2), "hearts").points).toBe(150);
    expect(best("AH 10H KH QH JH ".repeat(3), "hearts").points).toBe(225);
    expect(best("AH 10H KH QH JH ".repeat(4), "hearts").points).toBe(300);
    const five = best("AH 10H KH QH JH ".repeat(5), "hearts");
    expect(five.points).toBe(315);
    expect(names(five)).toEqual(["Quadruple run", "Run"]);
    // A run only counts in trump.
    expect(best("AH 10H KH QH JH", "spades").points).toBe(2);
  });

  it("scores marriages: 4 in trump, 2 otherwise, and doubles to quadruples only in trump", () => {
    expect(best("KS QS", "hearts").points).toBe(2);
    expect(best("KH QH", "hearts").points).toBe(4);
    expect(best("KH QH KH QH", "hearts").points).toBe(30);
    expect(best("KH QH ".repeat(3), "hearts").points).toBe(60);
    expect(best("KH QH ".repeat(4), "hearts").points).toBe(90);
    expect(best("KH QH ".repeat(5), "hearts").points).toBe(94);
    expect(best("KS QS KS QS", "hearts").points).toBe(4);
  });

  it("scores pinochles up to quadruple", () => {
    expect(best("QS JD", "hearts").points).toBe(4);
    expect(best("QS JD QS JD", "hearts").points).toBe(30);
    expect(best("QS JD ".repeat(3), "hearts").points).toBe(60);
    expect(best("QS JD ".repeat(4), "hearts").points).toBe(90);
  });

  it("scores arounds, double and triple", () => {
    const around = (rank: string, n: number) => `${rank}S ${rank}H ${rank}D ${rank}C `.repeat(n);
    expect([1, 2, 3].map((n) => best(around("A", n), "hearts").points)).toEqual([10, 100, 150]);
    expect([1, 2, 3].map((n) => best(around("K", n), "hearts").points)).toEqual([8, 80, 120]);
    expect([1, 2, 3].map((n) => best(around("Q", n), "hearts").points)).toEqual([6, 60, 90]);
    expect([1, 2, 3].map((n) => best(around("J", n), "hearts").points)).toEqual([4, 40, 60]);
    expect(names(best(around("A", 2), "hearts"))).toEqual(["Double aces around"]);
  });

  it("scores the trump 9", () => {
    expect(best("9H", "hearts").points).toBe(1);
    expect(best("9H", "spades").points).toBe(0);
  });

  it("scores a declared roundhouse at 25", () => {
    const hand = cards("KS QS KH QH KD QD KC QC");
    const result = checkMeld([{ kind: "roundhouse", cards: ids(hand) }], "hearts", hand);
    expect(result).toMatchObject({ ok: true, points: 25 });
  });
});

describe("sharing cards", () => {
  it("lets one Q♠ be in a marriage, queens around and a pinochle", () => {
    const result = best("KS QS QH QD QC JD", "hearts");
    expect(names(result).sort()).toEqual(["Marriage of spades", "Pinochle", "Queens around"]);
    expect(result.points).toBe(2 + 6 + 4);
  });

  it("keeps a run's King and Queen out of marriages", () => {
    const hand = cards("AH 10H KH QH JH");
    const run = { kind: "run" as const, cards: ids(hand) };
    const marriage = { kind: "marriage" as const, suit: "hearts" as const, cards: ids(hand.slice(2, 4)) };
    expect(checkMeld([run, marriage], "hearts", hand)).toMatchObject({ ok: false });
    // With another King and Queen, the run and a marriage both count (19), but a double
    // marriage of the two Kings and Queens is worth more.
    const more = cards("AH 10H KH QH JH KH QH");
    const both = [
      { kind: "run" as const, cards: ids(more.slice(0, 5)) },
      { kind: "marriage" as const, suit: "hearts" as const, cards: ids(more.slice(5)) },
    ];
    expect(checkMeld(both, "hearts", more)).toMatchObject({ ok: true, points: 19 });
    expect(best("AH 10H KH QH JH KH QH", "hearts").points).toBe(30);
  });

  it("keeps a roundhouse's cards out of arounds and marriages, but not out of a run", () => {
    const hand = cards("KS QS KH QH KD QD KC QC AH 10H JH");
    const roundhouse: MeldUnit = { kind: "roundhouse", cards: ids(hand.slice(0, 8)) };
    const kings: MeldUnit = { kind: "around", rank: "K", cards: ids([0, 2, 4, 6].map((i) => hand[i] as Card)) };
    const marriage: MeldUnit = { kind: "marriage", suit: "spades", cards: ids(hand.slice(0, 2)) };
    const run: MeldUnit = { kind: "run", cards: ids([hand[8], hand[9], hand[2], hand[3], hand[10]] as Card[]) };
    expect(checkMeld([roundhouse, kings], "hearts", hand)).toMatchObject({ ok: false });
    expect(checkMeld([roundhouse, marriage], "hearts", hand)).toMatchObject({ ok: false });
    expect(checkMeld([roundhouse, run], "hearts", hand)).toMatchObject({ ok: true, points: 40 });
  });

  it("finds a roundhouse worth 1 more than the arounds and marriages its cards make", () => {
    // Kings around 8, queens around 6, marriages 4 + 3 × 2: 24, against the roundhouse's 25.
    expect(names(best("KS QS KH QH KD QD KC QC", "hearts"))).toEqual(["Roundhouse"]);
    expect(best("KS QS KH QH KD QD KC QC", "hearts").points).toBe(25);
    // With a run, the roundhouse shares the trump King and Queen: 40, against 15 + 14 + 6 = 35.
    expect(best("KS QS KH QH KD QD KC QC AH 10H JH", "hearts").points).toBe(40);
    // Aces aren't in a roundhouse, so aces around still counts alongside it.
    expect(best("KS QS KH QH KD QD KC QC AS AH AD AC", "hearts").points).toBe(35);
  });

  it("allows no card in two combinations of the same kind", () => {
    const hand = cards("AH 10H KH QH JH");
    const run = { kind: "run" as const, cards: ids(hand) };
    expect(checkMeld([run, run], "hearts", hand)).toMatchObject({ ok: false });
  });
});

describe("checking a declared meld", () => {
  const hand = cards("AH 10H KH QH JH QS JD 9S 9C");

  it("accepts less than the best meld, never cards the player doesn't have", () => {
    expect(checkMeld([], "hearts", hand)).toMatchObject({ ok: true, points: 0 });
    const pinochle = { kind: "pinochle" as const, cards: ["Q-spades-1", "J-diamonds-1"] };
    expect(checkMeld([pinochle], "hearts", hand)).toMatchObject({ ok: true, points: 4 });
    const fake = { kind: "pinochle" as const, cards: ["Q-spades-1", "J-diamonds-2"] };
    expect(checkMeld([fake], "hearts", hand)).toMatchObject({ ok: false });
  });

  it("refuses cards that don't make the combination named", () => {
    const wrong = { kind: "marriage" as const, suit: "hearts" as const, cards: ["K-hearts-1", "Q-spades-1"] };
    expect(checkMeld([wrong], "hearts", hand)).toMatchObject({ ok: false });
    const noSuit = { kind: "marriage" as const, cards: ["K-hearts-1", "Q-hearts-1"] };
    expect(checkMeld([noSuit], "hearts", hand)).toMatchObject({ ok: false });
    const repeated = { kind: "pinochle" as const, cards: ["Q-spades-1", "Q-spades-1"] };
    expect(checkMeld([repeated], "hearts", hand)).toMatchObject({ ok: false });
  });

  it("makes the bid winner leave 4 of their own cards out", () => {
    const units = bestMeld(hand, "hearts");
    expect(checkMeld(units, "hearts", hand, { keepFree: 4 })).toMatchObject({ ok: false });
    // Leaving 4 of the 9 cards out, the best is the run.
    const kept = bestMeld(hand, "hearts", { keepFree: 4 });
    const check = checkMeld(kept, "hearts", hand, { keepFree: 4 });
    expect(check).toMatchObject({ ok: true, points: 15 });
  });

  it("uses called cards before the player's own, and counts only own cards as left out", () => {
    const own = cards("AH 10H KH QH");
    const called = cards("JH", new Map([["J-hearts", 4]]));
    const all = [...own, ...called, ...cards("9S 9C 9D QC", new Map())];
    const units = bestMeld(all, "hearts", { own: ids(all.filter((c) => c !== called[0])), keepFree: 4 });
    expect(units.map((u) => u.kind)).toEqual(["run"]);
    expect(units[0]?.cards).toContain("J-hearts-5");
  });
});

describe("names and combinations", () => {
  it("names combinations as RULES.md does", () => {
    expect(combinationName({ kind: "run", level: 2 })).toBe("Double run");
    expect(combinationName({ kind: "marriage", level: 4, suit: "clubs" })).toBe("Quadruple marriage of clubs");
    expect(combinationName({ kind: "around", level: 1, rank: "K" })).toBe("Kings around");
    expect(combinationName({ kind: "trumpNine", level: 1 })).toBe("Trump 9");
  });

  it("lists the cards a combination needs, and refuses levels that don't exist", () => {
    expect(combinationKinds({ kind: "run", level: 2 }, "hearts")?.length).toBe(10);
    expect(combinationKinds({ kind: "marriage", level: 2, suit: "spades" }, "hearts")).toBeNull();
    expect(combinationKinds({ kind: "run", level: 5 }, "hearts")).toBeNull();
  });

  it("groups declared units into the biggest combinations", () => {
    const unit = (n: number): MeldUnit[] => Array.from({ length: n }, () => ({ kind: "pinochle", cards: [] }));
    expect(scoreMeld(unit(5), "hearts").points).toBe(94);
    expect(scoreMeld(unit(8), "hearts").points).toBe(180);
  });
});

// A slow search to compare bestMeld with: tries every number of every combination, and checks
// each card kind by trying every way to give its copies to the combinations that want them.
describe("bestMeld against a slow search", () => {
  const feasible = new Map<string, boolean>();
  /** Whether n copies can supply runs r, roundhouses h, marriages m and arounds a, as the rules allow. */
  function fits(n: number, r: number, h: number, m: number, a: number): boolean {
    const key = [n, r, h, m, a].join();
    const known = feasible.get(key);
    if (known !== undefined) return known;
    const sets = (size: number) =>
      Array.from({ length: 1 << n }, (_, mask) => mask).filter((mask) => bitCount(mask) === size);
    let ok = false;
    search: for (const R of sets(r))
      for (const H of sets(h))
        for (const M of sets(m)) {
          if (M & R || M & H) continue;
          for (const A of sets(a)) {
            if (H & A) continue;
            ok = true;
            break search;
          }
        }
    feasible.set(key, ok);
    return ok;
  }
  const bitCount = (x: number) => x.toString(2).replace(/0/g, "").length;
  const group = (count: number, table: number[]) => {
    let total = 0;
    for (let left = count; left > 0; left -= Math.min(left, table.length)) total += table[Math.min(left, table.length) - 1] ?? 0;
    return total;
  };

  function slowBest(hand: Card[], trump: Suit): number {
    const n = (rank: Rank, suit: Suit) => hand.filter((c) => cardKind(c) === cardKind({ rank, suit })).length;
    const upTo = (max: number) => Array.from({ length: Math.max(0, max) + 1 }, (_, i) => i);
    const RUN: Rank[] = ["A", "10", "K", "Q", "J"];
    const HOUSE: Rank[] = ["K", "Q"];
    const AROUND: Rank[] = ["A", "K", "Q", "J"];
    const aroundPoints: Record<string, number[]> = { A: [10, 100, 150], K: [8, 80, 120], Q: [6, 60, 90], J: [4, 40, 60] };
    // Every combination of counts: runs, roundhouses, marriages per suit, arounds per rank.
    const choices: number[][] = [
      upTo(Math.min(...RUN.map((r) => n(r, trump)))),
      upTo(Math.min(...SUITS.flatMap((s) => HOUSE.map((r) => n(r, s))))),
      ...SUITS.map((s) => upTo(Math.min(n("K", s), n("Q", s)))),
      ...AROUND.map((r) => upTo(Math.min(...SUITS.map((s) => n(r, s))))),
    ];
    let bestPoints = 0;
    const counts: number[] = [];
    const visit = (depth: number) => {
      if (depth < choices.length) {
        for (const c of choices[depth] as number[]) {
          counts[depth] = c;
          visit(depth + 1);
        }
        return;
      }
      const [runs = 0, houses = 0] = counts;
      const marriages = (suit: Suit) => counts[2 + SUITS.indexOf(suit)] ?? 0;
      const arounds = (rank: Rank) => (AROUND.includes(rank) ? (counts[6 + AROUND.indexOf(rank)] ?? 0) : 0);
      for (const suit of SUITS)
        for (const rank of ["A", "10", "K", "Q", "J"] as Rank[]) {
          const r = suit === trump && RUN.includes(rank) ? runs : 0;
          const h = HOUSE.includes(rank) ? houses : 0;
          const m = rank === "K" || rank === "Q" ? marriages(suit) : 0;
          if (!fits(n(rank, suit), r, h, m, arounds(rank))) return;
        }
      let points = group(runs, [15, 150, 225, 300]) + 25 * houses;
      for (const suit of SUITS) points += suit === trump ? group(marriages(suit), [4, 30, 60, 90]) : 2 * marriages(suit);
      for (const rank of AROUND) points += group(arounds(rank), aroundPoints[rank] as number[]);
      points += group(Math.min(n("Q", "spades"), n("J", "diamonds")), [4, 30, 60, 90]) + n("9", trump);
      bestPoints = Math.max(bestPoints, points);
    };
    visit(0);
    return bestPoints;
  }

  it("finds the same points on random hands, and its meld always checks out", () => {
    // Three decks of A to J and the four 9s, so copies stay few enough for the slow search, and
    // 24 cards from them make plenty of meld.
    const deck: Card[] = [];
    for (let copy = 1; copy <= 3; copy++)
      for (const suit of SUITS) for (const rank of ["A", "10", "K", "Q", "J"] as Rank[]) deck.push({ rank, suit, copy });
    for (const suit of SUITS) deck.push({ rank: "9", suit, copy: 1 });
    let rng = 12345;
    for (let i = 0; i < 200; i++) {
      let shuffled: Card[];
      [shuffled, rng] = shuffle(deck, rng);
      const hand = shuffled.slice(0, 24);
      const trump = SUITS[i % 4] as Suit;
      const units = bestMeld(hand, trump);
      const check = checkMeld(units, trump, hand);
      expect(check.ok).toBe(true);
      expect(check.ok && check.points, `hand ${hand.map(cardId).join(" ")}`).toBe(slowBest(hand, trump));
    }
  });
});
