# Northern Pinochle: computer players

How the computer players decide what to do. There are two levels, **Standard** and **Strong**. Standard is built (`packages/bots/src/index.ts`); Strong is still the plan, to be rewritten to describe it as it is once it exists, with how strong it turned out to be. The rules they follow are in [RULES.md](RULES.md), and how they fit into the program in [DESIGN.md](DESIGN.md).

## What a computer player knows

A computer player is given only what a person in its seat would see: its own cards, the bids and passes, the blind once it's turned up, the trump suit, the calls and who produced each called card, everyone's meld once it's laid out, how many trump the bid winner buried, the cards played so far, and the scores. It never sees other players' hands or the buried cards, so it can't cheat. From that it must return one of the moves the rules allow.

Each game has one level for all its computer players, chosen in Practice or by the host of a room. A computer player that moves for a person whose time ran out plays at the same level.

## What a hand is worth

Both levels value a hand in two parts.

**Meld** is exact: the engine's `bestMeld` gives it for any trump suit. Before the bidding, a player doesn't know trump, so it works out its meld for each suit it might name, and, if it wins the bid, what the blind might add.

**Trick points** are an estimate. All the trick points in a hand are the counters (each A, 10 and K) plus the last-trick bonus:

| Players | Counters | Last trick | In all |
|---|---|---|---|
| 4 | 48 | 2 | 50 |
| 6 | 72 | 3 | 75 |
| 8 | 96 | 4 | 100 |

A team that holds the stronger cards takes more than half of these. A player's share is estimated from its Aces (an Ace led first wins its suit unless trumped, since identical cards lose to the one played first), its length and strength in trump, and its counters that can be made safe.

**What a teammate brings.** By custom, a raise and pass of about a tenth of a player's meld tells their teammates how much meld they bring. Both levels signal this way, and read a teammate's raise and pass as ten times that much meld. A teammate who didn't signal is judged by what they did: one who bid brings some meld, one who passed without bidding brings little, and one who hasn't bid yet is taken to bring little too. In simulated games, the bid winner's teammates brought about 14 to 20 points of meld when they had bid or signalled, and 5 to 8 when they had passed or not yet bid.

**Bids are made.** Both levels bid so that their team makes the bid at least 9 times in 10. Going set costs the whole bid, while a bid that is made scores everything the team took, so there is little to gain from bidding high.

## Standard

Rules of thumb, simple enough to check by reading the code.

**Bidding.** Its team's likely total is its best meld over the four suits, what a call is likely to add, what its teammates bring (as above), a little for the blind, and a share of the trick points by the table above, adjusted by a margin measured in simulated games (it goes 3 to 18 points above, since teammates' signals report only the meld they can count on). What a call adds is the meld gained by the best card it could call, times the chance that a teammate holds a copy: about 7 in 10 with 4 players for a card with three copies out, and almost certain with 8.

It bids as part of a team, so that one teammate carries the bidding:
- A hand is *ordinary*, *strong* (its best call would add 60 or more, or it holds 60 meld already) or *very strong* (with its best call it would have 150 meld, a double run).
- A strong hand raises by 2 and a very strong one by 3 (opening 2 or 3 above the lowest bid), to tell its teammates. It jumps once, and only while a teammate is still in to be told; after that, and as the last of its team, it raises by 1.
- An ordinary hand raises by 1.
- A player steps aside for a teammate still in who has bid showing a hand at least as strong: a hand that needs a 30 call drops out for another bidder, and a strong hand for a teammate who jumped by 3. It outbids a teammate only to take over with a stronger hand.
- The last of a team still bidding raises toward its limit: by 5 while the bid is 15 or more below it, so the bidding gets there quickly, then by 1.
- Dropping out, a player with meld raises and passes. A raise of exactly 3 and pass means a double pinochle (used when it is most of the player's meld, up to 44 in all), so the bid winner doesn't call for a Q♠ or J♦: giving one up would cost that teammate 26. Otherwise the raise is 1 for each 10 points of meld it can count on whoever names trump (the least it would have with a suit other than its favourite as trump), and 2 instead of 3. A run or trump marriages it would have only with its own trump don't count, since a teammate will name trump.

**Trump.** The suit that gives the most meld plus trick strength (its length in the suit and its high cards in it).

**Calling.** The call that adds the most meld, if it adds at least 10, counting that the cards it shows for the call can't then be buried. Calling just to complete a marriage (2 points, 4 in trump) isn't worth the risk of taking a card out of a teammate's more valuable meld, so it isn't made, nor counted on when bidding.

**Meld.** Its best meld.

**Burying.** Of the cards it may bury (outside its meld and its calls), it buries counters it is likely to lose, such as a 10 or K without the Ace of its suit, then low cards of short suits, so it may run out of a suit and trump it. It buries trump only if it has nothing else to bury.

**Leading.** It cashes Aces outside trump first, then leads from its longest suit outside trump. It leads trump only once nothing else is safe.

**Following.** Within what the rules allow:
- If a teammate is winning the trick and no one after can beat them, it plays a counter.
- If it can win the trick and the trick has counters in it, it wins with its cheapest winning card.
- Otherwise it plays its lowest card, keeping counters back.

## Strong

Strong counts cards, and Northern Pinochle gives it a lot to count.

### What it works out

- **The unseen cards.** Every copy of every card is accounted for: its own hand, the blind, the cards played, and the cards everyone showed in meld. What's left is unseen, in other players' hands or buried.
- **Who holds what.** Meld shows many of each player's cards, so Strong knows, for example, that an opponent who melded Aces around still holds an Ace of each suit until they play it. The bid winner said how many trump they buried.
- **What players can't hold.** The rules of play give a lot away. A player who doesn't follow suit has none of that suit; one who doesn't trump then has no trump; one who follows without beating the trick (when it wasn't trumped) has no higher card of the suit; one who trumps without beating a trump has no higher trump.
- **How likely a card is to win.** From those, the chance that the players still to play in a trick can beat it, and the chance it would win if led later.

