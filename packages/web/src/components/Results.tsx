import { type PlayerView, type Suit, type Team, teamOf } from "@pinochle/engine";
import type { Seat } from "../game/client";
import { nameOf, seatName, sortedCards, teamMembers, teamName } from "../game/text";
import { CardFace } from "./CardFace";
import { TeamDot } from "./TeamDot";

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Each team's meld, buried cards, tricks and points this hand, and the scores. */
function ResultTable({ view, seats, me }: { view: PlayerView; seats: readonly Seat[]; me: number }) {
  const hand = view.lastHand;
  if (!hand) return null;
  const order: Team[] = [teamOf(me), (1 - teamOf(me)) as Team];
  return (
    <table>
      <thead>
        <tr>
          <th>Team</th>
          <th>Meld</th>
          <th>Buried</th>
          <th>Tricks</th>
          <th>Points</th>
          <th>Score</th>
        </tr>
      </thead>
      <tbody>
        {order.map((team) => {
          const row = hand.teams[team];
          return (
            <tr key={team} className={view.winner === team ? "winner" : ""}>
              <td title={teamMembers(seats, team, me)}>{teamName(team, me)}</td>
              <td>{row.meld}</td>
              <td>{row.buried}</td>
              <td>{row.tricks}</td>
              <td className={row.points > 0 ? "plus" : row.points < 0 ? "minus" : ""}>{signed(row.points)}</td>
              <td>{view.scores[team]}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** What happened to the bid, in a sentence. */
function bidLine(view: PlayerView, seats: readonly Seat[], me: number): string {
  const hand = view.lastHand;
  if (!hand) return "";
  const team = teamOf(hand.bidWinner);
  const row = hand.teams[team];
  const who = nameOf(seats, hand.bidWinner, me);
  const result = row.made
    ? `made it with ${row.total}`
    : !row.tookTrick
      ? "went set: no tricks"
      : `went set with ${row.total}`;
  const other = hand.teams[1 - team];
  const note = other && !other.tookTrick ? ` ${teamName((1 - team) as Team, me)} took no tricks, so scores nothing.` : "";
  return `${who} bid ${hand.bid} and ${result}.${note}`;
}

export function HandOver(props: {
  view: PlayerView;
  seats: readonly Seat[];
  me: number;
  ready: boolean;
  startsIn: number | null;
  onNext: () => void;
}) {
  const buried = props.view.lastHand?.buried ?? [];
  return (
    <div className="overlay" role="dialog" aria-label="End of hand">
      <div className="panel result">
        <h2>End of hand {props.view.handNumber}</h2>
        <p>{bidLine(props.view, props.seats, props.me)}</p>
        <ResultTable view={props.view} seats={props.seats} me={props.me} />
        {buried.length > 0 && (
          <div className="buried">
            <span className="hint">Buried:</span>
            {buried.map((card) => (
              <CardFace key={`${card.rank}-${card.suit}-${card.copy}`} card={card} className="small" trump={card.suit === props.view.lastHand?.trump} />
            ))}
          </div>
        )}
        {props.ready ? (
          <p className="hint">Waiting for the others…</p>
        ) : (
          <button type="button" className="primary" onClick={props.onNext} autoFocus>
            Next hand
          </button>
        )}
        {props.startsIn !== null && <p className="hint">The next hand starts in {props.startsIn} s.</p>}
      </div>
    </div>
  );
}

export function GameOver(props: {
  view: PlayerView;
  seats: readonly Seat[];
  me: number;
  canPlayAgain: boolean;
  onPlayAgain: () => void;
  onQuit: () => void;
}) {
  const { view, seats, me } = props;
  const won = view.winner === teamOf(me);
  const conceded = view.conceded !== null;
  return (
    <div className="overlay" role="dialog" aria-label="Game over">
      <div className="panel result">
        <h2>{won ? "Your team wins! 🎉" : "Their team wins"}</h2>
        {conceded && <p>{view.conceded === teamOf(me) ? "Your team conceded." : "Their team conceded."}</p>}
        {!conceded && <p>{bidLine(view, seats, me)}</p>}
        {view.lastHand && !conceded ? (
          <ResultTable view={view} seats={seats} me={me} />
        ) : (
          <p>
            Your team {view.scores[teamOf(me)]}, their team {view.scores[1 - teamOf(me)]}.
          </p>
        )}
        <div className="buttons">
          {props.canPlayAgain && (
            <button type="button" className="primary" onClick={props.onPlayAgain} autoFocus>
              Play again
            </button>
          )}
          <button type="button" onClick={props.onQuit}>
            Back to start
          </button>
        </div>
      </div>
    </div>
  );
}

/** At the start of a game: where you sit, and the teams. The game waits until it is closed. */
export function Welcome(props: { seats: readonly Seat[]; me: number; onStart: () => void }) {
  const { seats, me } = props;
  return (
    <div className="overlay" role="dialog" aria-label="Your seat">
      <div className="panel result welcome">
        <h2>You're in seat {me + 1}</h2>
        <div className="welcome-teams">
          {([teamOf(me), 1 - teamOf(me)] as Team[]).map((team) => (
            <p key={team} className="welcome-team">
              <TeamDot us={team === teamOf(me)} />
              <strong>{teamName(team, me)}:</strong>{" "}
              {seats
                .flatMap((_, seat) => (teamOf(seat) === team ? [seatName(seats, seat, me)] : []))
                .join(", ")}
            </p>
          ))}
        </div>
        <p className="hint">Teammates sit in every other seat. Play goes in seat order: 1, 2, 3 and so on.</p>
        <button type="button" className="primary" onClick={props.onStart} autoFocus>
          Start
        </button>
      </div>
    </div>
  );
}

/** What the bid winner's team needs from the tricks, after its meld. */
function neededText(bid: number, meld: number, ours: boolean): string {
  const needs = ours ? "your team needs" : "they need";
  if (meld >= bid) return `The meld covers the bid of ${bid}: ${needs} only to take a trick.`;
  return `${ours ? "Your team needs" : "They need"} ${bid - meld} points in tricks to make the bid of ${bid}.`;
}

/** Everyone's meld cards, once all have declared, by team. The game waits until it is closed. */
export function MeldShow(props: {
  view: PlayerView;
  seats: readonly Seat[];
  me: number;
  onDone: () => void;
  /** Opened again from the Meld button, rather than shown as the meld is laid out. */
  again?: boolean;
}) {
  const { view, seats, me } = props;
  const trump = view.trump as Suit;
  const teamMeld = (team: Team) => seats.reduce((sum, _, s) => sum + (teamOf(s) === team ? (view.meldPoints?.[s] ?? 0) : 0), 0);
  return (
    <div className="overlay" role="dialog" aria-label="Everyone's meld" onClick={props.again ? props.onDone : undefined}>
      <div className="panel result meld-show" onClick={(e) => e.stopPropagation()}>
        <h2>Meld</h2>
        {([teamOf(me), 1 - teamOf(me)] as Team[]).map((team) => (
          <section key={team}>
            <h3>
              <TeamDot us={team === teamOf(me)} />
              {teamName(team, me)}: {teamMeld(team)}
            </h3>
            {view.bidWinner !== null && view.bid !== null && teamOf(view.bidWinner) === team && (
              <p className="needed">{neededText(view.bid, teamMeld(team), team === teamOf(me))}</p>
            )}
            {seats.map((_, seat) => {
              if (teamOf(seat) !== team) return null;
              // Each card once (a card can be in a run and a roundhouse), by suit, highest first.
              // The bid winner's row also has the cards held for their calls, answered or not.
              const kept = seat === view.bidWinner ? view.callKept : [];
              const cards = sortedCards([...new Set([...(view.melds[seat] ?? []).flatMap((u) => u.cards), ...kept])]);
              const suits = [...new Set(cards.map((c) => c.suit))];
              return (
                <div key={seat} className="meld-seat">
                  <p>
                    <strong>{seatName(seats, seat, me)}</strong> {view.meldPoints?.[seat] ?? 0}
                  </p>
                  {cards.length > 0 && (
                    <div className="meld-cards-row">
                      {suits.map((suit) => (
                        <div key={suit} className="meld-suit">
                          {cards
                            .filter((c) => c.suit === suit)
                            .map((card) => (
                              <CardFace key={`${card.rank}-${card.suit}-${card.copy}`} card={card} className="small" trump={card.suit === trump} />
                            ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        ))}
        <button type="button" className="primary" onClick={props.onDone} autoFocus>
          {props.again ? "Back to the game" : "On to the tricks"}
        </button>
      </div>
    </div>
  );
}
