import { expect, test, type APIRequestContext } from '@playwright/test';

const API_HEADERS = { 'x-requested-with': 'StitchGrid', 'content-type': 'application/json' };

async function createChart(request: APIRequestContext, title: string): Promise<string> {
  const res = await request.post('/api/charts', {
    headers: API_HEADERS,
    data: { title, craft: 'pixel', width: 10, height: 10 },
  });
  expect(res.status()).toBe(201);
  const chart = (await res.json()) as { id: string };
  return chart.id;
}

test('draws on the canvas, then undo and redo work', async ({ page, request }) => {
  const id = await createChart(request, 'E2E Draw');
  await page.goto(`/charts/${id}`);

  const canvas = page.locator('canvas[data-editor-canvas]');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();

  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);

  const undo = page.getByRole('button', { name: /^Undo/ });
  await expect(undo).toBeEnabled();
  await undo.click();
  const redo = page.getByRole('button', { name: /^Redo/ });
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(redo).toBeDisabled();
});

test('wand selects the painted color and reveals the selection toolbar', async ({ page, request }) => {
  const id = await createChart(request, 'E2E Wand');
  await page.goto(`/charts/${id}`);

  const canvas = page.locator('canvas[data-editor-canvas]');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;

  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  await page.mouse.click(cx, cy);
  await page.getByRole('button', { name: 'Select color (wand)' }).click();
  await page.mouse.click(cx, cy);

  await expect(page.getByRole('toolbar', { name: 'Selection actions' })).toBeVisible();
});

test('command palette and shortcuts dialog use accessible dialogs', async ({ page, request }) => {
  const id = await createChart(request, 'E2E Dialogs');
  await page.goto(`/charts/${id}`);
  await expect(page.locator('canvas[data-editor-canvas]')).toBeVisible();
  await page.keyboard.press('Control+K');

  const palette = page.getByRole('dialog', { name: 'Quick actions' });
  await expect(palette).toBeVisible();
  await palette.getByPlaceholder(/Search tools/).fill('mirror');
  await expect(palette.getByText(/Mirror whole chart horizontally/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  await page.keyboard.press('Shift+Slash');
  const shortcuts = page.getByRole('dialog', { name: /Keyboard/ });
  await expect(shortcuts).toBeVisible();
  await shortcuts.getByRole('button', { name: 'Close shortcuts' }).click();
  await expect(shortcuts).toBeHidden();
});
