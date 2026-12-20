/**
 * Turning a raw error into the report the person sees and GlitchTip gets:
 * the error's text and every path on the computer must be gone, only frames
 * in Moxxy's own bundle stay.
 */

import { describe, expect, it } from 'vitest';
import { MAX_ERROR_REPORT_FRAMES, parseErrorReport } from '@moxxy/desktop-ipc-contract/error-report';
import { buildCrashReport, buildErrorReport, type ReportContext } from './error-report';

const ctx: ReportContext = {
  appVersion: '0.54.1',
  platform: 'darwin',
  arch: 'arm64',
  environment: 'production',
  bundleRoot: '/Applications/MoxxyAI Workspaces.app/Contents/Resources/app.asar',
  now: () => new Date('2026-12-18T10:00:00.000Z'),
};

const SECRET = 'please summarise /Users/test-user/Documents/umowa.pdf for anna@example.com';

describe('buildErrorReport', () => {
  it('keeps the error type and the frames in Moxxy code, and drops its text and every path outside the bundle', () => {
    const stack = [
      `TypeError: ${SECRET}`,
      '    at ChatView (http://127.0.0.1:61234/assets/index-3f2a.js?v=2:12:4031)',
      '    at /Users/test-user/projects/other/dist/helper.js:5:1',
      '    at async runTurn (/Applications/MoxxyAI Workspaces.app/Contents/Resources/app.asar/dist-electron/main/index.js:900:17)',
      '    at node:internal/process/task_queues:95:5',
    ].join('\n');

    const report = buildErrorReport({ name: 'TypeError', message: SECRET, stack }, 'renderer', ctx);

    expect(report).not.toBeNull();
    expect(report!.errorType).toBe('TypeError');
    expect(report!.frames).toEqual([
      { file: 'app:///dist/assets/index-3f2a.js', function: 'ChatView', line: 12, column: 4031 },
      { file: 'app:///dist-electron/main/index.js', function: 'async runTurn', line: 900, column: 17 },
    ]);
    const sent = JSON.stringify(report);
    for (const leak of ['umowa', 'test-user', 'anna@', 'Applications', '127.0.0.1', 'node:internal']) {
      expect(sent, leak).not.toContain(leak);
    }
    expect(parseErrorReport(report).ok).toBe(true);
  });

  it('maps a hot-updated bundle and Windows paths the same way', () => {
    const root = 'C:\\Users\\test-user\\AppData\\Roaming\\MoxxyAI Workspaces\\app\\0.54.1';
    const stack = `Error: x\n    at load (${root}\\dist-electron\\main\\index.js:10:2)\n    at file:///C:/Users/test-user/AppData/Roaming/MoxxyAI%20Workspaces/app/0.54.1/dist/assets/a.js:3:9`;
    const report = buildErrorReport({ name: 'Error', stack }, 'main', { ...ctx, platform: 'win32', arch: 'x64', bundleRoot: root });
    expect(report!.frames.map((frame) => frame.file)).toEqual(['app:///dist-electron/main/index.js', 'app:///dist/assets/a.js']);
  });

  it('drops dev-server files outside the app and odd function names', () => {
    const stack = [
      'Error: x',
      '    at http://localhost:5173/@fs/Users/test-user/node_modules/react.js:1:1',
      '    at http://localhost:5173/node_modules/.vite/deps/react.js:2:2',
      '    at fn("secret") (http://localhost:5173/src/App.tsx?t=17:3:3)',
    ].join('\n');
    const report = buildErrorReport({ name: 'Error', stack }, 'renderer', { ...ctx, environment: 'development' });
    expect(report!.frames).toEqual([{ file: 'app:///dist/src/App.tsx', line: 3, column: 3 }]);
  });

  it('keeps only a short error type and code', () => {
    expect(buildErrorReport({ name: 'Error: /Users/test-user' }, 'main', ctx)!.errorType).toBe('Error');
    expect(buildErrorReport({ name: 'SystemError', code: 'ENOENT' }, 'main', ctx)!.errorCode).toBe('ENOENT');
    expect(buildErrorReport({ name: 'Error', code: 'open /Users/test-user' }, 'main', ctx)!.errorCode).toBeUndefined();
    expect(buildErrorReport({}, 'main', ctx)!.errorType).toBe('Error');
  });

  it('keeps the innermost frames up to the cap', () => {
    const line = '    at f (/Applications/MoxxyAI Workspaces.app/Contents/Resources/app.asar/dist-electron/main/index.js:1:1)';
    const stack = ['Error: x', ...Array.from({ length: MAX_ERROR_REPORT_FRAMES + 10 }, () => line)].join('\n');
    expect(buildErrorReport({ stack }, 'main', ctx)!.frames).toHaveLength(MAX_ERROR_REPORT_FRAMES);
  });

  it('makes no report on a system the contract does not know', () => {
    expect(buildErrorReport({ name: 'Error' }, 'main', { ...ctx, platform: 'freebsd' })).toBeNull();
    expect(buildErrorReport({ name: 'Error' }, 'main', { ...ctx, arch: 'ia32' })).toBeNull();
  });
});

describe('buildCrashReport', () => {
  it('describes a process that ended by its reason only', () => {
    const report = buildCrashReport({ errorType: 'render-process-gone', reason: 'oom' }, 'renderer', ctx);
    expect(report).toMatchObject({ kind: 'crash', errorType: 'render-process-gone', errorCode: 'oom', process: 'renderer', frames: [] });
    expect(parseErrorReport(report).ok).toBe(true);
  });
});

it('never promotes an arbitrary plugin name or code to diagnostic metadata', () => {
  const report = buildErrorReport({name:'PrivateName',code:'PrivateCode'},'main',ctx);
  expect(report?.errorType).toBe('Error');
  expect(report?.errorCode).toBeUndefined();
});
