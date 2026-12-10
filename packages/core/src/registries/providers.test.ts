import { describe, expect, it } from 'vitest';
import type { AgentActivity, AgentTurnStart, LLMProvider, ProviderDef } from '@moxxy/sdk';
import { ProviderRegistry } from './providers.js';

function def(name: string): ProviderDef {
  return {
    name,
    models: [{ id: `${name}-model`, contextWindow: 1000 }],
    createClient: () => ({ name, models: [] }) as unknown as LLMProvider,
  } as ProviderDef;
}

describe('ProviderRegistry enable/disable', () => {
  it('providers are enabled by default; disabling blocks setActive', () => {
    const reg = new ProviderRegistry();
    reg.register(def('a'));
    expect(reg.isEnabled('a')).toBe(true);

    reg.setEnabled('a', false);
    expect(reg.isEnabled('a')).toBe(false);
    expect(() => reg.setActive('a')).toThrow(/disabled/);

    reg.setEnabled('a', true);
    expect(() => reg.setActive('a')).not.toThrow();
  });

  it('refuses to disable the ACTIVE provider', () => {
    const reg = new ProviderRegistry();
    reg.register(def('a'));
    reg.setActive('a');
    expect(() => reg.setEnabled('a', false)).toThrow(/active provider/i);
    // Still enabled after the refused toggle.
    expect(reg.isEnabled('a')).toBe(true);
  });

  it('accepts seeding unknown names before their defs register (boot order)', () => {
    const reg = new ProviderRegistry();
    reg.setEnabled('later', false);
    reg.register(def('later'));
    expect(reg.isEnabled('later')).toBe(false);
    expect(() => reg.setActive('later')).toThrow(/disabled/);
  });

  it('keeps disabled providers listed (visible but inactive)', () => {
    const reg = new ProviderRegistry();
    reg.register(def('a'));
    reg.setEnabled('a', false);
    expect(reg.list().map((d) => d.name)).toContain('a');
  });
});

describe('ProviderRegistry turns an agent starts by itself', () => {
  function agentDef(name: string): { def: ProviderDef; start: (sessionId: string, name: string) => void } {
    const listeners = new Set<(start: AgentTurnStart) => void>();
    const client = {
      name,
      models: [],
      onAgentTurn: (listener: (start: AgentTurnStart) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as LLMProvider;
    return {
      def: { name, models: [], createClient: () => client } as unknown as ProviderDef,
      start: (sessionId, turn) => {
        for (const listener of [...listeners]) listener({ sessionId, name: turn });
      },
    };
  }

  it('passes on a turn the active agent started, and none from an agent no longer active', () => {
    const reg = new ProviderRegistry();
    const claude = agentDef('claude');
    reg.register(claude.def);
    reg.register(def('other'));
    const seen: AgentTurnStart[] = [];
    reg.onAgentTurn((start) => seen.push(start));

    reg.setActive('claude');
    claude.start('s1', 'List files finished in the background');
    reg.setActive('other');
    claude.start('s1', 'Too late');

    expect(seen).toEqual([{ sessionId: 's1', name: 'List files finished in the background' }]);
  });
});

describe("ProviderRegistry an agent's background work between turns", () => {
  function agentDef(name: string): { def: ProviderDef; report: (activity: AgentActivity) => void } {
    const listeners = new Set<(activity: AgentActivity) => void>();
    const client = {
      name,
      models: [],
      onAgentActivity: (listener: (activity: AgentActivity) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as LLMProvider;
    return {
      def: { name, models: [], createClient: () => client } as unknown as ProviderDef,
      report: (activity) => {
        for (const listener of [...listeners]) listener(activity);
      },
    };
  }

  it('passes on what the active agent did, and nothing from an agent no longer active', () => {
    const reg = new ProviderRegistry();
    const claude = agentDef('claude');
    reg.register(claude.def);
    reg.register(def('other'));
    const seen: AgentActivity[] = [];
    reg.onAgentActivity((activity) => seen.push(activity));
    const running: AgentActivity = { sessionId: 's1', events: [{ type: 'background_work', work: [{ id: 'b1', kind: 'command', label: 'sleep 9' }] }] };

    reg.setActive('claude');
    claude.report(running);
    reg.setActive('other');
    claude.report({ sessionId: 's1', events: [{ type: 'background_work', work: [] }] });

    expect(seen).toEqual([running]);
  });
});

describe('ProviderRegistry models read at runtime', () => {
  const listed = [{ id: 'vendor/listed', contextWindow: 64_000 }];

  function liveDef(name: string, discover: () => Promise<typeof listed>): ProviderDef {
    return {
      name,
      models: [],
      supportsLiveModelDiscovery: true,
      discoverModels: discover,
      createClient: () => ({ name, models: [] }) as unknown as LLMProvider,
    } as ProviderDef;
  }

  it('lists the models a connected provider read from its service, without starting it', async () => {
    const reg = new ProviderRegistry();
    reg.register(liveDef('gw', async () => listed));
    expect(reg.list().find((d) => d.name === 'gw')?.models).toEqual([]);

    await reg.loadModels('gw');

    expect(reg.list().find((d) => d.name === 'gw')?.models).toEqual(listed);
  });

  it('prefers the list the running client holds', async () => {
    const reg = new ProviderRegistry();
    const running = [{ id: 'vendor/running', contextWindow: 1_000 }];
    let loads = 0;
    const client = {
      name: 'gw',
      models: [] as typeof running,
      loadModels: async () => {
        loads += 1;
        client.models.push(...running);
      },
    } as unknown as LLMProvider;
    reg.register(liveDef('gw', async () => listed), client);

    await reg.loadModels('gw');

    expect(loads).toBe(1);
    expect(reg.list().find((d) => d.name === 'gw')?.models).toEqual(running);
  });

  it('keeps the declared list when the service cannot be read', async () => {
    const reg = new ProviderRegistry();
    reg.register(liveDef('gw', async () => {
      throw new Error('offline');
    }));
    await expect(reg.loadModels('gw')).resolves.toBeUndefined();
    expect(reg.list().find((d) => d.name === 'gw')?.models).toEqual([]);
  });

  it('leaves a provider with a fixed list exactly as registered', async () => {
    const reg = new ProviderRegistry();
    const fixed = def('fixed');
    reg.register(fixed);
    await reg.loadModels('fixed');
    expect(reg.list().find((d) => d.name === 'fixed')).toBe(fixed);
  });
});
