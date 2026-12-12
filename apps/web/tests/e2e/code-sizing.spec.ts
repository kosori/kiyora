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

/** A shape's clean geometry, keyed by the id the store minted for it. */
const clean = (page: Page, id: string) =>
  board(page).locator(`path[data-shape="${id}"]`);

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

/** How many parameters one path command segment takes. */
const ARITY: Record<string, number> = {
  A: 7,
  C: 6,
  H: 1,
  L: 2,
  M: 2,
  Q: 4,
  S: 4,
  T: 2,
  V: 1,
};

/** Which parameter slots of a segment are x coordinates. */
const X_SLOTS: Record<string, number[]> = {
  A: [5],
  C: [0, 2, 4],
  H: [0],
  L: [0],
  M: [0],
  Q: [0, 2],
  S: [0, 2],
  T: [0],
};

/**
 * The width a path paints, in board units: the furthest x it plots less the
 * nearest, read command by command so a y is never mistaken for an x.
 */
const pathWidthOf = (d: string): number => {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? [];
  const xs: number[] = [];
  let command = '';
  let slot = 0;

  for (const token of tokens) {
    if (/^[A-Za-z]$/.test(token)) {
      command = token.toUpperCase();
      slot = 0;
      continue;
    }
    const arity = ARITY[command] ?? 0;
    if (arity > 0 && (X_SLOTS[command] ?? []).includes(slot % arity)) {
      xs.push(Number(token));
    }
    slot += 1;
  }

  return xs.length === 0 ? 0 : Math.max(...xs) - Math.min(...xs);
};

test('a long node label widens its stamped rectangle past the default box', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill('Averylongnodename -> B');
  await source(page).press('Control+Enter');

  await expect
    .poll(() => board(page).textContent())
    .toContain('Averylongnodename');
  const widthOfFirstNode = async (): Promise<number> => {
    const d = await clean(page, 'rectangle-1').getAttribute('d');

    return d === null ? 0 : pathWidthOf(d);
  };

  await expect.poll(widthOfFirstNode).toBeGreaterThan(160);
});
