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

const frame = { h: 520, w: 400, x: 100, y: 100 };

/** The frame the source applies to, drawn clear of the starter board. */
const drawFrame = async (page: Page) => {
  const box = await canvasBox(page);
  await page.keyboard.press('f');
  await page.mouse.move(box.x + frame.x, box.y + frame.y);
  await page.mouse.down();
  await page.mouse.move(box.x + frame.x + frame.w, box.y + frame.y + frame.h);
  await page.mouse.up();
};

/** Selects the frame below every generated figure, so no block takes the click. */
const selectFrame = async (page: Page) => {
  const box = await canvasBox(page);
  await page.mouse.click(
    box.x + frame.x + frame.w - 20,
    box.y + frame.y + frame.h - 20
  );
};

const openCode = async (page: Page) => {
  await page.getByTestId('rail-tab-code').click();
};

const source = (page: Page) => page.getByTestId('code-source');

test('sequence blocks stamp, paint and undo as one', async ({ page }) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill(
    'sequence\nloop Daily {\nAlice -> Bob: hello\n}\nalt Ok {\nBob -> Alice: reply\n} else Low {\nAlice -> Bob: done\n}'
  );
  await source(page).press('Control+Enter');

  await expect.poll(() => board(page).textContent()).toContain('loop [Daily]');
  await expect.poll(() => board(page).textContent()).toContain('else [Low]');

  await page.getByTestId('undo').click();
  await expect
    .poll(() => board(page).textContent())
    .not.toContain('loop [Daily]');
});
