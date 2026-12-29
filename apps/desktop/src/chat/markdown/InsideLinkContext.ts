import { createContext, useContext } from 'react';

/** True for what is drawn as the text of a link: a link cannot hold another one. */
const InsideLinkContext = createContext(false);

export const InsideLinkProvider = InsideLinkContext.Provider;

export function useInsideLink(): boolean {
  return useContext(InsideLinkContext);
}
