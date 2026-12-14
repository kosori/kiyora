import { openBoard, openStarterBoard } from '../fixtures/library';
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

/** One drag on the canvas, in board pixels. */
const drag = async (
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number }
) => {
  const box = await canvasBox(page);
  await page.mouse.move(box.x + from.x, box.y + from.y);
  await page.mouse.down();
  await page.mouse.move(box.x + to.x, box.y + to.y, { steps: 6 });
  await page.mouse.up();
};

const openCode = async (page: Page) => {
  await page.getByTestId('rail-tab-code').click();
};

const source = (page: Page) => page.getByTestId('code-source');

/** The painted stamp of `Box` inside the drawn frame. */
const stampedBox =
  'M 136 164 L 272 164 C 278.627 164 284 169.373 284 176 L 284 252 C 284 258.627 278.627 264 272 264 L 136 264 C 129.373 264 124 258.627 124 252 L 124 176 C 124 169.373 129.373 164 136 164';

test('generating the sample on an empty board stamps a new frame as one undo', async ({
  page,
}) => {
  await openBoard(page, { id: 'empty-board', shapes: [] });
  await page.getByTestId('empty-code').click();

  await expect
    .poll(() => source(page).inputValue())
    .toContain('title Pipeline');
  await expect(page.getByTestId('code-apply')).toContainText(
    'Generate diagram'
  );

  await page.getByTestId('code-apply').click();

  await expect(page.getByTestId('code-status')).toContainText(
    'Added 4 shapes · 2 connectors.'
  );
  await expect(page.getByTestId('code-link')).toContainText(
    'Editing “Pipeline”'
  );
  await expect(clean(page, 'frame-1')).toBeVisible();
  await expect(clean(page, 'ellipse-1')).toBeVisible();
  await expect.poll(() => board(page).textContent()).toContain('Upload');
  await expect.poll(() => board(page).textContent()).toContain('checks');

  // One undo takes the frame and everything it generated back.
  await page.getByTestId('undo').click();
  await expect(clean(page, 'frame-1')).toBeHidden();
  await expect(clean(page, 'ellipse-1')).toBeHidden();

  await page.getByTestId('redo').click();
  await expect(clean(page, 'ellipse-1')).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveAttribute(
    'data-state',
    'saved'
  );

  await page.reload();
  await expect(page.getByTestId('canvas')).toHaveAttribute(
    'data-ready',
    'true'
  );
  await expect(clean(page, 'ellipse-1')).toBeVisible();
  await expect.poll(() => board(page).textContent()).toContain('Pipeline');

  // Selecting a generated shape links the panel back to its frame. The click
  // lands on the ellipse's stroke: its centre is covered by its own label,
  // which a locator click would retry against until the test times out.
  const ellipseBox = await clean(page, 'ellipse-1').boundingBox();
  if (ellipseBox === null) {
    throw new Error('the ellipse has no box');
  }
  await page.mouse.click(
    ellipseBox.x + 2,
    ellipseBox.y + ellipseBox.height / 2
  );
  await openCode(page);
  await expect(page.getByTestId('code-link')).toContainText(
    'Editing “Pipeline”'
  );
});

test('deselecting keeps the link, and the chip stops editing to the sample', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill('Box');
  await source(page).press('Control+Enter');
  await expect(clean(page, 'rectangle-1')).toHaveAttribute('d', stampedBox);

  const box = await canvasBox(page);
  await page.mouse.click(box.x + 40, box.y + 40);
  await expect(page.getByTestId('code-link')).toContainText(
    'Editing “Architecture”'
  );

  await page.getByTestId('code-unlink').click();

  await expect(page.getByTestId('code-link')).toBeHidden();
  await expect
    .poll(() => source(page).inputValue())
    .toContain('title Pipeline');
  await expect(page.getByTestId('code-apply')).toContainText(
    'Generate diagram'
  );
});

test('a linked draft survives a reload without painting until applied', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill('Box');
  await source(page).press('Control+Enter');
  await expect(clean(page, 'rectangle-1')).toHaveAttribute('d', stampedBox);
  await expect(page.getByTestId('save-status')).toHaveAttribute(
    'data-state',
    'saved'
  );

  await source(page).fill('Next draft');
  await expect(page.getByTestId('code-pending')).toContainText('Pending');

  await page.reload();
  await expect(page.getByTestId('canvas')).toHaveAttribute(
    'data-ready',
    'true'
  );

  await selectFrame(page);
  await openCode(page);

  await expect(source(page)).toHaveValue('Next draft');
  await expect(page.getByTestId('code-pending')).toContainText('Pending');
  await expect(clean(page, 'rectangle-1')).toHaveAttribute('d', stampedBox);
});

test('generating a big diagram fits it whole in the view', async ({ page }) => {
  await openBoard(page, { id: 'big-board', shapes: [] });
  await page.getByTestId('empty-code').click();

  // A long rightward chain stamps a frame far wider than the window, so
  // fitting it whole must zoom out from life size rather than land on it.
  const chain = Array.from({ length: 14 }, (_, index) => `Node ${index + 1}`);
  await source(page).fill(
    `title Big\ndirection right\n\n${chain.join(' -> ')}`
  );
  await page.getByTestId('code-apply').click();

  await expect(page.getByTestId('code-status')).toContainText('Added');
  await expect(page.getByTestId('zoom-percentage')).not.toHaveText('100%');
});

test('confirming a stale apply the code rejects closes the dialog and says so', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill('Box');
  await source(page).press('Control+Enter');
  await expect(clean(page, 'rectangle-1')).toHaveAttribute('d', stampedBox);

  // Hand-move the generated figure, which makes its frame stale.
  await drag(page, { x: 180, y: 200 }, { x: 200, y: 200 });
  await expect(page.getByTestId('code-link')).toContainText(
    'was edited on the canvas'
  );

  await source(page).fill('->');
  await source(page).press('Control+Enter');
  await expect(page.getByTestId('code-armed')).toBeVisible();
  await source(page).press('Control+Enter');
  await expect(page.getByTestId('code-confirm')).toBeVisible();

  await page.getByTestId('code-confirm-apply').click();

  await expect(page.getByTestId('code-confirm')).toBeHidden();
  await expect(page.getByTestId('code-status')).toContainText(
    'Couldn’t draw this. Check the code and try again.'
  );
});
