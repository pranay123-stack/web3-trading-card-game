import { expect, type Page } from '@playwright/test';

/**
 * Connects the E2E wallet and completes the SIWE sign-in.
 *
 * The "Mock Connector" entry only exists when the app was started with
 * `NEXT_PUBLIC_E2E=true`, and it forwards signing straight to anvil — so this
 * exercises the real nonce → signature → verify path rather than injecting a
 * token.
 */
export async function signIn(page: Page): Promise<void> {
  await page.goto('/game');
  await connectWallet(page);
}

/**
 * Connects the mock wallet if it is not already connected.
 *
 * A session survives a page load, but the wallet connection may not — the same
 * as a real wallet the user has since locked. Anything that sends a transaction
 * has to reconnect first.
 *
 * Selectors are scoped to the header because a gated page also renders a wallet
 * button in its sign-in prompt.
 */
export async function connectWallet(page: Page): Promise<void> {
  const header = page.getByRole('banner');

  const alreadyConnected = header.getByRole('button', { name: /0x/i }).first();
  if (await alreadyConnected.isVisible().catch(() => false)) return;

  const connect = header.getByRole('button', { name: /connect wallet/i });
  await expect(connect).toBeVisible();
  await connect.click();

  await page.getByRole('menuitem', { name: /mock/i }).click();

  const signInButton = header.getByRole('button', { name: /^sign in$/i });
  if (await signInButton.isVisible().catch(() => false)) {
    await signInButton.click();
  }

  // Connected and signed in once the control becomes the truncated-address menu.
  await expect(header.getByRole('button', { name: /0x/i }).first()).toBeVisible({
    timeout: 30_000,
  });
}

/** Waits for the indexer to project a freshly minted balance into the collection. */
export async function waitForCards(page: Page, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await page.goto('/collection');
    const empty = page.getByText(/no cards match those filters|your collection is empty/i);
    const hasCards = page.locator('[role="img"], button[aria-label*="cost"]').first();
    if ((await hasCards.count()) > 0 && !(await empty.isVisible().catch(() => false))) return;
    await page.waitForTimeout(3_000);
  }
  throw new Error('Cards never appeared in the collection — is the indexer running?');
}
