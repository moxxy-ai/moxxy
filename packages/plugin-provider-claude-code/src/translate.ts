import type { AgentAccountLimit, AgentGoalStatus, AgentStepEvent, ContentBlock, FileDiffDisplay, TokenUsage } from '@moxxy/sdk';
import { diffPathIn, fileDiffFromPatch, fileDiffFromText, imageToolOutput, stepListOutput, type ToolImage } from '@moxxy/sdk';
import type { ClaudeContentBlock, ClaudeMessage, ClaudePermissionMode, ClaudeUsage, ClaudeUserContent } from './sdk-types.js';
import { accountLimitFrom } from './account-limit.js';
import { ClaudeSubagents } from './subagents.js';
import { ClaudeTaskList } from './task-list.js';

/** The name Moxxy's MCP server has in Claude; its tools appear as `mcp__moxxy__<name>`. */
export const MOXXY_MCP_SERVER = 'moxxy';
export const MOXXY_TOOL_PREFIX = `mcp__${MOXXY_MCP_SERVER}__`;

/**
 * Claude's messages for one turn, as Moxxy agent events. Calls to Moxxy's own
 * tools are left out: Moxxy records those when it runs them. A subagent shows
 * as a subagent, with its own calls under it.
 */
export class TurnTranslator {
  private readonly announced = new Map<string, { readonly name: string; readonly input: unknown }>();
  private readonly moxxyCalls = new Set<string>();
  /** Calls whose answer Moxxy gave the person instead (a plan on the plan card); Claude's refusal of them is not shown. */
  private readonly handedOver = new Set<string>();
  /** The plan limit Claude last reported, whose reset its own limit message leaves out. */
  private limit: AgentAccountLimit | undefined;
  /** Tool names currently streaming arguments, keyed by Anthropic content_block index. */
  private readonly streamTools = new Map<number, string>();
  /**
   * A sentence Claude sent on its own, not yet marked. Claude Code sends each block
   * of a reply as a message of its own, with no stop reason yet, so a sentence and
   * the call after it arrive apart: it is marked by what comes next.
   */
  private unmarked: string | undefined;

  /**
   * `cwd`: the project folder, which the paths of file diffs are shown relative to.
   * `tasks`: Claude's task list, which outlives a turn.
   * `subagents`: Claude's subagents, which may outlive a turn.
   */
  constructor(
    private readonly cwd = '',
    private readonly tasks = new ClaudeTaskList(),
    private readonly subagents = new ClaudeSubagents(),
  ) {}

  /** Show a call before Moxxy decides on it, unless it is already shown. */
  announce(callId: string, name: string, input: unknown, from: { readonly inSubagent?: boolean } = {}): AgentStepEvent[] {
    // A subagent's call shows under its subagent, from the subagent's message.
    if (from.inSubagent || this.announced.has(callId) || name.startsWith(MOXXY_TOOL_PREFIX)) return [];
    if (this.subagents.ownerOf(callId) !== undefined || this.subagents.isSubagent(callId)) return [];
    this.announced.set(callId, { name, input });
    // The sentence before the call goes first, as part of the work.
    const before = this.mark('tool_use');
    if (this.subagents.isSubagentTool(name)) return [...before, ...this.subagents.started(callId, input)];
    return [...before, { type: 'tool_call', callId, name, input }];
  }

  /** The turn ended: a sentence still unmarked is what Claude ended it with. */
  finish(): AgentStepEvent[] {
    return this.mark('end_turn');
  }

  private mark(stopReason: 'tool_use' | 'end_turn'): AgentStepEvent[] {
    const text = this.unmarked;
    this.unmarked = undefined;
    return text === undefined ? [] : [{ type: 'message', text, stopReason }];
  }

  /** The call is done on Moxxy's side, whatever Claude is told: it reads as gone through, not as refused. */
  handOver(callId: string, output: string): AgentStepEvent[] {
    if (this.handedOver.has(callId) || !this.announced.has(callId)) return [];
    this.handedOver.add(callId);
    return [{ type: 'tool_result', callId, ok: true, output }];
  }

