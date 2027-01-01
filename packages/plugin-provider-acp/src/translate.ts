import { createHash, randomUUID } from 'node:crypto';
import type { AgentStepEvent, AgentToolCall, AgentToolOutcome, ContentBlock, FileDiffDisplay, TokenUsage, ToolImage } from '@moxxy/sdk';
import { diffPathIn, fileDiffFromPatch, fileDiffFromText, imageToolOutput, parseUnifiedDiff, restoredAttachmentRef, stepListOutput, stepsFromTodos, toolImagesOf, WORKING_RETENTION } from '@moxxy/sdk';
import type { LentWorkingPictures } from '@moxxy/agent-connection-kit';
import type { AcpContentBlock, AcpSessionUpdate, AcpToolCall, AcpToolKind, AcpUsage } from './protocol.js';

/** A tool the agent runs itself, as Moxxy names it (`Bash`, `Read`, … so Moxxy's rules and formatting apply). */
export interface AcpShownCall {
  readonly name: string;
  readonly input: unknown;
}

interface CallState {
  /** The agent's own tool name, from the first `tool_call` (`bash`, `read`, `moxxy_browser_open`). */
  readonly tool: string;
  kind: AcpToolKind | undefined;
  input: Record<string, unknown>;
  shown: AcpShownCall | undefined;
  ended: boolean;
  /** When the call was shown, and then when it was allowed, in ms: what it runs began after that. */
  since: number;
  /** The agent reported the call itself; one it only asked about is a subagent's own. */
  reported: boolean;
  decided?: 'allowed' | 'declined';
  recalled?: Set<string>;
}

/**
 * One agent prompt's `session/update` notifications as Moxxy agent events.
 * ACP announces a tool before its input is known (a `pending` `tool_call`
 * with no or partial `rawInput`, OpenCode's command with its folder only, then
 * an `in_progress` update with the input), so a call is shown once it starts. Calls to Moxxy's own tools (`moxxy_*` for OpenCode) are left
 * out: Moxxy records those when it runs them.
 */
export class AcpTurnTranslator {
  private readonly calls = new Map<string, CallState>();
  private text = '';
  private thought = '';
  /** Plans the agent reported this prompt; each is shown as a call of its own. */
  private plans = 0;
  private readonly planPrefix = randomUUID().slice(0, 8);
  /** The message the agent writes, where it gives each an id (`separateMessages`). */
  private messageId: string | undefined;
  /** The skills the agent asked Moxxy for and has not said it opened, and whether it got them. */
  private readonly skillsAsked = new Map<string, boolean>();

  /**
   * `cwd`: the project folder, which the paths of file diffs are shown relative to.
   * `lent`: the working screenshots Moxxy's tools lent the agent, so a copy its own tool reports is working too.
   * `leftWorking`: gets the call of each subagent the agent started in the background.
   * `hearsBackground`: whether OpenCode 2 tells what works there, so the subagent's end comes later.
   * `separateMessages`: a message with another id is a message of its own, also with no call between the two.
   */
  constructor(
    private readonly moxxyToolPrefix: string,
    private readonly cwd = '',
    private readonly lent?: LentWorkingPictures,
    private readonly leftWorking?: Set<string>,
    private readonly hearsBackground: () => boolean = () => false,
    private readonly separateMessages = false,
  ) {}

  /** What Moxxy recorded itself, so the agent's own report of it is not shown again. */
  noteToolResult({ name, input }: Pick<AgentToolCall, 'name' | 'input'>, outcome: AgentToolOutcome): void {
    const skill = asRecord(input).name;
    if (name === 'load_skill' && typeof skill === 'string') this.skillsAsked.set(skill, outcome.ok);
    // An enclosing execute may echo pixels after recall already recorded their reference.
    if (name !== 'recall' || !outcome.ok || !restoredAttachmentRef(outcome.output)) return;
    const image = toolImagesOf(outcome.output)?.images[0];
    if (!image) return;
    const digest = imageDigest(image);
    for (const call of this.calls.values()) {
      if (call.tool === 'execute' && !call.ended) (call.recalled ??= new Set()).add(digest);
    }
  }

