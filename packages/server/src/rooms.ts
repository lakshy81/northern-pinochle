/// <reference types="node" />
// Rooms: where people gather before a game, choose the teams, and play.
//
// A room has 4, 6 or 8 seats, chosen by the host. Seats alternate between the two teams (seats 1,
// 3, 5, 7 against 2, 4, 6, 8), so the host swaps seats to choose who plays with whom. A seat is
// a person, a computer player, or empty; empty seats get computer players when the game starts.

import { randomBytes, randomInt } from "node:crypto";
import { type Level } from "@pinochle/bots";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  type ClientMessage,
  type GameSnapshot,
  type MeldSetting,
  type RoomState,
  type ServerMessage,
} from "@pinochle/protocol";
import { COMPUTER_NAMES, Table, type TableOptions } from "@pinochle/table";
import { type AddressLimits, LastMinute } from "./limits";

/** One device's connection to the server. */
export interface Connection {
  send(message: ServerMessage): void;
}

/** How games in rooms are timed. */
export type RoomSettings = Omit<TableOptions, "computers" | "level" | "seed">;

/** The longest a room with no one connected is kept, in milliseconds. */
export const IDLE_ROOM_LIMIT = 30 * 60 * 1000;
/** The most rooms at once. */
export const MAX_ROOMS = 100;
/** The shortest time between one player's reactions, in milliseconds. */
export const REACTION_INTERVAL = 2000;
/** The number of seats a new room starts with. */
export const DEFAULT_PLAYERS = 4;

interface Seat {
  name: string;
  computer: boolean;
  /** The secret that gets a person their seat back after a dropped connection. */
  key: string | null;
  connections: Set<Connection>;
  /** The person chose to leave during the game (rather than losing their connection). */
  left: boolean;
}

const newKey = () => randomBytes(18).toString("base64url");

export class Room {
  readonly code: string;
  private seats: (Seat | null)[] = Array<Seat | null>(DEFAULT_PLAYERS).fill(null);
  /** The person who runs the room: they choose the settings and start the game. */
  private host: Seat | null = null;
  private meld: MeldSetting = "proposed";
  private level: Level = "standard";
  private table: Table | null = null;
  private readonly lastReaction = new Map<Seat, number>();
  private lastActivity = Date.now();

  constructor(
    code: string,
    private readonly settings: RoomSettings,
    /** Where the room was created from, for the limits per address. */
    readonly address = "",
    /** Fixes the deals, for tests. */
    private readonly seed?: number,
  ) {
    this.code = code;
  }

  /** Every person has chosen to leave, so no one will come back to it. */
  get abandoned(): boolean {
    return this.seats.every((s) => !s || s.computer || s.left);
  }

  get started(): boolean {
    return this.table !== null;
  }

  /** The game's table, once started (for tests). */
  get currentTable(): Table | null {
    return this.table;
  }

  /** Whether no one is connected, and hasn't been for a while. */
  isIdle(now: number): boolean {
    const connected = this.seats.some((s) => s && s.connections.size > 0);
    return !connected && now - this.lastActivity > IDLE_ROOM_LIMIT;
  }

  /** A person takes the first empty seat. Returns why they can't, or null. */
  join(name: string, connection: Connection): string | null {
    if (this.table) return "This game has already started.";
    const empty = this.seats.indexOf(null);
    if (empty < 0) return `This game is full (${this.seats.length} players).`;
    const seat: Seat = { name: this.uniqueName(name), computer: false, key: newKey(), connections: new Set([connection]), left: false };
    this.seats[empty] = seat;
    this.host ??= seat;
    this.touch();
    connection.send({ t: "joined", code: this.code, key: seat.key! });
    this.broadcast();
    return null;
  }

  /** A person comes back to their seat with its key. Returns why they can't, or null. */
  rejoin(key: string, connection: Connection): string | null {
    const index = this.seats.findIndex((s) => s?.key === key);
    const seat = this.seats[index];
    if (!seat) return "Your seat in this game wasn't found.";
    connection.send({ t: "joined", code: this.code, key });
    seat.connections.add(connection);
    seat.left = false;
    this.touch();
    this.table?.setAway(index, false);
    this.broadcast();
    return null;
  }

  /** A device has gone. If it was the person's last one, they are away. */
  disconnect(connection: Connection): void {
    const index = this.seatOf(connection);
    if (index === null) return;
    const seat = this.seats[index]!;
    seat.connections.delete(connection);
    this.touch();
    if (seat.connections.size === 0) this.table?.setAway(index, true);
    this.broadcast();
  }

  handle(connection: Connection, message: ClientMessage): void {
    const seat = this.seatOf(connection);
    if (seat === null) return;
    this.touch();
    const error = this.act(seat, connection, message);
    if (error) connection.send({ t: "error", message: error });
  }

