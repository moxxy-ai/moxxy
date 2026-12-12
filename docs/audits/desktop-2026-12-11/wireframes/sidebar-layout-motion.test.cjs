const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

const preview = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
preview.searchParams.set('view', 'desktop');

async function setup(browser, width = 1440, reducedMotion = 'no-preference', hasTouch = false) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion, hasTouch });
  page.setDefaultTimeout(2500);
  await page.goto(preview.href);
  const show = page.getByRole('button', { name: 'Show sidebar', exact: true });
  if (await show.isVisible()) await show.click();
  return page;
}

async function settle(node) {
  await node.evaluate(element => Promise.allSettled(element.getAnimations().map(animation => animation.finished)));
}

test('Drag opens a gap before release and settles the card in the saved order', async () => {
  const browser = await chromium.launch();
  try {
    const page = await setup(browser);
    const group = page.locator('#workspace-open-studio');
    const card = group.locator('[data-chat-id="release"]');
    const reply = group.locator('[data-chat-id="reply"]');
    const target = group.locator('[data-chat-id="errors"]');
    const order = () => group.locator('[data-chat-id]').evaluateAll(rows => rows.map(row => row.dataset.chatId));
    const original = await order();
    const start = await card.boundingBox();
    const destination = await target.boundingBox();
    const x = start.x + start.width / 2;
    const endY = destination.y + destination.height - 4;

    await page.mouse.move(x, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, endY, { steps: 6 });
    await settle(reply);
    assert.deepEqual(await order(), original, 'The saved order is unchanged before release');
    assert.ok(Math.abs((await reply.boundingBox()).y - start.y) <= 2, 'The sibling moves into the lifted card’s old slot');
    const held = await card.boundingBox();
    assert.ok(Math.abs(held.y + held.height / 2 - endY) <= 2, 'The lifted card follows the pointer');

    await page.evaluate(() => {
      window.addEventListener('pointerup', () => {
        const card = document.querySelector('[data-chat-id="release"]');
        const animation = card.getAnimations()[0];
        if (!animation) return;
        animation.pause();
        animation.currentTime = 0;
        window.dropStart = card.getBoundingClientRect().y;
        animation.play();
      }, { once: true });
    });
    await page.mouse.up();
    assert.ok(Math.abs((await page.evaluate(() => window.dropStart)) - held.y) <= 2, 'The drop animation begins where the card was released');
    await settle(card);
    const destinationOrder = await order();
    assert.equal(destinationOrder.indexOf('release'), destinationOrder.indexOf('errors') + 1);
    await page.reload();
    assert.deepEqual(await order(), destinationOrder, 'The new order is restored after reload');
  } finally {
    await browser.close();
  }
});

test('Cancelling a drag restores the cards without changing their order', async () => {
  const browser = await chromium.launch();
  try {
    const page = await setup(browser);
    const group = page.locator('#workspace-open-studio');
    const card = group.locator('[data-chat-id="release"]');
    const order = () => group.locator('[data-chat-id]').evaluateAll(rows => rows.map(row => row.dataset.chatId));
    const original = await order();
    const start = await card.boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2, start.y + 110, { steps: 5 });
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#workspace-tree').getAttribute('data-reordering'), null);
    await page.mouse.up();
    await settle(card);
    assert.deepEqual(await order(), original);
    assert.ok(Math.abs((await card.boundingBox()).y - start.y) <= 2);
  } finally {
    await browser.close();
  }
});

async function observeCreation(page, selector) {
  await page.evaluate(selector => {
    document.addEventListener('submit', () => {
      const row = document.querySelector(selector);
      window.creationFrames = row?.getAnimations()[0]?.effect.getKeyframes() ?? [];
    }, { once: true });
  }, selector);
}

