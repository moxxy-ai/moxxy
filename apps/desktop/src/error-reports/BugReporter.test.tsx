import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { BugReporter } from './BugReporter';

afterEach(cleanup);

it('opens an editable report without submitting or requiring a note', () => {
  render(<BugReporter area="automations" />);
  fireEvent.click(screen.getByText('Report a bug'));
  expect(screen.getByLabelText('Where did it happen?')).toHaveValue('automations');
  expect(screen.getByLabelText('What happened?').querySelectorAll('option')).toHaveLength(6);
  const note = screen.getByRole('textbox');
  expect(note).toHaveAttribute('maxlength', '500');
  expect(note).not.toBeRequired();
  expect(screen.queryByText('Send')).toBeNull();
  fireEvent.change(note, { target: { value: 'sample' } });
  fireEvent.click(screen.getByText('Cancel'));
  fireEvent.click(screen.getByText('Report a bug'));
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.getByText('Try to reproduce the problem')).toBeTruthy();
});

it('offers a manual form beside a handled chat failure', async () => {
  const { ErrorToast } = await import('../chat/chat-surface/ErrorToast');
  render(<ErrorToast text="private" />);
  fireEvent.click(screen.getByText('Report a bug'));
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('opens directly from a palette request with the previous view selected', async () => {
  const { requestBugReport } = await import('./useBugReport');
  requestBugReport('automations');
  render(<BugReporter area="analytics" />);
  expect(screen.getByLabelText('Where did it happen?')).toHaveValue('automations');
});
