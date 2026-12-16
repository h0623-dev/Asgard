/**
 * 안드로이드 앱(Capacitor) 안에서만 쓰는 것: 뒤로가기 버튼과 앱 끝내기.
 * 웹에서는 아무것도 하지 않는다(Capacitor 코드는 따로 나눠 받아 첫 화면을 무겁게 하지 않는다).
 */
let exit: (() => void) | null = null;

/** 뒤로가기 버튼을 누르면 onBack. 이것을 걸면 안드로이드 기본 동작(바로 앱 닫기)은 꺼진다 */
export async function installBackButton(onBack: () => void): Promise<void> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return;
    const { App } = await import('@capacitor/app');
    exit = () => void App.exitApp();
    await App.addListener('backButton', onBack);
  } catch {
    // 플러그인이 없는 옛 빌드: 안드로이드 기본 동작 그대로
  }
}

/** 앱 끝내기(안드로이드 앱에서만) */
export function exitApp(): void {
  exit?.();
}
