import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { probeInstalledComputerPackage } from './computer-update-runtime.js';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { posixShell } from '@moxxy/vitest-preset/platform';
import { programsStartedFromAppBundle } from './app-bundle.test-support.js';

const fixture=(tools:string[],platform:string) => `export default {
  tools:[${tools.map(name=>`{name:'${name}'}`).join(',')},{name:'computer_status',handler:async()=>({platform:'${platform}',ready:true,permissions:{accessibility:true,screenRecording:true},limitations:[]})}],
  hooks:{onShutdown:async()=>{}}
};`;

async function packageDirectory():Promise<string> {
  const directory=await mkdtemp(join(tmpdir(),'moxxy-runtime-probe-'));
  await mkdir(join(directory,'dist'));
  await writeFile(join(directory,'package.json'),JSON.stringify({type:'module'}));
  return directory;
}

it('probes the installed package in a real process and rejects the previous tool set', async () => {
  const directory=await packageDirectory();
  try {
    await writeFile(join(directory,'dist','index.js'),fixture(['computer_get_app_state'],'win32'));
    await expect(probeInstalledComputerPackage(directory)).resolves.toBeUndefined();
    // The previous tool set, and a helper that does not answer for Windows, are both refused.
    await writeFile(join(directory,'dist','index.js'),fixture(['computer_open'],'win32'));
    await expect(probeInstalledComputerPackage(directory)).rejects.toThrow('previous version retained');
    await writeFile(join(directory,'dist','index.js'),fixture(['computer_get_app_state'],'darwin'));
    await expect(probeInstalledComputerPackage(directory)).rejects.toThrow('previous version retained');
  } finally { await removeDir(directory); }
});

it.skipIf(!posixShell)('probes the package with the app helper on macOS, which has no Dock icon', async () => {
  const directory=await packageDirectory();
  try {
    await writeFile(join(directory,'dist','index.js'),fixture(['computer_get_app_state'],'win32'));
    expect(await programsStartedFromAppBundle(() => probeInstalledComputerPackage(directory))).toEqual(['helper']);
  } finally { await removeDir(directory); }
});
