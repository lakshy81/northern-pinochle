/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomState, ServerMessage } from "@pinochle/protocol";
import { type Connection, IDLE_ROOM_LIMIT, type Room, Rooms } from "../src/rooms";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A stand-in for a device, keeping what it was sent. */
class Device implements Connection {
  messages: ServerMessage[] = [];
  send(message: ServerMessage) {
    this.messages.push(message);
  }
  /** The latest room state it was sent. */
  get room(): RoomState {
    const last = this.messages.findLast((m) => m.t === "room");
    if (!last || last.t !== "room") throw new Error("No room state");
    return last.room;
  }
  get key(): string {
    const joined = this.messages.find((m) => m.t === "joined");
    if (!joined || joined.t !== "joined") throw new Error("Not joined");
    return joined.key;
  }
  errors(): string[] {
    return this.messages.flatMap((m) => (m.t === "error" ? [m.message] : []));
  }
}

const settings = { moveDelay: 100, trickDelay: 100, bidDelay: 100, turnLimit: 60_000, decisionLimit: 120_000, nextHandDelay: 45_000 };

function roomWith(...names: string[]): { rooms: Rooms; room: Room; devices: Device[] } {
  const rooms = new Rooms(settings, undefined, null, 7);
  const devices = names.map(() => new Device());
  const room = rooms.create(names[0]!, devices[0]!) as Room;
  names.slice(1).forEach((name, i) => expect(room.join(name, devices[i + 1]!)).toBeNull());
  return { rooms, room, devices };
}

const names = (room: RoomState) => room.seats.map((s) => s?.name ?? null);

describe("creating and joining a room", () => {
  it("gives the creator seat 1 of 4 and a 4-letter code, and makes them the host", () => {
    const { room, devices } = roomWith("Lee");
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(devices[0]!.messages[0]).toEqual({ t: "joined", code: room.code, key: devices[0]!.key });
    expect(devices[0]!.room).toMatchObject({ code: room.code, mySeat: 0, hostSeat: 0, meld: "proposed", level: "standard", game: null });
    expect(names(devices[0]!.room)).toEqual(["Lee", null, null, null]);
  });

  it("seats people in the first empty seat, and tells everyone", () => {
    const { devices } = roomWith("Lee", "Sam", "Kai");
    expect(names(devices[0]!.room)).toEqual(["Lee", "Sam", "Kai", null]);
    expect(devices[2]!.room.mySeat).toBe(2);
  });

  it("gives two people with the same name a number", () => {
    const { devices } = roomWith("Lee", "Lee");
    expect(names(devices[0]!.room)).toEqual(["Lee", "Lee 2", null, null]);
  });

  it("gives every seat a different key", () => {
    const { devices } = roomWith("Lee", "Sam", "Kai");
    expect(new Set(devices.map((d) => d.key)).size).toBe(3);
  });

  it("is full when every seat is taken, and takes no one new once the game has started", () => {
    const { room } = roomWith("A", "B", "C", "D");
    expect(room.join("E", new Device())).toBe("This game is full (4 players).");
    const other = roomWith("A", "B");
    other.room.handle(other.devices[0]!, { t: "start" });
    expect(other.room.join("D", new Device())).toBe("This game has already started.");
  });

  it("makes different codes for different rooms", () => {
    const rooms = new Rooms(settings);
    const codes = new Set(Array.from({ length: 50 }, () => (rooms.create("X", new Device()) as Room).code));
    expect(codes.size).toBe(50);
  });

  it("refuses new rooms when the server has too many", () => {
    const rooms = new Rooms(settings, 2);
    rooms.create("A", new Device());
    rooms.create("B", new Device());
    expect(rooms.create("C", new Device())).toMatch(/too many games/);
  });
});