### Bidding

As Standard, but with a closer estimate of trick points: counting how many of each card exist, its Aces are worth more when it holds several copies, and its 10s and Kings less when Aces of the suit are left for others. It takes into account the bids already made: an opponent's raise and pass signals meld on the other team, and a teammate's tells it how high its team can go. It may stretch a little to win the bid when its meld depends on naming trump, as long as its bids are still made at least 9 times in 10.

### Leading

Strong avoids leading trump. It leads trump only when the count shows that drawing trump will bring its team more trick points: for example, when its team holds most of the trump left and has winners in other suits that opponents could otherwise trump. Otherwise it leads:
- cards that are sure to win: a led Ace beats every other Ace of its suit, since the first played wins, so an Ace wins unless someone out of the suit trumps it;
- toward a teammate's known strength, such as a suit where their meld showed Aces;
- a suit its teammate is out of and can trump, so the teammate takes the trick, unless an opponent playing after them is out of it too and can trump higher.

It keeps a high trump back, where it can, to take the last trick and its bonus.

### Following

- When its teammate is sure to win the trick, it gives counters, its 10s and Kings first.
- When it can win a trick worth taking, it wins with the cheapest card that is likely enough to hold, counting the players still to play.
- When an opponent is sure to win, it plays its lowest card, and no counters.
- Toward the end of a hand, it plays to take the last trick when it can.

### Calling and burying

It calls for the card that adds the most meld, weighed by the chance a teammate holds it (from the number of unseen copies). It buries counters that are likely to be lost, keeps the cards it needs to lead and to take the last trick, and avoids burying trump, since the table is told how many it buried.

It also buries to make itself **short in a side suit**. It picks the side suit it holds fewest of (outside its meld and its Aces) and buries all of it, or as much as it can, so that it runs out of that suit early and can trump it soon, taking those tricks and their counters. Between two short suits it prefers the one whose cards are worth burying anyway (10s and Ks it would likely lose), and the one opponents are more likely to lead. Once out of the suit, it remembers that it can trump that suit when deciding what to keep for the tricks.

## How they are measured

`npm run measure -w @pinochle/bots` plays thousands of games between computer players with fixed seeds, for 4, 6 and 8 players, and reports:
- how often the bid is made, and by how much bids are missed;
- the average meld, trick points and scores of a hand, and how many hands a game takes;
- with Strong on one team and Standard on the other, how often each team wins.

Standard players, against each other (400 games for each number of players):

| Players | Bids made | Average bid | Hands a game |
|---|---|---|---|
| 4 | 92% | 75 | 6 |
| 6 | 92% | 115 | 9 |
| 8 | 93% | 150 | 7 |

Counting the called card raised the average winning bids by about a fifth, to nearer what people bid. Bidding as a team (one teammate carries the bidding, and signals report only the meld a player can count on) lowered them again, until the margin was measured anew. They still stay below what the bid winner's team makes (by 50 to 75 points on average), because each player stops raising once it is ahead, and the bid is set by the second-best hand at the table.

A change to a computer player is kept only if it does better over enough games to rule out luck. The aim for both levels is to make the bid at least 9 times in 10; for Strong, also to beat a Standard team clearly.

## Ideas for later

- Strong reading the bidding in more detail, such as a teammate who keeps raising without signalling.
- Strong choosing between calling and not calling by its effect on trick points as well as meld.
- Easier levels for new players, such as a Beginner who bids cautiously and plays its highest card.
