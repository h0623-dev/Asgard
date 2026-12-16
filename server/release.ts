/**
 * 자동 업데이트(절대 규칙, CLAUDE.md) — 서버 쪽.
 * npm run release:web 이 올린 latest.json(RELEASE_MANIFEST)을 몇 초마다 읽어, 빌드 번호가 바뀌면
 * GameServer.setRelease 로 알린다 → 접속 중인 예전 앱에 "업데이트가 필요합니다"를 보내고 끊는다.
 * 새로 접속하는 앱도 빌드 번호가 다르면 같은 안내를 받는다(game-server.ts hello).
 */
import { readFileSync } from 'node:fs';

/**
 * latest.json 의 빌드 번호. 파일이 없으면 null(확인 안 함),
 * 읽을 수 없거나 내용이 이상하면 undefined(지난 값을 그대로 둔다 — 올리는 도중 등)
 */
export function readRelease(file: string): string | null | undefined {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined;
  }
  try {
    const v = (JSON.parse(text) as { version?: unknown }).version;
    return typeof v === 'string' && /^[\w.+-]{1,80}$/.test(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** 처음 한 번, 그 뒤 everyMs 마다 읽어 바뀌면 apply. 멈추는 함수를 돌려준다 */
export function watchRelease(file: string, apply: (build: string | null) => void, everyMs = 5000): () => void {
  let last: string | null | undefined;
  const check = () => {
    const v = readRelease(file);
    if (v === undefined || v === last) return;
    last = v;
    apply(v);
  };
  check();
  const timer = setInterval(check, everyMs);
  return () => clearInterval(timer);
}
