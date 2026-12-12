const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

const preview = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
preview.searchParams.set('view', 'desktop');

function luminance(rgb) {
  const values = rgb.match(/\d+/g).slice(0, 3).map(Number).map(value => value / 255);
  const [red, green, blue] = values.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

async function assertPrimaryContrast(button, state) {
  const { color, background, filter, label, fill } = await button.evaluate((element, state) => {
    const style = getComputedStyle(element);
    return {
      color: style.color,
      background: style.backgroundColor,
      filter: style.filter,
      fill: style.getPropertyValue(state === 'hover' ? '--signal-hover' : '--signal').trim(),
      label: element.textContent.trim() || element.getAttribute('aria-label'),
    };
  }, state);
  assert.equal(color, 'rgb(255, 255, 255)', label + ' at ' + state);
  const rgb = fill.slice(1).match(/.{2}/g).map(value => parseInt(value, 16));
  assert.equal(background, 'rgb(' + rgb.join(', ') + ')', label + ' fill at ' + state);
  assert.equal(filter, 'none', label + ' filter at ' + state);
  assert.ok(1.05 / (luminance(background) + 0.05) >= 4.5, label + ' contrast at ' + state);
}

async function checkButton(page, button, { hoverOnly = false } = {}) {
  await page.mouse.move(0, 0);
  if (!hoverOnly) await assertPrimaryContrast(button, 'rest');
  await button.hover();
  assert.ok(await button.evaluate(element => element.matches(':hover')));
  await assertPrimaryContrast(button, 'hover');
}

async function open(page, hash) {
  const url = new URL(preview);
  url.hash = hash;
  await page.goto(url.href);
  await page.reload();
}

for (const theme of ['Dark', 'Light']) {
  test('Solid orange buttons keep accessible white text in ' + theme.toLowerCase(), async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(4500);
      const button = name => page.getByRole('button', { name, exact: true });
      const check = (name, options) => checkButton(page, button(name), options);

      await open(page, 'settings-preferences');
      await button(theme).click();
      await open(page, 'chat-decisions');
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme.toLowerCase());
      await button('Edit workspace: Studio').click();
      await check('Save changes');
      await button('Cancel').click();

      await check('Allow once');
      await button('Allow once').click();
      await page.getByRole('radio', { name: 'Keyboard only' }).press('Space');
      await check('Send answer');

      await open(page, 'chat-agents');
      await check('Implement');
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Draft a checklist');
      await check('Send message');

      await open(page, 'chat-composer');
      await page.locator('[data-demo="env-open"]').click();
      await check('Use sample value');
      await button('Sign in').click();
      await check('Continue with demo account');
      await button('Cancel').click();

      const workflowUrl = new URL(preview);
      workflowUrl.searchParams.set('workflow', 'handoff-logic');
      workflowUrl.hash = 'automations';
      await page.goto(workflowUrl.href);
      await check('New workflow');
      await check('Test run');
      await page.locator('[data-workflow-edit="checks"]').click();
      await check('Save instruction');
      await button('Close card editor').click();
      await page.locator('[data-workflow-step-actions="checks"]').click();
      await page.getByRole('menuitem', { name: 'Step settings', exact: true }).click();
      await check('Save step');
      await page.locator('[data-workflow-action="close"]').click();
      await page.locator('.workflow-picker summary').click();
      await button('Workflow settings').click();
      await check('Save settings');
      await page.locator('[data-workflow-action="close"]').click();
      await button('Assign to chat').click();
      await check('Save assignment');
      await page.locator('[data-workflow-action="cancel-chat"]').click();
      await button('Test run').click();
      await button('Approve').waitFor({ timeout: 8000 });
      await check('Approve', { hoverOnly: true });
      await button('Approve').click();

      await button('Schedules').click();
      await check('New schedule');
      await button('New schedule').click();
      await check('Save schedule');
      await button('Cancel').click();

      await button('Webhooks').click();
      await check('New webhook');
      await check('Preview delivery');
      await button('New webhook').click();
      await check('Save webhook');
    } finally {
      await browser.close();
    }
  });
}
