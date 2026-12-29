import { createHash } from 'node:crypto';

/** The key an image is kept under: its bytes, so the same picture shows once and a key names what it shows. */
export function imageKey(base64: string): string {
  return digestKey(createHash('sha256').update(base64, 'base64').digest('hex'));
}

/** The {@link imageKey} of a picture whose bytes' SHA-256 is already known. */
export function digestKey(sha256: string): string {
  return `img:${sha256}`;
}

export function base64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}
