/** Ctrl+C in the whole terminal view: the screen closes, and whoever opened it closes the conversation after that. */
import { afterEach, expect, it, vi } from 'vitest';
import { ENTER, workingTerminal } from './working-terminal.test-support.js';

const CTRL_C = '\x03';
/** Ends the process at once, with the conversation still open. */
const leave = vi.spyOn(process, 'exit').mockReturnValue(undefined as never);
afterEach(() => leave.mockClear());

it('closes the screen, so that the conversation can be closed before the process ends', async () => {
  const t = await workingTerminal();
  await t.press(CTRL_C);

  expect(leave).not.toHaveBeenCalled();
  await t.closed;
});

it('does so while the agent works and a message is half written', async () => {
  const t = await workingTerminal();
  await t.press('first', ENTER, 'a draft', CTRL_C);

  expect(leave).not.toHaveBeenCalled();
  await t.closed;
});
