# Northern Pinochle: design

How the Northern Pinochle web game is built, and how the rest of it will be. The game itself is described in [RULES.md](RULES.md). Phases 1 to 4 are built: the rules engine (`packages/engine`), the Standard and Strong computer players (`packages/bots`), the game timing (`packages/table`), the practice game in the browser (`packages/web`), online play (`packages/protocol`, `packages/server`, and the room in `packages/web`), hosting on Render and installing to the home screen. What's left is polish, and this document will be rewritten to describe the program as it is.

Besides the game itself (teams, a long auction, the blind, calling, meld and burying, and hands of up to 20 cards), the finished program needs rooms with codes and links, coming back after a dropped connection, computer players in any seat, the turn clock and pause, reactions, limits per address, hosting, and installing to the home screen.

## Requirements

1. Northern Pinochle is played online, on iPhone, Android and the web, by 4, 6 or 8 players in two teams.
2. Any seat can be a person or a computer player.
3. People find each other with an invite link or a short code.
4. No accounts: a player types a name, which their device remembers. The game stores no personal data.
5. No player can see another player's cards, even by inspecting what their own browser receives.
6. A player whose phone sleeps or loses connection can come back to their seat in the same game.
7. A game never stalls: a player who doesn't move in time has a computer move for them. The host can pause the clock.
8. Players can react with emoji from a fixed set of friendly ones.
9. The rules, and above all the meld, exist in one place and are thoroughly tested.
10. The look is clean and simple: classic cards drawn in code on a green table.

## The parts

| Package | What it does |
|---|---|
| `packages/engine` | The rules: the cards, the auction, blind, trump, calling, meld, burying, tricks and scoring, with seeded shuffling |
| `packages/bots` | The computer players, each seeing only what its seat may see |
| `packages/table` | Game timing: computer players' moves, showing each bid and finished trick, waiting while everyone looks at the meld, bidding for a person up to a limit, the turn clock, pause, readiness for the next hand |
| `packages/protocol` | The messages between the browser and the server, and their checks |
| `packages/server` | Rooms, seat keys, coming back, limits per address, check-ins, health check, serving the app |
| `packages/web` | The screens: Home, the room, and the table for up to 8 players; the connection to the server |

The tools: TypeScript, npm workspaces, Vitest, React and Vite, Playwright, Node.js.

## Rules engine

A set of functions over a game state that never change a state in place:
- `newGame(players, options)`: seats 4, 6 or 8 players, picks the first dealer at random and deals.
- `legalActions(state, seat)`: what that seat may do now.
- `apply(state, seat, action)`: the state after that move, or why it isn't allowed.
- `view(state, seat)`: what that seat may see.
- `bestMeld(cards, trump, options)`: the best meld a set of cards makes, and `checkMeld(meld, trump, cards, options)`: whether a declared meld is allowed, and its points. The options say which cards may be left out to bury and how many must be (see "Meld").

**Seats and teams.** Seats are numbered in playing order, so "to the left" is the next seat. Even seats are one team and odd seats the other, so teammates alternate. "The teammate to the right" is two seats back.

**Cards.** Each card has a suit, a rank (A, 10, K, Q, J, 9) and a copy number, so identical cards can still be told apart. Each player brings one deck of A to J; with 6 or 8 players, one 9 of each suit is added. That makes 80, 124 or 164 cards, dealt 19 or 20 each, with 4 left as the blind.

