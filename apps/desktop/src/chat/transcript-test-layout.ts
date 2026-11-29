import { afterEach, beforeEach, vi } from 'vitest';

/** Supply only the geometry missing from jsdom. The transcript and its virtual list run normally. */
export function withTranscriptLayout() {
  let restore: (() => void)[];
  beforeEach(() => {
    restore = [];
    const scrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
    restore.push(vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      return this.matches('.transcript__scroller') ? 480 : 0;
    }).mockRestore);
    restore.push(vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.matches('.transcript__item') ? 100 : 0;
    }).mockRestore);
    restore.push(vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      const items = this.querySelector<HTMLElement>('.transcript__items');
      return Math.max(this.clientHeight, Number.parseFloat(items?.style.height || '0'));
    }).mockRestore);
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value(this: HTMLElement, options: ScrollToOptions) {
      const top = Math.max(0, Math.min(options.top ?? 0, this.scrollHeight - this.clientHeight));
      if (this.scrollTop !== top) {
        this.scrollTop = top;
        queueMicrotask(() => { if (this.isConnected) this.dispatchEvent(new Event('scroll')); });
      }
    } });
    restore.push(() => {
      if (scrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', scrollTo);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
    });
  });
  afterEach(() => {
    for (const reset of restore) reset();
  });
}
