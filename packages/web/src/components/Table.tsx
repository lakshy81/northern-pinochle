import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type Action,
  BURY_SIZE,
  type MeldUnit,
  type PlayerView,
  type Suit,
  type Trick,
  cardId,
  checkMeld,
  combinationName,
  teamOf,
  unitsFor,
} from "@pinochle/engine";
import type { ClientStatus, GameClient, Seat } from "../game/client";
import { bidText, biddingText, cardText, nameOf, teamMembers } from "../game/text";
import { CardFace, SUIT_NAME, SUIT_SYMBOL } from "./CardFace";
import { Hand } from "./Hand";
import { TeamDot } from "./TeamDot";
import { AutoBidPanel, BidPanel, BuryPanel, CallPanel, MeldPanel, TrumpPanel } from "./Panels";
import { GameOver, HandOver, MeldShow, Welcome } from "./Results";
import { RulesDialog } from "./Rules";

/** How long a finished trick stays on the table, if no one leads the next one sooner. */
export const TRICK_CLEAR_DELAY = 5000;

interface Props {
  client: GameClient;
  onPlayAgain: () => void;
  onQuit: () => void;
  /** Milliseconds; TRICK_CLEAR_DELAY unless testing. */
  trickClearDelay?: number;
}

/** The time now, updated a few times a second while `active`, for countdowns. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const secondsLeft = (at: number, now: number) => Math.max(0, Math.ceil((at - now) / 1000));

/** A choice that belongs to one moment of the game, and is forgotten when the game moves on. */
function useMomentState<T>(moment: string, initial: () => T): [T, (value: T) => void] {
  const [state, setState] = useState<{ moment: string; value: T } | null>(null);
  const value = state?.moment === moment ? state.value : initial();
  return [value, (next: T) => setState({ moment, value: next })];
}