**The phases of a hand:**
1. **Bidding.** Each turn is a raise of 1 to 10 (the first bid: the lowest bid, up to 10 more), a raise and pass, or a pass. Players who passed are skipped. When all but one have passed, that player wins the bid; if everyone passes without a bid, the dealer wins it at the lowest bid.
2. **Blind.** The 4 blind cards are shown to everyone and join the bid winner's hand. This needs no move.
3. **Trump.** The bid winner names a suit.
4. **Calling.** The bid winner either calls a card for a combination they hold all the other cards of, or calls nothing. With 8 players, a second call may follow: for the same combination if it was missing two cards, or for another one if the first was complete. The engine finds the teammate who must produce each card, asking to the right as the rules say, so no one else needs to move.
5. **Meld.** Every player declares their meld at the same time, and all of it is laid out for the table once everyone has declared (see "Meld"). The bid winner must leave out of theirs at least 4 cards they may bury.
6. **Burying.** The bid winner picks 4 cards to bury, outside their meld and the cards they showed for a call. The table is told how many are trump; the cards themselves are shown at the end of the hand.
7. **Tricks.** The bid winner leads. A card is legal if it follows the rules in RULES.md: follow suit and beat the highest card of that suit unless the trick has been trumped; otherwise trump, beating the highest trump if possible; otherwise anything.
8. **Scoring.** After the last trick, each team's points are added up as in RULES.md, with the bonus for the last trick. If a team reaches the winning score (500 with 4 players, 1000 with 6 or 8), the game is over.

**Conceding.** At any time, a player may vote for their team to concede, or take their vote back. When a majority of a team's players have voted, the team concedes and the game ends.

**Randomness.** Seeded: real games use an unpredictable seed, tests a fixed one, so a reported deal can be replayed.

## Meld

The meld is the hardest part of the rules to get right, so it gets its own module and the most tests.

**Declaring meld.** Each game has a meld setting, chosen by the host (or on the Practice screen):
- **Proposed** (the default): the game proposes each player's best meld. The player can declare it as it is, or adjust it first: take combinations out, or add ones of their own.
- **By hand:** players build their meld themselves, from nothing, as at a real table, where meld can be missed.

