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

const frameBox = { h: 300, w: 400, x: 100, y: 100 };

/** The frame the source applies to, drawn clear of the starter board. */
const drawFrame = async (page: Page) => {
  const box = await canvasBox(page);
  await page.keyboard.press('f');
  await page.mouse.move(box.x + frameBox.x, box.y + frameBox.y);
  await page.mouse.down();
  await page.mouse.move(
    box.x + frameBox.x + frameBox.w,
    box.y + frameBox.y + frameBox.h
  );
  await page.mouse.up();
};

/** Selects the frame so the panel links to it. */
const selectFrame = async (page: Page) => {
  const box = await canvasBox(page);
  await page.mouse.click(
    box.x + frameBox.x + frameBox.w - 20,
    box.y + frameBox.y + 280
  );
};

const source = (page: Page) => page.getByTestId('code-source');
const board = (page: Page) => page.getByTestId('board');

test('a header word completes on Tab without a newline', async ({ page }) => {
  await open(page);
  await page.getByTestId('rail-tab-code').click();

  await source(page).fill('seq');

  await expect(source(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('listbox')).toBeVisible();
  await expect(page.getByRole('option').first()).toContainText('sequence');

  await source(page).press('Tab');

  await expect(source(page)).toHaveValue('sequence');
  await expect(source(page)).not.toHaveValue(/\n/);
});

test('an attribute key completes on Tab with its colon', async ({ page }) => {
  await open(page);
  await page.getByTestId('rail-tab-code').click();

  await source(page).fill('Box [co');
  await expect(source(page)).toHaveAttribute('aria-expanded', 'true');

  await source(page).press('Tab');

  await expect(source(page)).toHaveValue('Box [color: ');
});

test('an attribute value completes on Enter after the arrows', async ({
  page,
}) => {
  await open(page);
  await page.getByTestId('rail-tab-code').click();

  await source(page).fill('Box [shape: el');
  await expect(source(page)).toHaveAttribute('aria-expanded', 'true');

  await source(page).press('ArrowDown');
  await source(page).press('Enter');

  await expect(source(page)).toHaveValue('Box [shape: ellipse');
});

test('Escape dismisses until the text moves, and Ctrl+Space reopens', async ({
  page,
}) => {
  await open(page);
  await page.getByTestId('rail-tab-code').click();

  await source(page).fill('seq');
  await expect(source(page)).toHaveAttribute('aria-expanded', 'true');

  await source(page).press('Escape');
  await expect(source(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(source(page)).toHaveValue('seq');

  await source(page).press('Control+Space');
  await expect(source(page)).toHaveAttribute('aria-expanded', 'true');
});

test('Mod+Enter applies while the list is open, leaving the text alone', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await page.getByTestId('rail-tab-code').click();

  await source(page).fill('seq');
  await expect(source(page)).toHaveAttribute('aria-expanded', 'true');

  await source(page).press('Control+Enter');

  await expect(source(page)).toHaveValue('seq');
  await expect(page.getByTestId('code-status')).toContainText('Updated');
  await expect(
    board(page).locator('path[data-shape^="rectangle"]')
  ).toBeVisible();
});
