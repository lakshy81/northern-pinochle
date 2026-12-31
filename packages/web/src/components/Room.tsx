import { useState } from "react";
import { teamOf } from "@pinochle/engine";
import type { RoomState } from "@pinochle/protocol";
import { copyText } from "../game/device";
import type { OnlineConnection } from "../game/online";
import { LEVEL_NAMES, LevelChoice, MELD_HINTS, MELD_NAMES, MeldChoice, PlayersChoice } from "./Home";
import { TeamDot } from "./TeamDot";

/**
 * The room before the game: the code to share, the seats in two teams, and for the host the
 * settings, seat swaps and the start.
 */
export function Room({ connection, room, onLeave }: { connection: OnlineConnection; room: RoomState; onLeave: () => void }) {
  const isHost = room.mySeat === room.hostSeat;
  const link = `${location.origin}/?room=${room.code}`;
  const [shared, setShared] = useState<string | null>(null);
  /** The seat the host has picked to move, before picking where. */
  const [moving, setMoving] = useState<number | null>(null);
  const players = room.seats.length;
  const taken = room.seats.filter((s) => s !== null).length;
  const empty = players - taken;
  const myTeam = teamOf(room.mySeat);
  const host = room.seats[room.hostSeat];

  // The phone's share sheet is only offered on secure (https) pages; Copy link works everywhere.
  const canShare = typeof navigator.share === "function";

  async function share() {
    try {
      await navigator.share({ title: "Northern Pinochle", text: `Join my Northern Pinochle game: code ${room.code}`, url: link });
    } catch (error) {
      if ((error as Error).name !== "AbortError") setShared("Sharing didn't work here. Use Copy link instead.");
    }
  }

  async function copy() {
    setShared((await copyText(link)) ? "Link copied. Paste it into a message." : "Couldn't copy: select the link below and copy it.");
  }

  function seatRow(index: number) {
    const seat = room.seats[index] ?? null;
    const name = seat ? seat.name : "Empty";
    return (
      <li key={index} className={seat && !seat.connected ? "gone" : seat ? "" : "empty"}>
        <span className="seat-name">
          <span className="seat-number" aria-label={`Seat ${index + 1}`}>
            {index + 1}
          </span>
          {seat ? name : <span className="hint">Empty: a computer player</span>}
          {seat?.computer && " 🤖"}
          {index === room.mySeat && <span className="badge">you</span>}
          {index === room.hostSeat && (
            <span className="badge gold" title="Created the game">
              host
            </span>
          )}
          {seat && !seat.connected && <span className="badge away-badge">left</span>}
        </span>
        {isHost && (
          <span className="seat-actions">
            {moving === null ? (
              <button type="button" className="link" aria-label={`Move ${seat ? name : `empty seat ${index + 1}`}`} onClick={() => setMoving(index)}>
                Move
              </button>
            ) : moving === index ? (
              <button type="button" className="link" onClick={() => setMoving(null)}>
                Cancel
              </button>
            ) : (
              <button
                type="button"
                className="link"
                aria-label={`Swap with seat ${index + 1}`}
                onClick={() => {
                  connection.send({ t: "swap", a: moving, b: index });
                  setMoving(null);
                }}
              >
                Here
              </button>
            )}
            {seat && index !== room.hostSeat && (seat.computer || !seat.connected) && moving === null && (
              <button
                type="button"
                className="close"
                aria-label={`Remove ${name}`}
                onClick={() => connection.send({ t: "removeSeat", seat: index })}
              >
                ×
              </button>
            )}
          </span>
        )}
      </li>
    );
  }

  const team = (t: 0 | 1) => (
    <div className="room-team" key={t}>
      <h3>
        <TeamDot us={t === myTeam} />
        {t === myTeam ? "Your team" : "Their team"}
      </h3>
      <ul className="seats">{room.seats.flatMap((_, index) => (teamOf(index) === t ? [seatRow(index)] : []))}</ul>
    </div>
  );

  return (
    <main className="home lobby">
      <h1>Northern Pinochle</h1>
      <section className="panel code-panel" aria-label="Game code">
        <p className="hint">Game code</p>
        <p className="code" aria-label={`Game code ${room.code.split("").join(" ")}`}>
          {room.code}
        </p>
        <div className="buttons">
          <button type="button" className="secondary" onClick={copy}>
            Copy link
          </button>
          {canShare && (
            <button type="button" className="secondary" onClick={share}>
              Share…
            </button>
          )}
        </div>
        {shared && (
          <p className="hint" role="status">
            {shared}
          </p>
        )}
        <p className="link-text">{link}</p>
      </section>

      <section className="panel" aria-labelledby="teams">
        <h2 id="teams">Teams</h2>
        {isHost && (
          <PlayersChoice
            value={players}
            hint={`${players / 2} to a team. ${taken} ${taken === 1 ? "seat is" : "seats are"} taken.`}
            onChange={(n) => connection.send({ t: "setPlayers", players: n })}
          />
        )}
        <div className="room-teams">{([myTeam, 1 - myTeam] as (0 | 1)[]).map(team)}</div>
        <p className="hint">
          {moving !== null
            ? `Tap Here on the seat to swap seat ${moving + 1} with.`
            : "Teammates sit in every other seat. Play goes in seat order: 1, 2, 3 and so on."}
        </p>
        {isHost && (
          <div className="buttons">
            <button type="button" className="secondary" disabled={empty === 0} onClick={() => connection.send({ t: "addComputer" })}>
              Add computer player
            </button>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="settings">
        <h2 id="settings">Settings</h2>
        {isHost ? (
          <>
            <MeldChoice value={room.meld} onChange={(meld) => connection.send({ t: "setMeld", meld })} />
            <LevelChoice value={room.level} onChange={(level) => connection.send({ t: "setLevel", level })} />
          </>
        ) : (
          <>
            <p className="hint">
              Meld: {MELD_NAMES[room.meld]}. {MELD_HINTS[room.meld]}
            </p>
            <p className="hint">Computer players: {LEVEL_NAMES[room.level]}.</p>
          </>
        )}
        {isHost ? (
          <div className="buttons">
            <button type="button" className="primary" onClick={() => connection.send({ t: "start" })}>
              Start game
            </button>
          </div>
        ) : (
          <p className="hint">Waiting for {host?.name ?? "the host"} to start the game.</p>
        )}
        {isHost && empty > 0 && (
          <p className="hint">
            {empty === 1 ? "The empty seat gets a computer player" : `The ${empty} empty seats get computer players`} when the game
            starts.
          </p>
        )}
      </section>

      <div className="buttons">
        <button type="button" onClick={onLeave}>
          Leave
        </button>
      </div>
    </main>
  );
}
