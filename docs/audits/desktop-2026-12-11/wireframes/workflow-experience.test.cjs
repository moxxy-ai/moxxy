const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

async function inWorkflow(width, run) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce', hasTouch: width < 500 });
    page.setDefaultTimeout(4500);
    const url = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
    url.searchParams.set('view', 'desktop');
    url.hash = 'automations';
    await page.goto(url.href);
    await run(page, name => page.getByRole('button', { name, exact: typeof name === 'string' }));
  } finally {
    await browser.close();
  }
}

test('A step test accepts sample inputs and records a separate result', () => inWorkflow(1440, async (page, button) => {
  await openStepSettings(page, 'Ready to share?');
  await button('Test this step').click();
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const check = inspector.getByRole('textbox', { name: 'Test review', exact: true });
  await check.fill('');
  await button('Run step preview').click();
  assert.equal(await check.evaluate(input => input.validity.valueMissing), true);
  await check.fill('All desktop checks passed.');
  await inspector.getByRole('textbox', { name: 'Release notes', exact: true }).fill('No release blockers.');
  await button('Run step preview').click();
  await inspector.getByText('Route: Then', { exact: true }).waitFor();
  assert.match(await inspector.innerText(), /All desktop checks passed/);
  await button('Close inspector').click();
  await button('History').click();
  await inspector.getByText('Step test · Ready to share?', { exact: true }).waitFor();
}));

test('A scheduled preview shows why a rejected approval blocks delivery', () => inWorkflow(390, async (page, button) => {
  await button(/Trigger.*Manual/).click();
  const editor = page.getByRole('dialog', { name: 'Edit trigger' });
  await choose(editor, 'Start workflow', 'Schedule');
  await editor.getByLabel('Time', { exact: true }).fill('16:00');
  await button('Save trigger').click();
  await button(/Trigger.*Schedule/).waitFor();
  await button('Test run').click();
  await button('Reject').click();
  await button('Test run').waitFor();
  await button(/Delivery.*Blocked/).click();
  const delivery = page.getByRole('dialog', { name: 'Edit delivery' });
  await delivery.getByText('Delivery was blocked because Review handoff was rejected.', { exact: true }).waitFor();
  await button('Close card editor').click();
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  await button('History').click();
  await button(/View run/).first().click();
  await button(/^Approval.*Review handoff/).click();
  await inspector.getByText('Rejected', { exact: true }).waitFor();
  await inspector.getByText('Operator rejected this step. Delivery was blocked.', { exact: true }).waitFor();
}));

test('Insert data adds a typed upstream reference that resolves in the step preview', () => inWorkflow(320, async (page, button) => {
  await openStepSettings(page, 'Ready to share?');
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const instruction = inspector.getByRole('textbox', { name: 'Instruction' });
  await instruction.fill('Review: ');
  await instruction.press('End');
  await inspector.getByText('Insert data', { exact: true }).click();
  await button('Test review · Text').click();
  assert.equal(await instruction.inputValue(), 'Review: {{ steps.checks.output }}');
  await button('Save step').click();
  await openStepSettings(page, 'Ready to share?');
  await button('Test this step').click();
  await inspector.getByRole('textbox', { name: 'Test review', exact: true }).fill('Two desktop checks passed.');
  await inspector.getByRole('textbox', { name: 'Release notes', exact: true }).fill('The checklist is ready.');
  await button('Run step preview').click();
  await inspector.getByText('Review: Two desktop checks passed.', { exact: true }).waitFor();
}));

test('AI edits show a diff before applying and support undo', () => inWorkflow(1440, async (page, button) => {
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  await button('Edit with AI').click();
  await inspector.getByRole('textbox', { name: 'What should change?' }).fill('Rename Test review to Desktop checks');
  await button('Preview change').click();
  await inspector.getByRole('heading', { name: 'Proposed change' }).waitFor();
  await inspector.getByText('Desktop checks', { exact: true }).waitFor();
  await button(/^Prompt.*Test review/).waitFor();
  assert.equal(await button(/^Prompt.*Desktop checks/).count(), 0);
  await button('Apply change').click();
  await button(/^Prompt.*Desktop checks/).waitFor();
  await button('Undo AI change').click();
  await button(/^Prompt.*Test review/).waitFor();
  assert.equal(await button(/^Prompt.*Desktop checks/).count(), 0);
}));

test('A selected run can compare the same step across different branch outcomes', () => inWorkflow(1024, async (page, button) => {
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  await button('Test run').click();
  await button('Approve').click();
  await button('Test run').waitFor();
  await openStepSettings(page, 'Ready to share?');
  await choose(inspector, 'Path to test', 'Otherwise');
  await button('Save step').click();
  await button(/^Condition.*Ready to share/).click();
  const condition = page.getByRole('dialog', { name: 'Edit condition for Ready to share?', exact: true });
  await condition.getByRole('textbox').fill('Check the updated handoff.');
  await button('Save condition').click();
  await button('Test run').click();
  await button('Test run').waitFor();
  await button('History').click();
  await button(/View run/).first().click();
  await button('Compare with previous run').click();
  await button(/^Condition.*Ready to share/).click();
  await inspector.getByText('Route: Else', { exact: true }).waitFor();
  await inspector.getByRole('heading', { name: 'Previous run' }).waitFor();
  await inspector.getByText('Route: Then', { exact: true }).waitFor();
}));

test('The example has two inspectable runs before the first local test', () => inWorkflow(390, async (page, button) => {
  await button('History').click();
  assert.equal(await button(/View run/).count(), 2);
  await button(/View run/).first().click();
  await button('Compare with previous run').click();
  const gate = page.locator('article').filter({ has: button(/^Condition.*Ready to share/) });
  await gate.getByText('Changed', { exact: true }).waitFor();
  await button(/^Condition.*Ready to share/).click();
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  await inspector.getByText('Route: Then', { exact: true }).waitFor();
  await inspector.getByText('Route: Else', { exact: true }).waitFor();
}));

test('Trigger and delivery labels fit the compact toolbar at 320 px', () => inWorkflow(320, async (page, button) => {
  for (const [name, value] of [[/Trigger.*Manual/, 'Manual'], [/Delivery.*Assigned chat/, 'Assigned chat']]) {
    const text = button(name).getByText(value, { exact: true });
    await text.waitFor();
    assert.equal(await text.evaluate(label => label.scrollWidth <= label.clientWidth + 1), true, value + ' fits without truncation');
  }
}));

test('History is reachable before scrolling on a compact board', () => inWorkflow(320, async (page, button) => {
  const history = await button('History').boundingBox();
  assert.ok(history.y + history.height <= 900);
}));

test('History and AI keep the workflow graph in view', () => inWorkflow(390, async (page, button) => {
  const graph = page.locator('.workflow-viewport');
  for (const name of ['History', 'Edit with AI']) {
    await button(name).click();
    const box = await graph.boundingBox();
    assert.ok(box && box.y + box.height > 100 && box.y < 675, String(name) + ' keeps the graph on screen');
    await button('Close inspector').click();
  }
}));

test('Step settings use one aligned set of controls and an approval switch', () => inWorkflow(390, async (page, button) => {
  await openStepSettings(page, 'Test review');
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const approval = inspector.getByRole('switch', { name: 'Ask for approval' });
  assert.equal(await approval.count(), 1);
  assert.equal(await approval.isChecked(), false);
  await approval.press('Space');
  assert.equal(await approval.isChecked(), true);
  assert.equal(await approval.evaluate(input => getComputedStyle(input.parentElement).outlineStyle), 'solid');
  const name = inspector.getByRole('textbox', { name: 'Name', exact: true });
  const task = inspector.getByRole('textbox', { name: 'Prompt', exact: true });
  const options = workflowChoice(inspector, 'Run this step');
  const [nameBox, taskBox, optionBox] = await Promise.all([name.boundingBox(), task.boundingBox(), options.boundingBox()]);
  assert.ok(Math.abs(nameBox.x - taskBox.x) < 1 && Math.abs(nameBox.width - taskBox.width) < 1);
  assert.ok(Math.abs(nameBox.height - optionBox.height) < 1 && nameBox.height >= 44);
  assert.equal(await task.evaluate(field => getComputedStyle(field).resize), 'none');
  await options.click();
  const group = inspector.getByRole('radiogroup', { name: 'Run this step' });
  await group.waitFor();
  const icon = options.locator('svg').first();
  assert.equal(await icon.evaluate(el => getComputedStyle(el).transform), 'none', 'Only the chevron turns when a menu opens');
  assert.equal((await icon.boundingBox()).width, (await group.locator('svg').first().boundingBox()).width);
  assert.equal(await group.getByRole('radio').count(), 2);
  assert.equal(await group.evaluate(list => [...list.querySelectorAll('label')].every(row => {
    const glyphs = row.querySelectorAll('svg');
    return glyphs.length === 2 && row.getBoundingClientRect().height >= 44;
  })), true, 'Each option has its own symbol and a separate selection mark');
  await options.press('Escape');
  await button('Save step').click();
  await button(/^Approval.*Test review/).waitFor();
  await openStepSettings(page, 'Test review');
  assert.equal(await approval.isChecked(), true);
  await approval.tap();
  await button('Save step').click();
  await button(/^Prompt.*Test review/).waitFor();
}));

test('Loop repeat controls support increments, keyboard input and saved limits', () => inWorkflow(320, async (page, button) => {
  await button('Add step').tap();
  await button('Loop').tap();
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const count = inspector.getByRole('spinbutton', { name: 'Maximum repeats', exact: true });
  const fewer = button('Decrease repeats');
  const more = button('Increase repeats');
  await count.waitFor();
  assert.equal(await more.count(), 1);
  await count.fill('1');
  assert.equal(await fewer.isDisabled(), true);
  await more.tap();
  assert.equal(await count.inputValue(), '2');
  await count.fill('49');
  await more.press('Enter');
  assert.equal(await count.inputValue(), '50');
  assert.equal(await more.isDisabled(), true);
  await fewer.tap();
  await button('Save step').tap();
  await page.reload();
  await openStepSettings(page, 'Loop');
  assert.equal(await count.inputValue(), '49');
}));

