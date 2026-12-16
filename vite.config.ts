import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** 게임 버전(사람이 읽는 번호). package.json 의 version 하나로 관리한다 */
const APP_VERSION: string = JSON.parse(readFileSync('package.json', 'utf8')).version;

/** 업데이트 묶음에 들어가는 것: 이 파일들의 내용이 같으면 빌드도 같다 */
const BUILD_INPUTS = ['src', 'public', 'index.html', 'package-lock.json', 'vite.config.ts', 'tsconfig.json'];

/** path 가 파일이면 그 파일, 폴더면 안의 모든 파일 */
function listFiles(path: string): string[] {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((e) =>
    e.name === '.DS_Store' || e.name === '__pycache__' ? [] : listFiles(join(path, e.name)));
}

/**
 * 빌드 번호 = 버전 + 내용 해시. 자동 업데이트가 이 값으로 "지금 앱이 최신인지"를 판단한다.
 * 같은 코드·그림·설정(VITE_*)으로 빌드하면 언제 어디서 빌드해도 같은 번호가 나오므로,
 * 업데이트 묶음(npm run release:web)과 같은 빌드로 만든 APK 는 처음 켤 때 다시 받지 않는다.
 */
function buildId(mode: string): string {
  const h = createHash('sha256');
  for (const f of BUILD_INPUTS.flatMap(listFiles).map((f) => f.replaceAll('\\', '/')).sort()) {
    h.update(f).update('\0').update(readFileSync(f)).update('\0');
  }
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  for (const k of Object.keys(env).sort()) h.update(`${k}=${env[k]}\0`);
  h.update(mode);
  return `${APP_VERSION}-${h.digest('hex').slice(0, 10)}`;
}

/** dist/build.json: 업데이트 묶음 스크립트(scripts/release-web.ts)가 읽는다 */
function buildInfo(id: string): Plugin {
  return {
    name: 'build-info',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build.json', source: `${JSON.stringify({ version: id })}\n` });
    },
  };
}

export default defineConfig(({ mode }) => {
  const id = buildId(mode);
  return {
    // Capacitor WebView는 파일 상대 경로로 로드하므로 base를 상대 경로로 둔다.
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __BUILD_ID__: JSON.stringify(id),
    },
    plugins: [buildInfo(id)],
    server: { host: true, port: 5173 },
    build: { target: 'es2022', outDir: 'dist', chunkSizeWarningLimit: 2000 },
    test: { include: ['tests/**/*.test.ts'], environment: 'node' },
  };
});
