import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NameSessionModal } from './NameSessionModal';

describe('NameSessionModal', () => {
  it('disables Create while the name is empty', () => {
    render(<NameSessionModal onSubmit={vi.fn()} onCancel={vi.fn()} />);
    const create = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
  });

  it('enables Create once a name is typed and submits it', () => {
    const onSubmit = vi.fn();
    render(<NameSessionModal onSubmit={onSubmit} onCancel={vi.fn()} />);
    const input = screen.getByLabelText('Name') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '  Plan na auta  ' } });
    const create = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    expect(onSubmit).toHaveBeenCalledWith('  Plan na auta  ');
  });

  it('calls onCancel from the Cancel button', () => {
    const onCancel = vi.fn();
    render(<NameSessionModal onSubmit={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});