export function Table(props: Props) {
  const { client, onPlayAgain, onQuit, trickClearDelay = TRICK_CLEAR_DELAY } = props;
  useState(() => {
    tableOpenedAt = performance.now();
  });
  const [view, setView] = useState(() => client.current());
  const [status, setStatus] = useState<ClientStatus>(() => client.status());
  // A new game starts with a word about where you sit, paused until it is closed.
  const [dialog, setDialog] = useState<null | "welcome" | "rules" | "meld" | "concede">(() => {
    const fresh = client.current();
    if (fresh.handNumber !== 1 || fresh.bids.length > 0 || fresh.phase !== "bidding") return null;
    client.pause();
    return "welcome";
  });
  const [rulesPausedIt, setRulesPausedIt] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const refresh = () => {
      setView(client.current());
      setStatus(client.status());
    };
    refresh();
    return client.subscribe(refresh);
  }, [client]);

  const now = useNow(status.turnEndsAt !== null || status.nextHandAt !== null);
  const { paused, showingTrick, showingBid } = status;
  const seats = client.seats;
  const me = client.mySeat;
  const trump = view.trump;
  // While a bid is shown, it isn't yet the next player's turn on screen.
  const myTurn = view.turn === me && !showingBid;
  const highlighted = showingTrick || showingBid ? null : view.turn;
  const lastBid = view.bids.length > 0 ? bidText(view, view.bids.length - 1, seats, me) : null;
  const isBidWinner = view.bidWinner === me;

  const send = (action: Action) => setError(client.send(action));

  // A finished trick is cleared from the table after a while, so when it's your lead after
  // winning it, the empty table shows it's time to play.
  const lastTrick = `${view.handNumber}-${view.tricks.length}`;
  const [clearedTrick, setClearedTrick] = useState<string | null>(null);
  useEffect(() => {
    if (view.tricks.length === 0) return;
    const timer = setTimeout(() => setClearedTrick(lastTrick), trickClearDelay);
    return () => clearTimeout(timer);
  }, [lastTrick, view.tricks.length, trickClearDelay]);

  // Cards chosen to bury, or to make a combination: forgotten when the game moves on.
  const moment = `${view.handNumber}/${view.phase}`;
  const [chosen, setChosen] = useMomentState<string[]>(moment, () => []);

  // Meld: the cards you may meld with, as the game gives them, and the meld you are building.
  const meldable = view.meldable;
  const declaring = meldable !== null;
  const meldCards = meldable?.cards ?? [];
  const inHand = new Set(view.hand.map(cardId));
  const calledToMe = meldCards.filter((c) => !inHand.has(cardId(c)));
  const away = new Set(view.calls.flatMap((c) => (c.from === me && c.card ? [c.card] : [])));
  const proposal = view.legalActions.find((a) => a.type === "declareMeld");
  const best = proposal?.type === "declareMeld" ? proposal.meld : [];
  const [units, setUnits] = useMomentState<MeldUnit[]>(`${view.handNumber}/meld`, () =>
    client.meldSetting === "proposed" ? best : [],
  );
  const meldCheck =
    trump && meldable
      ? checkMeld(units, trump, meldCards, { own: meldable.own, keepFree: isBidWinner ? BURY_SIZE : 0 })
      : ({ ok: false, error: "" } as const);
  const chosenCards = chosen.flatMap((id) => {
    const card = meldCards.find((c) => cardId(c) === id) ?? view.hand.find((c) => cardId(c) === id);
    return card ? [card] : [];
  });
  const makes = declaring && trump ? unitsFor(chosenCards, trump) : [];

  // What tapping a card does now.
  const playable = new Set(view.legalActions.flatMap((a) => (a.type === "play" ? [a.card] : [])));
  const burying = view.phase === "burying" && myTurn && !status.showingMeld;
  const toggle = (id: string, limit = Infinity) =>
    setChosen(chosen.includes(id) ? chosen.filter((c) => c !== id) : chosen.length < limit ? [...chosen, id] : chosen);
  let tappable = new Set<string>();
  let dimmed = new Set<string>();
  let onTap = (_id: string) => {};
  if (view.phase === "playing" && myTurn && !paused) {
    tappable = playable;
    dimmed = new Set(view.hand.map(cardId).filter((id) => !playable.has(id)));
    onTap = (id) => send({ type: "play", card: id });
  } else if (declaring) {
    tappable = new Set(meldCards.map(cardId));
    dimmed = away;
    onTap = (id) => toggle(id);
  } else if (burying) {
    tappable = new Set(view.buryable);
    dimmed = new Set(view.hand.map(cardId).filter((id) => !view.buryable.includes(id)));
    onTap = (id) => toggle(id, BURY_SIZE);
  }

  const others = Array.from({ length: view.playerCount - 1 }, (_, i) => (me + 1 + i) % view.playerCount);
  const box = (seat: number) => (
    <PlayerBox key={seat} seat={seat} me={me} seats={seats} view={view} status={status} now={now} highlighted={highlighted} />
  );
  const myTeam = teamOf(me);
  // Meld is shown until the tricks start, and then only in the results.
  const meldShown = view.meldPoints !== null && view.phase === "burying";

  return (
    <main className={`table players-${view.playerCount}`}>
      <header className="bar">
        <span>Hand {view.handNumber}</span>
        <span className="scores" title={`Your team: ${teamMembers(seats, myTeam, me)}`}>
          <span className="team-0-text">Us {view.scores[myTeam]}</span> ·{" "}
          <span className="team-1-text">Them {view.scores[1 - myTeam]}</span>
        </span>
        <span className="bar-buttons">
          {meldShown && (
            <button type="button" className="link" onClick={() => setDialog("meld")}>
              Meld
            </button>
          )}
          <button
            type="button"
            className="link"
            onClick={() => {
              setRulesPausedIt(!paused);
              if (!paused) client.pause();
              setDialog("rules");
            }}
          >
            Rules
          </button>
          {client.canPause && (
            <button type="button" className="link" onClick={() => client.pause()} disabled={paused}>
              Pause
            </button>
          )}
          <span className="menu">
            <button
              type="button"
              className="link"
              aria-label="More"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              ⋯
            </button>
            {menuOpen && (
              <>
                <span className="menu-backdrop" onClick={() => setMenuOpen(false)} />
                <span className="menu-items" role="menu">
                  {view.phase !== "gameOver" && (
                    <button
                      type="button"
                      role="menuitem"
                      className="link"
                      onClick={() => {
                        setMenuOpen(false);
                        setDialog("concede");
                      }}
                    >
                      Concede
                    </button>
                  )}
                  <button type="button" role="menuitem" className="link" onClick={onQuit}>
                    Quit
                  </button>
                </span>
              </>
            )}
          </span>
        </span>
      </header>

      {/* Play goes left, which is clockwise: from you to the left side, across the top, to the right. */}
      <section className="opponents" aria-label="Other players">
        {others.map(box)}
      </section>

      <section className="center" aria-label="Table">
        <div className="center-row">
          {trump && (
            <div className={`trump-coin suit-${trump}`} aria-label={`Trump: ${SUIT_NAME[trump]}`}>
              <span className="label">Trump</span>
              <span className="symbol">{SUIT_SYMBOL[trump]}</span>
            </div>
          )}
          <div className="center-main">
            {/* What is happening, centred over the cards and apart from the names under them. */}
            <p className="status" role="status">
              {status.showingMeld
                ? "Everyone is looking at the meld…"
                : showingBid && lastBid
                  ? lastBid
                  : statusText(view, seats, me, showingTrick)}
            </p>
            {view.phase === "bidding" && !showingBid && lastBid && <p className="last-bid">{lastBid}</p>}
            {view.blind && ["trump", "calling", "meld", "burying"].includes(view.phase) ? (
              <div className="blind" aria-label="The blind">
                <span className="hint">Blind</span>
                <div className="blind-cards">
                  {view.blind.map((card) => (
                    <CardFace key={cardId(card)} card={card} className="small" trump={card.suit === trump} />
                  ))}
                </div>
              </div>
            ) : view.phase === "bidding" ? (
              <div className="bid-board" aria-label="The bid">
                {view.currentBid === null ? (
                  <span className="hint">No bids yet</span>
                ) : (
                  <>
                    <span className="hint">Bid</span>
                    <strong>{view.currentBid}</strong>
                    {view.highBidder !== null && (
                      <span>
                        <TeamDot us={teamOf(view.highBidder) === teamOf(me)} />
                        {nameOf(seats, view.highBidder, me)}
                      </span>
                    )}
                  </>
                )}
              </div>
            ) : (
              <TrickArea view={view} seats={seats} me={me} showFinished={clearedTrick !== lastTrick} />
            )}
          </div>
        </div>
        <Calls view={view} seats={seats} me={me} />
      </section>

      <section className="mine" aria-label="You">
        {box(me)}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {myTurn && view.phase === "bidding" && status.autoBid === null && (
          <BidPanel
            key={`bid-${view.bids.length}`}
            view={view}
            onAction={send}
            stoppedAt={status.autoBidEnded}
            onAutoBid={(limit) => setError(client.setAutoBid(limit))}
          />
        )}
        {view.phase === "bidding" && !view.passed[me] && (!myTurn || status.autoBid !== null) && (
          <AutoBidPanel view={view} limit={status.autoBid} onChange={(limit) => setError(client.setAutoBid(limit))} />
        )}
        {myTurn && view.phase === "trump" && <TrumpPanel onChoose={(suit: Suit) => send({ type: "chooseTrump", suit })} />}
        {myTurn && view.phase === "calling" && <CallPanel view={view} onAction={send} />}
        {declaring && trump && (
          <>
            {calledToMe.length > 0 && (
              <div className="called" aria-label="Called cards">
                <span className="hint">Called to you:</span>
                {calledToMe.map((card) => {
                  const id = cardId(card);
                  return (
                    <CardFace
                      key={id}
                      card={card}
                      className={chosen.includes(id) ? "small selected" : "small"}
                      trump={card.suit === trump}
                      onClick={() => toggle(id)}
                    />
                  );
                })}
              </div>
            )}
            <MeldPanel
              units={units}
              trump={trump}
              check={meldCheck}
              chosen={chosenCards}
              makes={makes}
              isBidWinner={isBidWinner}
              onAdd={() => {
                if (makes.length === 0) return;
                setUnits([...units, ...makes]);
                setChosen([]);
              }}
              onRemove={(gone) => setUnits(units.filter((u) => !gone.includes(u)))}
              onReset={client.meldSetting === "proposed" ? () => setUnits(best) : null}
              onDeclare={() => send({ type: "declareMeld", meld: units })}
            />
          </>
        )}
        {burying && trump && (
          <BuryPanel
            chosen={view.hand.filter((c) => chosen.includes(cardId(c)))}
            trump={trump}
            onBury={() => send({ type: "bury", cards: chosen })}
          />
        )}
        <Hand cards={view.hand} trump={trump} tappable={tappable} onTap={onTap} selected={new Set(chosen)} dimmed={dimmed} />
      </section>

      {dialog === "rules" && (
        <RulesDialog
          players={view.playerCount}
          onClose={() => {
            if (rulesPausedIt) client.resume();
            setDialog(null);
          }}
        />
      )}
      {dialog === "meld" && <MeldShow view={view} seats={seats} me={me} again onDone={() => setDialog(null)} />}
      {dialog === "welcome" && (
        <Welcome
          seats={seats}
          me={me}
          onStart={() => {
            setDialog(null);
            client.resume();
          }}
        />
      )}
      {!dialog && status.showingMeld && !status.meldSeen.includes(me) && (
        <MeldShow view={view} seats={seats} me={me} onDone={() => client.meldLooked()} />
      )}
      {dialog === "concede" && (
        <div className="overlay" role="dialog" aria-label="Concede">
          <div className="panel result">
            <h2>Concede the game?</h2>
            <p>Your team loses the game.</p>
            <div className="buttons">
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setDialog(null);
                  send({ type: "concede", concede: true });
                }}
              >
                Concede
              </button>
              <button type="button" onClick={() => setDialog(null)} autoFocus>
                Keep playing
              </button>
            </div>
          </div>
        </div>
      )}
      {!dialog && paused && !status.showingMeld && (
        <div className="overlay" role="dialog" aria-label="Paused">
          <div className="panel result">
            <h2>Paused</h2>
            <p className="hint">The computer players are waiting for you.</p>
            <div className="buttons">
              <button type="button" className="primary" onClick={() => client.resume()} autoFocus>
                Resume
              </button>
            </div>
          </div>
        </div>
      )}
      {!paused && !showingTrick && view.phase === "handOver" && (
        <HandOver
          view={view}
          seats={seats}
          me={me}
          ready={status.ready.includes(me)}
          startsIn={status.nextHandAt === null ? null : secondsLeft(status.nextHandAt, now)}
          onNext={() => client.nextHand()}
        />
      )}
      {!showingTrick && view.phase === "gameOver" && (
        <GameOver view={view} seats={seats} me={me} canPlayAgain={client.canPlayAgain} onPlayAgain={onPlayAgain} onQuit={onQuit} />
      )}
    </main>
  );
}