test('Dependency rows have readable checked and keyboard-focused states', () => inWorkflow(390, async (page, button) => {
  await openStepSettings(page, 'Test review');
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const dependencies = inspector.locator('summary').filter({ hasText: 'Run after' });
  await dependencies.press('Enter');
  const choice = inspector.getByRole('checkbox', { name: 'Release notes', exact: true });
  await choice.scrollIntoViewIfNeeded();
  const style = () => choice.evaluate(input => {
    const control = getComputedStyle(input);
    const row = input.closest('label');
    return {
      fill: control.backgroundColor,
      rowHeight: row.getBoundingClientRect().height,
      outline: control.outlineStyle,
      outlineWidth: parseFloat(control.outlineWidth),
    };
  });
  const before = await style();
  assert.ok(before.rowHeight >= 44, 'The entire label row is a comfortable touch target');
  await choice.press('Space');
  assert.equal(await choice.isChecked(), true);
  const checked = await style();
  assert.notEqual(checked.fill, before.fill, 'The checked control has a filled surface');
  assert.ok(checked.outline !== 'none' && checked.outlineWidth > 0, 'Keyboard focus stays visible on the checkbox');
  await button('Save step').click();
  await openStepSettings(page, 'Test review');
  await dependencies.click();
  assert.equal(await choice.isChecked(), true, 'The displayed selection matches the saved graph');
}));

for (const width of [1440, 1024, 390, 320]) {
  test('Run history restores the selected graph and explains a step at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    await button('Test run').click();
    await button('Approve').click();
    await button('Test run').waitFor();
    await page.reload();
    await button('History').click();
    await button(/View run/).first().click();
    await page.getByRole('status', { name: 'Selected run' }).waitFor();
    await button(/^Condition.*Ready to share/).click();
    const details = page.getByRole('complementary', { name: 'Workflow inspector' });
    for (const label of ['Inputs', 'Output', 'Status']) {
      await details.getByText(label, { exact: true }).waitFor();
    }
    assert.match(await details.innerText(), /Test review.*Release notes/s);
    assert.match(await details.innerText(), /Then/);
    await button('Close inspector').click();
    await button('Back to workflow').click();
    await openStepSettings(page, 'Test review');
    await details.getByRole('heading', { name: 'Edit Prompt' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }));
}

test('Step settings reveal conditions and retries only when chosen and retain advanced values', () => inWorkflow(320, async (page, button) => {
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const condition = inspector.getByRole('textbox', { name: 'Rule to check' });
  const attempts = workflowChoice(inspector, 'Retry attempts');
  const card = page.getByRole('article').filter({ has: button(/^Prompt.*Test review/) });
  assert.equal(await card.getByText('checks', { exact: true }).count(), 0, 'The graph presents the step name without its key');
  await openStepSettings(page, 'Test review');
  const customKey = inspector.getByRole('textbox', { name: 'Custom step key' });
  assert.equal(await workflowChoice(inspector, 'Step key').isVisible(), true);
  assert.equal(await customKey.isVisible(), false);
  assert.equal(await condition.isVisible(), false);
  assert.equal(await attempts.isVisible(), false);
  await choose(inspector, /Run this step/, 'Only when a rule is true');
  await condition.fill('{{ steps.notes.output }}');
  await choose(inspector, /If this step can’t finish/, 'Try again');
  await choose(inspector, 'Retry attempts', '2 attempts');
  await choose(inspector, /If this step can’t finish/, 'Keep going');
  assert.equal(await attempts.isVisible(), false);
  await choose(inspector, /If this step can’t finish/, 'Try again');
  assert.equal(await attempts.innerText(), '2 attempts');
  await choose(inspector, 'Step key', 'Enter a custom key');
  await customKey.fill('desktop_checks');
  await choose(inspector, /Result format/, 'Structured data (JSON)');
  await button('Save step').click();
  await openStepSettings(page, 'Test review');
  assert.equal(await condition.inputValue(), '{{ steps.notes.output }}');
  assert.equal(await attempts.innerText(), '2 attempts');
  assert.equal(await workflowChoice(inspector, 'Step key').innerText(), 'Current key · desktop_checks');
  assert.equal(await workflowChoice(inspector, 'Result format').innerText(), 'Structured data (JSON)');
  await choose(inspector, /Run this step/, 'Every time');
  await button('Save step').click();
  await openStepSettings(page, 'Test review');
  assert.equal(await condition.isVisible(), false);
  await choose(inspector, /Run this step/, 'Only when a rule is true');
  assert.equal(await condition.inputValue(), '');
}));

test('The schedule time can be picked to the minute or typed and corrected at 320 px', () => inWorkflow(320, async (page, button) => {
  await button(/Trigger.*Manual/).tap();
  const editor = page.getByRole('dialog', { name: 'Edit trigger' });
  await choose(editor, 'Start workflow', 'Schedule');
  const field = editor.getByLabel('Time', { exact: true });
  const picker = editor.getByLabel('Choose time', { exact: true });
  const hours = editor.getByRole('group', { name: 'Hours', exact: true });
  const minutes = editor.getByRole('group', { name: 'Minutes', exact: true });
  assert.equal(await picker.count(), 1);
  const graph = page.locator('.workflow-viewport');
  const before = await graph.boundingBox();
  await picker.tap();
  await hours.getByRole('button', { name: '18', exact: true }).tap();
  await minutes.getByRole('button', { name: '37', exact: true }).tap();
  assert.equal(await field.inputValue(), '18:37');
  assert.equal(await hours.isVisible(), false);
  await assertGraphInView(page, before);
  await picker.press('Enter');
  const current = hours.getByRole('button', { name: '18', exact: true });
  await current.waitFor();
  assert.equal(await current.getAttribute('aria-pressed'), 'true');
  await current.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  assert.equal(await picker.evaluate(el => el === document.activeElement), true);
  assert.equal(await editor.isVisible(), true);
  assert.equal(await field.inputValue(), '19:37');
  await field.fill('25:21');
  await button('Save trigger').tap();
  assert.equal(await field.evaluate(el => el === document.activeElement && !el.validity.valid), true);
  await field.fill('06:09');
  await button('Save trigger').tap();
  await page.reload();
  await button(/Trigger.*Schedule.*06:09/).waitFor();
}));

test('Date and time errors appear beside the field and clear on correction', () => inWorkflow(390, async (page, button) => {
  await button(/Trigger.*Manual/).tap();
  const trigger = page.getByRole('dialog', { name: 'Edit trigger' });
  await choose(trigger, 'Start workflow', 'Schedule');
  const field = trigger.getByLabel('Time', { exact: true });
  await field.fill('25:00');
  await button('Save trigger').tap();
  assert.equal(await field.getAttribute('aria-invalid'), 'true');
  assert.match(await trigger.getByRole('alert').innerText(), /00:00 to 23:59/);
  await field.fill('0730');
  assert.equal(await trigger.getByRole('alert').count(), 0);
  await button('Save trigger').tap();
  await button(/Trigger.*Schedule.*07:30/).waitFor();
  await button('Schedules').tap();
  await button('New schedule').tap();
  const schedule = page.getByRole('dialog', { name: 'New schedule', exact: true });
  await schedule.getByLabel('Name', { exact: true }).fill('Morning check');
  await schedule.getByLabel('What should Moxxy do?', { exact: true }).fill('Check the release.');
  const date = schedule.getByLabel('Date', { exact: true });
  await date.fill('2027-02-29');
  await button('Save schedule').tap();
  assert.equal(await date.getAttribute('aria-invalid'), 'true');
  assert.match(await schedule.getByRole('alert').innerText(), /YYYY-MM-DD/);
  await date.fill('2027-02-28');
  await schedule.getByLabel('Choose date', { exact: true }).press('Enter');
  await schedule.getByRole('button', { name: 'Sunday 28 February' }).press('ArrowRight');
  await page.keyboard.press('Enter');
  assert.equal(await date.inputValue(), '2027-03-01');
  assert.equal(await schedule.getByRole('alert').count(), 0);
  await button('Save schedule').tap();
  await schedule.waitFor({ state: 'hidden' });
}));

test('Clock displays hours and minutes on a common row, even on the hour', () => inWorkflow(320, async (page, button) => {
  await button(/Trigger.*Manual/).tap();
  const editor = page.getByRole('dialog', { name: 'Edit trigger' });
  await choose(editor, 'Start workflow', 'Schedule');
  await editor.getByLabel('Time', { exact: true }).fill('16:00');
  await editor.getByLabel('Choose time', { exact: true }).tap();
  const selected = editor.getByRole('button', { pressed: true });
  await selected.first().waitFor();
  const assertAligned = async () => {
    const positions = await selected.evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
    assert.equal(positions.length, 2);
    assert.ok(Math.abs(positions[0] - positions[1]) <= 1, 'Selected hour and minute should align');
  };
  await assertAligned();
  await selected.first().press('ArrowDown');
  await page.keyboard.press('Enter');
  await assertAligned();
}));

test('Schedule and webhook editors share the board menus and save the selected chat', () => inWorkflow(320, async (page, button) => {
  await button('Schedules').tap();
  await button('New schedule').tap();
  const editor = page.getByRole('dialog', { name: 'New schedule', exact: true });
  assert.equal(await editor.locator('select').count(), 0, 'Schedule uses the shared choices');
  await editor.getByRole('textbox', { name: 'Name', exact: true }).fill('Monday handoff');
  const date = editor.getByLabel('Date', { exact: true });
  await date.fill('2026-12-11');
  await editor.getByLabel('Choose date', { exact: true }).tap();
  await button('Next month').last().tap();
  await editor.getByText('January 2027', { exact: true }).waitFor();
  await editor.getByRole('button', { name: 'Previous month' }).tap();
  await editor.getByRole('button', { name: 'Monday 14 December', exact: true }).tap();
  assert.equal(await date.inputValue(), '2026-12-14');
  await editor.getByLabel('Choose time', { exact: true }).tap();
  await editor.getByRole('group', { name: 'Hours' }).getByRole('button', { name: '13' }).tap();
  await editor.getByRole('group', { name: 'Minutes' }).getByRole('button', { name: '15' }).tap();
  await choose(editor, 'Repeat', 'Every week');
  const target = editor.getByLabel('Choose chat', { exact: true });
  await target.tap();
  const search = editor.getByRole('searchbox', { name: 'Search chats' });
  await search.fill('Release readiness');
  await editor.getByRole('radiogroup', { name: 'Chats' }).getByText('Release readiness', { exact: true }).tap();
  assert.equal(await target.innerText(), 'Release readiness');
  await editor.getByRole('textbox', { name: 'What should Moxxy do?' }).fill('Check release progress.');
  await button('Save schedule').tap();
  await page.getByText('Every week · 13:15', { exact: true }).waitFor();
  await button('Edit').tap();
  const edit = page.getByRole('dialog', { name: 'Edit schedule', exact: true });
  assert.equal(await edit.getByLabel('Date', { exact: true }).inputValue(), '2026-12-14');
  assert.equal(await edit.getByLabel('Choose chat', { exact: true }).innerText(), 'Release readiness');
  await button('Cancel').tap();

  await button('Webhooks').tap();
  await button('New webhook').tap();
  const hook = page.getByRole('dialog', { name: 'New webhook', exact: true });
  assert.equal(await hook.getByLabel('Date', { exact: true }).isVisible(), false);
  assert.equal(await hook.locator('select').count(), 0);
  await hook.getByLabel('Choose chat', { exact: true }).press('Enter');
  await hook.getByRole('searchbox').fill('Agent response');
  await hook.getByRole('searchbox').press('Escape');
  assert.equal(await hook.isVisible(), true);
  assert.equal(await hook.getByRole('searchbox').isVisible(), false);
  await hook.getByLabel('Choose chat', { exact: true }).click();
  await hook.getByRole('radiogroup', { name: 'Chats' }).getByText('Agent response', { exact: true }).click();
  await hook.getByLabel('Name', { exact: true }).fill('Build ready');
  await hook.getByLabel('Event name', { exact: true }).fill('build.ready');
  await hook.getByLabel('What should Moxxy do?', { exact: true }).fill('Check the build.');
  await button('Save webhook').click();
  await page.getByRole('heading', { name: 'Build ready', exact: true }).waitFor();
}));

