import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NameSessionModal } from './NameSessionModal';

function createButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
}

describe('NameSessionModal', () => {
  it('opens as a "New session" dialog with an empty, focused name field', () => {
    render(<NameSessionModal onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'New session' })).toBeTruthy();
    const input = screen.getByLabelText('Name') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });

  it('keeps Create disabled while the name is empty or only spaces', () => {
    render(<NameSessionModal onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(createButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } });
    expect(createButton().disabled).toBe(true);
  });

  it('submits the trimmed name once', () => {
    const onSubmit = vi.fn();
    render(<NameSessionModal onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Test review  ' } });
    fireEvent.click(createButton());
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledWith('Test review');
  });

  it('does not submit a blank name from the Enter key', () => {
    const onSubmit = vi.fn();
    render(<NameSessionModal onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.submit(screen.getByLabelText('Name'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('cancels from the Cancel button and from Escape', () => {
    const onCancel = vi.fn();
    render(<NameSessionModal onSubmit={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
