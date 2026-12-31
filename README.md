# Northern Pinochle

A team trick-taking card game for 4, 6 or 8 players. Bid how many points your team will make, score meld for the combinations in your hands, then take tricks for the rest. The first team to 500 points wins (1000 with 6 or 8 players).

Pinochle is a popular card game. Northern Pinochle is Pinochle as the Jarecki family plays it.

## Credits

- **Northern Pinochle** is Pinochle as the Jarecki family plays it.
- **Web version built by** Lakshmi N. Bairavasundaram and Jessica L. Jarecki.

## The game in brief

- Two teams sit in alternating seats. Cards run A, 10, K, Q, J, 9 in every suit, from one deck of A to J per player (plus a single 9 of each suit with 6 or 8 players), so most cards appear several times.
- Everyone gets 19 or 20 cards, and 4 are left over as the blind.
- Players bid, going around until all but one have passed. The bid winner takes the blind, names trump, and may call for a card from a teammate.
- Everyone lays out meld: runs, marriages, pinochles, arounds, roundhouses and the trump 9. The bid winner then buries 4 cards, saying how many are trump.
- In the tricks, follow suit and beat the trick if you can, otherwise trump. Each A, 10 and K taken is worth 1 point, and the last trick is worth 2 more (3 with 6 players, 4 with 8).
- The bid winner's team scores what it made if it reaches its bid and takes a trick, and otherwise loses the bid. The other team scores its meld and tricks if it takes a trick.

The full rules are in [RULES.md](RULES.md).

## Playing it

Play at **https://northern-pinochle.onrender.com**, on a phone or computer: Create a game, share the code or link, and choose the teams; or play a practice game against computer players. On a phone, the start screen shows how to put it on the home screen. After no one has played for a while, the first visit takes about a minute while the server wakes up.

To run it on a Mac for the Wi-Fi instead: with Node.js installed (the version in `.node-version`), in this folder: `npm install` once, then `npm run dev:wifi`. Open the address it prints (like http://192.168.1.180:5174) on phones and computers on the same Wi-Fi. `npm run dev` does the same for this computer only. See [DESIGN.md](DESIGN.md).

## Documents

- [RULES.md](RULES.md): the rules of the game.
- [DESIGN.md](DESIGN.md): the plan for the web version, and how to work on it.
- [COMPUTER-PLAYERS.md](COMPUTER-PLAYERS.md): how the computer players decide what to do, at two levels (Standard is built; Strong is planned).
