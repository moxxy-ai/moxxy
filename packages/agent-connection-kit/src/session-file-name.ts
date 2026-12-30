import { parse } from 'node:path';

/** The file in the agent's folder that holds a session; `undefined` when the id is empty or leads to another folder. */
export function sessionFileName(sessionId: string, ending: string): string | undefined {
  const fileName = `${sessionId}${ending}`;
  return parse(fileName).name === sessionId ? fileName : undefined;
}
