// Meld (see "Meld" in RULES.md): checking a declared meld, scoring it, and finding the best meld
// a set of cards makes.
//
// A meld is declared as a list of units: one run, one marriage, one pinochle, one around, one
// roundhouse or the trump 9, each with the exact cards in it. Doubles, triples and quadruples are
// several units of the same kind, and scoring groups them: two runs score as a double run. Past a
// quadruple, each more marriage of trump or pinochle adds 30; more units of anything else than its
// biggest combination score as that combination plus the rest.

import { type Card, type Rank, type Suit, SUITS, cardId, cardKind } from "./cards";

export type MeldKind = "run" | "marriage" | "pinochle" | "around" | "roundhouse" | "trumpNine";
export const MELD_KINDS: readonly MeldKind[] = ["run", "marriage", "pinochle", "around", "roundhouse", "trumpNine"];

export type AroundRank = "A" | "K" | "Q" | "J";
export const AROUND_RANKS: readonly AroundRank[] = ["A", "K", "Q", "J"];

/** One combination laid out, with the ids of its cards. `suit` is for a marriage, `rank` for an around. */
export interface MeldUnit {
  kind: MeldKind;
  suit?: Suit;
  rank?: AroundRank;
  cards: string[];
}

/** A combination as RULES.md names it: `level` 2 is a double, 3 a triple, 4 a quadruple. */
export interface Combination {
  kind: MeldKind;
  level: number;
  suit?: Suit;
  rank?: AroundRank;
}

export interface ScoredCombination {
  combination: Combination;
  points: number;
}

const RUN_RANKS: readonly Rank[] = ["A", "10", "K", "Q", "J"];
const ROUNDHOUSE_RANKS: readonly Rank[] = ["K", "Q"];

/** Points by level, from the single up to the biggest combination in the table. */
const RUN_POINTS = [15, 150, 300, 600];
const TRUMP_MARRIAGE_POINTS = [4, 30, 60, 90];
const OTHER_MARRIAGE_POINTS = [2];
const PINOCHLE_POINTS = [4, 30, 60, 90];
const AROUND_POINTS: Record<AroundRank, number[]> = {
  A: [10, 100, 200, 400],
  K: [8, 80, 160, 320],
  Q: [6, 60, 120, 240],
  J: [4, 40, 80, 160],
};
const ROUNDHOUSE_POINTS = [25, 250];
const TRUMP_NINE_POINTS = [1];
/** Past a quadruple, each more marriage of trump or pinochle adds this much: five score 120. */
const PAST_QUADRUPLE_POINTS = 30;

function pointsTable(kind: MeldKind, trump: Suit, suit?: Suit, rank?: AroundRank): number[] {
  switch (kind) {
    case "run":
      return RUN_POINTS;
    case "marriage":
      return suit === trump ? TRUMP_MARRIAGE_POINTS : OTHER_MARRIAGE_POINTS;
    case "pinochle":
      return PINOCHLE_POINTS;
    case "around":
      return AROUND_POINTS[rank ?? "J"];
    case "roundhouse":
      return ROUNDHOUSE_POINTS;
    case "trumpNine":
      return TRUMP_NINE_POINTS;
  }
}

/** The biggest level of a combination in the table: 4 for runs, 1 for a marriage outside trump, and so on. */
export function maxLevel(kind: MeldKind, trump: Suit, suit?: Suit): number {
  return pointsTable(kind, trump, suit).length;
}

/**
 * The combinations `count` units of a kind score as, each as [level, points]. Marriages of trump and
 * pinochles make one combination, adding 30 a unit past the table; anything else splits into its
 * biggest combination as often as it fits, plus the rest.
 */
function levelsAndPoints(count: number, kind: MeldKind, trump: Suit, suit?: Suit, rank?: AroundRank): [number, number][] {
  const table = pointsTable(kind, trump, suit, rank);
  const max = table.length;
  if (kind === "pinochle" || (kind === "marriage" && suit === trump)) {
    return [[count, count <= max ? table[count - 1]! : table[max - 1]! + PAST_QUADRUPLE_POINTS * (count - max)]];
  }
  const result: [number, number][] = [];
  for (let left = count; left > 0; left -= Math.min(left, max)) result.push([Math.min(left, max), table[Math.min(left, max) - 1]!]);
  return result;
}

