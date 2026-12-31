import { type FormEvent, useState } from "react";
import { LEVELS, type Level } from "@pinochle/bots";
import { PLAYER_COUNTS } from "@pinochle/engine";
import type { MeldSetting } from "../game/client";
import { HowToPlay } from "./Rules";

const NAME_KEY = "pinochle.name";
const PLAYERS_KEY = "pinochle.players";
const MELD_KEY = "pinochle.meld";
const LEVEL_KEY = "pinochle.level";
export const NAME_MAX_LENGTH = 20;

export interface GameSetup {
  name: string;
  players: number;
  meld: MeldSetting;
  /** How well the computer players play. */
  level: Level;
}

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing can refuse storage; the game works without it.
  }
}

const MELD_HINTS: Record<MeldSetting, string> = {
  proposed: "The game proposes your best meld; you can change it before declaring.",
  byHand: "You find your meld yourself, as at a real table.",
};

const LEVEL_NAMES: Record<Level, string> = { standard: "Standard", strong: "Strong" };
const LEVEL_HINTS: Record<Level, string> = {
  standard: "The computer players play by rules of thumb.",
  strong: "The computer players count cards and play the tricks more cleverly.",
};

export function Home({ onPractice }: { onPractice: (setup: GameSetup) => void }) {
  const [name, setName] = useState(() => remembered(NAME_KEY) ?? "");
  const [players, setPlayers] = useState(() => {
    const saved = Number(remembered(PLAYERS_KEY));
    return (PLAYER_COUNTS as readonly number[]).includes(saved) ? saved : 4;
  });
  const [meld, setMeld] = useState<MeldSetting>(() => (remembered(MELD_KEY) === "byHand" ? "byHand" : "proposed"));
  const [level, setLevel] = useState<Level>(() => (remembered(LEVEL_KEY) === "strong" ? "strong" : "standard"));
  const trimmed = name.trim();

  function start(event: FormEvent) {
    event.preventDefault();
    if (!trimmed) return;
    remember(NAME_KEY, trimmed);
    remember(PLAYERS_KEY, String(players));
    remember(MELD_KEY, meld);
    remember(LEVEL_KEY, level);
    onPractice({ name: trimmed, players, meld, level });
  }

  return (
    <main className="home">
      <h1>Northern Pinochle</h1>
      <p className="tagline">A team trick-taking game. Bid, meld, then take the tricks.</p>
      <form className="panel" onSubmit={start}>
        <label className="field">
          Your name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={NAME_MAX_LENGTH}
            autoComplete="nickname"
            placeholder="Name"
          />
        </label>
        <h2>Practice</h2>
        <fieldset>
          <legend>Players</legend>
          <div className="choices">
            {PLAYER_COUNTS.map((count) => (
              <button
                key={count}
                type="button"
                className={count === players ? "choice selected" : "choice"}
                aria-pressed={count === players}
                onClick={() => setPlayers(count)}
              >
                {count}
              </button>
            ))}
          </div>
          <p className="hint">
            You and {players - 1} computer players, on this device: {players / 2} to a team.
          </p>
        </fieldset>
        <fieldset>
          <legend>Meld</legend>
          <div className="choices">
            {(["proposed", "byHand"] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={option === meld ? "choice level selected" : "choice level"}
                aria-pressed={option === meld}
                onClick={() => setMeld(option)}
              >
                {option === "proposed" ? "Proposed" : "By hand"}
              </button>
            ))}
          </div>
          <p className="hint">{MELD_HINTS[meld]}</p>
        </fieldset>
        <fieldset>
          <legend>Computer players</legend>
          <div className="choices">
            {LEVELS.map((option) => (
              <button
                key={option}
                type="button"
                className={option === level ? "choice level selected" : "choice level"}
                aria-pressed={option === level}
                onClick={() => setLevel(option)}
              >
                {LEVEL_NAMES[option]}
              </button>
            ))}
          </div>
          <p className="hint">{LEVEL_HINTS[level]}</p>
        </fieldset>
        <button type="submit" className="primary wide" disabled={!trimmed}>
          Start practice
        </button>
      </form>
      <HowToPlay players={players} />
      <Credits />
    </main>
  );
}

/** Who made the game. Each name is kept on one line. */
export function Credits() {
  return (
    <footer className="credits">
      <p>
        Pinochle is a popular card game. Northern Pinochle is Pinochle as the <span className="person">Jarecki</span>{" "}
        family plays it.
      </p>
      <p>
        Web version built by <span className="person">Lakshmi N. Bairavasundaram</span> and{" "}
        <span className="person">Jessica L. Jarecki</span>.
      </p>
    </footer>
  );
}
