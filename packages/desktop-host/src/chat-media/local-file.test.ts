import { describe, expect, it } from 'vitest';
import { localMediaFilePath, pictureId } from './local-file';

describe('local media paths', () => {
  it('decodes file links using the target platform', () => {
    expect(localMediaFilePath('file:///C:/Users/me/report%20v2.pdf', true)).toBe(
      'C:\\Users\\me\\report v2.pdf',
    );
    expect(localMediaFilePath('file:///Users/me/report%20v2.pdf', false)).toBe('/Users/me/report v2.pdf');
  });
  it('recognizes absolute Windows and POSIX paths', () => {
    expect(localMediaFilePath('C:\\Users\\me\\report.pdf', true)).toBe('C:\\Users\\me\\report.pdf');
    expect(localMediaFilePath('/Users/me/report.pdf', false)).toBe('/Users/me/report.pdf');
  });
  it('decodes the escapes a markdown link puts in a bare path', () => {
    expect(localMediaFilePath('/Users/me/Propozycje%20YouTube/report.md', false)).toBe('/Users/me/Propozycje YouTube/report.md');
    expect(localMediaFilePath('C:\\Users\\me\\My%20Files\\report.md', true)).toBe('C:\\Users\\me\\My Files\\report.md');
    expect(localMediaFilePath('/Users/me/100%.md', false)).toBe('/Users/me/100%.md');
  });
  it('rejects remote shares, relative paths and other URL schemes', () => {
    for (const windows of [true, false]) {
      for (const input of [
        'file://server/share/report.pdf',
        '//server/share',
        '\\\\server\\share',
        'relative.pdf',
        'https://example.com/x',
        'javascript:alert(1)',
      ]) {
        expect(localMediaFilePath(input, windows), input).toBeNull();
      }
    }
  });
});

describe('picture ids', () => {
  it('names one picture file the same however a message wrote its address', () => {
    const posix = 'p:/Users/me/Moxxy Film/Rozmowa.png';
    for (const href of ['/Users/me/Moxxy Film/Rozmowa.png', '/Users/me/Moxxy%20Film/Rozmowa.png', 'file:///Users/me/Moxxy%20Film/Rozmowa.png'])
      expect(pictureId(href, false), href).toBe(posix);
    const windows = 'p:C:\\Users\\me\\Film\\Rozmowa.png';
    for (const href of ['C:\\Users\\me\\Film\\Rozmowa.png', 'C:/Users/me/Film/Rozmowa.png', '/C:/Users/me/Film/Rozmowa.png', 'file:///C:/Users/me/Film/Rozmowa.png'])
      expect(pictureId(href, true), href).toBe(windows);
  });
  it('is null for a file that is not a picture, a remote share or a web address', () => {
    for (const href of ['/Users/me/notes.txt', '//server/share/a.png', 'https://example.com/a.png', 'relative/a.png'])
      expect(pictureId(href, false), href).toBeNull();
  });
});
