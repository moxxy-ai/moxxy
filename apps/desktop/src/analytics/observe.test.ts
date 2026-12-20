import { expect, it } from 'vitest';
import { intentional, visibleSection } from './observe';

it('requires a trusted interaction with a focused visible window', () => {
  expect(intentional(true, true, 'visible')).toBe(true);
  expect(intentional(false, true, 'visible')).toBe(false);
  expect(intentional(true, false, 'visible')).toBe(false);
  expect(intentional(true, true, 'hidden')).toBe(false);
});

it('limits navigation to actual sections without channel, app or workspace identifiers', () => {
  expect(visibleSection('settings', 'analytics')).toBe('analytics');
  expect(visibleSection('automations', 'schedules')).toBe('schedules');
  expect(visibleSection('channels', 'private')).toBe('channels');
  expect(visibleSection('chat', 'browser')).toBe('browser');
});
