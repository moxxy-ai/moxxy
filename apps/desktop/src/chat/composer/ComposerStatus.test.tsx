import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ComposerStatus } from './ComposerStatus';

const base = {
  mode: 'default',
  modeBusy: false,
  autoApprove: false,
  goalArmed: false,
  onStandDownGoal: () => undefined,
} as const;

describe('ComposerStatus and the chat folder', () => {
  it('draws nothing while the chat works in the workspace folder', () => {
    const { container } = render(<ComposerStatus {...base} folder={null} onLeaveFolder={() => undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it('names the chat folder, gives its full path, and goes back to the workspace folder on click', () => {
    const onLeaveFolder = vi.fn();
    render(<ComposerStatus {...base} folder="/Users/me/Documents/Benchmark/Kern" onLeaveFolder={onLeaveFolder} />);

    const chip = screen.getByTestId('composer-chat-folder');
    expect(chip.textContent).toContain('Kern');
    expect(chip.getAttribute('title')).toContain('/Users/me/Documents/Benchmark/Kern');
    fireEvent.click(chip);
    expect(onLeaveFolder).toHaveBeenCalledOnce();
  });
});