  close(): void {
    this.table?.close();
    this.table = null;
  }

  private get hostSeat(): number {
    return this.host ? this.seats.indexOf(this.host) : -1;
  }

  /** Two people with the same name get a number, so everyone can tell them apart. */
  private uniqueName(name: string): string {
    const used = new Set(this.seats.flatMap((s) => (s ? [s.name] : [])));
    if (!used.has(name)) return name;
    for (let n = 2; ; n++) if (!used.has(`${name} ${n}`)) return `${name} ${n}`;
  }

  private computerName(): string {
    const used = new Set(this.seats.flatMap((s) => (s ? [s.name] : [])));
    return COMPUTER_NAMES.find((n) => !used.has(n)) ?? this.uniqueName("Computer");
  }

  private act(seat: number, connection: Connection, message: ClientMessage): string | null {
    const isHost = seat === this.hostSeat;
    const hostOnly = "Only the player who created the game can do that.";
    const started = "The game has started.";
    const inRoom = (i: number) => i >= 0 && i < this.seats.length;
    switch (message.t) {
      case "setPlayers": {
        if (!isHost) return hostOnly;
        if (this.table) return started;
        const taken = this.seats.filter((s) => s !== null);
        if (taken.length > message.players) return `There are already ${taken.length} players.`;
        // Seats past the new number move into empty seats before it.
        const kept = this.seats.slice(0, message.players);
        while (kept.length < message.players) kept.push(null);
        for (const moving of this.seats.slice(message.players)) {
          if (moving) kept[kept.indexOf(null)] = moving;
        }
        this.seats = kept;
        break;
      }
      case "setMeld":
        if (!isHost) return hostOnly;
        if (this.table) return started;
        this.meld = message.meld;
        break;
      case "setLevel":
        if (!isHost) return hostOnly;
        if (this.table) return started;
        this.level = message.level;
        break;
      case "addComputer": {
        if (!isHost) return hostOnly;
        if (this.table) return started;
        const empty = this.seats.indexOf(null);
        if (empty < 0) return "Every seat is taken.";
        this.seats[empty] = { name: this.computerName(), computer: true, key: null, connections: new Set(), left: false };
        break;
      }
      case "removeSeat": {
        if (!isHost) return hostOnly;
        if (this.table) return started;
        const target = this.seats[message.seat];
        if (!target || message.seat === seat) return "That seat can't be emptied.";
        if (!target.computer && target.connections.size > 0) return "Only computer players and people who have left can be taken out.";
        this.seats[message.seat] = null;
        break;
      }
      case "swap": {
        if (!isHost) return hostOnly;
        if (this.table) return started;
        if (!inRoom(message.a) || !inRoom(message.b)) return "There's no such seat.";
        [this.seats[message.a], this.seats[message.b]] = [this.seats[message.b]!, this.seats[message.a]!];
        break;
      }
      case "start":
        if (!isHost) return hostOnly;
        if (this.table) return started;
        this.startTable();
        return null;
      case "playAgain":
        if (!isHost) return hostOnly;
        if (this.table?.state.phase !== "gameOver") return "The game isn't over.";
        this.startTable();
        return null;
      case "move":
        return this.table ? this.table.move(seat, message.action) : "The game hasn't started.";
      case "autoBid":
        return this.table ? this.table.setAutoBid(seat, message.limit) : "The game hasn't started.";
      case "meldLooked":
        this.table?.meldLooked(seat);
        return null;
      case "nextHand":
        this.table?.nextHand(seat);
        return null;
      case "pause":
      case "resume":
        if (!isHost) return hostOnly;
        if (message.t === "pause") this.table?.pause();
        else this.table?.resume();
        return null;
      case "react": {
        const me = this.seats[seat]!;
        const now = Date.now();
        if (now - (this.lastReaction.get(me) ?? -Infinity) < REACTION_INTERVAL) return null;
        this.lastReaction.set(me, now);
        this.sendToAll({ t: "reaction", seat, reaction: message.reaction });
        return null;
      }
      case "leave":
        this.leave(seat, connection);
        break;
      case "create":
      case "join":
      case "rejoin":
      case "ping":
        return "You're already in a game.";
    }
    this.broadcast();
    return null;
  }

  /**
   * Before the game, leaving gives up the seat (and the host's role passes on). During it, the
   * person is away and a computer player plays for them.
   */
  private leave(index: number, connection: Connection): void {
    const seat = this.seats[index]!;
    if (this.table) {
      seat.connections.delete(connection);
      if (seat.connections.size === 0) {
        seat.left = true;
        this.table.setAway(index, true);
      }
      // The host's role passes to someone still playing.
      if (seat === this.host) this.host = this.seats.find((s) => s && !s.computer && !s.left) ?? this.host;
      return;
    }
    this.seats[index] = null;
    if (seat === this.host) this.host = this.seats.find((s) => s && !s.computer) ?? null;
  }

