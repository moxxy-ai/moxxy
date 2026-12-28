import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { opencodeAcpLaunch, opencodeServesApiBesideAcp, opencodeTarget } from './executable.js';

describe('starting the person OpenCode without a shell', () => {
  it('runs what PATH finds as it is on macOS and Linux', () => {
    expect(opencodeTarget('opencode', { platform: 'darwin', find: () => '/opt/homebrew/bin/opencode' })).toEqual({
      kind: 'direct',
      command: '/opt/homebrew/bin/opencode',
    });
  });

  it('runs opencode.exe as it is on Windows', () => {
    const exe = 'C:\\Users\\me\\scoop\\shims\\opencode.exe';
    expect(opencodeTarget('opencode', { platform: 'win32', find: () => exe })).toEqual({ kind: 'direct', command: exe });
  });

  it('starts the opencode.exe behind the npm .cmd shim on Windows', () => {
    const shim = 'C:\\Users\\me\\AppData\\Roaming\\npm\\opencode.cmd';
    const exe = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\opencode-ai\\bin\\opencode.exe';
    expect(opencodeTarget('opencode', { platform: 'win32', find: () => shim, exists: (file) => file === exe })).toEqual({
      kind: 'direct',
      command: exe,
    });
  });

  it('starts the opencode.exe behind the npm shim of OpenCode 2, which npm installs as @opencode/cli', () => {
    const shim = 'C:\\Users\\me\\AppData\\Roaming\\npm\\opencode.cmd';
    const exe = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@opencode\\cli\\bin\\opencode.exe';
    expect(opencodeTarget('opencode', { platform: 'win32', find: () => shim, exists: (file) => file === exe })).toEqual({
      kind: 'direct',
      command: exe,
    });
  });

  it('says what to do when the shim leads nowhere', () => {
    expect(() => opencodeTarget('opencode', { platform: 'win32', find: () => 'C:\\npm\\opencode.cmd', exists: () => false })).toThrow(
      /reinstall OpenCode/,
    );
  });

  it('says how to install OpenCode when it is not found', () => {
    expect(() => opencodeTarget('opencode', { find: () => null })).toThrow(/OPENCODE_EXECUTABLE/);
  });
});

describe('the OpenCode Moxxy starts for a conversation', () => {
  it('serves its HTTP API on a port Moxxy picked, behind a password only Moxxy knows, with background subagents on', () => {
    const launch = opencodeAcpLaunch({ server: { port: 4321, password: 'secret' }, inherited: {} });

    expect(launch.args).toEqual(['acp', '--port', '4321', '--hostname', '127.0.0.1']);
    expect(launch.env).toEqual({
      OPENCODE_SERVER_USERNAME: 'opencode',
      OPENCODE_SERVER_PASSWORD: 'secret',
      OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS: 'true',
    });
    expect(launch.api).toEqual({ url: 'http://127.0.0.1:4321', authorization: `Basic ${Buffer.from('opencode:secret').toString('base64')}` });
  });

  it('keeps background subagents off when the person turned them off', () => {
    const launch = opencodeAcpLaunch({ server: { port: 4321, password: 'secret' }, inherited: { OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS: 'false' } });

    expect(launch.env.OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS).toBe('false');
  });

  it('adds its own settings to those of the restart that asks before changes', () => {
    const launch = opencodeAcpLaunch({ server: { port: 1, password: 'p' }, inherited: {}, env: { OPENCODE_CONFIG_CONTENT: '{}' } });

    expect(launch.env).toMatchObject({ OPENCODE_CONFIG_CONTENT: '{}', OPENCODE_SERVER_PASSWORD: 'p' });
  });

  it("leaves Moxxy's own variables out, since OpenCode's shared background server keeps them after Moxxy quits", async () => {
    const added = {
      MOXXY_HOME: '/tmp/moxxy-home',
      MOXXY_BROWSER_BRIDGE_TOKEN: 'bridge-secret',
      MOXXY_RUNNER_SOCKET: '/tmp/serve.sock',
      ELECTRON_RUN_AS_NODE: '1',
    };
    // As in Moxxy: OpenCode inherits this process's whole environment.
    const inherited = { ...process.env, ...added };
    const launch = opencodeAcpLaunch({ inherited });

    expect(launch.env).toMatchObject({ MOXXY_BROWSER_BRIDGE_TOKEN: undefined, MOXXY_RUNNER_SOCKET: undefined, ELECTRON_RUN_AS_NODE: undefined });
    // What a started process really gets: the variables are gone, PATH and MOXXY_HOME stay.
    const seen = await new Promise<Record<string, string>>((resolve, reject) => {
      const child = spawn(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.env))'], { env: { ...inherited, ...launch.env } });
      let out = '';
      child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')));
      child.once('error', reject);
      child.once('close', () => resolve(JSON.parse(out) as Record<string, string>));
    });
    expect(seen.PATH).toBe(process.env.PATH);
    expect(seen.MOXXY_HOME).toBe('/tmp/moxxy-home');
    expect(Object.keys(seen).filter((key) => key.startsWith('MOXXY_') && key !== 'MOXXY_HOME')).toEqual([]);
    expect(seen.ELECTRON_RUN_AS_NODE).toBeUndefined();
  });

  it('starts OpenCode 2 with `acp` alone, which takes no port', () => {
    const launch = opencodeAcpLaunch({ inherited: {} });

    expect(launch.args).toEqual(['acp']);
    expect(launch.env).toEqual({ OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS: 'true' });
    expect(launch.api).toBeUndefined();
  });

  it("gives OpenCode 2 Moxxy's plugin beside the person's inline settings, or those of the restart that asks before changes", () => {
    const plugin = { package: '/cache/plugin', options: { port: 4321, token: 'secret', outputLimit: 8192 } };
    const inherited = { OPENCODE_CONFIG_CONTENT: '{"model":"openai/gpt-6-luna","plugins":["their-own"]}' };
    const config = (env?: Record<string, string>) => JSON.parse(String(opencodeAcpLaunch({ plugin, inherited, ...(env ? { env } : {}) }).env.OPENCODE_CONFIG_CONTENT)) as unknown;

    expect(config()).toEqual({ model: 'openai/gpt-6-luna', plugins: ['their-own', plugin] });
    expect(config({ OPENCODE_CONFIG_CONTENT: '{"agent":{}}' })).toEqual({ agent: {}, plugins: [plugin] });
  });
});

describe('which OpenCode serves its HTTP API beside ACP', () => {
  it('is OpenCode 1, which takes --port and --hostname for it', () => {
    expect(opencodeServesApiBesideAcp('1.19.4')).toBe(true);
  });

  it('is not OpenCode 2, nor one whose version could not be read, since `acp` alone starts on both', () => {
    expect(opencodeServesApiBesideAcp('2.0.22')).toBe(false);
    expect(opencodeServesApiBesideAcp(null)).toBe(false);
  });
});
