import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { WorkspaceSetupView } from './WorkspaceSetup';

it('replaces the removed chat with a choice between a folder and a new default workspace', () => {
  render(<WorkspaceSetupView busy={false} />);
  expect(screen.getByRole('heading', { name:'Create a workspace' })).toBeVisible();
  expect(screen.getByRole('button', { name:'Choose a folder' })).toBeEnabled();
  expect(screen.getByRole('button', { name:'Use the Moxxy folder' })).toBeEnabled();
  expect(screen.queryByRole('textbox')).toBeNull();
});