test('Tab leaves one field menu at a time and Enter confirms a choice without saving the whole card', () => inWorkflow(1024, async (page, button) => {
  await button(/Trigger.*Manual/).click();
  const editor = page.getByRole('dialog', { name: 'Edit trigger' });
  const start = workflowChoice(editor, 'Start workflow');
  await start.press('Enter');
  const manual = editor.getByRole('radio', { name: 'Manual', exact: true });
  await manual.waitFor();
  await manual.press('ArrowDown');
  await page.keyboard.press('Tab');
  const frequency = workflowChoice(editor, 'Frequency');
  assert.equal(await frequency.evaluate(control => control === document.activeElement), true);
  assert.equal(await manual.isVisible(), false);
  await frequency.press('Enter');
  const daily = editor.getByRole('radio', { name: 'Daily', exact: true });
  await daily.press('Space');
  await daily.press('Enter');
  assert.equal(await editor.isVisible(), true);
  assert.equal(await daily.isVisible(), false);
  assert.equal(await frequency.innerText(), 'Daily');
  assert.equal(await frequency.evaluate(control => control === document.activeElement), true);
}));

test('Workflow choices support keyboard selection and Escape without losing the canvas', () => inWorkflow(390, async (page, button) => {
  await button(/Trigger.*Manual/).click();
  const inspector = page.getByRole('dialog', { name: 'Edit trigger' });
  const control = workflowChoice(inspector, 'Start workflow');
  assert.equal(await control.innerText(), 'Manual');
  await control.press('Enter');
  const manual = inspector.getByRole('radio', { name: 'Manual', exact: true });
  await manual.waitFor();
  await control.press('Tab');
  assert.equal(await manual.evaluate(input => input === document.activeElement), true);
  await manual.press('ArrowDown');
  const schedule = inspector.getByRole('radio', { name: 'Schedule', exact: true });
  assert.equal(await schedule.isChecked(), true);
  assert.equal(await inspector.getByLabel('Time', { exact: true }).isVisible(), true);
  await schedule.press('Escape');
  assert.equal(await schedule.isVisible(), false);
  assert.equal(await control.innerText(), 'Schedule');
  assert.equal(await control.evaluate(element => element === document.activeElement), true);
  assert.equal(await page.locator('.workflow-viewport').isVisible(), true);
  await button('Save trigger').click();
  await button(/Trigger.*Schedule/).waitFor();
}));

test('One Run after control summarizes, adds and removes dependencies', () => inWorkflow(1440, async (page, button) => {
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const release = inspector.getByRole('checkbox', { name: 'Release notes', exact: true });
  const runAfter = inspector.locator('summary').filter({ hasText: 'Run after' });
  await openStepSettings(page, 'Test review');
  assert.equal(await release.isVisible(), false);
  await runAfter.click();
  await release.check();
  await button('Save step').click();
  await openStepSettings(page, 'Test review');
  assert.match(await runAfter.innerText(), /Release notes/);
  assert.equal(await inspector.getByText('Incoming connections', { exact: true }).count(), 0);
  await runAfter.click();
  await release.uncheck();
  await button('Save step').click();
  await openStepSettings(page, 'Test review');
  assert.match(await runAfter.innerText(), /No steps selected/);
}));

test('A sub-workflow can be selected from saved workflows and remains selected after reload', () => inWorkflow(1440, async (page, button) => {
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  await button('Add step').click();
  await button('Sub-workflow').click();
  await button('Close card editor').click();
  await openStepSettings(page, 'Sub-workflow');
  const target = 'Release handoff · logic example';
  const choice = workflowChoice(inspector, 'Workflow to run');
  assert.equal(await choice.innerText(), 'Choose a workflow');
  await choice.click();
  const choices = inspector.getByRole('radiogroup', { name: 'Workflow to run' });
  assert.equal(await choices.getByText('Prepare a release handoff', { exact: true }).count(), 0);
  await choices.getByText(target, { exact: true }).click();
  await button('Save step').click();
  await page.reload();
  await openStepSettings(page, 'Sub-workflow');
  assert.equal(await choice.innerText(), target);
  assert.equal(await inspector.getByRole('textbox', { name: 'Workflow name', exact: true }).isVisible(), false);
}));

test('A step key can be generated from the name without breaking existing references', () => inWorkflow(390, async (page, button) => {
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const instruction = inspector.getByRole('textbox', { name: 'Instruction' });
  await openStepSettings(page, 'Ready to share?');
  await instruction.fill('');
  await inspector.getByText('Insert data', { exact: true }).click();
  await button('Test review · Text').click();
  await button('Save step').click();
  await openStepSettings(page, 'Test review');
  const key = workflowChoice(inspector, 'Step key');
  assert.equal(await key.innerText(), 'Current key · checks');
  assert.equal(await inspector.getByRole('textbox', { name: 'Custom step key' }).isVisible(), false);
  await inspector.getByRole('textbox', { name: 'Name', exact: true }).fill('notes');
  await choose(inspector, 'Step key', 'Use the step name');
  await button('Save step').click();
  assert.equal(await button('Step actions for notes').evaluate(control => control === document.activeElement), true);
  await page.reload();
  await openStepSettings(page, 'notes');
  assert.equal(await key.innerText(), 'Current key · notes_2');
  await button('Close inspector').click();
  await openStepSettings(page, 'Ready to share?');
  assert.equal(await instruction.inputValue(), '{{ steps.notes_2.output }}');
}));

test('Retry attempts can be picked directly from the settings shown when opening a step', () => inWorkflow(320, async (page, button) => {
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const failure = workflowChoice(inspector, /If this step can’t finish/);
  const retry = workflowChoice(inspector, 'Retry attempts');
  await openStepSettings(page, 'Test review');
  assert.equal(await failure.isVisible(), true);
  assert.equal(await retry.isVisible(), false);
  await choose(inspector, /If this step can’t finish/, 'Try again');
  await choose(inspector, 'Retry attempts', '2 attempts');
  await button('Save step').tap();
  await openStepSettings(page, 'Test review');
  assert.equal(await retry.innerText(), '2 attempts');
}));

test('Sub-workflow inputs stay available and invalid inputs reopen their section', () => inWorkflow(1024, async (page, button) => {
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const data = inspector.getByText('Data and references', { exact: true });
  const inputs = inspector.getByRole('textbox', { name: 'Custom inputs (JSON)', exact: true });
  await button('Add step').click();
  await button('Sub-workflow').click();
  await button('Close card editor').click();
  await openStepSettings(page, 'Sub-workflow');
  await choose(inspector, 'Workflow to run', 'Enter a workflow name');
  await inspector.getByRole('textbox', { name: 'Workflow name', exact: true }).fill('Publish weekly summary');
  assert.equal(await inputs.isVisible(), true);
  const graph = page.locator('.workflow-viewport');
  const before = await graph.boundingBox();
  await data.click();
  await data.click();
  assert.deepEqual(await graph.boundingBox(), before, 'Expanding the editor does not resize the canvas');
  await inputs.fill('["weekly"]');
  await data.click();
  await button('Save step').click();
  await inputs.waitFor();
  assert.equal(await inputs.evaluate(input => input === document.activeElement && !input.validity.valid), true);
  await inputs.fill('{"period":"weekly"}');
  await button('Save step').click();
  await page.reload();
  await openStepSettings(page, 'Sub-workflow');
  assert.equal(await inspector.getByRole('textbox', { name: 'Workflow name', exact: true }).inputValue(), 'Publish weekly summary');
  assert.deepEqual(JSON.parse(await inputs.inputValue()), { period: 'weekly' });
  await button('Close inspector').click();
  await button(/^Sub-workflow.*Sub-workflow/).click();
  const editor = page.getByRole('dialog', { name: 'Choose workflow for Sub-workflow', exact: true });
  await choose(editor, 'Workflow to run', 'Release handoff · logic example');
  await button('Save workflow choice').click();
  await openStepSettings(page, 'Sub-workflow');
  assert.equal(await workflowChoice(inspector, 'Workflow to run').innerText(), 'Release handoff · logic example');
  assert.deepEqual(JSON.parse(await inputs.inputValue()), { period: 'weekly' });
}));

