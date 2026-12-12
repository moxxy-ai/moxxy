const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

const preview = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
preview.searchParams.set('view', 'desktop');

async function inPreview(width, run) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 500 });
    page.setDefaultTimeout(2500);
    await page.goto(preview.href);
    await run(page);
  } finally {
    await browser.close();
  }
}

async function openAutomations(page) {
  const sidebar = page.getByRole('button', { name: 'Show sidebar', exact: true });
  if (await sidebar.isVisible()) await sidebar.click();
  await page.getByRole('button', { name: 'Automations', exact: true }).click();
}

async function settle(locator) {
  await locator.evaluate(element => Promise.allSettled(element.getAnimations({ subtree: true })
    .filter(animation => animation.effect.getTiming().iterations !== Infinity)
    .map(animation => animation.finished)));
}

async function touchDrag(page, from, to) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (let step = 1; step <= 8; step++) {
      const x = from.x + (to.x - from.x) * step / 8;
      const y = from.y + (to.y - from.y) * step / 8;
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await session.detach();
  }
}

async function center(locator) {
  const { x, y, width, height } = await locator.boundingBox();
  return { x: x + width / 2, y: y + height / 2 };
}

async function summaryTextLayout(text) {
  await text.scrollIntoViewIfNeeded();
  return text.evaluate(element => {
    const row = element.closest('summary').getBoundingClientRect();
    const textRange = document.createRange();
    textRange.selectNodeContents(element);
    const lines = [...textRange.getClientRects()].filter(rect => rect.width > 0);
    return {
      lines: lines.length,
      fits: lines.length > 0 && lines.every(rect =>
        rect.left >= row.left && rect.right <= row.right + 1 &&
        rect.top >= row.top && rect.bottom <= row.bottom + 1 &&
        rect.left >= 0 && rect.right <= window.innerWidth),
    };
  });
}

for (const width of [1440, 1024, 390, 320]) {
  test('Review team keeps its label and statuses readable at ' + width + ' px', () => inPreview(width, async page => {
    const url = new URL(preview);
    url.hash = 'chat-agents';
    await page.goto(url.href);
    await page.reload();
    await page.evaluate(() => document.fonts.ready);

    const conversation = page.getByLabel('Conversation', { exact: true });
    const title = conversation.getByText('Review team', { exact: true });
    const totals = conversation.getByText('1 done · 1 failed · 1 in the background', { exact: true });
    assert.deepEqual(await summaryTextLayout(title), { lines: 1, fits: true }, 'The full Review team label fits on one line');
    assert.equal((await summaryTextLayout(totals)).fits, true, 'All three statuses in the team summary fit without clipping');
    for (const [agent, status] of [['Test review', 'Done'], ['Accessibility review', 'Failed'], ['Release notes', 'In the background']]) {
      const row = conversation.locator('summary').filter({ has: page.getByText(agent, { exact: true }) });
      assert.deepEqual(await summaryTextLayout(row.getByText(status, { exact: true })), { lines: 1, fits: true }, agent + ' shows its full status');
    }

    await title.click();
    assert.equal(await conversation.getByText('Test review', { exact: true }).isVisible(), false);
    assert.equal(await totals.isVisible(), true);
    await title.click();
    assert.equal(await conversation.getByText('Test review', { exact: true }).isVisible(), true);
  }));
}

for (const width of [390, 320]) {
  test('Workflow cards can be moved by touch and retain their new position at ' + width + ' px', () => inPreview(width, async page => {
    await openAutomations(page);
    const board = page.locator('.workflow-viewport');
    const card = page.getByRole('button', { name: /Test review/ }).filter({ hasText: 'Test review' });
    const neighbor = page.getByRole('button', { name: /Review handoff/ }).filter({ hasText: 'Review handoff' });
    const relativePosition = async () => {
      const current = await card.boundingBox();
      const reference = await neighbor.boundingBox();
      return [(current.x - reference.x) / current.width, (current.y - reference.y) / current.width];
    };
    await settle(board);
    const pick = await center(card);
    await touchDrag(page, pick, { x: pick.x + 45, y: pick.y + 44 });
    const moved = await center(card);
    assert.ok(Math.abs(moved.x - pick.x - 45) <= 2 && Math.abs(moved.y - pick.y - 44) <= 2, 'The card lands at the point where the finger released it');
    const saved = await relativePosition();
    await page.reload();
    await openAutomations(page);
    await settle(board);
    const restored = await relativePosition();
    assert.ok(restored.every((coordinate, axis) => Math.abs(coordinate - saved[axis]) <= 0.02), 'The new position relative to the other cards survives reload');
  }));

  test('A touch drag from an output port attaches the link to the destination at ' + width + ' px', () => inPreview(width, async page => {
    await openAutomations(page);
    const board = page.locator('.workflow-viewport');
    await settle(board);
    const output = board.locator('[data-workflow-port="out"][data-port-node="checks"]');
    const input = board.locator('[data-workflow-port="in"][data-port-node="notes"]');
    const connection = board.locator('[data-workflow-edge="checks"][data-workflow-to="notes"] .workflow-edge-hit');
    assert.equal(await connection.count(), 0);
    await touchDrag(page, await center(output), await center(input));
    assert.equal(await connection.count(), 1, 'The connection can be selected on the board after the gesture');
  }));
}

