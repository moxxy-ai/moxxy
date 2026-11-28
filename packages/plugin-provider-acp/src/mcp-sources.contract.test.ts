import { afterEach, expect, it } from "vitest";
import { z } from "zod/v3";
import { definePlugin, defineTool } from "@moxxy/sdk";
import { collectTurn, type Session } from "@moxxy/core";
import { createFakeSession, describeAgentMcpSources } from "@moxxy/testing";
import { defaultModePlugin } from "@moxxy/mode-default";
import {
  AgentSessionPool,
  setMcpSourceChoice,
} from "@moxxy/agent-connection-kit";
import { AcpAgentProvider } from "./agent-provider.js";
import type { AcpAgentSession } from "./acp-session.js";
import { FakeOpenCode } from "./fake-opencode.testkit.js";

const sessions: Session[] = [];
const pools: AgentSessionPool<AcpAgentSession>[] = [];
afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.closeAll()));
  await Promise.all(sessions.splice(0).map((session) => session.close()));
});

const tool = (name: string) =>
  defineTool({
    name,
    description: name,
    inputSchema: z.object({}),
    handler: async () => "ok",
  });

/** One chat with OpenCode, whose own servers are `own`; Moxxy offers `vault`. */
async function chat(own: ReadonlyArray<string>) {
  const opencode = new FakeOpenCode(async (turn) => turn.say("ok"), {
    mcpServers: own,
  });
  const pool = new AgentSessionPool<AcpAgentSession>({ limit: 2 });
  pools.push(pool);
  const provider = new AcpAgentProvider({
    startAgent: opencode.start,
    readRules: opencode.readRules,
    readMcpServers: opencode.readMcpServers,
    sessions: pool,
    model: "opencode/big-pickle",
  });
  const session = createFakeSession({ provider, cwd: "/work/app" });
  sessions.push(session);
  session.pluginHost.registerStatic(defaultModePlugin);
  session.pluginHost.registerStatic(
    definePlugin({
      name: "mcp-servers",
      tools: [tool("mcp__vault__secret_word"), tool("lookup")],
    })
  );
  await collectTurn(session, "which tools?");
  const fake = [...opencode.last.sessions.values()].at(-1);
  await fake?.reading;
  const inline = JSON.parse(
    opencode.last.env.OPENCODE_CONFIG_CONTENT ?? "{}"
  ) as { mcp?: Record<string, { enabled?: boolean }> };
  return {
    lent: fake?.moxxyTools.includes("mcp__vault__secret_word") === true,
    inline,
  };
}

describeAgentMcpSources("OpenCode", {
  // OpenCode says nothing of how its servers do over ACP.
  reportsStatus: false,
  async chat({ preferMoxxy }) {
    await setMcpSourceChoice("vault", preferMoxxy ? "moxxy" : "agent");
    const { lent, inline } = await chat(["vault"]);
    return { lent, hidden: inline.mcp?.vault?.enabled === false };
  },
});

it("turns off only the servers Moxxy offers, each as a whole entry OpenCode 2 keeps", async () => {
  await setMcpSourceChoice("vault", "moxxy");
  await setMcpSourceChoice("agent-only", "moxxy");

  const { inline } = await chat(["vault", "agent-only"]);

  // OpenCode 2 drops an inline entry that only says it is off (checked with 2.4.2).
  expect(inline).toEqual({
    mcp: { vault: { type: "local", command: ["true"], enabled: false } },
  });
});
