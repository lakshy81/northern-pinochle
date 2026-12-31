import { useState } from "react";
import { type GameSetup, Home } from "./components/Home";
import { Table } from "./components/Table";
import { LocalGame } from "./game/local";

/**
 * Options from the address, for testing and replaying a practice game:
 * `?seed=123` deals the same game again, and `?fast` makes computer players move at once and
 * clears finished tricks after a moment.
 */
function practiceOptions() {
  const params = new URLSearchParams(location.search);
  const seed = Number(params.get("seed"));
  return {
    ...(params.has("seed") && Number.isInteger(seed) ? { seed } : {}),
    ...(params.has("fast") ? { moveDelay: 10, trickDelay: 10, bidDelay: 10 } : {}),
  };
}

const fast = () => new URLSearchParams(location.search).has("fast");

type Screen = { kind: "home" } | { kind: "practice"; setup: GameSetup; game: LocalGame; number: number };

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: "home" });

  // Games are stopped here, as they are left, rather than in an effect.
  function leave(next: Screen) {
    if (screen.kind === "practice") screen.game.close();
    setScreen(next);
  }

  function practice(setup: GameSetup) {
    const number = screen.kind === "practice" ? screen.number + 1 : 1;
    leave({ kind: "practice", setup, game: new LocalGame({ ...setup, ...practiceOptions() }), number });
  }

  if (screen.kind === "home") return <Home onPractice={practice} />;
  return (
    <Table
      key={screen.number}
      client={screen.game}
      onPlayAgain={() => practice(screen.setup)}
      onQuit={() => leave({ kind: "home" })}
      {...(fast() ? { trickClearDelay: 300 } : {})}
    />
  );
}
