import * as baileys from '@whiskeysockets/baileys';
import { describe, expect, it } from 'vitest';
import { createWhatsAppAuthState, type WhatsAppAuthStorage } from './auth-state.js';
import { baileysAuthBridge, type BaileysModule } from './baileys-socket.js';
import { gateInboundMessage, type GateState } from './message-gate.js';
import type { WaMessageKey } from './socket.js';

/**
 * The real library, no connection. Every other suite fakes Baileys, so a new
 * major that renames an export or addresses people differently passes them all.
 */
const real = baileys as unknown as BaileysModule;

const OWNER = '15550000000@s.whatsapp.net';
const OWNER_LID = '900000000000001@lid';
const FRIEND = '15551111111@s.whatsapp.net';
const FRIEND_LID = '900000000000002@lid';

function memStorage(): WhatsAppAuthStorage {
  const map = new Map<string, string>();
  return {
    read: async (key) => map.get(key) ?? null,
    write: async (key, value) => void map.set(key, value),
    delete: async (key) => void map.delete(key),
    clear: async () => map.clear(),
  };
}

/** The key Baileys gives the channel for a message stanza from the server. */
function keyOf(attrs: Record<string, string>): WaMessageKey {
  return baileys.decodeMessageNode(
    { tag: 'message', attrs: { id: 'ID1', t: '1', type: 'text', ...attrs }, content: undefined },
    '15550000000:7@s.whatsapp.net',
    '900000000000001:7@lid',
  ).fullMessage.key;
}

const state: GateState = {
  ownJids: new Set([OWNER, OWNER_LID]),
  allowedJids: new Set([OWNER, FRIEND]),
  isOwnSend: () => false,
};
const gate = (key: WaMessageKey) => gateInboundMessage(state, 'notify', { key, message: { conversation: 'hi' } });

describe('the installed Baileys', () => {
  it('exports what the adapter calls', () => {
    expect(real.makeWASocket).toBeTypeOf('function');
    expect(real.downloadMediaMessage).toBeTypeOf('function');
    expect(baileysAuthBridge(real).reviveAppStateSyncKey).toBeTypeOf('function');
  });

  it('gets its credentials and binary keys back from our store unchanged', async () => {
    const storage = memStorage();
    const first = await createWhatsAppAuthState(storage, baileysAuthBridge(real));
    const syncKey = { keyData: new Uint8Array([1, 2, 3]), timestamp: 5 };
    await first.saveCreds();
    await first.state.keys.set({
      session: { '15551111111.0': new Uint8Array([4, 5]) },
      'app-state-sync-key': { AAAA: syncKey },
    });

    const again = await createWhatsAppAuthState(storage, baileysAuthBridge(real));
    expect(JSON.stringify(again.state.creds, baileys.BufferJSON.replacer)).toBe(
      JSON.stringify(first.state.creds, baileys.BufferJSON.replacer),
    );
    const session = (await again.state.keys.get('session', ['15551111111.0']))['15551111111.0'] as Uint8Array;
    expect([...session]).toEqual([4, 5]);
    const revived = (await again.state.keys.get('app-state-sync-key', ['AAAA']))['AAAA'] as { keyData: Uint8Array };
    expect([...revived.keyData]).toEqual([1, 2, 3]);
  });
});

describe('who Baileys says a message is from', () => {
  it.each([
    ['by number', { from: '15550000000:3@s.whatsapp.net', recipient: OWNER }],
    ['by LID', { from: '900000000000001:3@lid', recipient: OWNER_LID, sender_pn: OWNER }],
  ])("lets the owner's Note to Self through, addressed %s", (_how, attrs) => {
    expect(gate(keyOf(attrs))).toMatchObject({ ok: true, kind: 'text' });
  });

  it.each([
    ['by number', { from: '15550000000:3@s.whatsapp.net', recipient: FRIEND }],
    ['by LID', { from: '900000000000001:3@lid', recipient: FRIEND_LID, sender_pn: OWNER, peer_recipient_pn: FRIEND }],
  ])('drops what the owner writes to somebody else, addressed %s', (_how, attrs) => {
    expect(gate(keyOf(attrs))).toEqual({ ok: false, reason: 'own message in a foreign chat' });
  });

  it('lets an allow-listed number through under its LID, and nobody else', () => {
    expect(gate(keyOf({ from: FRIEND_LID, sender_pn: FRIEND }))).toMatchObject({ ok: true, jid: FRIEND_LID });
    expect(gate(keyOf({ from: '900000000000009@lid', sender_pn: '15559999999@s.whatsapp.net' })).ok).toBe(false);
    expect(gate(keyOf({ from: '900000000000009@lid' })).ok).toBe(false);
  });
});
