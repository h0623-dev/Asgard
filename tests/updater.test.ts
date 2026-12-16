import { describe, expect, it } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { planUpdate, parseRelease } from '../src/platform/updater.ts';
import { sha256, zipFiles } from '../scripts/release-web.ts';

const SUM = 'a'.repeat(64);
const MANIFEST = 'https://game.example.com/app/latest.json';
const release = (over: Record<string, unknown> = {}) => parseRelease({ version: '0.2.0-bbbbbbbbbb', url: 'bundles/0.2.0-bbbbbbbbbb.zip', checksum: SUM, minNative: 2, ...over });

describe('auto update: what to do on launch', () => {
  it('accepts only a well-formed latest.json', () => {
    expect(release()).toEqual({ version: '0.2.0-bbbbbbbbbb', url: 'bundles/0.2.0-bbbbbbbbbb.zip', checksum: SUM, minNative: 2 });
    expect(parseRelease(null)).toBeNull();
    expect(parseRelease('x')).toBeNull();
    expect(release({ version: '' })).toBeNull();
    expect(release({ version: '../../evil' })).toBeNull();
    expect(release({ checksum: 'abc' })).toBeNull();
    expect(release({ minNative: 0 })).toBeNull();
    expect(release({ minNative: '2' })).toBeNull();
    expect(release({ url: 42 })).toBeNull();
  });

  it('does nothing when already on the released build or when there is no release info', () => {
    expect(planUpdate(release(), { build: '0.2.0-bbbbbbbbbb', native: 2 }, MANIFEST)).toEqual({ kind: 'none' });
    expect(planUpdate(null, { build: 'x', native: 2 }, MANIFEST)).toEqual({ kind: 'none' });
  });

  it('downloads the released bundle when the build differs (newer or rolled back)', () => {
    expect(planUpdate(release(), { build: '0.2.0-aaaaaaaaaa', native: 2 }, MANIFEST)).toEqual({
      kind: 'bundle',
      version: '0.2.0-bbbbbbbbbb',
      url: 'https://game.example.com/app/bundles/0.2.0-bbbbbbbbbb.zip',
      checksum: SUM,
      failedBefore: false,
    });
    const rolledBack = planUpdate(release({ version: '0.1.9-cccccccccc', url: 'bundles/0.1.9-cccccccccc.zip' }), { build: '0.2.0-bbbbbbbbbb', native: 2 }, MANIFEST);
    expect(rolledBack.kind).toBe('bundle');
  });

  it('remembers a bundle that failed to start last time', () => {
    const plan = planUpdate(release(), { build: '0.2.0-aaaaaaaaaa', native: 2 }, MANIFEST, '0.2.0-bbbbbbbbbb');
    expect(plan.kind === 'bundle' && plan.failedBefore).toBe(true);
  });

  it('sends old apps to the store when the release needs newer native code', () => {
    expect(planUpdate(release({ minNative: 3 }), { build: '0.2.0-bbbbbbbbbb', native: 2 }, MANIFEST)).toEqual({ kind: 'store' });
  });

  it('never downloads a bundle over plain http', () => {
    expect(planUpdate(release({ url: 'http://evil.example.com/x.zip' }), { build: 'x', native: 2 }, MANIFEST)).toEqual({ kind: 'none' });
  });
});

/** 아주 작은 zip 읽기(중앙 디렉터리 → 로컬 헤더 → 내용) */
function unzip(zip: Buffer): Map<string, Buffer> {
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(p)).toBe(0x02014b50);
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    expect(zip.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(start, start + size);
    out.set(name, method === 8 ? inflateRawSync(body) : Buffer.from(body));
    p += 46 + nameLen;
  }
  return out;
}

describe('auto update: bundle zip', () => {
  it('packs files that unpack unchanged, the same bytes every time', () => {
    const files = [
      { name: 'index.html', data: Buffer.from('<!doctype html>'.repeat(50)) },
      { name: 'assets/한글.js', data: Buffer.from('console.log(1)') },
      { name: 'boomhill/x.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) },
    ];
    const zip = zipFiles(files);
    const back = unzip(zip);
    expect([...back.keys()]).toEqual(files.map((f) => f.name));
    for (const f of files) expect(back.get(f.name)!.equals(f.data)).toBe(true);
    expect(sha256(zipFiles(files))).toBe(sha256(zip));
  });
});
