import { describe, expect, it } from 'vitest';
import { readChatMediaLink, smallPictureLink, wholePictureLink } from './chat-media-links.js';

const CHAT = '01JCHATMEDIA0000000000000A';

describe('chat picture addresses', () => {
  it.each(['a:4:0', 't:12:3', 'p:/Users/me/Moxxy Film/100% done?.png', 'p:C:\\Users\\me\\zdjęcie #1.png'])(
    'name the library image %s and read back as it',
    (id) => {
      expect(readChatMediaLink(wholePictureLink(CHAT, id))).toEqual({ workspaceId: CHAT, part: 'whole', id });
      expect(readChatMediaLink(wholePictureLink(CHAT, id, '10:2.5'))).toEqual({ workspaceId: CHAT, part: 'whole', id });
    },
  );

  it('give a changed picture another address', () => {
    expect(wholePictureLink(CHAT, 'p:/a.png', '10:2')).not.toBe(wholePictureLink(CHAT, 'p:/a.png', '11:3'));
  });

  it('name a thumbnail by its file', () => {
    expect(readChatMediaLink(smallPictureLink(CHAT, 'abc-10x20.jpg'))).toEqual({ workspaceId: CHAT, part: 'small', file: 'abc-10x20.jpg' });
  });

  it.each([
    'moxxy-app://assets/anonymizer/config.json',
    `https://chat-media/${CHAT}/whole/a:0:0`,
    `moxxy-app://chat-media/${CHAT}/other/a:0:0`,
    `moxxy-app://chat-media/${CHAT}/whole/`,
    `moxxy-app://chat-media/${CHAT}/small/a/b.jpg`,
    `moxxy-app://chat-media/${CHAT}/whole/%E0%A4%A`,
    'not an address',
  ])('are nothing else: %s', (address) => {
    expect(readChatMediaLink(address)).toBeNull();
  });
});
