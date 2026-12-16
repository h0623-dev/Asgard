/**
 * Google 계정으로 로그인(안드로이드 앱 안에서만).
 * 네이티브: android/app/src/main/java/com/steey/dice/GoogleSignInPlugin.java(Credential Manager), 서버 확인: server/google.ts
 *
 * 로그인하면 Google 이 서명한 ID 토큰을 받아 게임 서버로 보낸다. 서버가 서명을 확인해 Google 계정 번호로 계정을 찾거나
 * 연결한다. 앱은 토큰 안의 이름·이메일을 읽지 않는다.
 * 웹(개발용)이나 Google 로그인 설정 없이 만든 앱에서는 쓸 수 없다(available=false → 손님 계정만).
 */
interface GoogleSignInPlugin {
  status(): Promise<{ configured: boolean }>;
  signIn(opts: { interactive: boolean }): Promise<{ signedIn: boolean; idToken?: string; reason?: string }>;
  signOut(): Promise<void>;
}

declare global {
  /** 개발용(vite 개발 서버에서만): 브라우저에서 로그인 흐름을 보려고 넣는 가짜 플러그인 */
  var __fakeGoogleSignIn: GoogleSignInPlugin | undefined;
}

let loading: Promise<GoogleSignInPlugin | null> | null = null;

function load(): Promise<GoogleSignInPlugin | null> {
  loading ??= (async () => {
    if (import.meta.env.DEV && globalThis.__fakeGoogleSignIn) return globalThis.__fakeGoogleSignIn;
    try {
      const { Capacitor, registerPlugin } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('GoogleSignIn')) return null; // 웹, 또는 플러그인이 없는 옛 앱
      const plugin = registerPlugin<GoogleSignInPlugin>('GoogleSignIn');
      return (await plugin.status()).configured ? plugin : null;
    } catch {
      return null;
    }
  })();
  return loading;
}

/** 이 앱에서 Google 로그인을 쓸 수 있나 */
export async function googleAvailable(): Promise<boolean> {
  return (await load()) !== null;
}

export type GoogleSignInResult =
  | { ok: true; idToken: string }
  /**
   * unavailable: 쓸 수 없는 앱 / cancelled: 창을 닫음 / noaccount: 이 기기에 쓸 Google 계정이 없음(저절로 로그인할 계정 없음 포함)
   * error: 그 밖의 오류(네트워크 등)
   */
  | { ok: false; reason: 'unavailable' | 'cancelled' | 'noaccount' | 'error' };

/**
 * interactive: 'Google 계정으로 로그인' 창을 띄운다(버튼을 눌렀을 때).
 * false 면 이 앱에 로그인한 적 있는 계정이 있을 때만 저절로 로그인한다(앱을 켤 때, 없으면 창도 뜨지 않음)
 */
export async function googleSignIn(interactive: boolean): Promise<GoogleSignInResult> {
  const plugin = await load();
  if (!plugin) return { ok: false, reason: 'unavailable' };
  try {
    const r = await plugin.signIn({ interactive });
    if (r.signedIn && r.idToken) return { ok: true, idToken: r.idToken };
    return { ok: false, reason: r.reason === 'cancelled' || r.reason === 'noaccount' ? r.reason : 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

/** 다음에 켤 때 저절로 로그인하지 않게 한다(계정을 지웠을 때) */
export async function googleSignOut(): Promise<void> {
  const plugin = await load();
  try { await plugin?.signOut(); } catch { /* 무시 */ }
}
