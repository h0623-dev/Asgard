/**
 * Cloudflare 에서 도는 게임 서버: Durable Object 하나에 server/game-server.ts 의 GameServer 를 그대로 올린다.
 *
 * - 모든 접속(WebSocket /ws)이 이 한 곳으로 모인다 → 빠른 대전 줄·방·판이 Node 서버와 똑같이 한 메모리에 있다.
 * - 계정은 이 Durable Object 안의 SQLite 에 저장한다(server/store.ts 의 SqlStore, Node 서버와 같은 표).
 * - 자동 업데이트(절대 규칙, CLAUDE.md): KV(RELEASES)의 latest.json 을 30초마다 읽어, 빌드 번호가 바뀌면
 *   GameServer.setRelease → 접속 중인 예전 앱에 "업데이트가 필요합니다"를 보낸다(Node 서버의 release.ts 와 같은 일).
 *   앱이 받는 /app/latest.json 도 여기서 읽어 둔 것을 내준다 → 업데이트를 요구한 빌드와 앱이 받는 빌드가 늘 같다
 *   (KV 는 데이터센터마다 1분쯤 늦게 바뀔 수 있어서, 앱이 KV 를 따로 읽으면 잠깐 예전 안내를 받을 수 있다).
 * - 오래 쓰지 않은 계정·오래된 신고 기록 정리는 하루에 한 번 알람으로 한다.
 * - 운영자 화면(신고 /admin/reports, 선물 코드 /admin/gifts — server/admin.ts): 비밀 값 ADMIN_TOKEN 이 있을 때만 열린다.
 * - 접속이 하나라도 있는 동안 깨어 있다(판 진행 타이머가 돌아야 하므로 WebSocket Hibernation 을 쓰지 않는다).
 *   코드를 새로 올리거나 Cloudflare 가 옮기면 다시 시작되며, 그때 진행 중이던 판은 사라지고 앱은 다시 접속한다.
 */
import { DurableObject } from 'cloudflare:workers';
import { REPORT_KEEP_DAYS } from '../src/shared/report.ts';
import { AdminGuard, adminFetch } from '../server/admin.ts';
import { GameServer } from '../server/game-server.ts';
import { googleClientId, googleVerifier } from '../server/google.ts';
import { playLicenseKey, playVerifier } from '../server/play-billing.ts';
import { releaseVersion } from '../server/manifest.ts';
import { PURCHASE_KEEP_DAYS, SqlStore, type SqlDb, type SqlValue } from '../server/store.ts';
import type { Env } from './env.ts';

const DAY = 24 * 60 * 60 * 1000;
const RELEASE_EVERY_MS = 30_000;

function doSql(sql: SqlStorage): SqlDb {
  return {
    run: (q: string, ...p: SqlValue[]) => { sql.exec(q, ...p).toArray(); },
    get: <T>(q: string, ...p: SqlValue[]) => sql.exec(q, ...p).toArray()[0] as T | undefined,
    all: <T>(q: string, ...p: SqlValue[]) => sql.exec(q, ...p).toArray() as T[],
    close: () => {},
  };
}

