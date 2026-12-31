// A practice game, played entirely in the browser: one person against computer players.

import type { Level } from "@pinochle/bots";
import type { Action, PlayerView } from "@pinochle/engine";
import { COMPUTER_NAMES, Table } from "@pinochle/table";
import type { ClientStatus, GameClient, MeldSetting, Seat } from "./client";

export interface LocalGameOptions {
  /** 4, 6 or 8. */
  players: number;
  /** The person's name. They sit in seat 0. */
  name: string;
  meld: MeldSetting;
  /** How well the computer players play. */
  level: Level;
  /** Fixes the deals, to replay a game. */
  seed?: number;
  /** How long a computer player takes to move, in milliseconds. */
  moveDelay?: number;
  /** How long a finished trick is shown before the game goes on, in milliseconds. */
  trickDelay?: number;
  /** How long a bid or pass is shown before the next player's turn, in milliseconds. */
  bidDelay?: number;
}

export class LocalGame implements GameClient {
  readonly seats: Seat[];
  readonly online = false;
  readonly mySeat = 0;
  readonly canPause = true;
  readonly canPlayAgain = true;
  readonly meldSetting: MeldSetting;
  private readonly table: Table;

  constructor(options: LocalGameOptions) {
    this.meldSetting = options.meld;
    this.seats = [
      { name: options.name, computer: false },
      ...COMPUTER_NAMES.slice(0, options.players - 1).map((name) => ({ name, computer: true })),
    ];
    // No time limit for the person: it's their own game.
    this.table = new Table({
      computers: this.seats.map((s) => s.computer),
      level: options.level,
      ...(options.seed === undefined ? {} : { seed: options.seed }),
      ...(options.moveDelay === undefined ? {} : { moveDelay: options.moveDelay }),
      ...(options.trickDelay === undefined ? {} : { trickDelay: options.trickDelay }),
      ...(options.bidDelay === undefined ? {} : { bidDelay: options.bidDelay }),
    });
  }

  current(): PlayerView {
    return this.table.view(this.mySeat);
  }

  status(): ClientStatus {
    return {
      ...this.table.status(),
      autoBid: this.table.autoBid(this.mySeat),
      autoBidEnded: this.table.autoBidEnded(this.mySeat),
    };
  }

  setAutoBid(limit: number | null): string | null {
    return this.table.setAutoBid(this.mySeat, limit);
  }

  meldLooked(): void {
    this.table.meldLooked(this.mySeat);
  }

  subscribe(listener: () => void): () => void {
    return this.table.subscribe(listener);
  }

  send(action: Action): string | null {
    return this.table.move(this.mySeat, action);
  }

  nextHand(): void {
    this.table.nextHand(this.mySeat);
  }

  pause(): void {
    this.table.pause();
  }

  resume(): void {
    this.table.resume();
  }

  /** Stops the game: its computer players stop moving. */
  close(): void {
    this.table.close();
  }
}