  update(update: AcpSessionUpdate): ReadonlyArray<AgentStepEvent> {
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        const chunk = textOf(update.content);
        if (!chunk) return [{ type: 'activity', phase: 'writing' }];
        const events = this.flushThought();
        if (this.startsMessage(update)) events.push(...this.flushText('tool_use'));
        if (typeof update.messageId === 'string') this.messageId = update.messageId;
        this.text += chunk;
        events.push({ type: 'text_delta', delta: chunk });
        return events;
      }
      case 'agent_thought_chunk': {
        const chunk = textOf(update.content);
        if (!chunk) return [{ type: 'activity', phase: 'thinking' }];
        this.thought += chunk;
        return [{ type: 'reasoning_delta', delta: chunk }];
      }
      case 'tool_call':
        return this.toolCall(update as AcpToolCall, true);
      case 'tool_call_update':
        return this.toolCall(update as AcpToolCall, false);
      case 'plan':
        return this.plan(update.entries);
      case 'session_info_update':
        return this.heard(retryActivity(update));
      default:
        return [];
    }
  }

  /** Whether the update begins another message than the one being written. */
  startsMessage(update: AcpSessionUpdate): boolean {
    return this.separateMessages && update.sessionUpdate === 'agent_message_chunk' && update.messageId !== this.messageId;
  }

  /** Signals OpenCode gives beside its words. A request that failed takes the words it brought with it: OpenCode writes them again. */
  heard(events: ReadonlyArray<AgentStepEvent>): ReadonlyArray<AgentStepEvent> {
    if (events.some((event) => event.type === 'activity' && (event.phase === 'reconnecting' || event.phase === 'retrying'))) this.text = '';
    return events;
  }

  /** The prompt ended: what the agent said last is its final message. */
  finish(): AgentStepEvent[] {
    return [...this.flushThought(), ...this.flushText('end_turn'), ...this.closeUnreported()];
  }

  /** What the person decided about a call. One the agent has not reported by the end of the prompt is closed with it. */
  decided(callId: string, allowed: boolean): void {
    const state = this.calls.get(callId);
    if (!state) return;
    state.decided = allowed ? 'allowed' : 'declined';
    state.since = Date.now();
  }

  private closeUnreported(): AgentStepEvent[] {
    return [...this.calls].flatMap(([callId, state]): AgentStepEvent[] => {
      if (state.reported || !state.shown || !state.decided) return [];
      state.reported = true;
      return state.decided === 'allowed'
        ? [{ type: 'tool_result', callId, ok: true, output: ALLOWED_UNSEEN }]
        : [{ type: 'tool_result', callId, ok: false, error: DECLINED_UNSEEN }];
    });
  }

  /** The call a permission ask is about, shown first if it is not yet. */
  callFor(toolCall: AcpToolCall): { readonly call: AcpShownCall; readonly events: AgentStepEvent[] } {
    const state = this.calls.get(toolCall.toolCallId);
    if (state?.shown) return { call: state.shown, events: [] };
    const tool = state?.tool ?? toolCall.name ?? toolCall.title ?? 'tool';
    const fresh: CallState = state ?? { tool, kind: toolCall.kind, input: {}, shown: undefined, ended: false, since: 0, reported: false };
    fresh.input = { ...fresh.input, ...asRecord(toolCall.rawInput) };
    this.calls.set(toolCall.toolCallId, fresh);
    const events = [...this.flushThought(), ...this.flushText('tool_use'), ...this.show(toolCall.toolCallId, fresh)];
    return { call: fresh.shown ?? shownCall(tool, fresh.kind, fresh.input), events };
  }

  /**
   * Close the calls of commands that still run: the agent went on without them.
   * `own`: only those of the agent itself, not of a helper (`<its session>:<call>`), which works at the same time.
   */
  leaveCommands({ own }: { readonly own: boolean }): Array<{ readonly callId: string; readonly command: string; readonly cwd?: string; readonly since: number; readonly event: AgentStepEvent }> {
    return [...this.calls].flatMap(([callId, state]) => {
      const { command, cwd } = asRecord(state.shown?.input);
      if (state.ended || state.decided === 'declined' || state.shown?.name !== 'Bash' || typeof command !== 'string') return [];
      if (own && callId.includes(':')) return [];
      state.ended = true;
      return [{ callId, command, ...(typeof cwd === 'string' ? { cwd } : {}), since: state.since, event: { type: 'tool_result' as const, callId, ok: true, output: LEFT_RUNNING } }];
    });
  }

  private toolCall(update: AcpToolCall, first: boolean): AgentStepEvent[] {
    let state = this.calls.get(update.toolCallId);
    if (!state) {
      if (!first && update.title === undefined) return [];
      state = { tool: update.title ?? 'tool', kind: update.kind, input: {}, shown: undefined, ended: false, since: 0, reported: true };
      this.calls.set(update.toolCallId, state);
    }
    state.reported = true;
    if (update.kind) state.kind = update.kind;
    const raw = asRecord(update.rawInput);
    if (Object.keys(raw).length > 0) state.input = { ...state.input, ...raw };
    const done = update.status === 'completed' || update.status === 'failed';
    const started = update.status === 'in_progress' || done || (!first && update.status === undefined && Object.keys(raw).length > 0);
    if (this.isMoxxyTool(state)) {
      if (!started) {
        const toolName = this.moxxyToolDisplayName(state);
        return [{ type: 'activity', phase: 'preparing_tool', ...(toolName ? { toolName } : {}) }];
      }
      return [];
    }

    const events: AgentStepEvent[] = [];
    const lentSkill = state.shown ? undefined : lentSkillOf(state);
    if (lentSkill !== undefined && started) {
      // Whether Moxxy shows this use is known once the call is over: the agent asks Moxxy only for a text it does not have.
      events.push(...this.flushThought(), ...this.flushText('tool_use'));
      if (!done || state.ended) return events;
      const given = this.skillsAsked.get(lentSkill);
      this.skillsAsked.delete(lentSkill);
      if (given === (update.status === 'completed')) {
        state.ended = true;
        return events;
      }
    }
    if (!state.shown && !started) {
      const preview = shownCall(state.tool, state.kind, state.input);
      return [{ type: 'activity', phase: preview.name === 'web_search' ? 'searching' : 'preparing_tool', toolName: preview.name }];
    }
    if (!state.shown && started) {
      events.push(...this.flushThought(), ...this.flushText('tool_use'), ...this.show(update.toolCallId, state));
    }
    if (done && state.shown && !state.ended) {
      state.ended = true;
      const output = toolOutput(update);
      if (SUBAGENT_TOOLS.has(state.tool)) {
        // A subagent started in the background works on: its end comes later, from OpenCode's HTTP API.
        if (update.status === 'completed' && BACKGROUND_TASK.test(output)) {
          this.leftWorking?.add(update.toolCallId);
          return events;
        }
        if (update.status === 'completed' && BACKGROUND_TASK_V2.test(output)) {
          this.leftWorking?.add(update.toolCallId);
          // With Moxxy's plugin in OpenCode 2 its end comes later too; without it nothing else would ever close it.
          if (!this.hearsBackground()) events.push({ type: 'subagent_completed', id: update.toolCallId, text: BACKGROUND_UNSEEN });
          return events;
        }
        events.push(
          update.status === 'completed'
            ? { type: 'subagent_completed', id: update.toolCallId, text: taskResultOf(output) }
            : { type: 'subagent_completed', id: update.toolCallId, text: '', error: output || 'the subagent failed' },
        );
        return events;
      }
      const diff = update.status === 'completed' ? fileDiffOf(state.tool, state.input, update.rawOutput, this.cwd) ?? contentDiff(update, this.cwd) : undefined;
      // OpenCode writes its whole todo list each time; the list it wrote is the result shown.
      const steps = update.status === 'completed' && state.tool === 'todowrite' ? stepsFromTodos(state.input.todos) : undefined;
      const recalled = state.recalled;
      delete state.recalled;
      const images = diff || steps ? [] : toolImages(update).filter((image) => !recalled?.has(imageDigest(image)));
      const shown =
        steps ? stepListOutput(output, steps)
        : diff ? { forModel: output, display: diff }
        : images.length > 0 ? this.imageOutput(output, images)
        : output;
      events.push(
        update.status === 'completed'
          ? { type: 'tool_result', callId: update.toolCallId, ok: true, output: shown }
          : { type: 'tool_result', callId: update.toolCallId, ok: false, error: output || 'the tool failed' },
      );
    }
    return events;
  }

  /** An ACP agent's plan (`entries` of `{ content, status }`), whole each time, shown as a call of its own. */
  private plan(entries: unknown): AgentStepEvent[] {
    const steps = stepsFromTodos(entries);
    if (!steps) return [];
    this.plans += 1;
    // Unique in the conversation: a later prompt starts counting again.
    const callId = `plan-${this.planPrefix}-${this.plans}`;
    const forModel = steps.map((step) => `${step.status === 'completed' ? '[x]' : '[ ]'} ${step.text}`).join('\n');
    return [
      ...this.flushThought(),
      ...this.flushText('tool_use'),
      { type: 'tool_call', callId, name: 'update_plan', input: { entries } },
      { type: 'tool_result', callId, ok: true, output: stepListOutput(forModel, steps) },
    ];
  }

  private show(callId: string, state: CallState): AgentStepEvent[] {
    if (state.shown || this.isMoxxyTool(state)) return [];
    state.shown = shownCall(state.tool, state.kind, state.input);
    state.since = Date.now();
    if (SUBAGENT_TOOLS.has(state.tool)) return [subagentStarted(callId, state.input)];
    return [{ type: 'tool_call', callId, name: state.shown.name, input: state.shown.input }];
  }

  /** A call's pictures; working when every one is a copy of a working screenshot Moxxy lent the agent. */
  private imageOutput(text: string, images: ReadonlyArray<ToolImage>) {
    const output = imageToolOutput(text, images);
    const lent = this.lent;
    return lent && images.every((image) => lent.has(image.base64)) ? { ...output, retention: WORKING_RETENTION } : output;
  }

  private isMoxxyTool({ tool, input }: CallState): boolean {
    if (typeof input.CommandLine === 'string') return false;
    const title = tool.replace(/^Run /, '').replace(/\?$/, '');
    if (title.startsWith(this.moxxyToolPrefix)) return true;
    return input.ServerName === 'moxxy' && typeof input.ToolName === 'string' && title === 'MCP Tool ' + input.ToolName;
  }

  private moxxyToolDisplayName({ tool, input }: CallState): string | undefined {
    const title = tool.replace(/^Run /, '').replace(/\?$/, '');
    if (title.startsWith(this.moxxyToolPrefix)) return title.slice(this.moxxyToolPrefix.length) || undefined;
    return typeof input.ToolName === 'string' && input.ToolName ? input.ToolName : undefined;
  }

  private flushText(stopReason: 'tool_use' | 'end_turn'): AgentStepEvent[] {
    const text = this.text.trim();
    this.text = '';
    return text ? [{ type: 'message', text, stopReason }] : [];
  }

  private flushThought(): AgentStepEvent[] {
    const text = this.thought.trim();
    this.thought = '';
    return text ? [{ type: 'reasoning', text }] : [];
  }
}

