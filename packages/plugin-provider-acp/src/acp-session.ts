import { isContextWindowSize, waitFor, type AgentApprovalDecision, type AgentBackgroundWork, type AgentStepEvent, type AgentStepRequest, type AgentToolCall, type AgentToolOutcome, type McpEntrySource, type Skill, type ToolDef } from '@moxxy/sdk';
import {
  AGENT_RULES_NOTE,
  ConversationHandover,
  Inbox,
  JsonRpcError,
  LentWorkingPictures,
  SessionUnclearError,
  type JsonRpcLineClient,
  agentModeFor,
  idleToolsHandler,
  moxxyToolsHandler,
  sameToolNames,
  skillsForAgent,
  skillsLeftToAgent,
  startMoxxyMcpServer,
  untilStopped,
  type AgentMode,
  type LiveSession,
  type MoxxyMcpServer,
  type MoxxyToolsOptions,
  withoutOwnMcpServers,
  loadMcpSourceChoices,
  mcpServerKey,
  routeMcpServers,
  toolServerKey,
  type AgentMcpServer,
} from '@moxxy/agent-connection-kit';
import { withHiddenMcpServers } from './opencode-mcp-sources.js';
import type { AcpAgentSpec } from './agents.js';
import { OPENCODE_CONFIG_CONTENT_ENV } from './constants.js';
import {
  type AcpConfigOption,
  type AcpContentBlock,
  type AcpPermissionOutcome,
  type AcpPermissionRequest,
  type AcpPromptResponse,
  type AcpSessionResponse,
  type AcpSessionUpdate,
} from './protocol.js';
import { AcpTurnTranslator, toAcpPrompt, toTokenUsage, type AcpShownCall } from './translate.js';
import type { ReadAgentSkillNames } from './opencode-skills.js';
import {
  abortOpenCodeSession,
  answerOpenCodeAsk,
  lookUpOpenCodeSession,
  pendingOpenCodeAsks,
  readOpenCodeAgentRules,
  watchOpenCodeEvents,
  type OpenCodeApi,
  type OpenCodeEvent,
  type OpenCodeEventWatch,
} from './opencode-api.js';
import { LeftCommands } from './left-commands.js';
import { OpenCodeHelpers, type AgentWork, type FinishedWork, type HelperAsk, type HelperNews } from './opencode-helpers.js';
import { OpenCode2Work } from './opencode2-work.js';
import { askingConfig, asksOutsideProject, runsWithoutAsking, type AgentRules, type ReadAgentMcpServers, type ReadAgentRules } from './rules.js';
import { startAcpAgent, type AcpConnection, type StartAcpAgent, type StartedAcpAgent } from './start-agent.js';

export interface AcpSessionSettings {
  readonly agent: AcpAgentSpec;
  readonly start: StartAcpAgent;
  readonly cwd: string;
  /** The conversation's agent session from an earlier process, to load. */
  readonly resume?: string;
  /** The person gave that session up: a new one takes its place. */
  readonly startOver?: boolean;
  /** How the person's agent runs; without it Moxxy leaves the agent's own rules and the conversation's auto-approve alone. */
  readonly readRules?: ReadAgentRules;
  /** The agent's own MCP servers: Moxxy's server of the same name is left to the agent's. */
  readonly readMcpServers?: ReadAgentMcpServers;
  /** The names of the agent's own skills, for what it reads before it announces them itself. */
  readonly readSkillNames?: ReadAgentSkillNames;
  /** Every Moxxy tool of the conversation: the agent reads the list as the session opens, and again on a notice. */
  readonly tools?: ReadonlyArray<ToolDef>;
  /** The conversation's Moxxy skills: the agent reads those meant for it through one more Moxxy tool. */
  readonly skills?: ReadonlyArray<Skill>;
  /** The agent started a turn by itself while no Moxxy turn runs (a background subagent finished); `name` says why, `workId` which work. */
  readonly onAgentTurn?: (name: string, workId?: string) => void;
  /** What the agent's background work did, for the conversation to record at once: its list, a subagent's steps and end. */
  readonly onActivity?: (events: ReadonlyArray<AgentStepEvent>) => void;
}

/** Where the agent opens a session, and with which MCP servers beside its own. */
interface SessionPlace {
  readonly cwd: string;
  readonly mcpServers: ReadonlyArray<object>;
}

type NoteItem = { readonly kind: 'note'; readonly params: unknown; readonly at: number };

type RequestItem = {
  readonly kind: 'request';
  readonly method: string;
  readonly params: unknown;
  readonly resolve: (result: unknown) => void;
  readonly reject: (error: Error) => void;
};

/** What a subagent of OpenCode 1 asks, which only its HTTP API says and takes the answer to. */
type HelperAskItem = {
  readonly kind: 'helper-ask';
  readonly ask: HelperAsk;
  /** Whether OpenCode still waits: one refusal ends everything else that subagent asked. */
  readonly waits: () => Promise<boolean>;
  readonly answer: (decision: { readonly allow: boolean; readonly reason?: string }) => Promise<void>;
};

type Item =
  /** An ACP update, `at` the place it came at. */
  | NoteItem
  | RequestItem
  | HelperAskItem
  | { readonly kind: 'moxxy-tool'; readonly call: AgentToolCall; readonly resolve: (outcome: AgentToolOutcome) => void }
  | { readonly kind: 'done'; readonly result: AcpPromptResponse }
  | { readonly kind: 'failed'; readonly error: unknown }
  | { readonly kind: 'stop' }
  /** What OpenCode says beside ACP for the turn: steps of a subagent it waits for, a reached account limit. */
  | { readonly kind: 'api'; readonly events: ReadonlyArray<AgentStepEvent> }
  /** The conversation's session went idle and the agent has been quiet since: a turn it started by itself is over. */
  | { readonly kind: 'idle' }
  | { readonly kind: 'ended' };