for (const width of [390, 320]) {
  test('Work panel keeps keyboard focus in its visible controls and restores the opener at ' + width + ' px', () => inPreview(width, async page => {
    const opener = page.getByRole('button', { name: 'Work panel', exact: true });
    const close = page.getByRole('button', { name: 'Close work panel', exact: true });
    await opener.press('Enter');
    assert.equal(await close.evaluate(element => element === document.activeElement), true, 'Opening the panel moves focus to its close button');
    const panel = page.getByRole('dialog', { name: 'Work panel' });
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let step = 0; step < 7; step++) {
        await page.keyboard.press(key);
        assert.equal(await panel.evaluate(element => element.contains(document.activeElement)), true, 'Focus remains in Work panel with ' + key);
      }
    }
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), false);
    assert.equal(await opener.evaluate(element => element === document.activeElement), true);
  }));
}

for (const width of [1440, 1024]) {
  test('Work panel and the chat remain operable side by side at ' + width + ' px', () => inPreview(width, async page => {
    await page.getByRole('button', { name: 'Work panel', exact: true }).click();
    const message = page.getByRole('textbox', { name: 'Message', exact: true });
    await message.fill('Continue in the conversation');
    assert.equal(await message.inputValue(), 'Continue in the conversation');
    await page.getByRole('tab', { name: 'Diff', exact: true }).click();
    assert.equal(await page.getByRole('tabpanel', { name: 'Diff' }).isVisible(), true);
  }));
}

for (const width of [1440, 1024, 390, 320]) {
  test('Model search, provider filter and close stay in place while results change at ' + width + ' px', () => inPreview(width, async page => {
    await page.locator('#chat-model').click();
    const picker = page.getByRole('dialog', { name: 'Model & usage' });
    const search = picker.getByRole('searchbox', { name: 'Search models' });
    const filter = picker.getByRole('button', { name: /Filter providers/ });
    const close = picker.getByRole('button', { name: 'Close model picker' });
    await settle(picker);
    const geometry = () => Promise.all([search, filter, close].map(control => control.boundingBox()));
    const positions = await geometry();
    const contextUsage = picker.getByText('Context usage', { exact: true });
    const usageBefore = await contextUsage.boundingBox();
    await search.fill('no-such-model');
    const empty = picker.getByText('No models match your search.');
    assert.equal(await empty.isVisible(), true);
    const usageAfter = await contextUsage.boundingBox();
    assert.ok(Math.abs(usageAfter.y - usageBefore.y) <= 1, 'The settings footer stays in place when the result list is empty');
    for (const [index, box] of (await geometry()).entries()) {
      assert.ok(Math.abs(box.y - positions[index].y) <= 1, 'Filtering keeps the controls in place');
    }
    assert.equal(await search.evaluate(element => element === document.activeElement), true);
    await filter.click();
    assert.equal(await picker.getByRole('group', { name: 'Providers', exact: true }).isVisible(), true);
    for (const [index, box] of (await geometry()).entries()) {
      assert.ok(Math.abs(box.y - positions[index].y) <= 1, 'Opening providers keeps the controls in place');
    }
  }));
}

for (const width of [1024, 390, 320]) {
  test('Month cells open a day with full schedule names and times at ' + width + ' px', () => inPreview(width, async page => {
    await openAutomations(page);
    await page.getByRole('button', { name: 'Schedules', exact: true }).click();
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    const calendar = page.getByRole('region', { name: 'Schedule calendar' });
    const day = calendar.getByRole('button', { name: '2 schedules on Friday 11 December', exact: true });
    assert.equal(await day.isVisible(), true, 'A compact month cell shows an event count without cutting off the titles');
    await day.click();
    const agenda = page.getByRole('complementary', { name: 'Upcoming and details' });
    assert.equal(await agenda.getByRole('heading', { name: 'Friday 11 December' }).isVisible(), true);
    for (const [label, time] of [['Morning briefing', '09:00'], ['Release check-in', '17:30']]) {
      const row = agenda.getByRole('button', { name: new RegExp(label + '.*' + time) });
      assert.equal(await row.isVisible(), true);
      assert.equal(await row.getByText(label, { exact: true }).evaluate(name => name.scrollWidth <= name.clientWidth + 1), true);
    }
    await agenda.getByRole('button', { name: 'Back to upcoming' }).click();
    assert.equal(await day.evaluate(element => element === document.activeElement), true);
  }));
}

