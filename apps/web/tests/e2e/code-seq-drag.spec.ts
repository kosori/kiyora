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

/**
 * The line each stamped connector paints, in paint order — Alice's lifeline,
 * Bob's lifeline, then the message. A connector's heads share its shape id,
 * so the first path under each id is its line.
 */
const connectorLines = (page: Page): Promise<string[]> =>
  board(page)
    .locator('path[data-shape^="connector-"]')
    .evaluateAll((nodes) => {
      const seen = new Set<string>();
      const lines: string[] = [];

      for (const node of nodes) {
        const id = node.getAttribute('data-shape') ?? '';
        if (!seen.has(id)) {
          seen.add(id);
          lines.push(node.getAttribute('d') ?? '');
        }
      }

      return lines;
    });

type Point = { x: number; y: number };

/** The first and last points a path `d` names, as board coordinates. */
const pathEnds = (d: string): Point[] => {
  const values = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const points = values
    .filter((_value, index) => index % 2 === 0)
    .map((x, index) => ({ x, y: values[index * 2 + 1] ?? 0 }));

  return [points[0] ?? { x: 0, y: 0 }, points.at(-1) ?? { x: 0, y: 0 }];
};

/**
 * Every stamped connector line's ends, in paint order, so a drag's effect is
 * read off the paint itself rather than off ids the store minted.
 */
const connectorEnds = async (page: Page): Promise<Point[][]> =>
  (await connectorLines(page)).map(pathEnds);

test('dragging a sequence participant carries its lifeline tail and message ends', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill('sequence\nAlice -> Bob: hello');
  await source(page).press('Control+Enter');

  await expect.poll(() => board(page).textContent()).toContain('Alice');
  await expect.poll(async () => (await connectorLines(page)).length).toBe(3);

  const before = await connectorEnds(page);
  const [aliceLifeline, bobLifeline, message] = before;
  if (
    aliceLifeline === undefined ||
    bobLifeline === undefined ||
    message === undefined
  ) {
    throw new Error('the sequence stamped no lifelines or message');
  }
  const [aliceBottom] = aliceLifeline;
  if (aliceBottom === undefined) {
    throw new Error('Alice’s lifeline has no bottom end');
  }

  // Grab Alice mid-box, above where her lifeline leaves her bottom centre,
  // and carry her 120 units right. Alt bypasses the eight-unit grid snap, so
  // the carry is the distance the pointer travelled.
  const box = await canvasBox(page);
  const grab = { x: box.x + aliceBottom.x, y: box.y + aliceBottom.y - 22 };
  await page.keyboard.down('Alt');
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + 120, grab.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Alt');

  const shifted = (point: Point): Point => ({ x: point.x + 120, y: point.y });
  await expect
    .poll(() => connectorEnds(page))
    .toEqual([
      aliceLifeline.map(shifted),
      bobLifeline,
      [shifted(message[0] ?? aliceBottom), message[1] ?? aliceBottom],
    ]);

  await page.getByTestId('undo').click();
  await expect.poll(() => connectorEnds(page)).toEqual(before);
});
