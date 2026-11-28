/**
 * The one behaviour every vendor agent connection keeps when the agent has an
 * MCP server of its own and Moxxy has one of the same name (see
 * `routeMcpServers` in the agent connection kit). Each connection runs it
 * against its own fake agent, so a new agent gets the same checks.
 */
import { describe, expect, it } from 'vitest';

/** One chat: Moxxy offers the server `vault` (tool `mcp__vault__secret_word`) and the agent has its own `vault`. */
export interface AgentMcpSourcesScenario {
  /** How the agent says its own `vault` does. */
  readonly ownStatus: 'working' | 'broken';
  /** The person picked Moxxy's copy of `vault` before the chat started. */
  readonly preferMoxxy: boolean;
}

export interface AgentMcpSourcesOutcome {
  /** The chat reached Moxxy's `mcp__vault__secret_word`. */
  readonly lent: boolean;
  /** The agent was told to leave its own `vault` out of this chat. */
  readonly hidden: boolean;
}

export interface AgentMcpSourcesAdapter {
  chat(scenario: AgentMcpSourcesScenario): Promise<AgentMcpSourcesOutcome>;
  /** Whether the agent says how its servers do; one that cannot keeps its own copy when that fails. */
  readonly reportsStatus: boolean;
}

export function describeAgentMcpSources(agent: string, adapter: AgentMcpSourcesAdapter): void {
  describe(`${agent}: the copy of an MCP server a chat uses`, () => {
    it("keeps the agent's own working copy and lends nothing of the same name", async () => {
      expect(await adapter.chat({ ownStatus: 'working', preferMoxxy: false })).toEqual({ lent: false, hidden: false });
    });

    it("hides the agent's copy for the chat and lends Moxxy's once the person picked Moxxy's", async () => {
      expect(await adapter.chat({ ownStatus: 'working', preferMoxxy: true })).toEqual({ lent: true, hidden: true });
    });

    if (adapter.reportsStatus) {
      it("lends Moxxy's copy while the agent's own does not work, without hiding it", async () => {
        expect(await adapter.chat({ ownStatus: 'broken', preferMoxxy: false })).toEqual({ lent: true, hidden: false });
      });
    } else {
      it("keeps the agent's copy when it may not work, as the agent cannot say", async () => {
        expect(await adapter.chat({ ownStatus: 'broken', preferMoxxy: false })).toEqual({ lent: false, hidden: false });
      });
    }
  });
}
