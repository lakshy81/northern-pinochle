# Northern Pinochle: computer players

How the computer players will decide what to do. There are two levels, **Standard** and **Strong**. Nothing is built yet: this is the plan, to be rewritten to describe the players as they are once they exist, with how strong they turned out to be. The rules they follow are in [RULES.md](RULES.md), and how they fit into the program in [DESIGN.md](DESIGN.md).

## What a computer player knows

A computer player is given only what a person in its seat would see: its own cards, the bids and passes, the kitty once it's turned up, the trump suit, the calls and who produced each called card, everyone's meld once it's laid out, how many trump the bid winner buried, the cards played so far, and the scores. It never sees other players' hands or the buried cards, so it can't cheat. From that it must return one of the moves the rules allow.

Each game has one level for all its computer players, chosen in Practice or by the host of a room. A computer player that moves for a person whose time ran out plays at the same level.

## What a hand is worth

Both levels value a hand in two parts.

**Meld** is exact: the engine's `bestMeld` gives it for any trump suit. Before the bidding, a player doesn't know trump, so it works out its meld for each suit it might name, and, if it wins the bid, what the kitty might add.

**Trick points** are an estimate. All the trick points in a hand are the counters (each A, 10 and K) plus the last-trick bonus:

| Players | Counters | Last trick | In all |
|---|---|---|---|
| 4 | 48 | 2 | 50 |
| 6 | 72 | 3 | 75 |
| 8 | 96 | 3 | 99 |

A team that holds the stronger cards takes more than half of these. A player's share is estimated from its Aces (an Ace led first wins its suit unless trumped, since identical cards lose to the one played first), its length and strength in trump, and its counters that can be made safe.

**A teammate's signal.** By custom, a raise and pass of about a tenth of a player's meld tells their teammates how much meld they bring. Both levels signal this way, and read a teammate's raise and pass as about ten times that much meld.

## Standard

Rules of thumb, simple enough to check by reading the code.

**Bidding.** Its team's likely total is its best meld over the four suits, a teammate's signalled meld, and a share of the trick points by the table above. It raises while the bid is below that total, by the smallest step that keeps it ahead. If it won't bid again but has meld worth signalling, it raises and passes by a tenth of its meld (1 to 10).

**Trump.** The suit that gives the most meld plus trick strength (its length in the suit and its high cards in it).

**Calling.** The call that adds the most meld, if any.

**Meld.** Its best meld.

**Burying.** Of the cards outside its meld, it buries counters it is likely to lose, such as a 10 or K without the Ace of its suit, then low cards of short suits, so it may run out of a suit and trump it. It buries trump only if it has nothing else to bury.

**Leading.** It cashes Aces outside trump first, then leads from its longest suit outside trump. It leads trump only once nothing else is safe.

**Following.** Within what the rules allow:
- If a teammate is winning the trick and no one after can beat them, it plays a counter.
- If it can win the trick and the trick has counters in it, it wins with its cheapest winning card.
- Otherwise it plays its lowest card, keeping counters back.

## Strong

Strong counts cards, as Weirdy's Strong player does, and Northern Pinochle gives it much more to count.

### What it works out

- **The unseen cards.** Every copy of every card is accounted for: its own hand, the kitty, the cards played, and the cards everyone showed in meld. What's left is unseen, in other players' hands or buried.
- **Who holds what.** Meld shows many of each player's cards, so Strong knows, for example, that an opponent who melded Aces around still holds an Ace of each suit until they play it. The bid winner said how many trump they buried.
- **What players can't hold.** The rules of play give a lot away. A player who doesn't follow suit has none of that suit; one who doesn't trump then has no trump; one who follows without beating the trick (when it wasn't trumped) has no higher card of the suit; one who trumps without beating a trump has no higher trump.
- **How likely a card is to win.** From those, the chance that the players still to play in a trick can beat it, and the chance it would win if led later.

### Bidding

As Standard, but with a closer estimate of trick points: counting how many of each card exist, its Aces are worth more when it holds several copies, and its 10s and Kings less when Aces of the suit are left for others. It takes into account the bids already made: an opponent's raise and pass signals meld on the other team, and a teammate's tells it how high its team can go. It may stretch a little to win the bid when its meld depends on naming trump.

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

## How they will be measured

As in Weirdy, a script plays thousands of games between computer players with fixed seeds, for 4, 6 and 8 players, and reports:
- how often the bid is made, and by how much bids are missed;
- the average meld, trick points and scores of a hand, and how many hands a game takes;
- with Strong on one team and Standard on the other, how often each team wins.

A change to a computer player is kept only if it does better over enough games to rule out luck. The aim for Standard is sound play that makes about two bids in three; for Strong, to beat a Standard team clearly.

## Ideas for later

- Strong reading the bidding in more detail, such as a teammate who keeps raising without signalling.
- Strong choosing between calling and not calling by its effect on trick points as well as meld.
- Easier levels for new players, such as a Beginner who bids cautiously and plays its highest card.