async function openStepSettings(page, name) {
  await page.getByRole('button', { name: 'Step actions for ' + name, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Step settings', exact: true }).click();
}

async function choose(inspector, field, option) {
  const control = workflowChoice(inspector, field);
  await control.click();
  await control.locator('..').getByText(option, { exact: true }).last().click();
}

for (const width of [1440, 1024, 390, 320]) {
  test('Trigger and prompt can be edited in place with a stable graph at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const graph = page.locator('.workflow-viewport');
    const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
    const trigger = button(/Trigger.*Manual/);
    await trigger.scrollIntoViewIfNeeded();
    const before = await graph.boundingBox();
    await trigger.click();
    const triggerEditor = page.getByRole('dialog', { name: 'Edit trigger' });
    const start = workflowChoice(triggerEditor, 'Start workflow');
    await start.click();
    const choices = triggerEditor.getByRole('radiogroup', { name: 'Start workflow' });
    await choices.waitFor();
    const [field, menu] = await Promise.all([start.boundingBox(), choices.boundingBox()]);
    assert.ok(menu.x >= 0 && menu.x + menu.width <= width + 1);
    assert.ok(Math.min(Math.abs(menu.y - field.y - field.height), Math.abs(field.y - menu.y - menu.height)) <= 10,
      'The choices are anchored to their field');
    assert.deepEqual(await graph.boundingBox(), before, 'Opening the trigger and its menu does not resize or move the graph');
    assert.equal(await inspector.isVisible(), false);
    await choices.getByText('Schedule', { exact: true }).click();
    await triggerEditor.getByLabel('Time', { exact: true }).fill('17:30');
    await button('Save trigger').click();
    await triggerEditor.waitFor({ state: 'hidden' });
    await button(/Trigger.*Schedule.*17:30/).waitFor();

    const quickEdit = button(/^Prompt.*Test review/);
    await quickEdit.scrollIntoViewIfNeeded();
    const promptBoard = await graph.boundingBox();
    if (width < 500) await quickEdit.tap();
    else await quickEdit.click();
    const prompt = page.getByRole('dialog', { name: 'Edit prompt for Test review' });
    const input = prompt.getByRole('textbox', { name: 'What should the agent do?', exact: true });
    await input.waitFor();
    assert.equal(await input.evaluate(field => field === document.activeElement), true);
    assert.equal(await prompt.getByRole('textbox').count(), 1);
    await input.fill('Summarize blockers and handoff actions.');
    await assertGraphInView(page, promptBoard);
    assert.equal(await inspector.isVisible(), false);
    await button('Save instruction').click();
    await prompt.waitFor({ state: 'hidden' });
    assert.equal(await quickEdit.evaluate(element => element === document.activeElement), true);
    await page.reload();
    await button(/Trigger.*Schedule.*17:30/).waitFor();
    await quickEdit.click();
    assert.equal(await input.inputValue(), 'Summarize blockers and handoff actions.');
    await input.fill('Discard this draft.');
    await input.press('Escape');
    await prompt.waitFor({ state: 'hidden' });
    await quickEdit.click();
    assert.equal(await input.inputValue(), 'Summarize blockers and handoff actions.');
  }));
}

function workflowChoice(inspector, field) {
  return inspector.locator('.workflow-field').filter({ hasText: field }).locator('summary');
}

async function assertGraphInView(page, before) {
  const graph = page.locator('.workflow-viewport');
  assert.deepEqual(await graph.boundingBox(), before);
  assert.equal(await page.getByRole('complementary', { name: 'Workflow inspector' }).isVisible(), false);
  assert.ok(await graph.evaluate(canvas => {
    const bounds = canvas.getBoundingClientRect();
    let visible = 0;
    let total = 0;
    for (let x = bounds.left + 8; x < bounds.right; x += 16) {
      for (let y = Math.max(8, bounds.top + 8); y < Math.min(bounds.bottom, innerHeight); y += 16) {
        total++;
        if (canvas.contains(document.elementFromPoint(x, y))) visible++;
      }
    }
    return total > 0 && visible / total >= 0.5;
  }), 'At least half of the on-screen graph stays uncovered');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

for (const width of [1440, 1024, 390, 320]) {
  test('Delivery editing keeps the graph visible at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const graph = page.locator('.workflow-viewport');
    const delivery = button(/Delivery.*Assigned chat/);
    await delivery.scrollIntoViewIfNeeded();
    const beforeDelivery = await graph.boundingBox();
    if (width < 500) await delivery.tap();
    else await delivery.press('Enter');
    const editor = page.getByRole('dialog', { name: 'Edit delivery' });
    await editor.waitFor();
    await assertGraphInView(page, beforeDelivery);
    const chat = editor.getByLabel('Choose chat');
    await chat.press('Enter');
    const search = editor.getByRole('searchbox', { name: 'Search chats' });
    await search.waitFor();
    await assertGraphInView(page, beforeDelivery);
    await search.press('Escape');
    await search.waitFor({ state: 'hidden' });
    assert.equal(await chat.evaluate(control => control === document.activeElement), true);

    const field = workflowChoice(editor, 'Send result to');
    await field.click();
    const destinations = editor.getByRole('radiogroup', { name: 'Send result to' });
    await destinations.waitFor();
    const [anchor, menu] = await Promise.all([field.boundingBox(), destinations.boundingBox()]);
    assert.ok(menu.x >= 0 && menu.x + menu.width <= width + 1);
    assert.ok(Math.min(Math.abs(menu.y - anchor.y - anchor.height), Math.abs(anchor.y - menu.y - menu.height)) <= 10,
      'The destination menu opens next to its field');
    await assertGraphInView(page, beforeDelivery);
    for (const name of ['Assigned chat', 'Notification', 'Run history only']) {
      await destinations.getByRole('radio', { name, exact: true }).waitFor();
    }
    await destinations.getByText('Notification', { exact: true }).click();
    assert.equal(await editor.getByLabel('Choose chat').isVisible(), false);
    await button('Save delivery').click();
    await editor.waitFor({ state: 'hidden' });
    const savedDelivery = button(/Delivery.*Notification/);
    assert.equal(await savedDelivery.evaluate(control => control === document.activeElement), true);

    await page.reload();
    await savedDelivery.waitFor();
  }));

  test('Question editing keeps the graph visible at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const graph = page.locator('.workflow-viewport');
    const edit = button(/^Approval.*Review handoff/);
    await edit.scrollIntoViewIfNeeded();
    const beforeQuestion = await graph.boundingBox();
    if (width < 500) await edit.tap();
    else await edit.press('Enter');
    const questionEditor = page.getByRole('dialog', { name: 'Edit question for Review handoff' });
    const question = questionEditor.getByRole('textbox', { name: 'Question to ask', exact: true });
    await question.waitFor();
    assert.equal(await question.evaluate(input => input === document.activeElement), true);
    await questionEditor.getByText('The workflow waits for approval before continuing.', { exact: true }).waitFor();
    await question.fill('Ready to share the desktop report?');
    await assertGraphInView(page, beforeQuestion);
    await button('Save question').click();
    await questionEditor.waitFor({ state: 'hidden' });
    assert.equal(await edit.evaluate(control => control === document.activeElement), true);
    await page.reload();
    const card = page.getByRole('article').filter({ has: edit });
    await card.getByText('Ready to share the desktop report?', { exact: true }).waitFor();
    await edit.click();
    await question.fill('Discard this draft.');
    await question.press('Escape');
    await questionEditor.waitFor({ state: 'hidden' });
    assert.equal(await edit.evaluate(control => control === document.activeElement), true);
    await edit.click();
    assert.equal(await question.inputValue(), 'Ready to share the desktop report?');
  }));
}

test('Step actions offer rename, dependencies and a test alongside full settings', () => inWorkflow(390, async (page, button) => {
  const name = 'Test review';
  const actions = button('Step actions for ' + name);
  const menu = page.getByRole('menu', { name: 'Step actions', exact: true });
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  const open = async item => {
    await actions.tap();
    await menu.getByRole('menuitem', { name: item, exact: true }).tap();
  };

  await open('Rename');
  const field = inspector.getByRole('textbox', { name: 'Name', exact: true });
  assert.equal(await field.evaluate(input => input === document.activeElement), true);
  assert.equal(await field.inputValue(), name);
  await button('Close inspector').tap();
  assert.equal(await actions.evaluate(control => control === document.activeElement), true);

  await open('Run after…');
  const release = inspector.getByRole('checkbox', { name: 'Release notes', exact: true });
  await release.waitFor();
  await release.check();
  await button('Save step').tap();
  assert.equal(await actions.evaluate(control => control === document.activeElement), true);

  await open('Step settings');
  await inspector.getByText('How this step runs', { exact: true }).waitFor();
  assert.match(await inspector.locator('summary').filter({ hasText: 'Run after' }).innerText(), /Release notes/);
  await button('Close inspector').tap();

  await open('Test this step');
  await button('Run step preview').waitFor();
}));

