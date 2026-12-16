/**
 * Google Play 게임즈 로그인(안드로이드 앱 안에서만).
 * 네이티브: android/app/src/main/java/.../PlayGamesPlugin.java, 서버 확인: server/google.ts
 *
 * 로그인되어 있으면 게임 서버용 인증 코드(한 번만 쓰는 값)를 받아 서버로 보낸다. 서버가 Google 에 확인해
 * 플레이어 ID 로 계정을 찾거나 연결한다. 앱은 플레이어 이름·ID·이메일을 읽지 않는다.
 * 웹(개발용)이나 Play 게임즈 설정 없이 만든 앱에서는 쓸 수 없다(available=false → 손님 계정만).
 */
interface PlayGamesPlugin {
  status(): Promise<{ configured: boolean }>;
  signIn(opts: { interactive: boolean }): Promise<{ signedIn: boolean; code?: string }>;
}

declare global {
  /** 개발용(vite 개발 서버에서만): 브라우저에서 로그인 흐름을 보려고 넣는 가짜 플러그인 */
  var __fakePlayGames: PlayGamesPlugin | undefined;
}

let loading: Promise<PlayGamesPlugin | null> | null = null;

function load(): Promise<PlayGamesPlugin | null> {
  loading ??= (async () => {
    if (import.meta.env.DEV && globalThis.__fakePlayGames) return globalThis.__fakePlayGames;
    try {
      const { Capacitor, registerPlugin } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('PlayGames')) return null; // 웹, 또는 플러그인이 없는 옛 앱
      const plugin = registerPlugin<PlayGamesPlugin>('PlayGames');
      return (await plugin.status()).configured ? plugin : null;
    } catch {
      return null;
    }
  })();
  return loading;
}

/** 이 앱에서 Google Play 게임즈 로그인을 쓸 수 있나 */
export async function playGamesAvailable(): Promise<boolean> {
  return (await load()) !== null;
}

export type PlayGamesSignIn =
  | { ok: true; code: string }
  /** unavailable: 쓸 수 없는 앱 / cancelled: 로그인하지 않음(창을 닫음 등) / nocode: 로그인은 됐지만 서버용 코드를 받지 못함 */
  | { ok: false; reason: 'unavailable' | 'cancelled' | 'nocode' };

/**
 * interactive: 로그인 창을 띄운다(버튼을 눌렀을 때). false 면 이미 로그인되어 있을 때만 코드를 받는다(앱을 켤 때)
 */
export async function playGamesSignIn(interactive: boolean): Promise<PlayGamesSignIn> {
  const plugin = await load();
  if (!plugin) return { ok: false, reason: 'unavailable' };
  try {
    const r = await plugin.signIn({ interactive });
    if (!r.signedIn) return { ok: false, reason: 'cancelled' };
    return r.code ? { ok: true, code: r.code } : { ok: false, reason: 'nocode' };
  } catch {
    return { ok: false, reason: 'cancelled' };
  }
}
