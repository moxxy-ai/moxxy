import { EventEmitter } from 'node:events';
import { Buffer } from 'node:buffer';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { posixShell } from '@moxxy/vitest-preset/platform';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Synthesizer } from '@moxxy/sdk';
import {
  __resetFfmpegProbeForTest,
  audioExtForMime,
  deliverVoiceReply,
  ensureOggOpus,
  resolveVoiceToggle,
  synthesizeReply,
  toSpeech,
  type SynthesizerSource,
  type VoiceReplySink,
} from './voice-reply.js';

beforeEach(() => __resetFfmpegProbeForTest());
afterEach(() => __resetFfmpegProbeForTest());

/** A session whose active synthesizer is `synth` (null = none active). */
function sessionWith(synth: Synthesizer | null): SynthesizerSource {
  return { synthesizers: { tryGetActive: () => synth } };
}

function fakeSynth(
  impl: (text: string) => { audio: Uint8Array; mimeType: string } | Promise<never>,
  name = 'fake',
): Synthesizer {
  return {
    name,
    synthesize: async (text: string) => impl(text) as { audio: Uint8Array; mimeType: string },
  };
}

/**
 * A fake `spawn`: the first arg selects behavior. `-version` probes resolve to
 * `probeOk`; a transcode call pushes `output` to stdout then closes with
 * `transcodeCode` (unless `transcodeThrows`).
 */
function makeSpawn(opts: {
  probeOk?: boolean;
  output?: Buffer;
  transcodeCode?: number;
  transcodeError?: boolean;
}): { spawn: any; calls: string[][] } {
  const calls: string[][] = [];
  const spawn = (cmd: string, args: string[]) => {
    calls.push([cmd, ...args]);
    const child = new EventEmitter() as EventEmitter & {
      stdin: { on: () => void; end: () => void };
      stdout: EventEmitter;
      stderr: EventEmitter;
      kill: () => void;
      killed: boolean;
    };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killed = false;
    child.kill = () => {
      child.killed = true;
    };
    child.stdin = { on: () => {}, end: () => {} };
    const isProbe = args.includes('-version');
    queueMicrotask(() => {
      if (isProbe) {
        child.emit('close', opts.probeOk ? 0 : 1);
        return;
      }
      // transcode
      if (opts.transcodeError) {
        child.emit('error', new Error('spawn ENOENT'));
        return;
      }
      if ((opts.transcodeCode ?? 0) === 0 && opts.output) {
        child.stdout.emit('data', opts.output);
      }
      child.emit('close', opts.transcodeCode ?? 0);
    });
    return child;
  };
  return { spawn, calls };
}

describe('toSpeech — markdown → spoken text, as the app reads it aloud', () => {
  it('turns a fenced code block into the same short aside as the app', () => {
    const out = toSpeech('Here you go:\n```ts\nconst x = 1;\n```\nDone.');
    expect(out).toBe('Here you go: (code block) Done.');
  });

  it('keeps link labels and says an address as a link to its site', () => {
    expect(toSpeech('See [the docs](https://x.y) or https://github.com/moxxy-ai/moxxy now.'))
      .toBe('See the docs or a link to github now.');
    expect(toSpeech('Raport jest tutaj: https://github.com/moxxy-ai/moxxy/pull/692.'))
      .toBe('Raport jest tutaj: link do strony github.');
  });

  it('reads a table row by row, every value with the name of its column', () => {
    expect(toSpeech('| Agent | Wynik |\n|---|---|\n| Claude | 9 z 9 |\n| Codex | 8 z 9 |'))
      .toBe('Claude: Wynik 9 z 9. Codex: Wynik 8 z 9.');
  });

  it('strips emphasis, headings, quotes and bullets', () => {
    const out = toSpeech('# Title\n\n**Bold** and _italic_ and `code`\n\n> quoted\n\n- item one\n- item two');
    expect(out).toBe('Title. Bold and italic and code quoted item one item two.');
  });

  it('turns an image into its alt text', () => {
    expect(toSpeech('![a cat](cat.png)')).toBe('a cat.');
  });
});

describe('audioExtForMime', () => {
  it('maps common mimes', () => {
    expect(audioExtForMime('audio/ogg')).toBe('ogg');
    expect(audioExtForMime('audio/opus')).toBe('ogg');
    expect(audioExtForMime('audio/mpeg')).toBe('mp3');
    expect(audioExtForMime('audio/wav')).toBe('wav');
    expect(audioExtForMime('audio/x-weird')).toBe('audio');
  });
});

