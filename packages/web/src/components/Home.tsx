import { type FormEvent, useState } from "react";
import { LEVELS, type Level } from "@pinochle/bots";
import { PLAYER_COUNTS } from "@pinochle/engine";
import { CODE_LENGTH, MELD_SETTINGS, NAME_MAX_LENGTH, cleanCode } from "@pinochle/protocol";
import type { MeldSetting } from "../game/client";
import { useInstallOption } from "../game/device";
import { HowToPlay } from "./Rules";

const NAME_KEY = "pinochle.name";
const PLAYERS_KEY = "pinochle.players";
const MELD_KEY = "pinochle.meld";
const LEVEL_KEY = "pinochle.level";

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

export const MELD_NAMES: Record<MeldSetting, string> = { proposed: "Proposed", byHand: "By hand" };
export const MELD_HINTS: Record<MeldSetting, string> = {
  proposed: "The game proposes each player's best meld; they can change it before declaring.",
  byHand: "Players find their meld themselves, as at a real table.",
};

export const LEVEL_NAMES: Record<Level, string> = { standard: "Standard", strong: "Strong" };
const LEVEL_HINTS: Record<Level, string> = {
  standard: "The computer players play by rules of thumb.",
  strong: "The computer players count cards and play the tricks more cleverly.",
};

/** A row of buttons for choosing one option, with a hint about the chosen one. */
function Choice<T extends string | number>(props: {
  legend: string;
  options: readonly T[];
  value: T;
  names?: Record<T, string>;
  hint?: string;
  wide?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend>{props.legend}</legend>
      <div className="choices">
        {props.options.map((option) => (
          <button
            key={option}
            type="button"
            className={["choice", props.wide ? "level" : "", option === props.value ? "selected" : ""].filter(Boolean).join(" ")}
            aria-pressed={option === props.value}
            onClick={() => props.onChange(option)}
          >
            {props.names ? props.names[option] : option}
          </button>
        ))}
      </div>
      {props.hint && <p className="hint">{props.hint}</p>}
    </fieldset>
  );
}

export function PlayersChoice(props: { value: number; hint: string; onChange: (players: number) => void }) {
  return <Choice legend="Players" options={PLAYER_COUNTS} value={props.value} hint={props.hint} onChange={props.onChange} />;
}

export function MeldChoice(props: { value: MeldSetting; onChange: (meld: MeldSetting) => void }) {
  return (
    <Choice legend="Meld" options={MELD_SETTINGS} names={MELD_NAMES} value={props.value} hint={MELD_HINTS[props.value]} wide onChange={props.onChange} />
  );
}

export function LevelChoice(props: { value: Level; onChange: (level: Level) => void }) {
  return (
    <Choice
      legend="Computer players"
      options={LEVELS}
      names={LEVEL_NAMES}
      value={props.value}
      hint={LEVEL_HINTS[props.value]}
      wide
      onChange={props.onChange}
    />
  );
}

interface HomeProps {
  /** A room code from a shared link: the screen offers to join that game. */
  initialCode?: string;
  /** Why the last online game ended, if it did on its own. */
  error?: string | null;
  onPractice: (setup: GameSetup) => void;
  onCreate: (name: string) => void;
  onJoin: (name: string, code: string) => void;
}

export function Home({ initialCode = "", error = null, onPractice, onCreate, onJoin }: HomeProps) {
  const [name, setName] = useState(() => remembered(NAME_KEY) ?? "");
  const [code, setCode] = useState(initialCode);
  const [players, setPlayers] = useState(() => {
    const saved = Number(remembered(PLAYERS_KEY));
    return (PLAYER_COUNTS as readonly number[]).includes(saved) ? saved : 4;
  });
  const [meld, setMeld] = useState<MeldSetting>(() => (remembered(MELD_KEY) === "byHand" ? "byHand" : "proposed"));
  const [level, setLevel] = useState<Level>(() => (remembered(LEVEL_KEY) === "strong" ? "strong" : "standard"));
  const trimmed = name.trim();
  const validCode = cleanCode(code);

  /** Runs `then` with the name, once it's remembered for next time. */
  function withName(then: (name: string) => void) {
    return (event?: FormEvent) => {
      event?.preventDefault();
      if (!trimmed) return;
      remember(NAME_KEY, trimmed);
      then(trimmed);
    };
  }

  return (
    <main className="home">
      <h1>Northern Pinochle</h1>
      <p className="tagline">A team trick-taking game. Bid, meld, then take the tricks.</p>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="panel">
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
      </div>

      <section className="panel" aria-labelledby="friends">
        <h2 id="friends">Play with family and friends</h2>
        {!initialCode && (
          <button type="button" className="primary wide" disabled={!trimmed} onClick={() => withName(onCreate)()}>
            Create a game
          </button>
        )}
        <form className="join" onSubmit={withName((n) => validCode && onJoin(n, validCode))}>
          <label className="field">
            {initialCode ? "Game code" : "Or join with a code"}
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={CODE_LENGTH + 2}
              autoCapitalize="characters"
              autoComplete="off"
              placeholder="ABCD"
              className="code-input"
            />
          </label>
          <button type="submit" className={initialCode ? "primary" : "secondary"} disabled={!trimmed || !validCode}>
            Join game
          </button>
        </form>
      </section>

      <form
        className="panel"
        aria-labelledby="practice"
        onSubmit={withName((n) => {
          remember(PLAYERS_KEY, String(players));
          remember(MELD_KEY, meld);
          remember(LEVEL_KEY, level);
          onPractice({ name: n, players, meld, level });
        })}
      >
        <h2 id="practice">Practice</h2>
        <PlayersChoice
          value={players}
          hint={`You and ${players - 1} computer players, on this device: ${players / 2} to a team.`}
          onChange={setPlayers}
        />
        <MeldChoice value={meld} onChange={setMeld} />
        <LevelChoice value={level} onChange={setLevel} />
        <button type="submit" className={initialCode ? "secondary wide" : "primary wide"} disabled={!trimmed}>
          Start practice
        </button>
      </form>
      <HowToPlay players={players} />
      <InstallHint />
      <Credits />
    </main>
  );
}

/** How to put the game on the home screen, on devices that can and where it isn't already. */
function InstallHint() {
  const option = useInstallOption();
  if (!option) return null;
  return (
    <section className="install" aria-label="Install">
      {option.kind === "button" ? (
        <>
          <p>Put Northern Pinochle on your home screen, to open it like an app.</p>
          <button type="button" className="secondary" onClick={option.install}>
            Install Northern Pinochle
          </button>
        </>
      ) : (
        <p>
          To open Northern Pinochle like an app: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
        </p>
      )}
    </section>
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