test('At 1440 px the month grid shows full schedule names directly in the cells', () => inPreview(1440, async page => {
  await openAutomations(page);
  await page.getByRole('button', { name: 'Schedules', exact: true }).click();
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  const labels = await page.locator('.automation-event:visible strong').evaluateAll(elements => elements.map(element => ({
    name: element.textContent, fits: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1,
  })));
  assert.ok(labels.length > 10, 'The monthly grid shows each event directly');
  assert.deepEqual(labels.filter(label => !label.fits).map(label => label.name), []);
}));

for (const width of [1440, 1024, 390, 320]) {
  test('Step settings from the card menu keep the graph in view and return focus at ' + width + ' px', () => inPreview(width, async page => {
    await openAutomations(page);
    const step = page.getByRole('button', { name: /^Prompt.*Test review/ });
    const actions = page.getByRole('button', { name: 'Step actions for Test review', exact: true });
    const canvas = page.locator('.workflow-viewport');
    await settle(canvas);
    await actions.scrollIntoViewIfNeeded();
    const [before, beforeMenu] = await Promise.all([step.boundingBox(), canvas.boundingBox()]);
    if (width < 500) await actions.tap();
    else await actions.press('Enter');
    const menu = page.getByRole('menu', { name: 'Step actions', exact: true });
    const settings = menu.getByRole('menuitem', { name: 'Step settings', exact: true });
    await settings.waitFor();
    assert.equal(await actions.getAttribute('aria-expanded'), 'true');
    assert.equal(await settings.evaluate(control => control === document.activeElement), true);
    assert.deepEqual(await canvas.boundingBox(), beforeMenu);
    await settings.press('Escape');
    assert.equal(await menu.isVisible(), false);
    assert.equal(await actions.evaluate(control => control === document.activeElement), true);
    await actions.click();
    await settings.click();
    assert.equal(await menu.isVisible(), false);
    const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
    assert.equal(await inspector.getByRole('heading', { name: 'Edit Prompt' }).isVisible(), true);
    assert.equal(await inspector.getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Test review');
    await settle(inspector);
    const [editorBox, graphBox, selectedBox] = await Promise.all([inspector.boundingBox(), canvas.boundingBox(), step.boundingBox()]);
    assert.ok(graphBox.y < 800 && Math.min(graphBox.y + graphBox.height, 900) - Math.max(graphBox.y, 0) >= 100,
      'The visible part of the graph stays on screen');
    assert.ok(graphBox && selectedBox, 'The board and selected step stay visible while editing');
    assert.ok(selectedBox.x >= graphBox.x && selectedBox.x + selectedBox.width <= graphBox.x + graphBox.width + 1);
    assert.ok(selectedBox.y >= graphBox.y && selectedBox.y + selectedBox.height <= graphBox.y + graphBox.height + 1);
    assert.ok(editorBox.y >= 0 && editorBox.y < 800, 'The inspector begins inside the window');
    if (width >= 1024) {
      assert.ok(graphBox.x + graphBox.width <= editorBox.x + 1, 'The form and the graph occupy distinct columns');
      assert.ok(Math.abs(graphBox.y - editorBox.y) <= 1, 'The editor aligns with the top of the graph');
      assert.ok(Math.abs(graphBox.y + graphBox.height - editorBox.y - editorBox.height) <= 1, 'The editor aligns with the bottom of the graph');
    } else {
      assert.ok(graphBox.y + graphBox.height <= editorBox.y + 1, 'The narrow editor sits below the graph');
    }
    await inspector.getByRole('button', { name: 'Close inspector' }).click();
    assert.equal(await inspector.isVisible(), false);
    assert.equal(await actions.evaluate(element => element === document.activeElement), true);
    await settle(canvas);
    const after = await step.boundingBox();
    assert.ok(Math.abs(before.x - after.x) <= 2 && Math.abs(before.y - after.y) <= 2, 'The original view of the board is restored');
  }));
}

for (const width of [390, 320]) {
  test('Workflow descriptions reserve complete lines above their card footer at ' + width + ' px', () => inPreview(width, async page => {
    await openAutomations(page);
    const descriptions = await page.locator('.workflow-node-copy').evaluateAll(elements => elements.map(element => {
      const copy = element.getBoundingClientRect();
      const footer = element.closest('.workflow-node').querySelector('.workflow-node-footer').getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
      return { bottom: copy.bottom, footer: footer.top, lines: element.clientHeight / lineHeight };
    }));
    assert.ok(descriptions.length >= 5);
    for (const description of descriptions) {
      assert.ok(description.lines >= 1.95 && description.lines <= 2.05, 'Long descriptions show two full lines without part of a third');
      assert.ok(description.bottom <= description.footer + 1, 'The description stays above the card footer');
    }
  }));
}

for (const width of [1440, 1024, 390, 320]) {
  test('Muting and unmuting keep the voice preview and composer in the same position at ' + width + ' px', () => inPreview(width, async page => {
    await page.getByRole('button', { name: 'Start voice conversation', exact: true }).click();
    const voice = page.getByRole('region', { name: 'Voice mode' });
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    const end = voice.getByRole('button', { name: 'End voice mode', exact: true });
    const before = await Promise.all([voice.boundingBox(), composer.boundingBox(), end.boundingBox()]);
    for (const [action, label] of [['Mute', 'Microphone off'], ['Unmute', 'Listening']]) {
      await voice.getByRole('button', { name: action, exact: true }).click();
      assert.equal(await voice.getByRole('status').textContent(), label);
      const positions = await Promise.all([voice.boundingBox(), composer.boundingBox(), end.boundingBox()]);
      for (const [index, box] of positions.entries()) {
        assert.ok(Math.abs(box.y - before[index].y) <= 1 && Math.abs(box.height - before[index].height) <= 1, 'The voice state changes without shifting nearby controls');
      }
    }
  }));
}

for (const width of [1440, 1024, 390, 320]) {
  test('Chat removal moves the next workspace together with the remaining rows at ' + width + ' px', () => inPreview(width, async page => {
    const sidebar = page.getByRole('button', { name: 'Show sidebar', exact: true });
    if (await sidebar.isVisible()) await sidebar.click();
    const row = page.locator('[data-chat-id="reply"]');
    if (width >= 500) await row.hover();
    await row.locator('[data-chat-actions]').click();
    await page.getByRole('menuitem', { name: 'Remove', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Remove chat', exact: true });
    const rowAfter = page.locator('[data-chat-id="errors"]');
    const workspace = page.locator('[data-workspace="automation"]');
    const heading = workspace.getByRole('button', { name: /Automation lab/ }).first();
    const before = await Promise.all([rowAfter.boundingBox(), workspace.boundingBox(), heading.boundingBox()]);
    await dialog.locator('form').evaluate(form => {
      form.addEventListener('submit', () => {
        const getY = selector => document.querySelector(selector).getBoundingClientRect().y;
        window.chatRemovalFrames = [];
        const record = () => {
          window.chatRemovalFrames.push([
            getY('[data-chat-id="errors"]'),
            getY('[data-workspace="automation"]'),
            getY('[data-workspace-toggle="automation"]'),
          ]);
          if (window.chatRemovalFrames.length < 24) requestAnimationFrame(record);
        };
        record();
      }, { once: true });
    });
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.waitForFunction(() => window.chatRemovalFrames?.length === 24);
    const frames = await page.evaluate(() => window.chatRemovalFrames);
    assert.ok(Math.abs(frames[0][1] - before[1].y) <= 2, 'The next workspace starts moving from its original position');
    assert.ok(before[1].y - frames.at(-1)[1] > 35, 'The next workspace settles in the space created by removal');
    for (const [rowY, workspaceY, headingY] of frames) {
      assert.ok(Math.abs((rowY - before[0].y) - (workspaceY - before[1].y)) <= 2, 'The workspace and the row close the gap together');
      assert.ok(Math.abs((headingY - workspaceY) - (before[2].y - before[1].y)) <= 2, 'The heading stays in its own workspace throughout the move');
    }
  }));
}

test('The sidebar brand has balanced horizontal insets in its button', () => inPreview(1440, async page => {
  const logo = page.getByRole('button', { name: 'Moxxy, go to chat' });
  const insets = await logo.evaluate(button => {
    const box = button.getBoundingClientRect();
    const [image, name] = button.children;
    return [
      image.getBoundingClientRect().left - box.left,
      box.right - name.getBoundingClientRect().right,
    ];
  });
  assert.ok(Math.abs(insets[0] - insets[1]) <= 1, 'The mark and its label have equal breathing room around them');
}));