for (const width of [1440, 1024, 390, 320]) {
  test('Condition routes can be chosen on the card with the graph in view at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const graph = page.locator('.workflow-viewport');
    const card = button(/^Condition.*Ready to share/);
    const editor = page.getByRole('dialog', { name: 'Edit condition for Ready to share?', exact: true });
    const check = editor.getByRole('textbox', { name: 'What should the workflow check?', exact: true });
    await card.scrollIntoViewIfNeeded();
    const before = await graph.boundingBox();
    if (width < 500) await card.tap();
    else await card.press('Enter');
    await check.waitFor();
    assert.equal(await check.evaluate(input => input === document.activeElement), true);
    assert.equal(await editor.getByText('Path to test', { exact: true }).count(), 0);
    await check.fill('Check whether the report is ready.');
    await assertGraphInView(page, before);

    const yesField = workflowChoice(editor, 'If yes');
    await yesField.click();
    const yes = editor.getByRole('group', { name: 'If yes', exact: true });
    const yesReview = yes.getByRole('checkbox', { name: 'Review handoff', exact: true });
    await yesReview.waitFor();
    await assertGraphInView(page, before);
    assert.equal(await yesReview.isChecked(), true);
    const appearance = await yesReview.evaluate(input => {
      const row = input.parentElement;
      const label = document.createRange();
      label.selectNode(row.lastChild);
      const text = label.getBoundingClientRect();
      const mark = input.getBoundingClientRect();
      const colors = [...row.parentElement.querySelectorAll('input')].map(control => getComputedStyle(control).backgroundColor);
      return {
        aligned: mark.right <= text.left && Math.abs(mark.top + mark.height / 2 - text.top - text.height / 2) <= 2,
        filled: colors[0] !== colors[1],
        height: row.getBoundingClientRect().height,
      };
    });
    assert.equal(appearance.aligned, true, 'The checkbox and destination name share a row');
    assert.equal(appearance.filled, true, 'The selected destination keeps its filled checkbox');
    if (width < 500) assert.ok(appearance.height >= 44, 'The selection row is a comfortable touch target');
    assert.equal(await yes.getByRole('checkbox', { name: 'Test review', exact: true }).count(), 0, 'An earlier step cannot be its own successor');
    const yesBlockers = yes.getByRole('checkbox', { name: 'Record blockers', exact: true });
    await yesBlockers.check();
    await yesBlockers.press('Escape');
    assert.equal(await yesField.evaluate(control => control === document.activeElement), true);
    assert.match(await yesField.innerText(), /2 steps selected/);

    const noField = workflowChoice(editor, 'Otherwise');
    await noField.click();
    const no = editor.getByRole('group', { name: 'Otherwise', exact: true });
    await no.getByRole('checkbox', { name: 'Record blockers', exact: true }).uncheck();
    await assertGraphInView(page, before);
    await noField.press('Escape');
    await button('Save condition').click();
    await editor.waitFor({ state: 'hidden' });
    assert.equal(await card.evaluate(control => control === document.activeElement), true);

    await page.reload();
    await card.getByText('Check whether the report is ready.', { exact: true }).waitFor();
    await card.click();
    assert.match(await yesField.innerText(), /2 steps selected/);
    assert.match(await noField.innerText(), /No steps selected/);
    await button('Close card editor').click();
    await openStepSettings(page, 'Ready to share?');
    const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
    await inspector.getByText('Path to test', { exact: true }).waitFor();
    await inspector.getByText('How this step runs', { exact: true }).waitFor();
    assert.equal(await inspector.getByText('Choose earlier steps', { exact: true }).isVisible(), false);
    await inspector.locator('summary').filter({ hasText: 'Run after' }).click();
    assert.equal(await inspector.getByRole('checkbox', { name: 'Test review', exact: true }).last().isChecked(), true);
    assert.equal(await inspector.getByRole('checkbox', { name: 'Release notes', exact: true }).last().isChecked(), true);
  }));

  test('Sub-workflow uses a saved workflow menu on its card at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const graph = page.locator('.workflow-viewport');
    const editor = page.getByRole('dialog', { name: 'Choose workflow for Sub-workflow', exact: true });
    await button('Add step').click();
    await page.getByRole('dialog', { name: 'Add step', exact: true }).getByRole('button', { name: 'Sub-workflow', exact: true }).click();
    const field = workflowChoice(editor, 'Workflow to run');
    await field.waitFor();
    await button('Close card editor').click();

    const card = button(/^Sub-workflow.*Sub-workflow/);
    await card.scrollIntoViewIfNeeded();
    const before = await graph.boundingBox();
    if (width < 500) await card.tap();
    else await card.press('Enter');
    await field.waitFor();
    assert.equal(await field.evaluate(control => control === document.activeElement), true);
    assert.equal(await editor.getByRole('textbox', { name: 'Custom inputs (JSON)', exact: true }).count(), 0);
    await field.click();
    const choices = editor.getByRole('radiogroup', { name: 'Workflow to run', exact: true });
    const target = 'Release handoff · logic example';
    await choices.getByRole('radio', { name: target, exact: true }).waitFor();
    assert.equal(await choices.getByRole('radio', { name: 'Prepare a release handoff', exact: true }).count(), 0);
    await assertGraphInView(page, before);
    await choices.getByText(target, { exact: true }).click();
    const cancel = await editor.getByRole('button', { name: 'Cancel' }).boundingBox();
    const save = await button('Save workflow choice').boundingBox();
    assert.ok(Math.abs(cancel.y - save.y) <= 1, 'Card actions share a single row');
    await button('Save workflow choice').click();
    await editor.waitFor({ state: 'hidden' });
    assert.equal(await card.evaluate(control => control === document.activeElement), true);

    await page.reload();
    await card.getByText(target, { exact: true }).waitFor();
    await card.click();
    assert.equal(await field.innerText(), target);
    await button('Close card editor').click();
    await openStepSettings(page, 'Sub-workflow');
    const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
    await inspector.getByRole('textbox', { name: 'Custom inputs (JSON)', exact: true }).waitFor();
    assert.equal(await workflowChoice(inspector, 'Workflow to run').innerText(), target);
  }));
}

for (const width of [1440, 1024, 390, 320]) {
  test('Run shows the step result directly below its card at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const card = page.getByRole('article').filter({ has: button(/^Prompt.*Test review/) });
    const run = card.getByRole('button', { name: 'Run Test review', exact: true });
    const menu = card.getByRole('button', { name: 'Step actions for Test review', exact: true });
    const result = page.getByRole('dialog', { name: 'Run result for Test review', exact: true });
    const graph = page.locator('.workflow-viewport');
    await run.scrollIntoViewIfNeeded();
    const before = await graph.boundingBox();
    const [runBox, menuBox] = await Promise.all([run.boundingBox(), menu.boundingBox()]);
    assert.ok(menuBox.x >= runBox.x + runBox.width && menuBox.x - runBox.x - runBox.width <= 10);
    assert.ok(Math.abs((runBox.y + runBox.height / 2) - (menuBox.y + menuBox.height / 2)) <= 2);
    assert.equal(await result.isVisible(), false);

    if (width < 500) await run.tap();
    else await run.press('Enter');
    await result.getByText('Desktop checks passed. One keyboard issue needs follow-up.', { exact: true }).waitFor();
    assert.equal(await run.getAttribute('aria-expanded'), 'true');
    const [cardBox, resultBox] = await Promise.all([card.boundingBox(), result.boundingBox()]);
    assert.ok(resultBox.y >= cardBox.y + cardBox.height && resultBox.y - cardBox.y - cardBox.height <= 9);
    assert.ok(resultBox.x >= 0 && resultBox.x + resultBox.width <= width + 1);
    assert.ok(resultBox.y + resultBox.height <= 900);
    await assertGraphInView(page, before);

    await result.getByRole('heading', { name: 'Result', exact: true }).press('Escape');
    await result.waitFor({ state: 'hidden' });
    assert.equal(await run.evaluate(control => control === document.activeElement), true);
    assert.equal(await run.getAttribute('aria-expanded'), 'false');
    await button('History').click();
    const history = page.getByRole('complementary', { name: 'Workflow inspector' });
    await history.getByText('Step test · Test review', { exact: true }).waitFor();
    assert.equal(await history.getByText('Workflow test', { exact: true }).count(), 2);
  }));
}

for (const width of [1440, 1024, 390, 320]) {
  test('Run makes space for its result without covering any step at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const board = page.getByRole('region', { name: 'Workflow board' });
    const cards = board.getByRole('article');
    const boxes = () => cards.evaluateAll(items => items.map(item => {
      const { left, top, right, bottom } = item.getBoundingClientRect();
      return { left, top, right, bottom };
    }));
    const saved = await boxes();
    assert.equal(saved.length, 5);
    for (const name of ['Test review', 'Release notes', 'Ready to share?', 'Review handoff', 'Record blockers']) {
      const run = button('Run ' + name);
      if (width < 500) await run.tap();
      else await run.click();
      const result = page.getByRole('dialog', { name: 'Run result for ' + name, exact: true });
      const panel = await result.boundingBox();
      const viewport = await page.locator('.workflow-viewport').boundingBox();
      assert.ok(panel.height >= 72 && panel.y + panel.height <= 900, name + ' shows a readable result');
      for (const [i, card] of (await boxes()).entries()) {
        assert.ok(card.right <= panel.x || card.left >= panel.x + panel.width ||
          card.bottom <= panel.y || card.top >= panel.y + panel.height, name + ' covers card ' + (i + 1));
        assert.ok(card.top >= 0 && card.bottom <= 900, name + ' pushes card ' + (i + 1) + ' off screen');
        assert.ok(card.top >= viewport.y - 1 && card.bottom <= viewport.y + viewport.height + 1, name + ' clips card ' + (i + 1));
      }
      await button('Close result').click();
      assert.deepEqual(await boxes(), saved, 'Closing a result restores the complete layout');
    }
  }));
}

test('Each card opens its own saved run history with outputs, inputs and routes', () => inWorkflow(1024, async (page, button) => {
  const history = button('History for Ready to share?');
  const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
  assert.equal(await history.count(), 1);
  assert.match(await history.innerText(), /2/);
  await button('Run Test review').click();
  await button('Close result').click();
  assert.match(await button('History for Test review').innerText(), /3/);
  assert.match(await history.innerText(), /2/, 'Testing another card does not count as running this one');
  await button('Run Ready to share?').click();
  await button('Close result').click();
  await page.reload();
  await history.press('Enter');
  await inspector.getByRole('heading', { name: 'Step history' }).waitFor();
  const records = inspector.getByRole('listitem');
  assert.equal(await records.count(), 3);
  assert.match(await records.first().innerText(), /Step test.*Complete.*Route: Then/s);
  assert.match(await records.nth(1).innerText(), /Workflow run.*Route: Then.*Review handoff/s);
  assert.match(await records.last().innerText(), /Workflow run.*Route: Else.*Record blockers/s);
  assert.equal(await records.locator('time[datetime]').count(), 3);
  await records.first().getByText(/Inputs/).click();
  await records.first().getByText('Desktop checks passed. One keyboard issue needs follow-up.', { exact: true }).waitFor();
  await records.first().getByText('The release checklist and change summary are ready.', { exact: true }).waitFor();
  await button('Close inspector').click();
  assert.ok(await history.evaluate(el => el === document.activeElement));
  await history.click();
  await records.last().getByRole('button', { name: 'View on board' }).click();
  await button(/^Condition.*Ready to share/).click();
  await inspector.getByText('Route: Else', { exact: true }).waitFor();
}));

test('A tap on the next step works on the first try while a result is open', () => inWorkflow(320, async (page, button) => {
  await button('Run Test review').tap();
  const next = button('Run Ready to share?');
  await next.tap();
  assert.ok(await page.getByRole('dialog', { name: 'Run result for Ready to share?' }).isVisible());
  await button('History for Ready to share?').tap();
  assert.ok(await page.getByRole('heading', { name: 'Step history' }).isVisible());
}));

for (const width of [1440, 1024, 390, 320]) {
  test('Card actions align and the latest outcome survives reload at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const card = page.getByRole('article').filter({ has: button(/^Prompt.*Record blockers/) });
    const history = button('History for Record blockers');
    assert.equal(await card.getByTitle('Last run · Skipped', { exact: true }).count(), 1);
    const actions = [history, button('Run Record blockers'), button('Step actions for Record blockers')];
    const rects = await Promise.all(actions.map(action => action.boundingBox()));
    const frame = await card.boundingBox();
    for (const [index, rect] of rects.entries()) {
      assert.ok(rect.height >= 24 && rect.width >= 24, 'A complete target for each action');
      assert.ok(Math.abs(rect.y - rects[0].y) <= 1, 'Actions have a common top edge');
      assert.ok(rect.x >= frame.x && rect.x + rect.width <= frame.x + frame.width);
      if (index) assert.ok(rects[index - 1].x + rects[index - 1].width <= rect.x);
    }
    await button('Run Record blockers').click();
    await button('Close result').click();
    await page.reload();
    assert.equal(await card.getByTitle('Last run · Complete', { exact: true }).count(), 1);
    await history.click();
    const inspector = page.getByRole('complementary', { name: 'Workflow inspector' });
    const items = inspector.getByRole('listitem');
    assert.equal(await items.count(), 3);
    assert.match(await items.first().innerText(), /Step test.*Follow up on the keyboard issue/s);
    assert.match(await items.nth(1).innerText(), /Skipped.*another path/s);
    await button('Close inspector').click();
    assert.ok(await history.evaluate(el => el === document.activeElement));
  }));
}

