import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ActionRow } from './ActionRow';

afterEach(cleanup);

// The system clipboard is the boundary.
let clipboard: string[];
beforeEach(() => {
  clipboard = [];
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text: string) => void clipboard.push(text) },
    configurable: true,
  });
});

describe('copying an answer', () => {
  it('copies the path of a file Codex cites, not its directive', async () => {
    render(<ActionRow text={'Gotowe.\n\n:codex-file-citation{path="/Users/me/a b.xlsx" purpose="output"}'} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(clipboard).toEqual(['Gotowe.\n\n/Users/me/a b.xlsx']));
  });
});
