import { openBoard } from '../fixtures/library';
import { expect, type Page, test } from '../fixtures/offline';

const canvasBox = async (page: Page) => {
  const box = await page.getByTestId('canvas').boundingBox();

  if (box === null) {
    throw new Error('the canvas has no box');
  }

  return box;
};

test('the empty board teaches the keys it binds, and o paints an ellipse', async ({
  page,
}) => {
  await openBoard(page, { id: 'empty-board', shapes: [] });
  const state = page.getByTestId('empty-state');

  await expect(state).toContainText('rectangle');
  await expect(state).toContainText('ellipse');
  await expect(state).toContainText('connector');
  await expect(state).toContainText(/⌘K|Ctrl\+K/);
  await expect(state).toContainText('commands');
  await expect(state).not.toContainText('all tools');

  const box = await canvasBox(page);
  await page.keyboard.press('o');
  await page.mouse.move(box.x + 400, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 600, box.y + 430, { steps: 6 });
  await page.mouse.up();

  await expect(
    page.getByTestId('board').locator('path[data-shape^="ellipse"]')
  ).toBeVisible();

  await page.keyboard.press('v');
  await page.mouse.click(box.x + 500, box.y + 365);
  await expect(page.getByTestId('selection-announcer')).toContainText(
    'Ellipse selected'
  );
});
