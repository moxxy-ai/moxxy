const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

const preview = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
preview.searchParams.set('view', 'desktop');

async function observeNextMove(page) {
  await page.evaluate(() => {
    document.addEventListener('click', () => {
      const row = document.querySelector('[data-chat-flight]');
      const animation = row?.getAnimations()[0];
      if (!animation) {
        window.observedMove = null;
        return;
      }
      animation.pause();
      animation.currentTime = 0;
      const start = row.getBoundingClientRect();
      animation.currentTime = animation.effect.getTiming().duration * 0.3;
      const travelOpacity = getComputedStyle(row).opacity;
      animation.currentTime = animation.effect.getTiming().duration - 0.001;
      const end = row.getBoundingClientRect();
      window.observedMove = {
        sourceY: start.y + start.height / 2,
        destinationY: end.y + end.height / 2,
        duration: animation.effect.getTiming().duration,
        inert: row.inert,
        travelOpacity,
        backplate: getComputedStyle(row.querySelector('.workspace-chat')).backgroundColor,
        siblingMoved: document.querySelector('[data-chat-id="reply"]').getAnimations().length > 0,
      };
      animation.play();
    }, { once: true });
  });
}

async function setup(browser, { reducedMotion = 'no-preference', width = 1440, hasTouch = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion, hasTouch });
  page.setDefaultTimeout(2500);
  await page.goto(preview.href);
  const showSidebar = page.getByRole('button', { name: 'Show sidebar', exact: true });
  if (await showSidebar.isVisible()) await showSidebar.click();
  return {
    page,
    source: page.locator('[data-chat-id="release"]'),
    doneToggle: page.locator('[data-group-toggle="studio:done"]'),
    doneMenuItem: page.locator('#chat-row-menu [data-chat-command="done"]'),
  };
}

for (const [collapsed, width] of [[true, 1440], [false, 1440], [true, 320]]) {
  test('Mark done moves the card toward ' + (collapsed ? 'the collapsed group' : 'its new row') + ' at ' + width + ' px', async () => {
    const browser = await chromium.launch();
    try {
      const { page, source, doneToggle, doneMenuItem } = await setup(browser, { width });
      if (!collapsed) await doneToggle.click();
      const bounds = await source.boundingBox();
      await source.click({ button: 'right' });
      await observeNextMove(page);
      await doneMenuItem.click();
      const move = await page.evaluate(() => window.observedMove);
      assert.ok(move, 'The moved chat animates');
      assert.ok(Math.abs(move.sourceY - (bounds.y + bounds.height / 2)) <= 2, 'The card starts in its original position');
      assert.ok(move.siblingMoved, 'The other rows slide into the available space');
      assert.equal(move.travelOpacity, '1', 'The card stays opaque while crossing neighboring rows');
      assert.equal(move.inert, collapsed, 'An animation copy is inert when the destination row is hidden');
      assert.ok(move.duration > 0 && move.duration <= 300);
      assert.equal(await doneToggle.getAttribute('aria-expanded'), String(!collapsed));
      assert.ok(await page.locator('#workspace-done-studio [data-chat-id="release"]').count());
      await page.locator('[data-chat-flight]').waitFor({ state: 'detached' });
      const targetNode = collapsed ? doneToggle : source;
      await targetNode.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
      const target = await targetNode.boundingBox();
      assert.ok(Math.abs(move.destinationY - (target.y + target.height / 2)) <= 2, 'The trajectory reaches the Done heading or row');
      assert.equal(await source.isVisible(), !collapsed);

      const undo = page.locator('#workspace-undo').getByRole('button', { name: 'Undo' });
      await observeNextMove(page);
      await undo.click();
      const reverse = await page.evaluate(() => window.observedMove);
      assert.ok(reverse && reverse.sourceY > reverse.destinationY, 'Undo sends the card back toward Open');
      assert.equal(await page.locator('#workspace-open-studio [data-chat-id="release"]').isVisible(), true);
    } finally {
      await browser.close();
    }
  });
}

for (const method of ['keyboard', 'reduced motion']) {
  test('Chat moves respect ' + method, async () => {
    const browser = await chromium.launch();
    try {
      const { page, source, doneMenuItem, doneToggle } = await setup(browser, { reducedMotion: method === 'reduced motion' ? 'reduce' : 'no-preference' });
      await source.click({ button: 'right' });
      await observeNextMove(page);
      if (method === 'keyboard') await doneMenuItem.press('Enter');
      else await doneMenuItem.click();
      assert.equal(await page.evaluate(() => window.observedMove), null);
      assert.equal(await page.locator('#workspace-done-studio [data-chat-id="release"]').count(), 1);
      assert.equal(await doneToggle.getAttribute('aria-expanded'), 'false');
      await page.locator('#chat-menu > summary').click();
      await observeNextMove(page);
      const pin = page.locator('#chat-pin-action');
      if (method === 'keyboard') await pin.press('Enter');
      else await pin.click();
      assert.equal(await page.evaluate(() => window.observedMove), null);
      assert.equal(await page.locator('#workspace-pinned-studio [data-chat-id="release"]').isVisible(), true);
    } finally {
      await browser.close();
    }
  });
}

