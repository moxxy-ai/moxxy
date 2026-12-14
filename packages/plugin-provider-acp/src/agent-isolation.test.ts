import { describe, expect, it } from 'vitest';
import { AcpAgentProvider, acpSessions } from './agent-provider.js';
import { OPENCODE_AGENT } from './agents.js';

describe('connections sharing ACP', () => {
  it('keeps conversations and sign-out separate even when switching providers in the same folder', () => {
    expect(acpSessions('opencode')).toBe(acpSessions());
    expect(acpSessions('antigravity')).not.toBe(acpSessions());
    expect(acpSessions('antigravity')).toBe(acpSessions('antigravity'));
  });
  it('never launches OpenCode for a different agent with no launcher', () => {
    const agent = { ...OPENCODE_AGENT, providerId: 'other', label: 'Other' };
    expect(() => new AcpAgentProvider({ agent })).toThrow(/Other.*launcher/);
  });
});
