// Online play: separate browsers (each like its own phone) in one game, through the test server.
// The test server runs with PINOCHLE_FAST: computer players move at once and a turn lasts 3 seconds.

import { type Browser, type Page, expect, test } from "@playwright/test";

async function newPlayer(browser: Browser, name: string, address = "/") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(address);
  await page.getByLabel("Your name").fill(name);
  return page;
}

/** The host creates a game; returns its code. */
async function createGame(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create a game" }).click();
  const code = page.locator(".code");
  await expect(code).toHaveText(/^[A-Z2-9]{4}$/);
  return (await code.textContent())!;
}

async function joinGame(page: Page, code: string) {
  await page.getByPlaceholder("ABCD").fill(code);
  await page.getByRole("button", { name: "Join game" }).click();
  await expect(page.locator(".code")).toHaveText(code);
}

const teamNames = (page: Page, team: "Your team" | "Their team") =>
  page.locator(".room-team").filter({ hasText: team }).locator(".seat-name");

test("family join with a code, the host chooses the teams and settings, and starts", async ({ browser }) => {
  const host = await newPlayer(browser, "Ana");
  const code = await createGame(host);
  await expect(host).toHaveURL(new RegExp(`room=${code}`));

  const friend = await newPlayer(browser, "Ben");
  await joinGame(friend, code);
  await expect(friend.getByText("Waiting for Ana to start the game.")).toBeVisible();
  await expect(friend.getByRole("button", { name: "Start game" })).toHaveCount(0);
  // Seats 1 and 3 are a team, 2 and 4 the other: Ben took seat 2, so he's against Ana.
  await expect(teamNames(host, "Your team")).toHaveText([/Ana/, /Empty/]);
  await expect(teamNames(host, "Their team")).toHaveText([/Ben/, /Empty/]);

  // The host moves Ben to seat 3, onto her team.
  await host.getByRole("button", { name: "Move Ben" }).click();
  await host.getByRole("button", { name: "Swap with seat 3" }).click();
  await expect(teamNames(friend, "Your team")).toHaveText([/Ana/, /Ben/]);

  // Settings: the friend is told what the host chose.
  await host.getByRole("button", { name: "Strong" }).click();
  await host.getByRole("button", { name: "By hand" }).click();
  await expect(friend.getByText("Computer players: Strong.")).toBeVisible();
  await expect(friend.getByText(/^Meld: By hand\./)).toBeVisible();
  await host.getByRole("button", { name: "Add computer player" }).click();
  await expect(friend.locator(".seats li")).toHaveText([/Ana/, /Ben/, /Ada/, /Empty/]);
  await expect(host.getByText("The empty seat gets a computer player when the game starts.")).toBeVisible();

  await host.getByRole("button", { name: "Start game" }).click();
  for (const page of [host, friend]) {
    // The start says where you sit; online, the game doesn't wait for it.
    await expect(page.getByRole("dialog", { name: "Your seat" })).toBeVisible();
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByText("Hand 1", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Other players").locator(".player")).toHaveCount(3);
  }
  // Ben (seat 3) sees the players after him: 4, 1, 2.
  await expect(friend.getByLabel("Other players").locator(".seat-number")).toHaveText(["4", "1", "2"]);
  await expect(friend.getByLabel("You").locator(".seat-number")).toHaveText("3");
  // Only the host can pause; everyone can react.
  await expect(host.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(friend.getByRole("button", { name: "Pause" })).toHaveCount(0);
  await friend.getByRole("button", { name: "React" }).click();
  await friend.getByRole("button", { name: "React party" }).click();
  await expect(host.getByRole("img", { name: "Ben reacted party" })).toBeVisible();
  // Leave is under ⋯.
  await friend.getByRole("button", { name: "More" }).click();
  await expect(friend.getByRole("menuitem", { name: "Leave" })).toBeVisible();
});

test("the host pauses for everyone, and only the host can resume", async ({ browser }) => {
  const host = await newPlayer(browser, "Ana");
  const code = await createGame(host);
  const friend = await newPlayer(browser, "Ben");
  await joinGame(friend, code);
  await host.getByRole("button", { name: "Start game" }).click();
  for (const page of [host, friend]) await page.getByRole("button", { name: "Start" }).click();
  await host.getByRole("button", { name: "Pause" }).click();
  await expect(friend.getByRole("dialog", { name: "Paused" })).toContainText("The player who created the game has paused it.");
  await expect(friend.getByRole("button", { name: "Resume" })).toHaveCount(0);
  await host.getByRole("button", { name: "Resume" }).click();
  await expect(friend.getByRole("dialog", { name: "Paused" })).toHaveCount(0);
});

test("a person whose time runs out is played for, and the hand goes on without people who are away", async ({ browser }) => {
  const host = await newPlayer(browser, "Ana");
  const code = await createGame(host);
  const friend = await newPlayer(browser, "Ben");
  await joinGame(friend, code);
  await host.getByRole("button", { name: "Start game" }).click();
  for (const page of [host, friend]) await page.getByRole("button", { name: "Start" }).click();
  // No one moves: after 3 seconds a computer player moves for each of them.
  await expect(friend.getByText(/Played for you: time ran out/)).toBeVisible({ timeout: 20_000 });
  // Ben leaves the game, and Ana's page closes. Once a turn of theirs has run out, a computer
  // player moves for them at once, so the hand plays out.
  await friend.getByRole("button", { name: "More" }).click();
  await friend.getByRole("menuitem", { name: "Leave" }).click();
  await expect(friend.getByRole("button", { name: "Create a game" })).toBeVisible();
  const context = host.context();
  await host.close();
  await new Promise((done) => setTimeout(done, 15_000));
  // Ana comes back with the link: her page gets her seat back.
  const again = await context.newPage();
  await again.goto(`/?room=${code}`);
  // Hands have gone by while she was away.
  await expect(again.locator(".bar").getByText(/^Hand ([2-9]|\d\d)$/)).toBeVisible({ timeout: 60_000 });
  await expect(again.locator('.player[data-seat="1"]')).toContainText("away");
});

test("a reloaded page gets its seat back, and the others see who's away", async ({ browser }) => {
  const host = await newPlayer(browser, "Ana");
  const code = await createGame(host);
  const friend = await newPlayer(browser, "Ben");
  await joinGame(friend, code);
  await host.getByRole("button", { name: "Start game" }).click();
  await friend.getByRole("button", { name: "Start" }).click();
  const hand = await friend.getByLabel("Your cards").locator(".card").allTextContents();
  await friend.reload();
  await expect(friend.getByText("Hand 1", { exact: true })).toBeVisible();
  expect(await friend.getByLabel("Your cards").locator(".card").allTextContents()).toEqual(hand);
  await friend.context().close();
  await expect(host.locator('.player[data-seat="1"]')).toContainText("away");
});

test("a shared link opens straight to joining that game", async ({ browser }) => {
  const host = await newPlayer(browser, "Ana");
  const code = await createGame(host);
  const friend = await newPlayer(browser, "Ben", `/?room=${code}`);
  await expect(friend.getByRole("button", { name: "Create a game" })).toHaveCount(0);
  await expect(friend.getByPlaceholder("ABCD")).toHaveValue(code);
  await friend.getByRole("button", { name: "Join game" }).click();
  await expect(host.locator(".seats li").filter({ hasText: "Ben" })).toHaveCount(1);
});

test("a code that doesn't exist says so", async ({ browser }) => {
  const page = await newPlayer(browser, "Ben");
  await page.getByPlaceholder("ABCD").fill("ZZZZ");
  await page.getByRole("button", { name: "Join game" }).click();
  await expect(page.getByRole("alert")).toContainText("no game with that code");
  await expect(page.getByLabel("Your name")).toBeVisible();
});
