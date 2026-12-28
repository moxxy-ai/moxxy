import { expect, it, vi } from 'vitest';

it('draws QR codes with a library that stays out until someone pairs', async () => {
  let loads = 0;
  vi.doMock('qrcode', async () => {
    loads += 1;
    return vi.importActual('qrcode');
  });

  await import('./index.js');

  expect(loads).toBe(0);
});
