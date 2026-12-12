const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

const preview = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
preview.searchParams.set('view', 'desktop');

for (const width of [1440, 320]) {
  test('The chat header starts and ends voice mode at ' + width + ' px', async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width === 320 });
      page.setDefaultTimeout(2500);
      await page.goto(preview.href);

      const start = page.getByRole('button', { name: 'Start voice conversation', exact: true });
      const end = page.getByRole('button', { name: 'End voice conversation', exact: true });
      const focus = page.getByRole('button', { name: 'Focus mode', exact: true });
      const dictation = page.getByRole('button', { name: 'Voice input preview', exact: true });
      const panel = page.getByRole('region', { name: 'Voice mode', exact: true });
      await start.waitFor();
      const bounds = await start.boundingBox();
      const focusBounds = await focus.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= focusBounds.x, 'The handset fits before Focus mode');
      assert.equal(await start.getAttribute('aria-pressed'), 'false');

      await dictation.click();
      assert.equal(await panel.isVisible(), false, 'Dictation does not start voice mode');
      await dictation.click();

      if (width === 320) await start.tap();
      else await start.press('Space');
      assert.ok(await panel.isVisible());
      assert.equal(await panel.getByRole('status').textContent(), 'Listening');
      assert.equal(await end.getAttribute('aria-pressed'), 'true');
      assert.equal(await end.locator('use').getAttribute('href'), '#i-phone-down');
      assert.equal(await page.locator('#dictation-hint').isVisible(), false);

      await panel.getByRole('button', { name: 'Mute', exact: true }).click();
      assert.equal(await panel.getByRole('status').textContent(), 'Microphone off');
      await panel.getByRole('button', { name: 'Unmute', exact: true }).click();
      assert.equal(await panel.getByRole('status').textContent(), 'Listening');

      await panel.getByRole('button', { name: 'End voice mode', exact: true }).click();
      assert.equal(await panel.isVisible(), false);
      assert.equal(await start.evaluate(node => node === document.activeElement), true);
      await start.click();
      await end.click();
      assert.equal(await panel.isVisible(), false);
      assert.equal(await start.getAttribute('aria-pressed'), 'false');

      await start.click();
      const sidebar = page.getByRole('button', { name: 'Show sidebar', exact: true });
      if (await sidebar.isVisible()) await sidebar.click();
      await page.locator('[data-session="reply"]').click();
      assert.equal(await panel.isVisible(), false, 'Switching chats clears the active call preview');
      assert.equal(await start.getAttribute('aria-pressed'), 'false');
    } finally {
      await browser.close();
    }
  });
}
