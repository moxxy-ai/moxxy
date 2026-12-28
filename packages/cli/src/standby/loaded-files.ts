import { statSync } from 'node:fs';
import nodeModule from 'node:module';
import { fileURLToPath } from 'node:url';

export interface LoadedFiles {
  /** Whether any file this process runs has another version on disk now, or is gone. */
  changed(): boolean;
  /** Record no more files. */
  stop(): void;
}

/**
 * Remember which version of each file this process loads from now on, plus the
 * files in `already`. A module stays in memory as it was when it was loaded, so
 * this is how a process that waited learns whether its code is still current.
 *
 * Throws on Node 23.0 to 23.4, which have no `registerHooks`: no process waits
 * for a chat there. Imported by name, it would keep the whole CLI from starting.
 */
export function trackLoadedFiles(already: ReadonlyArray<string>): LoadedFiles {
  const { registerHooks } = nodeModule as Partial<typeof nodeModule>;
  if (!registerHooks) throw new Error(`Node ${process.version} cannot tell which files it loads: it has no module.registerHooks`);
  const versions = new Map(already.map((file) => [file, versionOf(file)]));
  const hooks = registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith('file:')) {
        const file = fileURLToPath(url);
        // Before the read: a write in between then counts as a change.
        versions.set(file, versionOf(file));
      }
      return nextLoad(url, context);
    },
  });
  return {
    changed: () => [...versions].some(([file, version]) => version === null || versionOf(file) !== version),
    stop: () => hooks.deregister(),
  };
}

function versionOf(file: string): string | null {
  const stat = statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') : null;
}
