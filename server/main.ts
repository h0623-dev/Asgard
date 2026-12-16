/**
 * 게임 서버 실행: node server/main.ts  (Node 24 이상, TypeScript를 그대로 실행)
 *
 * 환경 변수
 *   PORT      기본 8787
 *   DB_FILE   기본 ./data/game.db (SQLite 파일)
 *   INACTIVE_DAYS  기본 365. 이 기간 동안 접속하지 않은 손님 계정은 지운다(개인정보처리방침과 맞춤)
 *   RELEASE_MANIFEST  자동 업데이트 안내 파일(npm run release:web 이 만든 latest.json, compose 에서는 /release/latest.json).
 *                     빌드 번호가 다른 앱에는 "업데이트가 필요합니다"를 보낸다. 없으면 확인하지 않는다(개발용)
 *   PLAY_GAMES_APP_ID, GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET
 *                     Google Play 게임즈 로그인(server/google.ts). 셋 다 있어야 켜지고, 없으면 손님 계정만 쓴다
 *
 * GET /health 로 상태를 확인할 수 있다. 게임은 같은 주소의 WebSocket(/ws)으로 접속한다.
 */
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { GameServer } from './game-server.ts';
import { playGamesConfig, playGamesVerifier } from './google.ts';
import { watchRelease } from './release.ts';
import { SqliteStore } from './store.ts';

const port = Number(process.env.PORT ?? 8787);
const store = new SqliteStore(process.env.DB_FILE ?? './data/game.db');
const playGames = playGamesConfig();
const game = new GameServer({
  store,
  google: playGames ? playGamesVerifier(playGames) : null,
  log: (m) => console.log(new Date().toISOString(), m),
});
console.log(`Google Play 게임즈 로그인: ${playGames ? '켜짐' : '꺼짐(PLAY_GAMES_APP_ID·GOOGLE_OAUTH_CLIENT_ID·GOOGLE_OAUTH_CLIENT_SECRET 없음)'}`);

const http = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, ...game.stats() }));
    return;
  }
  res.writeHead(404).end();
});
const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 4096 });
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
purge();
const purgeTimer = setInterval(purge, DAY);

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
