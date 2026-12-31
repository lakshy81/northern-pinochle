/** A dot in the team's colour: blue for your team, red for the other. */
export function TeamDot({ us }: { us: boolean }) {
  return <span className={us ? "team-dot us" : "team-dot them"} aria-label={us ? "Your team" : "Their team"} role="img" />;
}