describe('synthesizeReply', () => {
  it('returns no-synthesizer when none is active', async () => {
    const r = await synthesizeReply(sessionWith(null), 'hello');
    expect(r).toEqual({ ok: false, reason: 'no-synthesizer' });
  });

  it('returns empty when the reply has no speakable text', async () => {
    const synth = fakeSynth(() => ({ audio: new Uint8Array([1]), mimeType: 'audio/ogg' }));
    const r = await synthesizeReply(sessionWith(synth), '   \n  ');
    expect(r).toEqual({ ok: false, reason: 'empty' });
  });

  it('returns audio on success and cleans markdown before synthesis', async () => {
    let seen = '';
    const synth = fakeSynth((text) => {
      seen = text;
      return { audio: new Uint8Array([9, 9]), mimeType: 'audio/mpeg' };
    });
    const r = await synthesizeReply(sessionWith(synth), 'Hello **world**');
    expect(r).toEqual({ ok: true, audio: new Uint8Array([9, 9]), mimeType: 'audio/mpeg' });
    expect(seen).toBe('Hello world.');
  });

  it('leaves code out of a reply said in a live conversation, as Voice Mode does', async () => {
    let seen = '';
    const synth = fakeSynth((text) => {
      seen = text;
      return { audio: new Uint8Array([1]), mimeType: 'audio/ogg' };
    });
    await synthesizeReply(sessionWith(synth), 'Gotowe:\n```ts\nconst x = 1;\n```\nSprawdź teraz.', { conversation: true });
    expect(seen).toBe('Gotowe: Sprawdź teraz.');
  });

  it('asks the backend for the language the reply is written in', async () => {
    const languages: Array<string | undefined> = [];
    const synth: Synthesizer = {
      name: 'fake',
      synthesize: async (_text, opts) => {
        languages.push(opts?.language);
        return { audio: new Uint8Array([1]), mimeType: 'audio/ogg' };
      },
    };

    await synthesizeReply(sessionWith(synth), 'Cześć! U mnie wszystko dobrze — jestem gotów pomóc. A co u Ciebie?');
    await synthesizeReply(sessionWith(synth), 'Hello! I am doing well and ready to help. How are you?');
    await synthesizeReply(sessionWith(synth), 'Cześć, co słychać?', { language: 'en' });

    expect(languages).toEqual(['pl', 'en', 'en']);
  });

  it('truncates long text at a boundary', async () => {
    let seen = '';
    const synth = fakeSynth((text) => {
      seen = text;
      return { audio: new Uint8Array([1]), mimeType: 'audio/ogg' };
    });
    const long = `${'a'.repeat(50)}. ${'b'.repeat(50)}. ${'c'.repeat(50)}.`;
    await synthesizeReply(sessionWith(synth), long, { maxChars: 60 });
    expect(seen.length).toBeLessThanOrEqual(61);
    expect(seen.endsWith('…')).toBe(true);
  });

  it('never throws when the backend rejects', async () => {
    const synth: Synthesizer = {
      name: 'boom',
      synthesize: async () => {
        throw new Error('tts down');
      },
    };
    const r = await synthesizeReply(sessionWith(synth), 'hi');
    expect(r).toEqual({ ok: false, reason: 'failed', error: 'tts down' });
  });

  it('treats empty audio as a failure', async () => {
    const synth = fakeSynth(() => ({ audio: new Uint8Array(), mimeType: 'audio/ogg' }));
    const r = await synthesizeReply(sessionWith(synth), 'hi');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('failed');
  });
});

describe('ensureOggOpus', () => {
  it('passes ogg/opus through untouched (no ffmpeg spawn)', async () => {
    const { spawn, calls } = makeSpawn({});
    const bytes = new Uint8Array([1, 2, 3]);
    const r = await ensureOggOpus(bytes, 'audio/ogg', { spawnImpl: spawn });
    expect(r).toEqual({ audio: bytes, mimeType: 'audio/ogg', transcoded: false, isOpus: true });
    expect(calls).toHaveLength(0);
  });

  it('transcodes non-opus audio when ffmpeg is present', async () => {
    const output = Buffer.from([7, 7, 7, 7]);
    const { spawn, calls } = makeSpawn({ probeOk: true, output });
    const r = await ensureOggOpus(new Uint8Array([1, 2]), 'audio/mpeg', { spawnImpl: spawn });
    expect(r.isOpus).toBe(true);
    expect(r.transcoded).toBe(true);
    expect(r.mimeType).toBe('audio/ogg');
    expect([...r.audio]).toEqual([7, 7, 7, 7]);
    // probe + transcode.
    expect(calls.length).toBe(2);
    expect(calls[1]).toContain('libopus');
  });

  it('returns the ORIGINAL bytes with isOpus:false when ffmpeg is missing', async () => {
    const { spawn } = makeSpawn({ probeOk: false });
    const bytes = new Uint8Array([5, 6]);
    const r = await ensureOggOpus(bytes, 'audio/mpeg', { spawnImpl: spawn });
    expect(r).toEqual({ audio: bytes, mimeType: 'audio/mpeg', transcoded: false, isOpus: false });
  });

  it('falls back to original bytes when the transcode process fails', async () => {
    const { spawn } = makeSpawn({ probeOk: true, transcodeCode: 1 });
    const bytes = new Uint8Array([5, 6]);
    const r = await ensureOggOpus(bytes, 'audio/mpeg', { spawnImpl: spawn });
    expect(r.isOpus).toBe(false);
    expect(r.audio).toBe(bytes);
  });

  it.skipIf(!posixShell)('uses the ffmpeg the person installed on Windows, by its whole path', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'moxxy-ffmpeg-'));
    const { platform } = process;
    try {
      writeFileSync(path.join(dir, 'ffmpeg.exe'), '#!/bin/sh\n/bin/cat > /dev/null\nprintf opus\n', { mode: 0o755 });
      vi.stubEnv('PATH', dir);
      Object.defineProperty(process, 'platform', { value: 'win32' });

      const r = await ensureOggOpus(new Uint8Array([1, 2]), 'audio/mpeg');

      expect(Buffer.from(r.audio).toString()).toBe('opus');
    } finally {
      Object.defineProperty(process, 'platform', { value: platform });
      vi.unstubAllEnvs();
      removeDirSync(dir);
    }
  });
});

