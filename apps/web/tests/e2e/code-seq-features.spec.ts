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

const frame = { h: 300, w: 400, x: 100, y: 100 };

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

test('activations, notes and self-calls stamp, paint and undo as one', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill(
    'sequence\nAlice -> Bob: hello\nactivate Bob\nBob -> Alice: reply\ndeactivate Bob\nnote right of Bob: check this\nBob -> Bob: self call'
  );
  await source(page).press('Control+Enter');

  await expect.poll(() => board(page).textContent()).toContain('check this');
  await expect.poll(() => board(page).textContent()).toContain('self call');

  // The activation bar is the third rectangle minted: Alice, Bob, then the bar.
  const bar = board(page).locator('path[data-shape="rectangle-3"]');
  await expect
    .poll(() =>
      bar.evaluate((node) => (node as SVGGraphicsElement).getBBox().height)
    )
    .toBeGreaterThan(0);

  await page.getByTestId('undo').click();
  await expect(bar).toBeHidden();
  await expect
    .poll(() => board(page).textContent())
    .not.toContain('check this');
});
