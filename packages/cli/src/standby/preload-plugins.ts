import * as path from 'node:path';
import { loadDisabledPackageNames } from '@moxxy/config';
import { createPluginLoader, discoverPlugins, silentLogger } from '@moxxy/core';
import { moxxyPath } from '@moxxy/sdk/server';

/**
 * Load the code of Moxxy's own installed plugins, so that the chat this process
 * becomes finds it in memory. Nothing is registered or started here.
 *
 * Only `@moxxy/` packages from the plugins folder: loading a plugin runs its
 * code, and a plugin from someone else, or one the person switched off, must not
 * run in a process that is no chat yet. The chat loads those itself.
 */
export async function preloadPlugins(): Promise<void> {
  const installed = moxxyPath('plugins', 'node_modules');
  const [manifests, disabled] = await Promise.all([
    discoverPlugins({ cwd: moxxyPath('plugins'), logger: silentLogger }),
    loadDisabledPackageNames(),
  ]);
  const loader = createPluginLoader({ cwd: moxxyPath('plugins') });
  for (const manifest of manifests) {
    const own = manifest.packageName.startsWith('@moxxy/') && path.dirname(path.dirname(manifest.packagePath)) === installed;
    if (!own || disabled.has(manifest.packageName)) continue;
    // One that fails here fails again in the chat, which reports it.
    await loader.load(manifest).catch(() => undefined);
  }
}
