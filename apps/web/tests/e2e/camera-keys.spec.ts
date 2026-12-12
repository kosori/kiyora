import { openStarterBoard } from '../fixtures/library';
import { expect, type Page, test } from '../fixtures/offline';

const TRANSFORM = /translate\((-?[\d.]+) (-?[\d.]+)\) scale\((-?[\d.]+)\)/;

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

type Camera = { x: number; y: number; zoom: number };

const camera = async (page: Page): Promise<Camera> => {
  const value = await page.getByTestId('board').getAttribute('transform');
  const match = TRANSFORM.exec(value ?? '');

  if (match === null) {
    throw new Error(`the board is not placed by a camera: ${value}`);
  }

  return { x: Number(match[1]), y: Number(match[2]), zoom: Number(match[3]) };
};

/** The starter rectangle: 80,80 at 220x140, in board units. */
const starter = { h: 140, w: 220, x: 80, y: 80 };

test('Shift+1 fits the board, centred, like the fit button', async ({
  page,
}) => {
  await open(page);

  await page.mouse.move(600, 300);
  await page.mouse.wheel(0, 200);
  await page.mouse.wheel(0, 200);

  await page.keyboard.press('Shift+1');

  const view = await camera(page);
  const box = await canvasBox(page);
  const left = starter.x * view.zoom + view.x;
  const right = (starter.x + starter.w) * view.zoom + view.x;
  const top = starter.y * view.zoom + view.y;
  const bottom = (starter.y + starter.h) * view.zoom + view.y;

  expect(left).toBeGreaterThanOrEqual(30);
  expect(top).toBeGreaterThanOrEqual(30);
  expect(right).toBeLessThanOrEqual(box.width - 30);
  expect(bottom).toBeLessThanOrEqual(box.height - 30);
  expect((left + right) / 2).toBeCloseTo(box.width / 2, 1);
  expect((top + bottom) / 2).toBeCloseTo(box.height / 2, 1);
});

test('Shift+2 zooms to the selection, and does nothing with none', async ({
  page,
}) => {
  await open(page);
  const box = await canvasBox(page);

  const before = await camera(page);
  await page.keyboard.press('Shift+2');
  expect(await camera(page)).toEqual(before);

  await page.mouse.click(box.x + 150, box.y + 150);
  await page.keyboard.press('Shift+2');

  await expect(page.getByTestId('zoom-percentage')).toHaveText('200%');
  const view = await camera(page);
  const centreX = (starter.x + starter.w / 2) * view.zoom + view.x;
  const centreY = (starter.y + starter.h / 2) * view.zoom + view.y;
  expect(Math.abs(centreX - box.width / 2)).toBeLessThan(2);
  expect(Math.abs(centreY - box.height / 2)).toBeLessThan(2);
});

test('Shift+0 and Ctrl+0 both reset to one hundred percent', async ({
  page,
}) => {
  await open(page);

  await page.mouse.move(600, 300);
  await page.mouse.wheel(0, -200);
  await expect(page.getByTestId('zoom-percentage')).not.toHaveText('100%');

  await page.keyboard.press('Shift+0');
  await expect(page.getByTestId('zoom-percentage')).toHaveText('100%');
  expect((await camera(page)).zoom).toBe(1);

  await page.keyboard.press('=');
  await expect(page.getByTestId('zoom-percentage')).not.toHaveText('100%');

  await page.keyboard.press('Control+0');
  await expect(page.getByTestId('zoom-percentage')).toHaveText('100%');
  expect((await camera(page)).zoom).toBe(1);
});
