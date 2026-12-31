# Northern Pinochle: design

How the Northern Pinochle web game will be built. The game itself is described in [RULES.md](RULES.md). So far the rules engine (`packages/engine`) and the Standard computer players (`packages/bots`) are built; the rest is the plan, and this document will be rewritten to describe the program as it is once it exists.

The plan follows the Weirdy card game, whose program already does most of what this one needs: rooms with codes and links, coming back after a dropped connection, computer players in any seat, the turn clock and pause, reactions, limits per address, hosting, and installing to the home screen. What is new here is the game itself: teams, a long auction, the kitty, calling, meld and burying, and hands of up to 20 cards.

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
10. The look is clean and simple, like Weirdy's: classic cards drawn in code on a green table.

## Starting from Weirdy

The new repository starts as a copy of Weirdy's structure and of the parts that don't depend on the game, adapted where they do. The two games then go their own ways: a shared library would tie every change in one game to the other, for little gain with two games.

| Package | Comes from Weirdy | New or changed |
|---|---|---|
| `packages/engine` | Seeded shuffling, the shape of the functions | Everything else: the cards, the auction, kitty, trump, calling, meld, burying, tricks and scoring |
| `packages/bots` | The idea of a player that sees only its view | New players for bidding, calling, burying and play |
| `packages/table` | Game timing: computer players' moves, showing a finished trick, the turn clock, pause, readiness for the next hand | More kinds of turn, with their own clocks |
| `packages/protocol` | The message checks, names, codes, reactions | The moves of this game; seats and teams |
| `packages/server` | Rooms, seat keys, coming back, limits per address, check-ins, health check, serving the app | Starting only with 4, 6 or 8 seats; choosing teams |
| `packages/web` | Home, Room, the connection to the server, sounds, screen awake, installing, the card faces | The table for up to 8 players, a hand of 20 cards, bidding, calling, meld and burying, team scores |

The same tools as Weirdy: TypeScript, npm workspaces, Vitest, React and Vite, Playwright, Node.js.

## Rules engine

As in Weirdy, a set of functions over a game state that never change a state in place:
- `newGame(players, options)`: seats 4, 6 or 8 players, picks the first dealer at random and deals.
- `legalActions(state, seat)`: what that seat may do now.
- `apply(state, seat, action)`: the state after that move, or why it isn't allowed.
- `view(state, seat)`: what that seat may see.
- `bestMeld(cards, trump)`: the best meld a set of cards makes, and `checkMeld(cards, trump, meld)`: whether a declared meld is allowed, and its points (see "Meld").

**Seats and teams.** Seats are numbered in playing order, so "to the left" is the next seat. Even seats are one team and odd seats the other, so teammates alternate. "The teammate to the right" is two seats back.

**Cards.** Each card has a suit, a rank (A, 10, K, Q, J, 9) and a copy number, so identical cards can still be told apart. Each player brings one deck of A to J; with 6 or 8 players, one 9 of each suit is added. That makes 80, 124 or 164 cards, dealt 19 or 20 each, with 4 left as the kitty.

**The phases of a hand:**
1. **Bidding.** Each turn is a raise of 1 to 10 (the first bid: the lowest bid, up to 10 more), a raise and pass, or a pass. Players who passed are skipped. When all but one have passed, that player wins the bid; if everyone passes without a bid, the dealer wins it at the lowest bid.
2. **Kitty.** The 4 kitty cards are shown to everyone and join the bid winner's hand. This needs no move.
3. **Trump.** The bid winner names a suit.
4. **Calling.** The bid winner either calls a card for a combination they hold all the other cards of, or calls nothing. With 8 players, a second call may follow: for the same combination if it was missing two cards, or for another one if the first was complete. The engine finds the teammate who must produce each card, asking to the right as the rules say, so no one else needs to move.
5. **Meld.** Every player declares their meld at the same time, and all of it is laid out for the table once everyone has declared (see "Meld"). The bid winner must leave at least 4 cards out of theirs.
6. **Burying.** The bid winner picks 4 cards outside their meld to bury. The table is told how many are trump; the cards themselves are shown at the end of the hand.
7. **Tricks.** The bid winner leads. A card is legal if it follows the rules in RULES.md: follow suit and beat the highest card of that suit unless the trick has been trumped; otherwise trump, beating the highest trump if possible; otherwise anything.
8. **Scoring.** After the last trick, each team's points are added up as in RULES.md, with the bonus for the last trick. If a team reaches 1000, the game is over.