  private startTable(): void {
    this.table?.close();
    for (let i = 0; i < this.seats.length; i++) {
      this.seats[i] ??= { name: this.computerName(), computer: true, key: null, connections: new Set(), left: false };
    }
    const seats = this.seats as Seat[];
    const table = new Table({
      ...this.settings,
      computers: seats.map((s) => s.computer),
      level: this.level,
      ...(this.seed === undefined ? {} : { seed: this.seed }),
    });
    seats.forEach((s, index) => {
      if (!s.computer && s.connections.size === 0) table.setAway(index, true);
    });
    table.subscribe(() => this.broadcast());
    this.table = table;
    this.broadcast();
  }

  private seatOf(connection: Connection): number | null {
    const index = this.seats.findIndex((s) => s?.connections.has(connection));
    return index < 0 ? null : index;
  }

  private touch(): void {
    this.lastActivity = Date.now();
  }

  private sendToAll(message: ServerMessage): void {
    for (const seat of this.seats) for (const connection of seat?.connections ?? []) connection.send(message);
  }

  /** Sends each person the room as they see it. */
  private broadcast(): void {
    this.seats.forEach((seat, index) => {
      if (!seat || seat.connections.size === 0) return;
      const message: ServerMessage = { t: "room", room: this.stateFor(index) };
      for (const connection of seat.connections) connection.send(message);
    });
  }

  stateFor(seat: number): RoomState {
    return {
      code: this.code,
      mySeat: seat,
      hostSeat: this.hostSeat,
      meld: this.meld,
      level: this.level,
      seats: this.seats.map((s) => (s ? { name: s.name, computer: s.computer, connected: s.computer || s.connections.size > 0 } : null)),
      game: this.table ? this.snapshot(this.table, seat) : null,
    };
  }

  private snapshot(table: Table, seat: number): GameSnapshot {
    const status = table.status();
    const now = Date.now();
    const left = (at: number | null) => (at === null ? null : Math.max(0, at - now));
    return {
      view: table.view(seat),
      paused: status.paused,
      showingTrick: status.showingTrick,
      showingBid: status.showingBid,
      showingMeld: status.showingMeld,
      meldSeen: status.meldSeen,
      autoBid: table.autoBid(seat),
      autoBidEnded: table.autoBidEnded(seat),
      turnMsLeft: left(status.turnEndsAt),
      nextHandMsLeft: left(status.nextHandAt),
      away: status.away,
      playedFor: status.playedFor,
      ready: status.ready,
    };
  }
}

/** All the rooms on this server. */
export class Rooms {
  private readonly rooms = new Map<string, Room>();
  /** Rooms created from each address in the last minute. */
  private readonly created = new LastMinute();

  constructor(
    private readonly settings: RoomSettings,
    private readonly maxRooms = MAX_ROOMS,
    /** Limits per address, or null for none. */
    private readonly limits: Pick<AddressLimits, "rooms" | "roomsPerMinute"> | null = null,
    /** Fixes the deals in every room, for tests. */
    private readonly seed?: number,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  /** A new room, with this person as its host. Returns why it can't be made, or the room. */
  create(name: string, connection: Connection, address = ""): Room | string {
    if (this.rooms.size >= this.maxRooms) return "The server has too many games right now. Try again later.";
    if (this.limits) {
      const held = [...this.rooms.values()].filter((r) => r.address === address).length;
      if (held >= this.limits.rooms) {
        return "Too many games are open from your network. Leave one, or try again later.";
      }
      if (this.created.count(address) >= this.limits.roomsPerMinute) {
        return "Too many new games from your network. Try again in a minute.";
      }
    }
    this.created.add(address);
    let code: string;
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    } while (this.rooms.has(code));
    const room = new Room(code, this.settings, address, this.seed);
    this.rooms.set(code, room);
    room.join(name, connection);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Removes a room once everyone has chosen to leave it. */
  removeIfAbandoned(room: Room): void {
    if (room.abandoned && this.rooms.get(room.code) === room) {
      room.close();
      this.rooms.delete(room.code);
    }
  }

  /** Removes rooms no one has been connected to for a while, and old records of new rooms. */
  sweep(now = Date.now()): void {
    for (const [code, room] of this.rooms) {
      if (room.isIdle(now)) {
        room.close();
        this.rooms.delete(code);
      }
    }
    this.created.prune(now);
  }

  closeAll(): void {
    for (const room of this.rooms.values()) room.close();
    this.rooms.clear();
  }
}