/** The card kinds (like "K-hearts") one unit of a kind needs, or null if it isn't a combination. */
export function unitKinds(kind: MeldKind, trump: Suit, suit?: Suit, rank?: AroundRank): string[] | null {
  switch (kind) {
    case "run":
      return RUN_RANKS.map((r) => cardKind({ rank: r, suit: trump }));
    case "marriage":
      return suit && SUITS.includes(suit) ? [cardKind({ rank: "K", suit }), cardKind({ rank: "Q", suit })] : null;
    case "pinochle":
      return ["Q-spades", "J-diamonds"];
    case "around":
      return rank && AROUND_RANKS.includes(rank) ? SUITS.map((s) => cardKind({ rank, suit: s })) : null;
    case "roundhouse":
      return SUITS.flatMap((s) => ROUNDHOUSE_RANKS.map((r) => cardKind({ rank: r, suit: s })));
    case "trumpNine":
      return [cardKind({ rank: "9", suit: trump })];
    default:
      return null;
  }
}

/**
 * The combination some cards make exactly, single or several times over (six cards K Q K Q K Q of
 * a suit make three marriages), as units ready to declare. An empty list if they make none.
 */
export function unitsFor(cards: readonly Card[], trump: Suit): MeldUnit[] {
  if (cards.length === 0) return [];
  const kinds = cards.map(cardKind).sort().join();
  const candidates: Omit<MeldUnit, "cards">[] = [
    { kind: "run" },
    ...SUITS.map((suit) => ({ kind: "marriage" as const, suit })),
    { kind: "pinochle" },
    ...AROUND_RANKS.map((rank) => ({ kind: "around" as const, rank })),
    { kind: "roundhouse" },
    { kind: "trumpNine" },
  ];
  for (const candidate of candidates) {
    const needed = unitKinds(candidate.kind, trump, candidate.suit, candidate.rank);
    if (!needed || cards.length % needed.length !== 0) continue;
    const times = cards.length / needed.length;
    if (Array.from({ length: times }, () => needed).flat().sort().join() !== kinds) continue;
    // The n-th unit takes the n-th tapped card of each kind it needs.
    const left = [...cards];
    return Array.from({ length: times }, () => ({
      ...candidate,
      cards: needed.map((kind) => cardId(left.splice(left.findIndex((c) => cardKind(c) === kind), 1)[0]!)),
    }));
  }
  return [];
}

/** The single combination some cards make exactly, as a unit ready to declare, or null if none. */
export function unitFor(cards: readonly Card[], trump: Suit): MeldUnit | null {
  const units = unitsFor(cards, trump);
  return units.length === 1 ? units[0]! : null;
}

/** The card kinds a whole combination needs, with repeats: a double run needs two of each. */
export function combinationKinds(combination: Combination, trump: Suit): string[] | null {
  const { kind, level, suit, rank } = combination;
  if (!Number.isInteger(level) || level < 1 || level > maxLevel(kind, trump, suit)) return null;
  const kinds = unitKinds(kind, trump, suit, rank);
  return kinds && Array.from({ length: level }, () => kinds).flat();
}

const LEVEL_NAMES = ["", "Double ", "Triple ", "Quadruple ", "Quintuple ", "Sextuple ", "Septuple ", "Octuple "];

