// The Strong computer player's play of the cards (see "Strong" in COMPUTER-PLAYERS.md). It counts
// cards: every copy of every card is either seen (in its own hand, played, or shown in meld or a
// call) or unseen, and the play so far shows who can't hold what. From that it estimates how
// likely a card is to hold a trick, and leads and follows by it.

import {
  type Action,
  BURY_SIZE,
  type Card,
  type PlayerView,
  type Play,
  type Rank,
  SUITS,
  type Suit,
  cardId,
  cardKind,
  cardsFor,
  isCounter,
  parseCardId,
  rankStrength,
  teamOf,
  trickWinner,
} from "@pinochle/engine";

/** What Strong knows about the other players' hands. */
export interface Knowledge {
  trump: Suit;
  /** Unseen copies of each card kind: in other players' hands or buried. */
  unseen: Map<string, number>;
  /** Cards each seat is known to hold (shown in meld or for a call, and not yet played). */
  known: Map<string, number>[];
  /** Suits each seat is known to be out of. */
  void: Set<Suit>[];
  /** For each seat and suit, the highest rank strength it can still hold (from not beating a trick). */
  ceiling: Map<Suit, number>[];
  /** How many cards of each seat's hand aren't known. */
  unknownSlots: number[];
  /** Unknown places for unseen cards: every seat's unknown cards, plus the buried cards if unseen. */
  unknownTotal: number;
}

/** Strong's thresholds and switches, measured with scripts/versus.ts. */
export const STRONG = {
  /** How likely the teammate's card must be to hold before giving it counters. */
  giveCounters: 0.65,
  /** Giving counters: 1 gives Kings before 10s, 0 gives 10s first. */
  kingFirst: 1,
  /**
   * Giving counters: keep an Ace back if it is at least this likely to win when led later. 0 for
   * the older rule: keep it only if no opponent is known to be out of its suit and holding trump.
   */
  keepAce: 0.8,
  /**
   * Putting an Ace on a trick: play a lower card of the suit instead if it would also take the
   * trick and is at least this likely to hold it (good assurance the team keeps the trick). 0 for the older rule: put the Ace on unless a
   * teammate winning the trick is at least giveCounters likely to hold it.
   */
  aceLower: 0.85,
  /** How likely a card must be to hold for Strong to try to win a trick with it. */
  winHold: 0.5,
  /** How likely a led card must be to hold to lead it as a winner. */
  leadWinner: 0.55,
  /**
   * Burying toward being out of a side suit: 0 never; 1 a whole suit of 4 or fewer with no Ace;
   * 2 the shortest side suit up to 6 cards, all but its Aces (its 10s and Kings first if more than 4).
   */
  shortSuit: 2,
  /** 1 to keep the top trump for the last trick. */
  keepTop: 0,
  /**
   * Leading into a suit a teammate can trump: 0 never, 1 with a low card, 2 with a Queen first
   * (opponents who must beat it put points on), then a lower card, then a King or higher; 3 as 2
   * but never a King or higher.
   */
  leadToRuff: 0,
  /**
   * Leading into a teammate's void: lead only if the chance an opponent after them overtrumps is
   * below this. 0 for the older rule: no opponent known to be out of the suit and holding trump.
   */
  ruffRisk: 0.5,
  /**
   * With no winner to lead: 1 leads the lowest card of the side suit least likely to be trumped
   * by an opponent (the shortest of those within 5 points of it); 0 a suit no opponent is known to
   * be out of, then the longest.
   */
  lowLeadByChance: 0,
  /** 1 to draw trump when holding most of it. */
  drawTrump: 0,
  /** The least trump to hold to bury a short side suit. */
  shortSuitTrump: 4,
  /** 1 to bury a short side suit even with its Ace in it. */
  shortSuitAce: 0,
  /** Draw trump when holding more than this share of the trump left unseen. */
  drawTrumpShare: 1,
  /** The longest side suit to bury toward being out of it (only its own cards, at most 4). */
  shortSuitLength: 4,
  /**
   * Lead a low card of a side suit this many opponents (or more) are known to be out of while
   * still holding trump, so they use up their trump on it. 0 to never.
   */
  forceOpponents: 0,
  /**
   * 1 to put an Ace of the led suit on a trick it would win, when others are still to play and
   * none of the opponents among them is likely to trump it.
   */
  aceTake: 1,
  /** How likely the Ace must be to hold (no opponent after trumps it) to put it on. */
  aceHold: 0.8,
  /**
   * Trumping to win a trick: the lowest winning trump in the first part of the hand, and from
   * this share of the tricks on, the King of trump if it wins (taking a point with it).
   */
  trumpKingFrom: 1 / 3,
};

