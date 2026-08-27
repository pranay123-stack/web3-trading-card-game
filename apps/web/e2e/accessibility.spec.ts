import { expect, test } from '@playwright/test';

/**
 * Structural accessibility checks.
 *
 * Not a full audit — these cover the things that break most often and matter
 * most: a reachable skip link, one h1 per page, labelled controls, and a
 * keyboard path into the primary action.
 */
const PUBLIC_PAGES = ['/', '/marketplace', '/leaderboard'];

for (const path of PUBLIC_PAGES) {
  test(`${path} has a single h1 and a working skip link`, async ({ page }) => {
    await page.goto(path);

    const headings = page.locator('h1');
    await expect(headings).toHaveCount(1);

    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: /skip to content/i });
    await expect(skip).toBeFocused();
    await skip.press('Enter');
    await expect(page.locator('#main')).toBeVisible();
  });

  test(`${path} labels every form control`, async ({ page }) => {
    await page.goto(path);
    const controls = page.locator('input:not([type="hidden"]), select, textarea');
    const count = await controls.count();
    for (let index = 0; index < count; index += 1) {
      const control = controls.nth(index);
      const name =
        (await control.getAttribute('aria-label')) ??
        (await control.getAttribute('placeholder')) ??
        (await control.evaluate((element) => {
          const id = element.getAttribute('id');
          const labelled = id ? document.querySelector(`label[for="${id}"]`) : null;
          return labelled?.textContent ?? element.closest('label')?.textContent ?? null;
        }));
      expect(name, `control ${index} on ${path} has no accessible name`).toBeTruthy();
    }
  });
}

test('images that convey nothing are hidden from assistive technology', async ({ page }) => {
  await page.goto('/');
  const images = page.locator('img');
  const count = await images.count();
  for (let index = 0; index < count; index += 1) {
    // Card art is decorative: the accessible name lives on the card frame.
    await expect(images.nth(index)).toHaveAttribute('alt', '');
  }
});

test('the viewport does not scroll horizontally on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/marketplace', '/leaderboard']) {
    await page.goto(path);
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(overflows, `${path} scrolls horizontally at 390px`).toBe(false);
  }
});
