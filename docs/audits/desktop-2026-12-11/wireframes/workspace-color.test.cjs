const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {
  paths: [resolve(__dirname, '../../../../packages/plugin-browser')],
}));

const preview = pathToFileURL(resolve(process.argv[2] ?? resolve(__dirname, 'moxxy-visual-preview.html')));
preview.searchParams.set('view', 'desktop');

for (const [width, theme] of [[1440, 'Dark'], [320, 'Light']]) {
  test('Workspace color palette at ' + width + ' px in ' + theme, async () => {
    const browser = await chromium.launch();
    try {
      const height = width === 320 ? 520 : 760;
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 320, reducedMotion: 'reduce' });
      page.setDefaultTimeout(2000);
      if (theme === 'Light') {
        const settings = new URL(preview);
        settings.hash = 'settings-preferences';
        await page.goto(settings.href);
        await page.getByRole('button', { name: 'Light', exact: true }).click();
      }
      await page.goto(preview.href);
      await page.reload();
      const studioEdit = page.getByRole('button', { name: 'Edit workspace: Studio', exact: true });
      const folder = page.locator('[data-workspace="studio"] .workspace-folder');
      const edit = page.getByRole('dialog', { name: 'Edit workspace' });
      const custom = edit.getByRole('radio', { name: 'Custom', exact: true });
      const hex = edit.getByRole('textbox', { name: 'Hex color', exact: true });

      const showSidebar = page.getByRole('button', { name: 'Show sidebar', exact: true });
      if (await showSidebar.isVisible()) await showSidebar.click();
      await studioEdit.click();
      assert.equal(await edit.getByRole('radio', { name: 'Coral', exact: true }).isChecked(), true);
      assert.equal(await edit.locator('#workspace-color-options label > svg').count(), 0, 'Presets are color swatches');
      assert.equal(await hex.isVisible(), false);
      const folderPreview = edit.getByRole('img', { name: 'Folder preview', exact: true });
      const readFolderAppearance = el => {
        const glyph = el.querySelector('svg');
        const style = getComputedStyle(el);
        return {
          glyph: glyph.querySelector('use').getAttribute('href'),
          color: style.color,
          background: style.backgroundColor,
        };
      };
      assert.ok(await folderPreview.isVisible(), 'The preview is visible with a preset selected');
      const presetBox = await folderPreview.boundingBox();
      const coralAppearance = await folderPreview.evaluate(readFolderAppearance);
      assert.deepEqual(coralAppearance, await folder.evaluate(readFolderAppearance));
      await edit.getByRole('radio', { name: 'Teal', exact: true }).locator('..').click();
      assert.equal(await folderPreview.getAttribute('data-color'), 'jade');
      assert.notEqual((await folderPreview.evaluate(readFolderAppearance)).color, coralAppearance.color);
      assert.equal(await folder.getAttribute('data-color'), 'signal', 'Previewing a preset does not save it');
      assert.equal(await hex.isVisible(), false);
      const positions = await edit.locator('#workspace-color-options label').evaluateAll(options =>
        options.map(option => option.getBoundingClientRect().y));
      assert.ok(positions.slice(0, 6).every(y => y === positions[0]), 'The six presets share one row');
      assert.equal(positions[6] === positions[0], width === 1440, 'Custom sits beside the presets when there is room');
      await edit.getByRole('radio', { name: 'Rose', exact: true }).press('ArrowRight');
      assert.ok(await custom.isChecked(), 'Custom is the last color choice and reachable by arrow key');
      assert.equal(await edit.locator('input[type="color"]').count(), 0, 'No system color picker remains');
      const plane = edit.locator('#workspace-color-plane');
      const previewChip = edit.locator('#workspace-color-preview');
      const initialPreview = await folderPreview.evaluate(readFolderAppearance);
      const hue = edit.getByRole('slider', { name: 'Hue', exact: true });
      const saturation = edit.getByRole('slider', { name: 'Saturation', exact: true });
      const brightness = edit.getByRole('slider', { name: 'Brightness', exact: true });
      await hue.press('Home');
      const area = await plane.boundingBox();
      const save = await edit.getByRole('button', { name: 'Save changes' }).boundingBox();
      assert.ok(save.y + save.height <= height - 12, 'Save is visible when Custom opens in a short window');
      if (width === 320) {
        const previousColor = await hex.inputValue();
        await page.touchscreen.tap(area.x + area.width / 2, area.y + area.height / 2);
        assert.notEqual(await hex.inputValue(), previousColor, 'Touch selects a color in the plane');
      }
      await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
      await page.mouse.down();
      await page.mouse.move(area.x + area.width + 10, area.y - 10);
      assert.equal(await hex.inputValue(), '#FF0000', 'Dragging updates hex before releasing the pointer');
      assert.equal(await previewChip.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 0, 0)');
      const redFolderBeforeRelease = await folderPreview.evaluate(readFolderAppearance);
      assert.notEqual(redFolderBeforeRelease.color, initialPreview.color, 'The folder updates while dragging');
      await page.mouse.up();
      await saturation.press('Home');
      assert.equal(await hex.inputValue(), '#FFFFFF');
      await brightness.press('Home');
      assert.equal(await hex.inputValue(), '#000000');
      await hex.fill('#b365e2');
      assert.equal(await previewChip.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(179, 101, 226)');
      assert.equal(await hue.inputValue(), '277', 'Typed hex moves the hue control');
      assert.notEqual((await folderPreview.evaluate(readFolderAppearance)).background, redFolderBeforeRelease.background, 'Typing HEX updates the folder preview');
      await hex.fill('#oops');
      await edit.getByRole('button', { name: 'Save changes' }).click();
      assert.equal(await hex.getAttribute('aria-invalid'), 'true');
      assert.equal(await folder.getAttribute('data-color'), 'signal');

      const customColor = theme === 'Light' ? '#ffffff' : '#000000';
      await hex.fill(customColor);
      assert.equal(await previewChip.evaluate(el => getComputedStyle(el).backgroundColor), theme === 'Light' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)');
      const box = await edit.boundingBox();
      const picker = await previewChip.boundingBox();
      const input = await hex.boundingBox();
      assert.ok(box.x >= 8 && box.x + box.width <= width - 8);
      assert.ok(area.x >= box.x && area.x + area.width <= box.x + box.width, 'The color field fits inside the dialog');
      assert.ok(picker.x + picker.width <= input.x, 'Preview and hex field do not overlap');
      assert.ok(Math.abs((picker.y + picker.height / 2) - (input.y + input.height / 2)) <= 1, 'Preview and hex field share a centerline');

      const hexField = await edit.locator('.workspace-hex').boundingBox();
      const folderImage = await folderPreview.boundingBox();
      assert.deepEqual([presetBox.width, presetBox.height], [folderImage.width, folderImage.height], 'Presets and Custom have the same preview size');
      assert.ok(hexField.x + hexField.width <= folderImage.x, 'The folder is immediately after HEX');
      assert.equal(folderImage.height, hexField.height, 'The folder preview has the same height as the HEX field');
      assert.equal(folderImage.width, folderImage.height, 'The preview fits in a square');
      assert.ok(folderImage.x + folderImage.width <= box.x + box.width - 16, 'The preview fits inside the dialog padding');
      const previewGlyph = await folderPreview.locator('svg').boundingBox();
      const sidebarGlyph = await folder.locator('svg').boundingBox();
      assert.ok(previewGlyph.width >= sidebarGlyph.width + 8, 'The preview glyph is larger than the sidebar glyph');
      assert.ok(Math.abs((hexField.y + hexField.height / 2) - (folderImage.y + folderImage.height / 2)) <= 1);
      const draftAppearance = await folderPreview.evaluate(readFolderAppearance);
      await edit.getByRole('button', { name: 'Save changes' }).click();
      assert.equal(await edit.isVisible(), false);
      assert.deepEqual(await folder.evaluate(readFolderAppearance), draftAppearance, 'The preview and the saved sidebar icon share the glyph and colors');
      assert.equal(await folder.getAttribute('data-color'), 'custom');
      assert.equal(await folder.evaluate(el => el.style.getPropertyValue('--workspace-custom-color')), customColor);
      const contrast = await folder.evaluate(el => {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        function luminance(color) {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const rgb = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map(value => value / 255);
          const [red, green, blue] = rgb.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
          return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        }
        const style = getComputedStyle(el);
        const ratio = (luminance(style.color) + 0.05) / (luminance(style.backgroundColor) + 0.05);
        return Math.max(ratio, 1 / ratio);
      });
      assert.ok(contrast >= 3, 'Custom folder glyph retains 3:1 contrast, measured ' + contrast.toFixed(2));
      await page.reload();
      if (await showSidebar.isVisible()) await showSidebar.click();
      await studioEdit.click();
      assert.ok(await custom.isChecked());
      assert.equal(await hex.inputValue(), customColor.toUpperCase());
      await edit.getByRole('radio', { name: 'Blue', exact: true }).locator('..').click();
      assert.equal(await hex.isVisible(), false);
      assert.ok(await folderPreview.isVisible(), 'Switching back to a preset keeps the preview');
      assert.equal(await folderPreview.getAttribute('data-color'), 'blue');
      await edit.getByRole('button', { name: 'Cancel' }).click();
      assert.equal(await folder.getAttribute('data-color'), 'custom');

      await page.getByRole('button', { name: 'Create', exact: true }).click();
      await page.getByRole('menuitem', { name: 'New workspace', exact: true }).click();
      const create = page.getByRole('dialog', { name: 'New workspace' });
      assert.ok(await create.getByRole('radio', { name: 'Blue', exact: true }).isChecked());
      assert.ok(await create.getByRole('img', { name: 'Folder preview', exact: true }).isVisible());
      await create.getByRole('textbox', { name: 'Workspace name' }).fill('Color lab');
      await create.getByRole('radio', { name: 'Custom', exact: true }).locator('..').click();
      await create.getByRole('textbox', { name: 'Hex color', exact: true }).fill('#EC6124');
      await create.getByRole('button', { name: 'Create workspace' }).click();
      await page.reload();
      if (await showSidebar.isVisible()) await showSidebar.click();
      const created = page.locator('.workspace-heading').filter({ hasText: 'Color lab' }).locator('.workspace-folder');
      assert.equal(await created.getAttribute('data-color'), 'custom');
      assert.equal(await created.evaluate(el => el.style.getPropertyValue('--workspace-custom-color')), '#ec6124');
    } finally {
      await browser.close();
    }
  });
}
