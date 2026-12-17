/**
 * 업데이트 묶음 만들기(자동 업데이트) — npm run release:web [-- 옵션]
 *
 * 웹 코드와 그림(dist/)을 zip 하나로 묶어 release/app/ 에 둔다.
 *   release/app/bundles/<빌드 번호>.zip   업데이트 묶음(지난 것도 남겨 둔다 → 되돌리기)
 *   release/app/latest.json              지금 내보낼 묶음 안내(앱과 게임 서버가 읽는다)
 * 이것을 Cloudflare KV 에 넣거나(--cloudflare) Node 서버의 deploy/site/app/ 에 올리면(--upload)
 * 실행 중인 앱에는 "업데이트가 필요합니다"가 뜨고,
 * 다음에 켤 때 새 묶음을 받아 바뀐다. 자세한 것: docs/04_서버_배포.md '업데이트 올리기'
 *
 * 옵션
 *   --min-native <versionCode>  이 번호보다 낮은 앱(APK)은 스토어 업데이트를 요구한다.
 *                               안드로이드 코드나 Capacitor 플러그인을 바꾼 버전을 낼 때만 올린다.
 *                               안 주면 지난번 값(처음이면 android/app/build.gradle 의 versionCode)
 *   --cloudflare                만든 뒤 Cloudflare KV(cloudflare/wrangler.jsonc 의 RELEASES)에 넣는다. 게임 Worker 는
 *                               다시 올리지 않는다(진행 중인 판이 끝나지 않음). 지난번 안내(minNative)와 되돌릴 묶음도
 *                               KV 에서 읽는다. CLOUDFLARE_API_TOKEN·CLOUDFLARE_ACCOUNT_ID 가 필요하다(docs/04 'A. Cloudflare')
 *   --upload                    만든 뒤 Node 서버에 올린다(ssh·scp). DEPLOY_SSH=user@host, DEPLOY_DIR=서버의 deploy/site/app 경로
 *   --rollback <빌드 번호>       새로 빌드하지 않고 예전 묶음을 다시 내보낸다(release/app/bundles, --cloudflare 면 KV)
 *   --skip-build                dist/ 를 다시 빌드하지 않고 그대로 묶는다
 *   --allow-no-art              붐힐 에셋 없이 묶는 것을 허락(시험용. 출시에는 쓰지 않는다)
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { crc32, deflateRawSync } from 'node:zlib';
import { loadEnv } from 'vite';

export interface ReleaseManifest {
  /** 빌드 번호(vite.config.ts 의 BUILD_ID) */
  version: string;
  /** 묶음 주소(latest.json 기준 상대 경로) */
  url: string;
  /** 묶음 zip 의 SHA-256(16진수) */
  checksum: string;
  /** 이 번호(android versionCode)보다 낮은 앱은 스토어 업데이트가 필요하다 */
  minNative: number;
  released: string;
}

/**
 * 파일들을 zip 으로(압축할 수 있으면 deflate). 시각을 고정해서 같은 파일이면 언제 묶어도 같은 zip 이 나온다.
 * 앱의 업데이트 플러그인(java.util.zip.ZipInputStream)이 그대로 푼다
 */