  translate(message: ClaudeMessage): AgentStepEvent[] {
    switch (message.type) {
      case 'system':
        if (isInit(message)) return 'session_id' in message ? this.fromInit(message) : [];
        if (message.subtype === 'api_retry') {
          return [{ type: 'activity', phase: message.error_status === null ? 'reconnecting' : 'retrying' }];
        }
        if (message.subtype === 'task_progress' || message.subtype === 'task_notification') return this.subagents.fromTaskNote(message);
        // Claude reports every change of mode, whoever made it, so the switch follows it at once.
        return isModeChange(message) ? autoApproveEvents(message.permissionMode) : [];
      case 'stream_event':
        if (!isMainThread(message)) return [];
        // The reply's end says how it stopped: a call comes next, or the turn is over.
        if (message.event.type === 'message_delta' && message.event.delta?.stop_reason) {
          return this.mark(message.event.delta.stop_reason === 'tool_use' ? 'tool_use' : 'end_turn');
        }
        return this.fromStreamEvent(message.event);
      case 'assistant':
        if (message.error === 'rate_limit' && isMainThread(message)) return [this.limitReached()];
        return isMainThread(message) ? [...this.fromAssistant(message), ...contextUsed(message.message.usage)] : this.fromSubagent(message);
      case 'rate_limit_event':
        this.limit = accountLimitFrom(message.rate_limit_info);
        return [{ type: 'account_limit', limit: this.limit }];
      case 'user':
        return this.fromToolResults(message);
      default:
        return [];
    }
  }

  /** Claude Code's own "You've hit your limit" message: the limit is reached, whatever Claude last reported. */
  private limitReached(): AgentStepEvent {
    return { type: 'account_limit', limit: this.limit ? { ...this.limit, state: 'reached' } : { state: 'reached' } };
  }

  private fromInit(message: { session_id: string; permissionMode?: ClaudePermissionMode }): AgentStepEvent[] {
    return [{ type: 'session', sessionId: message.session_id }, ...(message.permissionMode ? autoApproveEvents(message.permissionMode) : [])];
  }

  private fromAssistant(message: { message: { content: ReadonlyArray<ClaudeContentBlock> } }): AgentStepEvent[] {
    const blocks = message.message.content;
    // Claude went on after a sentence it sent on its own: that sentence was part of the work.
    const events: AgentStepEvent[] = blocks.length > 0 ? this.mark('tool_use') : [];
    const thinking = blocks.flatMap((b) => (isThinking(b) && b.thinking ? [b.thinking] : [])).join('\n');
    if (thinking) events.push({ type: 'reasoning', text: thinking });
    const text = blocks.flatMap((b) => (isText(b) ? [b.text] : [])).join('');
    const calls = blocks.filter(isToolUse);
    if (text && calls.length > 0) events.push({ type: 'message', text, stopReason: 'tool_use' });
    else if (text) this.unmarked = text;
    for (const call of calls) {
      if (call.name.startsWith(MOXXY_TOOL_PREFIX)) this.moxxyCalls.add(call.id);
      else events.push(...this.announce(call.id, call.name, call.input));
    }
    return events;
  }

  private fromSubagent(message: { message: { content: ReadonlyArray<ClaudeContentBlock> }; parent_tool_use_id: string | null }): AgentStepEvent[] {
    if (message.parent_tool_use_id === null) return [];
    const blocks = message.message.content;
    const text = blocks.flatMap((b) => (isText(b) ? [b.text] : [])).join('');
    const calls = blocks.filter(isToolUse).filter((call) => !call.name.startsWith(MOXXY_TOOL_PREFIX));
    return this.subagents.fromMessage(message.parent_tool_use_id, text, calls);
  }

  private fromToolResults(message: { message: { content: string | ReadonlyArray<ClaudeContentBlock> }; tool_use_result?: unknown }): AgentStepEvent[] {
    const { content } = message.message;
    if (typeof content === 'string') return [];
    const results = content.filter(isToolResult);
    // The tool's own output object belongs to the message, so it is read only when the message carries one result.
    const diff = results.length === 1 ? this.fileDiffOf(message.tool_use_result) : undefined;
    const events: AgentStepEvent[] = [];
    for (const block of results) {
      const call = this.announced.get(block.tool_use_id);
      if (this.moxxyCalls.has(block.tool_use_id) || this.handedOver.has(block.tool_use_id) || !call) continue;
      const text = resultText(block.content);
      if (this.subagents.isSubagent(block.tool_use_id)) {
        events.push(...this.subagents.fromResult(block.tool_use_id, text, block.is_error === true, results.length === 1 ? message.tool_use_result : undefined));
        continue;
      }
      if (block.is_error) {
        events.push({ type: 'tool_result', callId: block.tool_use_id, ok: false, error: text });
        continue;
      }
      const steps = this.tasks.apply(call.name, call.input, results.length === 1 ? message.tool_use_result : undefined);
      const images = diff || steps ? [] : resultImages(block.content);
      const output =
        steps ? stepListOutput(text, steps)
        : diff ? { forModel: text, display: diff }
        : images.length > 0 ? imageToolOutput(text, images)
        : text;
      events.push({ type: 'tool_result', callId: block.tool_use_id, ok: true, output });
    }
    return events;
  }

