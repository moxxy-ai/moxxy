import type { ChannelEntry } from '@moxxy/desktop-ipc-contract';

/** A running process can still be starting. Slack publishes a webhook URL
 * instead of the pairing flag reported by Telegram and Discord. */
export function channelNote({ descriptor, status }: ChannelEntry) {
  if (status.error) return 'Error';
  if (!status.running) return status.configured ? 'Ready' : null;
  if (status.connected === false) return 'Pairing';
  if (status.connected === true) return 'Live';
  if (descriptor.hasWebhookUrl) return status.requestUrl ? 'Live' : 'Connecting';
  if (descriptor.connect && descriptor.connect.kind !== 'instructions') return 'Connecting';
  return 'Live';
}

export function ledState(entry: ChannelEntry): 'failed' | 'running' | 'done' | undefined {
  switch (channelNote(entry)) {
    case 'Error': return 'failed';
    case 'Live': return 'running';
    case 'Ready': return 'done';
    default: return undefined;
  }
}

export function statusLabel(entry: ChannelEntry): string {
  const note = channelNote(entry);
  switch (note) {
    case 'Error': return 'Stopped · error';
    case 'Live': return 'Running';
    case 'Ready': return 'Configured';
    default: return note ?? 'Not configured';
  }
}