/** The name RULES.md gives a combination, like "Double run" or "Aces around". */
export function combinationName(combination: Combination): string {
  const prefix = LEVEL_NAMES[combination.level - 1] ?? `${combination.level}× `;
  const name = (() => {
    switch (combination.kind) {
      case "run":
        return "run";
      case "marriage":
        return `marriage of ${combination.suit}`;
      case "pinochle":
        return "pinochle";
      case "around":
        return `${{ A: "aces", K: "kings", Q: "queens", J: "jacks" }[combination.rank ?? "J"]} around`;
      case "roundhouse":
        return "roundhouse";
      case "trumpNine":
        return "trump 9";
    }
  })();
  const text = prefix + name;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The combinations a declared meld makes, with their points, and the total. */
export function scoreMeld(units: readonly MeldUnit[], trump: Suit): { points: number; combinations: ScoredCombination[] } {
  const groups = new Map<string, { kind: MeldKind; suit?: Suit; rank?: AroundRank; count: number }>();
  for (const unit of units) {
    const suit = unit.kind === "marriage" ? unit.suit : undefined;
    const rank = unit.kind === "around" ? unit.rank : undefined;
    const key = `${unit.kind}/${suit ?? ""}/${rank ?? ""}`;
    const group = groups.get(key) ?? { kind: unit.kind, suit, rank, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  const combinations: ScoredCombination[] = [];
  for (const kind of MELD_KINDS) {
    for (const group of groups.values()) {
      if (group.kind !== kind) continue;
      for (const [level, points] of levelsAndPoints(group.count, kind, trump, group.suit, group.rank)) {
        const combination: Combination = { kind, level };
        if (group.suit) combination.suit = group.suit;
        if (group.rank) combination.rank = group.rank;
        combinations.push({ combination, points });
      }
    }
  }
  return { points: combinations.reduce((sum, c) => sum + c.points, 0), combinations };
}

export interface MeldOptions {
  /** How many of the `own` cards must stay out of the meld: 4 for the bid winner, to bury. */
  keepFree?: number;
  /**
   * The ids of the cards that may be left out to bury: the player's own, less any held for a call.
   * All the cards, if left out.
   */
  own?: readonly string[];
}

export type MeldCheck =
  | { ok: true; points: number; combinations: ScoredCombination[] }
  | { ok: false; error: string };

/**
 * Whether a declared meld is allowed: every unit a real combination of the cards available, no
 * card in two combinations the rules keep apart (see the restrictions in RULES.md), and enough of
 * the player's own cards left out.
 */
export function checkMeld(
  units: readonly MeldUnit[],
  trump: Suit,
  available: readonly Card[],
  options: MeldOptions = {},
): MeldCheck {
  const byId = new Map(available.map((card) => [cardId(card), card]));
  const uses = new Map<string, MeldKind[]>();
  for (const unit of units) {
    if (!MELD_KINDS.includes(unit.kind)) return { ok: false, error: "That isn't a meld combination" };
    const needed = unitKinds(unit.kind, trump, unit.suit, unit.rank);
    if (!needed) return { ok: false, error: "That isn't a meld combination" };
    if (!Array.isArray(unit.cards) || new Set(unit.cards).size !== unit.cards.length) {
      return { ok: false, error: "A combination can't use the same card twice" };
    }
    const kinds: string[] = [];
    for (const id of unit.cards) {
      const card = byId.get(id);
      if (!card) return { ok: false, error: "You don't have the cards for that meld" };
      kinds.push(cardKind(card));
    }
    if ([...kinds].sort().join() !== [...needed].sort().join()) {
      return { ok: false, error: "Those cards don't make that combination" };
    }
    for (const id of unit.cards) uses.set(id, [...(uses.get(id) ?? []), unit.kind]);
  }

  for (const kinds of uses.values()) {
    if (new Set(kinds).size !== kinds.length) {
      return { ok: false, error: "A card can't be in two combinations of the same kind" };
    }
    const has = (kind: MeldKind) => kinds.includes(kind);
    if (has("marriage") && has("run")) return { ok: false, error: "A run's King and Queen can't also make a marriage" };
    if (has("marriage") && has("roundhouse")) {
      return { ok: false, error: "A roundhouse's King and Queen can't also make a marriage" };
    }
    if (has("around") && has("roundhouse")) return { ok: false, error: "A roundhouse's cards can't also be in an around" };
  }

  const own = options.own ?? [...byId.keys()];
  const free = own.filter((id) => !uses.has(id)).length;
  if (free < (options.keepFree ?? 0)) {
    return { ok: false, error: `Leave at least ${options.keepFree} of your cards out of your meld, besides any held for a call, to bury` };
  }
  return { ok: true, ...scoreMeld(units, trump) };
}

/**
 * The best meld a set of cards makes, as units ready to declare. With `keepFree`, it is the best
 * meld that leaves that many of the `own` cards out. Called cards (not in `own`) are used first.
 */
export function bestMeld(cards: readonly Card[], trump: Suit, options: MeldOptions = {}): MeldUnit[] {
  const own = new Set(options.own ?? cards.map(cardId));
  const keepFree = options.keepFree ?? 0;
  const first = arrange(cards, trump, own);
  if (freeCount(first.units, own) >= keepFree) return first.units;

  // Too few cards left out: try leaving out every choice of `keepFree` own cards (identical
  // copies are interchangeable, so only their kinds matter), and keep the best meld of the rest.
  const ownCards = cards.filter((card) => own.has(cardId(card)));
  const byKind = new Map<string, Card[]>();
  for (const card of ownCards) byKind.set(cardKind(card), [...(byKind.get(cardKind(card)) ?? []), card]);
  const kinds = [...byKind.keys()];
  let best: { units: MeldUnit[]; points: number } | null = null;
  const leaveOut = (from: number, left: number, removed: Set<string>, taken: Map<string, number>) => {
    if (left === 0) {
      const rest = cards.filter((card) => !removed.has(cardId(card)));
      const result = arrange(rest, trump, own);
      if (!best || result.points > best.points) best = result;
      return;
    }
    for (let i = from; i < kinds.length; i++) {
      const kind = kinds[i] as string;
      const copies = byKind.get(kind) ?? [];
      const used = taken.get(kind) ?? 0;
      const card = copies[used];
      if (!card) continue;
      removed.add(cardId(card));
      taken.set(kind, used + 1);
      leaveOut(i, left - 1, removed, taken);
      taken.set(kind, used);
      removed.delete(cardId(card));
    }
  };
  leaveOut(0, Math.min(keepFree, ownCards.length), new Set(), new Map());
  return (best as { units: MeldUnit[] } | null)?.units ?? [];
}

function freeCount(units: readonly MeldUnit[], own: ReadonlySet<string>): number {
  const used = new Set(units.flatMap((unit) => unit.cards));
  return [...own].filter((id) => !used.has(id)).length;
}

/**
 * The best meld with no cards held back. Only runs and roundhouses compete with other
 * combinations for cards, so it tries every number of each and gives everything else what is
 * left. Copies of each card kind are lined up (called cards first), and each kind of combination
 * takes a stretch of that line:
 * - runs take copies [0, runs) of trump A, 10, K, Q, J;
 * - roundhouses take [0, roundhouses) of every K and Q (sharing the run's, which is allowed);
 * - marriages take K and Q from past both, since they can't share with either;
 * - kings and queens around take from past the roundhouses (they may share with runs and marriages);
 * - aces and jacks around, pinochles and the trump 9 take from the start, sharing with anything.
 */
function arrange(cards: readonly Card[], trump: Suit, own: ReadonlySet<string>): { units: MeldUnit[]; points: number } {
  const line = new Map<string, string[]>();
  const ordered = [...cards].sort(
    (a, b) => Number(own.has(cardId(a))) - Number(own.has(cardId(b))) || a.copy - b.copy,
  );
  for (const card of ordered) line.set(cardKind(card), [...(line.get(cardKind(card)) ?? []), cardId(card)]);
  const count = (rank: Rank, suit: Suit) => line.get(cardKind({ rank, suit }))?.length ?? 0;
  const id = (rank: Rank, suit: Suit, i: number) => line.get(cardKind({ rank, suit }))?.[i] as string;

  const maxRuns = Math.min(...RUN_RANKS.map((r) => count(r, trump)));
  const maxRoundhouses = Math.min(...SUITS.flatMap((s) => ROUNDHOUSE_RANKS.map((r) => count(r, s))));

  const plan = (runs: number, roundhouses: number) => {
    const marriageStart = (suit: Suit) => (suit === trump ? Math.max(runs, roundhouses) : roundhouses);
    const marriages = SUITS.map((suit) => Math.max(0, Math.min(count("K", suit), count("Q", suit)) - marriageStart(suit)));
    const arounds = AROUND_RANKS.map((rank) =>
      Math.min(...SUITS.map((s) => count(rank, s) - (rank === "K" || rank === "Q" ? roundhouses : 0))),
    );
    const pinochles = Math.min(count("Q", "spades"), count("J", "diamonds"));
    const nines = count("9", trump);
    return { runs, roundhouses, marriageStart, marriages, arounds, pinochles, nines };
  };
  type Plan = ReturnType<typeof plan>;

  const build = (p: Plan): MeldUnit[] => {
    const units: MeldUnit[] = [];
    for (let i = 0; i < p.runs; i++) units.push({ kind: "run", cards: RUN_RANKS.map((r) => id(r, trump, i)) });
    for (let i = 0; i < p.roundhouses; i++) {
      units.push({ kind: "roundhouse", cards: SUITS.flatMap((s) => ROUNDHOUSE_RANKS.map((r) => id(r, s, i))) });
    }
    SUITS.forEach((suit, s) => {
      const start = p.marriageStart(suit);
      for (let i = 0; i < (p.marriages[s] ?? 0); i++) {
        units.push({ kind: "marriage", suit, cards: [id("K", suit, start + i), id("Q", suit, start + i)] });
      }
    });
    AROUND_RANKS.forEach((rank, r) => {
      const start = rank === "K" || rank === "Q" ? p.roundhouses : 0;
      for (let i = 0; i < (p.arounds[r] ?? 0); i++) {
        units.push({ kind: "around", rank, cards: SUITS.map((s) => id(rank, s, start + i)) });
      }
    });
    for (let i = 0; i < p.pinochles; i++) units.push({ kind: "pinochle", cards: [id("Q", "spades", i), id("J", "diamonds", i)] });
    for (let i = 0; i < p.nines; i++) units.push({ kind: "trumpNine", cards: [id("9", trump, i)] });
    return units;
  };

  let best: { units: MeldUnit[]; points: number; used: number } | null = null;
  for (let runs = 0; runs <= maxRuns; runs++) {
    for (let roundhouses = 0; roundhouses <= maxRoundhouses; roundhouses++) {
      const units = build(plan(runs, roundhouses));
      const points = scoreMeld(units, trump).points;
      const used = new Set(units.flatMap((unit) => unit.cards)).size;
      if (!best || points > best.points || (points === best.points && used < best.used)) best = { units, points, used };
    }
  }
  return best ?? { units: [], points: 0 };
}