/** How often each of Strong's rules decided a move, for scripts/versus.ts --counts. */
export const STRONG_COUNTS: Record<string, number> = {};
const counted = <T>(rule: string, value: T): T => {
  STRONG_COUNTS[rule] = (STRONG_COUNTS[rule] ?? 0) + 1;
  return value;
};

const add = (map: Map<string, number>, kind: string, n = 1) => map.set(kind, (map.get(kind) ?? 0) + n);

/** Works out what the play and the meld so far say about the cards this seat can't see. */
export function knowledge(view: PlayerView): Knowledge {
  const trump = view.trump as Suit;
  const players = view.playerCount;
  const unseen = new Map<string, number>();
  for (const card of cardsFor(players)) add(unseen, cardKind(card));
  const seen = (kind: string) => add(unseen, kind, -1);
  for (const card of view.hand) seen(cardKind(card));

  const plays: Play[] = [...view.tricks.flatMap((t) => t.plays), ...(view.currentTrick?.plays ?? [])];
  for (const play of plays) seen(cardKind(play.card));
  // The buried cards, for the bid winner who knows them.
  if (view.buried && view.bidWinner === view.seat) {
    // They are no longer in the hand, so count them as seen.
    for (const card of view.buried) seen(cardKind(card));
  }

  // Cards shown in meld or for a call: still held by their owner until played.
  const known = Array.from({ length: players }, () => new Map<string, number>());
  const shown = Array.from({ length: players }, () => new Map<string, number>());
  for (let seat = 0; seat < players; seat++) {
    if (seat === view.seat) continue;
    const ids = new Set((view.melds[seat] ?? []).flatMap((u) => u.cards));
    if (seat === view.bidWinner) for (const id of view.callKept) ids.add(id);
    // A called card counts in the bid winner's meld but stays in its owner's hand.
    const calledAway = new Set(view.calls.flatMap((c) => (c.card && c.from !== null && c.from !== seat ? [c.card] : [])));
    for (const id of ids) {
      if (calledAway.has(id) && seat === view.bidWinner) continue;
      const card = parseCardId(id);
      if (card) add(shown[seat] as Map<string, number>, cardKind(card));
    }
    for (const call of view.calls) {
      if (call.from === seat && call.card) {
        const card = parseCardId(call.card);
        if (card) add(shown[seat] as Map<string, number>, cardKind(card));
      }
    }
  }
  // Take away what each seat has since played.
  for (const play of plays) {
    const map = shown[play.seat];
    if (map && (map.get(cardKind(play.card)) ?? 0) > 0) add(map, cardKind(play.card), -1);
  }
  for (let seat = 0; seat < players; seat++) {
    for (const [kind, n] of shown[seat] ?? []) {
      if (n <= 0) continue;
      // The view only ever shows cards that exist, but this keeps the count sane.
      const k = Math.min(n, unseen.get(kind) ?? 0);
      if (k <= 0) continue;
      add(known[seat] as Map<string, number>, kind, k);
      add(unseen, kind, -k);
    }
  }

  // What the play shows a seat can't hold.
  const voids = Array.from({ length: players }, () => new Set<Suit>());
  const ceiling = Array.from({ length: players }, () => new Map<Suit, number>());
  const lower = (seat: number, suit: Suit, below: number) => {
    const map = ceiling[seat] as Map<Suit, number>;
    map.set(suit, Math.min(map.get(suit) ?? Infinity, below));
  };
  const tricks = [...view.tricks, ...(view.currentTrick ? [view.currentTrick] : [])];
  for (const trick of tricks) {
    const led = trick.plays[0]?.card.suit;
    if (!led) continue;
    for (let i = 1; i < trick.plays.length; i++) {
      const play = trick.plays[i] as Play;
      const before = trick.plays.slice(0, i);
      const trumped = led !== trump && before.some((p) => p.card.suit === trump);
      const best = before.find((p) => p.seat === trickWinner(before, trump))?.card as Card;
      if (play.card.suit !== led) {
        voids[play.seat]?.add(led);
        if (play.card.suit !== trump) voids[play.seat]?.add(trump);
        // A trump that doesn't beat the trump in the trick: it has no higher trump.
        else if (best.suit === trump && rankStrength(play.card.rank) <= rankStrength(best.rank)) {
          lower(play.seat, trump, rankStrength(best.rank));
        }
      } else if (!trumped && best.suit === led && rankStrength(play.card.rank) <= rankStrength(best.rank)) {
        // Following without beating the highest of the suit, when it could have to: none higher.
        lower(play.seat, led, rankStrength(best.rank));
      }
    }
  }

  // Unknown cards in each hand: its size, less the cards known to be in it.
  const unknownSlots = view.handSizes.map((size, seat) => {
    if (seat === view.seat) return 0;
    let knownCount = 0;
    for (const n of known[seat]?.values() ?? []) knownCount += n;
    return Math.max(0, size - knownCount);
  });
  const buriedUnseen = view.bidWinner !== view.seat && view.buriedTrump !== null ? BURY_SIZE : 0;
  const unknownTotal = unknownSlots.reduce((a, b) => a + b, 0) + buriedUnseen;
  // Clear sure voids' known cards of that suit can't happen; a void seat holds none of the suit.
  return { trump, unseen, known, void: voids, ceiling, unknownSlots, unknownTotal };
}