function PlayerBox(props: {
  seat: number;
  me: number;
  seats: readonly Seat[];
  view: PlayerView;
  status: ClientStatus;
  now: number;
  highlighted: number | null;
}) {
  const { seat, seats, view, status } = props;
  const isTurn = props.highlighted === seat;
  const info = seats[seat];
  const ourTeam = teamOf(seat) === teamOf(props.me);
  const clock = isTurn && status.turnEndsAt !== null && !status.paused ? secondsLeft(status.turnEndsAt, props.now) : null;
  const declaring = view.phase === "meld" && !view.meldDeclared[seat];
  const classes = [
    "player",
    ourTeam ? "us" : "them",
    isTurn || declaring ? "turn" : "",
    (isTurn || declaring) && seat === props.me ? "my-turn" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={classes} aria-current={isTurn ? "true" : undefined} data-seat={seat}>
      <div className="name">
        <span className="seat-number" aria-label={`Seat ${seat + 1}`}>
          {seat + 1}
        </span>
        <TeamDot us={ourTeam} />
        <span className="player-name">{info?.name}</span>
        {info?.computer && (
          <span className="tag" title="Computer player">
            {" "}
            🤖
          </span>
        )}
        {view.dealer === seat && (
          <span className="badge" title="Dealer">
            D
          </span>
        )}
        {clock !== null && (
          <span className={clock <= 10 ? "clock low" : "clock"} aria-label={`${clock} seconds left`}>
            {Math.floor(clock / 60)}:{String(clock % 60).padStart(2, "0")}
          </span>
        )}
      </div>
      {/* A second line only when there is something to say: the team shows in the dot and edge. */}
      {(() => {
        const text = secondLine(view, seat);
        const won = view.bidWinner === seat && view.bid !== null;
        return won || text ? (
          <div className="numbers">
            {won && (
              <span className="badge gold won-bid" title="Won the bid">
                ★ {view.bid}
              </span>
            )}
            {text && <span>{text}</span>}
          </div>
        ) : null;
      })()}
      {status.playedFor.includes(seat) && (
        <div className="played-for">🤖 Played for {seat === props.me ? "you" : "them"}: time ran out</div>
      )}
    </div>
  );
}