const creationCases = [
  [1440, 'no-preference', 'pointer'], [320, 'no-preference', 'pointer'],
  [1440, 'reduce', 'pointer'], [1440, 'no-preference', 'keyboard'],
];
for (const [width, reducedMotion, input] of creationCases) {
  test('Workspace and chat creation at ' + width + ' px with ' + input + ' and ' + reducedMotion, async () => {
    const browser = await chromium.launch();
    try {
      const page = await setup(browser, width, reducedMotion);
      const submit = button => input === 'keyboard' ? button.press('Enter') : button.click();
      const create = () => page.getByRole('button', { name: 'Create', exact: true }).click();
      const expectEntry = async () => {
        const frames = await page.evaluate(() => window.creationFrames);
        if (reducedMotion === 'reduce' || input === 'keyboard') assert.deepEqual(frames, []);
        else {
          assert.ok(frames.length >= 2, 'The entry has an animation');
          assert.ok(Number(frames[0].opacity) < 1);
          assert.equal(Number(frames.at(-1).opacity), 1);
        }
      };
      await create();
      await page.getByRole('menuitem', { name: 'New workspace', exact: true }).click();
      await page.getByRole('textbox', { name: 'Workspace name' }).fill('Motion lab');
      await observeCreation(page, '[data-workspace^="workspace-"]');
      await submit(page.getByRole('button', { name: 'Create workspace', exact: true }));
      await expectEntry();
      const workspace = page.locator('[data-workspace^="workspace-"]');
      assert.ok(await workspace.getByText('Motion lab', { exact: true }).isVisible());

      await create();
      await page.getByRole('menuitem', { name: 'New chat', exact: true }).click();
      await page.getByRole('textbox', { name: 'Chat name (optional)' }).fill('Motion study');
      await observeCreation(page, width === 320 ? '#empty-chat' : '[data-chat-id^="chat-"]');
      await submit(page.getByRole('button', { name: 'Create chat', exact: true }));
      await expectEntry();
      assert.equal(await page.getByRole('heading', { name: 'Motion study', exact: true }).count(), 1);
      await page.reload();
      if (width === 320) await page.getByRole('button', { name: 'Show sidebar', exact: true }).click();
      const toggle = workspace.getByRole('button', { name: /Motion lab/ }).first();
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
      assert.ok(await workspace.getByRole('button', { name: 'Motion study', exact: true }).isVisible());
    } finally {
      await browser.close();
    }
  });
}

for (const reducedMotion of ['no-preference', 'reduce']) {
  test('Touch drag at 320 px with ' + reducedMotion, async () => {
    const browser = await chromium.launch();
    try {
      const page = await setup(browser, 320, reducedMotion, true);
      const touch = await page.context().newCDPSession(page);
      const group = page.locator('#workspace-open-studio');
      const card = group.locator('[data-chat-id="release"]');
      const avatar = await card.locator('.workspace-avatar').boundingBox();
      const neighbor = group.locator('[data-chat-id="reply"]');
      const initialNeighbor = await neighbor.boundingBox();
      const target = await group.locator('[data-chat-id="errors"]').boundingBox();
      const x = avatar.x + avatar.width / 2;
      const startY = avatar.y + avatar.height / 2;
      const endY = target.y + target.height - 4;
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: startY }] });
      for (let step = 1; step <= 6; step++) {
        const y = startY + (endY - startY) * step / 6;
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
      }
      await group.locator('[data-drop-side]').waitFor();
      await settle(neighbor);
      const y = (await neighbor.boundingBox()).y;
      if (reducedMotion === 'reduce') assert.ok(Math.abs(y - initialNeighbor.y) <= 1);
      else assert.ok(y < initialNeighbor.y - 20);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const order = await group.locator('[data-chat-id]').evaluateAll(rows => rows.map(row => row.dataset.chatId));
      assert.equal(order.indexOf('release'), order.indexOf('errors') + 1);
    } finally {
      await browser.close();
    }
  });
}

