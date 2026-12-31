import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_BYTES, cleanCode, cleanName, parseClientMessage } from "../src";

const parse = (message: unknown) => parseClientMessage(JSON.stringify(message));
const same = (message: unknown) => expect(parse(message), JSON.stringify(message)).toEqual(message);

describe("names", () => {
  it("are trimmed, with spaces tidied", () => {
    expect(cleanName("  Lee   Ann ")).toBe("Lee Ann");
  });

  it("lose control characters and text-direction tricks", () => {
    expect(cleanName("Le\u0000e\u202E")).toBe("Lee");
    expect(cleanName("\u2066Bo\u2069")).toBe("Bo");
  });

  it("keep emoji and letters from any language", () => {
    expect(cleanName("Zoë 🐧")).toBe("Zoë 🐧");
    expect(cleanName("ಲಕ್ಷ್ಮಿ")).toBe("ಲಕ್ಷ್ಮಿ");
  });

  it("are at most 20 characters", () => {
    expect(cleanName("x".repeat(50))).toBe("x".repeat(20));
  });

  it("must have something in them, and be text", () => {
    for (const raw of ["", "   ", "\u0000", 42, null, undefined, {}]) expect(cleanName(raw)).toBeNull();
  });
});

describe("room codes", () => {
  it("are taken in any case and spacing", () => {
    expect(cleanCode(" wx7k ")).toBe("WX7K");
    expect(cleanCode("W X 7 K")).toBe("WX7K");
  });

  it("are 4 characters, without letters and digits that look alike", () => {
    for (const raw of ["WX7", "WX7KK", "WXOK", "WX1K", "WXIK", "WX0K", 1234]) expect(cleanCode(raw)).toBeNull();
  });
});

describe("messages from a device", () => {
  it("are accepted when valid", () => {
    expect(parse({ t: "create", name: " Lee " })).toEqual({ t: "create", name: "Lee" });
    expect(parse({ t: "join", code: "wx7k", name: "Bo" })).toEqual({ t: "join", code: "WX7K", name: "Bo" });
    same({ t: "rejoin", code: "WX7K", key: "abcdefghijklmnop_-12" });
    same({ t: "move", action: { type: "bid", bid: 53, pass: false } });
    same({ t: "move", action: { type: "bid", bid: 56, pass: true } });
    same({ t: "move", action: { type: "pass" } });
    same({ t: "move", action: { type: "chooseTrump", suit: "hearts" } });
    same({ t: "move", action: { type: "call", combination: { kind: "run", level: 1 }, kind: "A-hearts" } });
    same({ t: "move", action: { type: "call", combination: { kind: "around", level: 1, rank: "A" }, kind: "A-clubs" } });
    same({ t: "move", action: { type: "call", combination: { kind: "marriage", level: 2, suit: "spades" }, kind: "Q-spades" } });
    same({ t: "move", action: { type: "noCall" } });
    same({
      t: "move",
      action: {
        type: "declareMeld",
        meld: [
          { kind: "marriage", suit: "hearts", cards: ["K-hearts-1", "Q-hearts-1"] },
          { kind: "around", rank: "J", cards: ["J-spades-1", "J-hearts-1", "J-diamonds-1", "J-clubs-1"] },
        ],
      },
    });
    same({ t: "move", action: { type: "declareMeld", meld: [] } });
    same({ t: "move", action: { type: "bury", cards: ["9-clubs-1", "9-clubs-2", "J-clubs-1", "Q-clubs-1"] } });
    same({ t: "move", action: { type: "play", card: "J-spades-1" } });
    same({ t: "move", action: { type: "concede", concede: true } });
    same({ t: "autoBid", limit: 120 });
    same({ t: "autoBid", limit: null });
    same({ t: "react", reaction: "party" });
    for (const t of ["addComputer", "start", "leave", "meldLooked", "nextHand", "pause", "resume", "playAgain", "ping"]) same({ t });
    same({ t: "setPlayers", players: 6 });
    same({ t: "setMeld", meld: "byHand" });
    same({ t: "setLevel", level: "strong" });
    same({ t: "removeSeat", seat: 2 });
    same({ t: "swap", a: 1, b: 6 });
  });

  it("keep only the fields they need", () => {
    expect(parse({ t: "pause", extra: "x".repeat(10) })).toEqual({ t: "pause" });
    expect(parse({ t: "move", action: { type: "play", card: "9-clubs-1", sneaky: 1 } })).toEqual({
      t: "move",
      action: { type: "play", card: "9-clubs-1" },
    });
  });

  it("are refused when anything is wrong", () => {
    const bad = [
      { t: "nonsense" },
      { t: "setLevel", level: "expert" },
      { t: "setPlayers", players: 5 },
      { t: "setMeld", meld: "guess" },
      { t: "swap", a: 1, b: 1 },
      { t: "swap", a: 1, b: 9 },
      { t: "create", name: "   " },
      { t: "join", code: "????", name: "Bo" },
      { t: "rejoin", code: "WX7K", key: "short" },
      { t: "move", action: { type: "bid", bid: 60 } },
      { t: "move", action: { type: "bid", bid: 1.5, pass: false } },
      { t: "move", action: { type: "bid", bid: "60", pass: false } },
      { t: "move", action: { type: "chooseTrump", suit: "stars" } },
      { t: "move", action: { type: "call", combination: { kind: "flush", level: 1 }, kind: "A-hearts" } },
      { t: "move", action: { type: "call", combination: { kind: "run", level: 1, suit: "stars" }, kind: "A-hearts" } },
      { t: "move", action: { type: "call", combination: { kind: "run" }, kind: "A-hearts" } },
      { t: "move", action: { type: "declareMeld", meld: [{ kind: "run", cards: [1, 2] }] } },
      { t: "move", action: { type: "declareMeld", meld: "all of it" } },
      { t: "move", action: { type: "bury", cards: ["a", "b", "c", "d", "e"] } },
      { t: "move", action: { type: "play", card: 7 } },
      { t: "move", action: { type: "play", card: "x".repeat(21) } },
      { t: "move", action: { type: "concede" } },
      { t: "move", action: { type: "cheat" } },
      { t: "autoBid", limit: -5 },
      { t: "react", reaction: "💩" },
      { t: "react", reaction: "toString" },
      { t: "removeSeat", seat: "1" },
      [],
      "pause",
      null,
    ];
    for (const message of bad) expect(parse(message), JSON.stringify(message)).toBeNull();
  });

  it("are refused when not JSON, or too large", () => {
    expect(parseClientMessage("{not json")).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: "create", name: "x".repeat(MAX_MESSAGE_BYTES) }))).toBeNull();
  });
});
