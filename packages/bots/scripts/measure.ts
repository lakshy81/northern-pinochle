// Measures the computer players in simulated games: how often bids are made, how high they go,
// and how long games last.
//
//   npm run measure -w @pinochle/bots
//   options: --games N (per number of players, default 200), --players 4,6,
//            --tune name=value,name=value (try other TUNING values)

import { type GameState, apply, newGame, startNextHand, view } from "@pinochle/engine";
import { TUNING, bidBehaviour, chooseAction, teamEstimate } from "../src";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const games = Number(option("games") ?? 200);
const counts = (option("players") ?? "4,6,8").split(",").map(Number);
for (const pair of (option("tune") ?? "").split(",").filter(Boolean)) {
  const [name, value] = pair.split("=");
  if (!(name && name in TUNING)) throw new Error(`No such tuning value: ${name}`);
  (TUNING as Record<string, number>)[name] = Number(value);
}

const MAX_HANDS = 200;

for (const players of counts) {
  let hands = 0;
  let made = 0;
  let unfinished = 0;
  let bidTotal = 0;
  let missedBy = 0;
  let madeOver = 0;
  let meld = 0;
  let dealerStuck = 0;
  let signalled = 0;
  const parts = { ownMeld: 0, tricks: 0, buried: 0 };
  const errors: number[] = [];
  const byBehaviour = new Map<string, { meld: number; n: number }>();
  for (let game = 0; game < games; game++) {
    let state: GameState = newGame(players, { seed: game * 7919 + players });
    let handsThisGame = 0;
    let estimates: (number | undefined)[] = [];
    while (state.phase !== "gameOver") {
      if (handsThisGame >= MAX_HANDS) {
        unfinished++;
        break;
      }
      const seats = state.phase === "meld" ? state.melds.flatMap((m, s) => (m ? [] : [s])) : [state.turn as number];
      const seat = seats[0] as number;
      const seen = view(state, seat);
      if (state.phase === "bidding") estimates[seat] = teamEstimate(seen).total;
      const result = apply(state, seat, chooseAction(seen));
      if (!result.ok) throw new Error(`Illegal move: ${result.error}`);
      state = result.state;
      if (state.phase === "handOver" || state.phase === "gameOver") {
        const hand = state.lastHand;
        if (!hand) break;
        handsThisGame++;
        hands++;
        const bidTeam = hand.teams[hand.bidWinner % 2];
        bidTotal += hand.bid;
        meld += hand.teams[0].meld + hand.teams[1].meld;
        if (bidTeam?.made) {
          made++;
          madeOver += bidTeam.total - hand.bid;
        } else missedBy += hand.bid - (bidTeam?.total ?? 0);
        if (state.bids.every((b) => b.bid === null)) dealerStuck++;
        if (state.bids.some((b) => b.pass && b.bid !== null)) signalled++;
        const estimate = estimates[hand.bidWinner];
        if (estimate !== undefined && state.bids.some((b) => b.seat === hand.bidWinner && b.bid !== null)) {
          errors.push((bidTeam?.total ?? 0) - estimate);
        }
        estimates = [];
        parts.ownMeld += state.meldPoints[hand.bidWinner] ?? 0;
        parts.tricks += bidTeam?.tricks ?? 0;
        parts.buried += bidTeam?.buried ?? 0;
        // The meld each of the bid winner's teammates declared, by what they did in the bidding
        // (judged from the bids made before the bid winner's last bid).
        const lastBid = state.bids.map((b) => b.seat === hand.bidWinner && b.bid !== null).lastIndexOf(true);
        const before = { bids: state.bids.slice(0, Math.max(0, lastBid)) };
        for (let seat = 0; seat < players; seat++) {
          if (seat === hand.bidWinner || seat % 2 !== hand.bidWinner % 2) continue;
          const kind = bidBehaviour(before, seat);
          const entry = byBehaviour.get(kind) ?? { meld: 0, n: 0 };
          entry.meld += state.meldPoints[seat] ?? 0;
          entry.n++;
          byBehaviour.set(kind, entry);
        }
        if (state.phase === "handOver") state = startNextHand(state);
      }
    }
  }
  const pct = (n: number) => `${Math.round((100 * n) / Math.max(1, hands))}%`;
  console.log(
    `${players} players: ${games} games, ${(hands / games).toFixed(1)} hands a game, ${unfinished} unfinished after ${MAX_HANDS} hands`,
  );
  console.log(
    `  bids made ${pct(made)}, average bid ${(bidTotal / hands).toFixed(0)}, made by ${(madeOver / Math.max(1, made)).toFixed(1)} over, missed by ${(missedBy / Math.max(1, hands - made)).toFixed(1)}`,
  );
  console.log(
    `  meld ${(meld / hands / players).toFixed(1)} a player, dealer stuck ${pct(dealerStuck)}, hands with a signal ${pct(signalled)}`,
  );
  errors.sort((a, b) => a - b);
  const at = (q: number) => errors[Math.floor(q * (errors.length - 1))] ?? 0;
  console.log(
    `  bid winner's total minus their estimate: 10th percentile ${at(0.1)}, median ${at(0.5)}, 90th ${at(0.9)}`,
  );
  console.log(
    `  bid winner's team: own meld ${(parts.ownMeld / hands).toFixed(1)}, tricks ${(parts.tricks / hands).toFixed(1)}, buried ${(parts.buried / hands).toFixed(1)}`,
  );
  console.log(
    `  bid winner's teammates' meld: ${[...byBehaviour].map(([kind, e]) => `${kind} ${(e.meld / e.n).toFixed(1)} (${e.n})`).join(", ")}`,
  );
}