async function openWorkspaceRemoval(page, name) {
  await page.getByRole('button', { name: 'Edit workspace: ' + name, exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Edit workspace', exact: true });
  await editor.getByRole('button', { name: 'Remove workspace', exact: true }).click();
  return page.getByRole('dialog', { name: 'Remove workspace', exact: true });
}

for (const width of [1440, 320]) {
  test('Workspace removal fades its chats and shifts the next workspace at ' + width + ' px', async () => {
    const browser = await chromium.launch();
    try {
      const page = await setup(browser, width, 'no-preference', width === 320);
      const studio = page.locator('[data-workspace="studio"]');
      const next = page.locator('[data-workspace="automation"]');
      const studioBounds = await studio.boundingBox();
      const nextBounds = await next.boundingBox();
      const dialog = await openWorkspaceRemoval(page, 'Studio');
      assert.match(await dialog.textContent(), /Studio.*8 chats/s);
      assert.equal(await dialog.getByRole('button', { name: 'Cancel' }).evaluate(node => node === document.activeElement), true);
      await page.keyboard.press('Escape');
      assert.equal(await studio.count(), 1);
      const editor = page.getByRole('dialog', { name: 'Edit workspace', exact: true });
      await editor.getByRole('button', { name: 'Remove workspace', exact: true }).click();

      await page.evaluate(() => {
        document.querySelector('#workspace-remove-form').addEventListener('submit', () => {
          const ghost = document.querySelector('[data-workspace-exit]');
          const next = document.querySelector('[data-workspace="automation"]');
          const fade = ghost?.getAnimations()[0];
          const move = next.getAnimations()[0];
          if (!fade || !move) return;

          fade.pause();
          move.pause();
          fade.currentTime = 0;
          move.currentTime = 0;
          const ghostTop = ghost.getBoundingClientRect().top;
          const nextTop = next.getBoundingClientRect().top;
          fade.currentTime = fade.effect.getTiming().duration * .5;
          move.currentTime = move.effect.getTiming().duration * .5;
          window.workspaceExit = {
            inert: ghost.inert && ghost.getAttribute('aria-hidden') === 'true',
            includesChat: ghost.textContent.includes('Release readiness'),
            ghostTop,
            nextTop,
            midOpacity: Number(getComputedStyle(ghost).opacity),
            midNextTop: next.getBoundingClientRect().top,
          };
          fade.play();
          move.play();
        }, { once: true });
      });

      const confirm = dialog.getByRole('button', { name: 'Remove workspace', exact: true });
      if (width === 320) await confirm.tap();
      else await confirm.click();
      const exit = await page.evaluate(() => window.workspaceExit);
      assert.ok(exit, 'The removed workspace fades as the next workspace moves');
      assert.ok(exit.inert && exit.includesChat, 'The exiting workspace and its chats are a single inert visual');
      assert.ok(Math.abs(exit.ghostTop - studioBounds.y) <= 2);
      assert.ok(Math.abs(exit.nextTop - nextBounds.y) <= 2);
      assert.ok(exit.midOpacity > 0 && exit.midOpacity < 1);

      await page.locator('[data-workspace-exit]').waitFor({ state: 'detached' });
      await settle(next);
      const finalY = (await next.boundingBox()).y;
      assert.ok(Math.abs(finalY - studioBounds.y) <= 2);
      assert.ok(exit.midNextTop > finalY && exit.midNextTop < nextBounds.y);
      assert.equal(await studio.count(), 0);
      assert.equal(await page.locator('[data-chat-id="release"]').count(), 0);
      assert.notEqual(await page.locator('#page-title').textContent(), 'Release readiness');
      assert.equal(await page.getByRole('button', { name: 'Undo', exact: true }).isVisible(), false);
      await page.reload();
      assert.equal(await studio.count(), 0);
      assert.equal(await next.count(), 1);
    } finally {
      await browser.close();
    }
  });
}

test('The last workspace can be removed with the keyboard and the sidebar can start again', async () => {
  const browser = await chromium.launch();
  try {
    const page = await setup(browser);
    for (const name of ['Studio', 'Automation lab', 'Product notes', 'Support']) {
      const dialog = await openWorkspaceRemoval(page, name);
      await dialog.getByRole('button', { name: 'Remove workspace', exact: true }).press('Enter');
      assert.equal(await page.locator('[data-workspace-exit]').count(), 0);
    }
    assert.equal(await page.locator('[data-workspace]').count(), 0);
    assert.ok(await page.getByText('No workspaces yet.', { exact: false }).isVisible());
    await page.reload();
    assert.equal(await page.locator('[data-workspace]').count(), 0);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New chat', exact: true }).click();
    await page.getByRole('textbox', { name: 'Workspace name' }).fill('Fresh start');
    await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
    assert.ok(await page.getByText('Fresh start', { exact: true }).isVisible());
  } finally {
    await browser.close();
  }
});
