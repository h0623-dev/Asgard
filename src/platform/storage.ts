/**
 * 저장소 추상화. 지금은 localStorage(안드로이드 WebView에서도 유지됨)를 쓰고,
 * 클라우드 저장/구글 Play 게임즈 저장이 필요해지면 이 파일만 교체한다.
 */
export interface SaveStorage {
  load(key: string): string | null;
  save(key: string, value: string): void;
  remove(key: string): void;
}

export const localSaveStorage: SaveStorage = {
  load: (key) => {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  save: (key, value) => {
    try { window.localStorage.setItem(key, value); } catch { /* 저장 공간 부족 등: 다음 주기에 재시도 */ }
  },
  remove: (key) => {
    try { window.localStorage.removeItem(key); } catch { /* noop */ }
  },
};