  /** Translate Anthropic stream events into text/reasoning deltas and ephemeral activity signals. */
  private fromStreamEvent(event: Extract<ClaudeMessage, { type: 'stream_event' }>['event']): AgentStepEvent[] {
    if (event.type === 'message_start') {
      this.streamTools.clear();
      return [{ type: 'activity', phase: 'connecting' }];
    }
    if (event.type === 'content_block_start') {
      const block = event.content_block;
      if (!block) return [];
      if (block.type === 'thinking' || block.type === 'redacted_thinking') {
        return [{ type: 'activity', phase: 'thinking' }];
      }
      if (block.type === 'tool_use') {
        const toolName = displayStreamToolName(block.name);
        if (typeof event.index === 'number' && toolName) this.streamTools.set(event.index, toolName);
        return [{ type: 'activity', phase: 'preparing_tool', ...(toolName ? { toolName } : {}) }];
      }
      if (block.type === 'text') return [{ type: 'activity', phase: 'writing' }];
      return [];
    }
    if (event.type === 'content_block_stop') {
      if (typeof event.index === 'number') this.streamTools.delete(event.index);
      return [];
    }
    if (event.type !== 'content_block_delta' || !event.delta) return [];
    if (event.delta.type === 'text_delta') {
      return event.delta.text ? [{ type: 'text_delta', delta: event.delta.text }] : [{ type: 'activity', phase: 'writing' }];
    }
    if (event.delta.type === 'thinking_delta') {
      return event.delta.thinking
        ? [{ type: 'reasoning_delta', delta: event.delta.thinking }]
        : [{ type: 'activity', phase: 'thinking' }];
    }
    if (event.delta.type === 'input_json_delta') {
      const toolName =
        typeof event.index === 'number'
          ? this.streamTools.get(event.index)
          : this.streamTools.size === 1
            ? [...this.streamTools.values()][0]
            : undefined;
      return [{ type: 'activity', phase: 'preparing_tool', ...(toolName ? { toolName } : {}) }];
    }
    return [];
  }

  /** The diff of what Edit or Write reports: its patch, or for a new file its content. */
  private fileDiffOf(result: unknown): FileDiffDisplay | undefined {
    if (typeof result !== 'object' || result === null) return undefined;
    const report = result as { filePath?: unknown; structuredPatch?: unknown; type?: unknown; content?: unknown };
    if (typeof report.filePath !== 'string' || !Array.isArray(report.structuredPatch)) return undefined;
    const path = diffPathIn(this.cwd, report.filePath);
    const mode = report.type === 'create' ? 'create' : 'update';
    const hunks = report.structuredPatch.filter(isPatchHunk);
    if (hunks.length > 0) return fileDiffFromPatch({ path, mode, hunks });
    if (mode === 'create' && typeof report.content === 'string') return fileDiffFromText({ path, mode, before: '', after: report.content });
    return undefined;
  }
}

/** Claude's permission mode as the conversation's auto-approve; `undefined` when the mode says nothing about it. */
export function autoApproveFor(mode: ClaudePermissionMode): boolean | undefined {
  switch (mode) {
    case 'bypassPermissions':
      return true;
    case 'default':
    case 'acceptEdits':
    case 'dontAsk':
      return false;
    default:
      return undefined;
  }
}

/** What `/goal` without arguments answers, as the state of the goal. */
export function goalStatusFrom(text: string): AgentGoalStatus | undefined {
  if (/^Goal active\b/.test(text)) return 'active';
  if (/^No goal set\b/.test(text)) return 'complete';
  return undefined;
}

/** The prompt of one call of the main agent is how full its context is; a turn's result adds every call up. */
function contextUsed(usage: ClaudeUsage | undefined): AgentStepEvent[] {
  if (!usage) return [];
  const tokens = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
  return tokens > 0 ? [{ type: 'context_used', tokens }] : [];
}

