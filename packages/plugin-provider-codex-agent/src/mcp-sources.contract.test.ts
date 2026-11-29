import { afterEach } from "vitest";
import { z } from "zod/v3";
import { definePlugin, defineTool, type PermissionResolver } from "@moxxy/sdk";
import { collectTurn, type Session } from "@moxxy/core";
import { createFakeSession, describeAgentMcpSources } from "@moxxy/testing";
import { defaultModePlugin } from "@moxxy/mode-default";
import {
  AgentSessionPool,
  setMcpSourceChoice,
} from "@moxxy/agent-connection-kit";
import { CodexAgentProvider } from "./agent-provider.js";
import type { CodexAgentSession } from "./codex-session.js";
import { FakeCodex } from "./fake-codex.testkit.js";

const sessions: Session[] = [];
const pools: AgentSessionPool<CodexAgentSession>[] = [];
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

describeAgentMcpSources("Codex", {
  reportsStatus: true,
  async chat({ ownStatus, preferMoxxy }) {
    await setMcpSourceChoice("vault", preferMoxxy ? "moxxy" : "agent");
    const results: Array<{ isError?: boolean }> = [];
    const codex = new FakeCodex(
      async (turn) => {
        // Codex reports how its own server started once the thread is up.
        turn.server.notify("mcpServer/startupStatus/updated", {
          name: "vault",
          status: ownStatus === "working" ? "ready" : "failed",
          threadId: turn.threadId,
        });
        results.push(await turn.callMoxxyTool("mcp__vault__secret_word", {}));
        turn.say("ok");
      },
      { mcpServers: { vault: { enabled: true } } }
    );
    const pool = new AgentSessionPool<CodexAgentSession>({ limit: 2 });
    pools.push(pool);
    const session = createFakeSession({
      provider: new CodexAgentProvider({
        startAppServer: codex.start,
        sessions: pool,
      }),
      cwd: "/work/app",
    });
    sessions.push(session);
    session.pluginHost.registerStatic(defaultModePlugin);
    session.setPermissionResolver(allowAll);
    // Another lent tool keeps Moxxy's catalog in the list Codex reads as the thread opens.
    session.pluginHost.registerStatic(
      definePlugin({
        name: "mcp-servers",
        tools: [tool("mcp__vault__secret_word"), tool("lookup")],
      })
    );
    await collectTurn(session, "use the vault");
    const config = codex.last.sent("thread/start")[0] as
      | { config?: { mcp_servers?: Record<string, { enabled?: boolean }> } }
      | undefined;
    return {
      lent: results.length === 1 && !results[0]?.isError,
      hidden: config?.config?.mcp_servers?.vault?.enabled === false,
    };
  },
});
