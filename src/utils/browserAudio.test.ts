import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToBytes,
  bytesToBase64,
  computeRmsLevel,
  float32ToPcm16Bytes,
  pcm16BytesToFloat32,
} from './browserAudio.ts';

test('float32ToPcm16Bytes resamples 48kHz mic audio to 16kHz PCM16 and round-trips accurately', () => {
  // 480 samples at 48kHz (10ms) -> 160 samples at 16kHz (320 bytes)
  const src48k = new Float32Array(480);
  for (let i = 0; i < src48k.length; i += 1) {
    src48k[i] = 0.5;
  }

  const pcm16k = float32ToPcm16Bytes(src48k, 48000, 16000);
  assert.equal(pcm16k.byteLength, 160 * 2);

  const decoded = pcm16BytesToFloat32(pcm16k);
  assert.equal(decoded.length, 160);
  assert.ok(Math.abs(decoded[0] - 0.5) < 0.002);
  assert.ok(Math.abs(decoded[159] - 0.5) < 0.002);
});

test('float32ToPcm16Bytes clamps out-of-range samples safely', () => {
  const clipped = new Float32Array([-2.5, 0, 2.5]);
  const bytes = float32ToPcm16Bytes(clipped, 16000, 16000);
  const view = new DataView(bytes.buffer);
  assert.equal(view.getInt16(0, true), -32768);
  assert.equal(view.getInt16(2, true), 0);
  assert.equal(view.getInt16(4, true), 32767);
});

test('bytesToBase64 and base64ToBytes round-trip PCM buffers cleanly', () => {
  const original = new Uint8Array([0, 1, 127, 128, 255, 42, 99]);
  const encoded = bytesToBase64(original);
  const decoded = base64ToBytes(encoded);
  assert.deepEqual(Array.from(decoded), Array.from(original));
});

test('computeRmsLevel returns bounded [0, 1] activity values', () => {
  assert.equal(computeRmsLevel(new Float32Array(64)), 0);
  const loud = new Float32Array(64).fill(0.9);
  assert.equal(computeRmsLevel(loud), 1);
  const mid = new Float32Array(64).fill(0.1);
  const level = computeRmsLevel(mid);
  assert.ok(level > 0.25 && level < 0.4);
});
