import { type Card, type Suit, SUITS, cardId } from "@pinochle/engine";
import { CardFace } from "./CardFace";

interface Props {
  cards: readonly Card[];
  trump: Suit | null;
  /** Cards that can be tapped now, and what tapping does. */
  tappable: ReadonlySet<string>;
  onTap: (id: string) => void;
  /** Cards that are lifted: chosen to bury, or for a combination. */
  selected: ReadonlySet<string>;
  /** Cards greyed out, for example ones you may not play. */
  dimmed: ReadonlySet<string>;
}

/**
 * Your cards, sorted by suit, in two rows: spades and hearts above, diamonds and clubs below.
 * Each row's cards overlap as much as they need to fit the screen (see .hand-row in styles.css).
 */
export function Hand({ cards, trump, tappable, onTap, selected, dimmed }: Props) {
  const rows: Suit[][] = [SUITS.slice(0, 2), SUITS.slice(2)];
  const longest = Math.max(...rows.map((suits) => cards.filter((c) => suits.includes(c.suit)).length), 1);
  return (
    <div className="hand" aria-label="Your cards" style={{ "--n": longest } as React.CSSProperties}>
      {rows.map((suits) => {
        const row = cards.filter((c) => suits.includes(c.suit));
        if (row.length === 0) return null;
        return (
          <div className="hand-row" key={suits.join()}>
            {row.map((card, i) => {
              const id = cardId(card);
              const newSuit = i > 0 && row[i - 1]?.suit !== card.suit;
              const classes = [newSuit ? "new-suit" : "", selected.has(id) ? "selected" : ""].filter(Boolean).join(" ");
              return (
                <CardFace
                  key={id}
                  card={card}
                  {...(classes ? { className: classes } : {})}
                  disabled={dimmed.has(id)}
                  trump={card.suit === trump}
                  {...(tappable.has(id) ? { onClick: () => onTap(id) } : {})}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
