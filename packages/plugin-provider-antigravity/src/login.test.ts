import { describe, expect, it } from 'vitest';
import { authorizationUrl, loginCode, googleEnvironment } from './login.js';

const callback = 'https://antigravity.google/oauth-callback';
const authorize = 'https://accounts.google.com/o/oauth2/auth?redirect_uri=' + encodeURIComponent(callback) + '&response_type=code&state=state1';

describe('Google sign-in through agy', () => {
  it('only opens the Google code flow and accepts a code for that same request', () => {
    expect(authorizationUrl(authorize)?.href).toBe(authorize);
    for (const bad of [authorize.replace('google.com', 'google.com.example.org'), authorize + '&state=other',
      authorize.replace('antigravity.google', 'example.org'), authorize.replace('https:', 'http:'), authorize + '#extra']) {
      expect(authorizationUrl(bad)).toBeUndefined();
    }
    const url = new URL(authorize);
    expect(loginCode(url, '4/test-auth.code')).toBe('4/test-auth.code');
    expect(loginCode(url, callback + '?code=the-code&state=state1')).toBe('the-code');
    for (const bad of ['one\ntwo', callback + '?code=1&state=other', callback + '?state=state1&code=1&code=2',
      callback + '?state=state1&code=1%0A2', 'https://example.org/?state=state1&code=x']) {
      expect(loginCode(url, bad)).toBeUndefined();
    }
  });
  it('keeps API billing credentials and Moxxy secrets out of the OAuth agent', () => {
    const inherited = { PATH: '/bin', MOXXY_HOME: '/qa', MOXXY_SESSION_ID: 'session', GEMINI_API_KEY: 'key',
      Google_Api_Key: 'key', GOOGLE_GENAI_USE_VERTEXAI: '1', AGY_ADC_AUTH: 'true', ELECTRON_RUN_AS_NODE: '1' };
    const env = googleEnvironment(inherited);
    expect(env).toMatchObject({ PATH: '/bin', MOXXY_HOME: '/qa' });
    expect(Object.values(env)).not.toContain('key');
    expect(env.AGY_ADC_AUTH).toBeUndefined();
    expect(env.MOXXY_SESSION_ID).toBeUndefined();
    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(inherited.GEMINI_API_KEY).toBe('key');
  });
});

it('overrides matching inherited secrets when the SDK merges spawn options', () => {
  const parent = { GOOGLE_API_KEY: 'billing', MOXXY_SESSION_ID: 'sid' };
  const child = { ...parent, ...googleEnvironment(parent) };
  expect(child.GOOGLE_API_KEY).toBeUndefined();
  expect(child.MOXXY_SESSION_ID).toBeUndefined();
});

it('keeps a temporary project outside the Google process scratch space on Unix and Windows', async () => {
  const { agentEnvironment } = await import('./connection.js');
  const dir = '/tmp/agent-123';
  const env = agentEnvironment(dir);
  expect(env).toMatchObject({ TMPDIR: dir, TMP: dir, TEMP: dir });
  expect(process.env.TMPDIR).not.toBe(dir);
  expect(env.GOOGLE_API_KEY).toBeUndefined();
});
