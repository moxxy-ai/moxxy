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
  test('Model search, provider filter and quick selection at ' + width + ' px', async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width, height: 760 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(2000);
      if (width === 320) {
        const settings = new URL(preview);
        settings.hash = 'settings-preferences';
        await page.goto(settings.href);
        await page.getByRole('button', { name: 'Light', exact: true }).click();
      }
      await page.goto(preview.href);
      await page.reload();
      const trigger = page.locator('#chat-model');
      const picker = page.getByRole('dialog', { name: 'Model & usage', exact: true });
      const search = picker.getByRole('searchbox', { name: 'Search models', exact: true });

      await trigger.click();
      assert.ok(await search.isVisible(), 'Search is available without choosing a provider first');
      assert.ok(await search.evaluate(input => input === document.activeElement));
      const anchor = await trigger.boundingBox();
      const panel = await picker.boundingBox();
      assert.ok(panel.y + panel.height <= anchor.y && anchor.y - panel.y - panel.height <= 12, 'Picker opens above the trigger');
      assert.ok(panel.x >= 8 && panel.x + panel.width <= width - 8, 'Picker stays inside the viewport');
      assert.ok(await picker.getByRole('button', { name: 'Claude Sonnet', exact: true }).isVisible());

      await search.fill('OPENAI 5 mini');
      assert.equal(await picker.getByRole('group', { name: 'OpenAI API', exact: true }).getByRole('button').count(), 1);
      const providerFilter = picker.getByRole('button', { name: 'Filter providers: All providers', exact: true });
      assert.equal((await providerFilter.innerText()).trim(), 'All providers');
      await providerFilter.click();
      const close = await picker.getByRole('button', { name: 'Close model picker', exact: true }).boundingBox();
      const filter = await providerFilter.boundingBox();
      assert.ok(Math.abs((close.y + close.height / 2) - (filter.y + filter.height / 2)) <= 0.5);
      await picker.getByRole('button', { name: 'Codex', exact: true }).click();
      assert.equal(await search.inputValue(), 'OPENAI 5 mini');
      assert.ok(await picker.getByText('No models match your search.', { exact: true }).isVisible());
      await picker.getByRole('button', { name: 'Clear model search', exact: true }).click();
      assert.equal(await picker.getByRole('group', { name: 'Codex', exact: true }).getByRole('button').count(), 2);

      await search.fill('astra');
      await search.press('ArrowDown');
      assert.ok(await picker.getByRole('button', { name: 'gpt-6.2-astra', exact: true }).evaluate(button => button === document.activeElement));
      await page.keyboard.press('Enter');
      assert.equal(await picker.isVisible(), false);
      assert.match(await trigger.innerText(), /gpt-6\.2-astra/);

      await trigger.click();
      const current = picker.getByRole('button', { name: 'gpt-6.2-astra', exact: true });
      assert.equal(await current.getAttribute('aria-current'), 'true');
      await picker.locator('#model-settings summary').click();
      const effort = picker.getByRole('slider', { name: 'Effort', exact: true });
      await effort.press('End');
      assert.equal(await effort.getAttribute('aria-valuetext'), 'Extra high');
      await picker.getByRole('switch', { name: 'Fast', exact: true }).press('Space');
      await page.keyboard.press('Escape');
      assert.equal(await picker.isVisible(), false);
      assert.equal(await trigger.evaluate(button => button === document.activeElement), true);
      await trigger.click();
      await picker.locator('#model-settings summary').click();
      assert.equal(await effort.getAttribute('aria-valuetext'), 'Extra high');
      assert.ok(await picker.getByRole('switch', { name: 'Fast', exact: true }).isChecked());

      await picker.locator('#model-usage-details > summary').click();
      await picker.getByRole('button', { name: 'Compact now', exact: true }).click();
      assert.ok(await picker.getByText('Demo context compacted', { exact: true }).isVisible());
      await page.getByRole('heading', { name: 'Release readiness', exact: true }).click();
      assert.equal(await picker.isVisible(), false, 'Clicking outside dismisses the picker');
      await trigger.click();
      await trigger.click();
      assert.equal(await picker.isVisible(), false, 'Clicking the same trigger again dismisses the picker');
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    } finally {
      await browser.close();
    }
  });
}
