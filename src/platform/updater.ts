/**
 * 자동 업데이트 — 절대 규칙(CLAUDE.md). 끄거나 우회하지 않는다.
 *
 * 새 버전 내보내기: npm run release:web → 서버의 /app/latest.json(안내) + /app/bundles/<빌드 번호>.zip(묶음)
 *   latest.json = { version: 빌드 번호, url, checksum: SHA-256, minNative: 필요한 앱 versionCode }
 *
 * 1) 켤 때(BI 를 보여 주는 동안) latest.json 을 읽는다 — startUpdater()
 *    - 앱(APK)이 minNative 보다 낮으면: "업데이트가 필요합니다" → 스토어 → 끝내기
 *    - 빌드 번호가 다르면: 시작 화면에서 새 묶음을 받고(진행률) 바로 바꿔 다시 켠다 — applyBundle()
 * 2) 실행 중에: 게임 서버가 {t:'update'} 를 보내거나, 앱으로 돌아올 때·몇 분마다 latest.json 이 바뀐 것을 보면
 *    "업데이트가 필요합니다" → 확인 → 게임 종료. 다음에 켜면 1) — watchUpdates()
 *
 * 묶음 받기·바꾸기는 @capgo/capacitor-updater(안드로이드 앱 안에서만). 플러그인 회사 서버로는 아무것도
 * 보내지 않는다(capacitor.config.ts). 웹(개발용)에서는 확인하지 않고, 서버가 알리면 페이지를 다시 연다.
 */
import { BUILD_ID, STORAGE_KEYS, updateUrl } from '../config.ts';
import { localSaveStorage as storage } from './storage.ts';

export interface ReleaseInfo {
  version: string;
  url: string;
  checksum: string;
  minNative: number;
}

export type UpdatePlan =
  | { kind: 'none' }
  /** 스토어에서 앱을 새로 받아야 한다(안드로이드 코드가 바뀐 버전) */
  | { kind: 'store' }
  /** 새 묶음을 받아 바꾼다. failedBefore: 지난번에 이 묶음으로 바꾸다 실패했다 */
  | { kind: 'bundle'; version: string; url: string; checksum: string; failedBefore: boolean };

const MANIFEST_TIMEOUT_MS = 6000;
/** 실행 중 확인 간격 */
const WATCH_MS = 5 * 60 * 1000;

/** latest.json 내용 검사. 이상하면 null(업데이트하지 않는다) */
export function parseRelease(x: unknown): ReleaseInfo | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const { version, url, checksum, minNative } = o;
  if (typeof version !== 'string' || !/^[\w.+-]{1,80}$/.test(version)) return null;
  if (typeof url !== 'string' || !url || url.length > 500) return null;
  if (typeof checksum !== 'string' || !/^[0-9a-f]{64}$/i.test(checksum)) return null;
  if (typeof minNative !== 'number' || !Number.isInteger(minNative) || minNative < 1) return null;
  return { version, url, checksum: checksum.toLowerCase(), minNative };
}

/**
 * 무엇을 할지 정한다(순수 함수, tests/updater.test.ts).
 * 서버의 latest.json 이 정답이다: 빌드 번호가 다르면(더 새것이든 되돌린 예전 것이든) 그것으로 바꾼다
 */
export function planUpdate(
  release: ReleaseInfo | null,
  me: { build: string; native: number },
  manifestUrl: string,
  failed: string | null = null,
): UpdatePlan {
  if (!release) return { kind: 'none' };
  if (me.native < release.minNative) return { kind: 'store' };
  if (release.version === me.build) return { kind: 'none' };
  let url: string;
  try { url = new URL(release.url, manifestUrl).href; } catch { return { kind: 'none' }; }
  // 업데이트 플러그인은 https 묶음만 받는다
  if (!url.startsWith('https://')) return { kind: 'none' };
  return { kind: 'bundle', version: release.version, url, checksum: release.checksum, failedBefore: failed === release.version };
}

async function fetchRelease(url: string): Promise<ReleaseInfo | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), MANIFEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) return null;
    return parseRelease(await res.json());
  } catch {
    return null; // 오프라인·서버 점검: 지금 앱 그대로(혼자 연습은 할 수 있다)
  } finally {
    clearTimeout(timer);
  }
}

interface NativeKit {
  updater: typeof import('@capgo/capacitor-updater').CapacitorUpdater;
  app: typeof import('@capacitor/app').App;
  /** 앱(APK) versionCode */
  native: number;
}
let kit: Promise<NativeKit | null> | null = null;