test('Renaming a step and changing its key keeps old results attached to that card only', () => inWorkflow(1440, async (page, button) => {
  const panel = page.getByRole('complementary', { name: 'Workflow inspector' });
  await openStepSettings(page, 'Test review');
  await panel.getByLabel('Name', { exact: true }).fill('Desktop checks');
  await choose(panel, 'Step key', 'Use the step name');
  await button('Save step').click();
  await page.reload();
  const history = button('History for Desktop checks');
  assert.equal(await history.count(), 1);
  await history.click();
  const records = panel.getByRole('listitem');
  assert.equal(await records.count(), 2);
  assert.match(await records.first().innerText(), /keyboard issue has a documented follow-up/);
  await button('Close inspector').click();
  await button('Run Desktop checks').click();
  await button('Close result').click();
  await history.click();
  assert.equal(await records.count(), 3);
  assert.match(await records.first().innerText(), /One keyboard issue needs follow-up/);
  await button('Close inspector').click();
  await openStepSettings(page, 'Release notes');
  await choose(panel, 'Step key', 'Enter a custom key');
  await panel.getByLabel('Custom step key', { exact: true }).fill('checks');
  await button('Save step').click();
  await button('History for Release notes').click();
  assert.equal(await records.count(), 2);
  assert.match(await records.first().innerText(), /checklist and change summary/);
}));

test('The condition result names its destination and the history explains a rejected run', () => inWorkflow(390, async (page, button) => {
  await button('Run Ready to share?').tap();
  const result = page.getByRole('dialog', { name: 'Run result for Ready to share?' });
  assert.equal(await result.getByText('Review handoff', { exact: true }).count(), 1);
  await button('Close result').tap();
  await button('Test run').tap();
  await button('Reject').tap();
  await button('Test run').waitFor();
  await button('History for Review handoff').tap();
  const latest = page.getByRole('complementary', { name: 'Workflow inspector' }).getByRole('listitem').first();
  assert.match(await latest.innerText(), /Workflow run.*Rejected.*Delivery was blocked/s);
  await latest.getByText(/Inputs/).tap();
  await latest.getByText('Route: Then', { exact: true }).waitFor();
  await button('Close inspector').tap();
  await button('History for Test review').tap();
  await latest.getByText('Output · Text', { exact: true }).waitFor();
  assert.match(await latest.innerText(), /One keyboard issue needs follow-up/);
}));

test('Logic steps show the loop count, transformed text and switch destination in the preview', () => inWorkflow(1440, async (page, button) => {
  await page.locator('.workflow-picker summary').click();
  await button(/Release handoff · logic example/).click();
  for (const [name, expected] of [['Refine the handoff', /2 rounds/], ['Tighten the summary', /keyboard/i],
    ['Classify blocker', /Summarize the UI issue/]]) {
    await button('Run ' + name).click();
    const result = page.getByRole('dialog', { name: 'Run result for ' + name, exact: true });
    assert.match(await result.innerText(), expected);
    await button('Close result').click();
    await button('History for ' + name).click();
    assert.match(await page.getByRole('complementary', { name: 'Workflow inspector' }).getByRole('listitem').first().innerText(), expected);
    await button('Close inspector').click();
  }
}));

test('Card headers align and branch labels stay clear of all actions on desktop', () => inWorkflow(1440, async (page, button) => {
  const markerOffsets = await page.getByRole('article').evaluateAll(cards => cards.map(card =>
    card.getBoundingClientRect().right - card.querySelector('[title^="Last run"]').getBoundingClientRect().right));
  assert.ok(Math.max(...markerOffsets) - Math.min(...markerOffsets) < 1, 'Last run icons share the same inset');
  const condition = page.getByRole('article').filter({ has: button('Run Ready to share?') });
  const caption = await condition.getByText('Else', { exact: true }).boundingBox();
  const menu = await button('Step actions for Ready to share?').boundingBox();
  assert.ok(caption.y + caption.height + 2 <= menu.y || caption.x > menu.x + menu.width, 'The path and line of actions are distinct');
}));

test('A JSON preview and its saved output agree without changing older text results', () => inWorkflow(1440, async (page, button) => {
  const panel = page.getByRole('complementary', { name: 'Workflow inspector' });
  await openStepSettings(page, 'Test review');
  await choose(panel, 'Result format', 'Structured data (JSON)');
  await button('Save step').click();
  await button('Run Test review').click();
  const result = page.getByRole('dialog', { name: 'Run result for Test review' });
  const raw = await result.getByRole('paragraph').innerText();
  assert.match(raw, /^\{/);
  assert.match(JSON.parse(raw).result, /Desktop checks passed/);
  await button('History for Test review').click();
  const records = panel.getByRole('listitem');
  assert.match(await records.first().innerText(), /Output · JSON/);
  await records.first().getByText(raw, { exact: true }).waitFor();
  assert.match(await records.nth(1).innerText(), /Output · Text/);
}));

test('Running a card from an open history returns to the full board and refreshes the count', () => inWorkflow(320, async (page, button) => {
  const panel = page.getByRole('complementary', { name: 'Workflow inspector' });
  await button('History for Test review').tap();
  await panel.getByRole('heading', { name: 'Step history' }).waitFor();
  await button('Run Test review').tap();
  assert.equal(await panel.isVisible(), false);
  await page.getByRole('dialog', { name: 'Run result for Test review' }).waitFor();
  await button('History for Test review').tap();
  assert.equal(await panel.getByRole('listitem').count(), 3);
}));

test('Resizing an open result keeps it anchored without covering the next card', () => inWorkflow(1440, async (page, button) => {
  const run = button('Run Test review');
  const card = page.getByRole('article').filter({ has: run });
  const result = page.getByRole('dialog', { name: 'Run result for Test review' });
  await run.click();
  for (const width of [1024, 390, 320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.ok(await result.isVisible(), 'The current result stays open at ' + width);
    const anchor = await card.boundingBox();
    const box = await result.boundingBox();
    assert.ok(Math.abs(box.y - anchor.y - anchor.height - 6) <= 1, 'Result follows its card at ' + width);
    for (const sibling of await page.getByRole('article').all()) {
      const other = await sibling.boundingBox();
      assert.ok(other.x + other.width <= box.x || other.x >= box.x + box.width ||
        other.y + other.height <= box.y || other.y >= box.y + box.height, 'Clear of every step at ' + width);
    }
  }
  await button('Close result').click();
  assert.ok(await run.evaluate(el => el === document.activeElement));
}));

test('The sub-workflow history preserves its target and custom input values', () => inWorkflow(1440, async (page, button) => {
  const panel = page.getByRole('complementary', { name: 'Workflow inspector' });
  await button('Add step').click();
  await button('Sub-workflow').click();
  const editor = page.getByRole('dialog', { name: 'Choose workflow for Sub-workflow' });
  await choose(editor, 'Workflow to run', 'Triage product feedback');
  await button('Save workflow choice').click();
  await openStepSettings(page, 'Sub-workflow');
  await panel.getByLabel('Custom inputs (JSON)').fill('{"period":"weekly"}');
  await button('Save step').click();
  await button('Run Sub-workflow').click();
  const result = page.getByRole('dialog', { name: 'Run result for Sub-workflow' });
  assert.match(await result.innerText(), /Triage product feedback/);
  await button('History for Sub-workflow').click();
  const record = panel.getByRole('listitem').first();
  await record.getByText('Inputs (1)', { exact: true }).click();
  assert.match(await record.innerText(), /period\s+weekly/);
  await record.getByText('Triage product feedback', { exact: true }).waitFor();
}));

test('Full run shows each finished output on the board before approval and keeps it after approval', () => inWorkflow(1440, async (page, button) => {
  const output = name => page.getByRole('region', { name: 'Result for ' + name, exact: true });
  assert.equal(await output('Test review').count(), 0, 'Seed history is not a new run');
  await button('Test run').click();
  await button('Approve').waitFor();
  assert.ok(await output('Test review').isVisible(), 'Completed steps are readable during the approval wait');
  assert.match(await output('Test review').innerText(), /Desktop checks passed. One keyboard issue needs follow-up./);
  assert.match(await output('Release notes').innerText(), /The release checklist and change summary are ready./);
  assert.match(await output('Ready to share?').innerText(), /Route: Then.*Review handoff/s);
  assert.equal(await output('Review handoff').count(), 0, 'An unanswered question has no output');
  await button('Approve').click();
  await button('Test run').waitFor();
  assert.match(await output('Review handoff').innerText(), /Approved by the operator/);
  assert.match(await output('Record blockers').innerText(), /Skipped.*another path/s);
  assert.equal(await page.getByRole('region', { name: /^Result for / }).count(), 5);
  assert.equal(await page.getByRole('complementary', { name: 'Workflow inspector' }).isVisible(), false);
  assert.equal(await page.getByRole('dialog').count(), 0);
}));

async function assertWorkflowResultsFit(page, expected = 5) {
  const graph = page.locator('.workflow-viewport');
  const results = graph.getByRole('region', { name: /^Result for / });
  assert.equal(await results.count(), expected);
  const viewport = await graph.boundingBox();
  const cards = await graph.getByRole('article').all();
  const boxes = await Promise.all(cards.map(card => card.boundingBox()));
  const separate = (a, b) => a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
  for (const [i, card] of cards.entries()) {
    const panel = card.getByRole('region', { name: /^Result for / });
    if (!await panel.count()) continue;
    const rect = await panel.boundingBox();
    const name = await panel.getAttribute('aria-label');
    assert.ok(Math.abs(rect.x - boxes[i].x) < 1 && Math.abs(rect.width - boxes[i].width) < 1, name + ' aligns with the card');
    const gap = rect.y - boxes[i].y - boxes[i].height;
    assert.ok(gap >= 0 && gap <= 10, name + ' sits immediately below the card');
    assert.ok(boxes.every(box => separate(rect, box)), name + ' must not cover other steps or outputs');
    assert.ok(rect.x >= viewport.x - 1 && rect.x + rect.width <= viewport.x + viewport.width + 1, name + ' fits horizontally');
    assert.ok(rect.y >= viewport.y - 1 && rect.y + rect.height <= viewport.y + viewport.height + 1, name + ' fits vertically');
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), name + ' wraps its text');
    boxes.push(rect);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

for (const width of [1440, 1024, 390, 320]) {
  test('Full run reserves room below each card without covering the next step at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    await button('Test run').click();
    await button('Approve').waitFor();
    const alignedRows = async () => {
      const row = async name => (await page.getByRole('article').filter({ has: button(name) }).boundingBox()).y;
      const pairs = width >= 1024
        ? [['Run Test review', /^Approval.*Review handoff/], ['Run Release notes', 'Run Record blockers']]
        : [['Run Test review', 'Run Release notes'], [/^Approval.*Review handoff/, 'Run Record blockers']];
      for (const [left, right] of pairs) {
        assert.ok(Math.abs(await row(left) - await row(right)) <= 1, 'Parallel steps keep their common top edge');
      }
    };
    await alignedRows();
    await assertWorkflowResultsFit(page, 4);
    if (width < 500) await button('Approve').tap();
    else await button('Approve').click();
    await button('Test run').waitFor();
    await alignedRows();
    await assertWorkflowResultsFit(page);
  }));
}

