import * as path from 'node:path';
import { loadConfig } from '@moxxy/config';
import { createPluginLoader, discoverPlugins, silentLogger } from '@moxxy/core';
import { moxxyPath } from '@moxxy/sdk/server';
import { isBuiltinPlugin } from '../setup/builtins.js';
import { disabledPackageNames } from '../setup/resolve-plugins-tree.js';

export interface PreloadedPlugins {
  /** Resolves when all of them are loaded. */
  readonly done: Promise<void>;
  /**
   * The process becomes a chat in `cwd`: go on loading by the settings of that
   * chat. False when they switch off a plugin whose code has run here already.
   */
  handOver(cwd: string): Promise<boolean>;
}

/**
 * Load the code of Moxxy's own installed plugins, so that the chat this process
 * becomes finds it in memory. Nothing is registered or started here.
 *
 * Only `@moxxy/` packages from the plugins folder that a chat would load as
 * well: loading a plugin runs its code, and a plugin from someone else, or one
 * that is switched off, must not run in a process that is no chat yet.
 */
export function preloadPlugins(): PreloadedPlugins {
  const folder = moxxyPath('plugins');
  const installed = path.join(folder, 'node_modules');
  const started: string[] = [];
  let switchedOff = switchedOffIn(folder);

  const load = async (): Promise<void> => {
    const manifests = await discoverPlugins({ cwd: folder, logger: silentLogger });
    const loader = createPluginLoader({ cwd: folder });
    for (const manifest of manifests) {
      const { packageName } = manifest;
      const own = packageName.startsWith('@moxxy/') && path.dirname(path.dirname(manifest.packagePath)) === installed;
      if (!own || isBuiltinPlugin(packageName) || (await switchedOff)(packageName)) continue;
      started.push(packageName);
      // One that fails here fails again in the chat, which reports it.
      await loader.load(manifest).catch(() => undefined);
    }
  };

  return {
    done: load().catch(() => undefined),
    async handOver(cwd) {
      switchedOff = switchedOffIn(cwd);
      return !started.some(await switchedOff);
    },
  };
}

/** Says of a plugin whether a chat in `cwd` leaves it alone, by the settings of the machine, the person and the folder. */
async function switchedOffIn(cwd: string): Promise<(packageName: string) => boolean> {
  try {
    const { config } = await loadConfig({ cwd, warn: () => undefined });
    const disabled = new Set(disabledPackageNames(config));
    return (packageName) => disabled.has(packageName);
  } catch {
    // With settings that cannot be read no chat starts, so no plugin is loaded.
    return () => true;
  }
}
