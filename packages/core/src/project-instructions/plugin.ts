import { definePlugin, type Plugin, type ProviderRequest } from '@moxxy/sdk';
import { moxxyHome } from '@moxxy/sdk/server';
import { createProjectInstructions, PROJECT_INSTRUCTIONS_MARKER, type ProjectInstructionsOptions } from './read.js';

/**
 * Adds the chat folder's AGENTS.md / CLAUDE.md to the system text of every
 * native-harness request. Vendor agents (Claude Code, Codex, OpenCode) never
 * reach `onBeforeProviderCall`, so they keep reading these files themselves.
 */
export function buildProjectInstructionsPlugin(opts: ProjectInstructionsOptions = {}): Plugin {
  const instructions = createProjectInstructions({ ...opts, userDir: opts.userDir ?? moxxyHome() });
  return definePlugin({
    name: '@moxxy/project-instructions',
    hooks: {
      onBeforeProviderCall: async (request, ctx) => {
        if (request.system?.includes(PROJECT_INSTRUCTIONS_MARKER)) return request;
        const section = await instructions.read(ctx.cwd);
        return section ? appendSystem(request, section) : request;
      },
    },
  });
}

function appendSystem(request: ProviderRequest, section: string): ProviderRequest {
  return { ...request, system: request.system ? `${request.system}\n\n${section}` : section };
}