test('An individual result can be folded while waiting and stays folded until reopened', () => inWorkflow(390, async (page, button) => {
  await button('Test run').tap();
  await button('Approve').waitFor();
  const checks = page.getByRole('region', { name: 'Result for Test review' });
  const text = checks.getByText(/Desktop checks passed/);
  const close = button('Collapse result for Test review');
  const open = button('Expand result for Test review');
  assert.equal(await close.count(), 1);
  assert.equal(await close.getAttribute('aria-expanded'), 'true');
  await close.tap();
  assert.equal(await text.isVisible(), false);
  assert.equal(await open.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByText('The release checklist and change summary are ready.', { exact: true }).isVisible(), true);
  await button('Approve').tap();
  await button('Test run').waitFor();
  assert.equal(await text.isVisible(), false, 'Later results respect the fold');
  await open.press('Enter');
  assert.ok(await text.isVisible());
  assert.equal(await close.evaluate(el => el === document.activeElement), true);
  await assertWorkflowResultsFit(page);
  await close.press('Space');
  assert.equal(await text.isVisible(), false);
  await button('Test run').click();
  assert.equal(await checks.isVisible(), false, 'A new run clears the old output');
  await button('Approve').waitFor();
  assert.ok(await text.isVisible(), 'Results open by default on a new run');
}));

for (const width of [1440, 1024, 390, 320]) {
  test('One action folds all outputs including late steps and reopens them at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    const fold = button('Collapse results');
    const expand = button('Expand results');
    const activate = control => width <= 390 ? control.tap() : control.press('Enter');
    assert.equal(await fold.isVisible(), false);
    await activate(button('Test run'));
    await button('Approve').waitFor();
    assert.equal(await fold.count(), 1);
    await activate(fold);
    assert.equal(await button(/^Expand result for /).count(), 4);
    assert.equal(await page.getByText('Route: Then', { exact: true }).isVisible(), false);
    await activate(button('Approve'));
    await button('Test run').waitFor();
    assert.equal(await button(/^Expand result for /).count(), 5);
    assert.equal(await page.getByText('Approved by the operator.', { exact: true }).isVisible(), false);
    await assertWorkflowResultsFit(page);
    await activate(expand);
    assert.equal(await button(/^Collapse result for /).count(), 5);
    await page.getByText('Approved by the operator.', { exact: true }).waitFor();
    await assertWorkflowResultsFit(page);
    await activate(button('Collapse result for Ready to share?'));
    await activate(fold);
    assert.equal(await button(/^Expand result for /).count(), 5);
    assert.ok(await button('History').isVisible());
  }));
}

test('Stopping a full run distinguishes interrupted and untouched steps without showing stale data', () => inWorkflow(320, async (page, button) => {
  await button('Test run').tap();
  await button('Stop').tap();
  await button('Test run').waitFor();
  const status = name => page.getByRole('region', { name: 'Result for ' + name, exact: true });
  assert.match(await status('Test review').innerText(), /Stopped.*before.*finished/s);
  assert.ok(await status('Review handoff').isVisible());
  assert.match(await status('Review handoff').innerText(), /Not run.*before.*started/s);
  assert.equal(await page.getByText('Approved by the operator.', { exact: true }).count(), 0);
  await assertWorkflowResultsFit(page);
}));

test('A declined approval keeps the actual output and reason on the matching cards', () => inWorkflow(390, async (page, button) => {
  await button('Test run').tap();
  await button('Reject').tap();
  await button('Test run').waitFor();
  await assertWorkflowResultsFit(page);
  const review = page.getByRole('region', { name: 'Result for Review handoff' });
  assert.match(await review.innerText(), /Rejected.*Delivery was blocked/s);
  assert.ok(await page.getByText('Desktop checks passed. One keyboard issue needs follow-up.', { exact: true }).isVisible());
  await button('Collapse result for Review handoff').tap();
  assert.equal(await review.getByText(/Delivery was blocked/).isVisible(), false);
}));

for (const width of [390, 320]) {
  test('The approval and the five results stay on screen without manual scrolling at ' + width + ' px', () => inWorkflow(width, async (page, button) => {
    await button('Test run').tap();
    const approve = button('Approve');
    await approve.waitFor();
    const action = await approve.boundingBox();
    assert.ok(action.y >= 68 && action.y + action.height <= 900, 'The question stays actionable when earlier outputs appear');
    const toolbarClear = async () => {
      for (const name of ['Collapse results', 'History']) {
        const tool = button(name);
        const box = await tool.boundingBox();
        assert.ok(box.y >= 68, name + ' stays below the app header');
        assert.ok(await tool.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }), name + ' remains reachable while a notice is displayed');
      }
    };
    await toolbarClear();
    const clipped = await page.locator('.workflow-node-footer small:visible').evaluateAll(labels =>
      labels.filter(label => label.scrollWidth > label.clientWidth + 1).map(label => label.textContent));
    assert.deepEqual(clipped, [], 'Running and completed statuses remain readable');
    await approve.tap();
    await button('Test run').waitFor();
    await toolbarClear();
    for (const result of await page.getByRole('region', { name: /^Result for / }).all()) {
      const box = await result.boundingBox();
      assert.ok(box.y > 68 && box.y + box.height <= 900, await result.getAttribute('aria-label'));
    }
  }));
}

test('A standalone preview replaces only its own output and restores the original fold state', () => inWorkflow(320, async (page, button) => {
  await button('Test run').tap();
  await button('Approve').tap();
  await button('Test run').waitFor();
  await button('Collapse result for Record blockers').tap();
  await button('Run Record blockers').tap();
  const panel = page.getByRole('dialog', { name: 'Run result for Record blockers', exact: true });
  assert.match(await panel.innerText(), /Follow up on the keyboard issue/);
  const old = page.getByRole('region', { name: 'Result for Record blockers' });
  assert.equal(await old.isVisible(), false, 'The previous skipped result is temporarily replaced');
  await assertWorkflowResultsFit(page, 4);
  const preview = await panel.boundingBox();
  for (const other of await page.getByRole('region', { name: /^Result for / }).all()) {
    const rect = await other.boundingBox();
    assert.ok(rect.x + rect.width <= preview.x || preview.x + preview.width <= rect.x ||
      rect.y + rect.height <= preview.y || preview.y + preview.height <= rect.y, 'Other steps keep their results in view');
  }
  await button('Close result').tap();
  assert.ok(await button('Expand result for Record blockers').isVisible());
  await button('Expand result for Record blockers').tap();
  assert.match(await old.innerText(), /Skipped.*another path/s);
  await assertWorkflowResultsFit(page);
  await button('Run Test review').tap();
  await page.keyboard.press('Escape');
  assert.ok(await button('Run Test review').evaluate(control => control === document.activeElement));
  await assertWorkflowResultsFit(page);
}));

test('Reload restores the current workflow outputs and fold choices until the graph changes', () => inWorkflow(1024, async (page, button) => {
  await button('Test run').click();
  await button('Approve').click();
  await button('Test run').waitFor();
  await button('Collapse result for Release notes').click();
  await button('Run Record blockers').click();
  await button('Close result').click();
  await page.reload();
  const results = page.getByRole('region', { name: /^Result for / });
  assert.equal(await results.count(), 5);
  assert.match(await page.getByRole('region', { name: 'Result for Record blockers' }).innerText(), /Skipped.*another path/s);
  assert.ok(await button('Expand result for Release notes').isVisible());
  await button('History').click();
  await button(/View run/).first().click();
  assert.equal(await results.count(), 0, 'Live outputs stay separate from a historic run');
  await button('Back to workflow').click();
  await assertWorkflowResultsFit(page);
  await button(/^Prompt.*Test review/).click();
  await page.getByRole('textbox', { name: 'What should the agent do?' }).fill('Summarize unresolved tasks.');
  await button('Save instruction').click();
  assert.equal(await results.count(), 0, 'Old results do not describe the updated graph');
  await page.reload();
  assert.equal(await results.count(), 0);
  assert.ok(await button('History for Test review').isVisible(), 'Earlier results are still in history');
}));

test('Narrow results keep readable text and a full-width touch control after graph scaling', () => inWorkflow(320, async (page, button) => {
  await button('Test run').tap();
  await button('Approve').tap();
  const panel = page.getByRole('region', { name: 'Result for Test review' });
  const text = panel.getByRole('paragraph');
  const size = await text.evaluate(el => parseFloat(getComputedStyle(el).fontSize) * el.getBoundingClientRect().width / el.offsetWidth);
  assert.ok(size >= 11.9, 'Result text should render at 12 CSS pixels or larger, got ' + size);
  const control = await button('Collapse result for Test review').boundingBox();
  assert.ok(control.height >= 40 && Math.abs(control.width - (await panel.boundingBox()).width) <= 1);
  await assertWorkflowResultsFit(page);
}));