describe('deliverVoiceReply', () => {
  function recordingSink(): { sink: VoiceReplySink; sent: Array<{ meta: unknown; bytes: number[] }> } {
    const sent: Array<{ meta: unknown; bytes: number[] }> = [];
    return {
      sent,
      sink: { send: async (audio, meta) => void sent.push({ meta, bytes: [...audio] }) },
    };
  }

  it('sends a voice note when a synthesizer is active and audio is opus', async () => {
    const synth = fakeSynth(() => ({ audio: new Uint8Array([1, 2]), mimeType: 'audio/ogg' }));
    const { sink, sent } = recordingSink();
    const { spawn } = makeSpawn({});
    const outcome = await deliverVoiceReply(sessionWith(synth), 'hello', sink, { spawnImpl: spawn });
    expect(outcome).toEqual({ status: 'sent', transcoded: false, isVoiceNote: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.meta).toMatchObject({ filename: 'reply.ogg', isVoiceNote: true });
  });

  it('sends plain audio (isVoiceNote:false, mime-named file) when ffmpeg is missing', async () => {
    const synth = fakeSynth(() => ({ audio: new Uint8Array([1]), mimeType: 'audio/mpeg' }));
    const { sink, sent } = recordingSink();
    const { spawn } = makeSpawn({ probeOk: false });
    const outcome = await deliverVoiceReply(sessionWith(synth), 'hi', sink, { spawnImpl: spawn });
    expect(outcome).toEqual({ status: 'sent', transcoded: false, isVoiceNote: false });
    expect(sent[0]!.meta).toMatchObject({ filename: 'reply.mp3', isVoiceNote: false });
  });

  it('skips (does not call the sink) when no synthesizer is active', async () => {
    const { sink, sent } = recordingSink();
    const outcome = await deliverVoiceReply(sessionWith(null), 'hi', sink);
    expect(outcome).toEqual({ status: 'skipped', reason: 'no-synthesizer' });
    expect(sent).toHaveLength(0);
  });

  it('reports a synth failure without calling the sink', async () => {
    const synth: Synthesizer = {
      name: 'boom',
      synthesize: async () => {
        throw new Error('nope');
      },
    };
    const { sink, sent } = recordingSink();
    const outcome = await deliverVoiceReply(sessionWith(synth), 'hi', sink);
    expect(outcome).toEqual({ status: 'failed', reason: 'synth', error: 'nope' });
    expect(sent).toHaveLength(0);
  });

  it('never throws when the sink throws — returns a delivery failure', async () => {
    const synth = fakeSynth(() => ({ audio: new Uint8Array([1]), mimeType: 'audio/ogg' }));
    const sink: VoiceReplySink = {
      send: async () => {
        throw new Error('network down');
      },
    };
    const outcome = await deliverVoiceReply(sessionWith(synth), 'hi', sink);
    expect(outcome).toEqual({ status: 'failed', reason: 'delivery', error: 'network down' });
  });
});

describe('resolveVoiceToggle', () => {
  const base = {
    hasSynthesizer: true,
    delivery: 'a voice note',
    noSynthesizerHint: 'install tts',
  };

  it('toggles on an empty arg', () => {
    expect(resolveVoiceToggle({ ...base, arg: '', enabled: false })).toMatchObject({
      enabled: true,
      persist: true,
    });
    expect(resolveVoiceToggle({ ...base, arg: '', enabled: true })).toMatchObject({
      enabled: false,
      persist: true,
    });
  });

  it('honors explicit on/off', () => {
    expect(resolveVoiceToggle({ ...base, arg: 'on', enabled: false }).enabled).toBe(true);
    expect(resolveVoiceToggle({ ...base, arg: 'off', enabled: true }).enabled).toBe(false);
  });

  it('status never persists and reports current state', () => {
    const r = resolveVoiceToggle({ ...base, arg: 'status', enabled: true });
    expect(r.persist).toBe(false);
    expect(r.enabled).toBe(true);
    expect(r.reply).toContain('ON');
  });

  it('appends install guidance when enabling with no synthesizer', () => {
    const r = resolveVoiceToggle({ ...base, arg: 'on', enabled: false, hasSynthesizer: false });
    expect(r.reply).toContain('install tts');
  });

  it('does not append guidance when turning off', () => {
    const r = resolveVoiceToggle({ ...base, arg: 'off', enabled: true, hasSynthesizer: false });
    expect(r.reply).not.toContain('install tts');
  });
});
