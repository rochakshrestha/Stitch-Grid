import { expect, test } from '@playwright/test';

test('beanie design renders interactive WebGL previews', async ({ page }) => {
  await page.goto('/beanie-design');
  await page.getByRole('button', { name: /Design a beanie/ }).click();
  await page.getByRole('button', { name: 'Prepare beanie graph' }).click();
  const preview = page.locator('[role="img"] canvas').first();
  await expect(preview).toBeVisible();
  const box = await preview.boundingBox();
  expect(box).toBeTruthy();
  // Drag to orbit; the canvas remains healthy and no error overlay appears.
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 80, box!.y + box!.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(preview).toBeVisible();
});

test('garment-fit round view renders a WebGL beanie', async ({ page }) => {
  await page.goto('/garment-fit');
  await page.getByRole('button', { name: 'Round view' }).click();
  await expect(page.locator('[role="img"] canvas').first()).toBeVisible();
});