**Conceding.** At any time, a player may vote for their team to concede, or take their vote back. When a majority of a team's players have voted, the team concedes and the game ends.

**Randomness.** Seeded, as in Weirdy: real games use an unpredictable seed, tests a fixed one, so a reported deal can be replayed.

## Meld

The meld is the hardest part of the rules to get right, so it gets its own module and the most tests.

**Declaring meld.** Each game has a meld setting, chosen by the host (or on the Practice screen):
- **Proposed** (the default): the game proposes each player's best meld. The player can declare it as it is, or adjust it first: take combinations out, or add ones of their own.
- **By hand:** players build their meld themselves, from nothing, as at a real table, where meld can be missed.

Either way, a declared meld is a list of combinations, each with the exact cards in it. The engine checks it: every combination must be one in the table in RULES.md, made of cards the player holds (or the bid winner's called cards), with no card used in two combinations that the restrictions keep apart, and the bid winner must leave at least 4 cards out. A player can declare less than they hold, but never more. Computer players always declare their best meld.

**Finding the best meld.** Most combinations can share cards, so the best meld is found by choosing only what conflicts:
- **Runs** use trump A, 10, K, Q, J; their K and Q can't also make marriages.
- **Roundhouses** use K and Q of every suit; their cards can't be in arounds or marriages, but they can be in a run.
- Everything else (marriages, pinochles, arounds, the trump 9) takes what's left, as many as it can.

So the module tries every number of runs and every number of roundhouses the cards allow (at most a handful of each), scores what's left for each, and keeps the best. Holdings bigger than the table's biggest combination score as that combination plus the rest, as RULES.md says.

The result lists each combination and the cards in it, in the same form as a declared meld, so it can be proposed, adjusted and checked. It marks the called cards in the bid winner's meld, and leaves them out of their owners' meld. For the bid winner, it keeps at least 4 cards out, leaving out whatever costs the least meld.

Tests check every combination in the table, every restriction, the shared cards the rules allow (a Q♠ in a marriage, Queens around and a pinochle), holdings bigger than the table, the called cards, the check of declared melds (each restriction broken on purpose must be refused), and compare the module with a slow search over every way of grouping the cards, on thousands of random hands.

## Computer players

A computer player is given only its view, never the full state, and returns one of the legal actions: a bid, trump, a call, its meld, the cards to bury, or a card to play. There are two levels, and each game has one level for all its computer players, also used to move for a person whose time runs out:
- **Standard** uses rules of thumb: it bids from its meld and the counters it holds, takes tricks that have counters in them, and gives counters to a teammate who is winning a trick.
- **Strong** counts cards. Everyone's meld is shown before the tricks, so it knows many of the cards in other players' hands, as well as the kitty, the called cards and how many trump were buried. It works out how likely each card is to win, and leads trump only when drawing trump will clearly bring its team more trick points.

[COMPUTER-PLAYERS.md](COMPUTER-PLAYERS.md) describes both levels in full and how they are measured. Standard comes first, in phase 1; Strong follows once Standard plays sound games. A computer player never starts a concession, but votes with the people on its team (so in a practice game, conceding ends the game).

## What each player sees

- their own cards;
- how many cards each other player holds;
- the bids so far and who has passed;
- the kitty, once it's turned up;
- the trump suit, the calls and who produced each called card;
- everyone's meld, once everyone has declared it (before that, only who has declared);
- how many trump the bid winner buried;
- the cards played in the current trick, the tricks each team has taken, and the scores;
- at the end of the hand, the buried cards.

A view never includes other players' cards, the kitty before it's turned up, or the buried cards before the end of the hand (only the bid winner sees them earlier).

## Online play

As in Weirdy: rooms with a 4-character code and a link; a seat key for coming back; the WebSocket connection, check-ins and reconnecting; reactions; games kept in memory; the same fair-play checks and limits per address.

What changes:
- **Starting.** The host can start with 4, 6 or 8 seats, filling empty ones with computer players.
- **Teams.** Before the start, the room shows the two teams. The host can swap two seats, to choose who plays with whom.
- **Settings.** Before the start, the host chooses the meld setting (Proposed or By hand) and the computer players' level.
- **Turn clock.** A minute for a bid or a card, and two minutes for each of the bid winner's decisions (trump, calling, burying) and for declaring meld, which everyone does at once. When the time runs out, a computer player moves for them, as in Weirdy; for meld, that means declaring the best meld.
- **Between hands.** Players mark themselves ready, and the next hand starts when everyone is, or after 45 seconds (a hand has more to read than Weirdy's).

## Screens

1. **Home:** your name, Create a Game and Join Game, and Practice with 4, 6 or 8 players and the meld setting, as in Weirdy; a short "How to play"; installing; the credits ("Northern Pinochle is Pinochle as the Jarecki family plays it", and "Web version built by Lakshmi N. Bairavasundaram"; people who help design it will be added).
2. **Room:** the code, Copy Link and Share, the seats in two teams, the meld setting and level, and for the host Add Computer Player, Swap, the settings and Start Game.
3. **Table:**
   - your hand along the bottom, sorted by suit. On a phone, 20 cards make two overlapping rows, so every card's corner stays readable;
   - the other players around you, coloured by team, each with their bid or pass;
   - during the bidding: the current bid and its bidder, buttons for +1 to +10, Raise and Pass, and Pass;
   - the kitty, face up, after the bidding;
   - for the bid winner: choosing trump, then calling (the combinations a call would complete, with the card to call), and after the meld, burying (tap 4 cards outside your meld; the game tells the table how many are trump);
   - declaring meld: your combinations as a list, each with its cards and points, and the total. With Proposed, the list starts with the game's proposal; × takes a combination out, and Add lets you tap cards to make one, which the game names if the cards make a combination. With By hand, the list starts empty. Declare sends it;
   - the meld: each player's combinations, laid out once everyone has declared, and kept a tap away during the tricks;
   - the trick in the middle, with the trump coin;
   - the two team scores, the bid, and each team's points so far in the hand;
   - the turn clock, reactions, Pause, Rules, sound, and Concede, as in Weirdy.
4. **End of hand:** the buried cards, and for each team its meld, buried cards and trick points, whether the bid was made, and the new scores.
5. **Game over:** the winning team, the final scores, and Play Again.

Eight players and a 20-card hand are the hardest fit on a phone. The phone layout comes first and is tried with the most players before the larger screens are done.

## Hosting

The game can run on the Mac for the Wi-Fi, and then on Render's free plan, as Weirdy does, at its own address (for example northern-pinochle.onrender.com).

It uses the same Render account as Weirdy. Render's free plan gives 750 hours a month in all, shared by every free service in the account, and one service awake all month uses about 720 of them. Each game's server sleeps after 15 minutes without visitors, so together they should stay well inside the hours; Render's dashboard shows the hours used. If they ever run out, the services stop until the month ends, and the choice would be to serve both games from one service or pay for one.

## Phases

1. **The rules engine and meld, with tests.** Then the Standard computer players, and a practice game in the browser against them, to try the rules early.
2. **Online on the Wi-Fi.** Weirdy's server and rooms, with teams.
3. **Online anywhere, and polish.** Hosting, the phone layouts for 8 players, sounds, installing to the home screen.
4. **Strong computer players.** Measured against Standard, as in Weirdy. This can come before phase 3 if the practice game is played a lot.

Weirdy's planned app-store phase would apply to this game too, later.

## Working on it

Node.js is needed, the version in `.node-version`. In the repository folder:
- `npm install` once, to fetch the tools;
- `npm run check` to check the types and run the tests (a second or two);
- `npm run measure -w @pinochle/bots` to measure the computer players in simulated games (see COMPUTER-PLAYERS.md).

## Testing

As in Weirdy:
- unit tests for the engine, with the meld tests above, and for every phase of a hand: bidding (raises of 1 to 10, raise and pass, everyone passing), the kitty, trump, calling (only for a combination missing just the called cards, a second call for the same or another combination, who is asked, the second call with 8 players, running out of teammates), declaring meld at the same time, burying (only cards outside the meld, the number of trump told), legal cards, who wins a trick with identical cards, scoring (the last-trick bonus of 2, 3 or 4, bids made and set, a team that takes no trick, both teams reaching 1000), conceding, and the deal passing to the left;
- thousands of simulated games between computer players, for 4, 6 and 8 players, checking that every move is legal, every card is dealt once and scores add up;
- views never contain hidden cards;
- the timing, messages and server tests carried over from Weirdy, with the new moves;
- end-to-end tests in the browser, on computer and phone sizes, through whole practice and online games.

