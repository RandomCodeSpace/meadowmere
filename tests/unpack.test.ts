// The packs are unpacked in small pieces: WebKit can lose the whole page over large ones (see `gunzip`).

// @ts-expect-error The tests run in Node; the game's types do not know it.
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gunzip } from '../src/render/models';

// Noise, so that it stays large when packed.
let seed = 1;
const raw = Uint8Array.from({ length: 300_000 }, () => (seed = (seed * 48271) % 2147483647) >> 8);
const packed = (): ArrayBuffer => { const z = gzipSync(raw); return z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength) as ArrayBuffer; };

describe('unpacking', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('gives back every byte, and never hands the browser more than 4 KB at once', async () => {
    const sizes: number[] = [];
    const Real = DecompressionStream;
    vi.stubGlobal('DecompressionStream', class {
      readable: ReadableStream; writable: WritableStream;
      constructor(format: CompressionFormat) {
        const real = new Real(format);
        const writer = real.writable.getWriter();
        this.readable = real.readable;
        this.writable = new WritableStream<Uint8Array<ArrayBuffer>>({ write: (piece) => { sizes.push(piece.byteLength); return writer.write(piece); }, close: () => writer.close(), abort: (why) => writer.abort(why) });
      }
    });
    const out = new Uint8Array(await gunzip(packed()));
    expect(out.length).toBe(raw.length);
    expect(out.every((byte, i) => byte === raw[i])).toBe(true);
    expect(sizes.length).toBeGreaterThan(10);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(4096);
  });

  it('refuses a broken pack, and unpacks the next one all the same', async () => {
    const broken = packed();
    new Uint8Array(broken).fill(7, 20_000, 60_000);
    const bad = gunzip(broken), good = gunzip(packed());
    await expect(bad).rejects.toThrow();
    expect((await good).byteLength).toBe(raw.length);
  });

  it('refuses a pack that was cut short', async () => {
    await expect(gunzip(packed().slice(0, 50_000))).rejects.toThrow();
  });
});
