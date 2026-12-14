import { ACCOUNT_LIMIT_NEAR_PERCENT, type AgentAccountLimit } from '@moxxy/sdk';
import { z } from 'zod/v3';
import { outsideWorkspace, startCli } from './connection.js';

const bucket = z.object({
  window: z.string().optional(),
  remaining_fraction: z.number().min(0).max(1).optional(),
  reset_time: z.string().optional(),
});
const group = z.object({ name: z.string().optional(), buckets: z.array(bucket).optional() });
const usage = z.object({
  status: z.literal('SUCCESS'),
  command: z.object({ name: z.literal('usage'), data: z.object({ groups: z.array(group) }) }),
});

export function accountLimit(text: string, model: string): AgentAccountLimit | undefined {
  if (!/gemini/i.test(model)) return;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return;
  }
  const parsed = usage.safeParse(raw);
  if (!parsed.success) return;
  const windows = parsed.data.command.data.groups
    .filter(({ name }) => name && /gemini/i.test(name))
    .flatMap(({ buckets }) => buckets ?? [])
    .filter((item) => item.remaining_fraction !== undefined)
    .sort((a, b) => (a.remaining_fraction ?? 1) - (b.remaining_fraction ?? 1));
  const top = windows[0];
  if (!top || top.remaining_fraction === undefined) return;
  const remaining = top.remaining_fraction;
  const usedPercent = Math.min(remaining === 0 ? 100 : 99, Math.round(100 * (1 - remaining)));
  const resetsAt = Date.parse(top.reset_time ?? '');
  const windowMinutes = top.window === 'weekly' ? 10080 : top.window === '5h' ? 300 : undefined;
  return {
    state: remaining === 0 ? 'reached' : usedPercent >= ACCOUNT_LIMIT_NEAR_PERCENT ? 'near' : 'ok',
    usedPercent,
    ...(resetsAt > 0 ? { resetsAt } : {}),
    ...(windowMinutes ? { windowMinutes } : {}),
  };
}

// ACP sends this refusal as a normal message without token usage. The separate usage query can still report 99%.
export function turnLimit(
  reading: AgentAccountLimit | undefined,
  turn: { readonly message: string; readonly hasUsage: boolean },
): AgentAccountLimit | undefined {
  if (turn.hasUsage || !turn.message.trimStart().startsWith('⚠ Individual quota reached.')) return reading;
  return { ...reading, state: 'reached', usedPercent: 100 };
}

// A missing usage report must never turn a completed response into an error.
export async function readLimit(model: string, signal: AbortSignal) {
  if (signal.aborted || !/gemini/i.test(model)) return;
  return outsideWorkspace(async (cwd) => {
    const child = startCli(['usage', '--json'], cwd);
    child.writable.end();
    child.stderr.resume();
    const timer = setTimeout(child.close, 5000);
    signal.addEventListener('abort', child.close, { once: true });
    try {
      let text = '';
      for await (const chunk of child.readable.setEncoding('utf8')) {
        text += chunk;
        if (text.length > 1024 * 1024) return;
      }
      if (await child.closed) return accountLimit(text, model);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', child.close);
      child.close();
    }
  }).catch(() => undefined);
}
