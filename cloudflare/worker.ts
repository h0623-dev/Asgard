/**
 * Cloudflare 게임 Worker(cloudflare/wrangler.jsonc). 주소 하나로 Node 서버 + Caddy(deploy/)가 하던 일을 한다.
 *   /ws, /health  → 게임 방 Durable Object(game-hub.ts)
 *   /app/*        → 업데이트 묶음 Worker(app/worker.ts): 자동 업데이트(절대 규칙, CLAUDE.md)
 *   그 밖         → 정적 페이지(deploy/site, Cloudflare 가 먼저 내준다. /privacy → privacy.html)
 * 접속 기록(로그)은 켜지 않는다(개인정보처리방침과 맞춤, wrangler.jsonc observability).
 */
import type { Env } from './env.ts';

export { GameHub } from './game-hub.ts';

/** 게임 방은 하나. 처음 만들 때 아시아·태평양 데이터센터에 두게 한다(대한민국 이용자) */
function hub(env: Env): DurableObjectStub {
  return env.GAME.get(env.GAME.idFromName('main'), { locationHint: 'apac' });
}

/** 업데이트 묶음: latest.json 은 늘 새로 읽게, bundles/<빌드 번호>.zip 은 이름이 바뀌지 않으니 오래 캐시 */
async function appFile(req: Request, env: Env, path: string): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
  if (path !== '/latest.json' && !/^\/bundles\/[\w.+-]+\.zip$/.test(path)) return new Response('Not found', { status: 404 });
  const res = await env.APP.fetch(new Request(`https://app.internal${path}`, { method: req.method }));
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', '*'); // 앱(https://localhost)이 읽는다
  headers.set('Cache-Control', path === '/latest.json' ? 'no-cache' : 'public, max-age=31536000, immutable');
  return new Response(res.body, { status: res.status, headers });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws' || url.pathname === '/health') return hub(env).fetch(req);
    if (url.pathname.startsWith('/app/')) return appFile(req, env, url.pathname.slice(4));
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
