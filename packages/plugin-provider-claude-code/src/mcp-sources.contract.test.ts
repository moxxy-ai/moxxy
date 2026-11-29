import { afterEach, expect, it } from "vitest";
import { z } from "zod/v3";
import { definePlugin, defineTool, type PermissionResolver } from "@moxxy/sdk";
import { collectTurn, type Session } from "@moxxy/core";
import { createFakeSession, describeAgentMcpSources } from "@moxxy/testing";
import { defaultModePlugin } from "@moxxy/mode-default";
import {
  AgentSessionPool,
  setMcpSourceChoice,
} from "@moxxy/agent-connection-kit";
import { ClaudeAgentProvider } from "./agent-provider.js";
import type { ClaudeAgentSession } from "./agent-session.js";
import { FakeClaude, assistantText } from "./fake-claude.testkit.js";

const sessions: Session[] = [];
const pools: AgentSessionPool<ClaudeAgentSession>[] = [];
afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.closeAll()));
  await Promise.all(sessions.splice(0).map((session) => session.close()));
});

const allowAll: PermissionResolver = {
  name: "allow-all",
  check: async () => ({ mode: "allow" }),
};
const tool = (name: string) =>
  defineTool({
    name,
    description: name,
    inputSchema: z.object({}),
    handler: async () => "ok",
  });

/** One chat with Claude, whose own servers are `own`; Moxxy offers `vault`. */
async function chat(own: FakeClaude["ownMcpServers"]) {
  const results: Array<{ isError?: boolean }> = [];
  const claude = new FakeClaude(async function* (turn) {
    results.push(await turn.callMoxxyTool("mcp__vault__secret_word", {}));
    yield assistantText("ok");
  });
  claude.ownMcpServers = own;
  const pool = new AgentSessionPool<ClaudeAgentSession>({ limit: 2 });
  pools.push(pool);
  const provider = new ClaudeAgentProvider({
    executable: "/usr/local/bin/claude",
    defaultModel: "claude-haiku-5-5",
    loadSdk: async () => claude,
    sessions: pool,
  });
  const session = createFakeSession({ provider });
  sessions.push(session);
  session.pluginHost.registerStatic(defaultModePlugin);
  session.setPermissionResolver(allowAll);
  // Another lent tool keeps Moxxy's catalog in Claude's list.
  session.pluginHost.registerStatic(
    definePlugin({
      name: "mcp-servers",
      tools: [tool("mcp__vault__secret_word"), tool("lookup")],
    })
  );
  await collectTurn(session, "use the vault");
  return {
    lent: results.length === 1 && !results[0]?.isError,
    rules: claude.last.options.disallowedTools ?? [],
  };
}

describeAgentMcpSources("Claude Code", {
  reportsStatus: true,
  async chat({ ownStatus, preferMoxxy }) {
    await setMcpSourceChoice("vault", preferMoxxy ? "moxxy" : "agent");
    const { lent, rules } = await chat([
      {
        name: "vault",
        status: ownStatus === "working" ? "connected" : "failed",
      },
    ]);
    return { lent, hidden: rules.includes("mcp__vault") };
  },
});

// Claude matches the rule case and all (checked with Claude Code 2.1.332).
it("keeps Claude's copy when the rule could not name it as Claude spells it, so the chat never has both", async () => {
  await setMcpSourceChoice("vault", "moxxy");

  const first = await chat(["VAULT"]);
  const next = await chat(["VAULT"]);

  expect(first).toEqual({ lent: false, rules: ["mcp__vault"] });
  // The next chat names it as Claude spelled it.
  expect(next).toEqual({ lent: true, rules: ["mcp__vault", "mcp__VAULT"] });
});