describe("the host before the game", () => {
  it("chooses 4, 6 or 8 seats, moving people from seats that go into empty ones", () => {
    const { room, devices } = roomWith("Lee", "Sam");
    const host = devices[0]!;
    room.handle(host, { t: "setPlayers", players: 8 });
    expect(names(host.room)).toHaveLength(8);
    room.handle(host, { t: "swap", a: 1, b: 7 });
    expect(names(host.room)).toEqual(["Lee", null, null, null, null, null, null, "Sam"]);
    room.handle(host, { t: "setPlayers", players: 4 });
    expect(names(host.room)).toEqual(["Lee", "Sam", null, null]);
    for (const n of ["Kai", "Ana"]) room.join(n, new Device());
    room.join("Bo", new Device());
    room.handle(host, { t: "setPlayers", players: 6 });
    room.join("Bo", new Device());
    expect(names(host.room)).toEqual(["Lee", "Sam", "Kai", "Ana", "Bo", null]);
    room.handle(host, { t: "setPlayers", players: 4 });
    expect(host.errors()).toEqual(["There are already 5 players."]);
  });

  it("swaps seats, empty ones too, to choose the teams", () => {
    const { room, devices } = roomWith("Lee", "Sam", "Kai");
    room.handle(devices[0]!, { t: "swap", a: 1, b: 2 });
    expect(names(devices[0]!.room)).toEqual(["Lee", "Kai", "Sam", null]);
    // Lee (seat 1) and Sam (seat 3) are now a team.
    expect(devices[2]!.room.mySeat).toBe(1);
    room.handle(devices[0]!, { t: "swap", a: 0, b: 3 });
    expect(names(devices[0]!.room)).toEqual([null, "Kai", "Sam", "Lee"]);
    // The host is still the host after moving.
    expect(devices[0]!.room).toMatchObject({ mySeat: 3, hostSeat: 3 });
  });

  it("adds computer players to empty seats and takes them out, and fills empty seats at the start", () => {
    const { room, devices } = roomWith("Lee", "Sam");
    const host = devices[0]!;
    room.handle(host, { t: "addComputer" });
    expect(host.room.seats[2]).toEqual({ name: "Ada", computer: true, connected: true });
    room.handle(host, { t: "removeSeat", seat: 2 });
    expect(names(host.room)).toEqual(["Lee", "Sam", null, null]);
    room.handle(host, { t: "start" });
    expect(names(host.room)).toEqual(["Lee", "Sam", "Ada", "Bo"]);
    expect(host.room.seats.map((s) => s!.computer)).toEqual([false, false, true, true]);
    expect(host.room.game?.view.hand).toHaveLength(19);
    expect(devices[1]!.room.game?.view.seat).toBe(1);
  });

  it("chooses the meld setting and how well the computer players play, until the game starts", () => {
    const { room, devices } = roomWith("Lee", "Sam");
    const [host, guest] = [devices[0]!, devices[1]!];
    room.handle(host, { t: "setLevel", level: "strong" });
    room.handle(host, { t: "setMeld", meld: "byHand" });
    expect(guest.room).toMatchObject({ level: "strong", meld: "byHand" });
    room.handle(host, { t: "start" });
    room.handle(host, { t: "setLevel", level: "standard" });
    room.handle(host, { t: "setMeld", meld: "proposed" });
    expect(host.errors()).toEqual(["The game has started.", "The game has started."]);
    expect(guest.room).toMatchObject({ level: "strong", meld: "byHand" });
  });

  it("is the only one who can do those things", () => {
    const { room, devices } = roomWith("Lee", "Sam", "Kai");
    const guest = devices[1]!;
    for (const t of ["addComputer", "start", "pause", "resume", "playAgain"] as const) room.handle(guest, { t });
    room.handle(guest, { t: "removeSeat", seat: 2 });
    room.handle(guest, { t: "setLevel", level: "strong" });
    room.handle(guest, { t: "setMeld", meld: "byHand" });
    room.handle(guest, { t: "setPlayers", players: 6 });
    room.handle(guest, { t: "swap", a: 0, b: 1 });
    expect(guest.errors()).toEqual(Array(10).fill("Only the player who created the game can do that."));
    expect(devices[0]!.room.game).toBeNull();
  });

  it("can't take out people who are still connected, or themselves", () => {
    const { room, devices } = roomWith("Lee", "Sam");
    room.handle(devices[0]!, { t: "removeSeat", seat: 1 });
    room.handle(devices[0]!, { t: "removeSeat", seat: 0 });
    expect(names(devices[0]!.room)).toEqual(["Lee", "Sam", null, null]);
    expect(devices[0]!.errors()).toHaveLength(2);
  });

  it("passes on the host's role when the host leaves before the game", () => {
    const { room, devices } = roomWith("Lee", "Sam");
    room.handle(devices[0]!, { t: "leave" });
    expect(devices[1]!.room).toMatchObject({ hostSeat: 1, mySeat: 1 });
    expect(names(devices[1]!.room)).toEqual([null, "Sam", null, null]);
  });
});

