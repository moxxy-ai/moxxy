import { render, screen, waitForElementToBeRemoved } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HistoryLoadStatus } from './HistoryLoadStatus';

it('announces a slow history read, stays quiet for a quick one, and clears on completion', async () => {
  const { rerender } = render(<HistoryLoadStatus loading />);
  expect(screen.queryByRole('status')).toBeNull();
  rerender(<HistoryLoadStatus loading={false} />);
  rerender(<HistoryLoadStatus loading />);
  const status = await screen.findByRole('status');
  expect(status).toHaveTextContent('Loading earlier messages');
  const bar = status.querySelector('.setup-progress[data-indeterminate="true"]');
  expect(bar).toHaveAttribute('aria-hidden', 'true');
  expect(bar?.querySelector('.setup-progress__fill')).toBeInTheDocument();
  rerender(<HistoryLoadStatus loading={false} />);
  if (screen.queryByRole('status')) await waitForElementToBeRemoved(() => screen.queryByRole('status'));
});

it('keeps one announcement across the gap between two consecutive slow pages', async () => {
  const { rerender } = render(<HistoryLoadStatus loading />);
  const notice = await screen.findByRole('status');
  rerender(<HistoryLoadStatus loading={false} />);
  expect(notice).toBeVisible();
  rerender(<HistoryLoadStatus loading />);
  expect(screen.getByRole('status')).toBe(notice);
  rerender(<HistoryLoadStatus loading={false} />);
  await waitForElementToBeRemoved(notice);
});
