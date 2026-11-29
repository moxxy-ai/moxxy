import type { McpSourcesView } from '@moxxy/sdk';
import { mcpAddServerParamsSchema, mcpNamedEntrySchema, mcpSourceParamsSchema, mcpDetachParamsSchema, mcpEnableAndAttachParamsSchema } from '../protocol.js';
import type { HandlerContext } from './context.js';

// MCP (delegates to session.mcpAdmin if the plugin is loaded). All degrade
// cleanly when no MCP-admin plugin is loaded: list → [], the rest throw a
// clear "not available" error.

export async function handleMcpListServers(ctx: HandlerContext): Promise<unknown[]> {
  const admin = ctx.session.mcpAdmin;
  if (!admin) return [];
  return [...(await admin.listServers())];
}

export async function handleMcpEnableAndAttach(
  ctx: HandlerContext,
  raw: unknown,
): Promise<{ toolNames: ReadonlyArray<string> } | null> {
  const params = mcpEnableAndAttachParamsSchema.parse(raw);
  const admin = ctx.session.mcpAdmin;
  if (!admin) throw new Error('mcp admin not available on this runner');
  return admin.enableAndAttach(params.name);
}

export async function handleMcpDetach(ctx: HandlerContext, raw: unknown): Promise<boolean> {
  const params = mcpDetachParamsSchema.parse(raw);
  const admin = ctx.session.mcpAdmin;
  if (!admin) throw new Error('mcp admin not available on this runner');
  return admin.detach(params.name);
}

/** The chat's agent's say over MCP servers it has itself, when it is a vendor agent that has any. */
function activeSources(ctx: HandlerContext) {
  const active = ctx.session.providers.getActiveName();
  return ctx.session.providers.list().find((provider) => provider.name === active)?.mcpSources;
}

export async function handleMcpSources(ctx: HandlerContext): Promise<McpSourcesView | null> {
  const sources = activeSources(ctx);
  const admin = ctx.session.mcpAdmin;
  if (!sources || !admin) return null;
  const names = (await admin.listServers()).map((server) => server.name);
  const { session } = ctx;
  const choices = await sources.list({ cwd: session.cwd, names, tools: session.tools.list(), sessionId: session.id });
  return { agent: sources.agent, choices };
}

export async function handleMcpSetSource(ctx: HandlerContext, raw: unknown) {
  const { name, source } = mcpSourceParamsSchema.parse(raw);
  const sources = activeSources(ctx);
  if (!sources) throw new Error('This chat’s agent has no MCP servers of its own: the choice is unavailable.');
  await sources.set(name, source);
  return {};
}

export async function handleMcpTestServer(ctx: HandlerContext, raw: unknown) {
  const { name } = mcpNamedEntrySchema.parse(raw);
  const admin = ctx.session.mcpAdmin;
  if (!admin?.testServer) throw new Error('MCP connection test unavailable.');
  return admin.testServer(name);
}

export async function handleMcpAddServer(ctx: HandlerContext, raw: unknown) {
  const { entry } = mcpAddServerParamsSchema.parse(raw);
  const admin = ctx.session.mcpAdmin;
  if (!admin?.addServer) throw new Error('Adding an MCP server is unavailable.');
  return admin.addServer(entry);
}
