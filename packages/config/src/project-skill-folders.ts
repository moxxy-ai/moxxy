import * as os from 'node:os';
import * as path from 'node:path';
import { moxxyPath, projectFolder, staysInFolder } from '@moxxy/sdk/server';
import type { MoxxyConfig } from './schema.js';

/**
 * A project's settings name skill folders of that project. A folder elsewhere on
 * the computer is the person's to add, in their own settings, so it is left out
 * here and `warn` says so. A settings file the person keeps in the home folder,
 * above their projects, is their own.
 */
export async function withProjectSkillFolders(
  config: MoxxyConfig,
  { file, cwd, warn }: { readonly file: string; readonly cwd: string; readonly warn: (message: string) => void },
): Promise<MoxxyConfig> {
  const project = config.skills && (await projectFolder(path.dirname(file)));
  if (!config.skills || !project) return config;

  const keeps = async (key: string, dir: string): Promise<boolean> => {
    const full = path.resolve(cwd, dir.replace(/^~(?=$|[\\/])/, os.homedir()));
    if (await staysInFolder(project, full)) return true;
    warn(
      `ignoring skills.${key} "${dir}" from ${file}: it is outside the project. ` +
        `To use it, add it to your own settings (${moxxyPath('config.yaml')})`,
    );
    return false;
  };

  const { extraDirs, projectDir, userDir, ...rest } = config.skills;
  const kept: string[] = [];
  for (const dir of extraDirs ?? []) if (await keeps('extraDirs', dir)) kept.push(dir);
  return {
    ...config,
    skills: {
      ...rest,
      ...(extraDirs ? { extraDirs: kept } : {}),
      ...(projectDir !== undefined && (await keeps('projectDir', projectDir)) ? { projectDir } : {}),
      ...(userDir !== undefined && (await keeps('userDir', userDir)) ? { userDir } : {}),
    },
  };
}
