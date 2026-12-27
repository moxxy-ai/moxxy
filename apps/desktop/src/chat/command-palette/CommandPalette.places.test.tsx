import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { __setApiOverride } from '@moxxy/client-core';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { CommandPalette, type PalettePlace } from './CommandPalette';

/** ⌘K is the second way to every place in the app; the account menu is the first. */

const PLACES: ReadonlyArray<PalettePlace> = [
  { id: 'chat', label: 'Workspaces', icon: 'chat', keywords: ['chat'], target: { destination: 'chat' }, top: true, disabled: false },
  { id: 'settings', label: 'Settings', icon: 'settings', keywords: [], target: { destination: 'settings' }, top: true, disabled: false },
  { id: 'automations', label: 'Automations', icon: 'workflow', keywords: [], target: { destination: 'automations' }, top: true, disabled: true },
  {
    id: 'settings/voice/gpt-live',
    label: 'GPT-Live',
    trail: 'Settings › Voice',
    icon: 'mic',
    keywords: ['realtime'],
    target: { destination: 'settings', section: 'voice' },
    disabled: false,
  },
];

beforeEach(() => {
  __setApiOverride({
    invoke: vi.fn(async (command: string) =>
      command === 'session.info'
        ? {
            commands: [
              { name: 'compact', description: 'Compact context' },
              { name: 'exit', description: 'Leave moxxy' },
              { name: 'help', description: 'Show the commands available here' },
              { name: 'pair', description: 'Pair a chat', channels: ['telegram'] },
              { name: 'review', description: 'Review the changes', channels: ['tui', 'desktop'] },
            ],
          }
        : null,
    ),
    subscribe: () => () => undefined,
  } as unknown as MoxxyApi);
});
afterEach(() => __setApiOverride(null));

function renderPalette(onPlace = vi.fn(), onClose = vi.fn()) {
  render(<CommandPalette workspaceId="ws" places={PLACES} onPlace={onPlace} onClose={onClose} />);
  return { onPlace, onClose, field: screen.getByRole('combobox') };
}

describe('CommandPalette places', () => {
  it('lists the places beside the session actions', async () => {
    renderPalette();
    expect(screen.getByRole('option', { name: /Settings/ })).toBeTruthy();
    expect(await screen.findByRole('option', { name: /Compact/ })).toBeTruthy();
  });

  it('finds a place by typing and goes there on Enter', () => {
    const { field, onPlace, onClose } = renderPalette();
    fireEvent.change(field, { target: { value: 'sett' } });
    expect(screen.queryByRole('option', { name: /Workspaces/ })).toBeNull();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ target: { destination: 'settings' } }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('goes there on click', () => {
    const { onPlace } = renderPalette();
    fireEvent.click(screen.getByRole('option', { name: /Workspaces/ }));
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ target: { destination: 'chat' } }));
  });

  it('keeps what is inside a section out of the list until it is looked for', () => {
    const { field, onPlace } = renderPalette();
    expect(screen.queryByRole('option', { name: /GPT-Live/ })).toBeNull();

    fireEvent.change(field, { target: { value: 'gpt live' } });
    const option = screen.getByRole('option', { name: /GPT-Live/ });
    expect(option.textContent).toContain('Settings › Voice');

    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onPlace).toHaveBeenCalledWith(
      expect.objectContaining({ target: { destination: 'settings', section: 'voice' } }),
    );
  });

  it('finds a place by another word for it', () => {
    const { field } = renderPalette();
    fireEvent.change(field, { target: { value: 'chat' } });
    expect(screen.getByRole('option', { name: /Workspaces/ })).toBeTruthy();
  });

  it('shows a locked place but will not go to it', () => {
    const { field, onPlace } = renderPalette();
    fireEvent.change(field, { target: { value: 'autom' } });
    const locked = screen.getByRole('option', { name: /Automations/ });
    expect(locked).toBeDisabled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onPlace).not.toHaveBeenCalled();
  });

  it('offers the actions meant for a window, as the slash menu does', async () => {
    const { field } = renderPalette();
    expect(await screen.findByRole('option', { name: /Review/ })).toBeTruthy();
    for (const action of [/^Exit/, /^Help/, /^Pair/]) {
      expect(screen.queryByRole('option', { name: action })).toBeNull();
    }
    fireEvent.change(field, { target: { value: 'pair' } });
    expect(screen.queryByRole('option', { name: /Pair/ })).toBeNull();
  });

  it('is only actions when it is given no places', async () => {
    render(<CommandPalette workspaceId="ws" onClose={vi.fn()} />);
    expect(await screen.findByRole('option', { name: /Compact/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Settings/ })).toBeNull();
  });
});