const MAX_STDERR = 2048;
const MAX_DECLINE_FOLLOW_UPS = 3;
const STOPPED: AgentApprovalDecision = { allow: false, reason: 'The person stopped the turn.' };
const CANCELLED: AcpPermissionOutcome = { outcome: { outcome: 'cancelled' } };
const PLAN_MODE = 'plan';
const BUILD_MODE = 'build';
/** The subagents every OpenCode brings; asking before everything covers them too. */
const OWN_HELPERS = ['general', 'explore'] as const;
const SIGN_IN_EXPIRED = /token refresh failed|\b401\b|unauthori[sz]ed/i;
/** ACP's own error for an agent nobody is signed in to. */
const SIGN_IN_REQUIRED = -32000;
const PERMISSION_ASK = 'session/request_permission';
/** What opens the turn that answers a subagent which asked after the agent's turn: the person's answer, or Moxxy's for them. */
const ASKED_AFTER_TURN = { person: 'A background task needs your permission', moxxy: 'A background task goes on' } as const;
/** How long the first turn waits for the agent's list of commands; OpenCode sends it as the session opens. */
const COMMANDS_WAIT_MS = 2_000;
/** How long the agent stays quiet on ACP after OpenCode says its session is idle before a turn it started by itself counts as over (ACP lags its HTTP API). */
const SETTLE_MS = 300;
/** The same for an agent that closes each step with its usage: the calls of that step come right after it (0.13 s at most from agy 1.6.6). */
const STEP_SETTLE_MS = 1_000;
/** How long such an agent may say nothing within its own turn; what it says later opens another. */
const SILENT_MS = 180_000;
/** Steps kept per subagent whose start the conversation has not seen yet. */
const MAX_HELD_STEPS = 64;
/** ACP updates that show the agent at work: one outside any turn means it started one by itself. */
const WORK_UPDATES = new Set(['agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'plan']);
/** What closes a step of an agent that says how its commands end. */
const STEP_END = 'usage_update';

function kindOf(params: unknown): string | undefined {
  const { update } = (params ?? {}) as { update?: { sessionUpdate?: unknown } };
  return typeof update?.sessionUpdate === 'string' ? update.sessionUpdate : undefined;
}

function atWork(params: unknown): boolean {
  return WORK_UPDATES.has(kindOf(params) ?? '');
}

/** Moxxy tools the agent lacks, lent over MCP for this turn. */
export function toolsLentTo(agent: AcpAgentSpec, tools: ReadonlyArray<ToolDef>): ToolDef[] {
  return tools.filter((tool) => !agent.ownTools.has(tool.name) && !tool.name.startsWith('memory_'));
}

/**
 * One running ACP agent with one session for one Moxxy conversation. Every
 * message the person sends is the next prompt of the same session, so the
 * agent keeps its context between turns. The agent's notifications, its
 * permission asks and Moxxy tool calls over MCP are queued together and
 * handled in order, so the log shows a call before the decision about it.
 */
export class AcpAgentSession implements LiveSession {
  private readonly inbox = new Inbox<Item>();
  /** Working screenshots Moxxy's tools lent OpenCode, which its `execute` reports again. */
  private readonly lentPictures = new LentWorkingPictures();
  private client: JsonRpcLineClient;
  private connection: AcpConnection;
  /** Another agent takes over: what the replaced one still says or asks ends with it, and what the new one replays is history. */
  private loading = false;
  private alive = true;
  private closed = false;
  private inTurn = false;
  private sessionId = '';
  private options: ReadonlyArray<AcpConfigOption> = [];
  /** The agent mode the person's setup starts in, restored after plan mode. */
  private ownMode = BUILD_MODE;
  /** Why the person declined, for the next message when the turn ended first. */
  private pendingNotes: string[] = [];
  /** The Moxxy tools the agent is shown: every one of the conversation, the same in every mode. */
  private listed: ToolDef[];
  /** The Moxxy skills the agent is offered. */
  private offered: Skill[];
  /** The skills the agent has itself and Moxxy too: not listed, read out when it asks for one through Moxxy. */
  private leftToAgent: Skill[] = [];
  /** Names of the agent's own commands and skills, as it last announced them; before that, of the skills in the folders it reads. */
  private ownCommands: ReadonlyArray<string>;
  private commandsHeard = false;
  private commandsAwaited = false;
  private readonly commandWakers = new Set<() => void>();
  /** What the agent does not have of the conversation, for the next prompt it takes. */
  private readonly handover: ConversationHandover;
  /** What the agent has once it takes the prompt it was just sent. */
  private onTaken: (() => void) | undefined;
  private stderr = '';
  /** No turn has shown the conversation yet how the agent runs. */
  private fresh = true;
  /**
   * This agent was started to ask before what its own rules allow: by those
   * rules turned into asks, or before everything when it could not say them.
   */
  private asking: 'by its rules' | 'before everything' | undefined;
  /** Whether Moxxy answers the agent's asks for the person in this turn. */
  private autoApprove = false;
  /** Auto-approve is on because Moxxy turned it on, not because the person chose it. */
  private adopted = false;
  /** A replacement agent could not load the session: the next turn starts the agent again. */
  private broken = false;
  /** OpenCode's events, read while its HTTP API is up or its plugin tells them. */
  private watch: OpenCodeEventWatch | undefined;
  /** The subagents OpenCode 1 runs, read from its events. */
  private readonly helpers = new OpenCodeHelpers(() => this.sessionId);
  /** The commands the agent left running, for one that says how they end. */
  private readonly left: LeftCommands | undefined;
  /** What the agent runs in the background: `left`, `helpers`, or what the plugin in OpenCode 2 tells of. */
  private work: AgentWork = this.helpers;
  /** The calls that started a subagent in the background; `work` follows each its events name. */
  private readonly startedInBackground = new Set<string>();
  /** Subagents whose start the conversation has seen; the steps of others wait for it. */
  private readonly shownHelpers = new Set<string>();
  private readonly heldSteps = new Map<string, AgentStepEvent[]>();
  /** The background work last reported, to report it again only when it changes. */
  private shownWork: ReadonlyArray<AgentBackgroundWork> = [];
  /** OpenCode started a turn by itself and the conversation was asked for one to show it. */
  private agentTurnPending = false;
  /** How many updates came so far: the place of the last one. */
  private heard = 0;
  /** Work whose result the agent has and did not go on with yet, each with the place of the update that said so. It may do that only after the turn. */
  private handedIn: ReadonlyArray<{ readonly work: FinishedWork; readonly at: number }> = [];
  /** A turn reads the one OpenCode started by itself. */
  private readingOwnTurn = false;
  /** OpenCode's session works now, as its events last said. */
  private agentBusy = false;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  /** This turn showed the account limit reached. */
  private limitShown = false;
  /** The person stopped the last turn: what its subagents still ask is refused. */
  private stopped = false;

  /** Start the agent for a conversation. `signal` ends the start, and the agent it began, however far it got. */
  static async start(settings: AcpSessionSettings, signal?: AbortSignal): Promise<AcpAgentSession> {
    // How the agent runs is read while it starts: its first turn needs it.
    const ownRules = rulesOf(settings, [BUILD_MODE]);
    // The agent's own servers and the person's picks are read before it starts: a server moved to Moxxy's copy is off from its start.
    const [own, ownSkills] = await Promise.all([ownMcpServersOf(settings), settings.readSkillNames?.({ cwd: settings.cwd })]);
    const hidden = routeMcpServers(own, toolsLentTo(settings.agent, settings.tools ?? []), await loadMcpSourceChoices()).hidden;
    const inline = withHiddenMcpServers(process.env[OPENCODE_CONFIG_CONTENT_ENV], hidden);
    const env = hidden.length > 0 && inline ? { [OPENCODE_CONFIG_CONTENT_ENV]: inline } : undefined;
    const mcp = await startMoxxyMcpServer({ name: settings.agent.mcpServerName });
    let session: AcpAgentSession | undefined;
    const end = () => void session?.close();
    signal?.addEventListener('abort', end, { once: true });
    try {
      const started = await startAcpAgent(settings.start, { cwd: settings.cwd, ...(env ? { env } : {}) }, signal);
      session = new AcpAgentSession(settings, mcp, started, ownRules, own, hidden, ownSkills);
      signal?.throwIfAborted();
      await session.open(settings.startOver ? undefined : settings.resume);
      return session;
    } catch (err) {
      if (session) await session.close();
      else await mcp.close();
      throw err;
    } finally {
      signal?.removeEventListener('abort', end);
    }
  }

  private constructor(
    readonly settings: AcpSessionSettings,
    private readonly mcp: MoxxyMcpServer,
    started: StartedAcpAgent,
    /** The rules of the agent's own agents, as far as they were read. */
    private ownRules: Promise<AgentRules>,
    /** The agent's own MCP servers that are on, as read before it started. */
    private readonly ownMcpServers: ReadonlyArray<AgentMcpServer> = [],
    /** Those of them that are off in this agent, as the person moved them to Moxxy's copy. */
    private readonly hiddenMcpServers: ReadonlyArray<string> = [],
    /** The agent's own skills by their folders, until it announces them. */
    ownSkills: ReadonlyArray<string> = [],
  ) {
    this.connection = started.connection;
    this.client = started.client;
    this.handover = new ConversationHandover(settings.agent.label);
    if (settings.agent.saysHowCommandsEnd) this.left = this.work = new LeftCommands();
    this.ownCommands = ownSkills;
    this.listed = toolsLentTo(settings.agent, settings.tools ?? []);
    this.offered = this.skillsFor(settings.skills);
    this.mcp.setHandler(idleToolsHandler(this.listed, this.offered, this.lentAs));
    this.listen(started);
  }

  /** Queue the notifications and asks of a running agent for the turn. */
  private listen({ connection, client }: StartedAcpAgent): void {
    connection.stderr?.on('data', (data: Buffer | string) => {
      this.stderr = (this.stderr + String(data)).slice(-MAX_STDERR);
    });
    // Only the agent in use ending ends the conversation's agent; a replaced one is expected to.
    const ended = () => {
      if (connection === this.connection) this.ended();
    };
    connection.readable.once('end', ended);
    connection.readable.once('close', ended);
    // Outside a turn nothing is shown: that drops the history `session/load` replays.
    // The agent at work outside one started a turn by itself, which the conversation is asked to show.
    client.onNotification((method, params) => {
      if (method !== 'session/update') return;
      const commands = announcedCommands(params);
      if (commands) {
        this.ownCommands = commands;
        this.commandsHeard = true;
        this.commandWakers.forEach((wake) => wake());
        return;
      }
      if (!this.loading) this.take(params);
    });
    client.onRequest((method, params) => {
      if (this.loading) return refusal(method);
      if (!this.inTurn && !this.agentTurnPending) {
        if (method !== PERMISSION_ASK || !this.asksAfterTurn()) return refusal(method);
        this.askForAnswerTurn();
      }
      if (this.left && this.inOwnTurn) this.goesOn();
      return new Promise((resolve, reject) => this.inbox.push({ kind: 'request', method, params, resolve, reject }));
    });
  }

  /** An update of the agent, for the turn that reads it. `at`: its place, for one that came before. */
  private take(params: unknown, at = (this.heard += 1)): void {
    if (this.tookLeftCommand(params, at)) return;
    if (!this.inTurn && !this.agentTurnPending && this.startsOwnTurn(params)) {
      // What the person stopped was the turn before.
      if (this.left) this.stopped = false;
      this.askForResultTurn(this.handedInBefore(at));
    }
    if (!this.inTurn && !this.agentTurnPending) return;
    this.inbox.push({ kind: 'note', params, at });
    if (!this.left) {
      if (this.settleTimer) this.settleSoon();
    } else if (this.inOwnTurn) {
      if (kindOf(params) === STEP_END) this.closesStep();
      else if (atWork(params)) this.goesOn();
    }
  }

  /** The first work the agent had the result of before the update `at`. What the agent begins there is about it; what it begins later is not. */
  private handedInBefore(at: number): FinishedWork | undefined {
    const first = this.handedIn.find((one) => one.at < at);
    this.handedIn = this.handedIn.filter((one) => one.at > at);
    return first?.work;
  }

  /** The turn the agent started by itself is asked for or read, not one the person opened. */
  private get inOwnTurn(): boolean {
    return this.agentTurnPending || this.readingOwnTurn;
  }

  private goesOn(): void {
    // Stopped, the agent closes no step any more.
    if (this.stopped) return this.closesStep();
    this.agentBusy = true;
    this.settleSoon(SILENT_MS);
  }

  /** The agent closed a step: its turn is over unless calls follow. */
  private closesStep(): void {
    this.agentBusy = false;
    this.settleSoon();
  }

  /** What the agent says of a command it left running: recorded at once, and no part of any turn. */
  private tookLeftCommand(params: unknown, at: number): boolean {
    const { sessionId, update } = (params ?? {}) as { sessionId?: unknown; update?: AcpSessionUpdate };
    const news = update && sessionId === this.sessionId ? this.left?.take(update) : undefined;
    if (!news) return false;
    this.report(news.steps);
    this.reportWork();
    if (news.finished) this.handedIn = [...this.handedIn, { work: news.finished, at }];
    return true;
  }

  /**
   * The commands the agent goes on without: they run in the background from now
   * on. `ended`: its turn is over, so those of its helpers do too.
   */
  private *leaveCommands(translator: AcpTurnTranslator, { ended = false } = {}): Generator<AgentStepEvent> {
    // Read after the agent ended, its words leave nothing running.
    if (!this.left || !this.alive) return;
    const until = Date.now();
    for (const { callId, command, cwd, since, event } of translator.leaveCommands({ own: !ended })) {
      const helper = callId.lastIndexOf(':');
      this.left.leave(callId, { session: helper === -1 ? this.sessionId : callId.slice(0, helper), command, folder: cwd ?? this.settings.cwd, since, until });
      yield event;
    }
    this.reportWork();
  }

  /**
   * Whether an ask that comes with no turn running waits for one: a subagent
   * works on after the turn (every one of OpenCode 2 does), and what it may do
   * is the person's to decide then too. After Stop it is refused.
   */
  private asksAfterTurn(): boolean {
    return this.alive && !this.stopped && this.settings.onAgentTurn !== undefined;
  }

  private askForAnswerTurn(): void {
    this.askForTurn(ASKED_AFTER_TURN[this.autoApprove && !this.adopted ? 'moxxy' : 'person']);
  }

  get isAlive(): boolean {
    return this.alive && !this.broken;
  }

  /**
   * The agent lists its commands just after its session opens, maybe after the
   * turn began: the first turn waits for that list, an agent that never sends
   * one only briefly.
   */
  private async hearCommands(signal: AbortSignal): Promise<void> {
    if (this.commandsHeard || this.commandsAwaited) return;
    this.commandsAwaited = true;
    await waitFor(() => this.commandsHeard || undefined, {
      wakeOn: [
        (wake) => {
          this.commandWakers.add(wake);
          return () => this.commandWakers.delete(wake);
        },
      ],
      timeoutMs: COMMANDS_WAIT_MS,
      signal,
    });
  }

  /** How this agent is shown Moxxy's tools and skills. */
  private get lentAs(): Pick<MoxxyToolsOptions, 'catalog' | 'executeNamespace'> {
    const { catalog = false, toolsThroughExecute, mcpServerName } = this.settings.agent;
    return { catalog, ...(toolsThroughExecute ? { executeNamespace: mcpServerName } : {}) };
  }

  /** The person's skill named like one of the agent's own commands or skills is left to the agent's. */
  private skillsFor(skills: ReadonlyArray<Skill> | undefined): Skill[] {
    return skillsForAgent(skills ?? [], this.listed.map((tool) => tool.name), this.ownCommands, this.settings.agent.skillFolders);
  }

  /** Whether this agent was started where the turn runs (a running session cannot move). */
  fits(settings: Pick<AcpSessionSettings, 'cwd' | 'agent'>): boolean {
    return settings.cwd === this.settings.cwd && settings.agent.providerId === this.settings.agent.providerId;
  }

  async *turn(req: AgentStepRequest): AsyncGenerator<AgentStepEvent> {
    // A turn opened to show the one OpenCode started by itself: OpenCode is sent nothing.
    if (req.continuesAgentTurn) {
      if (this.agentTurnPending) yield* this.ownTurn(req);
      return;
    }
    const mode = agentModeFor(req.mode);
    this.inTurn = true;
    // A turn OpenCode started by itself and not shown yet is read by this one: OpenCode answers this prompt after it.
    this.agentTurnPending = false;
    this.handedIn = [];
    this.clearSettle();
    if (this.left) this.agentBusy = false;
    this.limitShown = false;
    const unlisten = this.onStop(req.signal);
    const all = this.lent(toolsLentTo(this.settings.agent, req.allTools ?? req.tools));
    if (!sameToolNames(all, this.listed)) this.listed = all;
    try {
      yield { type: 'session', sessionId: this.sessionId };
      this.takeAutoApprove(req);
      // A new conversation shows how the person's agent really runs (one
      // state); a conversation going on, or one that recorded a switch, keeps
      // the auto-approve the person chose. In goal mode Moxxy answers for the person because of the goal,
      // not because they chose auto-approve, so that waits.
      if (this.fresh && mode !== 'goal') {
        this.fresh = false;
        const rules = (await this.rules(this.ownMode)).get(this.ownMode);
        const ownAuto = rules !== undefined && runsWithoutAsking(rules);
        if (this.settings.resume) {
          // Told nothing of who turned it on, while the agent's own rules would have, it asks as if the person did not.
          if (ownAuto && this.autoApprove && req.autoApproveFromAgent === undefined) this.adopted = true;
        } else if (ownAuto && !this.autoApprove && !req.autoApproveRecorded) {
          this.autoApprove = true;
          this.adopted = true;
          yield { type: 'auto_approve', enabled: true };
        }
      }
      const announced = this.sessionId;
      await (this.autoApprove || mode === 'goal' ? this.runAsSetUp(req.signal) : this.askFromNowOn(req.signal));
      // Started again, the agent may have lost the session and opened another.
      if (this.sessionId !== announced) yield { type: 'session', sessionId: this.sessionId };
      // OpenCode reads the Moxxy tools when the session opens and keeps that
      // list: when the conversation gained or lost a tool or a skill, it reads them again first.
      await this.hearCommands(req.signal);
      this.offered = this.skillsFor(req.skills);
      this.leftToAgent = skillsLeftToAgent(req.skills ?? [], this.listed.map((tool) => tool.name), this.offered);
      this.mcp.setHandler(
        moxxyToolsHandler(
          this.listed,
          { runTool: (call) => new Promise((resolve) => this.inbox.push({ kind: 'moxxy-tool', call, resolve })) },
          this.offered,
          { ...this.lentAs, lentPictures: this.lentPictures, leftToAgent: this.leftToAgent },
        ),
      );
      await this.mcp.announceTools({ signal: req.signal });
      await this.configure(req, mode);
      const missing = yield* this.handover.forTurn(req);
      const rules = this.handover.inNewSession && this.settings.agent.rulesWithFirstMessage ? AGENT_RULES_NOTE : undefined;
      const reasons = [...this.pendingNotes];
      const notes = [rules, missing, ...reasons].filter((text) => text !== undefined);
      // Until the agent takes the message, all of it goes with the next one again.
      this.onTaken = () => {
        this.handover.takenBy(req.turnId);
        this.pendingNotes = this.pendingNotes.slice(reasons.length);
      };
      let input: AcpContentBlock[] = [...notes.map((text): AcpContentBlock => ({ type: 'text', text })), ...toAcpPrompt(req.prompt)];
      // The agent's answer to an ask carries no reason, and it ends its turn on
      // a refusal: the person's reason is its next message, in the same turn.
      // An agent that keeps asking for what was refused gets the reason with
      // the person's next message instead.
      for (let followUps = 0; ; followUps += 1) {
        if (req.signal.aborted) return;
        const declines: string[] = [];
        let finished = false;
        try {
          finished = yield* this.prompt(input, req, declines);
        } finally {
          this.pendingNotes.push(...declines);
        }
        if (!finished || declines.length === 0 || followUps === MAX_DECLINE_FOLLOW_UPS) return;
        this.onTaken = () => {
          this.pendingNotes = this.pendingNotes.slice(declines.length);
        };
        input = declines.map((text): AcpContentBlock => ({ type: 'text', text }));
      }
    } catch (err) {
      // Started again to ask, the agent could not open the session: what becomes of it is decided where the turn began.
      if (err instanceof SessionUnclearError) throw err;
      if (!req.signal.aborted) yield { type: 'error', message: this.alive ? this.failureMessage(err) : this.endedMessage(), retryable: false };
    } finally {
      unlisten();
      this.onTaken = undefined;
      this.mcp.setHandler(idleToolsHandler(this.listed, this.offered, this.lentAs));
      this.inTurn = false;
      this.dismissQueued();
    }
  }

  /** Once the agent works on the prompt, or ended its turn by itself, it has what went with it. */
  private noteTaken(): void {
    this.onTaken?.();
    this.onTaken = undefined;
  }

  /** Stop of a turn, passed on to the agent. Returns the unsubscribe. */
  private onStop(signal: AbortSignal): () => void {
    this.stopped = false;
    const stop = () => {
      this.stopped = true;
      this.inbox.push({ kind: 'stop' });
      this.client.notify('session/cancel', { sessionId: this.sessionId });
      if (this.left && this.readingOwnTurn) this.closesStep();
    };
    signal.addEventListener('abort', stop, { once: true });
    return () => signal.removeEventListener('abort', stop);
  }

  /**
   * The conversation's auto-approve, for this turn. Turned on by OpenCode's own
   * rules, not the person, it leaves the person what those rules ask about.
   * Once the person turned it off, auto-approve on again is their choice.
   */
  private takeAutoApprove(req: AgentStepRequest): void {
    this.autoApprove = req.autoApprove;
    if (req.autoApproveFromAgent !== undefined) this.adopted = req.autoApprove && req.autoApproveFromAgent;
    else if (!req.autoApprove) this.adopted = false;
  }

  /** Stop one piece of the background work (`AgentBackgroundWork.id`); `false` when the agent runs no such work, or it cannot be stopped. */
  async stopWork(workId: string): Promise<boolean> {
    const { api, feed, commands } = this.connection;
    const command = this.left?.find(workId);
    const target = this.work.stop(workId);
    if (target === undefined) return false;
    const stopped =
      command ? (await commands?.stop(command, this.left?.all() ?? [])) === true
      : feed ? await feed.stop(target)
      : api !== undefined && (await abortOpenCodeSession(api, this.settings.cwd, target));
    if (!stopped) this.work.unstop(workId);
    return stopped;
  }

  /** What a running background command printed last; `null` when the agent runs no such command, or it cannot be told. */
  async readOutput(workId: string): Promise<string | null> {
    const { feed, commands } = this.connection;
    const command = this.left?.find(workId);
    if (command) return (await commands?.output(command, this.left?.all() ?? [])) ?? null;
    return feed && this.work.runs(workId) ? feed.output(workId) : null;
  }

  /** What the agent still does with no Moxxy turn running, as far as it says. */
  inUse(): string | undefined {
    if (!this.alive) return undefined;
    if (this.agentTurnPending || this.agentBusy) return 'its agent is in a turn';
    if (this.work.busy()) return 'its agent works in the background';
    const unseen = [...this.startedInBackground].some((callId) => !this.work.knows(callId));
    return unseen || this.settings.agent.hidesBackgroundWork ? 'its agent may still work in the background' : undefined;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.alive = false;
    this.unwatch();
    this.client.close();
    this.connection.close();
    this.dismissQueued();
    // A turn still reading ends too: nothing comes any more.
    this.inbox.push({ kind: 'ended' });
    await this.mcp.close();
  }

  /** The Moxxy tools to lend: none of a server the agent has itself, unless it is off in this agent. */
  private lent(tools: ReadonlyArray<ToolDef>): ToolDef[] {
    return withoutOwnMcpServers(tools, routeMcpServers(this.ownMcpServers, tools, this.hiddenMcpServers).native);
  }

  /** The agent's own MCP servers that are on, as read before it started, for the MCP settings. */
  ownMcp(): ReadonlyArray<AgentMcpServer> {
    return this.ownMcpServers;
  }

  /** The copy of the server `name` this chat uses, if it has one. */
  mcpSourceFor(name: string): McpEntrySource | undefined {
    const key = mcpServerKey(name);
    if (this.listed.some((tool) => toolServerKey(tool.name) === key)) return 'moxxy';
    if (this.ownMcpServers.some((server) => mcpServerKey(server.name) === key)) return 'agent';
    return undefined;
  }

  /** The rules of the agent's own agents; those of the `agents` named are read now when they are not known yet. */
  private async rules(...agents: ReadonlyArray<string>): Promise<AgentRules> {
    const known = await this.ownRules;
    const missing = agents.filter((agent) => !known.has(agent));
    if (missing.length === 0) return known;
    this.ownRules = rulesOf(this.settings, missing).then((read) => new Map([...known, ...read]));
    return this.ownRules;
  }

  /**
   * With auto-approve off the agent asks before what its own rules allow, in
   * plan mode too, and so does each of its subagents. When it cannot say its
   * rules it asks before everything: auto-approve off never means that it runs
   * unasked. Once started so it stays, and Moxxy answers its asks while
   * auto-approve is on.
   */
  private async askFromNowOn(signal: AbortSignal): Promise<void> {
    if (this.asking || !this.settings.readRules) return;
    const own = (await this.rules(this.ownMode)).get(this.ownMode);
    if (own && !runsWithoutAsking(own)) return;
    const { api } = this.connection;
    // OpenCode 2 already listed every agent; OpenCode 1 does on its HTTP API.
    const [read, listed] = await Promise.all([this.rules(this.ownMode, PLAN_MODE), api ? readOpenCodeAgentRules(api, this.settings.cwd) : []]);
    const everything = [this.ownMode, PLAN_MODE, ...OWN_HELPERS].map((agent) => [agent, []] as const);
    await this.startAgain(own ? 'by its rules' : 'before everything', askingConfig(new Map([...everything, ...listed, ...read]), this.inlineConfig()), signal);
  }

  /**
   * An agent that asks before everything also asks about what its unknown rules
   * deny. Moxxy would allow that where it answers for the person, so there the
   * agent runs on its own rules again.
   */
  private async runAsSetUp(signal: AbortSignal): Promise<void> {
    if (this.asking === 'before everything') await this.startAgain(undefined, this.inlineConfig(), signal);
  }

  /** The inline config this agent runs with when Moxxy changes none of its rules. */
  private inlineConfig(): string | undefined {
    return withHiddenMcpServers(process.env[OPENCODE_CONFIG_CONTENT_ENV], this.hiddenMcpServers);
  }

  /** Start the agent again with another inline config, for this process only, nothing written to its own, and load the same session. */
  private async startAgain(asking: typeof this.asking, inline: string | undefined, signal: AbortSignal): Promise<void> {
    const replaced = { connection: this.connection, client: this.client };
    this.loading = true;
    try {
      const next = await startAcpAgent(this.settings.start, { cwd: this.settings.cwd, ...(inline ? { env: { [OPENCODE_CONFIG_CONTENT_ENV]: inline } } : {}) }, signal);
      // The subagents of the OpenCode replaced end with it.
      this.unwatch();
      this.connection = next.connection;
      this.client = next.client;
      if (this.closed) {
        next.client.close();
        next.connection.close();
        throw new Error(this.endedMessage());
      }
      this.listen(next);
      replaced.client.close();
      replaced.connection.close();
      this.asking = asking;
      const end = () => next.connection.close();
      signal.addEventListener('abort', end, { once: true });
      try {
        signal.throwIfAborted();
        await this.open(this.sessionId);
      } catch (err) {
        this.broken = true;
        throw err;
      } finally {
        signal.removeEventListener('abort', end);
      }
    } finally {
      this.loading = false;
    }
  }

  /** Open the conversation's session: the saved one, or a new one when there is none or it cannot be gone on with. */
  private async open(saved: string | undefined): Promise<void> {
    // OpenCode serves its HTTP API once it answered `initialize`.
    this.watchEvents();
    const where = {
      cwd: this.settings.cwd,
      mcpServers: [
        {
          type: 'http',
          name: this.settings.agent.mcpServerName,
          url: this.mcp.url,
          headers: [{ name: 'Authorization', value: this.mcp.authorization }],
        },
      ],
    };
    if (saved === undefined) this.handover.newSession(this.settings.startOver ? 'chosen' : 'joining');
    const loaded = saved === undefined ? undefined : await this.load(saved, where);
    this.options = (loaded ?? (await this.create(where))).configOptions ?? [];
    const mode = this.option('mode');
    const interactive = this.settings.agent.interactiveMode;
    if (interactive) this.ownMode = interactive;
    else if (mode && mode.currentValue !== PLAN_MODE) this.ownMode = mode.currentValue;
  }

  private async create(where: SessionPlace): Promise<AcpSessionResponse> {
    const session = await this.client.request<AcpSessionResponse>('session/new', where);
    if (!session.sessionId) throw new Error(`${this.settings.agent.label} started no session.`);
    this.sessionId = session.sessionId;
    return session;
  }

  /**
   * The saved session; `undefined` once it is certain that the agent cannot go
   * on in it. An agent that cannot say what became of it keeps it: nothing
   * replaces a session that may still be there.
   */
  private async load(sessionId: string, where: SessionPlace): Promise<AcpSessionResponse | undefined> {
    try {
      const session = await this.client.request<AcpSessionResponse>('session/load', { sessionId, ...where });
      this.sessionId = sessionId;
      return session;
    } catch (error) {
      if (needsSignIn(error)) throw new Error(this.failureMessage(error), { cause: error });
      const { agent } = this.settings;
      const { api } = this.connection;
      const verdict = await agent.savedSession?.(error, sessionId, api && (() => lookUpOpenCodeSession(api, where.cwd, sessionId)));
      if (verdict === undefined || verdict === 'unclear') throw new SessionUnclearError(agent.label, error);
      this.handover.newSession(verdict);
      return undefined;
    }
  }

  /** How full OpenCode's context is (`used`) and the window it runs the turn's model with (`size`), from its `usage_update`. */
  private contextOf(update: AcpSessionUpdate, requested: string): AgentStepEvent[] {
    if (update.sessionUpdate !== 'usage_update') return [];
    const { used, size } = update as { used?: unknown; size?: unknown };
    const model = requested || this.option('model')?.currentValue;
    return [
      ...(typeof used === 'number' && Number.isSafeInteger(used) && used >= 0 ? [{ type: 'context_used' as const, tokens: used }] : []),
      ...(typeof model === 'string' && model !== '' && isContextWindowSize(size) ? [{ type: 'context_window' as const, model, tokens: size }] : []),
    ];
  }

  /** Model, effort and mode for this turn, changed on the session only where they differ. */
  private async configure(req: AgentStepRequest, mode: AgentMode): Promise<void> {
    const model = this.option('model');
    if (req.model && model && model.currentValue !== req.model) {
      await this.set(model.id, req.model).catch((err: unknown) => {
        throw new Error(`${this.settings.agent.label} could not switch to the model ${req.model}: ${messageOf(err)}`);
      });
    }
    const effort = typeof req.reasoning === 'object' ? req.reasoning.effort : undefined;
    const level = this.option('thought_level');
    if (effort && level && level.currentValue !== effort && offers(level, effort)) await this.set(level.id, effort);
    const agentMode = this.option('mode');
    const wanted = mode === 'plan' ? PLAN_MODE : this.ownMode;
    if (this.settings.agent.interactiveMode && (!agentMode || !offers(agentMode, wanted))) {
      throw new Error(`${this.settings.agent.label} does not offer the requested permission mode (${wanted}).`);
    }
    if (agentMode && agentMode.currentValue !== wanted && offers(agentMode, wanted)) await this.set(agentMode.id, wanted);
  }

  private option(category: string): AcpConfigOption | undefined {
    return this.options.find((option) => option.category === category) ?? this.options.find((option) => option.id === category);
  }

  private async set(configId: string, value: string): Promise<void> {
    const response = await this.client.request<AcpSessionResponse>('session/set_config_option', { sessionId: this.sessionId, configId, value });
    this.options = response.configOptions ?? this.options.map((option) => (option.id === configId ? { ...option, currentValue: value } : option));
  }

  private translator(): AcpTurnTranslator {
    const { moxxyToolPrefix } = this.settings.agent;
    return new AcpTurnTranslator(moxxyToolPrefix, this.settings.cwd, this.lentPictures, this.startedInBackground, () => this.connection.feed?.connected === true, this.left !== undefined);
  }

  /** One prompt, read until the agent answers it. False when the turn is over without it (stopped, failed). */
  private async *prompt(input: ReadonlyArray<AcpContentBlock>, req: AgentStepRequest, declines: string[]): AsyncGenerator<AgentStepEvent, boolean> {
    const translator = this.translator();
    this.client.request<AcpPromptResponse>('session/prompt', { sessionId: this.sessionId, prompt: input }).then(
      (result) => this.inbox.push({ kind: 'done', result }),
      (error: unknown) => this.inbox.push({ kind: 'failed', error }),
    );
    for (;;) {
      const item = await this.inbox.next();
      switch (item.kind) {
        case 'ended':
          yield* translator.finish();
          yield { type: 'error', message: this.endedMessage(), retryable: false };
          return false;
        case 'stop':
          // The agent answers the prompt as cancelled.
          continue;
        case 'idle':
          continue;
        case 'moxxy-tool':
          await this.answerMoxxyTool(item, req, translator);
          continue;
        case 'request':
          yield* this.answer(item, req, translator, declines);
          continue;
        case 'helper-ask':
          await this.answerHelper(item, req);
          continue;
        case 'api':
          // It asked its model about the message, which is how it met the limit.
          if (item.events.some(({ type }) => type === 'account_limit')) this.noteTaken();
          yield* translator.heard(item.events);
          continue;
        case 'note':
          if (atWork(item.params)) this.noteTaken();
          yield* this.shown(item, translator, req);
          continue;
        case 'done':
          // Cancelled before it did anything, it may not have read the message.
          if (item.result.stopReason !== 'cancelled') this.noteTaken();
          if (item.result.stopReason !== 'cancelled') yield* this.leaveCommands(translator, { ended: true });
          yield* translator.finish();
          if (item.result.usage) yield { type: 'usage', usage: toTokenUsage(item.result.usage) };
          // OpenCode 2 ends a turn whose ask was refused as cancelled too; only Stop is the person's end of it.
          return !req.signal.aborted && (item.result.stopReason !== 'cancelled' || declines.length > 0);
        case 'failed':
          if (this.alive && !req.signal.aborted) yield* this.leaveCommands(translator, { ended: true });
          yield* translator.finish();
          if (!this.alive) {
            yield { type: 'error', message: this.endedMessage(), retryable: false };
            return false;
          }
          throw item.error;
      }
    }
  }

  private async answerMoxxyTool(item: Extract<Item, { kind: 'moxxy-tool' }>, req: AgentStepRequest, translator: AcpTurnTranslator): Promise<void> {
    const outcome = await req.host.runTool(item.call);
    translator.noteToolResult(item.call, outcome);
    item.resolve(outcome);
  }

  /** What the agent asked of Moxxy, answered with the turn's host. */
  private async *answer(item: RequestItem, req: AgentStepRequest, translator: AcpTurnTranslator, declines: string[]): AsyncGenerator<AgentStepEvent> {
    if (item.method !== PERMISSION_ASK) {
      item.reject(new JsonRpcError(-32601, `Moxxy does not handle ${item.method}.`));
      return;
    }
    try {
      const ask = (item.params ?? {}) as AcpPermissionRequest;
      const callId = ask.toolCall.toolCallId;
      const { call, events } = translator.callFor(ask.toolCall);
      yield* this.withHeldSteps(events);
      const decision = await this.decide(req, callId, call, ask.toolCall.rawInput, req.signal);
      if (req.signal.aborted) {
        item.resolve(CANCELLED);
        return;
      }
      item.resolve(permissionOutcome(decision, ask.options));
      translator.decided(callId, decision.allow);
      if (!decision.allow) declines.push(declineNote(call, decision.reason));
    } catch (err) {
      item.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }

  /**
   * The decision about one ask, `STOPPED` once `signal` aborts. With
   * auto-approve on Moxxy answers for the person, as OpenCode's own auto mode
   * does; standing rules still apply. While Moxxy turned it on, not the person,
   * the person still answers what OpenCode's own rules ask: everything it asks
   * about, or, once Moxxy turned those rules into asks, what is surely theirs
   * (work outside the project).
   */
  private decide(req: AgentStepRequest, callId: string, call: AcpShownCall, rawInput: unknown, signal: AbortSignal): Promise<AgentApprovalDecision> {
    if (signal.aborted) return Promise.resolve(STOPPED);
    const askPerson = this.adopted && (!this.asking || asksOutsideProject(rawInput));
    const answering = askPerson ? { askPerson: true } : this.autoApprove ? { policyOnly: true } : {};
    return untilStopped(req.host.approve({ callId, name: call.name, input: call.input, ...answering }), signal, STOPPED);
  }

  /** What a subagent of OpenCode 1 asks. Its steps show the call, and the reason of a refusal goes to it, not to the conversation's agent. */
  private async answerHelper({ ask, waits, answer }: HelperAskItem, req: AgentStepRequest): Promise<void> {
    if (ask.over.aborted || !(await waits())) return;
    const decision = await this.decide(req, ask.callId, ask.call, ask.rawInput, AbortSignal.any([req.signal, ask.over])).catch(
      (err: unknown): AgentApprovalDecision => ({ allow: false, reason: messageOf(err) }),
    );
    if (ask.over.aborted) return;
    await answer(req.signal.aborted ? { allow: false } : decision);
  }

  /** A subagent asks: in the turn that runs, or in one opened for the answer. */
  private helperAsks(api: OpenCodeApi, ask: HelperAsk): void {
    const { cwd } = this.settings;
    const item: HelperAskItem = {
      kind: 'helper-ask',
      ask,
      waits: async () => (await pendingOpenCodeAsks(api, cwd))?.some(({ id }) => id === ask.id) ?? true,
      answer: (decision) => answerOpenCodeAsk(api, cwd, ask.id, decision),
    };
    if (!this.inTurn && !this.agentTurnPending) {
      if (!this.asksAfterTurn()) return void item.answer({ allow: false });
      this.askForAnswerTurn();
    }
    this.inbox.push(item);
  }

  /**
   * A turn OpenCode started by itself: a background subagent finished and
   * OpenCode prompted its session with the result, or one asks for permission.
   * It is read until OpenCode's session is idle again; its asks and Moxxy tool
   * calls are answered as in any turn.
   */
  private async *ownTurn(req: AgentStepRequest): AsyncGenerator<AgentStepEvent> {
    this.inTurn = true;
    this.readingOwnTurn = true;
    this.limitShown = false;
    const unlisten = this.onStop(req.signal);
    this.takeAutoApprove(req);
    this.mcp.setHandler(
      moxxyToolsHandler(
        this.listed,
        { runTool: (call) => new Promise((resolve) => this.inbox.push({ kind: 'moxxy-tool', call, resolve })) },
        this.offered,
        { ...this.lentAs, lentPictures: this.lentPictures, leftToAgent: this.leftToAgent },
      ),
    );
    const translator = this.translator();
    // Already over (OpenCode's ACP lags its events), it is read to the end of what came.
    if (!this.agentBusy) this.settleSoon();
    try {
      yield { type: 'session', sessionId: this.sessionId };
      for (;;) {
        const item = await this.inbox.next();
        switch (item.kind) {
          case 'ended':
            yield* translator.finish();
            yield { type: 'error', message: this.endedMessage(), retryable: false };
            return;
          case 'idle':
            // It came while the agent waited for the person or a Moxxy tool.
            if (this.left && this.agentBusy) continue;
            if (!req.signal.aborted) yield* this.leaveCommands(translator, { ended: true });
            yield* translator.finish();
            return;
          case 'moxxy-tool':
            await this.answerMoxxyTool(item, req, translator);
            if (this.left) this.goesOn();
            continue;
          case 'request': {
            const declines: string[] = [];
            yield* this.answer(item, req, translator, declines);
            this.pendingNotes.push(...declines);
            if (this.left) this.goesOn();
            continue;
          }
          case 'helper-ask':
            await this.answerHelper(item, req);
            continue;
          case 'api':
            yield* translator.heard(item.events);
            continue;
          case 'note':
            yield* this.shown(item, translator, req);
            continue;
          default:
            continue;
        }
      }
    } finally {
      unlisten();
      this.mcp.setHandler(idleToolsHandler(this.listed, this.offered, this.lentAs));
      this.agentTurnPending = false;
      this.readingOwnTurn = false;
      this.inTurn = false;
      this.clearSettle();
      this.dismissQueued();
    }
  }

  /** One ACP update of the conversation's session as agent events. */
  private *shown({ params, at }: NoteItem, translator: AcpTurnTranslator, req: AgentStepRequest): Generator<AgentStepEvent> {
    const { sessionId, update } = (params ?? {}) as { sessionId?: unknown; update?: AcpSessionUpdate };
    if (sessionId !== this.sessionId || !update) return;
    // The end of a command left running while this waited to be read.
    if (this.tookLeftCommand(params, at)) return;
    // Whatever the agent sends says it is there, also what shows nothing in the chat.
    yield { type: 'activity' };
    yield* this.contextOf(update, req.model);
    if (this.left && (update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'agent_thought_chunk')) {
      yield* this.leaveCommands(translator);
      // Another message says what the agent makes of the commands that ended before it.
      if (translator.startsMessage(update)) this.handedInBefore(at);
    }
    yield* this.withHeldSteps(translator.update(update));
  }

  /** The events, each subagent's start followed by the steps it took before the conversation saw it start. */
  private *withHeldSteps(events: Iterable<AgentStepEvent>): Generator<AgentStepEvent> {
    for (const event of events) {
      yield event;
      if (event.type !== 'subagent_started') continue;
      this.shownHelpers.add(event.id);
      const held = this.heldSteps.get(event.id) ?? [];
      this.heldSteps.delete(event.id);
      if (this.work.inBackground(event.id)) this.report(held);
      else yield* held;
    }
  }

  /** Start reading the events of the OpenCode in use: from its plugin (OpenCode 2), or from its HTTP API when it serves one. */
  private watchEvents(): void {
    this.watch?.close();
    const { api, feed } = this.connection;
    if (feed) {
      const work = new OpenCode2Work(() => this.sessionId);
      this.work = work;
      this.watch = feed.watch((event) => this.onNews(work.take(event)), { onDisconnected: () => this.wentSilent() });
      return;
    }
    this.work = this.left ?? this.helpers;
    if (!api) return;
    this.watch = watchOpenCodeEvents(api, this.settings.cwd, (event) => this.onEvent(api, event), {
      // What was asked while nobody listened waits for its answer.
      onConnected: () => void this.takePendingAsks(api),
      // Without events the end of a turn OpenCode started by itself would never come.
      onDisconnected: () => {
        if (this.agentTurnPending || this.readingOwnTurn) this.settleSoon();
      },
    });
  }

  /** Stop reading OpenCode's events: its subagents end with it. */
  private unwatch(): void {
    this.watch?.close();
    this.watch = undefined;
    this.clearSettle();
    this.work.clear();
    this.startedInBackground.clear();
    this.shownHelpers.clear();
    this.heldSteps.clear();
    this.agentBusy = false;
    this.reportWork([]);
  }

  /** The plugin is gone while OpenCode runs on: the end of what still works there would never be heard. */
  private wentSilent(): void {
    if (this.closed) return;
    for (const { id } of this.work.running()) this.startedInBackground.add(id);
    this.work.clear();
    this.agentBusy = false;
    this.reportWork();
    if (this.agentTurnPending || this.readingOwnTurn) this.settleSoon();
  }

  private async takePendingAsks(api: OpenCodeApi): Promise<void> {
    const asks = (await pendingOpenCodeAsks(api, this.settings.cwd)) ?? [];
    if (this.closed || api !== this.connection.api) return;
    for (const pending of asks) {
      const ask = this.helpers.asked(pending);
      if (ask) this.helperAsks(api, ask);
    }
  }

  private onEvent(api: OpenCodeApi, event: OpenCodeEvent): void {
    if (this.closed) return;
    const news = this.helpers.take(event);
    if (news.ask) this.helperAsks(api, news.ask);
    this.onNews(news);
  }

  private onNews(news: HelperNews): void {
    for (const step of news.steps) this.deliver(step);
    if (news.workChanged) this.reportWork();
    if (news.status) {
      this.agentBusy = news.status === 'busy';
      if (this.agentBusy) {
        this.clearSettle();
        if (this.inTurn) this.inbox.push({ kind: 'api', events: [{ type: 'activity', ...(news.retrying ? { phase: 'retrying' as const } : {}) }] });
      } else if (this.agentTurnPending || this.readingOwnTurn) this.settleSoon();
    }
    // OpenCode would wait for the reset, hours maybe, retrying: the turn ends on the limit, as Claude's does.
    if (news.limitReached && this.inTurn && !this.limitShown) {
      this.limitShown = true;
      this.inbox.push({ kind: 'api', events: [{ type: 'account_limit', limit: { state: 'reached' } }] });
      this.client.notify('session/cancel', { sessionId: this.sessionId });
    }
    if (news.finished) {
      if (this.inTurn) this.handedIn = [{ work: news.finished, at: this.heard }];
      else this.askForResultTurn(news.finished);
    }
  }

  /**
   * A subagent's step: in the turn that waits for it, or recorded at once for
   * one working in the background. A step of a subagent whose start the
   * conversation has not seen waits for it. A command's end is recorded at once.
   */
  private deliver(step: AgentStepEvent): void {
    if (step.type === 'background_work_ended') return this.report([step]);
    const id = 'id' in step && typeof step.id === 'string' ? step.id : undefined;
    if (id === undefined) return;
    if (!this.shownHelpers.has(id)) {
      const held = this.heldSteps.get(id) ?? [];
      if (held.length < MAX_HELD_STEPS) held.push(step);
      this.heldSteps.set(id, held);
      return;
    }
    if (this.inTurn && !this.work.inBackground(id)) this.inbox.push({ kind: 'api', events: [step] });
    else this.report([step]);
  }

  /** Whether an ACP update outside any turn shows the agent at work in the conversation's session, whose end will be heard. */
  private startsOwnTurn(params: unknown): boolean {
    const { sessionId } = (params ?? {}) as { sessionId?: unknown };
    // The last word on a call of a turn that is over begins nothing.
    if (this.left && kindOf(params) === 'tool_call_update') return false;
    const heard = this.left !== undefined || (this.connection.feed?.connected ?? this.watch !== undefined);
    return heard && sessionId === this.sessionId && atWork(params);
  }

  /** The agent goes on by itself with the result of background work, as far as it said which. */
  private askForResultTurn(work: FinishedWork | undefined): void {
    // An agent that says how its commands end was woken by something else, as by a timer it set.
    const unnamed = this.left ? `${this.settings.agent.label} went on by itself` : 'A background task finished';
    this.askForTurn(work ? `${work.label} ${work.how} in the background` : unnamed, work?.workId);
  }

  private askForTurn(name: string, workId?: string): void {
    if (this.closed || this.agentTurnPending) return;
    this.agentTurnPending = true;
    this.handedIn = [];
    // Already idle by the time ACP shows its work, the turn is over once the agent is quiet.
    if (!this.agentBusy) this.settleSoon();
    this.settings.onAgentTurn?.(name, workId);
  }

  /** The turn the agent started by itself is over once it closed its last step, or its session is idle, and ACP has been quiet a moment. */
  private settleSoon(quietMs = this.left ? STEP_SETTLE_MS : SETTLE_MS): void {
    this.clearSettle();
    this.settleTimer = setTimeout(() => {
      this.settleTimer = undefined;
      if (this.left) this.agentBusy = false;
      this.inbox.push({ kind: 'idle' });
    }, quietMs);
  }

  private clearSettle(): void {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
  }

  /** What OpenCode runs in the background now; reported when it changes. */
  private reportWork(work: ReadonlyArray<AgentBackgroundWork> = this.work.running()): void {
    if (sameWork(work, this.shownWork)) return;
    this.shownWork = work;
    this.report([{ type: 'background_work', work }]);
  }

  private report(events: ReadonlyArray<AgentStepEvent>): void {
    if (events.length > 0) this.settings.onActivity?.(events);
  }

  private failureMessage(err: unknown): string {
    const message = messageOf(err);
    const label = this.settings.agent.label;
    if (needsSignIn(err) || SIGN_IN_EXPIRED.test(message)) {
      return `${label} is signed out of the model's provider (${message}). Run \`${this.settings.agent.loginCommand}\` and try again.`;
    }
    return err instanceof JsonRpcError ? `${label}: ${message}` : message;
  }

  private ended(): void {
    if (!this.alive) return;
    this.alive = false;
    // Its commands went with it, and it says so of none.
    this.left?.clear();
    if (this.left) this.reportWork();
    this.inbox.push({ kind: 'ended' });
  }

  private endedMessage(): string {
    const stderr = this.stderr.trim();
    const stopped = `${this.settings.agent.label} stopped.`;
    return stderr ? `${stopped}\n${stderr}` : stopped;
  }

  /**
   * Answer whatever is still queued once no turn can: the agent must never wait
   * on Moxxy forever. A subagent's ask that came as the turn ended waits for the next.
   */
  private dismissQueued(): void {
    for (const item of this.inbox.drain()) {
      // It came as the turn closed: a command's end, or the first of what the agent does next.
      if (item.kind === 'note' && this.left) {
        if (this.stopped) this.tookLeftCommand(item.params, item.at);
        else this.take(item.params, item.at);
      }
      else if (item.kind === 'ended') this.inbox.push(item);
      else if ((item.kind === 'helper-ask' || (item.kind === 'request' && item.method === PERMISSION_ASK)) && this.asksAfterTurn()) {
        this.inbox.push(item);
        this.askForAnswerTurn();
      }
      else if (item.kind === 'helper-ask') void item.answer({ allow: false });
      else if (item.kind === 'api') this.report(item.events.filter((event) => event.type !== 'account_limit' && event.type !== 'activity'));
      else if (item.kind === 'moxxy-tool') item.resolve({ ok: false, message: 'No Moxxy turn is running, so the tool cannot run now.' });
      else if (item.kind === 'request') {
        try {
          item.resolve(refusal(item.method));
        } catch (err) {
          item.reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    }
  }
}

/** The rules of the agent's own `agents`; none when it cannot say or Moxxy does not read them. */
async function rulesOf({ readRules, cwd }: AcpSessionSettings, agents: ReadonlyArray<string>): Promise<AgentRules> {
  try {
    return (await readRules?.({ cwd, agents })) ?? new Map();
  } catch {
    return new Map();
  }
}

/** What Moxxy tells the agent when nobody is in the conversation to decide. */
function refusal(method: string): unknown {
  if (method === PERMISSION_ASK) return CANCELLED;
  throw new JsonRpcError(-32601, `Moxxy does not handle ${method}.`);
}

function sameWork(a: ReadonlyArray<AgentBackgroundWork>, b: ReadonlyArray<AgentBackgroundWork>): boolean {
  return a.length === b.length && a.every((work, i) => work.id === b[i]?.id && work.label === b[i]?.label);
}

/**
 * The person's answer in the agent's words, for this one ask: what they allowed
 * for longer Moxxy remembers and answers itself. OpenCode 2 would save an
 * "always" for the project, for every later chat, also outside Moxxy.
 */
function permissionOutcome(decision: AgentApprovalDecision, options: AcpPermissionRequest['options']): AcpPermissionOutcome {
  for (const kind of decision.allow ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always']) {
    const answer = options.find((option) => option.kind === kind);
    if (answer) return { outcome: { outcome: 'selected', optionId: answer.optionId } };
  }
  return CANCELLED;
}

function offers(option: AcpConfigOption, value: string): boolean {
  return option.options === undefined || option.options.some((candidate) => candidate.value === value);
}

function declineNote(call: AcpShownCall, reason: string): string {
  const input = (call.input ?? {}) as { command?: unknown; file_path?: unknown };
  const what =
    typeof input.command === 'string' ? `${call.name} \`${input.command}\``
    : typeof input.file_path === 'string' ? `${call.name} (${input.file_path})`
    : call.name;
  return `The person declined ${what}. Their reason: ${reason}`;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function needsSignIn(error: unknown): boolean {
  return error instanceof JsonRpcError && error.code === SIGN_IN_REQUIRED;
}

/** The names in an `available_commands_update`, the agent's commands and skills; `undefined` for any other update. */
function announcedCommands(params: unknown): string[] | undefined {
  const update = (params as { update?: { sessionUpdate?: unknown; availableCommands?: unknown } } | null)?.update;
  if (!update || update.sessionUpdate !== 'available_commands_update' || !Array.isArray(update.availableCommands)) return undefined;
  return update.availableCommands.flatMap((command: { name?: unknown }) => (typeof command.name === 'string' ? [command.name] : []));
}

/** The agent's own MCP servers that are on in the conversation folder; OpenCode does not say how they do, so they count as working. */
async function ownMcpServersOf(settings: AcpSessionSettings): Promise<AgentMcpServer[]> {
  const { readMcpServers, cwd, agent } = settings;
  const names = readMcpServers ? ((await readMcpServers({ cwd }).catch(() => undefined)) ?? []) : [];
  return names.filter((name) => name !== agent.mcpServerName).map((name) => ({ name, status: 'unknown' }));
}
