import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { desktopDarkTokens, desktopTokens } from '@moxxy/design-tokens/desktop';
import { FOCUS_DARK_VARS } from './focus/focus-styles';
import { terminalTheme } from './shell/surfaces/terminal-theme';

/**
 * A few places paint before the stylesheet is there, or outside it, so each
 * holds a colour of its own. One that is not the palette's shows as a flash
 * when the window opens, or as a panel of another shade.
 */

const read = (path: string): string => readFileSync(resolve(__dirname, '..', path), 'utf8');
const light = desktopTokens.color;
const dark = desktopDarkTokens.color;

/** The first group of `pattern` in `text`; a pattern that finds nothing fails the test by name. */
function found(text: string, pattern: RegExp): string | undefined {
  return pattern.exec(text)?.[1];
}

function hexOf(rgba: string | undefined): string | undefined {
  const channels = /^rgba\((\d+), (\d+), (\d+), [\d.]+\)$/.exec(rgba ?? '')?.slice(1);
  return channels && `#${channels.map((channel) => Number(channel).toString(16).padStart(2, '0')).join('')}`;
}

const darkPart = (page: string): string => page.slice(page.indexOf('@media (prefers-color-scheme: dark)'));

describe('what is painted before the stylesheet', () => {
  it('opens the window on the canvas of the theme', () => {
    const colours = /backgroundColor: nativeTheme\.shouldUseDarkColors \? '(#\w+)' : '(#\w+)'/.exec(read('electron/main/index.ts'));
    expect(colours?.slice(1)).toEqual([dark.appBg, light.appBg]);
  });

  it('shows the first screen on the column the conversation gets', () => {
    const page = read('index.html');
    expect(found(page, /html, body \{ margin: 0; background: (#\w+);/)).toBe(light.mainBg);
    expect(found(darkPart(page), /html, body \{ background: (#\w+);/)).toBe(dark.mainBg);
  });

  it('shows the small window as the card it becomes', () => {
    expect(hexOf(found(darkPart(read('focus.html')), /background: (rgba\([^)]+\));/))).toBe(dark.cardBg);
  });
});

describe('what is painted outside the stylesheet', () => {
  it('gives the small window the shades of cards and fields', () => {
    expect(found(FOCUS_DARK_VARS, /--focus-panel-bg: (#\w+);/)).toBe(dark.cardBg);
    expect(hexOf(found(FOCUS_DARK_VARS, /--focus-preview-bg: (rgba\([^)]+\));/))).toBe(dark.cardBg);
    expect(found(FOCUS_DARK_VARS, /--focus-input-bg: (#\w+);/)).toBe(dark.inputSoft);
  });

  it('gives the terminal the shade of its panel until the stylesheet is there', () => {
    const { background, cursorAccent } = terminalTheme(() => '');
    expect([background, cursorAccent]).toEqual([dark.cardBg, dark.cardBg]);
  });
});
