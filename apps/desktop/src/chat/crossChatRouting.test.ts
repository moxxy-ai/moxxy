import { describe, expect, it } from 'vitest';
import { matchHashToken, stripHashToken } from './crossChatRouting';

describe('matchHashToken', () => {
  const sessions = [
    { id: 's1', name: 'Research' },
    { id: 's2', name: 'Coding' },
  ];

  it('matches a # token to another session', () => {
    const m = matchHashToken('hello #Coding world', sessions, 's1');
    expect(m).toEqual({ sessionId: 's2', sessionName: 'Coding', token: 'Coding' });
  });

  it('returns null when no session matches', () => {
    expect(matchHashToken('hello #Unknown world', sessions, 's1')).toBeNull();
  });

  it('returns null when the token matches the current session', () => {
    expect(matchHashToken('hello #Research world', sessions, 's1')).toBeNull();
  });

  it('is case-insensitive', () => {
    const m = matchHashToken('hello #coding world', sessions, 's1');
    expect(m).toEqual({ sessionId: 's2', sessionName: 'Coding', token: 'Coding' });
  });

  it('matches a name with a space', () => {
    const spaced = [
      { id: 's1', name: 'agentA' },
      { id: 's2', name: 'agent B' },
    ];
    const m = matchHashToken('hello #agent B world', spaced, 's1');
    expect(m).toEqual({ sessionId: 's2', sessionName: 'agent B', token: 'agent B' });
  });

  it('prefers the longest matching name', () => {
    const overlapping = [
      { id: 's1', name: 'agent' },
      { id: 's2', name: 'agent B' },
    ];
    const m = matchHashToken('hello #agent B world', overlapping, 's9');
    expect(m).toEqual({ sessionId: 's2', sessionName: 'agent B', token: 'agent B' });
  });
});

describe('stripHashToken', () => {
  it('removes the # token from the draft', () => {
    expect(stripHashToken('hello #Research world', 'Research')).toBe('hello world');
  });

  it('removes the # token with trailing space', () => {
    expect(stripHashToken('#Research hello', 'Research')).toBe('hello');
  });

  it('removes a # token with a space in the name', () => {
    expect(stripHashToken('hello #agent B world', 'agent B')).toBe('hello world');
  });
});