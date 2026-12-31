// The messages between a player's device and the game server, sent as JSON over a WebSocket.
// Everything a device sends is checked here for its shape before the server acts on it; whether a
// move is allowed is for the rules engine to say.

import { LEVELS, type Level } from "@pinochle/bots";
import {
  AROUND_RANKS,
  type Action,
  type AroundRank,
  type Combination,
  MELD_KINDS,
  type MeldKind,
  type MeldUnit,
  PLAYER_COUNTS,
  type PlayerView,
  SUITS,
  type Suit,
} from "@pinochle/engine";

export { LEVELS, type Level };

// Names and room codes

export const NAME_MAX_LENGTH = 20;

/**
 * A name as typed, made safe to show: invisible control and direction characters removed,
 * spaces tidied, at most 20 characters. Null if nothing is left.
 */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .normalize("NFC")
    // Control characters, and the characters that reverse the direction of text.
    .replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069\u200E\u200F]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const characters = [...cleaned].slice(0, NAME_MAX_LENGTH).join("").trim();
  return characters.length > 0 ? characters : null;
}

/** Room codes avoid letters and digits that look alike (I and 1, O and 0). */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 4;

/** A room code as typed, in capitals without spaces, or null if it can't be one. */
export function cleanCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/\s+/g, "").toUpperCase();
  if (code.length !== CODE_LENGTH) return null;
  return [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

/** How meld is declared: the game proposes each player's best meld, or players build it by hand. */
export type MeldSetting = "proposed" | "byHand";
export const MELD_SETTINGS: readonly MeldSetting[] = ["proposed", "byHand"];

// Reactions

/** The emoji players can react with. Only these can be sent. */
export const REACTIONS = {
  laughing: "😂",
  surprised: "😮",
  grimacing: "😬",
  clapping: "👏",
  party: "🎉",
  thinking: "🤔",
  crying: "😭",
  monkey: "🙈",
} as const;
export type Reaction = keyof typeof REACTIONS;
export const REACTION_NAMES = Object.keys(REACTIONS) as Reaction[];

// From a device to the server

export type ClientMessage =
  | { t: "create"; name: string }
  | { t: "join"; code: string; name: string }
  | { t: "rejoin"; code: string; key: string }
  /** Before the game, the host's choices. */
  | { t: "setPlayers"; players: number }
  | { t: "setMeld"; meld: MeldSetting }
  | { t: "setLevel"; level: Level }
  | { t: "addComputer" }
  /** Takes the computer player (or a person who has left) out of a seat, leaving it empty. */
  | { t: "removeSeat"; seat: number }
  /** Swaps two seats (either may be empty), to choose who plays with whom. */
  | { t: "swap"; a: number; b: number }
  | { t: "start" }
  | { t: "leave" }
  | { t: "move"; action: Action }
  /** Has this player's bids made for them up to `limit`, or stops it (null). */
  | { t: "autoBid"; limit: number | null }
  | { t: "meldLooked" }
  | { t: "nextHand" }
  | { t: "pause" }
  | { t: "resume" }
  | { t: "playAgain" }
  | { t: "react"; reaction: Reaction }
  /** Nothing to do: sent every few minutes so a host that sleeps when idle keeps the game going. */
  | { t: "ping" };

/** How often an open page sends a ping, in milliseconds (a host may sleep after 15 minutes). */
export const PING_INTERVAL = 4 * 60 * 1000;

/** The largest message a device may send, in bytes: a declared meld of 20 cards fits easily. */
export const MAX_MESSAGE_BYTES = 4096;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCardId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 20;
const isSuit = (v: unknown): v is Suit => (SUITS as readonly unknown[]).includes(v);
const isSmallInt = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const isCardList = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(isCardId);

/** A combination named in a call: its kind, level, and suit or rank where it has one. */
function parseCombination(raw: unknown): Combination | null {
  if (!isObject(raw)) return null;
  if (!MELD_KINDS.includes(raw.kind as MeldKind) || !isSmallInt(raw.level, 8)) return null;
  const combination: Combination = { kind: raw.kind as MeldKind, level: raw.level };
  if (raw.suit !== undefined) {
    if (!isSuit(raw.suit)) return null;
    combination.suit = raw.suit;
  }
  if (raw.rank !== undefined) {
    if (!AROUND_RANKS.includes(raw.rank as AroundRank)) return null;
    combination.rank = raw.rank as AroundRank;
  }
  return combination;
}

function parseMeldUnit(raw: unknown): MeldUnit | null {
  if (!isObject(raw)) return null;
  if (!MELD_KINDS.includes(raw.kind as MeldKind) || !isCardList(raw.cards, 24)) return null;
  const unit: MeldUnit = { kind: raw.kind as MeldKind, cards: [...raw.cards] };
  if (raw.suit !== undefined) {
    if (!isSuit(raw.suit)) return null;
    unit.suit = raw.suit;
  }
  if (raw.rank !== undefined) {
    if (!AROUND_RANKS.includes(raw.rank as AroundRank)) return null;
    unit.rank = raw.rank as AroundRank;
  }
  return unit;
}

function parseAction(raw: unknown): Action | null {
  if (!isObject(raw)) return null;
  switch (raw.type) {
    case "bid":
      return isSmallInt(raw.bid, 10_000) && typeof raw.pass === "boolean" ? { type: "bid", bid: raw.bid, pass: raw.pass } : null;
    case "pass":
      return { type: "pass" };
    case "chooseTrump":
      return isSuit(raw.suit) ? { type: "chooseTrump", suit: raw.suit } : null;
    case "call": {
      const combination = parseCombination(raw.combination);
      return combination && isCardId(raw.kind) ? { type: "call", combination, kind: raw.kind } : null;
    }
    case "noCall":
      return { type: "noCall" };
    case "declareMeld": {
      if (!Array.isArray(raw.meld) || raw.meld.length > 30) return null;
      const meld = raw.meld.map(parseMeldUnit);
      return meld.every((u): u is MeldUnit => u !== null) ? { type: "declareMeld", meld } : null;
    }
    case "bury":
      return isCardList(raw.cards, 4) ? { type: "bury", cards: [...raw.cards] } : null;
    case "play":
      return isCardId(raw.card) ? { type: "play", card: raw.card } : null;
    case "concede":
      return typeof raw.concede === "boolean" ? { type: "concede", concede: raw.concede } : null;
    default:
      return null;
  }
}

/** A message from a device, checked; null if it isn't a valid one. */
export function parseClientMessage(text: string): ClientMessage | null {
  if (text.length > MAX_MESSAGE_BYTES) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  switch (raw.t) {
    case "create": {
      const name = cleanName(raw.name);
      return name ? { t: "create", name } : null;
    }
    case "join": {
      const name = cleanName(raw.name);
      const code = cleanCode(raw.code);
      return name && code ? { t: "join", code, name } : null;
    }
    case "rejoin": {
      const code = cleanCode(raw.code);
      const key = typeof raw.key === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(raw.key) ? raw.key : null;
      return code && key ? { t: "rejoin", code, key } : null;
    }
    case "setPlayers":
      return (PLAYER_COUNTS as readonly unknown[]).includes(raw.players) ? { t: "setPlayers", players: raw.players as number } : null;
    case "setMeld":
      return MELD_SETTINGS.includes(raw.meld as MeldSetting) ? { t: "setMeld", meld: raw.meld as MeldSetting } : null;
    case "setLevel":
      return LEVELS.includes(raw.level as Level) ? { t: "setLevel", level: raw.level as Level } : null;
    case "removeSeat":
      return isSmallInt(raw.seat, 7) ? { t: "removeSeat", seat: raw.seat } : null;
    case "swap":
      return isSmallInt(raw.a, 7) && isSmallInt(raw.b, 7) && raw.a !== raw.b ? { t: "swap", a: raw.a, b: raw.b } : null;
    case "move": {
      const action = parseAction(raw.action);
      return action ? { t: "move", action } : null;
    }
    case "autoBid":
      return raw.limit === null || isSmallInt(raw.limit, 10_000) ? { t: "autoBid", limit: raw.limit } : null;
    case "react":
      return REACTION_NAMES.includes(raw.reaction as Reaction) ? { t: "react", reaction: raw.reaction as Reaction } : null;
    case "addComputer":
    case "start":
    case "leave":
    case "meldLooked":
    case "nextHand":
    case "pause":
    case "resume":
    case "playAgain":
    case "ping":
      return { t: raw.t };
    default:
      return null;
  }
}

// From the server to a device

export interface SeatInfo {
  name: string;
  computer: boolean;
  /** For a person: whether their device is connected. */
  connected: boolean;
}

/** The game as one player sees it, with the table's timing. */
export interface GameSnapshot {
  view: PlayerView;
  paused: boolean;
  showingTrick: boolean;
  showingBid: boolean;
  showingMeld: boolean;
  meldSeen: number[];
  /** The bid up to which this player's bids are made for them, or null. */
  autoBid: number | null;
  /** The limit at which this player's automatic bidding stopped, until they bid or pass, or null. */
  autoBidEnded: number | null;
  /** Milliseconds left in the current person's turn when this was sent, or null. */
  turnMsLeft: number | null;
  /** Milliseconds until the next hand starts on its own when this was sent, or null. */
  nextHandMsLeft: number | null;
  away: number[];
  playedFor: number[];
  ready: number[];
}

export interface RoomState {
  code: string;
  mySeat: number;
  hostSeat: number;
  /** One entry per seat (4, 6 or 8); null for an empty seat, which a computer player takes at the start. */
  seats: (SeatInfo | null)[];
  meld: MeldSetting;
  /** How well the computer players play. */
  level: Level;
  /** Null before the host starts the game. */
  game: GameSnapshot | null;
}

export type ServerMessage =
  /** You have a seat in a room. Keep the key to get the seat back after a dropped connection. */
  | { t: "joined"; code: string; key: string }
  | { t: "room"; room: RoomState }
  | { t: "reaction"; seat: number; reaction: Reaction }
  /**
   * Something you asked for can't be done. `fatal` means go back to the start; `gone` means the
   * game or seat no longer exists, so its key can be forgotten.
   */
  | { t: "error"; message: string; fatal?: boolean; gone?: boolean };
