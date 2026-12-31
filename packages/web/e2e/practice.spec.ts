import { type Locator, type Page, expect, test } from "@playwright/test";

/** Taps a card in the hand by its top-left corner: on a phone the rest can be under the next card. */
const tap = (card: Locator) => card.click({ position: { x: 6, y: 10 } });

/** Starts a practice game from the start screen. */
async function start(page: Page, players: number, meld: "Proposed" | "By hand", seed: number, level: "Standard" | "Strong" = "Standard") {
  await page.goto(`/?fast&seed=${seed}`);
  await page.getByPlaceholder("Name").fill("Tester");
  await page.getByRole("button", { name: String(players), exact: true }).click();
  await page.getByRole("button", { name: meld, exact: true }).click();
  await page.getByRole("button", { name: level, exact: true }).click();
  await page.getByRole("button", { name: "Start practice" }).click();
  await expect(page.getByRole("dialog", { name: "Your seat" })).toContainText("You're in seat 1");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByLabel("Your cards")).toBeVisible();
}

/** Makes whatever move the screen asks for, simply. Returns false when the game is over. */
async function step(page: Page, options: { bid: boolean; nextHand?: boolean }): Promise<boolean> {
  if (await page.getByRole("dialog", { name: "Game over" }).isVisible()) return false;
  const meldShown = page.getByRole("button", { name: "On to the tricks" });
  if (await meldShown.isVisible()) {
    await meldShown.click();
    return true;
  }
  const next = page.getByRole("button", { name: "Next hand" });
  if (options.nextHand !== false && (await next.isVisible())) {
    await next.click();
    return true;
  }
  const bidding = page.getByRole("group", { name: "Your bid" });
  if (await bidding.isVisible()) {
    const first = bidding.locator(".amounts button").first();
    if (options.bid && (await first.isVisible())) {
      await first.click();
      await bidding.getByRole("button", { name: /^Raise to \d+ and pass$/ }).click();
    } else {
      await bidding.getByRole("button", { name: "Pass", exact: true }).click();
    }
    return true;
  }
  const trump = page.getByRole("group", { name: "Choose trump" });
  if (await trump.isVisible()) {
    await trump.getByRole("button").first().click();
    return true;
  }
  const calling = page.getByRole("group", { name: "Call a card" });
  if (await calling.isVisible()) {
    // Call the first card offered, if any.
    const offered = calling.locator(".call-list button").first();
    await ((await offered.isVisible()) ? offered : calling.getByRole("button", { name: /Call nothing|Go on/ })).click();
    return true;
  }
  const meld = page.getByRole("group", { name: "Your meld" });
  if (await meld.isVisible()) {
    await meld.getByRole("button", { name: /^Declare/ }).click();
    return true;
  }
  const bury = page.getByRole("group", { name: "Bury" });
  if (await bury.isVisible()) {
    const cards = page.getByLabel("Your cards").locator("button.card:not(.selected)");
    for (let i = 0; i < 4; i++) await tap(cards.first());
    await bury.getByRole("button", { name: "Bury" }).click();
    return true;
  }
  const playable = page.getByLabel("Your cards").locator("button.card:not(.disabled)");
  if (/Your (turn|lead)/.test((await page.getByRole("status").textContent()) ?? "") && (await playable.count()) > 0) {
    await tap(playable.first());
    return true;
  }
  await page.waitForTimeout(50);
  return true;
}

