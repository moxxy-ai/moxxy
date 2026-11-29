import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { McpSourceControls } from './McpSourceControls';

it('names the chat’s agent and keeps the tested entry apart from the one new chats use', () => {
  render(<McpSourceControls agent="Claude Code" name="godot-ai" choice={{ name: 'godot-ai', source: 'agent', selectable: true }}
    result={{ source: 'moxxy', ok: true, toolCount: 47 }} onSelect={() => {}} onTest={() => {}} />);
  expect(screen.getByRole('combobox', { name: /godot-ai/i })).toHaveValue('agent');
  expect(screen.getByRole('option', { name: 'Claude Code entry' })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Moxxy entry responded with 47 tools.');
  expect(screen.getByRole('status')).toHaveTextContent('New chats use the Claude Code entry.');
});

it('keeps a single-source server testable without offering a duplicate source', () => {
  render(<McpSourceControls agent="Codex" name="notes" onSelect={() => {}} onTest={() => {}} />);
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getByRole('button', { name: /Test Moxxy entry/i })).toBeEnabled();
});

it('distinguishes an open chat still using the agent’s entry after changing the default to Moxxy', () => {
  render(<McpSourceControls agent="Codex" name="editor" choice={{ name: 'editor', source: 'moxxy', currentSource: 'agent', selectable: true }}
    result={{ source: 'moxxy', ok: true, toolCount: 1 }} onSelect={() => {}} onTest={() => {}} />);
  expect(screen.getByRole('combobox')).toHaveValue('moxxy');
  expect(screen.getByRole('status')).toHaveTextContent('This chat uses the Codex entry.');
});

it('says in one line when the agent’s own entry does not work and chats use Moxxy’s', () => {
  render(<McpSourceControls agent="Codex" name="godot" choice={{ name: 'godot', source: 'moxxy', selectable: true, ownBroken: true }}
    onSelect={() => {}} onTest={() => {}} />);
  expect(screen.getByText('Codex’s own godot is not working, so chats use the Moxxy entry.')).toBeInTheDocument();
});

it('holds the place of the source with a placeholder while the agent is still being asked', () => {
  const { rerender } = render(<McpSourceControls agent="Claude Code" name="godot-ai" checking onSelect={() => {}} onTest={() => {}} />);
  expect(screen.getByLabelText('Checking the source for new chats')).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('button', { name: /Test Moxxy entry/i })).toBeEnabled();

  // A source already known stays in place while it is asked again.
  rerender(<McpSourceControls agent="Claude Code" name="godot-ai" checking choice={{ name: 'godot-ai', source: 'moxxy', selectable: true }}
    onSelect={() => {}} onTest={() => {}} />);
  expect(screen.getByRole('combobox')).toHaveValue('moxxy');
  expect(screen.queryByLabelText('Checking the source for new chats')).toBeNull();
});
