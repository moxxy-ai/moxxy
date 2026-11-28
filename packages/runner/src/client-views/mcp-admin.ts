import type { McpEntrySource, McpEntryTest, McpSourcesView } from '@moxxy/sdk';
import { RunnerMethod } from '../protocol.js';
import type { ViewContext } from './context.js';

export interface McpServerStatus {
  readonly name: string;
  readonly enabled: boolean;
  readonly connected: boolean;
}
export interface McpAdminClientView {
  /** The chat's agent's own MCP servers that Moxxy also has; null when the chat's agent has none of its own. */
  sources(): Promise<McpSourcesView | null>;
  setSource(name: string, source: McpEntrySource): Promise<void>;
  testServer(name: string): Promise<McpEntryTest>;
  listServers(): Promise<ReadonlyArray<McpServerStatus>>;
  enableAndAttach(name: string): Promise<{ toolNames: ReadonlyArray<string> } | null>;
  detach(name: string): Promise<boolean>;
}

export function makeMcpAdminView(ctx: ViewContext): McpAdminClientView {
  const { peer } = ctx;
  return {
    sources: () => {
      ctx.requireServerProtocol(37, 'MCP source selection');
      return peer.request(RunnerMethod.McpSources);
    },
    setSource: async (name, source) => {
      ctx.requireServerProtocol(37, 'MCP source selection');
      await peer.request(RunnerMethod.McpSetSource, { name, source });
    },
    testServer: (name) => {
      ctx.requireServerProtocol(37, 'MCP connection test');
      return peer.request(RunnerMethod.McpTestServer, { name });
    },
    listServers: () =>
      peer.request<ReadonlyArray<McpServerStatus>>(RunnerMethod.McpListServers),
    enableAndAttach: (name) =>
      peer.request<{ toolNames: ReadonlyArray<string> } | null>(
        RunnerMethod.McpEnableAndAttach,
        { name },
      ),
    detach: (name) => peer.request<boolean>(RunnerMethod.McpDetach, { name }),
  };
}
