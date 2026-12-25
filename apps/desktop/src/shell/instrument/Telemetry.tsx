import { useState, useSyncExternalStore } from 'react';
import { Modal } from '@moxxy/desktop-ui';
import { chatStore, useContextUsage, type TokenSummary } from '@moxxy/client-core';
import { accountLimitText } from '@moxxy/chat-model';
import type { SessionInfo } from '../../chat/agent-picker/types';
import { ProviderModelGrid } from '../../chat/agent-picker/ProviderModelGrid';
import type { AwaitedAnswer } from '../../chat/agent-picker/useOwnAgentAnswer';
import { ModelTuning } from '../../chat/agent-picker/ModelTuning';
import { useModelTuning } from '../../chat/agent-picker/useModelTuning';
import { UsagePanel } from '../../chat/composer/UsagePanel';
import { useAccountLimit } from '../../chat/useAccountLimit';
import { ContextMeter, contextLevel } from './ContextMeter';

/**
 * The run's telemetry, in the instrument bar.
 *
 * These numbers used to live as chips inside the composer, behind a click: the
 * model name with a hair-thin bar under it, and everything else inside a modal.
 * That is backwards for the thing this app is for. During a forty-minute
 * unattended run the context window and the token count are the only numbers
 * that matter, and they are the reason you would intervene at all — so they are
 * permanent chrome now, next to the run's identity and its state.
 *
 * What is NOT here: spend and elapsed. Neither exists in the client today (there
 * is no pricing table and no turn-start timestamp), and inventing a plausible
 * number for a cost readout is worse than omitting it. They get cells when the
 * data does.
 *
 * The cluster is still the way into the model picker and the full usage
 * breakdown — it is quiet status that happens to be clickable, exactly as the
 * composer control was.
 *
 * Every cell is ONE line, matching the crumbs beside them: a 44px bar with
 * stacked label-over-value in it reads as two crowded rows rather than one
 * instrument. The context percentage is deliberately not always painted — the
 * ticks already give the magnitude at a glance, the exact number is a hover away,
 * and it surfaces on its own once it crosses into caution, which is the point at
 * which the number becomes something you would act on.
 *
 * Cells drop by PRIORITY as the bar narrows (see the container queries in
 * styles.css), rather than the bar scrolling: chrome that scrolls can put a
 * control out of reach, which is worse than showing less of it.
 */
