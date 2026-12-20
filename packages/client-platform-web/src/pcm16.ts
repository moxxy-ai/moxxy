/**
 * Decode a recorded audio Blob (webm/opus, mp4, etc. — whatever MediaRecorder
 * produced) and re-encode it as raw PCM16 LE mono @ 24 kHz — the format moxxy's
 * Codex transcriber expects via the `audio/x-moxxy-pcm16-24khz` MIME flag (the
 * TUI does the same with ffmpeg; the renderer can't ship ffmpeg, so AudioContext
 * does the job). Plus the peak + base64 helpers the capture path needs.
 */

/** The MIME tag the moxxy whisper helpers use to flag "raw PCM16 mono 24 kHz".
 *  The Codex transcriber sees this and wraps the bytes in a WAV header.
 *  Re-exported from the SDK's zero-dep `./transcriber` subpath (the cross-package
 *  source of truth) via a browser-safe entry that never pulls node built-ins. */
export { MOXXY_PCM16_24KHZ_MIME } from '@moxxy/sdk/transcriber';

export const MOXXY_PCM16_SAMPLE_RATE = 24_000;

/**
 * Resolve the AudioContext constructor, falling back to the vendor-prefixed
 * `webkitAudioContext` on older WebKit. Centralized so the (necessarily
 * cast-laden) reach for the prefixed global lives in exactly one place.
 */
export function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3] as const;
const WEBM_CLUSTER = [0x1f, 0x43, 0xb6, 0x75] as const;
const FTYP = [0x66, 0x74, 0x79, 0x70] as const; // 'ftyp'
const MDAT = [0x6d, 0x64, 0x61, 0x74] as const; // 'mdat'

function startsWithBytes(bytes: Uint8Array, prefix: ReadonlyArray<number>): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) if (bytes[i] !== prefix[i]) return false;
  return true;
}

function containsBytes(bytes: Uint8Array, needle: ReadonlyArray<number>): boolean {
  outer: for (let i = 0; i <= bytes.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Whether a recorded container carries no media frames at all. MediaRecorder
 * stopped before the first audio packet (a very short press, or an input device
 * that delivers no frames) emits a header-only WebM (~110 bytes, with no
 * Cluster element) or MP4 (no `mdat`). Chromium's `decodeAudioData` rejects
 * those with `EncodingError: Unable to decode audio data`; treat them like an
 * empty capture so the UI can say "No speech detected" instead.
 */
export function isEmptyRecordingContainer(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true;
  if (startsWithBytes(bytes, EBML_MAGIC)) return !containsBytes(bytes, WEBM_CLUSTER);
  if (containsBytes(bytes, FTYP)) return !containsBytes(bytes, MDAT);
  return false;
}

export async function audioToPcm16(blob: Blob): Promise<Uint8Array> {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (isEmptyRecordingContainer(bytes)) return new Uint8Array(0);
  const Ctor = getAudioContextCtor();
  if (!Ctor) throw new Error('AudioContext is not available');

  // OfflineAudioContext lets us decode at any source rate first, then OFFLINE-
  // render to a fixed sample-rate buffer. Cheaper + no realtime playback.
  const decodeCtx = new Ctor();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    // Chromium's raw DOMException ("Unable to decode audio data") means nothing
    // to the person holding the mic; surface an actionable message instead.
    throw new Error('Couldn’t process the recording — check the microphone and try again.');
  } finally {
    void decodeCtx.close();
  }

  // Resample to 24 kHz mono via OfflineAudioContext.
  const targetLength = Math.ceil(decoded.duration * MOXXY_PCM16_SAMPLE_RATE);
  // A decodable-but-empty clip (sub-sample blip / truncated container) yields a
  // 0-frame target; OfflineAudioContext(1, 0, …) throws RangeError. The capture
  // path maps an empty PCM result to a clean "no speech" message, so bail early.
  if (targetLength <= 0 || decoded.length === 0) return new Uint8Array(0);
  const offline = new OfflineAudioContext(1, targetLength, MOXXY_PCM16_SAMPLE_RATE);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  const mono = rendered.getChannelData(0);

  // Float32 (-1..1) → Int16 LE. Clamp + scale.
  const pcm = new Int16Array(mono.length);
  for (let i = 0; i < mono.length; i++) {
    const sample = Math.max(-1, Math.min(1, mono[i] ?? 0));
    pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
}

/**
 * Largest absolute sample (0..1) in a PCM16 LE buffer. Distinguishes a SILENT
 * capture (mic access denied / muted / wrong input device — the audio track
 * resolved but carries only zeros) from genuine silence the user could fix by
 * speaking up, so the UI can point at the real cause.
 */
export function pcm16Peak(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let peak = 0;
  for (let i = 0; i + 1 < bytes.byteLength; i += 2) {
    const s = Math.abs(view.getInt16(i, true));
    if (s > peak) peak = s;
  }
  return peak / 0x8000;
}

/** Base64-encode a Uint8Array. Builds the binary string with a tight per-byte
 *  loop (no argument spread) so it can't hit the engine-specific
 *  `String.fromCharCode(...)` spread limit — historically lower in
 *  JavaScriptCore, the very older-WebKit target `getAudioContextCtor` caters to —
 *  on the multi-second clips this path repeatedly handles. */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] as number);
  }
  return btoa(binary);
}
