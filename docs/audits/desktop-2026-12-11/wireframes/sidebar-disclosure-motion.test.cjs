const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

const preview = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
preview.searchParams.set('view', 'desktop');

async function setup(browser, width = 1440, reducedMotion = 'no-preference') {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion, hasTouch: width === 320 });
  page.setDefaultTimeout(2500);
  await page.goto(preview.href);
  const show = page.getByRole('button', { name: 'Show sidebar', exact: true });
  if (await show.isVisible()) await show.click();
  return page;
}

async function observeDisclosure(page, panelId, nextSelector) {
  await page.evaluate(({ panelId, nextSelector }) => {
    document.addEventListener('click', () => {
      const panel = document.getElementById(panelId);
      const next = document.querySelector(nextSelector);
      const animation = panel.getAnimations()[0];
      if (!animation) {
        window.disclosureMove = null;
        return;
      }
      animation.pause();
      const duration = animation.effect.getTiming().duration;
      const sample = t => {
        animation.currentTime = duration * t;
        return { height: panel.getBoundingClientRect().height, followingY: next.getBoundingClientRect().y };
      };
      window.disclosureMove = {
        start: sample(0),
        middle: sample(.3),
        end: sample(.999),
        duration,
      };
      animation.currentTime = 0;
      animation.play();
    }, { once: true });
  }, { panelId, nextSelector });
}

async function pinExample(page) {
  await page.locator('[data-chat-id="release"]').click({ button: 'right' });
  await page.locator('#chat-row-menu [data-chat-command="pin"]').press('Enter');
}

const examples = [
  { title: 'workspace', width: 1440, toggle: '[data-workspace-toggle="studio"]', following: '[data-workspace-toggle="automation"]' },
  { title: 'Open', width: 1440, toggle: '[data-group-toggle="studio:open"]', following: '[data-group-toggle="studio:done"]' },
  { title: 'Pinned', width: 1440, toggle: '[data-group-toggle="studio:pinned"]', following: '[data-chat-id="reply"]' },
  { title: 'Done', width: 320, toggle: '[data-group-toggle="studio:done"]', following: '[data-workspace-toggle="automation"]' },
];

for (const example of examples) {
  test(example.title + ' animates both ways and moves the following content at ' + example.width + ' px', async () => {
    const browser = await chromium.launch();
    try {
      const page = await setup(browser, example.width);
      if (example.title === 'Pinned') await pinExample(page);
      const toggle = page.locator(example.toggle);
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.press('Enter');
      const id = await toggle.getAttribute('aria-controls');
      const panel = page.locator('#' + id);
      for (const expanded of [false, true]) {
        await observeDisclosure(page, id, example.following);
        if (example.width === 320) await toggle.tap();
        else await toggle.click();
        const move = await page.evaluate(() => window.disclosureMove);
        assert.ok(move, 'The region animates instead of changing size immediately');
        assert.ok(move.duration > 0 && move.duration < 300);
        const direction = expanded ? 1 : -1;
        for (const key of ['height', 'followingY']) {
          assert.ok(direction * (move.middle[key] - move.start[key]) > 1, key + ' moves during the transition');
          assert.ok(direction * (move.end[key] - move.middle[key]) > 1, key + ' travels the rest of the way');
        }
        assert.equal(await toggle.getAttribute('aria-expanded'), String(expanded));
        assert.equal(await panel.evaluate(element => element.inert), !expanded);
        assert.equal(await toggle.evaluate(button => button === document.activeElement), true);
        if (!expanded) await panel.waitFor({ state: 'hidden' });
        else {
          await panel.waitFor({ state: 'visible' });
          await panel.evaluate(element => Promise.allSettled(element.getAnimations().map(anim => anim.finished)));
        }
        assert.equal(await panel.evaluate(element => element.hidden), !expanded);
      }
    } finally {
      await browser.close();
    }
  });
}

test('A quick second click reverses the accordion without losing its expanded state', async () => {
  const browser = await chromium.launch();
  try {
    const page = await setup(browser);
    const toggle = page.locator('[data-group-toggle="studio:open"]');
    const id = await toggle.getAttribute('aria-controls');
    const panel = page.locator('#' + id);
    const original = await panel.boundingBox();
    await page.evaluate(id => {
      document.addEventListener('click', () => {
        const panel = document.getElementById(id);
        const motion = panel.getAnimations()[0];
        if (!motion) return;
        motion.pause();
        motion.currentTime = 45;
      }, { once: true });
    }, id);
    await toggle.click();
    assert.ok((await panel.boundingBox()).height < original.height);
    await observeDisclosure(page, id, '[data-group-toggle="studio:done"]');
    await toggle.click();
    const move = await page.evaluate(() => window.disclosureMove);
    assert.ok(move && move.start.height > 0 && move.end.height - move.start.height > 1);
    await panel.evaluate(element => Promise.allSettled(element.getAnimations().map(anim => anim.finished)));
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await panel.evaluate(element => element.hidden || element.inert), false);
    assert.ok(Math.abs((await panel.boundingBox()).height - original.height) <= 1);
  } finally {
    await browser.close();
  }
});

for (const input of ['keyboard', 'reduced motion']) {
  test(input + ' updates the disclosure immediately', async () => {
    const browser = await chromium.launch();
    try {
      const page = await setup(browser, 1440, input === 'reduced motion' ? 'reduce' : 'no-preference');
      const toggle = page.locator('[data-group-toggle="studio:open"]');
      const panel = page.locator('#' + await toggle.getAttribute('aria-controls'));
      if (input === 'keyboard') await toggle.press('Enter');
      else await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await panel.evaluate(element => element.hidden), true);
      assert.equal(await panel.evaluate(element => element.getAnimations().length), 0);
    } finally {
      await browser.close();
    }
  });
}

test('Folding search results keeps the regular workspace and group states', async () => {
  const browser = await chromium.launch();
  try {
    const page = await setup(browser);
    const search = page.locator('#workspace-filter');
    const workspace = page.locator('[data-workspace-toggle="studio"]');
    const group = page.locator('[data-group-toggle="studio:open"]');
    assert.equal(await workspace.getAttribute('aria-expanded'), 'true');
    assert.equal(await group.getAttribute('aria-expanded'), 'true');

    await search.fill('Studio');
    await group.click();
    assert.equal(await group.getAttribute('aria-expanded'), 'false');
    await workspace.click();
    assert.equal(await workspace.getAttribute('aria-expanded'), 'false');
    await search.clear();
    assert.equal(await workspace.getAttribute('aria-expanded'), 'true');
    assert.equal(await group.getAttribute('aria-expanded'), 'true');
  } finally {
    await browser.close();
  }
});
