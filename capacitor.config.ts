import type { CapacitorConfig } from '@capacitor/cli';

// TODO(출시 전 필수): appId는 플레이스토어 등록 후 절대 바꿀 수 없다.
// 본인 소유 도메인 기반의 고유 패키지명으로 교체할 것 (com.example.* 은 업로드 거부됨).
const config: CapacitorConfig = {
  appId: 'com.example.boomhillballoon',
  appName: 'BNB 주사위를 굴려라',
  webDir: 'dist',
  android: { backgroundColor: '#0f1420' },
};

export default config;
