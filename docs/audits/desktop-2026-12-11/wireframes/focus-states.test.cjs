const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

const preview = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
preview.searchParams.set('view', 'desktop');

async function open(page, hash) {
  const url = new URL(preview);
  url.hash = hash;
  await page.goto(url.href);
  await page.reload();
}

async function focusStyle(target) {
  return target.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      width: style.outlineStyle === 'none' ? '0px' : style.outlineWidth,
      offset: style.outlineOffset,
      color: style.outlineColor,
      border: style.borderTopColor,
      focusColor: getComputedStyle(document.documentElement).getPropertyValue('--focus').trim(),
      focused: element.matches(':focus-visible'),
    };
  });
}

function asRGB(hex) {
  return 'rgb(' + hex.slice(1).match(/.{2}/g).map(channel => parseInt(channel, 16)).join(', ') + ')';
}

async function checkRing(target, label, expectedColor) {
  const { width, offset, color, focusColor } = await focusStyle(target);
  assert.equal(width, '1px', label + ' ring width');
  assert.equal(offset, '-1px', label + ' ring inset');
  assert.equal(color, expectedColor ?? asRGB(focusColor), label + ' ring color');
}

async function checkField(field, label) {
  const { width, border, focusColor } = await focusStyle(field);
  assert.equal(width, '0px', label + ' has a single border');
  assert.equal(border, asRGB(focusColor), label + ' focus border');
}

for (const theme of ['Dark', 'Light']) {
  test('Pointer and keyboard focus are consistent in ' + theme.toLowerCase(), async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(4500);
      const button = name => page.getByRole('button', { name, exact: true });
      const outline = async (target, label) => assert.equal((await focusStyle(target)).width, '0px', label);

      await open(page, 'settings-preferences');
      await button(theme).click();
      await open(page, 'chat-agents');
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme.toLowerCase());

      const focus = button('Focus mode');
      await focus.hover();
      await outline(focus, 'Focus mode hover');
      await focus.click();
      await outline(focus, 'Focus mode click');
      await focus.click();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      assert.ok((await focusStyle(focus)).focused);
      await checkRing(focus, 'Focus mode keyboard');

      await button('Work panel').click();
      const terminal = page.getByRole('tab', { name: 'Terminal', exact: true });
      await terminal.hover();
      await outline(terminal, 'Work panel tab hover');
      await terminal.click();
      await outline(terminal, 'Work panel tab click');
      await page.keyboard.press('ArrowRight');
      await checkRing(page.getByRole('tab', { name: 'Files', exact: true }), 'Work panel tab keyboard');
      await button('Close work panel').click();

      const sidebarSearch = page.locator('#workspace-filter');
      await sidebarSearch.hover();
      await outline(page.locator('.workspace-filter'), 'Sidebar search hover');
      await sidebarSearch.click();
      await outline(sidebarSearch, 'Sidebar search input');
      await checkRing(page.locator('.workspace-filter'), 'Sidebar search frame');

      await page.locator('[data-clear-composer="mode"]').hover();
      await outline(page.locator('[data-clear-composer="mode"]'), 'Plan mode badge hover');

      await page.locator('#chat-model').click();
      const modelSearch = page.locator('#model-search');
      await outline(modelSearch, 'Model search input');
      await checkRing(page.locator('.model-search'), 'Model search frame');
      const currentModel = page.locator('[data-choose-model][aria-current]');
      await currentModel.hover();
      await outline(currentModel, 'Current model hover');
      await modelSearch.press('ArrowDown');
      await checkRing(currentModel, 'Current model keyboard');
      await button('Close model picker').click();

      await button('Edit workspace: Studio').click();
      await checkField(page.locator('#create-name'), 'Workspace name');
      await page.keyboard.press('Tab');
      await checkRing(page.locator('#workspace-color-options label:has(input:checked)'), 'Workspace color keyboard');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();

      await open(page, 'chat-live');
      await button('Queue sample').click();
      await button('Stop response').click();
      await button('Edit message').first().click();
      await checkField(page.locator('#queue-edit-text'), 'Queued message');
      await button('Close message editor').click();

      await open(page, 'automations');
      const schedules = button('Schedules');
      await schedules.hover();
      await outline(schedules, 'Schedules hover');
      await schedules.click();
      await outline(schedules, 'Schedules click');
      await button('Workflows').click();
      await button('Assign to chat').click();
      await outline(page.locator('[data-workflow-chat-filter]'), 'Workflow chat search input');
      await checkRing(page.locator('.workflow-chat-search'), 'Workflow chat search frame');
      await page.locator('[data-workflow-action="cancel-chat"]').click();
      const step = page.locator('[data-workflow-edit]').first();
      await step.hover();
      await outline(step, 'Workflow card hover');
      await step.click();
      await outline(step, 'Workflow card click');
      await outline(step.locator('..'), 'Workflow card frame click');
      await page.getByRole('button', { name: 'Close card editor', exact: true }).click();
      await step.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await checkRing(step.locator('..'), 'Workflow card keyboard');
    } finally {
      await browser.close();
    }
  });
}

test('Chat action buttons and icons sit on the vertical center of their rows', async () => {
  const browser = await chromium.launch();
  try {
    for (const [width, hasTouch] of [[1440, false], [320, true]]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch, reducedMotion: 'reduce' });
      await open(page, 'chat-decisions');
      const showSidebar = page.getByRole('button', { name: 'Show sidebar', exact: true });
      if (await showSidebar.isVisible()) await showSidebar.click();

      for (const id of ['decisions', 'release']) {
        const row = page.locator('[data-chat-id="' + id + '"]');
        if (!hasTouch) await row.hover();
        const offsets = await row.evaluate(element => {
          const center = part => {
            const { top, height } = part.getBoundingClientRect();
            return top + height / 2;
          };
          const action = element.querySelector('.row-state-action');
          const middle = center(element);
          return [center(action) - middle, center(action.querySelector('svg')) - middle];
        });
        assert.ok(offsets.every(offset => Math.abs(offset) <= 0.5), width + ' px ' + id + ': ' + offsets.join(', '));
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