/** How OpenCode 2 names a skill it took from Moxxy's MCP server. */
const LENT_SKILL = 'moxxy:';
const lentSkillName = (id: unknown): string | undefined => (typeof id === 'string' && id.startsWith(LENT_SKILL) ? id.slice(LENT_SKILL.length) : undefined);
const lentSkillOf = ({ tool, input }: CallState): string | undefined => (tool === 'skill' ? lentSkillName(input.id) : undefined);

/** OpenCode's tool that hands a task to a subagent (`task` in OpenCode 1, `subagent` in 2); ACP reports the task and its answer, not the subagent's own calls. */
const SUBAGENT_TOOLS: ReadonlySet<string> = new Set(['task', 'subagent']);
/** OpenCode 1.19's answer to a `task` call with `background: true`: the subagent's session, still running. */
const BACKGROUND_TASK = /^<task id="[^"]+" state="running">/;
/** OpenCode 2's answer to a `subagent` call whose subagent works on in the background (2.1.4–2.6.7). */
const BACKGROUND_TASK_V2 = /^The subagent is working in the background \(sessionID: /;
const BACKGROUND_UNSEEN = 'Started in the background. It works on there.';
/** What a call shows that the agent only asked about, once its turn is over. */
const LEFT_RUNNING = 'It goes on in the background.';
const ALLOWED_UNSEEN = `Allowed. ${LEFT_RUNNING}`;
const DECLINED_UNSEEN = 'Not allowed, so it did not run.';

function subagentStarted(callId: string, input: Record<string, unknown>): AgentStepEvent {
  const text = (key: string): string | undefined => (typeof input[key] === 'string' && input[key] ? (input[key] as string) : undefined);
  const prompt = text('prompt');
  return { type: 'subagent_started', id: callId, label: text('description') ?? 'subagent', agentType: text('subagent_type') ?? text('agent') ?? 'general', ...(prompt ? { prompt } : {}), toolsUnseen: true };
}

/** The subagent's answer inside OpenCode's `<task …><task_result>…</task_result></task>` wrapping. */
function taskResultOf(output: string): string {
  const found = /<task_result>\s*([\s\S]*?)\s*<\/task_result>/.exec(output);
  return found && found[1] !== undefined ? found[1] : output;
}

/** The agent's tool under the name Moxxy knows it by, with Moxxy's input keys. */
export function shownCall(tool: string, kind: AcpToolKind | undefined, input: Record<string, unknown>): AcpShownCall {
  const pick = (pairs: ReadonlyArray<readonly [string, string]>): Record<string, unknown> =>
    Object.fromEntries(pairs.flatMap(([from, to]) => (input[from] === undefined ? [] : [[to, input[from]]])));
  // Antigravity titles are abbreviated for display. Permissions must see the actual arguments.
  if (typeof input.CommandLine === 'string') {
    const shown = pick([['CommandLine', 'command'], ['Cwd', 'cwd'], ['Description', 'description']]);
    return { name: 'Bash', input: input.IsDaemon === true ? { ...shown, background: true } : shown };
  }
  if (kind === 'read' && typeof input.AbsolutePath === 'string') return { name: 'Read', input: { file_path: input.AbsolutePath } };
  if (typeof input.Path === 'string' && typeof input.Content === 'string' && (kind === 'edit' || tool.startsWith('File '))) {
    return { name: 'Write', input: { file_path: input.Path, content: input.Content } };
  }
  if (kind === 'edit' && typeof input.TargetFile === 'string') {
    if (typeof input.CodeContent === 'string') return { name: 'Write', input: { file_path: input.TargetFile, content: input.CodeContent } };
    return { name: 'Edit', input: { ...input, file_path: input.TargetFile } };
  }
  switch (tool) {
    // OpenCode 2 calls its shell tool `shell`.
    case 'bash':
    case 'shell':
      return { name: 'Bash', input: pick([['command', 'command'], ['description', 'description'], ['timeout', 'timeout'], ['background', 'background']]) };
    case 'read':
      return { name: 'Read', input: pick([['path', 'file_path'], ['filePath', 'file_path'], ['offset', 'offset'], ['limit', 'limit']]) };
    // OpenCode 2 names the file `path`; an ask about a change names it `filepath` and carries its diff.
    case 'write':
      return { name: 'Write', input: pick([['path', 'file_path'], ['filePath', 'file_path'], ['filepath', 'file_path'], ['content', 'content'], ['diff', 'diff']]) };
    case 'edit':
      return {
        name: 'Edit',
        input: pick([['path', 'file_path'], ['filePath', 'file_path'], ['filepath', 'file_path'], ['oldString', 'old_string'], ['newString', 'new_string'], ['replaceAll', 'replace_all'], ['diff', 'diff']]),
      };
    case 'glob':
      return { name: 'Glob', input: pick([['pattern', 'pattern'], ['path', 'path']]) };
    case 'grep':
      return { name: 'Grep', input: pick([['pattern', 'pattern'], ['path', 'path'], ['include', 'glob']]) };
    case 'webfetch':
      return { name: 'web_fetch', input: input };
    case 'websearch':
      return { name: 'web_search', input: input };
    case 'todowrite':
      return { name: 'TodoWrite', input: input };
    case 'task':
    case 'subagent':
      return { name: 'Task', input: input };
    // OpenCode 2 names the skill `id`, and one it took from an MCP server by that server too.
    case 'skill':
      return { name: 'Skill', input: typeof input.id === 'string' ? { name: lentSkillName(input.id) ?? input.id } : input };
    case 'apply_patch':
    case 'patch':
      return { name: 'apply_patch', input: input };
    default:
      return { name: kind === 'execute' ? 'Bash' : tool, input: input };
  }
}

/**
 * An OpenCode edit or new file as a diff. An edit's metadata has the unified
 * diff (its `content` has only the replaced text, without line numbers); a
 * write gives the content, and says whether the file `exists`ed before.
 */
function fileDiffOf(tool: string, input: Record<string, unknown>, rawOutput: unknown, cwd: string): FileDiffDisplay | undefined {
  const metadata = asRecord(asRecord(rawOutput).metadata);
  const file = typeof input.filePath === 'string' ? input.filePath : undefined;
  if (!file) return undefined;
  const path = diffPathIn(cwd, file);
  if (tool === 'edit' && typeof metadata.diff === 'string') {
    const hunks = parseUnifiedDiff(metadata.diff);
    return hunks.length > 0 ? fileDiffFromPatch({ path, mode: 'update', hunks }) : undefined;
  }
  if (tool === 'write' && metadata.exists === false && typeof input.content === 'string') {
    return fileDiffFromText({ path, mode: 'create', before: '', after: input.content });
  }
  return undefined;
}

function contentDiff(call: AcpToolCall, cwd: string): FileDiffDisplay | undefined {
  const part = call.content?.find((item) => item.type === 'diff');
  if (!part || part.oldText === undefined) return undefined;
  return fileDiffFromText({
    path: diffPathIn(cwd, part.path),
    mode: part.oldText === null ? 'create' : 'update',
    before: part.oldText ?? '',
    after: part.newText,
  });
}

function imageDigest(image: ToolImage): string {
  return createHash('sha256').update(image.base64).digest('hex');
}

/** The images of a finished call (an image file OpenCode read, screenshots an MCP tool returned), in order. */
function toolImages(update: AcpToolCall): ToolImage[] {
  return (update.content ?? []).flatMap((part) => {
    if (part.type !== 'content') return [];
    const block = part.content as { type: string; mimeType?: unknown; data?: unknown };
    return block.type === 'image' && typeof block.mimeType === 'string' && typeof block.data === 'string' ? [{ mediaType: block.mimeType, base64: block.data }] : [];
  });
}

function toolOutput(update: AcpToolCall): string {
  const texts = (update.content ?? []).flatMap((part) => {
    if (part.type === 'content' && part.content.type === 'text' && typeof part.content.text === 'string') return [part.content.text];
    if (part.type === 'diff') return [`${part.path}\n${part.newText}`];
    return [];
  });
  return texts.length === 0 && typeof update.rawOutput === 'string' ? update.rawOutput : texts.join('\n');
}

function textOf(content: unknown): string {
  const block = content as { type?: unknown; text?: unknown } | undefined;
  return block && block.type === 'text' && typeof block.text === 'string' ? block.text : '';
}

/** OpenCode 2 notes in the session's details that it tries a failed request again, and clears the note as the attempt starts. */
function retryActivity(update: AcpSessionUpdate): AgentStepEvent[] {
  const error = asRecord(asRecord(asRecord('_meta' in update ? update._meta : undefined)['opencode/retry']).error);
  if (typeof error.type !== 'string') return [];
  return [{ type: 'activity', phase: error.type === 'provider.transport' ? 'reconnecting' : 'retrying' }];
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function toTokenUsage(usage: AcpUsage): TokenUsage {
  return {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: (usage.outputTokens ?? 0) + (usage.thoughtTokens ?? 0),
    ...(usage.cachedReadTokens ? { cacheReadTokens: usage.cachedReadTokens } : {}),
    ...(usage.cachedWriteTokens ? { cacheCreationTokens: usage.cachedWriteTokens } : {}),
  };
}

/** The person's message as ACP content: text, images, and documents as embedded resources. */
export function toAcpPrompt(prompt: ReadonlyArray<ContentBlock>): AcpContentBlock[] {
  return prompt.flatMap((block): AcpContentBlock[] => {
    if (block.type === 'text') return block.text ? [{ type: 'text', text: block.text }] : [];
    if (block.type === 'image') return [{ type: 'image', mimeType: block.mediaType, data: block.data }];
    if (block.type === 'document') {
      const name = block.name ?? 'document';
      return [{ type: 'resource', resource: { uri: `attachment:///${encodeURIComponent(name)}`, mimeType: block.mediaType, blob: block.data } }];
    }
    return [];
  });
}

export function promptText(prompt: ReadonlyArray<ContentBlock>): string {
  return prompt.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
}
