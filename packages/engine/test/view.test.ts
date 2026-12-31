import { describe, expect, it } from "vitest";
import { type Action, type GameState, apply, callKeptCards, cardId, newGame, proposedMeld, view } from "../src";

function move(state: GameState, seat: number, action: Action): GameState {
  const result = apply(state, seat, action);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

/** Plays a 4-player hand to the start of the tricks: seat 1 wins at 50 and calls nothing. */
function toPlaying(): { states: Record<string, GameState> } {
  const states: Record<string, GameState> = {};
  let state: GameState = { ...newGame(4, { seed: 11 }), dealer: 0, turn: 1 };
  states.bidding = state;
  state = move(state, 1, { type: "bid", bid: 50, pass: false });
  for (const seat of [2, 3, 0]) state = move(state, seat, { type: "pass" });
  state = move(state, 1, { type: "chooseTrump", suit: "spades" });
  state = move(state, 1, { type: "noCall" });
  state = move(state, 1, { type: "declareMeld", meld: proposedMeld(state, 1) });
  states.meld = state;
  for (const seat of [0, 2, 3]) state = move(state, seat, { type: "declareMeld", meld: proposedMeld(state, seat) });
  states.burying = state;
  const buryable = view(state, 1).buryable.slice(0, 4);
  state = move(state, 1, { type: "bury", cards: buryable });
  states.playing = state;
  return { states };
}

describe("what each player sees", () => {
  const { states } = toPlaying();

  /** Every card id in a value: cards as objects, and ids inside melds and calls. */
  function cardIds(value: unknown, found = new Set<string>()): Set<string> {
    if (typeof value === "string" && /^(A|10|K|Q|J|9)-[a-z]+-\d$/.test(value)) found.add(value);
    else if (Array.isArray(value)) for (const item of value) cardIds(item, found);
    else if (value && typeof value === "object") {
      const card = value as { rank?: unknown; suit?: unknown; copy?: unknown };
      if (typeof card.rank === "string" && typeof card.suit === "string" && typeof card.copy === "number") {
        found.add(`${card.rank}-${card.suit}-${card.copy}`);
      } else for (const item of Object.values(value)) cardIds(item, found);
    }
    return found;
  }

  it("never includes other players' cards, except the blind and those shown in meld or called", () => {
    for (const state of Object.values(states)) {
      for (let seat = 0; seat < 4; seat++) {
        const seen = cardIds(view(state, seat));
        const melds = state.phase === "meld" ? [] : state.melds;
        const shown = cardIds([melds, state.calls, callKeptCards(state), state.phase === "bidding" ? [] : state.blind]);
        for (let other = 0; other < 4; other++) {
          if (other === seat) continue;
          for (const card of state.hands[other] ?? []) {
            if (!shown.has(cardId(card))) expect(seen.has(cardId(card))).toBe(false);
          }
        }
        // The buried cards and, during the bidding, the blind.
        if (seat !== state.bidWinner) for (const card of state.buried) expect(seen.has(cardId(card))).toBe(false);
        if (state.phase === "bidding") for (const card of state.blind) expect(seen.has(cardId(card))).toBe(false);
      }
    }
  });

  it("gives a seat the cards it may meld with only while it declares", () => {
    const meld = states.meld as GameState;
    // Seat 1 (the bid winner) has declared; the others haven't.
    expect(view(meld, 1).meldable).toBeNull();
    const seat0 = view(meld, 0).meldable;
    expect(seat0?.cards.map(cardId).sort()).toEqual((meld.hands[0] ?? []).map(cardId).sort());
    expect(seat0?.own.sort()).toEqual((meld.hands[0] ?? []).map(cardId).sort());
    expect(view(states.burying as GameState, 0).meldable).toBeNull();
  });

  it("hides the blind until the bidding is over", () => {
    expect(view(states.bidding as GameState, 0).blind).toBeNull();
    expect(view(states.meld as GameState, 0).blind).toHaveLength(4);
  });

  it("shows only who has declared meld, until everyone has", () => {
    const during = view(states.meld as GameState, 0);
    expect(during.meldDeclared).toEqual([false, true, false, false]);
    expect(during.melds[1]).toBeNull();
    expect(view(states.meld as GameState, 1).melds[1]).not.toBeNull();
    const after = view(states.burying as GameState, 0);
    expect(after.melds.every((m) => m !== null)).toBe(true);
  });

  it("shows the buried cards only to the bid winner until the hand is over, and the number of trump to all", () => {
    const playing = states.playing as GameState;
    expect(view(playing, 1).buried).toHaveLength(4);
    expect(view(playing, 0).buried).toBeNull();
    expect(view(playing, 0).buriedTrump).toBe(playing.buriedTrump);
    expect(view({ ...playing, phase: "handOver" }, 0).buried).toHaveLength(4);
  });

  it("shows votes to concede only to the voter's own team", () => {
    const state = move(states.bidding as GameState, 0, { type: "concede", concede: true });
    expect(view(state, 2).concede).toEqual([true, null, false, null]);
    expect(view(state, 1).concede).toEqual([null, false, null, false]);
  });
});
