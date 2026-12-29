import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeDir } from '@moxxy/vitest-preset/fs';

/**
 * Runs `work` as the main process of a macOS app would, and returns which
 * programs of the bundle it started, in order: `main` (has a Dock icon) or
 * `helper` (has none). Both are real programs that write down their name and
 * go on as Node.
 */
export async function programsStartedFromAppBundle(work: () => Promise<unknown>): Promise<string[]> {
  const root = mkdtempSync(path.join(tmpdir(), 'app-bundle-'));
  const contents = path.join(root, 'My App.app', 'Contents');
  const main = path.join(contents, 'MacOS', 'My App');
  const helper = path.join(contents, 'Frameworks', 'My App Helper.app', 'Contents', 'MacOS', 'My App Helper');
  const log = path.join(root, 'started.log');
  for (const [name, file] of Object.entries({ main, helper })) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `#!/bin/sh\necho ${name} >> "${log}"\nexec "${process.execPath}" "$@"\n`);
    chmodSync(file, 0o755);
  }
  const { execPath, platform } = process;
  const runAs = (as: { execPath: string; platform: NodeJS.Platform }): void => {
    process.execPath = as.execPath;
    Object.defineProperty(process, 'platform', { value: as.platform, configurable: true });
  };
  try {
    runAs({ execPath: main, platform: 'darwin' });
    await work();
    return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  } finally {
    runAs({ execPath, platform });
    await removeDir(root);
  }
}
