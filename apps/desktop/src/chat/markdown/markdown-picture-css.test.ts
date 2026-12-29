import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesheet = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the one rule written for exactly `selector`. */
function rule(selector: string): string {
  const [, , body] = [...stylesheet.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(([, selectors]) => selectors?.trim() === selector) ?? [];
  return body?.replace(/\s+/g, ' ') ?? '';
}

describe('the frame of a picture in a message', () => {
  it('has the shape of its picture at any width of the chat, also before the picture is read', () => {
    const sized = rule('.markdown-picture[height]');
    expect(sized).toContain('height: auto;');
    // The widest it can be without its height passing the tallest a picture may get.
    expect(sized).toContain('max-width: min( 100%, calc(var(--tallest) * attr(width type(<number>)) / attr(height type(<number>))) );');
    expect(rule('.markdown-picture')).toContain('max-height: var(--tallest);');
  });
});