export function Telemetry({
  workspaceId,
  catalogWorkspaceId = workspaceId,
  info,
  selectedModel,
  awaitedProvider = null,
  ownAgentAnswer = null,
  disabled,
  onPick,
}: {
  readonly workspaceId: string;
  readonly catalogWorkspaceId?: string;
  readonly info: SessionInfo;
  readonly selectedModel: string | null;
  /** The provider a switch waits for; the chat stays on its model until that one answers. */
  readonly awaitedProvider?: string | null;
  /** Set while the agent the chat runs on has not said whether it is signed in. */
  readonly ownAgentAnswer?: AwaitedAnswer | null;
  readonly disabled: boolean;
  readonly onPick: (provider: string, model: string | null, contextWindow?: number) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const usage = useContextUsage(workspaceId);
  // The model picked here, else the one the runner says a turn will run on.
  const running = selectedModel ?? info.defaultModel ?? null;
  const tuning = useModelTuning(workspaceId, info, running);
  // Read without loading: the conversation's own surface loads its history.
  const events = useSyncExternalStore(chatStore.subscribe, () => chatStore.getChat(workspaceId).events);
  const accountLimit = useAccountLimit(events, info.activeProvider);
  // A runner too old to name that model is shown by its provider.
  const model = running ?? info.activeProvider ?? 'model';
  const mode = info.activeMode ?? null;
  const wait = waitNotice(info, awaitedProvider, ownAgentAnswer, model);
  const fraction = usage.fraction;
  const prompt = usage.summary.totalPrompt;
  const output = usage.summary.totalOutput;
  const cached = usage.summary.totalCacheRead;

  return (
    <>
      <button
        type="button"
        className="tele"
        data-testid="instrument-telemetry"
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-label={
          (fraction != null ? `Context ${Math.round(fraction * 100)}% used, model ${model}` : `Model ${model}`) +
          (wait ? `, ${wait.spoken}` : '') +
          ' — open model and usage'
        }
      >
        {fraction != null && (
          <span
            className="tele__cell tip"
            data-cell="context"
            data-level={contextLevel(fraction)}
            data-tip-side="bottom"
            data-tip={contextTip(fraction, usage.contextTokens, usage.contextWindow)}
          >
            {/* No label either: a segmented gauge is self-evidently a gauge, and
                the hover carries what it measures. The meter itself keeps an
                aria-label, so a screen reader is never left with bare ticks. */}
            <ContextMeter fraction={fraction} />
            {/* Painted only once it matters. Below caution the ticks say enough. */}
            {contextLevel(fraction) !== 'nominal' && (
              <span className="tele__v">{Math.round(fraction * 100)}%</span>
            )}
          </span>
        )}
        {usage.hasData && (
          <span
            className="tele__cell tip"
            data-cell="tokens"
            data-tip-side="bottom"
            data-tip={tokensTip(usage.summary)}
          >
            <span className="tele__k">tok</span>
            <span className="tele__v">
              {compact(prompt + output)}
              {cached > 0 && <small> · {Math.round((cached / (prompt + output)) * 100)}% cache</small>}
            </span>
          </span>
        )}
        {/* No label. A model name says what it is; `agent codex-agent` spends a
            word on something the value already tells you. The numeric cells keep
            theirs because `12.4k` on its own does not. */}
        <span className="tele__cell" data-cell="agent">
          <span className="tele__v tele__v--text">
            {model}
            {tuning.fastInUse && <small> · fast</small>}
            {mode && <small> · {mode}</small>}
          </span>
        </span>
        {wait && (
          <span
            className="tele__cell anim-fade-in tip"
            data-cell="wait"
            data-tip-side="bottom"
            data-tip={wait.tip}
          >
            {wait.loading && <span className="wait-ring" aria-hidden />}
            <span className="tele__v">{wait.text}</span>
          </span>
        )}
      </button>
      {open && (
        <Modal title="Model & usage" width={620} onClose={() => setOpen(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: 'var(--type-label)',
                  color: 'var(--color-text-dim)',
                }}
              >
                Model
              </h3>
              <ProviderModelGrid
                workspaceId={catalogWorkspaceId}
                providers={info.providers}
                activeProvider={info.activeProvider}
                activeModel={selectedModel}
                activeAnswer={ownAgentAnswer}
                onPick={(p, m) => {
                  onPick(p, m);
                  setOpen(false);
                }}
              />
              <ModelTuning tuning={tuning} />
              {accountLimit ? (
                <p className="account-limit" data-testid="model-account-limit" data-state={accountLimit.limit.limit.state}>
                  {accountLimitText(accountLimit.limit, accountLimit.nowMs)}
                </p>
              ) : null}
            </section>
            <UsagePanel usage={usage} workspaceId={workspaceId} />
          </div>
        </Modal>
      )}
    </>
  );
}

interface WaitNotice {
  readonly text: string;
  /** The same inside the button's accessible name. */
  readonly spoken: string;
  readonly tip: string;
  readonly loading: boolean;
}

/** What the chat waits for: the provider a switch was asked for, else the agent it runs on. */
function waitNotice(
  info: SessionInfo,
  awaitedProvider: string | null,
  ownAgentAnswer: AwaitedAnswer | null,
  model: string,
): WaitNotice | null {
  const provider = awaitedProvider ?? (ownAgentAnswer ? info.activeProvider : null);
  if (!provider) return null;
  const name = info.providers.find((p) => p.name === provider)?.agentName ?? provider;
  if (!awaitedProvider && ownAgentAnswer === 'silent') {
    return {
      text: `No answer from ${name}`,
      spoken: `no answer from ${name}`,
      tip: `${name} has not said yet whether it is signed in. You can pick another model meanwhile.`,
      loading: false,
    };
  }
  return {
    text: `Checking ${name}…`,
    spoken: `checking ${name}`,
    tip: `Checking whether ${name} is signed in. ${
      awaitedProvider ? `The chat stays on ${model} until then.` : 'A message you send now waits for the answer.'
    }`,
    loading: true,
  };
}

/** The precise reading, for the hover. The ticks are the glanceable form; this
 *  is what you check when the ticks made you look. */
function contextTip(
  fraction: number,
  used: number | null,
  window: number | null,
): string {
  const pct = `${Math.round(fraction * 100)}% of the context window`;
  if (used == null || window == null) return pct;
  return `${pct} · ${used.toLocaleString()} / ${window.toLocaleString()} tokens`;
}

/**
 * Every call sends the whole conversation again, so the total is mostly the same
 * prefix read back from the provider's cache at a tenth of the price. Saying how
 * much keeps "2.4M" from reading as 2.4M new tokens.
 */
function tokensTip(summary: TokenSummary): string {
  const total = summary.totalPrompt + summary.totalOutput;
  const head = `${total.toLocaleString()} tokens over ${summary.calls} calls`;
  if (summary.totalCacheRead === 0) return head;
  const fresh = total - summary.totalCacheRead;
  return `${head} — ${summary.totalCacheRead.toLocaleString()} read back from the cache, ${fresh.toLocaleString()} new`;
}

/**
 * Token counts in an instrument cell. A run reaches six and seven figures, and
 * `1234567` in a 12px cell is a smear — so it reads as `1.2M`, with one decimal
 * only where that decimal carries information.
 */
export function compact(n: number): string {
  if (n < 1_000) return String(n);
  if (n < 1_000_000) {
    const k = n / 1_000;
    return `${k < 100 ? k.toFixed(1) : Math.round(k)}k`;
  }
  return `${(n / 1_000_000).toFixed(1)}M`;
}
