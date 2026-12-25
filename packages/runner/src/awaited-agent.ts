import type { AgentStepEvent, AgentStepRequest, LLMProvider, ProviderDef, ProviderEvent, ProviderRequest } from '@moxxy/sdk';

/**
 * Stands in for the agent a chat starts on while the agent has not said yet
 * whether it is signed in, so the chat opens and can be moved to another model.
 * A message waits for the agent, which then answers it as it always does.
 */
export class AwaitedAgent implements LLMProvider {
  readonly name: string;
  /** Settles once the agent has taken over. */
  readonly arrived: Promise<void>;
  private agent: LLMProvider | null = null;
  /** Why the message being prepared gets no agent. */
  private failure: Error | null = null;
  private arrive: () => void = () => undefined;

  constructor(
    private readonly def: ProviderDef,
    /** Ends when the agent has taken over or `signal` says stop; rejects with what to tell the person. */
    private readonly waitForAgent: (standIn: AwaitedAgent, signal?: AbortSignal) => Promise<void>,
  ) {
    this.name = def.name;
    this.arrived = new Promise((resolve) => (this.arrive = resolve));
  }

  get models(): LLMProvider['models'] {
    return this.agent?.models ?? this.def.models;
  }

  get starterModel(): string | undefined {
    return this.agent ? this.agent.starterModel : this.def.starterModel;
  }

  get agentName(): string | undefined {
    return this.def.agentName;
  }

  get agentOwns(): LLMProvider['agentOwns'] {
    return this.agent?.agentOwns;
  }

  /** The agent is signed in: `agent` does what is asked of this one from now on. */
  takeOver(agent: LLMProvider): void {
    this.agent = agent;
    this.arrive();
  }

  /** Awaited before a mode looks at the provider, so the mode sees what the agent does by itself. */
  async prepareModel(model: string, options?: { readonly signal?: AbortSignal }): Promise<void> {
    await this.meet(options?.signal);
    await this.agent?.prepareModel?.(model, options);
  }

  async *agentStep(req: AgentStepRequest): AsyncIterable<AgentStepEvent> {
    // A turn prepared its model before. A sub-agent did not, so it waits here.
    if (!this.failure) await this.meet(req.signal);
    const { agent, failure } = this;
    this.failure = null;
    if (agent?.agentStep) yield* agent.agentStep(req);
    else if (failure) yield { type: 'error', message: failure.message, retryable: false };
  }

  async *stream(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const agent = await this.theAgent(req.signal);
    if (agent) yield* agent.stream(req);
  }

  async countTokens(req: Parameters<LLMProvider['countTokens']>[0]): Promise<number> {
    return (await this.theAgent())?.countTokens(req) ?? 0;
  }

  /** Wait for the agent, keeping why it did not come for the step to say. */
  private async meet(signal?: AbortSignal): Promise<void> {
    this.failure = null;
    await this.theAgent(signal).catch((err: unknown) => {
      this.failure = err instanceof Error ? err : new Error(String(err));
    });
  }

  /** The agent, waited for; null when the wait was stopped. */
  private async theAgent(signal?: AbortSignal): Promise<LLMProvider | null> {
    if (!this.agent) await this.waitForAgent(this, signal);
    return this.agent;
  }
}