test('Resizing the results board preserves individual folds, ports and saved positions', () => inWorkflow(390, async (page, button) => {
  await button('Test run').tap();
  await button('Approve').tap();
  await button('Collapse result for Record blockers').tap();
  for (const width of [320, 1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await assertWorkflowResultsFit(page);
    assert.ok(await button('Expand result for Record blockers').isVisible());
    if (width <= 390) {
      const result = await page.getByRole('region', { name: 'Result for Test review' }).boundingBox();
      const out = await button('Output · Test review').boundingBox();
      assert.ok(Math.abs(out.y + out.height / 2 - result.y - result.height) < 1.5, 'The line starts below the resized result');
    }
  }
}));

test('An edited workflow can show the other branch and clear the previous outputs on a phone', () => inWorkflow(320, async (page, button) => {
  const panel = page.getByRole('complementary', { name: 'Workflow inspector' });
  await openStepSettings(page, 'Ready to share?');
  await choose(panel, 'Path to test', 'Otherwise');
  await button('Save step').tap();
  await button('Test run').tap();
  await button('Test run').waitFor();
  await assertWorkflowResultsFit(page);
  const route = page.getByRole('region', { name: 'Result for Ready to share?' });
  assert.match(await route.innerText(), /Route: Else.*Record blockers/s);
  await page.getByRole('region', { name: 'Result for Record blockers' }).getByText(/Follow up on the keyboard issue/).waitFor();
  assert.equal(await button('Approve').isVisible(), false);
}));

test('Full results fit after an inline edit without resetting saved steps', () => inWorkflow(320, async (page, button) => {
  await button(/^Prompt.*Test review/).tap();
  await page.getByLabel('What should the agent do?').fill('Review the handoff.');
  await button('Save instruction').tap();
  await button('Test run').tap();
  await button('Approve').waitFor();
  await assertWorkflowResultsFit(page, 4);
  await button('Approve').tap();
  await assertWorkflowResultsFit(page);
  await button('Collapse results').tap();
  await assertWorkflowResultsFit(page);
}));

test('Run reveals the result of a card near the bottom of the narrow board', () => inWorkflow(320, async (page, button) => {
  const card = page.getByRole('article').filter({ has: button(/^Prompt.*Record blockers/) });
  const result = page.getByRole('dialog', { name: 'Run result for Record blockers', exact: true });
  await card.getByRole('button', { name: 'Run Record blockers', exact: true }).tap();
  await result.getByText('Follow up on the keyboard issue before publishing.', { exact: true }).waitFor();
  const [node, panel, board] = await Promise.all([
    card.boundingBox(), result.boundingBox(), page.locator('.workflow-viewport').boundingBox(),
  ]);
  assert.ok(panel.y >= node.y + node.height && panel.y - node.y - node.height <= 9);
  assert.ok(panel.y + panel.height <= 900);
  assert.ok(Math.min(900, board.y + board.height) - Math.max(0, board.y) >= 100);
}));

test('A condition can run from a narrow card while both branch labels stay readable', () => inWorkflow(320, async (page, button) => {
  const card = page.getByRole('article').filter({ has: button(/^Condition.*Ready to share/) });
  const run = button('Run Ready to share?');
  const menu = button('Step actions for Ready to share?');
  const description = card.locator('.workflow-node-copy');
  const captions = card.locator('[data-workflow-port="out"] > span');
  assert.equal(await captions.count(), 2);
  const controls = await Promise.all([run.boundingBox(), menu.boundingBox(), description.boundingBox()]);
  const separated = (a, b) => a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
  for (const caption of await captions.all()) {
    const box = await caption.boundingBox();
    assert.ok(controls.every(control => separated(box, control)), 'The branch caption has its own space');
  }
  await run.tap();
  const result = page.getByRole('dialog', { name: 'Run result for Ready to share?', exact: true });
  await result.getByText('Route: Then', { exact: true }).waitFor();
  assert.equal(await page.getByRole('complementary', { name: 'Workflow inspector' }).isVisible(), false);
}));

test('Chat and step searches share a touch-friendly clear button and return focus', () => inWorkflow(320, async (page, button) => {
  for (const kind of ['Add step', 'Edit delivery']) {
    const editor = page.getByRole('dialog', { name: kind, exact: true });
    if (kind === 'Add step') await button('Add step').tap();
    else {
      await button(/Delivery.*Assigned chat/).tap();
      await editor.getByLabel('Choose chat').tap();
    }
    const search = editor.getByRole('searchbox');
    const clear = editor.getByRole('button', { name: 'Clear search' });
    await search.fill('No matches here');
    assert.equal(await clear.isVisible(), true);
    assert.ok((await clear.boundingBox()).height >= 40);
    await clear.tap();
    assert.equal(await search.inputValue(), '');
    assert.equal(await clear.isVisible(), false);
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    if (kind === 'Add step') await editor.getByRole('button', { name: 'Loop', exact: true }).waitFor();
    else {
      await editor.getByText('Release readiness', { exact: true }).waitFor();
      await search.press('Escape');
    }
    await button('Close card editor').click();
  }
}));

test('Delivery keeps chat search aligned and Notification on one line at 320 px', () => inWorkflow(320, async (page, button) => {
  await button(/Delivery.*Assigned chat/).tap();
  const editor = page.getByRole('dialog', { name: 'Edit delivery' });
  await editor.getByLabel('Choose chat').tap();
  const search = editor.getByRole('searchbox', { name: 'Search chats' });
  await search.waitFor();
  const aligned = await search.evaluate(input => {
    const field = input.getBoundingClientRect();
    const icon = input.previousElementSibling.getBoundingClientRect();
    return icon.right <= field.left && Math.abs((icon.top + icon.bottom - field.top - field.bottom) / 2) <= 1;
  });
  await search.press('Escape');
  await choose(editor, 'Send result to', 'Notification');
  await button('Save delivery').tap();
  const label = button(/Delivery.*Notification/).getByText('Notification', { exact: true });
  const oneLine = await label.evaluate(element => {
    const text = document.createRange();
    text.selectNodeContents(element);
    return text.getClientRects().length === 1 && element.scrollWidth <= element.clientWidth;
  });
  assert.deepEqual({ aligned, oneLine }, { aligned: true, oneLine: true });
}));

test('A chat chosen on the delivery card receives the approved preview result', () => inWorkflow(390, async (page, button) => {
  const delivery = button(/Delivery.*Assigned chat/);
  const editor = page.getByRole('dialog', { name: 'Edit delivery' });
  await delivery.tap();
  await editor.getByLabel('Choose chat').tap();
  const search = editor.getByRole('searchbox', { name: 'Search chats' });
  await search.fill('Release readiness');
  await editor.getByText('Release readiness', { exact: true }).tap();
  await button('Save delivery').tap();
  await page.reload();
  await delivery.tap();
  assert.match(await editor.getByLabel('Choose chat').innerText(), /Release readiness/);
  await button('Close card editor').tap();

  const edit = button(/^Approval.*Review handoff/);
  await edit.tap();
  await page.getByRole('textbox', { name: 'Question to ask', exact: true }).fill('Publish the report now?');
  await button('Save question').tap();
  await button('Test run').click();
  const approve = button('Approve');
  await approve.waitFor();
  const approval = page.getByRole('article').filter({ has: approve });
  await approval.getByText('Publish the report now?', { exact: true }).waitFor();
  assert.equal(await approval.getByRole('button', { name: 'Step actions for Review handoff', exact: true }).isVisible(), false);
  assert.equal(await page.getByRole('dialog', { name: 'Edit question for Review handoff' }).isVisible(), false);
  await button('Reject').waitFor();
  await approve.click();
  await button('Test run').waitFor();
  await delivery.tap();
  await editor.getByText(/Preview result added to .*Release readiness\./).waitFor();
}));

test('The prompt card offers a field menu that inserts and saves a trigger reference', () => inWorkflow(390, async (page, button) => {
  await button(/^Prompt.*Test review/).click();
  const editor = page.getByRole('dialog', { name: 'Edit prompt for Test review' });
  const prompt = editor.getByRole('textbox', { name: 'What should the agent do?', exact: true });
  await prompt.fill('Started by ');
  await prompt.press('End');
  const trigger = editor.getByText('Use a result from another step', { exact: true });
  const row = trigger.locator('..');
  assert.ok((await row.boundingBox()).height >= 38, 'Insert data has the same minimum height as other menu fields');
  assert.equal(await row.locator('svg').count(), 2, 'The icon and chevron identify an expandable choice');
  await trigger.click();
  await editor.getByRole('group', { name: 'Available data', exact: true }).waitFor();
  await button('Trigger · Text').click();
  assert.equal(await prompt.inputValue(), 'Started by {{ trigger }}');
  await button('Save instruction').click();
  await button(/^Prompt.*Test review/).click();
  assert.equal(await prompt.inputValue(), 'Started by {{ trigger }}');
}));

test('A newly added approval starts in its question editor', () => inWorkflow(390, async (page, button) => {
  await button('Add step').tap();
  const palette = page.getByRole('dialog', { name: 'Add step', exact: true });
  await palette.getByRole('button', { name: 'Approval', exact: true }).tap();
  const editor = page.getByRole('dialog', { name: 'Edit question for Approve delivery' });
  const question = editor.getByRole('textbox', { name: 'Question to ask', exact: true });
  await question.waitFor();
  assert.equal(await question.evaluate(input => input === document.activeElement), true);
  const graph = page.locator('.workflow-viewport');
  await assertGraphInView(page, await graph.boundingBox());
  await question.fill('Can we send the report?');
  await button('Save question').tap();
  const step = button(/^Approval.*Approve delivery/);
  await step.getByText('Can we send the report?', { exact: true }).waitFor();
  assert.equal(await step.evaluate(control => control === document.activeElement), true);
}));

test('Add step opens a searchable palette by the board with steps grouped by role', () => inWorkflow(390, async (page, button) => {
  const graph = page.locator('.workflow-viewport');
  const add = button('Add step');
  await add.scrollIntoViewIfNeeded();
  const before = await graph.boundingBox();
  await add.click();
  const palette = page.getByRole('dialog', { name: 'Add step', exact: true });
  const search = palette.getByRole('searchbox', { name: 'Find a step' });
  await search.waitFor();
  assert.equal(await search.evaluate(input => {
    const field = getComputedStyle(input);
    const wrap = getComputedStyle(input.parentElement);
    return input === document.activeElement && field.borderTopWidth === '0px' &&
      field.outlineStyle === 'none' && wrap.outlineStyle === 'solid';
  }), true, 'The search field has one visible focus outline around the shared control');
  for (const name of ['Instructions', 'Actions', 'Flow control']) await palette.getByRole('heading', { name }).waitFor();
  assert.deepEqual(await graph.boundingBox(), before);
  const list = palette.locator('.workflow-palette');
  const scroll = await list.evaluate(async element => {
    element.scrollTop = element.scrollHeight;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return element.scrollTop;
  });
  assert.ok(scroll > 0, 'The palette keeps its own scroll position');
  await search.fill('sub-workflow');
  assert.equal(await palette.getByRole('button', { name: 'What should the agent do?', exact: true }).isVisible(), false);
  await palette.getByRole('button', { name: 'Sub-workflow', exact: true }).click();
  await page.getByRole('dialog', { name: 'Choose workflow for Sub-workflow', exact: true }).waitFor();
}));
