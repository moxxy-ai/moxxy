import { useState, type ReactNode } from 'react';
import { Icon } from '@moxxy/desktop-ui';
import { showInChat, useAgentWork, useWorkOutput } from '@moxxy/client-core';
import type { AgentWorkItem, AgentWorkStep } from '@moxxy/chat-model';
import { STATUS_TEXT, toolLine, wakeupMeta, workMeta } from './agent-work-view';
import { stepWords } from '../../../chat/step-words/step-words';
import { ActivityRow } from '../../../chat/ActivityRow';
import { MarkdownBody } from '../../../chat/MarkdownBody';
import { useFollowEnd } from './useFollowEnd';
import { useNow } from './useNow';
import './agents.css';

/**
 * The agent's helpers, background commands and scheduled wakeups of one chat. The list shows
 * what runs now first; picking one opens its mini chat (a helper: its task,
 * what it said and did, its answer) or its output (a command), with Stop
 * while it runs. Nothing here writes to the agent.
 */
export function AgentsPane({ workspaceId }: { readonly workspaceId: string | null }): JSX.Element {
  const work = useAgentWork(workspaceId);
  const runningCommands = useCommandDisclosure();
  const earlierCommands = useCommandDisclosure();
  // A countdown to a wakeup reads in minutes, so it ticks with the durations of what runs.
  const now = useNow(work.running > 0 || work.scheduled.length > 0);
  const running = work.items.filter((item) => item.status === 'running');
  const ended = work.items.filter((item) => item.status !== 'running');
  if (work.selected) {
    return (
      <WorkDetail
        workspaceId={workspaceId}
        item={work.selected}
        now={now}
        stopping={work.stopping.has(work.selected.id)}
        stopFailed={work.stopFailed.has(work.selected.id)}
        onBack={() => work.select(null)}
        onStop={(id) => void work.stop(id)}
        onShowInChat={workspaceId ? (eventId) => showInChat(workspaceId, eventId) : null}
      />
    );
  }
  const empty = work.items.length === 0 && work.scheduled.length === 0;
  return (
    <section className="agents-pane" aria-label="Background work">
      <header className="agents-pane__header">
        <span>Background work</span>
        {work.running > 0 && <span className="agents-pane__count">{work.running} running</span>}
      </header>
      {empty ? (
        <div className="agents-pane__empty">
          <span className="agents-pane__empty-icon" aria-hidden>
            <Icon name="agent" size={20} />
          </span>
          <h3>No background work in this chat yet</h3>
          <p>Helpers the agent starts, commands it leaves running and times it sets to come back show here.</p>
        </div>
      ) : (
        <div className="agents-pane__body">
          {work.scheduled.length > 0 && (
            <WorkGroup title="Scheduled">
              {work.scheduled.map((wakeup) => (
                <li key={wakeup.id}>
                  <div className="agent-work" data-status="scheduled">
                    <span className="agent-work__tile" aria-hidden>
                      <Icon name="clock" size={15} />
                    </span>
                    <span className="agent-work__text">
                      <span className="agent-work__label" data-tip={wakeup.prompt}>
                        {wakeup.prompt}
                      </span>
                      <span className="agent-work__meta">{wakeupMeta(wakeup, now)}</span>
                    </span>
                  </div>
                </li>
              ))}
            </WorkGroup>
          )}
          {running.length > 0 && <WorkList title="Running" commandsDisclosure={runningCommands} items={running} now={now} onPick={work.select} />}
          {ended.length > 0 && <WorkList title="Earlier" commandsDisclosure={earlierCommands} items={ended} now={now} onPick={work.select} />}
        </div>
      )}
    </section>
  );
}

function WorkGroup({ title, children }: { readonly title: string; readonly children: ReactNode }): JSX.Element {
  const id = `agents-group-${title.toLowerCase()}`;
  return (
    <div className="agents-pane__group" role="group" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      <ul role="list">{children}</ul>
    </div>
  );
}

// The panel owns each section's disclosure so returning from a detail restores the list.
function useCommandDisclosure() {
  const [open, setOpen] = useState(false);
  return { open, onToggle: () => setOpen((value) => !value) };
}

function WorkList({
  title,
  commandsDisclosure,
  items,
  now,
  onPick,
}: {
  readonly title: string;
  readonly commandsDisclosure: ReturnType<typeof useCommandDisclosure>;
  readonly items: ReadonlyArray<AgentWorkItem>;
  readonly now: number;
  readonly onPick: (id: string) => void;
}): JSX.Element {
  const commands = items.filter((item) => item.kind === 'command');
  const helpers = items.filter((item) => item.kind === 'agent');
  const renderRow = (item: AgentWorkItem) => (
    <li key={item.id}>
      <WorkRow item={item} now={now} onPick={onPick} />
    </li>
  );
  return (
    <WorkGroup title={title}>
      {helpers.map(renderRow)}
      {commands.length > 0 && (
        <li className="agents-pane__commands">
          <ActivityRow
            icon="terminal"
            label={`${commands.length} ${commands.length === 1 ? 'command' : 'commands'}`}
            {...commandsDisclosure}
          />
          {commandsDisclosure.open && <ul role="list">{commands.map(renderRow)}</ul>}
        </li>
      )}
    </WorkGroup>
  );
}