describe("during the game", () => {
  function started() {
    const setup = roomWith("Lee", "Sam");
    setup.room.handle(setup.devices[0]!, { t: "start" });
    return setup;
  }

  it("sends each person only their own cards", () => {
    const { devices } = started();
    const [lee, sam] = devices.map((d) => d.room.game!.view);
    expect(lee!.hand).not.toEqual(sam!.hand);
    const samCards = new Set(sam!.hand.map((c) => `${c.rank}-${c.suit}-${c.copy}`));
    const leeCards = new Set(lee!.hand.map((c) => `${c.rank}-${c.suit}-${c.copy}`));
    expect([...samCards].some((c) => !leeCards.has(c))).toBe(true);
    for (const m of devices[0]!.messages) if (m.t === "room" && m.room.game) expect(m.room.game.view.hand).toEqual(lee!.hand);
  });

  it("makes moves for the seat whose device sent them, and says why one isn't allowed", () => {
    const { room, devices } = started();
    // Until a person has the turn, the computer players bid.
    for (let i = 0; i < 50 && ![0, 1].includes(devices[0]!.room.game!.view.turn ?? -1); i++) vi.advanceTimersByTime(100);
    const turn = devices[0]!.room.game!.view.turn!;
    const other = 1 - turn;
    const bid = devices[turn]!.room.game!.view.legalActions.find((a) => a.type === "bid")!;
    room.handle(devices[other]!, { t: "move", action: bid });
    expect(devices[other]!.errors()).toEqual(["It isn't your turn"]);
    room.handle(devices[turn]!, { t: "move", action: bid });
    expect(devices[other]!.room.game!.view.bids.at(-1)).toMatchObject({ seat: turn });
  });

  it("bids for a person up to their limit, and tells only them", () => {
    const { room, devices } = started();
    room.handle(devices[1]!, { t: "autoBid", limit: 200 });
    expect(devices[1]!.room.game!.autoBid).toBe(200);
    expect(devices[0]!.room.game!.autoBid).toBeNull();
  });

  it("marks a person away when their device goes, and gives their seat back with its key", () => {
    const { room, devices } = started();
    room.disconnect(devices[1]!);
    expect(devices[0]!.room.seats[1]!.connected).toBe(false);
    expect(devices[0]!.room.game!.away).toEqual([1]);

    const again = new Device();
    expect(room.rejoin("wrong-key-wrong-key", again)).toBe("Your seat in this game wasn't found.");
    expect(room.rejoin(devices[1]!.key, again)).toBeNull();
    expect(again.room.mySeat).toBe(1);
    expect(again.room.game!.view.hand).toEqual(devices[1]!.room.game!.view.hand);
    expect(devices[0]!.room.game!.away).toEqual([]);
  });

  it("lets only the host pause, and tells everyone", () => {
    const { room, devices } = started();
    room.handle(devices[0]!, { t: "pause" });
    expect(devices[1]!.room.game!.paused).toBe(true);
    room.handle(devices[0]!, { t: "resume" });
    expect(devices[1]!.room.game!.paused).toBe(false);
  });

  it("passes reactions to everyone, at most one every 2 seconds from each player", () => {
    const { room, devices } = started();
    room.handle(devices[1]!, { t: "react", reaction: "laughing" });
    room.handle(devices[1]!, { t: "react", reaction: "party" });
    const seen = (d: Device) => d.messages.filter((m) => m.t === "reaction");
    expect(seen(devices[0]!)).toEqual([{ t: "reaction", seat: 1, reaction: "laughing" }]);
    vi.advanceTimersByTime(2000);
    room.handle(devices[1]!, { t: "react", reaction: "party" });
    expect(seen(devices[0]!)).toHaveLength(2);
  });

  it("plays to the end with computer players moving for people who don't, and the host can play again", () => {
    const { room, devices } = started();
    for (let i = 0; i < 200_000 && devices[0]!.room.game!.view.phase !== "gameOver"; i++) vi.runOnlyPendingTimers();
    expect(devices[0]!.room.game!.view.phase).toBe("gameOver");
    expect(devices[0]!.room.game!.playedFor.length).toBeGreaterThan(0);
    room.handle(devices[1]!, { t: "playAgain" });
    expect(devices[1]!.errors()).toContain("Only the player who created the game can do that.");
    room.handle(devices[0]!, { t: "playAgain" });
    expect(devices[0]!.room.game!.view).toMatchObject({ phase: "bidding", handNumber: 1, scores: [0, 0] });
  });

  it("refuses joining another game from the same device", () => {
    const { room, devices } = started();
    room.handle(devices[0]!, { t: "create", name: "Lee" });
    expect(devices[0]!.errors()).toEqual(["You're already in a game."]);
  });

  it("passes the host's role on when the host leaves the game", () => {
    const { room, devices } = started();
    room.handle(devices[0]!, { t: "leave" });
    expect(devices[1]!.room.hostSeat).toBe(1);
    expect(devices[1]!.room.game!.away).toEqual([0]);
  });
});