for (const [players, meld, bid] of [
  [4, "Proposed", true],
  [6, "By hand", false],
  [8, "Proposed", true],
] as const) {
  test(`a whole ${players}-player hand, meld ${meld}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await start(page, players, meld, players);
    const handOver = page.getByRole("dialog", { name: "End of hand" });
    // The test itself goes on to the next hand, so step mustn't.
    for (let i = 0; i < 5000 && !(await handOver.isVisible()); i++) await step(page, { bid, nextHand: false });
    await expect(handOver).toContainText(/bid \d+ and (made it|went set)/);
    await expect(handOver.locator("table tbody tr")).toHaveCount(2);
    await handOver.getByRole("button", { name: "Next hand" }).click();
    await expect(page.locator(".bar")).toContainText("Hand 2");
    expect(errors).toEqual([]);
  });
}

test("meld by hand: tapping cards adds a combination", async ({ page }) => {
  await start(page, 4, "By hand", 3);
  const meld = page.getByRole("group", { name: "Your meld" });
  for (let i = 0; i < 2000 && !(await meld.isVisible()); i++) await step(page, { bid: false });
  await expect(meld).toContainText("Your meld: 0 points");
  await expect(meld.getByRole("button", { name: "Add" })).toBeDisabled();
  await expect(meld.getByRole("button", { name: "Declare 0" })).toBeEnabled();
  // Tap a King and Queen of the same suit: they make a marriage, which Add puts in the meld.
  const hand = page.getByLabel("Your cards");
  for (const suit of ["Spades", "Hearts", "Diamonds", "Clubs"]) {
    const king = hand.getByRole("button", { name: `King of ${suit}` }).first();
    const queen = hand.getByRole("button", { name: `Queen of ${suit}` }).first();
    if (!(await king.isVisible()) || !(await queen.isVisible())) continue;
    await tap(king);
    await expect(meld).toContainText("not a combination yet");
    await tap(queen);
    await expect(meld).toContainText(`make marriage of ${suit.toLowerCase()}`);
    await meld.getByRole("button", { name: "Add" }).click();
    await expect(meld.locator(".meld-list li")).toHaveCount(1);
    await expect(meld).toContainText(/Your meld: [24] points/);
    await meld.getByRole("button", { name: /^Declare [24]$/ }).click();
    await expect(page.getByLabel("You", { exact: true })).toContainText(/Declared|Meld [24]/);
    return;
  }
  throw new Error("This deal has no marriage to test with: choose another seed");
});

test("conceding ends the game", async ({ page }) => {
  await start(page, 4, "Proposed", 1);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Concede" }).click();
  await page.getByRole("dialog", { name: "Concede" }).getByRole("button", { name: "Concede" }).click();
  await expect(page.getByRole("dialog", { name: "Game over" })).toContainText("Your team conceded.");
});

test("each bid is shown in the middle for a moment before the next player's turn", async ({ page }) => {
  await page.goto("/?seed=7");
  await page.getByPlaceholder("Name").fill("Tester");
  await page.getByRole("button", { name: "4", exact: true }).click();
  await page.getByRole("button", { name: "Start practice" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const bidding = page.getByRole("group", { name: "Your bid" });
  await bidding.waitFor({ timeout: 30_000 });
  const amount = bidding.locator(".amounts button").first();
  const bid = Number(await amount.textContent());
  await amount.click();
  await bidding.getByRole("button", { name: `Bid ${bid}`, exact: true }).click();
  // During the pause no one is highlighted and the bid is the status...
  await expect(page.getByRole("status")).toHaveText(/^You (open the bidding at|raise the bid by \d+ to) \d+\.$/);
  await expect(page.locator(".player.turn")).toHaveCount(0);
  await expect(page.getByLabel("The bid")).toContainText(String(bid));
  // ...then the next player bids, with your bid still shown below.
  await expect(page.getByRole("status")).toHaveText(/is bidding…$/);
  await expect(page.locator(".last-bid")).toHaveText(/^You /);
});

test("everyone's meld is shown with its cards, and the game waits for you to close it", async ({ page }) => {
  await start(page, 4, "Proposed", 2);
  const shown = page.getByRole("dialog", { name: "Everyone's meld" });
  for (let i = 0; i < 3000 && !(await shown.isVisible()); i++) await step(page, { bid: false });
  await expect(shown).toContainText("Your team");
  await expect(shown).toContainText("Their team");
  await expect(page.getByRole("status")).toHaveText("Everyone is looking at the meld…");
  await page.waitForTimeout(500);
  await expect(shown).toBeVisible();
  await shown.getByRole("button", { name: "On to the tricks" }).click();
  await expect(shown).toBeHidden();
  // Once the tricks start, the meld isn't shown on the table.
  for (let i = 0; i < 500 && !(await page.getByRole("status").textContent())?.match(/play|lead/); i++) await step(page, { bid: false });
  await expect(page.locator(".player .numbers", { hasText: "Meld" })).toHaveCount(0);
});

test("bidding for you up to a limit, then handing back to you", async ({ page }) => {
  await start(page, 4, "Proposed", 4);
  const auto = page.getByRole("group", { name: /Your bid|Bidding for you/ });
  await auto.first().waitFor();
  const limit = page.getByLabel("Highest bid to make for me").first();
  await limit.fill("53");
  await page.getByRole("button", { name: "Bid for me" }).first().click();
  // It bids for you until the next raise would be past 53, or your team has the bid.
  const panel = page.getByRole("group", { name: "Your bid" });
  for (let i = 0; i < 400 && !(await panel.isVisible()) && (await page.locator(".bar").textContent())?.includes("Hand 1"); i++) {
    if (await page.getByRole("group", { name: /Choose trump|Call a card|Your meld|Bury/ }).first().isVisible()) break;
    await page.waitForTimeout(50);
  }
  const mine = page.getByLabel("You", { exact: true });
  await expect(mine).not.toContainText(/Bid (5[4-9]|[6-9]\d)/);
  if (await panel.isVisible()) await expect(panel).toContainText("Bidding for you stopped at your limit of 53");
});

test("names show the seat number and a team dot", async ({ page }) => {
  await start(page, 4, "Proposed", 5);
  await expect(page.getByRole("status")).toHaveText(/^(Your turn to bid\.|\(\d\) \w+ is bidding…|\(\d\) \w+ (opens|raises|passes).*)$/);
  await expect(page.locator(".player .team-dot.us")).toHaveCount(2);
  await expect(page.locator(".player .team-dot.them")).toHaveCount(2);
});

test("the meld window says what the bid winner's team needs in tricks", async ({ page }) => {
  await start(page, 4, "Proposed", 2);
  const shown = page.getByRole("dialog", { name: "Everyone's meld" });
  for (let i = 0; i < 3000 && !(await shown.isVisible()); i++) await step(page, { bid: false });
  await expect(shown.locator(".needed")).toHaveCount(1);
  await expect(shown.locator(".needed")).toHaveText(
    /^(Your team needs|They need) \d+ points in tricks to make the bid of \d+\.$|^The meld covers the bid of \d+/,
  );
});

test("once the tricks start, the reminders are gone, and the first trick's status says how many trump were buried", async ({ page }) => {
  await start(page, 4, "Proposed", 2);
  // Stops as soon as the first trick's status says it, before the helper plays your first card.
  for (let i = 0; i < 3000 && !(await page.getByRole("status").textContent())?.match(/buried \d trump/); i++) await step(page, { bid: false });
  await expect(page.locator(".events")).toHaveCount(0);
  await expect(page.locator(".player", { hasText: "Your team" })).toHaveCount(0);
  await expect(page.locator(".badge.gold")).toHaveCount(1);
  await expect(page.locator(".player", { has: page.locator(".badge.gold") })).not.toContainText("Buried");
  // With this seed a computer player wins the bid, so you are told what it buried.
  await expect(page.getByLabel("You").locator(".badge.gold")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText(/buried \d trump\./);
});

test("while burying, the Meld button shows everyone's meld cards again", async ({ page }) => {
  await start(page, 4, "Proposed", 1);
  const g = (name: string) => page.getByRole("group", { name });
  // Bid high to win the bid, then go on to burying.
  for (let i = 0; i < 1500 && !(await g("Bury").isVisible()); i++) {
    if (await g("Your bid").isVisible()) {
      await g("Your bid").locator(".amounts button").last().click();
      await g("Your bid").getByRole("button", { name: /^Bid \d+$/ }).click();
    } else if (await g("Choose trump").isVisible()) await g("Choose trump").getByRole("button").first().click();
    else if (await g("Call a card").isVisible()) await g("Call a card").getByRole("button", { name: /Call nothing|Go on/ }).click();
    else if (await g("Your meld").isVisible()) await g("Your meld").getByRole("button", { name: /^Declare/ }).click();
    else if (await page.getByRole("button", { name: "On to the tricks" }).isVisible()) await page.getByRole("button", { name: "On to the tricks" }).click();
    else await page.waitForTimeout(30);
  }
  await page.getByRole("button", { name: "Meld", exact: true }).click();
  const shown = page.getByRole("dialog", { name: "Everyone's meld" });
  await expect(shown.locator(".meld-cards-row").first()).toBeVisible();
  await shown.getByRole("button", { name: "Back to the game" }).click();
  await expect(shown).toBeHidden();
  await expect(g("Bury")).toBeVisible();
});

test("a whole hand against Strong computer players, chosen on the start screen", async ({ page }) => {
  await start(page, 6, "Proposed", 4, "Strong");
  const handOver = page.getByRole("dialog", { name: "End of hand" });
  for (let i = 0; i < 5000 && !(await handOver.isVisible()); i++) await step(page, { bid: false, nextHand: false });
  await expect(handOver).toContainText("End of hand 1");
  // The choice is remembered for next time.
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Strong", exact: true })).toHaveAttribute("aria-pressed", "true");
});
