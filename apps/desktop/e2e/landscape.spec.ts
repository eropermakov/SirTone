import { expect, test } from "@playwright/test";

/** A short Windows window still uses the shared desktop transport tokens. */
test("short desktop window keeps the playback controls inside the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 390 });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);

  const player = page.locator("footer");
  await expect(player).toBeVisible();
  const play = player.getByRole("button", { name: "Слушать", exact: true });
  const height = await player.evaluate((el) =>
    getComputedStyle(el).getPropertyValue("--player-height").trim(),
  );
  const playSize = await play.evaluate((el) =>
    getComputedStyle(el).getPropertyValue("--play-size").trim(),
  );
  await expect(player).toHaveCSS("height", height);
  await expect(play).toHaveCSS("height", playSize);
  await expect(play).toBeInViewport({ ratio: 1 });
});