/** 안드로이드 앱이면 플러그인들(웹이면 null). 처음 한 번만 불러온다 */
function nativeKit(): Promise<NativeKit | null> {
  kit ??= (async () => {
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform()) return null;
      const [{ CapacitorUpdater }, { App }] = await Promise.all([import('@capgo/capacitor-updater'), import('@capacitor/app')]);
      const info = await App.getInfo();
      return { updater: CapacitorUpdater, app: App, native: Number(info.build) || 1 };
    } catch {
      return null;
    }
  })();
  return kit;
}

/**
 * 켤 때 가장 먼저 부른다.
 *  - 지금 묶음이 잘 켜졌다고 알린다(15초 안에 알리지 않으면 플러그인이 예전 묶음으로 되돌린다)
 *  - 지난번 업데이트가 됐는지 기록하고, latest.json 을 읽어 할 일을 돌려준다
 */
export async function startUpdater(): Promise<UpdatePlan> {
  const n = await nativeKit();
  if (!n) return { kind: 'none' };
  await n.updater.notifyAppReady().catch(() => undefined);
  const pending = storage.load(STORAGE_KEYS.updatePending);
  if (pending) {
    storage.remove(STORAGE_KEYS.updatePending);
    if (pending === BUILD_ID) storage.remove(STORAGE_KEYS.updateFailed);
    else storage.save(STORAGE_KEYS.updateFailed, pending); // 바꿨는데 예전 묶음으로 켜졌다 = 되돌려졌다
  }
  const url = updateUrl();
  if (!url) return { kind: 'none' };
  return planUpdate(await fetchRelease(url), { build: BUILD_ID, native: n.native }, url, storage.load(STORAGE_KEYS.updateFailed));
}

/**
 * 새 묶음을 받아(onProgress 0~1) 바꾸고 앱을 다시 켠다. 성공하면 돌아오지 않는다(페이지가 새로 열림).
 * 받기에 실패하면 예외
 */
export async function applyBundle(plan: Extract<UpdatePlan, { kind: 'bundle' }>, onProgress: (ratio: number) => void): Promise<void> {
  const n = await nativeKit();
  if (!n) { location.reload(); return; }
  const { updater } = n;
  const listener = await updater.addListener('updaterEvent', (e) => {
    if (e.type === 'download') onProgress(e.data.percent / 100);
  });
  try {
    // 이미 받아 둔 같은 묶음이 있으면 그대로 쓰고, 망가진 것은 지운 뒤 다시 받는다
    const { bundles } = await updater.list();
    let bundle = bundles.find((b) => b.version === plan.version && (b.status === 'success' || b.status === 'pending'));
    for (const b of bundles) {
      if (b.version === plan.version && b !== bundle) await updater.delete({ id: b.id }).catch(() => undefined);
    }
    bundle ??= await updater.download({ url: plan.url, version: plan.version, checksum: plan.checksum });
    onProgress(1);
    storage.save(STORAGE_KEYS.updatePending, plan.version);
    await updater.set({ id: bundle.id });
  } finally {
    void listener.remove();
  }
}

/** 스토어(앱 정보 화면)를 연다 */
export async function openStore(): Promise<void> {
  const n = await nativeKit();
  await n?.updater.openAppStore().catch(() => undefined);
}

/** 게임을 끝낸다(다음에 켤 때 업데이트). 웹에서는 페이지를 다시 연다 */
export async function quitForUpdate(): Promise<void> {
  const n = await nativeKit();
  if (n) await n.app.exitApp();
  else location.reload();
}

/**
 * 실행 중 확인: 앱으로 돌아올 때와 몇 분마다 latest.json 을 다시 읽어, 새 버전이 있으면 onUpdate 를 부른다(한 번만).
 * 게임 서버가 {t:'update'} 를 보내는 것과 같은 결과(서버를 거치지 않는 혼자 연습 중에도 알 수 있게)
 */
export async function watchUpdates(onUpdate: () => void): Promise<void> {
  const n = await nativeKit();
  const url = updateUrl();
  if (!n || !url) return;
  let done = false;
  let busy = false;
  const check = async () => {
    if (done || busy) return;
    busy = true;
    const plan = planUpdate(await fetchRelease(url), { build: BUILD_ID, native: n.native }, url);
    busy = false;
    if (plan.kind !== 'none' && !done) {
      done = true;
      clearInterval(timer);
      onUpdate();
    }
  };
  const timer = setInterval(() => void check(), WATCH_MS);
  await n.app.addListener('resume', () => void check());
}
