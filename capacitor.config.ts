import type { CapacitorConfig } from '@capacitor/cli';

// appId(패키지명)는 플레이스토어에 올린 뒤에는 절대 바꿀 수 없다. 회사의 다른 게임과 같은 규칙(com.회사.게임)으로 정함(2026-12-16).
// Google Play 게임즈 로그인 설정(Play Console 의 Android 사용자 인증 정보)도 이 이름에 묶인다.
const config: CapacitorConfig = {
  appId: 'com.steey.dice',
  appName: 'BNB 주사위를 굴려라',
  webDir: 'dist',
  android: { backgroundColor: '#0f1420' },
  plugins: {
    /**
     * 자동 업데이트(절대 규칙, CLAUDE.md). 확인·받기·적용은 앱 코드(src/platform/updater.ts)가 우리 서버의
     * /app/latest.json 으로 직접 한다. 플러그인 회사(capgo) 서버로는 아무것도 보내지 않도록
     * 업데이트·통계·채널 주소를 모두 비우고 자동 모드를 끈다.
     */
    CapacitorUpdater: {
      autoUpdate: false,
      updateUrl: '',
      statsUrl: '',
      channelUrl: '',
      shakeMenu: false,
      // 새 묶음으로 바꾼 뒤 15초 안에 앱이 켜졌다고 알리지 않으면(notifyAppReady) 예전 묶음으로 되돌린다
      appReadyTimeout: 15000,
      responseTimeout: 60,
      // 빌드 번호(0.2.0-해시)는 앱 버전보다 "낮게" 읽혀 막히므로 끈다. 서버의 latest.json 이 곧 정답(되돌리기 포함)
      builtinMinimum: false,
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      // 스토어에서 앱(APK)을 새로 받으면 받아 둔 묶음을 지우고 앱에 든 묶음으로 시작한다
      resetWhenUpdate: true,
    },
  },
};

export default config;