Either way, a declared meld is a list of combinations, each with the exact cards in it. The engine checks it: every combination must be one in the table in RULES.md, made of cards the player holds (or the bid winner's called cards), with no card used in two combinations that the restrictions keep apart, and the bid winner must leave out at least 4 cards they may bury (not the cards they showed for a call). A player can declare less than they hold, but never more. Computer players always declare their best meld.

**Finding the best meld.** Most combinations can share cards, so the best meld is found by choosing only what conflicts:
- **Runs** use trump A, 10, K, Q, J; their K and Q can't also make marriages.
- **Roundhouses** use K and Q of every suit; their cards can't be in arounds or marriages, but they can be in a run.
- Everything else (marriages, pinochles, arounds, the trump 9) takes what's left, as many as it can.

So the module tries every number of runs and every number of roundhouses the cards allow (at most a handful of each), scores what's left for each, and keeps the best. Past a quadruple, each more marriage of trump or pinochle adds 30; other holdings bigger than the table's biggest combination score as that combination plus the rest.

The result lists each combination and the cards in it, in the same form as a declared meld, so it can be proposed, adjusted and checked. It marks the called cards in the bid winner's meld, and leaves them out of their owners' meld. For the bid winner, it keeps out at least 4 cards they may bury, leaving out whatever costs the least meld.

Tests check every combination in the table, every restriction, the shared cards the rules allow (a Q♠ in a marriage, Queens around and a pinochle), holdings bigger than the table, the called cards, the check of declared melds (each restriction broken on purpose must be refused), and compare the module with a slow search over every way of grouping the cards, on thousands of random hands.

## Computer players

A computer player is given only its view, never the full state, and returns one of the legal actions: a bid, trump, a call, its meld, the cards to bury, or a card to play. There are two levels, and each game has one level for all its computer players, also used to move for a person whose time runs out:
- **Standard** uses rules of thumb: it bids as a team from its meld and the counters it holds (one teammate carries the bidding, and the others signal their meld with a raise and pass), takes tricks that have counters in them, and gives counters to a teammate who is winning a trick.
- **Strong** counts cards. Everyone's meld is shown before the tricks, so it knows many of the cards in other players' hands, as well as the blind, the called cards and how many trump were buried. It works out how likely each card is to win, and leads trump only when drawing trump will clearly bring its team more trick points.

[COMPUTER-PLAYERS.md](COMPUTER-PLAYERS.md) describes both levels in full and how they are measured. Standard comes first, in phase 1; Strong follows once Standard plays sound games. A computer player never starts a concession, but votes with the people on its team (so in a practice game, conceding ends the game).

## What each player sees

- their own cards;
- how many cards each other player holds;
- the bids so far and who has passed;
- the blind, once it's turned up;
- the trump suit, the calls (with the cards the bid winner showed for each) and who produced each called card;
- everyone's meld, once everyone has declared it (before that, only who has declared);
- how many trump the bid winner buried;
- the cards played in the current trick, the tricks each team has taken, and the scores;
- at the end of the hand, the buried cards.

A view never includes other players' cards, the blind before it's turned up, or the buried cards before the end of the hand (only the bid winner sees them earlier).

## Online play

Rooms with a 4-character code and a link; a seat key for coming back; a WebSocket connection, with check-ins and reconnecting; reactions; games kept in memory; fair-play checks and limits per address. And:
- **Seats.** The host chooses 4, 6 or 8 seats. People take the first empty seat as they join; the host can add computer players, and empty seats get computer players when the game starts. Two people with the same name are told apart by a number (Lee, Lee 2).
- **Teams.** Before the start, the room shows the two teams (seats 1, 3, 5, 7 against 2, 4, 6, 8). The host can swap any two seats, empty ones too, with Move and Here, to choose who plays with whom.
- **The host.** Only the host chooses the settings, starts, pauses and starts a new game. If the host leaves, the role passes to another person.
- **Leaving.** Before the start, leaving gives up the seat. During the game, a person who leaves or loses their connection is shown as away; once a turn of theirs has run out, a computer player moves for them at once, until they come back (with the link, or by reloading the page: the device keeps the seat's key).
- **Online only.** Rules and the start window don't pause an online game; reactions open from 😊; a chime sounds when it's your turn and when a hand ends (Sound under ⋯); the screen stays on during the game where the browser allows it (on https).
- **Settings.** Before the start, the host chooses the meld setting (Proposed or By hand) and the computer players' level.
- **Turn clock.** A minute for a bid or a card, and two minutes for each of the bid winner's decisions (trump, calling, burying) and for declaring meld, which everyone does at once. When the time runs out, a computer player moves for them; for meld, that means declaring the best meld.
- **Computer players** wait half a second before each move, and each bid is shown for half a second, so it's clear who did what; a finished trick stays on the table for 2 seconds.
- **Between hands.** Players mark themselves ready, and the next hand starts when everyone is, or after 45 seconds, since there is a lot to read at the end of a hand.

## Screens

1. **Home:** your name, Create a Game and Join Game, and Practice with 4, 6 or 8 players and the meld setting; a short "How to play"; installing; the credits ("Northern Pinochle is Pinochle as the Jarecki family plays it", and "Web version built by Lakshmi N. Bairavasundaram and Jessica L. Jarecki"; others who help design it will be added).
2. **Room:** the code, Copy Link and Share, the seats in two teams, the meld setting and level, and for the host Add Computer Player, Swap, the settings and Start Game.
3. **Table:**
   - your hand along the bottom, sorted by suit. On a phone, 20 cards make two overlapping rows, so every card's corner stays readable;
   - the other players around you, coloured by team, each with their bid or pass;
   - during the bidding: the current bid and its bidder in the middle, and each bid as it is made ("(4) Cleo raises the bid by 1 to 102"), shown for half a second before the next turn; the bids you may make (up to 10 more), Raise and Pass, and Pass; and "Bid for me up to N", which bids for you (by the least raise over the other team) until the next raise would pass N or your team has the bid, then hands back to you. While no person has a decision to make in the bidding, the waits are short;
   - the blind, face up, after the bidding;
   - for the bid winner: choosing trump, then calling (the combinations a call would complete, with the card to call), and after the meld, burying (tap 4 cards outside your meld and calls; the game tells the table how many are trump, and the status line over the cards says so during the first trick);
   - declaring meld: your combinations as a list, each with its cards and points, and the total. With Proposed, the list starts with the game's proposal; × takes a combination out, and Add lets you tap cards to make one, which the game names if the cards make a combination. With By hand, the list starts empty. Declare sends it;
   - the meld: once everyone has declared, a window shows each player's meld cards (the bid winner's with the cards shown for a call) and points by team, and what the bid winner's team needs in tricks; the game waits until every person has closed it. While the bid winner buries, the Meld button shows it again. Meld isn't shown on the table during the tricks, only in the end-of-hand results;
   - names carry the seat number and a dot in the team's colour ("(4) Cleo"), and the game starts with a window saying which seat you're in and who is on each team;
   - the trick in the middle, with the trump coin;
   - the two team scores and the bid; still to come, each team's points so far in the hand;
   - Rules, Pause, and Concede and Quit under ⋯; with online play, the turn clock, reactions and sound.
4. **End of hand:** the buried cards, and for each team its meld, buried cards and trick points, whether the bid was made, and the new scores.
5. **Game over:** the winning team, the final scores, and Play Again.

Eight players and a 20-card hand are the hardest fit on a phone. The phone layout comes first and is tried with the most players before the larger screens are done.

## Hosting

The same server runs in two places. It serves the web app as well as the games, so the game's address is the server's.

**On a Mac, for the Wi-Fi.** `npm start` builds the web app and serves it to anyone on the same Wi-Fi, at an address like `http://192.168.1.180:3000` that it prints (`npm run dev:wifi` does the same with live reloading, on port 5174). The Mac must stay awake while games are played, and macOS asks once to allow incoming connections. The page isn't secure (http), so the phone's share sheet and keeping the screen awake don't work there.

**On Render, for everyone.** At https://northern-pinochle.onrender.com, on Render's free plan in Oregon, which needs no credit card and runs the server unchanged. The service:
- builds with `npm ci && npm run build` and starts `npm run serve` (the server with `--public`, on the port Render gives in `PORT`), using the Node version in `.node-version`;
- has `PINOCHLE_TRUST_PROXY=1` set, and its health check at `/health`;
- puts each change merged into main live, which restarts the server and ends games in progress.

`render.yaml` records these settings: New > Blueprint with this repository makes the service from it. If the service is changed by hand in Render's dashboard, the file must be changed to match.

**Render's free plan.**
- The server sleeps after 15 minutes with no incoming traffic, and the next visitor waits about a minute for it to wake. Moves count as traffic, and every open game page also sends a ping every 4 minutes, so a paused game or a waiting room doesn't let it sleep and lose the game.
- 750 free hours a month, shared by every free service in the account. This account has another free service, and one service awake all month uses about 720 hours; since each sleeps when no one is playing, together they should stay well inside the hours. Render's dashboard shows the hours used. If they ever run out, the services stop until the month ends, and the choice would be to serve both from one service or pay for one.
- Render may restart a free service at any time, which ends games in progress.
- Render runs Cloudflare in front of the server.

**Checking a new host.** The limits per address only work if the server counts each device's real address, and a device must not be able to claim another one. A hosting service passes the address on in headers, and services differ, so do this check on a new host before relying on the limits, and again if the host changes how it works:
1. Deploy with `PINOCHLE_TRUST_PROXY=1` and `PINOCHLE_LOG_ADDRESSES=1`. The server's startup lines must say "reading addresses from X-Forwarded-For" and "Logging each connection's address headers"; if they don't, the settings weren't applied.
2. Open the game on two devices on different networks (for example a laptop on Wi-Fi and a phone on mobile data). In the server's log, each `connection:` line must be "counted as" that device's real address, and the two devices must differ.
3. Run `npm run check:host -- <the game's address>`. It connects with fake addresses (198.51.100.x) in `X-Forwarded-For`, `X-Real-IP`, `True-Client-IP` and `CF-Connecting-IP`, one at a time. Every resulting `connection:` line must be counted as the computer's real address, never a fake one; a connection the host refuses is fine too.
4. If a check fails, change `clientAddress` in `packages/server/src/limits.ts` to read the header the host does control, and check again.
5. Remove `PINOCHLE_LOG_ADDRESSES`, so the log stops recording players' addresses.

Render passed this check in December 2026, for the other service in the same account: Render adds the real address at the end of `X-Forwarded-For` (a fake one sent by a device stays in front of it, and the server counts only the last), replaces a fake `True-Client-IP`, and Cloudflare refuses a fake `CF-Connecting-IP`.

**Installing to the home screen.** The game can be put on a phone's home screen and opened like an app, in its own window without the browser's bars: `manifest.webmanifest` gives its name, icons (the pinochle, Q♠ and J♦, on the green table; `icon.svg`, drawn to PNG by `npm run icons -w @pinochle/web`) and colours. A service worker (`sw.js`) keeps only an offline page, shown when there's no connection; the game itself always comes from the server, so a new version shows up at once. The start screen offers it: Chrome (Android and computers) gets an Install button, an iPhone the hint "Share, then Add to Home Screen", and nothing shows once it is installed. Installed on an iPhone, the page goes under the status bar, and the layout keeps clear of it.

## Phases

1. **The rules engine and meld, with tests.** Then the Standard computer players, and a practice game in the browser against them, to try the rules early.
2. **Online on the Wi-Fi.** The server and rooms, with teams. Built.
3. **Online anywhere, and polish.** Hosting on Render and installing to the home screen are built; the rest is polish from playing it.
4. **Strong computer players.** Measured against Standard. Built, before phase 3.

An app-store version may follow later.

## Working on it

Node.js is needed, the version in `.node-version`. In the repository folder:
- `npm install` once, to fetch the tools;
- `npm run dev` to run the game server with live reloading, at http://localhost:5174, for practice games and online games on this computer; `npm run dev:wifi` to also let phones on the same Wi-Fi join (it prints the address to open, like http://192.168.1.180:5174). For a practice game, adding `?seed=123` to the address deals the same game again, and `?fast` makes the computer players move at once;
- `npm start` to build the app and run the server for the Wi-Fi without live reloading, at port 3000;
- `npm run check` to check the types and run the tests (a few seconds);
- `npm run check:host -- <address>` to check a new host passes on devices' addresses (see "Checking a new host");
- `npm run test:e2e` to play through practice hands and online games in browsers, on computer and phone sizes, with their own quick server on port 3100 (`npx playwright install chromium` once first); `npm run check:all` runs everything (the server's tests serve the built app, so `npm run build` once first);
- `npm run measure -w @pinochle/bots` to measure the computer players in simulated games (see COMPUTER-PLAYERS.md).

## Testing

- unit tests for the engine, with the meld tests above, and for every phase of a hand: bidding (raises of 1 to 10, raise and pass, everyone passing), the blind, trump, calling (only for a combination missing just the called cards, a second call for the same or another combination, who is asked, the second call with 8 players, running out of teammates), declaring meld at the same time, burying (only cards outside the meld and the calls, even a call no one answered; the number of trump told), legal cards, who wins a trick with identical cards, scoring (the last-trick bonus of 2, 3 or 4, bids made and set, a team that takes no trick, both teams reaching the winning score), conceding, and the deal passing to the left;
- thousands of simulated games between computer players, for 4, 6 and 8 players, checking that every move is legal, every card is dealt once and scores add up;
- views never contain hidden cards;
- tests of the timing, the messages, the rooms (seats, teams and swaps, the host's role, leaving and coming back, a whole game with turns running out) and the server over real connections;
- end-to-end tests in the browser, on computer and phone sizes, through whole practice and online games.