function WorkRow({ item, now, onPick }: {
  readonly item: AgentWorkItem;
  readonly now: number;
  readonly onPick: (id: string) => void;
}): JSX.Element {
  return (
    <button type="button" className="agent-work" data-status={item.status} onClick={() => onPick(item.id)}>
      <span className="agent-work__tile" aria-hidden>
        <Icon name={item.kind === 'command' ? 'terminal' : 'agent'} size={15} />
      </span>
      <span className="agent-work__text">
        <span className="agent-work__label">{item.label}</span>
        <span className="agent-work__meta">{workMeta(item, now)}</span>
      </span>
      <span className="agent-work__status">{STATUS_TEXT[item.status]}</span>
    </button>
  );
}

function WorkDetail({
  workspaceId,
  item,
  now,
  stopping,
  stopFailed,
  onBack,
  onStop,
  onShowInChat,
}: {
  readonly workspaceId: string | null;
  readonly item: AgentWorkItem;
  readonly now: number;
  readonly stopping: boolean;
  readonly stopFailed: boolean;
  readonly onBack: () => void;
  readonly onStop: (id: string) => void;
  readonly onShowInChat: ((eventId: string) => void) | null;
}): JSX.Element {
  return (
    <section className="agents-pane" aria-label={item.label}>
      <header className="agents-pane__detail-head">
        <button type="button" className="btn-quiet" aria-label="All work" onClick={onBack}>
          <span className="agents-pane__back" aria-hidden>
            <Icon name="chevron-right" size={14} />
          </span>
        </button>
        <span className="agent-work__text">
          <span className="agent-work__label">{item.label}</span>
          <span className="agent-work__meta">
            {workMeta(item, now)} · {stopping ? 'Stopping…' : STATUS_TEXT[item.status]}
          </span>
          {stopFailed && (
            <span className="agents-pane__error" role="alert">
              Couldn't stop it. It is still running.
            </span>
          )}
        </span>
        {item.status === 'running' && (
          <button type="button" className="agents-pane__stop" disabled={stopping} onClick={() => onStop(item.id)}>
            <Icon name="stop" size={12} />
            Stop
          </button>
        )}
      </header>
      <div className="agents-pane__body agent-chat">
        {item.kind === 'agent' ? <HelperChat key={item.id} item={item} /> : <CommandOutput key={item.id} workspaceId={workspaceId} item={item} />}
        {item.continuedBy && onShowInChat && (
          <button type="button" className="agents-pane__link" onClick={() => onShowInChat(item.continuedBy ?? '')}>
            Show in chat
          </button>
        )}
      </div>
    </section>
  );
}

function HelperChat({ item }: { readonly item: AgentWorkItem }): JSX.Element {
  const steps: JSX.Element[] = [];
  for (let index = 0;;) {
    const step = item.steps[index];
    if (step === undefined) break;
    const start = index;
    index += 1;
    if (step.kind === 'message') {
      steps.push(
        <div key={start} className="agent-chat__said">
          <MarkdownBody text={step.text} streaming={false} />
        </div>,
      );
    } else {
      const calls = [step];
      for (let next = item.steps[index]; next?.kind === 'tool'; next = item.steps[++index]) {
        calls.push(next);
      }
      const active = item.status === 'running' && index === item.steps.length;
      steps.push(<HelperToolCalls key={start} calls={calls} active={active} />);
    }
  }
  return (
    <>
      {item.prompt && <p className="agent-chat__task">{item.prompt}</p>}
      {steps}
      {item.status === 'running' && item.steps.at(-1)?.kind !== 'tool' && <p className="agent-chat__working">Working…</p>}
      {item.answer && (
        <div className="agent-chat__answer">
          <MarkdownBody text={item.answer} streaming={false} />
        </div>
      )}
      {item.error && <p className="agent-chat__error">{item.error}</p>}
    </>
  );
}

function HelperToolCalls({ calls, active }: { readonly calls: ReadonlyArray<Extract<AgentWorkStep, { kind: 'tool' }>>; readonly active: boolean }): JSX.Element {
  const [open, setOpen] = useState(false);
  const latest = calls.at(-1);
  const count = `${calls.length} tool ${calls.length === 1 ? 'call' : 'calls'}`;
  return (
    <div>
      <ActivityRow
        label={active && latest ? stepWords(latest.name, latest.input).now : count}
        meta={active ? count : undefined}
        active={active}
        open={open}
        onToggle={() => setOpen((value) => !value)}
      />
      {open && (
        <ul className="activity-list" role="list">
          {calls.map((call, index) => (
            <li key={index} className="agent-chat__tool">
              <span className="agent-chat__tool-name">{call.name}</span>
              <span className="agent-chat__tool-input">{toolLine(call.input)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CommandOutput({ workspaceId, item }: { readonly workspaceId: string | null; readonly item: AgentWorkItem }): JSX.Element {
  const running = item.status === 'running';
  const live = useWorkOutput(workspaceId, item.id, running);
  const output = item.output ?? live;
  const end = useFollowEnd<HTMLPreElement>(output ?? '');
  return (
    <>
      {item.summary && item.summary !== item.label && <p className="agent-chat__said">{item.summary}</p>}
      {output ? (
        <pre ref={end.ref} className="agent-chat__output" role="region" aria-label="Output" tabIndex={0} onScroll={end.onScroll}>
          {output}
        </pre>
      ) : (
        <p className="agent-chat__working">{running ? waitingFor(live) : 'It printed nothing.'}</p>
      )}
    </>
  );
}

function waitingFor(live: string | null): string {
  return live === null ? 'Running. Its output shows here once it ends.' : 'Running. It has printed nothing yet.';
}
