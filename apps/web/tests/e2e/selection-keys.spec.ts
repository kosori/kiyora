import { openStarterBoard } from '../fixtures/library';
import { expect, type Page, test } from '../fixtures/offline';

/** Wait for the surface to say it can act, so paint is on screen before a gesture. */
const open = async (page: Page): Promise<void> => {
  await openStarterBoard(page);
};

const canvasBox = async (page: Page) => {
  const box = await page.getByTestId('canvas').boundingBox();

  if (box === null) {
    throw new Error('the canvas has no box');
  }

  return box;
};

test('Mod+A selects every shape on the board', async ({ page }) => {
  await open(page);
  const box = await canvasBox(page);

  await page.keyboard.press('r');
  await page.mouse.move(box.x + 400, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 520, box.y + 400, { steps: 5 });
  await page.mouse.up();

  await page.mouse.click(box.x + 700, box.y + 500);
  await expect(page.getByTestId('selection-announcer')).toHaveText(
    'Nothing selected'
  );

  await page.keyboard.press('Control+a');

  await expect(page.getByTestId('selection-announcer')).toHaveText(
    '2 selected'
  );
  const frame = page.getByTestId('selection-frame');
  await expect(frame).toHaveAttribute('x', '80');
  const width = Number(await frame.getAttribute('width'));
  expect(width).toBeGreaterThan(220);
});

test('Mod+O opens the board menu on its way to a file', async ({ page }) => {
  await open(page);

  await page.keyboard.press('Control+o');

  await expect(page.getByTestId('menu-panel')).toBeVisible();
});

test('Alt+Z hides the chrome like the backslash', async ({ page }) => {
  await open(page);

  await expect(page.getByTestId('camera-controls')).toBeVisible();

  await page.keyboard.press('Alt+z');

  await expect(page.getByTestId('camera-controls')).toBeHidden();
  await expect(page.getByTestId('help')).toBeHidden();

  await page.keyboard.press('Alt+z');

  await expect(page.getByTestId('camera-controls')).toBeVisible();
});
