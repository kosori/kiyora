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

test('a Mermaid sequence converts in place and then paints', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill(
    'sequenceDiagram\nAlice->>Bob: Hello Bob, how are you?\nBob-->>Alice: Fine, thanks!'
  );

  await expect(page.getByTestId('code-mermaid-hint')).toBeVisible();
  await expect(clean(page, 'rectangle-1')).toBeHidden();

  await page.getByTestId('code-mermaid-convert').click();
  await expect(source(page)).toHaveValue(
    'sequence\nAlice -> Bob : Hello Bob, how are you?\nBob --> Alice : Fine, thanks!'
  );
  await expect(page.getByTestId('code-mermaid-note')).toBeVisible();
  await expect(page.getByTestId('code-mermaid-hint')).toBeHidden();

  await source(page).press('Control+Enter');
  await expect(clean(page, 'rectangle-1')).toBeVisible();
  await expect.poll(() => board(page).textContent()).toContain('Alice');
  await expect
    .poll(() => board(page).textContent())
    .toContain('Hello Bob, how are you?');
});

test('Convert Mermaid & update converts and paints a flowchart in one gesture', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill('flowchart TD\nA[Start] --> B[Done]');

  await expect(page.getByTestId('code-apply')).toContainText(
    'Convert Mermaid & update'
  );
  await page.getByTestId('code-apply').click();

  await expect.poll(() => board(page).textContent()).toContain('Start');
  await expect.poll(() => board(page).textContent()).toContain('Done');
  await expect(source(page)).toHaveValue(
    'flowchart\nA -> B\ndirection down\nA = Start\nB = Done'
  );
});

test('a Mermaid erDiagram converts in place and then paints its tables', async ({
  page,
}) => {
  await open(page);
  await drawFrame(page);
  await selectFrame(page);
  await openCode(page);
  await source(page).fill(
    'erDiagram\nCUSTOMER ||--o{ ORDER : places\nCUSTOMER {\n  string name\n}\nORDER {\n  int id\n}'
  );

  await expect(page.getByTestId('code-mermaid-hint')).toBeVisible();

  await page.getByTestId('code-mermaid-convert').click();
  await expect(source(page)).toHaveValue(
    'erd\nclass CUSTOMER {\nname string\n}\nclass ORDER {\nid int\n}\nCUSTOMER ||--o{ ORDER : places'
  );
  await expect(page.getByTestId('code-mermaid-note')).toBeVisible();
  await expect(page.getByTestId('code-mermaid-hint')).toBeHidden();

  await source(page).press('Control+Enter');
  await expect.poll(() => board(page).textContent()).toContain('CUSTOMER');
  await expect.poll(() => board(page).textContent()).toContain('ORDER');
  await expect.poll(() => board(page).textContent()).toContain('places');
});
