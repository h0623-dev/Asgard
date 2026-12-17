/**
 * 게임 서버 실행: node server/main.ts  (Node 24 이상, TypeScript를 그대로 실행)
 *
 * 환경 변수
 *   PORT      기본 8787
 *   DB_FILE   기본 ./data/game.db (SQLite 파일)
 *   INACTIVE_DAYS  기본 365. 이 기간 동안 접속하지 않은 손님 계정은 지운다(개인정보처리방침과 맞춤)
 *   RELEASE_MANIFEST  자동 업데이트 안내 파일(npm run release:web 이 만든 latest.json, compose 에서는 /release/latest.json).
 *                     빌드 번호가 다른 앱에는 "업데이트가 필요합니다"를 보낸다. 없으면 확인하지 않는다(개발용)
 *   GOOGLE_WEB_CLIENT_ID  Google 로그인(server/google.ts). Google Cloud 콘솔의 웹 OAuth 클라이언트 ID. 없으면 손님 계정만 쓴다
 *   PLAY_LICENSE_KEY  다이아 충전(server/play-billing.ts). Play Console 의 앱 공개 라이선스 키(Base64 한 줄). 없으면 충전을 받지 않는다
 *   ADMIN_TOKEN  운영자 화면(신고 보기 /admin/reports, 선물 코드 /admin/gifts — server/admin.ts)의 비밀 값(16자 이상). 없으면 그 화면이 없다
 *
 * GET /health 로 상태를 확인할 수 있다. 게임은 같은 주소의 WebSocket(/ws)으로 접속한다.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { WebSocketServer } from 'ws';
import { REPORT_KEEP_DAYS } from '../src/shared/report.ts';
import { AdminGuard, adminFetch } from './admin.ts';
import { GameServer } from './game-server.ts';
import { googleClientId, googleVerifier } from './google.ts';
import { playLicenseKey, playVerifier } from './play-billing.ts';
import { watchRelease } from './release.ts';
import { SqliteStore } from './sqlite.ts';
import { PURCHASE_KEEP_DAYS } from './store.ts';

const port = Number(process.env.PORT ?? 8787);
const store = new SqliteStore(process.env.DB_FILE ?? './data/game.db');
const googleId = googleClientId(process.env);
const playKey = playLicenseKey(process.env);
const game = new GameServer({
  store,
  google: googleId ? googleVerifier(googleId) : null,
  play: playKey ? playVerifier(playKey) : null,
  log: (m) => console.log(new Date().toISOString(), m),
});
console.log(`Google 로그인: ${googleId ? '켜짐' : '꺼짐(GOOGLE_WEB_CLIENT_ID 없음)'}`);
console.log(`다이아 충전: ${playKey ? '켜짐' : '꺼짐(PLAY_LICENSE_KEY 없음)'}`);

/** 운영자 화면: Node 요청을 웹 표준 Request 로 바꿔 server/admin.ts 에 넘긴다 */
const adminGuard = new AdminGuard();
async function admin(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 4096) { res.writeHead(413).end(); return; }
    chunks.push(c as Buffer);
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const method = req.method ?? 'GET';
  const out = await adminFetch(new Request(`http://localhost${req.url}`, { method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks) }), game, process.env.ADMIN_TOKEN, adminGuard);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}

const http = createServer((req, res) => {
  if (req.url?.startsWith('/admin/')) { admin(req, res).catch(() => res.writeHead(500).end()); return; }
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, ...game.stats() }));
    return;
  }
  res.writeHead(404).end();
});
const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 8192 }) // Google ID 토큰(1~2KB)이 들어가는 메시지까지;
game.attach(wss);
http.listen(port, () => console.log(`game server on :${port} (ws path /ws)`));

// 오래 쓰지 않은 계정 정리: 켤 때와 하루에 한 번
const DAY = 24 * 60 * 60 * 1000;
const inactiveDays = Number(process.env.INACTIVE_DAYS ?? 365);
const purge = () => {
  if (!(inactiveDays > 0)) return;
  const n = store.purge(Date.now() - inactiveDays * DAY);
  if (n) console.log(new Date().toISOString(), `purged ${n} accounts unused for ${inactiveDays} days`);
};
// 보관 기간이 지난 신고 기록·결제 기록 정리
const purgeReports = () => {
  const n = store.purgeReports(Date.now() - REPORT_KEEP_DAYS * DAY);
  if (n) console.log(new Date().toISOString(), `purged ${n} reports older than ${REPORT_KEEP_DAYS} days`);
  const b = store.purgePurchases(Date.now() - PURCHASE_KEEP_DAYS * DAY);
  if (b) console.log(new Date().toISOString(), `purged ${b} purchase records older than ${PURCHASE_KEEP_DAYS} days`);
};
purge();
purgeReports();
const purgeTimer = setInterval(() => { purge(); purgeReports(); }, DAY);

// 자동 업데이트: 새 묶음을 내보내면(latest.json 이 바뀌면) 예전 앱에 업데이트를 요구한다
const releaseFile = process.env.RELEASE_MANIFEST;
const stopRelease = releaseFile
  ? watchRelease(releaseFile, (build) => {
    console.log(new Date().toISOString(), `release: ${build ?? '(없음 — 확인 안 함)'}`);
    game.setRelease(build);
  })
  : () => {};

const shutdown = () => { clearInterval(purgeTimer); stopRelease(); game.close(); wss.close(); http.close(); store.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