/** What a player's box says under the name, if anything: their bidding, meld, or trump buried. */
function secondLine(view: PlayerView, seat: number): string {
  if (view.phase === "bidding" || view.bidWinner === null) return biddingText(view, seat);
  if (view.phase === "meld") return view.meldDeclared[seat] ? "Declared" : "Declaring…";
  if (view.phase === "burying") return view.meldPoints ? `Meld ${view.meldPoints[seat]}` : "";
  // During the tricks, the bid winner's box keeps what they told the table when burying.
  if (seat === view.bidWinner && view.buriedTrump !== null) return `Buried ${view.buriedTrump} trump`;
  return "";
}

/** The calls made this hand, until the tricks start. */
function Calls({ view, seats, me }: { view: PlayerView; seats: readonly Seat[]; me: number }) {
  if (view.bidWinner === null || ["playing", "handOver", "gameOver"].includes(view.phase)) return null;
  const bidder = nameOf(seats, view.bidWinner, me);
  const lines = view.calls.map((call) => {
    const what = `${bidder} called the ${cardText(call.kind)} for ${combinationName(call.combination).toLowerCase()}`;
    return call.from === null ? `${what}: no teammate had it.` : `${what}: ${nameOf(seats, call.from, me)} had it.`;
  });
  if (lines.length === 0) return null;
  return (
    <ul className="events">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** The trick being played or, between tricks, the one just won until it is cleared. */
function TrickArea(props: { view: PlayerView; seats: readonly Seat[]; me: number; showFinished: boolean }) {
  const { view, seats, me, showFinished } = props;
  const playing = view.currentTrick && view.currentTrick.plays.length > 0 ? view.currentTrick : null;
  const trick: Trick | null = playing ?? (showFinished ? (view.tricks.at(-1) ?? null) : null);
  if (!trick || !["playing", "handOver", "gameOver"].includes(view.phase)) return <div className="trick empty" />;
  return (
    <div className="trick">
      {trick.plays.map((play) => (
        <PlayedCard key={cardId(play.card)} seat={play.seat} winner={trick.winner === play.seat}>
          <CardFace card={play.card} trump={play.card.suit === view.trump} raised={trick.winner === play.seat} />
          <figcaption>
            <TeamDot us={teamOf(play.seat) === teamOf(me)} />
            {nameOf(seats, play.seat, me)}
            {trick.winner === play.seat && <strong>{play.seat === me ? " win" : " wins"}</strong>}
          </figcaption>
        </PlayedCard>
      ))}
    </div>
  );
}

/** Cards already on the table when the screen opens don't slide in. */
let tableOpenedAt = 0;

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** A card on the table. When it's played, it slides in from the player's box. */
function PlayedCard(props: { seat: number; winner: boolean; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card || reduceMotion() || performance.now() - tableOpenedAt < 300) return;
    const from = document.querySelector(`.player[data-seat="${props.seat}"]`)?.getBoundingClientRect();
    if (!from) return;
    const to = card.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    card.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(0.6)`, opacity: 0.3 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" },
    );
  }, []);
  return (
    <figure ref={ref} className={props.winner ? "played winner" : "played"}>
      {props.children}
    </figure>
  );
}

function statusText(view: PlayerView, seats: readonly Seat[], me: number, showingTrick: boolean): string {
  const turn = view.turn;
  const name = (seat: number) => nameOf(seats, seat, me);
  const bidder = view.bidWinner === null ? "" : name(view.bidWinner);
  switch (view.phase) {
    case "bidding":
      return turn === me ? "Your turn to bid." : `${name(turn!)} is bidding…`;
    case "trump":
      return turn === me ? `You won the bid at ${view.bid}. Choose trump.` : `${bidder} won the bid at ${view.bid} and is choosing trump…`;
    case "calling":
      return turn === me ? "You may call a card from a teammate." : `${bidder} may call a card from a teammate…`;
    case "meld": {
      const waiting = view.meldDeclared.flatMap((d, seat) => (d || seat === me ? [] : [name(seat)]));
      if (!view.meldDeclared[me]) return "Declare your meld.";
      return waiting.length > 0 ? `Waiting for ${waiting.join(", ")} to declare meld…` : "Laying out the meld…";
    }
    case "burying":
      return turn === me ? "Bury 4 cards." : `${bidder} is burying 4 cards…`;
    case "playing": {
      const trick = view.currentTrick;
      const last = view.tricks.at(-1);
      if (trick && trick.plays.length === 0 && last && showingTrick) {
        const won = last.winner === me ? "You won the trick." : `${name(last.winner!)} won the trick.`;
        return turn === me ? `${won} Your lead.` : won;
      }
      if (turn === me) return trick?.plays.length ? "Your turn: play a card." : "Your lead: play any card.";
      return trick?.plays.length ? `${name(turn!)} is playing…` : `${name(turn!)} is leading…`;
    }
    case "handOver":
    case "gameOver": {
      const last = view.tricks.at(-1);
      if (showingTrick && last) {
        return last.winner === me ? "You won the last trick." : `${name(last.winner!)} won the last trick.`;
      }
      return view.phase === "handOver" ? "The hand is over." : "The game is over.";
    }
  }
}
