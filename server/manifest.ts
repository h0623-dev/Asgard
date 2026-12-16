/**
 * 업데이트 안내 파일(latest.json, npm run release:web 이 만든다)에서 빌드 번호 꺼내기.
 * Node 서버(release.ts)와 Cloudflare(cloudflare/game-hub.ts)가 함께 쓰므로 Node 전용 모듈을 쓰지 않는다.
 * 내용이 이상하면 undefined(지난 값을 그대로 둔다 — 올리는 도중 등)
 */
export function releaseVersion(text: string): string | undefined {
  try {
    const v = (JSON.parse(text) as { version?: unknown }).version;
    return typeof v === 'string' && /^[\w.+-]{1,80}$/.test(v) ? v : undefined;
  } catch {
    return undefined;
  }
}
