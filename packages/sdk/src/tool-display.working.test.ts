import { describe, expect, it } from 'vitest';
import { isWorkingScreenshot, WORKING_RETENTION } from './tool-display.js';
import * as root from './index.js';

// The window draws tool images, and it may only import the browser-safe `tool-display` entry.
describe('working screenshots, from the browser-safe entry', () => {
  it('tells a working screenshot from a result image', () => {
    expect(isWorkingScreenshot({ mediaType: 'image/png', base64: 'x', retention: WORKING_RETENTION })).toBe(true);
    expect(isWorkingScreenshot({ mediaType: 'image/png', base64: 'x' })).toBe(false);
    expect(isWorkingScreenshot('text')).toBe(false);
  });
  it('is the same check the root entry exports', () => {
    expect(root.isWorkingScreenshot).toBe(isWorkingScreenshot);
    expect(root.WORKING_RETENTION).toBe(WORKING_RETENTION);
  });
});
