import { describe, expect, it } from 'vitest';
import { assignmentModeOf, workProgress, type SharedWork, type WorkStep } from './shared-work.js';

function step(id: string, by: 'person' | 'lead' | 'auto', status: WorkStep['status'] = 'waiting'): WorkStep {
  return {
    id,
    title: `Step ${id}`,
    why: '',
    assignee: { chatId: `chat-${id}`, chatName: `Chat ${id}`, by },
    after: [],
    status,
    attempts: [],
  };
}

function work(steps: WorkStep[]): SharedWork {
  return {
    id: 'w1',
    deskId: 'd1',
    lead: { chatId: 'lead', chatName: 'Lead' },
    title: 'Release',
    status: 'running',
    steps,
    contexts: [],
    reported: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('assignmentModeOf', () => {
  it('is manual when the person chose who does every step', () => {
    expect(assignmentModeOf(work([step('1', 'person'), step('2', 'person')]))).toBe('manual');
  });

  it('is automatic when the person chose nobody', () => {
    expect(assignmentModeOf(work([step('1', 'lead'), step('2', 'auto')]))).toBe('auto');
  });

  it('is mixed when the person chose some steps and Moxxy the rest', () => {
    expect(assignmentModeOf(work([step('1', 'person'), step('2', 'lead')]))).toBe('mixed');
  });
});

describe('workProgress', () => {
  it('counts the done steps of all steps', () => {
    expect(workProgress(work([step('1', 'lead', 'done'), step('2', 'lead', 'working'), step('3', 'lead')]))).toEqual({
      done: 1,
      total: 3,
    });
  });
});
