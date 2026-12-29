import { readFile } from 'node:fs/promises';
import { defaultSchedulesFile } from '@moxxy/plugin-scheduler';
import { moxxyPath } from '@moxxy/sdk/server';
import { z } from 'zod/v3';

const jobList = z.array(z.object({ enabled: z.boolean().default(true), ownerSessionId: z.string().optional() }));

/**
 * The chats with a schedule or a webhook of their own, which only their own process
 * runs. Rejects when that cannot be told. The files are read directly, because a store
 * would repair a damaged one and answer that there is no job.
 */
export async function chatsWithJobs(): Promise<ReadonlySet<string>> {
  const jobs = [
    ...(await jobsIn(defaultSchedulesFile(), 'schedules')),
    ...(await jobsIn(moxxyPath('webhooks.json'), 'triggers')),
  ];
  return new Set(jobs.flatMap(({ enabled, ownerSessionId }) => (enabled && ownerSessionId ? [ownerSessionId] : [])));
}

async function jobsIn(file: string, list: 'schedules' | 'triggers'): Promise<z.infer<typeof jobList>> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  return jobList.parse(z.record(z.unknown()).parse(JSON.parse(raw))[list]);
}
