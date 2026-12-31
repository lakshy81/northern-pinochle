import { describe, expect, it } from "vitest";
import { type GameState, apply, newGame, view } from "@pinochle/engine";
import { biddingText } from "../src/game/text";

/** Plays bids in turn from the start of a 6-player game: a number bids, "rp" raises by 3 and passes, "p" passes. */
function bidding(...moves: (number | "rp" | "p")[]): GameState {
  let state = newGame(6, { seed: 1 });
  for (const move of moves) {
    const seat = state.turn!;
    const high = state.currentBid ?? 75;
    const action =
      move === "p" ? ({ type: "pass" } as const) : move === "rp" ? { type: "bid" as const, bid: high + 3, pass: true } : { type: "bid" as const, bid: move, pass: false };
    const result = apply(state, seat, action);
    if (!result.ok) throw new Error(result.error);
    state = result.state;
  }
  return state;
}

describe("a player's bidding, as their box says it", () => {
  it("shows each bid with how much it raised the bid by, the first counted from the lowest bid", () => {
    const state = bidding(77, 80);
    const [first, second] = [state.bids[0]!.seat, state.bids[1]!.seat];
    expect(biddingText(view(state, 0), first)).toBe("Bid 77 (+2)");
    expect(biddingText(view(state, 0), second)).toBe("Bid 80 (+3)");
  });

  it("opening at the lowest bid raises it by 0", () => {
    const state = bidding(75);
    expect(biddingText(view(state, 0), state.bids[0]!.seat)).toBe("Bid 75 (+0)");
  });

  it("says a raise and pass with &, and a later pass after a comma", () => {
    // The first bidder passes when the bidding comes back to them, so the raise and pass wins.
    const state = bidding(76, "rp", "p", "p", "p", "p", "p");
    const seats = state.bids.map((b) => b.seat);
    expect(biddingText(view(state, 0), seats[1]!)).toBe("Bid 79 (+3) & passed");
    expect(biddingText(view(state, 0), seats[0]!)).toBe("Bid 76, passed");
    expect(biddingText(view(state, 0), seats[2]!)).toBe("Passed");
  });
});