export class GameHub extends DurableObject<Env> {
  private readonly game: GameServer;
  private readonly store: SqlStore;
  /** 지금 내보낸 latest.json 원문(없으면 null) */
  private manifest: string | null = null;
  /** 이 게임 방이 돌고 있는 Cloudflare 데이터센터(공항 코드, 예: NRT 도쿄). 개인정보처리방침의 국외 이전 칸에 적는다 */
  private colo = '';
  /** colo 를 못 찾았을 때 그 까닭(/health 에 함께 보인다) */
  private coloError = '';
  private coloTriedAt = 0;
  private readonly adminGuard = new AdminGuard();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new SqlStore(doSql(ctx.storage.sql));
    const clientId = googleClientId(env as unknown as Record<string, unknown>);
    const playKey = playLicenseKey(env as unknown as Record<string, unknown>);
    this.game = new GameServer({
      store: this.store,
      google: clientId ? googleVerifier(clientId) : null,
      play: playKey ? playVerifier(playKey) : null,
      log: (m) => console.log(m),
    });
    this.game.start();
    console.log(`Google 로그인: ${clientId ? '켜짐' : '꺼짐(GOOGLE_WEB_CLIENT_ID 없음)'}`);
    console.log(`다이아 충전: ${playKey ? '켜짐' : '꺼짐(PLAY_LICENSE_KEY 없음)'}`);
    // 첫 접속을 받기 전에 지금 내보낸 빌드 번호를 안다(예전 앱이 그 사이에 들어오지 않게)
    void ctx.blockConcurrencyWhile(async () => {
      await this.checkRelease();
      void this.findColo();
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + 60_000);
    });
    setInterval(() => void this.checkRelease(), RELEASE_EVERY_MS);
  }

  /** KV 의 latest.json → 빌드 번호. 아직 내보낸 것이 없으면 확인하지 않는다 */
  private async checkRelease(): Promise<void> {
    try {
      const text = await this.env.RELEASES.get('latest.json', { cacheTtl: 30 });
      if (text === null) { this.manifest = null; this.game.setRelease(null); return; }
      const v = releaseVersion(text);
      if (v === undefined) return; // 깨진 안내 파일: 지난 값을 그대로 둔다
      this.manifest = text;
      this.game.setRelease(v);
    } catch { /* 잠깐 못 읽으면 지난 값을 그대로 둔다 */ }
  }

  /** 이 게임 방에서 Cloudflare 로 나가는 요청이 지나는 데이터센터 = 게임 방이 있는 곳 */
  private async findColo(): Promise<void> {
    this.coloTriedAt = Date.now();
    for (const url of ['https://www.cloudflare.com/cdn-cgi/trace', 'https://one.one.one.one/cdn-cgi/trace', 'https://speed.cloudflare.com/meta']) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        const text = await res.text();
        const m = /^colo=(\w+)$/m.exec(text) ?? /"colo"\s*:\s*"(\w+)"/.exec(text);
        if (m) { this.colo = m[1]!; this.coloError = ''; return; }
        this.coloError = `${new URL(url).host} ${res.status}`;
      } catch (e) {
        this.coloError = `${new URL(url).host} ${e instanceof Error ? e.message : String(e)}`.slice(0, 200);
      }
    }
  }

  /** 하루에 한 번: 오래 쓰지 않은 계정, 보관 기간이 지난 신고 기록·결제 기록 정리(개인정보처리방침) */
  async alarm(): Promise<void> {
    const days = Number(this.env.INACTIVE_DAYS ?? 365);
    if (days > 0) {
      const n = this.store.purge(Date.now() - days * DAY);
      if (n) console.log(`purged ${n} accounts unused for ${days} days`);
    }
    const r = this.store.purgeReports(Date.now() - REPORT_KEEP_DAYS * DAY);
    if (r) console.log(`purged ${r} reports older than ${REPORT_KEEP_DAYS} days`);
    const b = this.store.purgePurchases(Date.now() - PURCHASE_KEEP_DAYS * DAY);
    if (b) console.log(`purged ${b} purchase records older than ${PURCHASE_KEEP_DAYS} days`);
    await this.ctx.storage.setAlarm(Date.now() + DAY);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health') {
      if (!this.colo && Date.now() - this.coloTriedAt > 60_000) await this.findColo(); // 처음에 못 찾았으면 1분에 한 번 다시
      return Response.json({ ok: true, ...this.game.stats(), colo: this.colo, ...(this.colo ? {} : { coloError: this.coloError }) });
    }
    if (url.pathname.startsWith('/admin/')) return adminFetch(req, this.game, this.env.ADMIN_TOKEN, this.adminGuard);
    if (url.pathname === '/app/latest.json') {
      if (this.manifest === null) return new Response('Not found', { status: 404 });
      return new Response(this.manifest, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket 으로 접속하세요', { status: 426 });
    const pair = new WebSocketPair();
    const client = pair[0];
    const ws = pair[1];
    ws.accept();
    const on = this.game.connect({
      isOpen: () => ws.readyState === WebSocket.OPEN,
      send: (t) => ws.send(t),
      close: () => { try { ws.close(1000, 'bye'); } catch { /* 이미 닫힘 */ } },
    });
    ws.addEventListener('message', (e) => on.message(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data)));
    ws.addEventListener('close', () => on.close());
    ws.addEventListener('error', () => on.close());
    return new Response(null, { status: 101, webSocket: client });
  }
}
