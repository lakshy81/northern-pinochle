import { useState } from "react";
import {
  type Action,
  type Card,
  type MeldCheck,
  type MeldUnit,
  type PlayerView,
  SUITS,
  type Suit,
  combinationName,
  lowestBid,
  scoreMeld,
} from "@pinochle/engine";
import { SUIT_NAME, SUIT_SYMBOL } from "./CardFace";
import { cardText, meldGroups, sortedCards } from "../game/text";

/** The bids you may make: an amount, as a plain bid or a raise and pass, or a pass. */
export function BidPanel(props: {
  view: PlayerView;
  onAction: (action: Action) => void;
  /** The limit at which bidding for you stopped, if it did. */
  stoppedAt: number | null;
  onAutoBid: (limit: number) => void;
}) {
  const { view, onAction } = props;
  const amounts = view.legalActions.flatMap((a) => (a.type === "bid" && !a.pass ? [a.bid] : []));
  const [amount, setAmount] = useState<number | null>(null);
  const chosen = amount !== null && amounts.includes(amount) ? amount : null;
  return (
    <div className="panel actions bidding" role="group" aria-label="Your bid">
      {props.stoppedAt !== null && (
        <p className="notice-line">
          Bidding for you stopped at your limit of {props.stoppedAt}
          {view.highBidder !== null && view.currentBid !== null && view.currentBid <= props.stoppedAt ? ": your team has the bid" : ""}.
        </p>
      )}
      <p className="panel-title">
        {view.currentBid === null ? "No bids yet." : `The bid is ${view.currentBid}.`} Choose your bid:
      </p>
      <div className="amounts">
        {amounts.map((bid) => (
          <button
            key={bid}
            type="button"
            className={bid === chosen ? "choice selected" : "choice"}
            aria-pressed={bid === chosen}
            onClick={() => setAmount(bid)}
          >
            {bid}
          </button>
        ))}
      </div>
      <div className="buttons">
        <button
          type="button"
          className="primary"
          disabled={chosen === null}
          onClick={() => chosen !== null && onAction({ type: "bid", bid: chosen, pass: false })}
        >
          {chosen === null ? "Bid" : `Bid ${chosen}`}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={chosen === null}
          onClick={() => chosen !== null && onAction({ type: "bid", bid: chosen, pass: true })}
        >
          {chosen === null ? "Raise and pass" : `Raise to ${chosen} and pass`}
        </button>
        <button type="button" onClick={() => onAction({ type: "pass" })}>
          Pass
        </button>
      </div>
      <AutoBidChoice view={view} onSet={props.onAutoBid} />
    </div>
  );
}

/** "Bid for me up to N": a limit, and the button that starts it. */
function AutoBidChoice({ view, onSet }: { view: PlayerView; onSet: (limit: number) => void }) {
  const least = (view.currentBid ?? lowestBid(view.playerCount) - 1) + 1;
  const [limit, setLimit] = useState(() => least + 10);
  const valid = Number.isInteger(limit) && limit >= least;
  return (
    <form
      className="auto-bid"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSet(limit);
      }}
    >
      <label>
        Bid for me up to{" "}
        <input
          type="number"
          inputMode="numeric"
          min={least}
          step={1}
          value={Number.isNaN(limit) ? "" : limit}
          onChange={(e) => setLimit(e.target.valueAsNumber)}
          aria-label="Highest bid to make for me"
        />
      </label>
      <button type="submit" className="secondary" disabled={!valid}>
        Bid for me
      </button>
    </form>
  );
}

/**
 * While you are in the bidding but it isn't your turn (or bids are being made for you): set the
 * highest bid to make for you, or stop it.
 */
export function AutoBidPanel(props: { view: PlayerView; limit: number | null; onChange: (limit: number | null) => void }) {
  return (
    <div className="panel auto-bid-panel" role="group" aria-label="Bidding for you">
      {props.limit === null ? (
        <AutoBidChoice view={props.view} onSet={props.onChange} />
      ) : (
        <div className="auto-bid">
          <span>Bidding for you up to {props.limit}.</span>
          <button type="button" onClick={() => props.onChange(null)}>
            Stop
          </button>
        </div>
      )}
    </div>
  );
}