/** The chance that `seat` holds at least one card of these kinds (each with its strength). */
function holdsAny(k: Knowledge, seat: number, kinds: { kind: string; suit: Suit; strength: number }[]): number {
  let none = 1;
  for (const { kind, suit, strength } of kinds) {
    if ((k.known[seat]?.get(kind) ?? 0) > 0) return 1;
    if (k.void[seat]?.has(suit)) continue;
    if (strength > (k.ceiling[seat]?.get(suit) ?? Infinity)) continue;
    const copies = k.unseen.get(kind) ?? 0;
    if (copies <= 0 || k.unknownTotal <= 0) continue;
    const share = (k.unknownSlots[seat] ?? 0) / k.unknownTotal;
    none *= (1 - share) ** copies;
  }
  return 1 - none;
}

/** The chance `seat` holds any card of `suit` (known, or among the unseen). */
function holdsSuit(k: Knowledge, seat: number, suit: Suit): number {
  if (k.void[seat]?.has(suit)) return 0;
  return holdsAny(
    k,
    seat,
    RANK_LIST.map((rank) => ({ kind: `${rank}-${suit}`, suit, strength: rankStrength(rank) })),
  );
}

const RANK_LIST: Rank[] = ["A", "10", "K", "Q", "J", "9"];

/** Kinds of `suit` stronger than `strength`. */
function above(suit: Suit, strength: number) {
  return RANK_LIST.filter((r) => rankStrength(r) > strength).map((rank) => ({ kind: `${rank}-${suit}`, suit, strength: rankStrength(rank) }));
}

/**
 * The chance that `seat`, playing after the trick's best card is `best` (led suit `led`), beats it.
 * It beats with a higher card of the led suit if it holds the suit and the trick isn't trumped,
 * or, out of the led suit, with a trump (higher than any trump already in the trick).
 */
function beatChance(k: Knowledge, seat: number, best: Card, led: Suit): number {
  const trump = k.trump;
  if (best.suit === led && led !== trump) {
    const hasSuit = holdsSuit(k, seat, led);
    const higher = holdsAny(k, seat, above(led, rankStrength(best.rank)));
    const anyTrump = holdsAny(k, seat, above(trump, 0));
    return Math.min(1, higher + (1 - hasSuit) * anyTrump);
  }
  // The best card is a trump: only a higher trump beats it, from a seat out of the led suit (or
  // following trump, if trump was led).
  const higherTrump = holdsAny(k, seat, above(trump, rankStrength(best.rank)));
  if (led === trump) return higherTrump;
  return (1 - holdsSuit(k, seat, led)) * higherTrump;
}

