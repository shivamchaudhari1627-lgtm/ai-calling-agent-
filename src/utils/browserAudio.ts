/**
 * Pure browser audio encoding/decoding helpers for the Gemini Live voice demo.
 * Converts arbitrary-rate microphone Float32 frames into 16 kHz mono Int16 PCM
 * and decodes 24 kHz mono Int16 PCM chunks from Gemini Live into Float32 samples.
 */

/**
 * Downsamples or upsamples Float32 mono audio [-1, 1] from srcRate to dstRate
 * and encodes as 16-bit signed little-endian PCM bytes.
 */
export function float32ToPcm16Bytes(
  input: Float32Array,
  srcRate: number,
  dstRate: number = 16000
): Uint8Array {
  if (!input || input.length === 0 || srcRate <= 0 || dstRate <= 0) {
    return new Uint8Array(0);
  }

  const dstLength =
    srcRate === dstRate
      ? input.length
      : Math.max(1, Math.round((input.length * dstRate) / srcRate));

  const bytes = new Uint8Array(dstLength * 2);
  const view = new DataView(bytes.buffer);
  const ratio = dstLength > 1 ? (input.length - 1) / (dstLength - 1) : 0;

  for (let i = 0; i < dstLength; i += 1) {
    let sample: number;
    if (srcRate === dstRate) {
      sample = input[i];
    } else {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = input[idx];
      const s1 = idx + 1 < input.length ? input[idx + 1] : s0;
      sample = s0 * (1 - frac) + s1 * frac;
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    view.setInt16(i * 2, Math.max(-32768, Math.min(32767, int16)), true);
  }

  return bytes;
}

/**
 * Decodes 16-bit signed little-endian PCM bytes into normalized Float32 samples [-1, 1].
 */
export function pcm16BytesToFloat32(bytes: Uint8Array): Float32Array<ArrayBuffer> {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  if (sampleCount <= 0) return new Float32Array(new ArrayBuffer(0));

  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const output = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i += 1) {
    const int16 = view.getInt16(i * 2, true);
    output[i] = int16 / 32768;
  }
  return output;
}

/**
 * Encodes a Uint8Array into base64 without overflowing call stacks on larger buffers.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Decodes a base64 string into a Uint8Array.
 */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Computes normalized RMS audio level [0, 1] for subtle voice activity display.
 */
export function computeRmsLevel(samples: Float32Array): number {
  if (!samples || samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return Math.min(1, rms * 3.2);
}
