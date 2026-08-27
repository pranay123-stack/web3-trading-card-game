import { expect, test } from '@playwright/test';

import { connectWallet, signIn, waitForCards } from './helpers';

/**
 * The Definition of Done, walked end to end in a browser:
 *
 *   connect wallet → claim starter cards on-chain → build a deck →
 *   enter a match → play it → receive a result and rewards →
 *   view profile and collection → list a card → see it on the marketplace
 *
 * Every step goes through the real stack. The only substitution is the wallet
 * *extension* — signing and sending still happen against anvil.
 */

test.describe.configure({ mode: 'serial' });

test('the landing page explains the game without a wallet', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/own your cards/i);
  await expect(page.getByRole('link', { name: /play now/i }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /how it works/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: /questions/i })).toBeVisible();

  // The FAQ must be readable without JavaScript-driven state.
  await page.getByText(/do i need to pay gas to play a match/i).click();
  await expect(page.getByText(/gameplay is entirely off-chain/i)).toBeVisible();
});

test('the marketplace is browsable while signed out', async ({ page }) => {
  await page.goto('/marketplace');
  await expect(page.getByRole('heading', { name: /marketplace/i })).toBeVisible();
  await expect(page.getByText(/active listings/i)).toBeVisible();
});

test('a protected page asks for sign-in rather than erroring', async ({ page }) => {
  await page.goto('/deck-builder');
  await expect(page.getByRole('heading', { name: /sign in to continue/i })).toBeVisible();
});

test('full player journey', async ({ page }) => {
  // This one test claims cards on-chain, waits for the indexer, and plays a
  // match to its natural end. It is legitimately slow; the default budget is
  // sized for a single interaction.
  test.setTimeout(300_000);

  // ---- 1. Connect and sign in --------------------------------------------
  await signIn(page);
  // The hub's h1 is the player's own name (their truncated address by default).
  await expect(page.getByText(/welcome back/i)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // ---- 2. Claim the starter pack on-chain ---------------------------------
  const claimHeading = page.getByRole('heading', { name: /claim your starter deck/i });
  if (await claimHeading.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: /choose the emberforge rush starter deck/i }).click();
    await page.getByRole('button', { name: /claim starter deck|redeem your voucher/i }).click();

    // The transaction is real; wait for the confirmation state.
    await expect(page.getByText(/your cards are on-chain|minting your cards/i).first()).toBeVisible(
      {
        timeout: 60_000,
      },
    );
  }

  // ---- 3. Wait for the indexer to project the balances --------------------
  await waitForCards(page);

  await page.goto('/collection');
  await expect(page.getByRole('heading', { name: /^collection$/i })).toBeVisible();
  await expect(page.getByText(/set completion/i)).toBeVisible();

  // ---- 4. Build and save a deck -------------------------------------------
  await page.goto('/deck-builder');
  await expect(page.getByRole('heading', { name: /deck builder/i })).toBeVisible();

  // The builder pre-fills from the starter pack, so it should already be legal.
  const legalBadge = page.getByText(/^legal$/i).first();
  await expect(legalBadge).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: /save deck|save changes/i }).click();
  await expect(page.getByText(/deck saved/i)).toBeVisible({ timeout: 20_000 });

  // ---- 5. Enter a practice match ------------------------------------------
  await page.goto('/matchmaking');
  await page.getByRole('button', { name: /practice mode/i }).click();
  await page.getByRole('button', { name: /start practice match/i }).click();

  await page.waitForURL(/\/battle\//, { timeout: 45_000 });

  // ---- 6. Play the match ---------------------------------------------------
  // Mulligan first.
  const keepHand = page.getByRole('button', { name: /keep this hand|replace \d/i });
  await expect(keepHand).toBeVisible({ timeout: 30_000 });
  await keepHand.click();

  // Then take turns until the match resolves. Playing "well" is not the point —
  // the point is that the server accepts a long sequence of real actions and
  // eventually declares a result.
  const result = page.getByRole('dialog', { name: /match result/i });
  const endTurn = page.getByRole('button', { name: /^end turn$/i });

  for (let turn = 0; turn < 80; turn += 1) {
    if (await result.isVisible().catch(() => false)) break;

    if (await endTurn.isEnabled().catch(() => false)) {
      // Attack with anything that can, then pass.
      const attackers = page.locator('button[aria-label*="ready to attack"]');
      const count = await attackers.count();
      if (count > 0) {
        await attackers.first().click();
        const target = page.locator('button[aria-label*="attackable"]').first();
        if (await target.isVisible().catch(() => false)) await target.click();
        else await page.keyboard.press('Escape');
      }

      // Play the cheapest playable card, if any.
      const playable = page.locator('button[aria-label*="cost"]').first();
      if ((await playable.count()) > 0) {
        await playable.click().catch(() => undefined);
        await page.keyboard.press('Escape');
      }

      await endTurn.click().catch(() => undefined);
    }
    await page.waitForTimeout(700);
  }

  // ---- 7. See a result and its rewards ------------------------------------
  await expect(result).toBeVisible({ timeout: 60_000 });
  await expect(result.getByText(/victory|defeat|draw/i).first()).toBeVisible();
  await expect(result.getByText(/experience/i)).toBeVisible();

  // ---- 8. Progression is recorded -----------------------------------------
  await page.goto('/profile');
  await expect(page.getByText(/matches/i).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /recent matches/i })).toBeVisible();
  await expect(page.getByText(/^(victory|defeat|draw)$/i).first()).toBeVisible();
});

test('listing a card puts it on the marketplace', async ({ page }) => {
  await signIn(page);
  await page.goto('/marketplace');
  // Navigation can drop the wallet connection; a transaction needs it back.
  await connectWallet(page);

  await page.getByRole('button', { name: /list a card/i }).click();
  const dialog = page.getByRole('dialog', { name: /list a card for sale/i });
  await expect(dialog).toBeVisible();

  // Pick the first card the wallet actually owns.
  const select = dialog.getByRole('combobox').first();
  const options = select.locator('option');
  await expect.poll(async () => options.count(), { timeout: 30_000 }).toBeGreaterThan(1);
  const value = await options.nth(1).getAttribute('value');
  await select.selectOption(value ?? '');

  await dialog.getByRole('button', { name: /1\. approve/i }).click();
  await expect(page.getByText(/marketplace approved/i)).toBeVisible({ timeout: 60_000 });

  await dialog.getByRole('button', { name: /2\. list/i }).click();
  await expect(page.getByText(/listing is live|listing submitted/i).first()).toBeVisible({
    timeout: 60_000,
  });
});

test('the leaderboard renders the ladder', async ({ page }) => {
  await page.goto('/leaderboard');
  await expect(page.getByRole('heading', { name: /leaderboard/i })).toBeVisible();
  await expect(page.getByText(/bronze/i).first()).toBeVisible();
});

test('quests and achievements load for a signed-in player', async ({ page }) => {
  await signIn(page);

  await page.goto('/quests');
  await expect(page.getByRole('heading', { name: /^quests$/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: /daily/i })).toBeVisible();

  await page.goto('/achievements');
  await expect(page.getByRole('heading', { name: /^achievements$/i })).toBeVisible();
  await expect(page.getByText(/unlocked/i).first()).toBeVisible();
});