/** The chance that `card`, played now as the best card so far, holds the trick to the end. */
function holdChance(view: PlayerView, k: Knowledge, plays: readonly Play[], card: Card, seat: number): number {
  const all = [...plays, { seat, card }];
  if (trickWinner(all, k.trump) !== seat) return 0;
  const led = (all[0] as Play).card.suit;
  let hold = 1;
  for (let i = all.length; i < view.playerCount; i++) {
    const next = (seat + (i - all.length) + 1) % view.playerCount;
    if (teamOf(next) === teamOf(seat)) continue;
    hold *= 1 - beatChance(k, next, card, led);
  }
  return hold;
}

/** The chance that the trick's current winner keeps it, with these plays so far. */
function currentHoldChance(view: PlayerView, k: Knowledge, plays: readonly Play[]): number {
  const winner = trickWinner(plays, k.trump);
  const best = plays.find((p) => p.seat === winner)?.card as Card;
  const led = (plays[0] as Play).card.suit;
  const last = (plays.at(-1) as Play).seat;
  let hold = 1;
  for (let i = plays.length; i < view.playerCount; i++) {
    const next = (last + (i - plays.length) + 1) % view.playerCount;
    if (next === view.seat) continue;
    if (teamOf(next) === teamOf(winner)) continue;
    hold *= 1 - beatChance(k, next, best, led);
  }
  return hold;
}

const points = (cards: readonly Card[]) => cards.filter(isCounter).length;

/** Strong's card to play. */
export function choosePlayStrong(view: PlayerView): Action {
  const trump = view.trump as Suit;
  const k = knowledge(view);
  const legal = view.legalActions.flatMap((a) => (a.type === "play" ? view.hand.filter((c) => cardId(c) === a.card) : []));
  const play = (card: Card | undefined): Action => ({ type: "play", card: cardId(card ?? (legal[0] as Card)) });
  const plays = view.currentTrick?.plays ?? [];
  const tricksLeft = view.hand.length;
  const myTrump = view.hand.filter((c) => c.suit === trump);
  const topTrump = [...myTrump].sort((a, b) => rankStrength(b.rank) - rankStrength(a.rank))[0];
  // Keep the highest trump for the last trick, while there are other cards to play.
  const keep = (card: Card) => STRONG.keepTop === 1 && tricksLeft > 1 && topTrump !== undefined && cardId(card) === cardId(topTrump) && myTrump.length <= 2;
  if (myTrump.length > 0 && myTrump.length <= 2 && tricksLeft > 1 && legal.length > 1) counted("could keep top trump", 0);

  // Which winning card to take a trick with: playing last, a point card of the led suit, cheapest
  // first (K, 10, A), then a plain card; trumping, the lowest trump early in the hand and the
  // King later. Cards of the led suit always come before trump.
  const played = view.tricks.length;
  const late = played >= STRONG.trumpKingFrom * (played + tricksLeft);
  // (Points first only when playing last: earlier, a King or 10 could still be beaten.)
  const winOrder = (card: Card) => {
    if (card.suit !== trump) {
      if (!last) return cost(card);
      return isCounter(card) ? ({ K: 0, "10": 1, A: 2 })[card.rank as "K" | "10" | "A"] : 3 + rankStrength(card.rank);
    }
    if (late && card.rank === "K" && !keep(card)) return 99;
    return 100 + cost(card);
  };

  // A card's cost to give up: counters and trump are dear, high cards dearer.
  const cost = (card: Card) =>
    (isCounter(card) ? 20 : 0) + (card.suit === trump ? 30 + rankStrength(card.rank) * 2 : 0) + rankStrength(card.rank) + (keep(card) ? 100 : 0);
  const cheapest = (cards: Card[]) => [...cards].sort((a, b) => cost(a) - cost(b))[0];

  if (plays.length === 0) return play(chooseLead(view, k, legal, cost));

  const winner = trickWinner(plays, trump);
  const teammateWinning = teamOf(winner) === teamOf(view.seat);
  const last = plays.length === view.playerCount - 1;
  const onTable = points(plays.map((p) => p.card));

  // Cards that would win now, and how likely each is to hold.
  const options = legal
    .map((card) => ({ card, hold: holdChance(view, k, plays, card, view.seat) }))
    .filter((o) => o.hold > 0);
  // What winning is worth: the counters on the table and the card's own, plus a little for the
  // lead, and the last-trick bonus.
  const worth = onTable + (tricksLeft === 1 ? 3 : 0);
  const led = (plays[0] as Play).card.suit;
  const trumped = led !== trump && plays.some((p) => p.card.suit === trump);

  // An Ace of the led suit that would win, with others still to play: put it on, unless an
  // opponent after is likely to trump it. Teammates after can then give it their counters. If a
  // lower card of the suit would also take the trick and is likely enough to hold it, that instead.
  if (STRONG.aceTake === 1 && !last && led !== trump && !trumped) {
    const ace = options.find((o) => o.card.rank === "A" && o.card.suit === led && o.hold >= STRONG.aceHold);
    if (ace) {
      if (STRONG.aceLower > 0) {
        const lower = options
          .filter((o) => o.card.suit === led && o.card.rank !== "A" && o.hold >= STRONG.aceLower)
          .sort((a, b) => rankStrength(a.card.rank) - rankStrength(b.card.rank))[0];
        return play(lower ? counted("lower than ace", lower.card) : counted("ace on", ace.card));
      }
      // The older rule: not when a teammate is already likely to hold the trick.
      if (!(teammateWinning && currentHoldChance(view, k, plays) >= STRONG.giveCounters)) return play(counted("ace on", ace.card));
    }
  }

  if (teammateWinning) {
    const safe = last ? 1 : currentHoldChance(view, k, plays);
    if (safe >= STRONG.giveCounters) {
      // Give counters: Kings first, then 10s (which may win a trick of their own later), and an Ace
      // only if it isn't likely to win a trick of its own when led later.
      const giving = legal
        .filter((c) => isCounter(c) && c.suit !== trump)
        .sort((a, b) => giveOrder(a) - giveOrder(b));
      const keepAce = (ace: Card) =>
        STRONG.keepAce > 0 ? holdChance(view, k, [], ace, view.seat) >= STRONG.keepAce : aceIsSafe(view, k, ace);
      const card = giving.find((c) => c.rank !== "A" || !keepAce(c));
      return play(counted(card ? "give counter" : "give nothing", card ?? cheapest(legal)));
    }
  }

  const good = options.filter((o) => o.hold >= (last ? 1 : STRONG.winHold)).sort((a, b) => winOrder(a.card) - winOrder(b.card));
  const pick = good[0];
  if (pick && !teammateWinning && (worth > 0 || cost(pick.card) < 20)) return play(counted("win", pick.card));
  if (pick && teammateWinning && !last && currentHoldChance(view, k, plays) < 0.4 && worth > 0) return play(counted("take over", pick.card));

  // Losing: the cheapest card, no counters if it can help it.
  return play(counted("lose cheaply", cheapest(legal)));
}