export function TrumpPanel({ onChoose }: { onChoose: (suit: Suit) => void }) {
  return (
    <div className="panel actions" role="group" aria-label="Choose trump">
      <p className="panel-title">Choose trump:</p>
      <div className="amounts">
        {SUITS.map((suit) => (
          <button
            key={suit}
            type="button"
            className={`choice suit suit-${suit}`}
            onClick={() => onChoose(suit)}
            aria-label={SUIT_NAME[suit]}
          >
            {SUIT_SYMBOL[suit]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The cards you may call from a teammate, each for the combination it would complete. */
export function CallPanel({ view, onAction }: { view: PlayerView; onAction: (action: Action) => void }) {
  const calls = view.legalActions.filter((a): a is Extract<Action, { type: "call" }> => a.type === "call");
  const second = view.calls.length > 0;
  return (
    <div className="panel actions calling" role="group" aria-label="Call a card">
      <p className="panel-title">
        {calls.length === 0
          ? "No card would complete a combination for you."
          : second
            ? "Call a second card from a teammate?"
            : "Call a card from a teammate, to complete a combination?"}
      </p>
      <ul className="call-list">
        {calls.map((call) => (
          <li key={`${call.kind}/${JSON.stringify(call.combination)}`}>
            <button type="button" className="secondary" onClick={() => onAction(call)}>
              Call the <strong>{cardText(call.kind)}</strong> for {combinationName(call.combination).toLowerCase()}
            </button>
          </li>
        ))}
      </ul>
      <div className="buttons">
        <button type="button" onClick={() => onAction({ type: "noCall" })}>
          {calls.length === 0 ? "Go on" : "Call nothing"}
        </button>
      </div>
    </div>
  );
}

interface MeldPanelProps {
  units: MeldUnit[];
  trump: Suit;
  check: MeldCheck;
  /** The cards chosen to make a new combination. */
  chosen: Card[];
  /** The units they make: several for a double or triple combination. Empty if none. */
  makes: MeldUnit[];
  onAdd: () => void;
  /** Takes these units out of the meld: all those of one combination. */
  onRemove: (units: MeldUnit[]) => void;
  onReset: (() => void) | null;
  onDeclare: () => void;
  isBidWinner: boolean;
}

/** The name of a combination made several times over, like "Triple marriage of hearts". */
function groupName(units: MeldUnit[]): string {
  const first = units[0]!;
  return combinationName({
    kind: first.kind,
    level: units.length,
    ...(first.suit ? { suit: first.suit } : {}),
    ...(first.rank ? { rank: first.rank } : {}),
  });
}

/** Your meld, to change before declaring it. */
export function MeldPanel(props: MeldPanelProps) {
  const { units, trump, check } = props;
  const score = scoreMeld(units, trump);
  return (
    <div className="panel actions meld-panel" role="group" aria-label="Your meld">
      <p className="panel-title">Your meld: {score.points} points</p>
      {units.length === 0 ? (
        <p className="hint">No combinations yet.</p>
      ) : (
        <ul className="meld-list">
          {meldGroups(units, trump).map((group, i) => {
            const name = combinationName(group.combination);
            return (
              <li key={`${name}-${i}`}>
                <span className="meld-name">{name}</span>
                <span className="meld-cards">{sortedCards(group.units.flatMap((u) => u.cards)).map(cardText).join(" ")}</span>
                <span className="meld-points">{group.points}</span>
                <button
                  type="button"
                  className="link remove"
                  onClick={() => props.onRemove(group.units)}
                  aria-label={`Take out ${name}`}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="hint add-hint">
        {props.chosen.length === 0
          ? "To add a combination, tap its cards (all of them for a double or triple one)."
          : props.makes.length > 0
            ? `${props.chosen.map(cardText).join(" ")} make ${groupName(props.makes).toLowerCase()}.`
            : `${props.chosen.map(cardText).join(" ")}: not a combination yet.`}
      </p>
      {!check.ok && units.length > 0 && <p className="error">{check.error}</p>}
      {props.isBidWinner && <p className="hint">Leave at least 4 of your cards out, besides any held for a call, to bury.</p>}
      <div className="buttons">
        <button type="button" className="primary" disabled={!check.ok} onClick={props.onDeclare}>
          Declare {check.ok ? check.points : score.points}
        </button>
        <button type="button" className="secondary" disabled={props.makes.length === 0} onClick={props.onAdd}>
          Add
        </button>
        {props.onReset && (
          <button type="button" onClick={props.onReset}>
            Best meld
          </button>
        )}
      </div>
    </div>
  );
}

export function BuryPanel(props: { chosen: Card[]; trump: Suit; onBury: () => void }) {
  const trumps = props.chosen.filter((c) => c.suit === props.trump).length;
  return (
    <div className="panel actions" role="group" aria-label="Bury">
      <p className="panel-title">Tap 4 cards outside your meld and calls to bury ({props.chosen.length} of 4).</p>
      {props.chosen.length > 0 && (
        <p className="hint">
          {props.chosen.map(cardText).join(" ")}: the table will hear you buried {trumps} trump.
        </p>
      )}
      <div className="buttons">
        <button type="button" className="primary" disabled={props.chosen.length !== 4} onClick={props.onBury}>
          Bury
        </button>
      </div>
    </div>
  );
}
