import { createContext, useContext } from 'react';

/**
 * The chat whose messages are drawn: a picture they show from a file on this
 * computer is served by the host for that chat alone. Null outside a transcript.
 */
const PictureChatContext = createContext<string | null>(null);

export const PictureChatProvider = PictureChatContext.Provider;

export function usePictureChat(): string | null {
  return useContext(PictureChatContext);
}