const giveOrder = (card: Card) =>
  (STRONG.kingFirst === 1 ? { K: 0, "10": 1, A: 2 } : { "10": 0, K: 1, A: 2 })[card.rank as "10" | "K" | "A"] ?? 3;

/** Whether this Ace, led later, is sure to win: no one but the leader's side could trump it. */
function aceIsSafe(view: PlayerView, k: Knowledge, ace: Card): boolean {
  for (let seat = 0; seat < view.playerCount; seat++) {
    if (teamOf(seat) === teamOf(view.seat)) continue;
    if (k.void[seat]?.has(ace.suit) && !k.void[seat]?.has(k.trump)) return false;
  }
  return true;
}

function chooseLead(view: PlayerView, k: Knowledge, legal: Card[], cost: (card: Card) => number): Card | undefined {
  const trump = k.trump;
  const side = legal.filter((c) => c.suit !== trump);
  const hold = (card: Card) => holdChance(view, k, [], card, view.seat);

  // Sure winners outside trump, those that bring the most counters first.
  const winners = side
    .map((card) => ({ card, hold: hold(card) }))
    .filter((o) => o.hold >= STRONG.leadWinner)
    .sort((a, b) => b.hold - a.hold || Number(isCounter(b.card)) - Number(isCounter(a.card)) || rankStrength(b.card.rank) - rankStrength(a.card.rank));
  if (winners[0]) return counted("lead winner", winners[0].card);

  // A side suit several opponents are out of while they still hold trump: lead it low, so they
  // spend their trump on a trick with little in it.
  if (STRONG.forceOpponents > 0) {
    const opponents = Array.from({ length: view.playerCount }, (_, s) => s).filter((s) => teamOf(s) !== teamOf(view.seat));
    const forcing = (suit: Suit) =>
      opponents.filter((s) => k.void[s]?.has(suit) && !k.void[s]?.has(trump)).length >= STRONG.forceOpponents;
    const force = side.filter((c) => !isCounter(c) && forcing(c.suit)).sort((a, b) => cost(a) - cost(b));
    if (force[0]) return counted("force trump", force[0]);
  }

  // A suit a teammate can trump and the opponents after them can't overtrump: lead low into it.
  const teammates = Array.from({ length: view.playerCount }, (_, s) => s).filter((s) => s !== view.seat && teamOf(s) === teamOf(view.seat));
  // The chance that an opponent playing after teammate `t` is out of `suit` and trumps over them
  // (counting any trump, since which trump the teammate plays isn't known).
  const overtrumpChance = (t: number, suit: Suit) => {
    let none = 1;
    for (let i = 1; i < view.playerCount; i++) {
      const s = (t + i) % view.playerCount;
      if (s === view.seat) break;
      if (teamOf(s) === teamOf(view.seat)) continue;
      none *= 1 - (1 - holdsSuit(k, s, suit)) * holdsAny(k, s, above(trump, 0));
    }
    return 1 - none;
  };
  const ruffable = (suit: Suit) =>
    STRONG.ruffRisk > 0
      ? teammates.some((t) => k.void[t]?.has(suit) && !k.void[t]?.has(trump) && overtrumpChance(t, suit) < STRONG.ruffRisk)
      : teammates.some((t) => k.void[t]?.has(suit) && !k.void[t]?.has(trump)) &&
        Array.from({ length: view.playerCount }, (_, s) => s).every(
          (s) => teamOf(s) === teamOf(view.seat) || !k.void[s]?.has(suit) || k.void[s]?.has(trump),
        );
  if (STRONG.leadToRuff === 1) {
    const low = side.filter((c) => !isCounter(c) && ruffable(c.suit)).sort((a, b) => cost(a) - cost(b));
    if (low[0]) return counted("lead to ruff", low[0]);
  } else if (STRONG.leadToRuff >= 2) {
    // A Queen first: opponents who must beat it put points on the trick for the teammate to trump.
    // Then a lower card, and a King or higher only if that's all there is.
    const order: Record<string, number> = { Q: 0, J: 1, "9": 2, K: 3, "10": 4, A: 5 };
    // (3: never a King or higher, which would waste the teammate's trump on its own winner.)
    const lead = side
      .filter((c) => ruffable(c.suit) && (STRONG.leadToRuff === 2 || !isCounter(c)))
      .sort((a, b) => (order[a.rank] ?? 9) - (order[b.rank] ?? 9));
    if (lead[0]) return counted("lead to ruff", lead[0]);
  }

  // Draw trump when this side holds most of the trump left and has side winners to protect.
  const myTrump = legal.filter((c) => c.suit === trump);
  const unseenTrump = RANK_LIST.reduce((n, r) => n + (k.unseen.get(`${r}-${trump}`) ?? 0), 0);
  const topTrump = [...myTrump].sort((a, b) => rankStrength(b.rank) - rankStrength(a.rank))[0];
  if (STRONG.drawTrump === 1 && topTrump && myTrump.length > STRONG.drawTrumpShare * unseenTrump && hold(topTrump) >= 0.8 && side.some((c) => c.rank === "A")) {
    return counted("draw trump", topTrump);
  }

  // Otherwise a low card from a suit the opponents still hold (so they can't trump it), from the
  // longest such suit; trump only when nothing else is left.
  const length = (suit: Suit) => view.hand.filter((c) => c.suit === suit).length;
  const opponentsFollow = (suit: Suit) =>
    Array.from({ length: view.playerCount }, (_, s) => s).filter((s) => teamOf(s) !== teamOf(view.seat)).every((s) => !k.void[s]?.has(suit));
  const plain = side.filter((c) => !isCounter(c));
  const pool = plain.length > 0 ? plain : side.length > 0 ? side : legal;
  if (STRONG.lowLeadByChance === 1 && pool !== legal) {
    // The suit least likely to be trumped by an opponent (all of them play after the leader);
    // among suits within 5 points of that, the shortest, to be out of it sooner.
    const trumpChance = (suit: Suit) => {
      let none = 1;
      for (let s = 0; s < view.playerCount; s++) {
        if (teamOf(s) === teamOf(view.seat)) continue;
        none *= 1 - (1 - holdsSuit(k, s, suit)) * holdsAny(k, s, above(k.trump, 0));
      }
      return 1 - none;
    };
    const suits = [...new Set(pool.map((c) => c.suit))].map((suit) => ({ suit, chance: trumpChance(suit) }));
    const least = Math.min(...suits.map((x) => x.chance));
    const suit = suits
      .filter((x) => x.chance <= least + 0.05)
      .sort((a, b) => length(a.suit) - length(b.suit) || a.chance - b.chance)[0]?.suit;
    const card = pool.filter((c) => c.suit === suit).sort((a, b) => cost(a) - cost(b))[0];
    if (card) return counted("lead low", card);
  }
  return counted("lead low", [...pool].sort(
    (a, b) =>
      Number(opponentsFollow(b.suit)) - Number(opponentsFollow(a.suit)) ||
      cost(a) - cost(b) ||
      length(b.suit) - length(a.suit),
  )[0]);
}

