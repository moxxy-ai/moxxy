// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { wholePictureLink } from '@moxxy/desktop-ipc-contract';
import type { DrawRequest } from './drawing';

const WINDOW = 'https://127.0.0.1:51789';
const PICTURE = wholePictureLink('chat-1', 'p:/tmp/a b.png');

type Asked = Pick<MessageEvent<DrawRequest & { id: number }>, 'origin' | 'data'>;

/** The worker's own thread: what it is sent, what it reads and what it answers. */
const thread = {
  location: { origin: WINDOW },
  onmessage: null as ((event: Asked) => void) | null,
  postMessage: vi.fn(),
};
const read = vi.fn(async (_address: string) => ({ ok: false }));

beforeEach(async () => {
  vi.stubGlobal('self', thread);
  vi.stubGlobal('fetch', read);
  vi.resetModules();
  await import('./thumbnail.worker');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function ask(src: string, origin = ''): void {
  thread.onmessage?.({ origin, data: { id: 1, src, compare: false } });
}

it("reads a chat's picture from its own address", async () => {
  ask(`${PICTURE}?v=7`);
  await vi.waitFor(() => expect(thread.postMessage).toHaveBeenCalledWith({ id: 1, drawing: null }));
  expect(read.mock.calls).toEqual([[PICTURE]]);
});

it('takes a message named as its own window', async () => {
  ask(PICTURE, WINDOW);
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
});

it('leaves a message from anywhere else alone', async () => {
  ask(PICTURE, 'https://example.com');
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(read).not.toHaveBeenCalled();
  expect(thread.postMessage).not.toHaveBeenCalled();
});

it.each([
  'https://example.com/a.png',
  'moxxy-app://assets/anonymizer/model.onnx',
  'moxxy-app://chat-media/chat-1/small/a.jpg',
  'file:///etc/hosts',
  'not an address',
])("reads nothing for %s, which is no chat's picture", async (src) => {
  ask(src);
  await vi.waitFor(() => expect(thread.postMessage).toHaveBeenCalledWith({ id: 1, drawing: null }));
  expect(read).not.toHaveBeenCalled();
});
