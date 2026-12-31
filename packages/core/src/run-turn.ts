import type { EmittedEvent, LLMProvider, ModeContext, MoxxyEvent, RunTurnOptions } from '@moxxy/sdk';
import { createActivityReporter, mentionedSkills, skillAttachment, toolsForMode, withoutTools } from '@moxxy/sdk';
import type { SessionRuntime } from './session-runtime.js';
import { settleWorkingScreenshots } from './settle-working-screenshots.js';
import { createSubagentSpawner } from './subagents.js';
import { resolveTurnModel } from './turn-model.js';

// `RunTurnOptions` now lives in `@moxxy/sdk` so the runner client (which has
// no `Session`) can reference it. Re-exported here to keep the historical
// `@moxxy/core` import path working.
export type { RunTurnOptions } from '@moxxy/sdk';

export async function* runTurn(
  session: SessionRuntime,
  prompt: string,
  opts: RunTurnOptions = {},
): AsyncIterable<MoxxyEvent> {
  // Mint the turnId first so the subscriber below can filter by it. Without
  // the filter, concurrent runTurn() calls on the same Session would each
  // observe every event from every other turn (the EventLog has one global
  // listener set), causing cross-talk for hosts like the HTTP channel that
  // serve multiple turns in parallel.
  // Use a caller-supplied turnId when present (the runner mints it up front so
  // it can return the id before the turn runs); otherwise mint one here.
  const turnId = opts.turnId ?? session.startTurn().turnId;

  const queue: MoxxyEvent[] = [];
  const waiters: Array<() => void> = [];
  let done = false;
  let completed = false;
  let strategyError: unknown = null;
  let modeName: string | undefined;
  // A mode can ask (via ctx.requestModeSwitch) to hand off to another mode
  // once this turn finishes — applied after the strategy drains, below.
  let requestedModeSwitch: string | null = null;

  const wake = (): void => waiters.shift()?.();
  const unsubscribe = session.log.subscribe((event) => {
    if (event.turnId !== turnId) return;
    queue.push(event);
    wake();
  });

  // Generator-scoped controller so an early consumer return/throw (HTTP client
  // disconnect, channel teardown) can abort the in-flight strategy instead of
  // leaving it to run the whole agentic loop to completion in the background
  // (burning tokens, holding resources) while the abandoned `finally` blocks on
  // `strategyPromise`.
  const turnController = new AbortController();
  let strategyPromise: Promise<void> | null = null;

  session.runningTurns?.add(turnId);
  const clearingsBefore = session.clearings;
  try {
    // Before the mentions are read: a skill saved while the chat was open counts already. If the folders cannot be read now, the known skills stay.
    await session.refreshSkills?.().catch(() => undefined);

    // A skill the user calls with an @ mention rides on the prompt itself, so every
    // surface and every replay sees it; a prompt a trigger wrote calls nothing.
    const called = opts.origin ? [] : mentionedSkills(prompt, session.skills.list());
    const attachments = [...(opts.attachments ?? []), ...called.map(skillAttachment)];
    const withheld = called.flatMap((skill) => skill.frontmatter['disallowed-tools'] ?? []);
    // Sub-agents the turn starts get the same tools: a withheld one is off for the whole request.
    const tools = withheld.length > 0 ? withoutTools(session.tools, withheld) : session.tools;

    await session.clearing;
    // The conversation it began in was cleared. A message still wanted opens the new one; one that was stopped, or a turn of the old agent, does not.
    if (session.clearings !== clearingsBefore && (opts.signal?.aborted || opts.origin?.kind === 'agent')) return;
    await session.log.append({
      type: 'user_prompt',
      sessionId: session.id,
      turnId,
      source: 'user',
      text: prompt,
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(opts.origin ? { origin: opts.origin } : {}),
    });
    // The person wrote instead of answering: a turn still waiting on a question must not hold the conversation.
    if (!opts.origin) await session.questions?.closeOnNewMessage(turnId);

    // Resolve provider + model AFTER the prompt is recorded so a
    // missing/misconfigured provider doesn't silently discard the user's
    // prompt or orphan the turnId. On failure, append a structured error event
    // (channels see a normal failed turn) and rethrow.
    let provider: LLMProvider;
    let model: string;
    try {
      provider = session.providers.getActive();
      const resolvedModel = resolveTurnModel(session, provider, opts.model);
      if (!resolvedModel) {
        throw new Error(
          `Active provider '${provider.name}' has no models configured`,
        );
      }
      model = resolvedModel;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await session.log.append({
        type: 'error',
        sessionId: session.id,
        turnId,
        source: 'system',
        kind: 'fatal',
        message,
      });
      throw err;
    }
    // Record the resolution so out-of-band spawns (workflow triggers) can
    // inherit the conversation's current model. Last-writer-wins when turns
    // run concurrently — see the field's doc in SessionRuntime. A model named
    // for a trigger (a schedule, a webhook) is for its own turn: what the person
    // writes next must not end up on it.
    if (!(opts.origin && opts.model)) {
      session.lastResolvedModel = model;
      session.lastResolvedProvider = provider.name;
    }

    // Combine the session's signal, the per-turn one (if provided), and the
    // generator-scoped abandonment signal so any of them firing cancels the turn.
    const effectiveSignal = AbortSignal.any(
      opts.signal
        ? [session.signal, opts.signal, turnController.signal]
        : [session.signal, turnController.signal],
    );
    await session.autoApproveSettled?.(effectiveSignal);
    // A provider with a runtime catalog (currently the local Ollama provider)
    // owns the trust-boundary fetch and updates its descriptor before the mode
    // sizes compaction/elision. Clients never get to assert a context window.
    await provider.prepareModel?.(model, { signal: effectiveSignal });

    const strategy = session.modes.getActive();
    modeName = strategy.name;
    const previousModeName = session.modes.getPreviousActiveName();
    // The session's working dir + environment, mirrored onto the ModeContext
    // so the shared tool dispatcher can hand onToolCall hooks the real cwd/env
    // (path-based policy hooks gate on these) instead of empty placeholders.
    const appCtx = session.appContext();
    const questions = session.questions;
    const reasoning = session.turnReasoning();
    const activityReporter = createActivityReporter({
      emit: (signal, ts) => {
        session.emitTurnActivity?.({
          sessionId: session.id,
          turnId,
          ts,
          ...(signal.phase !== undefined ? { phase: signal.phase } : {}),
          ...(signal.toolName !== undefined ? { toolName: signal.toolName } : {}),
          ...(signal.detail !== undefined ? { detail: signal.detail } : {}),
        });
      },
    });
    const ctx: ModeContext = {
      sessionId: session.id,
      turnId,
      cwd: appCtx.cwd,
      env: appCtx.env,
      services: appCtx.services,
      model,
      ...(opts.contextWindow !== undefined ? { contextWindowOverride: opts.contextWindow } : {}),
      systemPrompt: opts.systemPrompt,
      provider,
      // A tool meant for other modes (goal_abandon) is no way out of this one.
      tools: toolsForMode(tools, strategy.name),
      allTools: session.tools,
      skills: session.skills,
      log: session.log,
      compactor: session.compactors.getActive(),
      cacheStrategy: session.cacheStrategies.getActive(),
      ...(session.elisionSettings ? { elision: session.elisionSettings } : {}),
      ...(session.lazyTools !== undefined ? { lazyTools: session.lazyTools } : {}),
      ...(session.unfinishedStepCheck !== undefined ? { unfinishedStepCheck: session.unfinishedStepCheck } : {}),
      // Reasoning preference (effort) — honored only by providers/models that
      // advertise `supportsReasoning` (gated in collectProviderStream).
      ...(reasoning ? { reasoning } : {}),
      ...(session.fast ? { fast: true } : {}),
      ...(session.loopGuard ? { loopGuard: session.loopGuard } : {}),
      permissions: session.resolver,
      ...(session.approvalResolver ? { approval: session.approvalResolver } : {}),
      ...(questions
        ? {
            ask: (items, askOpts) =>
              questions.ask({ turnId, questions: items, signal: askOpts?.signal ? AbortSignal.any([effectiveSignal, askOpts.signal]) : effectiveSignal }),
          }
        : {}),
      hooks: session.dispatcher,
      pluginHost: session.pluginHost,
      signal: effectiveSignal,
      maxIterations: opts.maxIterations,
      subagents: createSubagentSpawner({
        parentSession: session,
        parentTurnId: turnId,
        parentSignal: effectiveSignal,
        parentModel: model,
        parentTools: tools,
      }),
      requestModeSwitch: (modeName: string) => {
        requestedModeSwitch = modeName;
      },
      // Only surface a previous mode that is STILL registered — a transient
      // mode reverting to an since-unregistered name would throw in the
      // post-turn setActive and strand the session in the transient mode.
      ...(previousModeName && session.modes.has(previousModeName) ? { previousModeName } : {}),
      reportActivity: (signal) => activityReporter.report(signal),
      emit: async (event: EmittedEvent) => {
        const recorded = await session.log.append(event);
        if (event.type !== 'assistant_chunk' && event.type !== 'reasoning_chunk') {
          activityReporter.reset();
        }
        return recorded;
      },
    };

    const turnStartCtx = { ...appCtx, turnId, iteration: 0 };

    strategyPromise = (async () => {
      let started = false;
      try {
        await session.dispatcher.dispatchTurnStart(turnStartCtx);
        started = true;
        for await (const _ of strategy.run(ctx)) {
          // Events are surfaced via the log subscription above.
          void _;
        }
      } catch (err) {
        strategyError = err;
      } finally {
        // turnEnd must pair with turnStart even when the strategy throws/aborts,
        // so plugins that allocate turn-scoped state in onTurnStart (spans,
        // timers, token meters) always get the matching teardown.
        if (started) await session.dispatcher.dispatchTurnEnd(turnStartCtx);
        done = true;
        wake();
      }
    })();

    while (true) {
      while (queue.length > 0) yield queue.shift() as MoxxyEvent;
      if (done) break;
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    completed = true;
  } finally {
    unsubscribe();
    // If the consumer abandoned iteration early (broke out of the `for await`,
    // an outer error), `completed` is still false: abort the strategy so it
    // unwinds promptly instead of running the full loop in the background while
    // this `finally` blocks on `strategyPromise`.
    if (!completed) turnController.abort('runTurn iteration abandoned');
    if (strategyPromise) await strategyPromise;
    // A turn that finished normally settles the working screenshots still open.
    if (completed && !strategyError && !turnController.signal.aborted && !opts.signal?.aborted && !session.signal.aborted) {
      await settleWorkingScreenshots(session, turnId, modeName).catch(() => undefined);
    }
    // Apply a mode hand-off the strategy requested, now that the turn has
    // fully drained. Only on clean completion: a thrown turn (strategyError) OR
    // an ABANDONED turn (consumer broke out early — `completed` is false, and a
    // mode that returns cleanly on `signal.aborted` leaves strategyError null)
    // keeps the current mode, so an unwatched/cancelled turn can't silently
    // flip the session into a different mode behind the user's back. An unknown
    // target is ignored so a bad name can't wedge the session. The registry's
    // setActive triggers the runner's InfoChanged broadcast, so channels see the
    // new mode.
    if (requestedModeSwitch && completed && !strategyError) {
      try {
        session.modes.setActive(requestedModeSwitch);
      } catch {
        /* unregistered target — leave the active mode unchanged */
      }
    }
    session.runningTurns?.delete(turnId);
  }

  if (strategyError) throw strategyError;
}

export async function collectTurn(
  session: SessionRuntime,
  prompt: string,
  opts: RunTurnOptions = {},
): Promise<ReadonlyArray<MoxxyEvent>> {
  const events: MoxxyEvent[] = [];
  for await (const event of runTurn(session, prompt, opts)) events.push(event);
  return events;
}