/**
 * Strong's burying: make itself short in a side suit it can then trump, burying the counters it
 * would likely lose; trump and Aces last.
 */
export function chooseBuryStrong(view: PlayerView): string[] {
  const trump = view.trump as Suit;
  const buryable = view.hand.filter((c) => view.buryable.includes(cardId(c)));
  const trumpCount = view.hand.filter((c) => c.suit === trump).length;
  const score = (card: Card) => {
    if (card.suit === trump) return -10 - rankStrength(card.rank);
    if (card.rank === "A") return -5;
    const hasAce = view.hand.some((c) => c.suit === card.suit && c.rank === "A");
    if (isCounter(card)) return hasAce ? 1 : 3;
    return 1;
  };
  let chosen: Card[] = [];
  // A side suit whose cards can all be buried, without an Ace, short enough to bury whole.
  if (STRONG.shortSuit === 1 && trumpCount >= STRONG.shortSuitTrump) {
    const suits = SUITS.filter((s) => s !== trump)
      .map((suit) => {
        const all = view.hand.filter((c) => c.suit === suit);
        const free = buryable.filter((c) => c.suit === suit);
        return { suit, all, free };
      })
      .filter(
        (s) =>
          s.all.length > 0 &&
          s.all.length <= STRONG.shortSuitLength &&
          // All its cards buried, or as many as can be when it's longer than 4.
          s.free.length === s.all.length &&
          (STRONG.shortSuitAce === 1 || !s.all.some((c) => c.rank === "A")),
      )
      .sort((a, b) => a.all.length - b.all.length || points(b.all) - points(a.all));
    if (suits[0]) chosen = counted("bury short suit", [...suits[0].all].sort((a, b) => score(b) - score(a)).slice(0, BURY_SIZE));
  }
  // The shortest side suit (6 cards at most): bury its cards other than Aces, all of them if 4 or
  // fewer, else its 10s and Kings first. Other suits' likely losers fill the rest.
  if (STRONG.shortSuit === 2 && trumpCount >= STRONG.shortSuitTrump) {
    const suits = SUITS.filter((s) => s !== trump)
      .map((suit) => {
        const all = view.hand.filter((c) => c.suit === suit);
        const free = buryable.filter((c) => c.suit === suit && c.rank !== "A");
        return { suit, all, free };
      })
      .filter((s) => s.all.length > 0 && s.all.length <= 6 && s.free.length > 0)
      .sort((a, b) => a.all.length - b.all.length || points(b.free) - points(a.free));
    const suit = suits[0];
    if (suit) {
      const order = [...suit.free].sort((a, b) => Number(isCounter(b)) - Number(isCounter(a)) || score(b) - score(a));
      chosen = counted("bury short suit", order.slice(0, BURY_SIZE));
    }
  }
  const rest = buryable.filter((c) => !chosen.includes(c)).sort((a, b) => score(b) - score(a));
  return [...chosen, ...rest].slice(0, BURY_SIZE).map(cardId);
}