export function zipFiles(files: { name: string; data: Buffer }[]): Buffer {
  const DOS_TIME = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  const UTF8 = 0x0800;
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.data);
    const packed = deflateRawSync(f.data, { level: 9 });
    const deflate = packed.length < f.data.length;
    const body = deflate ? packed : f.data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8, 6);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(UTF8, 8);
    head.writeUInt16LE(deflate ? 8 : 0, 10);
    head.writeUInt16LE(DOS_TIME, 12);
    head.writeUInt16LE(DOS_DATE, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(body.length, 20);
    head.writeUInt32LE(f.data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(offset, 42);
    parts.push(local, name, body);
    central.push(head, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

export const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex');

/** 폴더 안 모든 파일(경로는 / 로, 이름순) */
function readTree(root: string): { name: string; data: Buffer }[] {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  return walk(root)
    .map((p) => ({ name: relative(root, p).replaceAll('\\', '/'), path: p }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(({ name, path }) => ({ name, data: readFileSync(path) }));
}

function fail(message: string): never {
  console.error(`\n[release:web] ${message}`);
  process.exit(1);
}

function run(cmd: string, args: string[]): void {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) fail(`${cmd} 실패(${r.status ?? r.error?.message})`);
}

function nativeVersionCode(): number {
  const gradle = readFileSync('android/app/build.gradle', 'utf8');
  const m = /versionCode\s+(\d+)/.exec(gradle);
  return m ? Number(m[1]) : 1;
}

function parseManifest(text: string | null): ReleaseManifest | null {
  if (text === null) return null;
  try { return JSON.parse(text) as ReleaseManifest; } catch { return null; }
}

function readManifest(file: string): ReleaseManifest | null {
  try { return parseManifest(readFileSync(file, 'utf8')); } catch { return null; }
}

/** Cloudflare KV(RELEASES) — wrangler 로 읽고 쓴다 */
const KV_ARGS = ['--binding', 'RELEASES', '--remote', '-c', 'cloudflare/wrangler.jsonc'];

/** 키가 없으면 null. 그 밖의 오류는 멈춘다(지난 minNative 를 모른 채 내보내지 않게) */
function kvGet(key: string): string | null {
  const r = spawnSync('npx', ['wrangler', 'kv', 'key', 'get', key, ...KV_ARGS, '--text'], {
    encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status === 0) return r.stdout;
  if (/404: Not Found/.test(`${r.stderr}${r.stdout}`)) return null;
  process.stderr.write(r.stderr ?? '');
  fail(`KV 에서 ${key} 를 읽지 못했습니다(CLOUDFLARE_API_TOKEN·CLOUDFLARE_ACCOUNT_ID 를 확인하세요)`);
}

function kvPut(key: string, file: string): void {
  run('npx', ['wrangler', 'kv', 'key', 'put', key, '--path', file, ...KV_ARGS]);
}

function upload(out: string, m: ReleaseManifest): void {
  const host = process.env.DEPLOY_SSH;
  const dir = process.env.DEPLOY_DIR;
  if (!host || !dir) fail('--upload 에는 DEPLOY_SSH(예: ubuntu@1.2.3.4)와 DEPLOY_DIR(서버의 .../deploy/site/app 경로)가 필요합니다');
  // 묶음을 먼저, 안내 파일은 마지막에 한 번에 바꾼다(받는 도중에 새 안내를 보는 일이 없게)
  run('ssh', [host, `mkdir -p '${dir}/bundles'`]);
  run('scp', [join(out, m.url), `${host}:${dir}/bundles/`]);
  run('scp', [join(out, 'latest.json'), `${host}:${dir}/latest.json.new`]);
  run('ssh', [host, `mv '${dir}/latest.json.new' '${dir}/latest.json'`]);
}

function main(): void {
  const { values: opt } = parseArgs({
    options: {
      'min-native': { type: 'string' },
      upload: { type: 'boolean', default: false },
      cloudflare: { type: 'boolean', default: false },
      rollback: { type: 'string' },
      'skip-build': { type: 'boolean', default: false },
      'allow-no-art': { type: 'boolean', default: false },
      out: { type: 'string', default: 'release/app' },
    },
  });
  const out = opt.out!;
  if (opt.cloudflare && opt.upload) fail('--cloudflare 와 --upload 는 함께 쓰지 않습니다');
  const manifestFile = join(out, 'latest.json');
  // Cloudflare 는 KV 에 있는 것이 기준(작업하는 컴퓨터의 release/ 는 지워졌을 수 있다)
  const previous = opt.cloudflare ? parseManifest(kvGet('latest.json')) : readManifest(manifestFile);
  let version: string;
  let checksum: string | undefined;

  if (opt.rollback) {
    version = opt.rollback;
    if (opt.cloudflare) {
      const old = parseManifest(kvGet(`manifests/${version}.json`));
      if (!old?.checksum) fail(`KV 에 ${version} 묶음이 없습니다(manifests/${version}.json)`);
      checksum = old.checksum;
    } else if (!existsSync(join(out, 'bundles', `${version}.zip`))) fail(`${out}/bundles/${version}.zip 이 없습니다`);
  } else {
    // 앱이 서버·업데이트 주소를 모르는 묶음을 내보내면 그 뒤로는 업데이트를 받을 수 없다 → 막는다
    const env = loadEnv('production', process.cwd(), 'VITE_');
    if (!env.VITE_SERVER_URL?.startsWith('wss://')) {
      fail('VITE_SERVER_URL 이 wss:// 주소가 아닙니다. 예) VITE_SERVER_URL=wss://game.example.com/ws npm run release:web');
    }
    if (!opt['skip-build']) run('npm', ['run', 'build']);
    const info = readManifest(join('dist', 'build.json'));
    if (!info?.version) fail('dist/build.json 이 없습니다(npm run build 를 먼저)');
    version = info.version;
    if (!opt['allow-no-art'] && !(existsSync('dist/boomhill/kit.json') && existsSync('dist/bi'))) {
      fail('붐힐 에셋이나 BI 가 빌드에 없습니다. npm run assets 를 먼저 하세요');
    }
    // 꾸미기 그림(deco.json, deco/)이 없는 예전 에셋이면 꾸미기가 기본 모습으로만 보인다
    if (!opt['allow-no-art'] && !existsSync('dist/boomhill/deco.json')) {
      fail('꾸미기 그림(boomhill/deco.json)이 빌드에 없습니다. npm run assets 를 다시 하세요');
    }
    // 꾸미기 주사위(2026-12-17, deco/dice/)가 없는 예전 에셋이면 산 주사위가 기본 주사위로만 보인다
    if (!opt['allow-no-art'] && !existsSync('dist/boomhill/deco/dice/dice_duck_die.png')) {
      fail('꾸미기 주사위 그림(boomhill/deco/dice/)이 빌드에 없습니다. npm run assets 를 다시 하세요');
    }
    // 화면 조각(버튼·판넬·창, boomhill/ui/)이 없는 예전 에셋이면 붐힐 화면 대신 평범한 파랑 화면으로 보인다
    if (!opt['allow-no-art'] && !existsSync('dist/boomhill/ui/btn_blue.png')) {
      fail('화면 조각 그림(boomhill/ui/)이 빌드에 없습니다. npm run assets 를 다시 하세요');
    }
    const zip = zipFiles(readTree('dist'));
    mkdirSync(join(out, 'bundles'), { recursive: true });
    writeFileSync(join(out, 'bundles', `${version}.zip`), zip);
  }

  const zipPath = join(out, 'bundles', `${version}.zip`);
  checksum ??= sha256(readFileSync(zipPath));
  const native = nativeVersionCode();
  const minNative = opt['min-native'] ? Number(opt['min-native']) : previous?.minNative ?? native;
  if (!Number.isInteger(minNative) || minNative < 1) fail('--min-native 는 1 이상의 정수입니다');
  if (minNative > native) fail(`--min-native ${minNative} 가 지금 앱 versionCode(${native})보다 큽니다`);
  const manifest: ReleaseManifest = {
    version,
    url: `bundles/${version}.zip`,
    checksum,
    minNative,
    released: new Date().toISOString(),
  };
  mkdirSync(out, { recursive: true });
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

  const mb = existsSync(zipPath) ? `${(statSync(zipPath).size / 1024 / 1024).toFixed(1)}MB` : 'KV 에 있음';
  console.log(`\n업데이트 묶음: ${zipPath} (${mb})`);
  console.log(`안내 파일:     ${manifestFile}  version=${version} minNative=${minNative}`);
  if (previous && previous.version === version && previous.minNative === minNative) console.log('※ 지난번과 같은 빌드입니다(올려도 앱은 업데이트하지 않습니다)');
  if (native > minNative) console.log(`※ 앱 versionCode 는 ${native} 입니다. 안드로이드 코드나 플러그인을 바꿨다면 스토어에 새 APK 를 올린 뒤 --min-native ${native} 로 다시 내보내세요`);

  if (opt.cloudflare) {
    // 묶음을 먼저, 안내 파일(latest.json)은 마지막에. 게임 방은 다시 시작하지 않고 KV 의 새 latest.json 을
    // 1~2분 안에 읽어 예전 앱에 업데이트를 요구한다(cloudflare/game-hub.ts). manifests/ 는 되돌리기용 기록
    if (!opt.rollback) kvPut(`bundles/${version}.zip`, zipPath);
    kvPut(`manifests/${version}.json`, manifestFile);
    kvPut('latest.json', manifestFile);
    console.log('\nCloudflare 에 올렸습니다. 실행 중인 앱에는 1~2분 안에 "업데이트가 필요합니다"가 뜹니다.');
  } else if (opt.upload) {
    upload(out, manifest);
    console.log('\n올렸습니다. 실행 중인 앱에는 곧 "업데이트가 필요합니다"가 뜹니다.');
  } else {
    console.log(`\n올리기: --cloudflare(Cloudflare) 또는 --upload(Node 서버). 직접 복사한다면 묶음 먼저, latest.json 마지막`);
  }
}

if (process.argv[1]?.endsWith('release-web.ts')) main();