export function toTokenUsage(usage: ClaudeUsage): TokenUsage {
  return {
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
    ...(usage.cache_read_input_tokens ? { cacheReadTokens: usage.cache_read_input_tokens } : {}),
    ...(usage.cache_creation_input_tokens ? { cacheCreationTokens: usage.cache_creation_input_tokens } : {}),
  };
}

/** The person's message as Messages API blocks; `prefix` goes in front of the first text (`/goal `). */
export function toClaudeContent(prompt: ReadonlyArray<ContentBlock>, prefix = ''): ClaudeUserContent {
  let pending = prefix;
  const blocks: Exclude<ClaudeUserContent, string>[number][] = [];
  for (const block of prompt) {
    if (block.type === 'text') {
      blocks.push({ type: 'text', text: `${pending}${block.text}` });
      pending = '';
    } else if (block.type === 'image' || block.type === 'document') {
      blocks.push({ type: block.type, source: { type: 'base64', media_type: block.mediaType, data: block.data } });
    }
  }
  if (pending) blocks.unshift({ type: 'text', text: pending.trimEnd() });
  return blocks;
}

function displayStreamToolName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  return name.startsWith(MOXXY_TOOL_PREFIX) ? name.slice(MOXXY_TOOL_PREFIX.length) || undefined : name;
}

function isPatchHunk(x: unknown): x is { oldStart: number; newStart: number; lines: string[] } {
  if (typeof x !== 'object' || x === null) return false;
  const hunk = x as { oldStart?: unknown; newStart?: unknown; lines?: unknown };
  return (
    typeof hunk.oldStart === 'number' &&
    typeof hunk.newStart === 'number' &&
    Array.isArray(hunk.lines) &&
    hunk.lines.every((line) => typeof line === 'string')
  );
}

/** The images of a result (a screenshot, an image file Claude read), in order. */
function resultImages(content: string | ReadonlyArray<{ type: string }> | undefined): ToolImage[] {
  if (typeof content === 'string' || !content) return [];
  return content.flatMap((part) => {
    if (part.type !== 'image') return [];
    const source = (part as { source?: { type?: unknown; media_type?: unknown; data?: unknown } }).source;
    if (source && source.type === 'base64' && typeof source.media_type === 'string' && typeof source.data === 'string') {
      return [{ mediaType: source.media_type, base64: source.data }];
    }
    return [];
  });
}

function resultText(content: string | ReadonlyArray<{ type: string; text?: string }> | undefined): string {
  if (typeof content === 'string') return content;
  if (!content) return '';
  return content.flatMap((part) => (part.type === 'text' && part.text ? [part.text] : [])).join('\n');
}

function isInit(message: { subtype?: string }): message is { subtype: 'init'; session_id: string; permissionMode?: ClaudePermissionMode } {
  return message.subtype === 'init';
}

/** A status message that names the mode Claude now runs in. */
export function isModeChange(message: ClaudeMessage): message is ClaudeMessage & { readonly subtype: 'status'; readonly permissionMode: ClaudePermissionMode } {
  return message.type === 'system' && message.subtype === 'status' && typeof (message as { permissionMode?: unknown }).permissionMode === 'string';
}

function autoApproveEvents(mode: ClaudePermissionMode): AgentStepEvent[] {
  const enabled = autoApproveFor(mode);
  return enabled === undefined ? [] : [{ type: 'auto_approve', enabled }];
}

function isMainThread(message: { parent_tool_use_id?: string | null }): boolean {
  return message.parent_tool_use_id === null || message.parent_tool_use_id === undefined;
}

function isText(block: ClaudeContentBlock): block is { type: 'text'; text: string } {
  return block.type === 'text';
}

function isThinking(block: ClaudeContentBlock): block is { type: 'thinking'; thinking: string } {
  return block.type === 'thinking';
}

function isToolUse(block: ClaudeContentBlock): block is { type: 'tool_use'; id: string; name: string; input: unknown } {
  return block.type === 'tool_use';
}

function isToolResult(block: ClaudeContentBlock): block is {
  type: 'tool_result';
  tool_use_id: string;
  content?: string | ReadonlyArray<{ type: string; text?: string }>;
  is_error?: boolean;
} {
  return block.type === 'tool_result';
}
