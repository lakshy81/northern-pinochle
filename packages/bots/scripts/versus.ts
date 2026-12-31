// Strong against Standard, in duplicate: every deal is played twice, with the teams' levels
// swapped, so neither level is luckier with the cards. Reports, for the Strong team, its trick
// points (with buried cards) a hand against what Standard made with the same cards, how often
// bids are made, and how many games each level wins.
//
//   npm run versus -w @pinochle/bots
//   options: --games N (per number of players, default 200), --players 4,6, --hands (single
//            hands only, faster), --tune name=value,... (try other STRONG values),
//            --against name=value,... (the other team plays Strong with these changes, rather
//            than Standard; "Standard" in the report is then that team)

import { type GameState, apply, newGame, startNextHand, view } from "@pinochle/engine";
import { type Level, STRONG, STRONG_COUNTS, chooseAction } from "../src";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const games = Number(option("games") ?? 200);
const counts = (option("players") ?? "4,6,8").split(",").map(Number);
const MAX_HANDS = 200;
const handsOnly = args.includes("--hands");
const parseTune = (text: string) =>
  Object.fromEntries(
    text.split(",").filter(Boolean).map((pair) => {
      const [name, value] = pair.split("=");
      if (!(name && name in STRONG)) throw new Error(`No such Strong value: ${name}`);
      return [name, Number(value)];
    }),
  ) as Partial<typeof STRONG>;
const against = option("against");
const againstTune = against === undefined ? null : parseTune(against);
// Strong as it is, before --tune: the other team starts from this when --against is given.
const DEFAULTS = { ...STRONG };
for (const pair of (option("tune") ?? "").split(",").filter(Boolean)) {
  const [name, value] = pair.split("=");
  if (!(name && name in STRONG)) throw new Error(`No such Strong value: ${name}`);
  (STRONG as Record<string, number>)[name] = Number(value);
}

interface Tally {
  hands: number;
  /** Strong's points less Standard's, for each deal played both ways. */
  diffs: number[];
  /** Trick and buried points each team made, by level. */
  points: Record<Level, number>;
  bids: Record<Level, { made: number; of: number }>;
  wins: Record<Level, number>;
}

/** Plays one game with `strongTeam` at Strong, the other at Standard, into the tally. */
function playGame(players: number, seed: number, strongTeam: 0 | 1, tally: Tally, firstHandOnly: boolean): void {
  const levelOf = (seat: number): Level => (seat % 2 === strongTeam ? "strong" : "standard");
  let state: GameState = newGame(players, { seed });
  let hands = 0;
  while (state.phase !== "gameOver" && hands < MAX_HANDS) {
    const seat = state.phase === "meld" ? (state.melds.findIndex((m) => m === null) as number) : (state.turn as number);
    let action;
    if (againstTune && levelOf(seat) === "standard") {
      // The other team plays Strong with its own settings, for this move only.
      const saved = { ...STRONG };
      Object.assign(STRONG, DEFAULTS, againstTune);
      try {
        action = chooseAction(view(state, seat), "strong");
      } finally {
        Object.assign(STRONG, saved);
      }
    } else action = chooseAction(view(state, seat), levelOf(seat));
    const result = apply(state, seat, action);
    if (!result.ok) throw new Error(`Illegal move: ${result.error}`);
    state = result.state;
    if (state.phase !== "handOver" && state.phase !== "gameOver") continue;
    hands++;
    const hand = state.lastHand;
    if (hand) {
      tally.hands++;
      for (const team of [0, 1] as const) {
        const level = team === strongTeam ? "strong" : "standard";
        tally.points[level] += hand.teams[team].tricks + hand.teams[team].buried;
      }
      const bidLevel = levelOf(hand.bidWinner);
      tally.bids[bidLevel].of++;
      if (hand.teams[hand.bidWinner % 2]?.made) tally.bids[bidLevel].made++;
    }
    if (firstHandOnly) return;
    if (state.phase === "handOver") state = startNextHand(state);
  }
  if (state.winner !== null) tally.wins[state.winner === strongTeam ? "strong" : "standard"]++;
}

const empty = (): Tally => ({
  hands: 0,
  diffs: [],
  points: { standard: 0, strong: 0 },
  bids: { standard: { made: 0, of: 0 }, strong: { made: 0, of: 0 } },
  wins: { standard: 0, strong: 0 },
});

for (const players of counts) {
  // Single hands, for trick points with the same deal and bidding (Strong bids as Standard does),
  // and whole games, for wins.
  const hand = empty();
  const game = empty();
  for (let g = 0; g < games; g++) {
    const seed = g * 7919 + players * 13;
    const before = hand.points.strong - hand.points.standard;
    for (const strongTeam of [0, 1] as const) {
      playGame(players, seed, strongTeam, hand, true);
      if (!handsOnly) playGame(players, seed, strongTeam, game, false);
    }
    hand.diffs.push((hand.points.strong - hand.points.standard - before) / 2);
  }
  const per = (n: number) => (n / Math.max(1, hand.hands)).toFixed(2);
  const pct = (b: { made: number; of: number }) => `${Math.round((100 * b.made) / Math.max(1, b.of))}% of ${b.of}`;
  const diff = (hand.points.strong - hand.points.standard) / Math.max(1, hand.hands);
  const mean = hand.diffs.reduce((a, b) => a + b, 0) / Math.max(1, hand.diffs.length);
  const sd = Math.sqrt(hand.diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, hand.diffs.length - 1));
  const margin = (2 * sd) / Math.sqrt(Math.max(1, hand.diffs.length));
  console.log(`${players} players: ${games} deals, each played with Strong on each team`);
  console.log(
    `  trick and buried points a hand: Strong ${per(hand.points.strong)}, Standard ${per(hand.points.standard)} (Strong ${diff >= 0 ? "+" : ""}${diff.toFixed(2)}, ± ${margin.toFixed(2)} for luck)`,
  );
  if (args.includes("--counts")) {
    console.log(`  Strong's rules: ${Object.entries(STRONG_COUNTS).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", ")}`);
    for (const rule of Object.keys(STRONG_COUNTS)) delete STRONG_COUNTS[rule];
  }
  if (handsOnly) continue;
  console.log(`  bids made: Strong ${pct(game.bids.strong)}, Standard ${pct(game.bids.standard)}`);
  const decided = game.wins.strong + game.wins.standard;
  console.log(`  games won: Strong ${game.wins.strong}, Standard ${game.wins.standard} (Strong ${Math.round((100 * game.wins.strong) / Math.max(1, decided))}%)`);
}
