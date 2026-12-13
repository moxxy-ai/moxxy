/**
 * Where shared work lives between launches: one JSON file next to the
 * desktop prefs, written whole and atomically. A file that cannot be read
 * starts the list empty rather than stopping the app.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createMutex } from '@moxxy/sdk';
import { moxxyHome, writeFileAtomic } from '@moxxy/sdk/server';
import type { SharedWork } from '@moxxy/desktop-ipc-contract';

const VERSION = 1;

export function defaultSharedWorkPath(): string {
  return path.join(moxxyHome(), 'desktop', 'shared-work.json');
}

export class SharedWorkStore {
  private readonly lock = createMutex();

  constructor(private readonly file: string = defaultSharedWorkPath()) {}

  async load(): Promise<SharedWork[]> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch {
      return [];
    }
    try {
      const parsed = JSON.parse(raw) as { works?: unknown };
      return Array.isArray(parsed.works) ? parsed.works.filter(isWork) : [];
    } catch {
      return [];
    }
  }

  save(works: ReadonlyArray<SharedWork>): Promise<void> {
    return this.lock.run(() => writeFileAtomic(this.file, JSON.stringify({ version: VERSION, works })));
  }
}

function isWork(value: unknown): value is SharedWork {
  if (typeof value !== 'object' || value === null) return false;
  const w = value as Partial<SharedWork>;
  return typeof w.id === 'string' && typeof w.deskId === 'string' && Array.isArray(w.steps) && typeof w.lead === 'object';
}
