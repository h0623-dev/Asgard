/**
 * Cloudflare 게임 Worker(cloudflare/wrangler.jsonc). 주소 하나로 Node 서버 + Caddy(deploy/)가 하던 일을 한다.
 *   /ws, /health          → 게임 방 Durable Object(game-hub.ts)
 *   /app/latest.json      → 게임 방이 읽어 둔 안내 파일(게임 방이 업데이트를 요구하는 빌드와 늘 같다)
 *   /app/bundles/<…>.zip  → 업데이트 묶음(KV). 자동 업데이트(절대 규칙, CLAUDE.md)
 *   /, /privacy, /delete-account → 정적 페이지(deploy/site/*.html, 이 코드 안에 들어 있다)
 *   /admin/reports, /admin/gifts → 운영자 신고 보기·선물 코드(게임 방, server/admin.ts). 비밀 값 ADMIN_TOKEN 이 없으면 404
 * 접속 기록(로그)은 켜지 않는다(개인정보처리방침과 맞춤, wrangler.jsonc observability).
 */
import deletePage from '../deploy/site/delete-account.html';
import indexPage from '../deploy/site/index.html';
import privacyPage from '../deploy/site/privacy.html';
import type { Env } from './env.ts';

export { GameHub } from './game-hub.ts';

const PAGES: Record<string, string> = {
  '/': indexPage,
  '/index.html': indexPage,
  '/privacy': privacyPage,
  '/privacy/': privacyPage,
  '/privacy.html': privacyPage,
  '/delete-account': deletePage,
  '/delete-account/': deletePage,
  '/delete-account.html': deletePage,
};

/** 게임 방은 하나. 처음 만들 때 아시아·태평양 데이터센터에 두게 한다(대한민국 이용자) */
function hub(env: Env): DurableObjectStub {
  return env.GAME.get(env.GAME.idFromName('main'), { locationHint: 'apac' });
}

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

/** 업데이트 묶음: latest.json 은 늘 새로 읽게, bundles/<빌드 번호>.zip 은 이름이 바뀌지 않으니 오래 캐시 */
async function appFile(req: Request, env: Env, path: string): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
  const cors = { 'Access-Control-Allow-Origin': '*' }; // 앱(https://localhost)이 읽는다
  if (path === '/latest.json') {
    const res = await hub(env).fetch('https://hub.internal/app/latest.json');
    return withHeaders(res, { ...cors, 'Cache-Control': 'no-cache' });
  }
  const m = /^\/bundles\/([\w.+-]+\.zip)$/.exec(path);
  if (!m) return new Response('Not found', { status: 404 });
  const zip = await env.RELEASES.get(`bundles/${m[1]}`, { type: 'arrayBuffer', cacheTtl: 86_400 });
  if (!zip) return new Response('Not found', { status: 404, headers: cors });
  return new Response(req.method === 'HEAD' ? null : zip, {
    headers: {
      ...cors,
      'Content-Type': 'application/zip',
      'Content-Length': String(zip.byteLength),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}

function page(req: Request, html: string): Response {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
  return new Response(req.method === 'HEAD' ? null : html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws' || url.pathname === '/health' || url.pathname.startsWith('/admin/')) return hub(env).fetch(req);
    if (url.pathname.startsWith('/app/')) return appFile(req, env, url.pathname.slice(4));
    const html = PAGES[url.pathname];
    if (html !== undefined) return page(req, html);
    return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  },
} satisfies ExportedHandler<Env>;
