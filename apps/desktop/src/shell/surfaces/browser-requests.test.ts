import { describe, expect, it } from 'vitest';
import { askBrowserFor, askBrowserForAgent, hasBrowserRequests, onBrowserRequest, takeBrowserRequests } from './browser-requests';

describe('browser requests (a page waiting for the browser pane)', () => {
  it('keeps an address until the pane takes it, then forgets it', () => {
    askBrowserFor({ requestId: 'r1', url: 'https://a.b' });
    expect(takeBrowserRequests()).toEqual([{ url: 'https://a.b' }]);
    expect(takeBrowserRequests()).toEqual([]);
  });

  it('takes one click once, even when two chats hear it', () => {
    let heard = 0;
    const off = onBrowserRequest(() => void (heard += 1));
    askBrowserFor({ requestId: 'r2', url: 'https://c.d' });
    askBrowserFor({ requestId: 'r2', url: 'https://c.d' });
    off();
    expect(heard).toBe(1);
    expect(takeBrowserRequests()).toEqual([{ url: 'https://c.d' }]);
  });

  it('keeps an agent tab with the id main waits for, also when it equals the id of a link', () => {
    askBrowserFor({ requestId: 'same', url: 'https://link.example' });
    askBrowserForAgent({ requestId: 'same', url: 'https://agent.example' });
    expect(takeBrowserRequests()).toEqual([{ url: 'https://link.example' }, { url: 'https://agent.example', requestId: 'same' }]);
  });

  it('tells whether an address waits without taking it', () => {
    expect(hasBrowserRequests()).toBe(false);
    askBrowserFor({ requestId: 'r3', url: 'https://e.f' });
    expect(hasBrowserRequests()).toBe(true);
    expect(hasBrowserRequests()).toBe(true);
    takeBrowserRequests();
    expect(hasBrowserRequests()).toBe(false);
  });
});
