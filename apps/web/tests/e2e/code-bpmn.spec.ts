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

const board = (page: Page) => page.getByTestId('board');

const frame = { h: 500, w: 900, x: 100, y: 100 };

/** The frame the source applies to, drawn clear of the starter board. */
const drawFrame = async (page: Page) => {
  const box = await canvasBox(page);
  await page.keyboard.press('f');
  await page.mouse.move(box.x + frame.x, box.y + frame.y);
  await page.mouse.down();
  await page.mouse.move(box.x + frame.x + frame.w, box.y + frame.y + frame.h);
  await page.mouse.up();
};

/** Selects the frame by clicking a corner no generated figure covers. */
const selectFrame = async (page: Page) => {
  const box = await canvasBox(page);
  await page.mouse.click(box.x + frame.x + frame.w - 20, box.y + frame.y + 280);
};

const openCode = async (page: Page) => {
  await page.getByTestId('rail-tab-code').click();
};

const source = (page: Page) => page.getByTestId('code-source');

test('a bpmn source paints its lane labels and tasks', async ({ page }) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill(
    'bpmn\ngroup Customer {\n  Place\n  Pick\n}\ngroup Warehouse {\n  Ship\n}\nPlace -> Pick\nPick -> Ship'
  );
  await source(page).press('Control+Enter');

  await expect.poll(() => board(page).textContent()).toContain('Customer');
  await expect.poll(() => board(page).textContent()).toContain('Warehouse');
  await expect.poll(() => board(page).textContent()).toContain('Place');
  await expect.poll(() => board(page).textContent()).toContain('Pick');
  await expect.poll(() => board(page).textContent()).toContain('Ship');
});