describe("rooms no one uses", () => {
  it("are removed after a while with no one connected", () => {
    const { rooms, room, devices } = roomWith("Lee");
    room.disconnect(devices[0]!);
    rooms.sweep(Date.now() + IDLE_ROOM_LIMIT - 1);
    expect(rooms.size).toBe(1);
    rooms.sweep(Date.now() + IDLE_ROOM_LIMIT + 1);
    expect(rooms.size).toBe(0);
  });

  it("are kept while someone is connected", () => {
    const { rooms } = roomWith("Lee");
    rooms.sweep(Date.now() + IDLE_ROOM_LIMIT * 10);
    expect(rooms.size).toBe(1);
  });
});

describe("limits per address", () => {
  it("allows only so many rooms at once from one address, and frees one when it's abandoned", () => {
    const rooms = new Rooms(settings, 100, { rooms: 2, roomsPerMinute: 10 });
    const host = new Device();
    const first = rooms.create("A", host, "1.2.3.4") as Room;
    expect(rooms.create("B", new Device(), "1.2.3.4")).not.toBeTypeOf("string");
    expect(rooms.create("C", new Device(), "1.2.3.4")).toMatch(/Too many games are open from your network/);
    expect(rooms.create("D", new Device(), "5.6.7.8")).not.toBeTypeOf("string");
    first.handle(host, { t: "leave" });
    rooms.removeIfAbandoned(first);
    expect(rooms.get(first.code)).toBeUndefined();
    expect(rooms.create("E", new Device(), "1.2.3.4")).not.toBeTypeOf("string");
  });

  it("allows only so many new rooms a minute from one address", () => {
    const rooms = new Rooms(settings, 100, { rooms: 10, roomsPerMinute: 2 });
    rooms.create("A", new Device(), "1.2.3.4");
    rooms.create("B", new Device(), "1.2.3.4");
    expect(rooms.create("C", new Device(), "1.2.3.4")).toMatch(/Try again in a minute/);
    vi.advanceTimersByTime(60_000);
    expect(rooms.create("C", new Device(), "1.2.3.4")).not.toBeTypeOf("string");
  });
});

describe("abandoned rooms", () => {
  function startedWithTwo() {
    const { rooms, room, devices } = roomWith("Lee", "Sam");
    room.handle(devices[0]!, { t: "start" });
    return { rooms, room, devices };
  }

  it("are removed once every person has chosen to leave the game", () => {
    const { rooms, room, devices } = startedWithTwo();
    room.handle(devices[0]!, { t: "leave" });
    rooms.removeIfAbandoned(room);
    expect(rooms.size).toBe(1);
    room.handle(devices[1]!, { t: "leave" });
    rooms.removeIfAbandoned(room);
    expect(rooms.size).toBe(0);
  });

  it("are kept while someone has only lost their connection, since they may come back", () => {
    const { rooms, room, devices } = startedWithTwo();
    room.handle(devices[0]!, { t: "leave" });
    room.disconnect(devices[1]!);
    rooms.removeIfAbandoned(room);
    expect(rooms.size).toBe(1);
  });
});