test('Undo starts from the card’s current position during a move', async () => {
  const browser = await chromium.launch();
  try {
    const { page, source, doneMenuItem } = await setup(browser);
    await source.click({ button: 'right' });
    await page.evaluate(() => {
      document.addEventListener('click', () => {
        const ghost = document.querySelector('[data-chat-flight="ghost"]');
        const animation = ghost.getAnimations()[0];
        animation.pause();
        animation.currentTime = 45;
      }, { once: true });
    });
    await doneMenuItem.click();
    const ghost = await page.locator('[data-chat-flight="ghost"]').boundingBox();
    await observeNextMove(page);
    await page.locator('#workspace-undo').getByRole('button', { name: 'Undo' }).click();
    const reverse = await page.evaluate(() => window.observedMove);
    assert.ok(Math.abs(reverse.sourceY - (ghost.y + ghost.height / 2)) <= 2);
    assert.equal(await page.locator('[data-chat-flight="ghost"]').count(), 0);
  } finally {
    await browser.close();
  }
});

for (const width of [1440, 320]) {
  test('Pinning and unpinning preserve the animated card’s slot at ' + width + ' px', async () => {
    const browser = await chromium.launch();
    try {
      const hasTouch = width === 320;
      const { page } = await setup(browser, { width, hasTouch });
      const source = page.locator('[data-chat-id="live"]');
      const openRowMenu = row => hasTouch ? row.locator('[data-chat-actions]').tap() : row.click({ button: 'right' });
      const activate = button => hasTouch ? button.tap() : button.click();
      const open = page.locator('#workspace-open-studio');
      const order = () => open.locator('[data-chat-id]').evaluateAll(rows => rows.map(row => row.dataset.chatId));
      const originalOrder = await order();
      const rowMenu = page.locator('#chat-row-menu');
      const command = name => rowMenu.locator('[data-chat-command="' + name + '"]');
      await openRowMenu(source);
      await activate(command('down'));
      const savedOrder = await order();
      assert.notDeepEqual(savedOrder, originalOrder, 'The fixture is manually reordered through the sidebar menu');

      const start = await source.boundingBox();
      await openRowMenu(source);
      await observeNextMove(page);
      await activate(command('pin'));
      const pinnedMove = await page.evaluate(() => window.observedMove);
      assert.ok(pinnedMove, 'Pin chat should animate');
      assert.match(pinnedMove.backplate, /^rgb\(/, 'The moving card has an opaque background over neighboring rows');
      assert.ok(Math.abs(pinnedMove.sourceY - (start.y + start.height / 2)) <= 2);
      const pinned = page.locator('#workspace-pinned-studio [data-chat-id="live"]');
      assert.ok(await pinned.isVisible());
      await page.locator('[data-chat-flight]').waitFor({ state: 'detached' });
      const target = await pinned.boundingBox();
      assert.ok(Math.abs(pinnedMove.destinationY - (target.y + target.height / 2)) <= 2);

      await openRowMenu(pinned);
      await observeNextMove(page);
      await activate(command('pin'));
      const unpinnedMove = await page.evaluate(() => window.observedMove);
      assert.ok(unpinnedMove && unpinnedMove.destinationY > unpinnedMove.sourceY, 'Unpin starts an animation back to Open');
      await page.locator('[data-chat-flight]').waitFor({ state: 'detached' });
      assert.deepEqual(await order(), savedOrder);
      assert.equal(await page.locator('#workspace-pinned-studio').count(), 0);
      const restored = await source.boundingBox();
      assert.ok(Math.abs(unpinnedMove.destinationY - (restored.y + restored.height / 2)) <= 2);
    } finally {
      await browser.close();
    }
  });
}

test('Pin from the chat header and Undo share the sidebar animation', async () => {
  const browser = await chromium.launch();
  try {
    const { page } = await setup(browser);
    await page.locator('#chat-menu > summary').click();
    await observeNextMove(page);
    await page.locator('#chat-pin-action').click();
    assert.ok(await page.evaluate(() => window.observedMove), 'The header uses the same motion');
    await page.locator('[data-chat-flight]').waitFor({ state: 'detached' });
    await observeNextMove(page);
    await page.locator('#workspace-undo').getByRole('button', { name: 'Undo' }).click();
    assert.ok(await page.evaluate(() => window.observedMove), 'Undo animates the card back');
    assert.ok(await page.locator('#workspace-open-studio [data-chat-id="release"]').isVisible());
  } finally {
    await browser.close();
  }
});

async function openRemoveDialog(page, source, hasTouch = false) {
  const remove = page.locator('#chat-row-menu [data-chat-command="remove"]');
  if (hasTouch) {
    await source.locator('[data-chat-actions]').tap();
    await remove.tap();
  } else {
    await source.click({ button: 'right' });
    await remove.click();
  }
  return page.getByRole('dialog', { name: 'Remove chat' });
}

for (const width of [1440, 320]) {
  test('Removing a chat fades its card and closes the gap at ' + width + ' px', async () => {
    const browser = await chromium.launch();
    try {
      const hasTouch = width === 320;
      const { page, source } = await setup(browser, { width, hasTouch });
      const reply = page.locator('[data-chat-id="reply"]');
      const originalSource = await source.boundingBox();
      const originalReply = await reply.boundingBox();
      const dialog = await openRemoveDialog(page, source, hasTouch);
      const message = await dialog.locator('#chat-action-message').textContent();
      await page.evaluate(() => {
        document.querySelector('#chat-action-form').addEventListener('submit', () => {
          const ghost = document.querySelector('[data-chat-flight="ghost"]');
          const replyRow = document.querySelector('[data-chat-id="reply"]');
          const fade = ghost?.getAnimations()[0];
          const move = replyRow.getAnimations()[0];
          if (!fade || !move) return;

          fade.pause();
          move.pause();
          fade.currentTime = 0;
          move.currentTime = 0;
          const ghostTop = ghost.getBoundingClientRect().top;
          const replyTop = replyRow.getBoundingClientRect().top;
          const startOpacity = Number(getComputedStyle(ghost).opacity);
          fade.currentTime = fade.effect.getTiming().duration * .5;
          move.currentTime = move.effect.getTiming().duration * .5;
          window.removalMotion = {
            inert: ghost.inert && ghost.getAttribute('aria-hidden') === 'true',
            ghostTop,
            replyTop,
            startOpacity,
            midOpacity: Number(getComputedStyle(ghost).opacity),
            midReplyTop: replyRow.getBoundingClientRect().top,
          };
          fade.play();
          move.play();
        }, { once: true });
      });
      const confirm = dialog.getByRole('button', { name: 'Remove', exact: true });
      if (hasTouch) await confirm.tap();
      else await confirm.click();

      const removal = await page.evaluate(() => window.removalMotion);
      assert.ok(removal, 'The removed card fades while its sibling moves');
      assert.ok(removal.inert, 'The animation copy is hidden from the accessibility tree');
      assert.ok(Math.abs(removal.ghostTop - originalSource.y) <= 2);
      assert.ok(Math.abs(removal.replyTop - originalReply.y) <= 2);
      assert.equal(removal.startOpacity, 1);
      assert.ok(removal.midOpacity > 0 && removal.midOpacity < 1);

      await page.locator('[data-chat-flight="ghost"]').waitFor({ state: 'detached' });
      await reply.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
      const finalReply = await reply.boundingBox();
      assert.ok(Math.abs(finalReply.y - originalSource.y) <= 2);
      assert.ok(removal.midReplyTop > finalReply.y && removal.midReplyTop < originalReply.y);
      assert.match(message, /This is permanent/);
      assert.match(await page.locator('#sample-toast').textContent(), /Chat removed/);
      assert.ok(await page.locator('#sample-toast').isVisible());
      assert.equal(await page.getByRole('button', { name: 'Undo', exact: true }).isVisible(), false);
      assert.equal(await source.count(), 0);
      assert.notEqual(await page.locator('#page-title').textContent(), 'Release readiness');
      await page.reload();
      assert.equal(await source.count(), 0);
    } finally {
      await browser.close();
    }
  });
}

for (const method of ['keyboard', 'reduced motion']) {
  test('Removing a chat respects ' + method, async () => {
    const browser = await chromium.launch();
    try {
      const { page, source } = await setup(browser, { reducedMotion: method === 'reduced motion' ? 'reduce' : 'no-preference' });
      const dialog = await openRemoveDialog(page, source);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      assert.equal(await source.count(), 1);
      const confirm = (await openRemoveDialog(page, source)).getByRole('button', { name: 'Remove', exact: true });
      if (method === 'keyboard') await confirm.press('Enter');
      else await confirm.click();
      assert.equal(await source.count(), 0);
      assert.equal(await page.locator('[data-chat-flight]').count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Undo', exact: true }).isVisible(), false);
    } finally {
      await browser.close();
    }
  });
}
