import { afterEach, describe, expect, it, vi } from 'vitest';
import { audioToPcm16, isEmptyRecordingContainer, pcm16Peak, uint8ArrayToBase64 } from './pcm16.js';

/** Build a PCM16 LE byte buffer from signed 16-bit samples. */
function pcm(samples: number[]): Uint8Array {
  const buf = new Int16Array(samples);
  return new Uint8Array(buf.buffer);
}

describe('pcm16Peak', () => {
  it('reports 0 for a fully silent buffer (the mic-access failure case)', () => {
    expect(pcm16Peak(pcm([0, 0, 0, 0]))).toBe(0);
  });

  it('reports near 1 for a full-scale sample', () => {
    expect(pcm16Peak(pcm([0, 32767, -1234]))).toBeCloseTo(1, 2);
  });

  it('stays below the 0.005 silence threshold for dither-level noise', () => {
    // A handful of ±1..±50 samples — what a denied/muted mic effectively yields.
    expect(pcm16Peak(pcm([1, -2, 3, -1, 50, -10]))).toBeLessThan(0.005);
  });

  it('rises above the silence threshold for audible speech-level samples', () => {
    // ~ -30 dBFS — quiet but clearly present speech.
    expect(pcm16Peak(pcm([1000, -1200, 800]))).toBeGreaterThan(0.005);
  });

  it('handles an empty buffer without throwing', () => {
    expect(pcm16Peak(new Uint8Array(0))).toBe(0);
  });
});

describe('uint8ArrayToBase64', () => {
  /** Decode a base64 string back to bytes, independent of the encoder. */
  function fromBase64(b64: string): Uint8Array {
    return Uint8Array.from(Buffer.from(b64, 'base64'));
  }

  it('encodes an empty buffer to an empty string', () => {
    expect(uint8ArrayToBase64(new Uint8Array(0))).toBe('');
  });

  it('round-trips a small buffer byte-for-byte', () => {
    const bytes = new Uint8Array([0, 1, 2, 254, 255, 128, 127]);
    expect(fromBase64(uint8ArrayToBase64(bytes))).toEqual(bytes);
  });

  it('round-trips a buffer larger than one 0x8000 chunk (exercises the partial trailing chunk)', () => {
    // 0x8001 bytes => one full CHUNK + a 1-byte final chunk, the slicing edge
    // the chunker exists to get right.
    const n = 0x8000 + 1;
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = (i * 31 + 7) & 0xff;
    expect(fromBase64(uint8ArrayToBase64(bytes))).toEqual(bytes);
  });

  it('round-trips an exact multiple of the chunk size (no trailing partial chunk)', () => {
    const n = 0x8000 * 2;
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = (i * 13) & 0xff;
    expect(fromBase64(uint8ArrayToBase64(bytes))).toEqual(bytes);
  });

  it('encodes a subarray view honoring byteOffset/byteLength', () => {
    const backing = new Uint8Array([9, 9, 1, 2, 3, 9, 9]);
    const view = backing.subarray(2, 5); // [1,2,3]
    expect(fromBase64(uint8ArrayToBase64(view))).toEqual(new Uint8Array([1, 2, 3]));
  });
});

/** The ~110-byte WebM MediaRecorder emits when stopped before the first audio
 *  packet: EBML header + Segment/Info/Tracks, no Cluster element. */
function headerOnlyWebm(): Uint8Array {
  const bytes = new Uint8Array(110);
  bytes.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  bytes.set([0x77, 0x65, 0x62, 0x6d], 20); // 'webm'
  return bytes;
}

function webmWithCluster(): Uint8Array {
  const bytes = headerOnlyWebm();
  bytes.set([0x1f, 0x43, 0xb6, 0x75], 100); // Cluster element id
  return bytes;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isEmptyRecordingContainer', () => {
  it('treats an empty buffer as an empty recording', () => {
    expect(isEmptyRecordingContainer(new Uint8Array(0))).toBe(true);
  });

  it('treats a header-only WebM (no Cluster) as empty', () => {
    expect(isEmptyRecordingContainer(headerOnlyWebm())).toBe(true);
  });

  it('does not treat a WebM with a Cluster as empty', () => {
    expect(isEmptyRecordingContainer(webmWithCluster())).toBe(false);
  });

  it('treats an MP4 with only an ftyp box (no mdat) as empty', () => {
    const bytes = Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0]);
    expect(isEmptyRecordingContainer(bytes)).toBe(true);
  });

  it('does not treat an MP4 carrying an mdat box as empty', () => {
    const bytes = Uint8Array.from([
      0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0, 0x6d, 0x64, 0x61, 0x74,
    ]);
    expect(isEmptyRecordingContainer(bytes)).toBe(false);
  });

  it('leaves other containers (e.g. WAV) to the decoder', () => {
    const wav = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]);
    expect(isEmptyRecordingContainer(wav)).toBe(false);
  });
});

describe('audioToPcm16', () => {
  it('returns an empty capture for a header-only recording without touching AudioContext', async () => {
    const decodeAudioData = vi.fn();
    const AudioContextCtor = vi.fn(function () {
      return { decodeAudioData, close: vi.fn() };
    });
    vi.stubGlobal('window', { AudioContext: AudioContextCtor });

    const pcm16 = await audioToPcm16(new Blob([headerOnlyWebm()], { type: 'audio/webm' }));

    expect(pcm16.byteLength).toBe(0);
    expect(AudioContextCtor).not.toHaveBeenCalled();
    expect(decodeAudioData).not.toHaveBeenCalled();
  });

  it('replaces Chromium’s EncodingError with an actionable message and closes the context', async () => {
    const close = vi.fn();
    const decodeAudioData = vi.fn(async () => {
      throw new DOMException('Unable to decode audio data', 'EncodingError');
    });
    const AudioContextCtor = vi.fn(function () {
      return { decodeAudioData, close };
    });
    vi.stubGlobal('window', { AudioContext: AudioContextCtor });

    await expect(
      audioToPcm16(new Blob([webmWithCluster()], { type: 'audio/webm' })),
    ).rejects.toThrow('Couldn’t process the recording — check the microphone and try again.');
    expect(close).toHaveBeenCalledTimes(1);
  });
});
