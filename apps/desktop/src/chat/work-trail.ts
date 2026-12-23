import type { WorkNode } from '@moxxy/client-core';
import type { Block, LiveToolCall, ToolCallBlockData } from '@moxxy/chat-model';
import { statusOf } from './SkillGroupView';
import { stepWords } from './step-words/step-words';
import { quotedPhrase, words, type StepWords } from './step-words/words';

/** How many finished things stand above the one happening now; the rest is in the opened history. */
const TRAIL_LINES = 3;

/** One finished thing the agent did, told in a line. */
export interface TrailLine {
  /** The first step of the line: a line that grows keeps its place. */
  readonly id: string;
  readonly text: string;
}

interface FinishedStep {
  readonly id: string;
  readonly told: () => StepWords;
}

/** What a turn's steps come to: what runs now, what is done since the agent's last words, what failed. */
export interface WorkSteps {
  readonly now: string | null;
  readonly running: boolean;
  readonly thinking: boolean;
  readonly failed: number;
  readonly done: ReadonlyArray<FinishedStep>;
}

/** Calls that only carry other calls, which are told themselves. */
const WRAPPERS = new Set(['execute', 'functions.exec']);

export function workSteps(nodes: WorkNode['nodes']): WorkSteps {
  let now: string | null = null;
  let running = false;
  let thinking = false;
  let failed = 0;
  let done: FinishedStep[] = [];
  const helpers: string[] = [];

  function call(step: ToolCallBlockData | LiveToolCall): void {
    thinking = false;
    const status = statusOf(step.outcome);
    if (status === 'error') failed++;
    else {
      const { name, input } = step.request;
      if (status === 'running') running = true;
      if (WRAPPERS.has(name)) return;
      const told = () => stepWords(name, input, 'compact' in step ? step.compact : undefined);
      if (status === 'running') now = told().now;
      else done.push({ id: step.id, told });
    }
  }

  function block(step: Block): void {
    switch (step.kind) {
      case 'event':
        if (step.event.type === 'reasoning_message') thinking = true;
        // The agent's own words stand above the row: what it did before them is told already.
        if (step.event.type === 'assistant_message' && step.event.content.trim()) {
          thinking = false;
          done = [];
        }
        break;
      case 'tool-call':
        call(step);
        break;
      case 'live-tools':
      case 'step-list':
        step.calls.forEach(call);
        break;
      case 'skill-scope':
        if (step.loading) now = stepWords('Skill', step.skillEvent).now;
        else done.push({ id: step.id, told: () => stepWords('Skill', step.skillEvent) });
        step.children.forEach(block);
        break;
      case 'subagent-group':
        step.agents.forEach(block);
        break;
      case 'subagent': {
        const task = quotedPhrase(step.label);
        if (step.error) failed++;
        else if (step.completedAtMs === null) helpers.push(task);
        else done.push({ id: step.id, told: () => words('', task ? `A helper finished ${task}` : 'A helper finished') });
        break;
      }
    }
  }

  for (const node of nodes) {
    if (node.kind === 'thinking') thinking = true;
    else if (node.kind === 'tool-group') node.tools.forEach(call);
    else if (node.kind === 'block') block(node.block);
  }
  if (now === null && helpers.length > 0) {
    now = helpers.length > 1 ? `${helpers.length} helpers are working` : helpers[0] ? `A helper is working on ${helpers[0]}` : 'A helper is working';
  }
  return { now, running: running || helpers.length > 0, thinking, failed, done };
}

/** The last things done, oldest first: steps of one kind in a row make one line. */
export function workTrail(done: ReadonlyArray<FinishedStep>): TrailLine[] {
  const lines: Array<{ id: string; told: StepWords; targets: Set<string> }> = [];
  for (let at = done.length - 1; at >= 0; at--) {
    const step = done[at];
    if (!step) break;
    const told = step.told();
    const next = lines[0];
    if (next && (next.told.done === told.done || (told.group && next.told.group?.key === told.group.key))) {
      next.id = step.id;
      told.group?.targets.forEach((target) => next.targets.add(target));
    } else if (lines.length === TRAIL_LINES) break;
    else lines.unshift({ id: step.id, told, targets: new Set(told.group?.targets) });
  }
  return lines.map(({ id, told, targets }) => ({ id, text: told.group && targets.size > 1 ? told.group.many(targets.size) : told.done }));
}
