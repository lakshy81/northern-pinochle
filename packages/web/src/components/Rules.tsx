import { BLIND_SIZE, cardsFor, handSize, lastTrickBonus, lowestBid, winningScore } from "@pinochle/engine";

/** The facts of a game with this many players. */
export function GameFacts({ players }: { players: number }) {
  const facts: [string, string][] = [
    ["Players", `${players}, in 2 teams of ${players / 2}`],
    ["Cards", `${cardsFor(players).length} (${players === 4 ? "no 9s" : "one 9 of each suit"})`],
    ["Dealt", `${handSize(players)} each`],
    ["Blind", `${BLIND_SIZE} cards`],
    ["Lowest bid", String(lowestBid(players))],
    ["Last trick", `${lastTrickBonus(players)} points`],
    ["To win", `${winningScore(players)} points`],
  ];
  return (
    <dl className="facts">
      {facts.map(([name, value]) => (
        <div key={name} className="fact">
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The rules in brief. */
export function RulesList({ players }: { players: number }) {
  const low = lowestBid(players);
  return (
    <ul className="rules-list">
      <li>Teammates sit in alternating seats. Cards rank A, 10, K, Q, J{players > 4 ? ", 9" : ""}, highest first.</li>
      <li>
        Bid the points your team will make. The first bid is {low} to {low + 10}; each raise adds 1 to 10. You can
        raise and pass at once, to tell your teammates about your meld. If everyone passes, the dealer has {low}.
      </li>
      <li>
        The bid winner takes the 4-card blind, names trump, and may call {players === 8 ? "up to two cards" : "a card"}{" "}
        from a teammate to complete a combination.
      </li>
      <li>Everyone declares meld at once. Then the bid winner buries 4 cards outside their meld, saying how many are trump.</li>
      <li>
        Follow suit and beat the trick if you can (once it's trumped, any card of the suit will do). Without the suit,
        trump, beating any trump already played if you can.
      </li>
      <li>
        Each A, 10 and K taken or buried is worth 1 point, and the last trick {lastTrickBonus(players)}. A team's
        meld counts only if it takes a trick.
      </li>
      <li>
        The bid winner's team scores what it made if that reaches the bid, and otherwise loses the bid. The other team
        scores what it made, if it took a trick. First to {winningScore(players)} wins.
      </li>
    </ul>
  );
}

const MELD_TABLE: [string, string][] = [
  ["Run (A 10 K Q J of trump)", "15 · 150 · 300"],
  ["Marriage in trump (K Q)", "4 · 30 · 60 · 90"],
  ["Marriage, other suits", "2"],
  ["Pinochle (Q♠ J♦)", "4 · 30 · 60 · 90"],
  ["Aces around", "10 · 100 · 200"],
  ["Kings around", "8 · 80 · 160"],
  ["Queens around", "6 · 60 · 120"],
  ["Jacks around", "4 · 40 · 80"],
  ["Roundhouse (K Q of each suit)", "25 · 250"],
  ["Trump 9", "1"],
];

/** The meld combinations and their points: single, double, triple, quadruple. */
export function MeldTable() {
  return (
    <table className="meld-table">
      <thead>
        <tr>
          <th>Meld</th>
          <th>Single · double · …</th>
        </tr>
      </thead>
      <tbody>
        {MELD_TABLE.map(([name, points]) => (
          <tr key={name}>
            <td>{name}</td>
            <td>{points}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "How to play" on the start screen. */
export function HowToPlay({ players }: { players: number }) {
  return (
    <details className="panel how-to">
      <summary>How to play with {players} players</summary>
      <GameFacts players={players} />
      <RulesList players={players} />
      <MeldTable />
    </details>
  );
}

/** The Rules button's window during a game. */
export function RulesDialog({ players, onClose }: { players: number; onClose: () => void }) {
  return (
    <div className="overlay" role="dialog" aria-label="Rules" onClick={onClose}>
      <div className="panel result rules" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2 tabIndex={-1} ref={(h) => h?.focus({ preventScroll: true })}>
            This game
          </h2>
          <button type="button" className="close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <GameFacts players={players} />
        <h3>Rules</h3>
        <RulesList players={players} />
        <h3>Meld</h3>
        <MeldTable />
        <button type="button" className="primary" onClick={onClose}>
          Back to the game
        </button>
      </div>
    </div>
  );
}
