/**
 * 온라인 대전 서버(권위 서버).
 *
 * - 손님 계정(토큰) → 프로필(코인, 캐릭터, 팀)
 * - 판 방식: 개인전(4명), 2:2 팀전(4명), 3:3 팀전(6명). 판(지도)은 무작위 또는 방장·연습에서 고른다
 * - 빠른 대전: 판 방식마다 따로 줄을 서서 자리가 차면 시작, QUEUE_SECONDS가 지나면 빈자리를 봇으로 채워 시작
 * - 방 만들기: 4글자 코드로 친구 초대, 방장이 판 방식·판을 고르고 시작(빈자리는 봇). 팀전은 각자 편을 고른다
 * - 연습: 봇과 바로 시작(보상 절반)
 * - 판 진행: 모든 주사위·규칙은 서버가 처리, 행동 제한 시간이 지나면 봇이 대신 둔다
 *   (전투 카드·기술은 무작위로 나오므로 전투 때 기다리는 일이 없다)
 * - 연결이 끊기면 그동안 봇이 대신 두고, 다시 접속하면 같은 자리로 돌아온다
 * - Google 로그인(google.ts): 손님 계정을 Google 계정에 연결하고, 다른 기기·다시 설치한 앱에서 Google 로 기록을 되찾는다
 * - 채팅: 광장(판 밖의 모두) · 방 · 판(모두 / 우리 편). 글은 src/shared/chat.ts 로 다듬고(욕설·주소 가림) 같은 곳의 사람에게만
 *   보낸다. 저장하지 않는다 — 광장의 최근 글 PLAZA_HISTORY 개만 메모리에 두어 새로 들어온 사람에게 보여 준다
 * - 광장 접속자 목록(이름·대표 캐릭터·상태)과 방으로 부르기(초대)
 * - 귓속말: 접속한 친구 한 명에게만(chat 의 ch 'friend', to). 길드(src/shared/guild.ts): 만들기·들어가기·나가기·내보내기·길드장 넘기기·공지,
 *   길드 채팅은 접속한 길드원에게. 길드 채팅의 최근 글 GUILD_HISTORY 개만 메모리에 둔다(저장하지 않는다)
 * - 친구(src/shared/friends.ts): 이름(접속한 사람)이나 친구 코드로 신청 → 받은 사람이 수락하면 친구. 친구 목록은 저장소에 두고,
 *   친구의 지금 상태(로비·방·대전 중·접속 안 함)와 방 코드를 plazaMs 마다 바뀌었을 때 보낸다. 친구가 접속하면 알린다
 * - 신고(src/shared/report.ts): 신고를 저장소에 남기고(신고된 사람의 최근 채팅 글을 함께), 채팅·닉네임 신고가 여럿 쌓이면
 *   저절로 제재한다(채팅 막기·손님 이름으로 바꾸기). 운영자는 reportList(/admin/reports)로 본다
 * - 선물 코드(src/shared/gift.ts): 운영자가 /admin/gifts 에서 만든 코드를 넣으면 보상을 바로 준다. 한 계정은 한 묶음에서 하나만,
 *   틀린 코드는 계정마다 GIFT_TRY_MS 동안 GIFT_TRY_MAX 번까지
 * - 다이아 충전(src/shared/wallet.ts, play-billing.ts): 앱이 보낸 Google Play 구매 정보의 서명을 확인하고, 결제를 한 이 계정(공개 번호)인지 본 뒤
 *   다이아를 넣는다. 한 구매 토큰은 한 번만(저장소 purchases). 앱은 답을 받은 뒤에만 Google Play 에 결제를 끝냈다(consume)고 알린다
 */
import { randomBytes, randomInt } from 'node:crypto';
import type { WebSocketServer } from 'ws';
import { botAction, fallbackAction } from '../src/shared/ai.ts';
import { CHAR_IDS, MODES, boardFits, boardFor, isBoardId, isModeId, type BoardId, type CharId, type ModeId } from '../src/shared/data.ts';
import { cleanChat, hasBadWord } from '../src/shared/chat.ts';
import { addMail, claimMail, claimMission, dailyUpdate, track, trackMatch } from '../src/shared/daily.ts';
import { FRIEND_GOT_MAX, FRIEND_MAX, FRIEND_SENT_MAX, normalizeFriendCode, type FriendRel } from '../src/shared/friends.ts';
import {
  GUILD_COST, GUILD_GAP_MS, GUILD_HISTORY, GUILD_KICK_MS, GUILD_LIST_MAX, GUILD_MAX, GUILD_NAME_MAX, GUILD_NOTICE_MAX, guildNameError,
} from '../src/shared/guild.ts';
import { setDeck, useDeck, deckOf } from '../src/shared/deck.ts';
import { claimDex } from '../src/shared/dex.ts';
import { botLook, buyDeco, lookOf, wearDeco, type Look } from '../src/shared/deco.ts';
import { averageLevel, botDeck, botName, botTeam, shuffle } from '../src/shared/match.ts';
import {
  applyMatch, levelUp, rollSeason, setTeam, summon, teamOf, validName, type MatchKind, type Profile, type ProfileResult,
} from '../src/shared/progression.ts';
import { seasonOf } from '../src/shared/ranking.ts';
import {
  AUTO_SANCTION, EVIDENCE_LINES, EVIDENCE_MS, MUTE_MS, REPORTER_MIN_GAMES, REPORTS_PER_DAY, REPORT_AGAIN_MS, REPORT_REASON_NAMES,
  SANCTION_REPORTERS, SANCTION_WINDOW_MS, cleanReportText, isReportReason, kstTime, muteText, type ReportReason,
} from '../src/shared/report.ts';
import { sparkDeco, sparkShard, sparkSummon } from '../src/shared/sparks.ts';
import { applyStory, openStarBox, stageBoard, stageOf, stageOpen, storySetup } from '../src/shared/story.ts';
import { completeTutorial } from '../src/shared/tutorial.ts';
import {
  CHAT_CHANNELS, EMOTES, PLAZA_HISTORY, PLAZA_LIST_MAX, PROTOCOL_VERSION, QUEUE_SECONDS, TURN_SECONDS, animMs, startDelayMs,
  RANKING_MAX, WATCH_MAX,
  type BoardPick, type LiveMatch, type ChatChannel, type ChatLine, type ClientMsg, type Friend, type GuildInfo, type GuildMember, type GuildRow, type OnlineUser, type RankRow, type RecordSummary, type SeatInfo, type ServerMsg, type UserState,
} from '../src/shared/protocol.ts';
import {
  act, createGame, eventFor, isTeamMode, isVersus, resultPlace, viewFor, waitingSeats,
  type Action, type GameEvent, type GameState, type TeamMember,
} from '../src/shared/rules.ts';
import { gemPack, packGems, pay } from '../src/shared/wallet.ts';
import type { GoogleVerifier } from './google.ts';
import { PLAY_PACKAGE, parsePurchase, type PlayVerifier } from './play-billing.ts';
import type { AdminAct, AdminGift, AdminGiftCreate, AdminReport } from './admin.ts';
import { googleKey, guestName, hashToken, publicId, type GuildRec, type ProfileStore, type ReportRow } from './store.ts';
import {
  GIFT_BATCH_MAX, GIFT_CODE_CHARS, GIFT_CODE_LEN, GIFT_TRY_MAX, GIFT_TRY_MS, cleanGiftReward, giftText, giveGift, normalizeGiftCode, type GiftReward,
} from '../src/shared/gift.ts';

export { publicId };

export interface ServerOptions {
  store: ProfileStore;
  turnSeconds?: number;
  queueSeconds?: number;
  /** 애니메이션 대기 배율(테스트는 0) */
  animScale?: number;
  /** 봇이 생각하는 척하는 시간(ms) */
  botThinkMs?: number;
  log?: (msg: string) => void;
  /** Google 로그인 확인(google.ts). 없으면 Google 로그인을 받지 않는다 */
  google?: GoogleVerifier | null;
  /** 광장을 연 사람에게 접속자 목록을 다시 보내는 간격(ms, 바뀌었을 때만) */
  plazaMs?: number;
  /** Google Play 결제 확인(play-billing.ts). 없으면 다이아 충전을 받지 않는다 */
  play?: PlayVerifier | null;
}

/** 채팅 사이 최소 간격(ms) */
const CHAT_GAP_MS = 1000;
/** 같은 글을 다시 보낼 수 있는 간격(ms) */
const CHAT_REPEAT_MS = 5000;
/** 초대 사이 최소 간격(ms) */
const INVITE_GAP_MS = 3000;
/** 친구 신청 사이 최소 간격(ms) */
const FRIEND_GAP_MS = 1000;
/** 같은 사람에게 다시 친구 신청할 수 있는 간격(ms, 거절당한 뒤 잇달아 보내지 못하게) */
const FRIEND_AGAIN_MS = 10 * 60_000;
/** 이보다 짧게 끊겼다 다시 붙으면 친구에게 접속 알림을 다시 보내지 않는다(ms) */
const ONLINE_NOTE_MS = 2 * 60_000;
/** 광장에 보여 주는 지금 하는 판 수 */
const LIVE_MATCH_MAX = 20;
/** 랭킹 목록을 다시 읽는 간격(ms, 그동안은 읽어 둔 것을 보낸다) */
const RANKING_CACHE_MS = 10_000;
/** 충전 기록을 몇 줄까지 보여 주나 */
const PURCHASE_LIST_MAX = 50;
/** 한 연결이 동시에 확인하는 결제 수 */
const PURCHASE_BUSY_MAX = 4;
/** 이번 시즌 랭크 점수(랭크전을 했을 때만) */
const pointsOf = (p: Profile, season: string): number | undefined => (p.rank.season === season && p.rank.games > 0 ? p.rank.points : undefined);

/** 친구 관계 하나(접속할 때와 바뀔 때 저장소에서 읽어 둔다). 이름 등은 읽은 때의 것, 접속한 친구는 지금 것을 쓴다 */
interface FriendRec { id: string; uid: string; rel: FriendRel; at: number; name: string; lead: CharId; games: number; firsts: number; points?: number }
const countRel = (list: { rel: FriendRel }[], rel: FriendRel) => list.filter((f) => f.rel === rel).length;
/** 길드 채팅의 지난 글을 메모리에 두는 시간 */
const GUILD_HISTORY_MS = 24 * 3600_000;
/** 읽어 둔 길드 정보를 다시 쓰는 시간(길드원의 이름·대표 캐릭터는 접속한 사람이면 바로 바뀐다) */
const GUILD_CACHE_MS = 60_000;
/** 읽어 둔 길드원 한 명(접속하지 않은 사람의 이름·대표 캐릭터·판 수) */
interface GuildCacheMember { id: string; uid: string; at: number; name: string; lead: CharId; games: number; points?: number }


/**
 * 접속 하나. Node 서버의 ws(attach)와 Cloudflare Durable Object 의 WebSocket(cloudflare/game-hub.ts)을 같은 모양으로 맞춘다
 */
export interface Conn {
  /** 지금 보낼 수 있나 */
  isOpen(): boolean;
  send(text: string): void;
  close(): void;
  /** 응답하지 않는 연결을 바로 끊는다(없으면 close) */
  terminate?(): void;
  /** 살아 있는지 묻는다(ws 의 ping → pong 으로 답이 옴). 없으면 묻지 않고, 끊김은 close 로만 안다 */
  ping?(): void;
}

/** connect() 가 돌려주는, 연결에서 일어난 일을 알리는 함수들 */
export interface ConnEvents {
  message(data: string): void;
  pong(): void;
  close(): void;
}

/** 메시지 하나의 최대 길이(Google ID 토큰 1~2KB 가 들어가는 메시지까지) */
export const MAX_MESSAGE = 8192;

class Session {
  profile: Profile | null = null;
  match: Match | null = null;
  seat = -1;
  room: Room | null = null;
  /** 빠른 대전 줄에 선 판 방식 */
  queued: ModeId | null = null;
  alive = true;
  lastEmote = 0;
  budget = 20;
  /** 앱의 빌드 번호(hello) */
  build = '';
  /** 이 연결의 hello 가 방금 만든 손님 계정(Google 로 기존 기록을 찾으면 묻지 않고 바꾼다) */
  fresh = false;
  /** Google 확인 중(한 번에 하나만) */
  googleBusy = false;
  /** Google 계정이 다른 기록에 연결되어 있어 바꿀지 묻는 중: 그 Google key */
  pendingGoogle: string | null = null;
  /** 공개 번호(publicId) */
  uid = '';
  /** 광장 화면을 열어 두었다(접속자 목록을 받는다) */
  plazaOpen = false;
  lastChat = 0;
  lastChatText = '';
  lastInvite = 0;
  lastReport = 0;
  /** 내 친구 코드 */
  friendCode = '';
  friends: FriendRec[] = [];
  /** 마지막으로 보낸 친구 목록(바뀌었을 때만 다시 보낸다) */
  lastFriends = '';
  lastFriendAdd = 0;
  /** 이 연결에서 친구 신청을 보낸 계정 → 그때 */
  requested = new Map<string, number>();
  /** 든 길드 id */
  guild: string | null = null;
  /** 마지막으로 보낸 길드 정보(바뀌었을 때만 다시 보낸다) */
  lastGuild = '';
  lastGuildAct = 0;
  lastGuildList = 0;
  /** 관전하는 판 */
  watching: Match | null = null;
  /** 확인 중인 결제 수 */
  buying = 0;
  readonly conn: Conn;
  constructor(conn: Conn) { this.conn = conn; }
}

/** look: 판을 시작할 때의 꾸미기(사람은 프로필, AI 는 무작위) */
interface SeatRt { session: Session | null; profileId: string | null; name: string; bot: boolean; connected: boolean; team: TeamMember[]; look: Look }

interface Match {
  id: string;
  state: GameState;
  seats: SeatRt[];
  practice: boolean;
  /** 랭크전(빠른 대전) / 친선전(방) / 연습(이야기 판도 연습으로 친다) */
  kind: MatchKind;
  /** 이야기 판이면 단계 id(혼자, 보상은 applyStory) */
  story?: string;
  /** 시작할 때 사람 수(랭크 점수: 다른 사람이 있었나) */
  humans: number;
  /** 관전하는 사람들(판 자리는 없다) */
  watchers: Set<Session>;
  timer: ReturnType<typeof setTimeout> | null;
  deadlineAt: number;
  ended: boolean;
}

interface RoomMember { s: Session; side: number }
interface Room { code: string; host: Session; members: RoomMember[]; mode: ModeId; board: BoardPick }
interface Queue { list: Session[]; timer: ReturnType<typeof setTimeout> | null; started: number }

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 클라이언트가 보낸 행동을 검사해 정해진 모양으로만 받는다 */
function parseAction(a: unknown): Action | null {
  if (!a || typeof a !== 'object') return null;
  const x = a as Record<string, unknown>;
  const int = (v: unknown) => (Number.isInteger(v) ? (v as number) : null);
  switch (x.t) {
    case 'roll': return { t: 'roll' };
    case 'item': return int(x.slot) === null ? null : { t: 'item', slot: x.slot as number };
    case 'skill': return int(x.idx) === null ? null : { t: 'skill', idx: x.idx as number };
    case 'branch': return int(x.choice) === null ? null : { t: 'branch', choice: x.choice as number };
    case 'challenge': return typeof x.fight === 'boolean' ? { t: 'challenge', fight: x.fight } : null;
    default: return null;
  }
}
const isCharId = (x: unknown): x is CharId => typeof x === 'string' && (CHAR_IDS as readonly string[]).includes(x);
const modeOf = (x: unknown): ModeId => (isModeId(x) ? x : 'solo');
const boardPick = (x: unknown): BoardPick | null => (x === 'random' || isBoardId(x) ? x : null);
/** Google 계정에 연결된 기록을 바꿀지 물을 때 보여 줄 것 */
const summary = (p: Profile): RecordSummary => ({
  name: p.name, coins: p.coins, chars: Object.keys(p.chars).length, games: p.stats.games, firsts: p.stats.firsts,
});

export class GameServer {
  private sessions = new Set<Session>();
  private queues = new Map<ModeId, Queue>();
  private rooms = new Map<string, Room>();
  private matches = new Map<string, Match>();
  /** 프로필 id → 진행 중인 판(재접속용) */
  private active = new Map<string, Match>();
  /** 프로필 id → 접속한 연결(친구 상태) */
  private online = new Map<string, Session>();
  /** 프로필 id → 마지막으로 끊긴 때(잠깐 끊겼다 다시 붙으면 접속 알림을 다시 보내지 않는다) */
  private lastSeen = new Map<string, number>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private plazaTimer: ReturnType<typeof setInterval> | null = null;
  /** 광장의 최근 글(메모리에만, 서버가 다시 켜지면 사라진다) */
  private plazaHistory: ChatLine[] = [];
  private chatSeq = 0;
  /** 프로필 id → 그 사람의 최근 채팅 글(신고에 붙인다. 메모리에만, EVIDENCE_MS 가 지나면 버린다) */
  /** 계정 → 틀린 선물 코드를 넣은 때(GIFT_TRY_MS 안의 것만 센다) */
  private giftFails = new Map<string, number[]>();
  /** to: 귓속말을 받은 계정, g: 길드 채팅의 길드(신고한 사람이 받은 귓속말·같은 길드 글만 증거로 붙인다) */
  private recentChat = new Map<string, { at: number; ch: ChatChannel; text: string; to?: string; g?: string }[]>();
  /** 길드 id → 길드 채팅의 최근 글(메모리에만, GUILD_HISTORY_MS 가 지나면 버린다) */
  private guildChat = new Map<string, ChatLine[]>();
  /** 길드 id → 저장소에서 읽은 길드와 길드원(GUILD_CACHE_MS 동안 다시 쓴다. 길드가 바뀌면 버린다) */
  private guildCache = new Map<string, { at: number; rec: GuildRec; members: GuildCacheMember[] }>();
  /** `${길드}\n${계정}` → 길드장이 내보낸 사람이 다시 들어올 수 있는 때 */
  private guildBans = new Map<string, number>();
  /** 마지막으로 보낸 접속자 목록(바뀌었을 때만 다시 보낸다) */
  private lastUsers = '';
  /** 읽어 둔 랭킹(RANKING_CACHE_MS 동안 다시 쓴다) */
  private rankCache: { season: string; at: number; top: RankRow[] } | null = null;
  private readonly plazaMs: number;
  private readonly store: ProfileStore;
  private readonly turnMs: number;
  private readonly queueMs: number;
  private readonly animScale: number;
  private readonly botThinkMs: number;
  private readonly log: (msg: string) => void;
  private readonly verifyGoogle: GoogleVerifier | null;
  private readonly verifyPlay: PlayVerifier | null;
  /** 지금 내보낸 업데이트 묶음의 빌드 번호(latest.json). 이것과 다른 앱은 업데이트를 요구한다. null 이면 확인 안 함 */
  private release: string | null = null;

  constructor(opts: ServerOptions) {
    this.store = opts.store;
    this.turnMs = (opts.turnSeconds ?? TURN_SECONDS) * 1000;
    this.queueMs = (opts.queueSeconds ?? QUEUE_SECONDS) * 1000;
    this.animScale = opts.animScale ?? 1;
    this.botThinkMs = opts.botThinkMs ?? 700;
    this.log = opts.log ?? (() => {});
    this.verifyGoogle = opts.google ?? null;
    this.verifyPlay = opts.play ?? null;
    this.plazaMs = opts.plazaMs ?? 2000;
  }

  /** Node 서버(server/main.ts, 테스트): ws 의 WebSocketServer 에 붙인다 */
  attach(wss: WebSocketServer): void {
    wss.on('connection', (ws) => {
      const on = this.connect({
        isOpen: () => ws.readyState === 1,
        send: (t) => ws.send(t),
        close: () => ws.close(),
        terminate: () => ws.terminate(),
        ping: () => ws.ping(),
      });
      ws.on('pong', on.pong);
      ws.on('message', (data) => on.message(String(data)));
      ws.on('close', on.close);
      ws.on('error', () => {});
    });
    this.start();
  }

  /** 응답 없는 연결 정리(20초마다)와 광장 접속자 목록 보내기. attach 가 부르고, Cloudflare 는 직접 부른다 */
  start(): void {
    if (this.heartbeat) return;
    this.plazaTimer = setInterval(() => { this.pushPlaza(); this.pushAllFriends(); }, this.plazaMs);
    this.heartbeat = setInterval(() => {
      this.sweepChat(Date.now());
      for (const s of this.sessions) {
        s.budget = 20;
        if (!s.conn.ping) continue;
        if (!s.alive) { (s.conn.terminate ?? s.conn.close)(); continue; }
        s.alive = false;
        try { s.conn.ping(); } catch { /* 닫히는 중 */ }
      }
    }, 20000);
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.plazaTimer) clearInterval(this.plazaTimer);
    for (const q of this.queues.values()) if (q.timer) clearTimeout(q.timer);
    for (const m of this.matches.values()) if (m.timer) clearTimeout(m.timer);
    for (const s of this.sessions) s.conn.close();
  }

  stats() {
    const queue = [...this.queues.values()].reduce((n, q) => n + q.list.length, 0);
    return { sessions: this.sessions.size, queue, rooms: this.rooms.size, matches: this.matches.size, release: this.release };
  }

  /**
   * 자동 업데이트(절대 규칙, CLAUDE.md): 새 묶음을 내보냈다(server/release.ts 가 latest.json 을 보고 부른다).
   * 다른 빌드로 접속해 있는 앱에는 모두 {t:'update'} 를 보내고 끊는다 → 앱은 "업데이트가 필요합니다" 후 종료,
   * 다음에 켤 때 새 묶음을 받는다. 판 도중이던 사람은 연결이 끊긴 것과 같이 처리된다(봇이 대신 둔다)
   */
  setRelease(build: string | null): void {
    if (build === this.release) return;
    this.release = build;
    if (!build) return;
    let n = 0;
    for (const s of [...this.sessions]) {
      if (!s.profile || s.build === build) continue; // hello 전이면 hello 에서 확인한다
      this.requireUpdate(s);
      n++;
    }
    this.log(`release ${build}: asked ${n} app(s) to update`);
  }

  private requireUpdate(s: Session): void {
    this.send(s, { t: 'update' });
    this.disconnect(s);
    s.conn.close();
  }

  // ── 연결 ──
  /** 새 접속. 그 연결에서 메시지가 오거나 끊기면 돌려준 함수를 부른다 */
  connect(conn: Conn): ConnEvents {
    const s = new Session(conn);
    this.sessions.add(s);
    // 1초마다 메시지 예산 회복
    const refill = setInterval(() => { s.budget = Math.min(20, s.budget + 10); }, 1000);
    let closed = false;
    return {
      pong: () => { s.alive = true; },
      message: (data) => {
        if (closed || --s.budget < 0) return; // 너무 많은 메시지는 버린다
        if (data.length > MAX_MESSAGE) { this.send(s, { t: 'error', message: '잘못된 메시지' }); return; }
        let msg: ClientMsg;
        try { msg = JSON.parse(data); } catch { this.send(s, { t: 'error', message: '잘못된 메시지' }); return; }
        try { this.onMessage(s, msg); } catch (err) {
          this.log(`message error: ${(err as Error).stack ?? err}`);
          this.send(s, { t: 'error', message: '서버 오류' });
        }
      },
      close: () => {
        if (closed) return;
        closed = true;
        clearInterval(refill);
        this.disconnect(s);
      },
    };
  }

  private send(s: Session | null, msg: ServerMsg): void {
    if (!s || !s.conn.isOpen()) return;
    s.conn.send(JSON.stringify(msg));
  }

  private onMessage(s: Session, msg: ClientMsg): void {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    if (msg.t === 'hello') { this.hello(s, msg); return; }
    if (!s.profile) { this.send(s, { t: 'error', message: '먼저 접속(hello)이 필요합니다' }); return; }
    switch (msg.t) {
      case 'rename': {
        const name = typeof msg.name === 'string' ? msg.name.trim() : '';
        if (!validName(name)) { this.send(s, { t: 'error', message: '이름은 2~10자, 한글·영문·숫자·_만 쓸 수 있습니다' }); return; }
        if (hasBadWord(name)) { this.send(s, { t: 'error', message: '이름에 쓸 수 없는 말이 들어 있습니다' }); return; }
        this.applyProfile(s, { ok: true, profile: { ...s.profile, name } });
        return;
      }
      case 'setTeam':
        if (!Array.isArray(msg.team) || !msg.team.every(isCharId)) return;
        this.applyProfile(s, setTeam(s.profile, msg.team));
        return;
      case 'levelUp':
        if (!isCharId(msg.id)) return;
        this.applyProfile(s, levelUp(s.profile, msg.id));
        return;
      case 'summon': {
        const r = summon(s.profile, randomInt(0, 1_000_000) / 1_000_000);
        this.applyProfile(s, r.ok ? { ...r, profile: track(r.profile, 'summon', 1, Date.now()) } : r);
        return;
      }
      case 'sparkBuy': {
        const now = Date.now();
        if (msg.item === 'summon') {
          const r = sparkSummon(s.profile, randomInt(0, 1_000_000) / 1_000_000, now);
          this.applyProfile(s, r.ok ? { ...r, profile: track(r.profile, 'summon', 1, now) } : r);
        } else if (msg.item === 'shard') this.applyProfile(s, sparkShard(s.profile, msg.char, msg.n ?? 1, now));
        else if (msg.item === 'deco') this.applyProfile(s, sparkDeco(s.profile, msg.id, msg.char, now));
        return;
      }
      case 'setDeck': this.applyProfile(s, setDeck(s.profile, msg.slot, msg.cards, msg.name)); return;
      case 'useDeck': this.applyProfile(s, useDeck(s.profile, msg.slot)); return;
      case 'buyDeco': this.applyProfile(s, buyDeco(s.profile, msg.id, msg.char, msg.pay ?? 'coins')); return;
      case 'wearDeco': this.applyProfile(s, wearDeco(s.profile, msg.kind, msg.id, msg.char)); return;
      case 'tutorialDone': if (!s.profile.tutorial) this.applyProfile(s, completeTutorial(s.profile)); return;
      case 'story':
        if (this.busy(s)) return;
        this.startStory(s, msg.stage);
        return;
      case 'storyBox': this.applyProfile(s, openStarBox(s.profile, msg.n)); return;
      case 'quick': this.joinQueue(s, modeOf(msg.mode)); return;
      case 'cancel': this.leaveQueue(s); return;
      case 'quickNow': if (s.queued) this.flushQueue(s.queued); return;
      case 'practice':
        if (this.busy(s)) return;
        this.startMatch([{ s }], 'practice', modeOf(msg.mode), boardPick(msg.board) ?? 'random');
        return;
      case 'createRoom': this.createRoom(s, modeOf(msg.mode)); return;
      case 'joinRoom': this.joinRoom(s, typeof msg.code === 'string' ? msg.code.toUpperCase().trim() : ''); return;
      case 'roomSet': this.roomSet(s, msg.mode, msg.board); return;
      case 'roomSide': this.roomSide(s); return;
      case 'startRoom': this.startRoom(s); return;
      case 'leave': this.leave(s); return;
      case 'act': this.humanAct(s, msg.a); return;
      case 'emote': this.emote(s, msg.id); return;
      case 'deleteAccount': this.deleteAccount(s); return;
      case 'google':
        this.google(s, msg.idToken, msg.auto === true).catch((err) => {
          s.googleBusy = false;
          this.log(`google error: ${(err as Error).message ?? err}`);
          this.send(s, { t: 'google', state: 'failed', message: 'Google 로그인을 확인하지 못했습니다. 잠시 뒤에 다시 해 주세요' });
        });
        return;
      case 'googleSwitch': this.googleSwitch(s); return;
      case 'chat': this.chat(s, msg.ch, msg.text, msg.to); return;
      case 'report': this.report(s, msg.uid, msg.reason, msg.text); return;
      case 'plaza': this.plaza(s, msg.open === true); return;
      case 'invite': this.invite(s, msg.uid); return;
      case 'friendAdd': this.friendAdd(s, msg.uid, msg.code); return;
      case 'friendAccept': this.friendAccept(s, msg.uid); return;
      case 'friendRemove': this.friendRemove(s, msg.uid); return;
      case 'ranking': this.sendRanking(s); return;
      case 'watch': this.watch(s, msg.uid, msg.match); return;
      case 'unwatch': this.unwatch(s); return;
      case 'daily': this.daily(s); return;
      case 'missionClaim':
        if (msg.idx !== 'bonus' && !Number.isInteger(msg.idx)) return;
        this.daily(s);
        this.applyProfile(s, claimMission(s.profile!, msg.idx, Date.now()));
        return;
      case 'mailClaim':
        if (msg.id !== undefined && !Number.isInteger(msg.id)) return;
        this.applyProfile(s, claimMail(s.profile, msg.id, Date.now()));
        return;
      case 'redeem': this.redeem(s, msg.code); return;
      case 'dexClaim':
        if (typeof msg.key !== 'string' || msg.key.length > 24) return;
        this.applyProfile(s, claimDex(s.profile, msg.key));
        return;
      case 'purchase':
        this.purchase(s, msg.data, msg.signature).catch((err) => {
          this.log(`purchase error: ${(err as Error).message ?? err}`);
        });
        return;
      case 'purchases': this.sendPurchases(s); return;
      case 'guild': this.pushGuild(s, true, true); return;
      case 'guildList': this.guildList(s, msg.q); return;
      case 'guildCreate': this.guildCreate(s, msg.name); return;
      case 'guildJoin': this.guildJoin(s, msg.id); return;
      case 'guildLeave': this.guildLeave(s); return;
      case 'guildKick': this.guildKick(s, msg.uid); return;
      case 'guildMaster': this.guildMaster(s, msg.uid); return;
      case 'guildNotice': this.guildNotice(s, msg.text); return;
      default: return;
    }
  }

  private hello(s: Session, msg: { v: number; token?: string; build?: unknown }): void {
    if (s.profile) return;
    s.build = typeof msg.build === 'string' ? msg.build.slice(0, 80) : '';
    if (msg.v !== PROTOCOL_VERSION) {
      // 자동 업데이트가 있는 앱(3 이상)이 서버보다 낡았으면 업데이트를 요구한다. 서버가 더 낡았으면(바꾸는 중) 잠시 뒤에
      if (typeof msg.v === 'number' && msg.v >= 3 && msg.v < PROTOCOL_VERSION) this.requireUpdate(s);
      else this.send(s, { t: 'error', message: msg.v > PROTOCOL_VERSION ? '서버 점검 중입니다. 잠시 뒤에 다시 접속해 주세요' : '앱을 최신 버전으로 업데이트해 주세요' });
      return;
    }
    if (this.release && s.build !== this.release) { this.requireUpdate(s); return; }
    let token = typeof msg.token === 'string' && msg.token.length < 100 ? msg.token : '';
    let profile = token ? this.store.byToken(token) : null;
    s.fresh = !profile;
    if (profile) this.store.touch(profile.id, Date.now());
    else [token, profile] = this.store.create(Date.now());
    this.enter(s, token, profile);
  }

  /** 이 연결을 계정에 붙인다: 같은 계정의 예전 연결은 끊고, 하던 판이 있으면 돌아간다 */
  private enter(s: Session, token: string, profile: Profile): void {
    for (const o of this.sessions) {
      if (o !== s && o.profile?.id === profile.id) {
        this.send(o, { t: 'error', message: '다른 기기에서 접속했습니다' });
        this.disconnect(o);
        o.conn.close();
      }
    }
    if (s.profile && this.online.get(s.profile.id) === s) this.online.delete(s.profile.id); // Google 로 다른 기록으로 바꿀 때
    const now = Date.now();
    const rolled = rollSeason(profile, now); // 시즌이 바뀐 뒤 처음 들어오면 지난 시즌 보상을 준다
    const day = dailyUpdate(rolled.profile, now); // 오늘 처음이면 출석·새 미션·기념 선물
    if (day.profile !== profile) { profile = day.profile; this.store.save(profile); }
    s.profile = profile;
    s.uid = publicId(profile.id);
    this.online.set(profile.id, s);
    s.friendCode = this.store.friendCode(profile.id);
    s.requested.clear();
    this.loadFriends(s);
    this.send(s, { t: 'welcome', token, profile, google: this.store.googleLinked(profile.id), uid: s.uid, pay: !!this.verifyPlay });
    if (rolled.ended) this.send(s, { t: 'season', ended: rolled.ended });
    if (day.attended) this.send(s, { t: 'attend', ...day.attended });
    this.pushFriends(s, true);
    this.friendOnline(s);
    s.guild = this.store.guildOf(profile.id)?.id ?? null;
    s.lastGuild = '';
    this.pushGuild(s, true, true);
    const m = this.active.get(profile.id);
    if (m && !m.ended) this.resume(s, m);
  }

  // ── Google 로그인 ──
  /**
   * 앱이 보낸 Google ID 토큰을 확인한다.
   * - 그 Google 계정을 쓰는 기록이 없으면: 지금 계정에 연결
   * - 지금 계정이 이미 그 Google 계정이면: 연결됨
   * - 다른 기록에 연결되어 있으면: 이 연결이 방금 만든 빈 손님 계정이면 묻지 않고 그 기록으로 바꾸고(앱을 다시 설치한 경우),
   *   아니면 그 기록을 보여 주고 바꿀지 묻는다(googleSwitch)
   */
  private async google(s: Session, idToken: unknown, auto: boolean): Promise<void> {
    const fail = (message: string) => this.send(s, { t: 'google', state: 'failed', message });
    if (!this.verifyGoogle) { fail('아직 Google 로그인을 쓸 수 없습니다'); return; }
    if (typeof idToken !== 'string' || !idToken || idToken.length > 4000) { fail('잘못된 로그인 정보입니다'); return; }
    if (s.googleBusy) return;
    s.googleBusy = true;
    let sub: string | null;
    try { sub = await this.verifyGoogle(idToken); } finally { s.googleBusy = false; }
    if (!this.sessions.has(s) || !s.profile) return; // 확인하는 동안 연결이 끊겼다
    if (!sub) { fail('Google 로그인을 확인하지 못했습니다'); return; }
    const key = googleKey(sub);
    const owner = this.store.byGoogle(key);
    const me = s.profile;
    if (owner?.id === me.id) { this.send(s, { t: 'google', state: 'linked' }); return; }
    if (!owner) {
      if (this.store.googleLinked(me.id)) { fail('이 계정은 다른 Google 계정에 연결되어 있습니다'); return; }
      this.store.linkGoogle(me.id, key);
      s.fresh = false; // Google 에 연결한 기록은 더 이상 버려도 되는 빈 손님 계정이 아니다
      this.log(`google linked${auto ? ' (auto)' : ''}`);
      this.send(s, { t: 'google', state: 'linked' });
      return;
    }
    s.pendingGoogle = key;
    if (s.fresh && me.stats.games === 0 && me.gems === 0 && !this.inPlay(s)) { this.googleSwitch(s); return; } // 다이아가 있으면 버려도 되는 빈 계정이 아니다
    this.send(s, { t: 'google', state: 'other', other: summary(owner) });
  }

  /**
   * Google 계정에 연결된 기록으로 바꾼다. 지금 계정이 Google 에 연결되지 않은 손님이면 지운다
   * (그 열쇠는 이 기기에만 있고, 이 기기는 새 열쇠를 받으므로 다시 찾을 길이 없다. 바꾸기 전에 앱이 그렇게 알린다)
   */
  private googleSwitch(s: Session): void {
    const key = s.pendingGoogle;
    const me = s.profile!;
    if (!key) { this.send(s, { t: 'error', message: '먼저 Google 로그인이 필요합니다' }); return; }
    if (this.inPlay(s)) { this.send(s, { t: 'error', message: '대전이 끝난 뒤에 바꿀 수 있습니다' }); return; }
    const owner = this.store.byGoogle(key);
    s.pendingGoogle = null;
    if (!owner) { this.send(s, { t: 'error', message: 'Google 계정에 연결된 기록을 찾지 못했습니다' }); return; }
    if (!this.store.googleLinked(me.id)) {
      const friends = s.friends.map((f) => f.id);
      this.store.delete(me.id);
      this.refreshFriendsOf(friends);
    }
    s.fresh = false;
    this.log('google sign-in: switched to the linked record');
    this.store.touch(owner.id, Date.now());
    this.enter(s, this.store.addToken(owner.id, Date.now()), owner);
  }

  /** 판·방·빠른 대전 줄에 있다 */
  private inPlay(s: Session): boolean {
    const m = s.profile ? this.active.get(s.profile.id) : undefined;
    return !!((m && !m.ended) || (s.match && !s.match.ended) || s.room || s.queued);
  }

  /** 이용자가 앱에서 계정을 지운다. 판 도중이면 끝난 뒤에 */
  private deleteAccount(s: Session): void {
    const id = s.profile!.id;
    const m = this.active.get(id);
    if ((m && !m.ended) || (s.match && !s.match.ended)) { this.send(s, { t: 'error', message: '판이 끝난 뒤에 지울 수 있습니다' }); return; }
    this.leaveQueue(s);
    this.leaveRoom(s);
    this.unwatch(s, false);
    const friends = s.friends.map((f) => f.id);
    if (s.guild) this.dropFromGuild(s.profile!, 'left');
    s.guild = null;
    this.store.delete(id);
    this.recentChat.delete(id);
    if (this.online.get(id) === s) this.online.delete(id);
    this.refreshFriendsOf(friends);
    s.profile = null;
    s.uid = '';
    s.friends = [];
    s.friendCode = '';
    s.lastFriends = '';
    s.pendingGoogle = null;
    s.fresh = false;
    this.log('account deleted');
    this.send(s, { t: 'deleted' });
  }

  /** 날이 바뀌었으면 출석·새 미션·기념 선물(앱이 미션·우편함 창을 열 때, 날이 바뀐 것 같을 때 묻는다). 바뀐 게 있을 때만 보낸다 */
  private daily(s: Session): void {
    const d = dailyUpdate(s.profile!, Date.now());
    if (d.profile === s.profile) return;
    s.profile = d.profile;
    this.store.save(d.profile);
    this.send(s, { t: 'profile', profile: d.profile });
    if (d.attended) this.send(s, { t: 'attend', ...d.attended });
  }

  /** 미션 진행처럼 조용히 바뀐 프로필(바뀐 게 없으면 아무것도 안 한다) */
  private quietProfile(s: Session, p: Profile): void {
    if (p === s.profile) return;
    s.profile = p;
    this.store.save(p);
    this.send(s, { t: 'profile', profile: p });
  }

  private applyProfile(s: Session, r: ProfileResult): void {
    if (!r.ok) { this.send(s, { t: 'error', message: r.error }); return; }
    s.profile = r.profile;
    this.store.save(r.profile);
    this.send(s, { t: 'profile', profile: r.profile, note: r.note, summoned: r.summoned });
    // 방에 있으면 바뀐 팀·꾸미기를 방 사람들에게도
    if (s.room) this.roomStatus(s.room);
  }

  private busy(s: Session): boolean {
    if (s.match || s.room || s.queued) { this.send(s, { t: 'error', message: '이미 대전 중이거나 기다리는 중입니다' }); return true; }
    this.unwatch(s, false); // 관전하다가 다른 것을 하면 관전은 그만둔다
    return false;
  }

  private disconnect(s: Session): void {
    if (!this.sessions.has(s)) return;
    this.sessions.delete(s);
    if (s.profile && this.online.get(s.profile.id) === s) {
      this.online.delete(s.profile.id);
      this.lastSeen.set(s.profile.id, Date.now());
    }
    this.leaveQueue(s);
    this.leaveRoom(s);
    this.unwatch(s, false);
    const m = s.match;
    if (m && !m.ended) {
      const rt = m.seats[s.seat];
      if (rt.session === s) {
        rt.session = null;
        rt.connected = false;
        this.seatsChanged(m);
        if (waitingSeats(m.state).includes(s.seat)) this.schedule(m, 0);
      }
    }
    s.match = null;
  }

  // ── 빠른 대전 ──
  private queueOf(mode: ModeId): Queue {
    let q = this.queues.get(mode);
    if (!q) { q = { list: [], timer: null, started: 0 }; this.queues.set(mode, q); }
    return q;
  }

  private joinQueue(s: Session, mode: ModeId): void {
    if (this.busy(s)) return;
    const q = this.queueOf(mode);
    s.queued = mode;
    q.list.push(s);
    if (q.list.length >= MODES[mode].seats) { this.flushQueue(mode); return; }
    if (!q.timer) {
      q.started = Date.now();
      q.timer = setTimeout(() => this.flushQueue(mode), this.queueMs);
    }
    this.queueStatus(mode);
  }

  private leaveQueue(s: Session): void {
    const mode = s.queued;
    if (!mode) return;
    s.queued = null;
    const q = this.queueOf(mode);
    q.list = q.list.filter((x) => x !== s);
    if (!q.list.length && q.timer) { clearTimeout(q.timer); q.timer = null; }
    this.queueStatus(mode);
  }

  private queueStatus(mode: ModeId): void {
    const q = this.queueOf(mode);
    const left = Math.max(0, Math.ceil((q.started + this.queueMs - Date.now()) / 1000));
    for (const x of q.list) this.send(x, { t: 'queue', mode, waiting: q.list.length, need: MODES[mode].seats, seconds: left });
  }

  private flushQueue(mode: ModeId): void {
    const q = this.queueOf(mode);
    if (q.timer) { clearTimeout(q.timer); q.timer = null; }
    const group = q.list.splice(0, MODES[mode].seats);
    for (const g of group) g.queued = null;
    if (group.length) this.startMatch(group.map((x) => ({ s: x })), 'rank', mode, 'random');
    if (q.list.length) {
      q.started = Date.now();
      q.timer = setTimeout(() => this.flushQueue(mode), this.queueMs);
      this.queueStatus(mode);
    }
  }

  // ── 방 ──
  private createRoom(s: Session, mode: ModeId): void {
    if (this.busy(s)) return;
    let code = '';
    do { code = Array.from({ length: 4 }, () => ROOM_CHARS[randomInt(0, ROOM_CHARS.length)]).join(''); } while (this.rooms.has(code));
    const room: Room = { code, host: s, members: [{ s, side: 0 }], mode, board: 'random' };
    this.rooms.set(code, room);
    s.room = room;
    this.roomStatus(room);
  }

  /** 팀전에서 사람이 적은 편(같으면 빨강) */
  private openSide(room: Room): number {
    const n = (side: number) => room.members.filter((m) => m.side === side).length;
    return n(1) < n(0) ? 1 : 0;
  }

  private joinRoom(s: Session, code: string): void {
    if (this.busy(s)) return;
    const room = this.rooms.get(code);
    if (!room) { this.send(s, { t: 'error', message: '방을 찾을 수 없습니다' }); return; }
    if (room.members.length >= MODES[room.mode].seats) { this.send(s, { t: 'error', message: '방이 가득 찼습니다' }); return; }
    room.members.push({ s, side: this.openSide(room) });
    s.room = room;
    this.roomStatus(room);
    this.roomNote(room, `${s.profile!.name}님이 들어왔습니다`);
  }

  private roomSet(s: Session, mode: unknown, board: unknown): void {
    const room = s.room;
    if (!room || room.host !== s) { this.send(s, { t: 'error', message: '방장만 바꿀 수 있습니다' }); return; }
    if (mode !== undefined) {
      if (!isModeId(mode)) return;
      if (room.members.length > MODES[mode].seats) { this.send(s, { t: 'error', message: `${MODES[mode].name}은 ${MODES[mode].seats}명까지입니다` }); return; }
      if (mode !== room.mode) {
        room.mode = mode;
        // 편을 다시 번갈아 나눈다
        room.members.forEach((m, i) => { m.side = i % 2; });
        // 이 판 방식에서 못 쓰는 판(1:1 대결 ↔ 다른 판)이면 무작위로
        if (room.board !== 'random' && !boardFits(mode, room.board)) room.board = 'random';
      }
    }
    if (board !== undefined) {
      const b = boardPick(board);
      if (b && (b === 'random' || boardFits(room.mode, b))) room.board = b;
    }
    this.roomStatus(room);
  }

  private roomSide(s: Session): void {
    const room = s.room;
    if (!room) return;
    if (!isTeamMode(room)) { this.send(s, { t: 'error', message: '팀전에서만 편을 고릅니다' }); return; }
    const me = room.members.find((m) => m.s === s)!;
    const other = 1 - me.side;
    if (room.members.filter((m) => m.side === other).length >= MODES[room.mode].sideSize) {
      this.send(s, { t: 'error', message: '그 편은 가득 찼습니다' });
      return;
    }
    me.side = other;
    this.roomStatus(room);
  }

  private leaveRoom(s: Session): void {
    const room = s.room;
    if (!room) return;
    s.room = null;
    room.members = room.members.filter((m) => m.s !== s);
    if (!room.members.length) { this.rooms.delete(room.code); return; }
    if (room.host === s) room.host = room.members[0].s;
    this.roomStatus(room);
    if (s.profile) this.roomNote(room, `${s.profile.name}님이 나갔습니다`);
  }

  private roomStatus(room: Room): void {
    const members = room.members.map((m) => {
      const p = m.s.profile!;
      const lead = p.team[0];
      const wear = lead ? p.wear[lead] : undefined;
      return {
        name: p.name, team: teamOf(p), side: m.side, host: room.host === m.s, ...(p.plate ? { plate: p.plate } : {}),
        ...(wear && Object.keys(wear).length ? { wear: { ...wear } } : {}),
      };
    });
    room.members.forEach((m, me) => this.send(m.s, { t: 'room', code: room.code, host: room.host === m.s, mode: room.mode, board: room.board, members, me }));
  }

  private startRoom(s: Session): void {
    const room = s.room;
    if (!room || room.host !== s) { this.send(s, { t: 'error', message: '방장만 시작할 수 있습니다' }); return; }
    this.rooms.delete(room.code);
    const members = [...room.members];
    for (const m of members) m.s.room = null;
    this.startMatch(members.map((m) => ({ s: m.s, side: isTeamMode(room) ? m.side : undefined })), 'room', room.mode, room.board);
  }

  private leave(s: Session): void {
    if (s.watching) { this.unwatch(s); return; }
    this.leaveQueue(s);
    this.leaveRoom(s);
    const m = s.match;
    if (m && !m.ended && m.story) {
      // 이야기 판은 혼자 하니 나가면 바로 끝낸다(보상 없음)
      this.dropMatch(m);
    } else if (m && !m.ended) {
      // 판을 나가면 그 자리는 끝까지 봇이 둔다(보상 없음). 랭크전은 꼴찌로 기록한다
      const rt = m.seats[s.seat];
      if (m.kind === 'rank' && rt.profileId && s.profile) this.forfeit(m, s);
      rt.session = null;
      rt.connected = false;
      rt.bot = true;
      if (rt.profileId) this.active.delete(rt.profileId);
      rt.profileId = null;
      this.seatsChanged(m);
      if (waitingSeats(m.state).includes(s.seat)) this.schedule(m, 0);
    }
    s.match = null;
    s.seat = -1;
    this.send(s, { t: 'left' });
  }

  /** 랭크전을 도중에 나감: 꼴찌(팀전·1:1 대결은 진 쪽)로 랭크 점수와 전적을 남긴다. 코인은 없다 */
  private forfeit(m: Match, s: Session): void {
    const team = isVersus(m.state);
    const st = m.state.players[s.seat].stats;
    const { profile, ended } = applyMatch(s.profile!, {
      place: team ? 2 : m.state.players.length, wins: st.wins, kos: st.kos, team, left: true,
      kind: m.kind, mode: m.state.mode, board: m.state.board as BoardId, at: Date.now(), otherHumans: m.humans - 1,
    });
    this.store.save(profile);
    s.profile = profile;
    this.send(s, { t: 'profile', profile });
    if (ended) this.send(s, { t: 'season', ended });
  }

  // ── 판 ──
  /**
   * 자리 순서는 무작위(먼저 굴리는 이점이 한 사람에게 몰리지 않게). 팀전에서 편을 고른 사람(side)은
   * 그 편 자리(빨강 짝수, 파랑 홀수)에 앉는다. 빈자리는 봇
   */
  private seatOrder(humans: { s: Session; side?: number }[], mode: ModeId, rand: (n: number) => number): (Session | null)[] {
    const n = MODES[mode].seats;
    if (!isTeamMode({ mode }) || humans.every((h) => h.side === undefined)) {
      return shuffle<Session | null>([...humans.map((h) => h.s), ...Array(n - humans.length).fill(null)], rand);
    }
    const size = MODES[mode].sideSize;
    const sides = [0, 1].map((side) => {
      const mine = humans.filter((h) => h.side === side).map((h) => h.s).slice(0, size);
      return shuffle<Session | null>([...mine, ...Array(size - mine.length).fill(null)], rand);
    });
    return Array.from({ length: n }, (_, seat) => sides[seat % 2][seat >> 1]);
  }

  private startMatch(humanSeats: { s: Session; side?: number }[], kind: MatchKind, mode: ModeId, board: BoardPick): void {
    const practice = kind === 'practice';
    const rand = (n: number) => randomInt(0, n);
    const humans = humanSeats.map((h) => h.s);
    const level = averageLevel(humans.map((h) => teamOf(h.profile!)));
    const order = this.seatOrder(humanSeats, mode, rand);
    const usedNames = new Set<string>();
    const leads = new Set(humans.map((h) => teamOf(h.profile!)[0].id));
    const seats: SeatRt[] = order.map((h) => {
      if (h) {
        const team = teamOf(h.profile!);
        return { session: h, profileId: h.profile!.id, name: h.profile!.name, bot: false, connected: true, team, look: lookOf(h.profile!, team.map((t) => t.id)) };
      }
      const team = botTeam(level, rand, leads);
      return { session: null, profileId: null, name: botName(team, usedNames), bot: true, connected: true, team, look: botLook(rand, team.map((t) => t.id)) };
    });
    const boardId = boardFor(mode, board, rand);
    // 카드 덱: 사람은 고른 덱, AI 는 정해 둔 덱 가운데 하나
    const decks = order.map((h) => (h ? deckOf(h.profile!) : botDeck(rand)));
    const state = createGame(seats.map((r, i) => ({ name: r.name, bot: r.bot, team: r.team, deck: decks[i] })), randomInt(0, 2 ** 31), boardId, mode);
    const m: Match = {
      id: randomBytes(6).toString('base64url'), state, seats, practice, kind, humans: humans.length, watchers: new Set(),
      timer: null, deadlineAt: 0, ended: false,
    };
    this.matches.set(m.id, m);
    seats.forEach((r, seat) => {
      if (!r.session) return;
      r.session.match = m;
      r.session.seat = seat;
      this.active.set(r.profileId!, m);
    });
    this.log(`match ${m.id} start (${mode}, ${boardId}): ${seats.map((r) => r.name).join(', ')}${practice ? ' (practice)' : ''}`);
    this.schedule(m, startDelayMs(state));
    for (const r of seats) if (r.session) this.sendStart(r.session, m);
  }

  /**
   * 이야기 판 시작: 혼자(봇 없음), 그 장의 판(1장 마을, 2장 숲), 단계의 몬스터·턴 제한. 열린 단계만(앞 단계를 깨야 열린다).
   * 판 화면은 연습 판과 같은 메시지를 쓰고, 끝나면 finish 가 applyStory 로 별·보상을 준다
   */
  private startStory(s: Session, id: unknown): void {
    const st = stageOf(id);
    if (!st) { this.send(s, { t: 'error', message: '없는 단계입니다' }); return; }
    if (!stageOpen(s.profile!.story.stars, st.id)) { this.send(s, { t: 'error', message: '앞 단계를 먼저 깨 주세요' }); return; }
    const team = teamOf(s.profile!);
    const seats: SeatRt[] = [{ session: s, profileId: s.profile!.id, name: s.profile!.name, bot: false, connected: true, team, look: lookOf(s.profile!, team.map((t) => t.id)) }];
    const state = createGame([{ name: s.profile!.name, bot: false, team, deck: deckOf(s.profile!) }], randomInt(0, 2 ** 31), stageBoard(st), 'solo', { story: storySetup(st) });
    const m: Match = {
      id: randomBytes(6).toString('base64url'), state, seats, practice: true, kind: 'practice', story: st.id, humans: 1, watchers: new Set(),
      timer: null, deadlineAt: 0, ended: false,
    };
    this.matches.set(m.id, m);
    s.match = m;
    s.seat = 0;
    this.active.set(s.profile!.id, m);
    this.log(`match ${m.id} start (story ${st.id}): ${s.profile!.name}`);
    this.schedule(m, startDelayMs(state));
    this.sendStart(s, m);
  }

  /** 판을 보상 없이 바로 끝낸다(이야기 판을 나갔을 때) */
  private dropMatch(m: Match): void {
    m.ended = true;
    if (m.timer) clearTimeout(m.timer);
    m.timer = null;
    for (const r of m.seats) if (r.profileId) this.active.delete(r.profileId);
    this.matches.delete(m.id);
    this.log(`match ${m.id} dropped`);
  }

  private sendStart(s: Session, m: Match): void {
    this.send(s, {
      t: 'start', matchId: m.id, seat: s.seat, seats: this.seatInfo(m), state: viewFor(m.state, s.seat),
      timeLeft: this.timeLeft(m), practice: m.practice, ...(m.watchers.size ? { watchers: m.watchers.size } : {}),
    });
  }

  // ── 관전 ──
  /**
   * 다른 사람의 판을 본다(랭크전·친선전만). 관전하는 사람에게는 자리 -1 로 본 화면을 보낸다:
   * 누구의 카드도 보이지 않는다. 판 채팅은 보내지 않고, 이모트는 보인다
   */
  private watch(s: Session, uid: unknown, id: unknown): void {
    const err = (message: string) => this.send(s, { t: 'error', message });
    if (s.match || s.room || s.queued) { err('대전 중이거나 기다리는 중에는 관전할 수 없어요'); return; }
    let m: Match | undefined;
    if (typeof uid === 'string') {
      const target = [...this.sessions].find((x) => x.profile && x.uid === uid);
      m = target && this.inMatch(target) ? target.match! : undefined;
    } else if (typeof id === 'string') {
      m = this.matches.get(id);
    }
    if (!m || m.ended) { err('지금 하고 있는 판이 없어요'); return; }
    if (m.kind === 'practice') { err('연습 판은 관전할 수 없어요'); return; }
    if (s.watching === m) { this.sendWatchStart(s, m); return; }
    if (m.watchers.size >= WATCH_MAX) { err(`관전 자리가 가득 찼어요(${WATCH_MAX}명)`); return; }
    this.unwatch(s, false);
    m.watchers.add(s);
    s.watching = m;
    this.sendWatchStart(s, m);
    this.watchersChanged(m);
  }

  private sendWatchStart(s: Session, m: Match): void {
    this.send(s, {
      t: 'start', matchId: m.id, seat: -1, seats: this.seatInfo(m), state: viewFor(m.state, -1),
      timeLeft: this.timeLeft(m), practice: false, watch: true, watchers: m.watchers.size,
    });
  }

  /** 관전을 그만둔다. tell: 앱에 'left' 를 보내 로비로 돌려보낸다 */
  private unwatch(s: Session, tell = true): void {
    const m = s.watching;
    if (!m) return;
    s.watching = null;
    m.watchers.delete(s);
    if (!m.ended) this.watchersChanged(m);
    if (tell) this.send(s, { t: 'left' });
  }

  private watchersChanged(m: Match): void {
    const msg: ServerMsg = { t: 'watchers', n: m.watchers.size };
    this.broadcast(m, msg);
    this.toWatchers(m, msg);
  }

  /** 자리 정보(AI·끊김)가 바뀌었다: 판 사람과 관전하는 사람에게 */
  private seatsChanged(m: Match): void {
    const msg: ServerMsg = { t: 'seats', seats: this.seatInfo(m) };
    this.broadcast(m, msg);
    this.toWatchers(m, msg);
  }

  private toWatchers(m: Match, msg: ServerMsg): void {
    for (const w of m.watchers) this.send(w, msg);
  }

  /** 광장에 보이는 지금 하는 판(관전할 수 있는 것). 사람이 많은 판, 새 판 먼저 */
  private liveMatches(): LiveMatch[] {
    return [...this.matches.values()].filter((m) => !m.ended && m.kind !== 'practice')
      .map((m, i) => ({ m, i, humans: m.seats.filter((r) => !r.bot).length }))
      .sort((a, b) => b.humans - a.humans || b.i - a.i)
      .slice(0, LIVE_MATCH_MAX)
      .map(({ m }): LiveMatch => ({
        id: m.id, kind: m.kind, mode: m.state.mode, board: m.state.board as BoardId,
        players: m.seats.map((r) => ({ name: r.name, lead: r.team[0].id, bot: r.bot })), watchers: m.watchers.size,
      }));
  }

  private resume(s: Session, m: Match): void {
    const seat = m.seats.findIndex((r) => r.profileId === s.profile!.id);
    if (seat < 0) return;
    const rt = m.seats[seat];
    rt.session = s;
    rt.connected = true;
    s.match = m;
    s.seat = seat;
    this.sendStart(s, m);
    this.seatsChanged(m);
    if (waitingSeats(m.state).includes(seat)) this.schedule(m, 0);
  }

  private seatInfo(m: Match): SeatInfo[] {
    return m.seats.map((r, seat) => ({
      seat, name: r.name, bot: r.bot, connected: r.bot || r.connected, team: r.team,
      ...(Object.keys(r.look).length ? { look: r.look } : {}),
      ...(!r.bot && r.profileId ? { uid: publicId(r.profileId) } : {}),
    }));
  }

  private timeLeft(m: Match): number {
    return m.deadlineAt ? Math.max(0, m.deadlineAt - Date.now()) : 0;
  }

  private humansOnline(m: Match): boolean {
    return m.seats.some((r) => !r.bot && r.connected);
  }

  /**
   * 다음 행동 예약. 기다리는 자리 중 봇·끊긴 자리는 잠시 뒤 봇이 두고,
   * 사람은 제한 시간이 지나면 봇이 대신 둔다.
   */
  private schedule(m: Match, animDelayMs: number): void {
    if (m.timer) clearTimeout(m.timer);
    m.timer = null;
    if (m.ended) return;
    const online = this.humansOnline(m);
    const wait = online ? animDelayMs * this.animScale : 0;
    const waiting = waitingSeats(m.state);
    const auto = (seat: number) => m.seats[seat].bot || !m.seats[seat].connected;
    const humans = waiting.filter((seat) => !auto(seat));
    const bots = waiting.filter(auto);
    m.deadlineAt = humans.length ? Date.now() + wait + this.turnMs : 0;
    const botAt = bots.length ? Date.now() + (online ? wait + this.botThinkMs * this.animScale : 0) : Infinity;
    const at = Math.min(botAt, humans.length ? m.deadlineAt : Infinity);
    if (at === Infinity) return;
    m.timer = setTimeout(() => this.tick(m), Math.max(0, at - Date.now()));
  }

  /** 예약된 때가 됨: 봇이 먼저, 사람은 제한 시간이 지났을 때만 대신 둔다 */
  private tick(m: Match): void {
    if (m.ended) return;
    const waiting = waitingSeats(m.state);
    const auto = (seat: number) => m.seats[seat].bot || !m.seats[seat].connected;
    const seat = waiting.find(auto) ?? (Date.now() >= m.deadlineAt - 20 ? waiting[0] : undefined);
    if (seat === undefined) { this.schedule(m, 0); return; }
    this.apply(m, seat, botAction(m.state, seat), true);
  }

  private humanAct(s: Session, a: Action): void {
    const m = s.match;
    if (!m || m.ended) { this.send(s, { t: 'error', message: '진행 중인 판이 없습니다' }); return; }
    const action = parseAction(a);
    if (!action) return;
    const err = this.apply(m, s.seat, action);
    if (err) this.send(s, { t: 'error', message: err });
  }

  /** auto: 봇이나 시간 초과로 대신 두는 행동 */
  private apply(m: Match, seat: number, a: Action, auto = false): string | null {
    const r = act(m.state, seat, a);
    if (!r.ok) {
      // 봇 행동이 실패하면(있으면 안 됨) 가장 단순한 행동으로 대신해 판이 멈추지 않게 한다
      if (auto) {
        this.log(`bot action failed in ${m.id}: ${r.error}`);
        const fb = fallbackAction(m.state);
        if (JSON.stringify(fb) !== JSON.stringify(a)) return this.apply(m, seat, fb, true);
      }
      return r.error;
    }
    if (m.state.phase === 'ended') {
      m.deadlineAt = 0;
      this.sendEvents(m, r.events);
      this.finish(m);
    } else {
      this.schedule(m, animMs(r.events, m.seats.map((x) => x.bot)));
      this.sendEvents(m, r.events);
    }
    return null;
  }

  private sendEvents(m: Match, events: GameEvent[]): void {
    const timeLeft = this.timeLeft(m);
    m.seats.forEach((r, seat) => {
      if (!r.session) return;
      this.send(r.session, { t: 'events', events: events.map((e) => eventFor(e, seat)), state: viewFor(m.state, seat), timeLeft });
    });
    if (m.watchers.size) this.toWatchers(m, { t: 'events', events: events.map((e) => eventFor(e, -1)), state: viewFor(m.state, -1), timeLeft });
  }

  private broadcast(m: Match, msg: ServerMsg): void {
    for (const r of m.seats) if (r.session) this.send(r.session, msg);
  }

  private finish(m: Match): void {
    m.ended = true;
    if (m.timer) clearTimeout(m.timer);
    const ranking = m.state.ranking!;
    if (m.story) { this.finishStory(m); return; }
    m.seats.forEach((r, seat) => {
      if (!r.profileId) return;
      this.active.delete(r.profileId);
      const base = r.session?.profile ?? this.store.byId(r.profileId);
      if (!base) return;
      const place = resultPlace(m.state, seat);
      const st = m.state.players[seat].stats;
      const now = Date.now();
      const done = applyMatch(base, {
        place, wins: st.wins, kos: st.kos, team: isVersus(m.state),
        kind: m.kind, mode: m.state.mode, board: m.state.board as BoardId, at: now, otherHumans: m.humans - 1,
      });
      const { coins, delta, ended } = done;
      const profile = trackMatch(done.profile, { kind: m.kind, wins: st.wins, kos: st.kos, first: place === 1 }, now); // 하루 미션
      this.store.save(profile);
      if (r.session) {
        r.session.profile = profile;
        r.session.match = null;
        r.session.seat = -1;
        this.send(r.session, { t: 'result', ranking, coins, place, profile, kind: m.kind, ...(delta !== undefined ? { delta } : {}) });
        if (ended) this.send(r.session, { t: 'season', ended });
      }
    });
    for (const w of m.watchers) {
      w.watching = null;
      this.send(w, { t: 'watchEnd', ranking });
    }
    m.watchers.clear();
    this.matches.delete(m.id);
    this.log(`match ${m.id} end: ${ranking.map((s) => m.seats[s].name).join(' > ')}`);
  }

  /** 이야기 판 끝: 별·처음 깸 보상(applyStory), 하루 미션은 '판 하기'·'전투 이기기'만 센다 */
  private finishStory(m: Match): void {
    const st = stageOf(m.story)!;
    const r = m.seats[0];
    const result = m.state.story!.result!;
    if (r.profileId) {
      this.active.delete(r.profileId);
      const base = r.session?.profile ?? this.store.byId(r.profileId);
      if (base) {
        const now = Date.now();
        const done = applyStory(base, st, result);
        const profile = trackMatch(done.profile, { kind: 'practice', wins: m.state.players[0].stats.wins, kos: 0, first: false }, now);
        this.store.save(profile);
        if (r.session) {
          r.session.profile = profile;
          r.session.match = null;
          r.session.seat = -1;
          this.send(r.session, { t: 'result', ranking: m.state.ranking!, coins: done.outcome.coins, place: result.clear ? 1 : 2, profile, kind: 'practice', story: done.outcome });
        }
      }
    }
    this.matches.delete(m.id);
    this.log(`match ${m.id} end: story ${st.id} ${result.clear ? 'clear' : 'fail'}`);
  }

  private emote(s: Session, id: unknown): void {
    const m = s.match;
    if (!m || !(EMOTES as readonly unknown[]).includes(id)) return;
    const now = Date.now();
    if (now - s.lastEmote < 1500) return;
    s.lastEmote = now;
    const msg: ServerMsg = { t: 'emote', seat: s.seat, id: id as (typeof EMOTES)[number] };
    this.broadcast(m, msg);
    this.toWatchers(m, msg);
  }

  // ── 채팅·광장·초대 ──
  private inMatch(s: Session): boolean {
    return !!(s.match && !s.match.ended);
  }

  private chatLine(ch: ChatChannel, text: string, from?: Session): ChatLine {
    const lead = from?.profile?.team[0];
    return { ch, id: ++this.chatSeq, uid: from?.uid ?? '', name: from?.profile?.name ?? '', text, at: Date.now(), ...(lead ? { lead } : {}), ...(from ? {} : { sys: true }) };
  }

  /** 방 알림(들어옴·나감) */
  private roomNote(room: Room, text: string): void {
    const line = this.chatLine('room', text);
    for (const m of room.members) this.send(m.s, { t: 'chat', line });
  }

  /**
   * 채팅: 글을 다듬어(cleanChat) 같은 곳의 사람에게 보낸다. 광장은 판 밖의 모두, 방은 방 사람,
   * 판은 그 판의 사람(side 는 같은 편만). 서버 기록(로그)에 글을 남기지 않는다
   */
  private chat(s: Session, ch: unknown, raw: unknown, toUid?: unknown): void {
    if (!CHAT_CHANNELS.includes(ch as ChatChannel) || typeof raw !== 'string' || raw.length > 1000) return;
    const text = cleanChat(raw);
    if (!text) return;
    const now = Date.now();
    const err = (message: string) => this.send(s, { t: 'error', message });
    if (now - s.lastChat < CHAT_GAP_MS) { err('채팅은 1초에 한 번 보낼 수 있어요'); return; }
    if (text === s.lastChatText && now - s.lastChat < CHAT_REPEAT_MS) { err('같은 말을 잇달아 보낼 수 없어요'); return; }
    if (s.profile!.mutedUntil > now) { err(muteText(s.profile!.mutedUntil)); return; }
    const line = this.chatLine(ch as ChatChannel, text, s);
    let to: Session[];
    let evidence: { to?: string; g?: string } = {};
    if (ch === 'plaza') {
      if (this.inMatch(s)) { err('판이 끝난 뒤에 광장에서 이야기할 수 있어요'); return; }
      to = [...this.sessions].filter((x) => x.profile && !this.inMatch(x));
      this.plazaHistory.push(line);
      if (this.plazaHistory.length > PLAZA_HISTORY) this.plazaHistory.shift();
    } else if (ch === 'room') {
      if (!s.room) { err('방에 있을 때 쓸 수 있어요'); return; }
      to = s.room.members.map((m) => m.s);
    } else if (ch === 'friend') {
      // 귓속말: 친구 사이이고 그 친구가 접속해 있을 때만. 받는 사람과 보낸 사람에게만 간다
      const f = typeof toUid === 'string' ? s.friends.find((x) => x.uid === toUid && x.rel === 'friend') : undefined;
      if (!f) { err('친구에게만 귓속말을 보낼 수 있어요'); return; }
      const o = this.online.get(f.id);
      if (!o?.profile) { err(`${f.name}님이 지금 접속해 있지 않아요`); return; }
      line.to = f.uid;
      line.toName = o.profile.name;
      to = [s, o];
      evidence = { to: f.id };
    } else if (ch === 'guild') {
      if (!s.guild) { err('길드에 들어가면 길드원과 이야기할 수 있어요'); return; }
      to = this.guildOnline(s.guild);
      this.keepGuildLine(s.guild, line);
      evidence = { g: s.guild };
    } else {
      const m = s.match;
      if (!m || m.ended) { err('진행 중인 판이 없습니다'); return; }
      if (ch === 'side' && !isTeamMode(m.state)) return;
      const side = m.state.players[s.seat].side;
      line.seat = s.seat;
      line.lead = m.seats[s.seat]?.team[0]?.id ?? line.lead;
      to = m.seats.flatMap((r, seat) => (r.session && (ch === 'match' || m.state.players[seat].side === side) ? [r.session] : []));
    }
    s.lastChat = now;
    s.lastChatText = text;
    this.keepChat(s.profile!.id, ch as ChatChannel, text, now, evidence);
    for (const x of to) this.send(x, { t: 'chat', line });
    if (ch === 'plaza') this.quietProfile(s, track(s.profile!, 'chat', 1, now)); // 하루 미션 '광장에서 이야기하기'
  }

  /** 신고에 붙일 최근 채팅 글을 메모리에 둔다(EVIDENCE_LINES 줄, EVIDENCE_MS 동안) */
  private keepChat(id: string, ch: ChatChannel, text: string, now: number, extra: { to?: string; g?: string } = {}): void {
    const lines = (this.recentChat.get(id) ?? []).filter((l) => now - l.at < EVIDENCE_MS);
    lines.push({ at: now, ch, text, ...extra });
    this.recentChat.set(id, lines.slice(-EVIDENCE_LINES));
  }

  /** 오래된 채팅 글 버리기(20초마다) */
  private sweepChat(now: number): void {
    for (const [id, lines] of this.guildChat) {
      const keep = lines.filter((l) => now - l.at < GUILD_HISTORY_MS);
      if (!keep.length) this.guildChat.delete(id);
      else if (keep.length !== lines.length) this.guildChat.set(id, keep);
    }
    for (const [id, lines] of this.recentChat) {
      const keep = lines.filter((l) => now - l.at < EVIDENCE_MS);
      if (!keep.length) this.recentChat.delete(id);
      else if (keep.length !== lines.length) this.recentChat.set(id, keep);
    }
  }

  // ── 길드 ──
  /** 접속한 길드원 */
  private guildOnline(id: string): Session[] {
    return [...this.sessions].filter((x) => x.profile && x.guild === id);
  }

  private keepGuildLine(id: string, line: ChatLine): void {
    const list = this.guildChat.get(id) ?? [];
    list.push(line);
    if (list.length > GUILD_HISTORY) list.splice(0, list.length - GUILD_HISTORY);
    this.guildChat.set(id, list);
  }

  /** 길드 알림 한 줄(들어옴·나감·길드장·공지): 길드 채팅에 남기고 접속한 길드원에게 */
  private guildNote(id: string, text: string): void {
    const line = this.chatLine('guild', text);
    this.keepGuildLine(id, line);
    for (const o of this.guildOnline(id)) this.send(o, { t: 'chat', line });
  }

  /** 저장소에서 길드와 길드원을 읽는다(GUILD_CACHE_MS 동안 다시 쓴다). 길드가 없으면 null */
  private loadGuild(id: string): { rec: GuildRec; members: GuildCacheMember[] } | null {
    const now = Date.now();
    const c = this.guildCache.get(id);
    if (c && now - c.at < GUILD_CACHE_MS) return c;
    const rec = this.store.guild(id);
    if (!rec) { this.guildCache.delete(id); return null; }
    const season = seasonOf(now);
    const members = this.store.guildMembers(id).flatMap((m): GuildCacheMember[] => {
      const p = this.online.get(m.profile)?.profile ?? this.store.byId(m.profile);
      if (!p) return [];
      const points = pointsOf(p, season);
      return [{ id: m.profile, uid: publicId(m.profile), at: m.at, name: p.name, lead: p.team[0], games: p.stats.games, ...(points !== undefined ? { points } : {}) }];
    });
    const entry = { at: now, rec, members };
    this.guildCache.set(id, entry);
    return entry;
  }

  /** 길드 정보(앱에 보내는 모양): 길드장 먼저, 그다음 들어온 차례. 접속한 길드원은 지금 이름·상태로 */
  private guildView(id: string): GuildInfo | null {
    const g = this.loadGuild(id);
    if (!g) return null;
    const season = seasonOf(Date.now());
    const members = g.members.map((m): GuildMember => {
      const o = this.online.get(m.id);
      const p = o?.guild === id ? o.profile : null;
      const points = p ? pointsOf(p, season) : m.points;
      return {
        uid: m.uid, name: p?.name ?? m.name, lead: p?.team[0] ?? m.lead, master: m.id === g.rec.master,
        state: o && p ? this.stateOf(o) : 'off', at: m.at, games: p?.stats.games ?? m.games, ...(points !== undefined ? { points } : {}),
      };
    }).sort((a, b) => Number(b.master) - Number(a.master) || a.at - b.at);
    return { id, name: g.rec.name, notice: g.rec.notice, max: GUILD_MAX, at: g.rec.at, members };
  }

  /** 내 길드 정보를 보낸다(바뀌었을 때만, force 면 늘). history: 길드 채팅 지난 글도 */
  private pushGuild(s: Session, force = false, history = false): void {
    if (!s.profile) return;
    let guild = s.guild ? this.guildView(s.guild) : null;
    if (s.guild && !guild) s.guild = null; // 그사이 길드가 없어졌다
    if (guild && !guild.members.some((m) => m.uid === s.uid)) { s.guild = null; guild = null; }
    const json = JSON.stringify(guild);
    if (!force && json === s.lastGuild) return;
    s.lastGuild = json;
    this.send(s, { t: 'guild', guild, ...(history ? { history: guild ? this.guildChat.get(guild.id) ?? [] : [] } : {}) });
  }

  /** 길드가 바뀌었다: 읽어 둔 것을 버리고 접속한 길드원에게 다시 보낸다 */
  private guildChanged(id: string): void {
    this.guildCache.delete(id);
    for (const o of this.guildOnline(id)) this.pushGuild(o);
  }

  /** plazaMs 마다: 길드원의 상태(접속·방·대전 중)가 바뀌었으면 다시 보낸다(판 도중인 사람은 끝난 뒤에) */
  private pushAllGuilds(): void {
    const now = Date.now();
    for (const [id, c] of this.guildCache) if (now - c.at > GUILD_CACHE_MS) this.guildCache.delete(id);
    for (const [k, until] of this.guildBans) if (until < now) this.guildBans.delete(k);
    for (const s of this.sessions) if (s.profile && s.guild && !this.inMatch(s)) this.pushGuild(s);
  }

  /** 길드 일은 GUILD_GAP_MS 에 한 번 */
  private guildGap(s: Session): boolean {
    const now = Date.now();
    if (now - s.lastGuildAct < GUILD_GAP_MS) { this.send(s, { t: 'error', message: '잠시 뒤에 다시 해 주세요' }); return false; }
    s.lastGuildAct = now;
    return true;
  }

  /** 들어갈 길드 목록(q: 이름 찾기) */
  private guildList(s: Session, q: unknown): void {
    const now = Date.now();
    if (now - s.lastGuildList < 1000) return;
    s.lastGuildList = now;
    const query = typeof q === 'string' ? q.trim().slice(0, GUILD_NAME_MAX) : '';
    const list = this.store.guildList(query, GUILD_LIST_MAX).map((g): GuildRow => ({
      id: g.id, name: g.name, notice: g.notice, members: g.members, max: GUILD_MAX,
      master: (this.online.get(g.master)?.profile ?? this.store.byId(g.master))?.name ?? '',
    }));
    this.send(s, { t: 'guildList', list });
  }

  /** 길드 만들기: 코인 GUILD_COST 를 쓰고 길드장이 된다 */
  private guildCreate(s: Session, raw: unknown): void {
    const err = (message: string) => this.send(s, { t: 'error', message });
    if (s.guild) { err('이미 길드에 들어 있어요. 나간 뒤에 만들 수 있어요'); return; }
    const name = typeof raw === 'string' ? raw.trim() : '';
    const bad = guildNameError(name);
    if (bad) { err(bad); return; }
    if (s.profile!.coins < GUILD_COST) { err(`길드를 만들려면 ${GUILD_COST.toLocaleString('ko-KR')}코인이 있어야 해요`); return; }
    if (!this.guildGap(s)) return;
    const paid = pay(s.profile!, GUILD_COST, 'coins');
    if (!paid) return;
    const rec = this.store.createGuild(name, s.profile!.id, Date.now());
    if (!rec) { err('같은 이름의 길드가 있어요. 다른 이름을 지어 주세요'); return; }
    this.applyProfile(s, { ok: true, profile: paid, note: `'${name}' 길드를 만들었어요` });
    s.guild = rec.id;
    this.log('guild created');
    this.guildNote(rec.id, `${s.profile!.name}님이 길드를 만들었어요`);
    this.pushGuild(s, true, true);
  }

  /** 길드 들어가기(목록에서 골라 바로) */
  private guildJoin(s: Session, id: unknown): void {
    const err = (message: string) => this.send(s, { t: 'error', message });
    if (typeof id !== 'string' || id.length > 40) return;
    if (s.guild) { err('이미 길드에 들어 있어요. 나간 뒤에 들어갈 수 있어요'); return; }
    const rec = this.store.guild(id);
    if (!rec) { err('그 길드를 찾을 수 없어요(없어졌을 수 있어요)'); return; }
    const ban = this.guildBans.get(`${id}\n${s.profile!.id}`) ?? 0;
    if (ban > Date.now()) { err(`이 길드에는 ${kstTime(ban)}부터 다시 들어갈 수 있어요`); return; }
    if (this.store.guildMembers(id).length >= GUILD_MAX) { err('길드 인원이 다 찼어요'); return; }
    if (!this.guildGap(s)) return;
    if (!this.store.joinGuild(id, s.profile!.id, Date.now())) { err('길드에 들어가지 못했어요'); return; }
    s.guild = id;
    this.guildChanged(id);
    this.guildNote(id, `${s.profile!.name}님이 길드에 들어왔어요`);
    this.pushGuild(s, true, true);
    this.send(s, { t: 'notice', message: `'${rec.name}' 길드에 들어왔어요` });
  }

  /** 길드 나가기. 길드장이 나가면 가장 먼저 들어온 길드원이 길드장, 마지막 한 명이면 길드가 없어진다 */
  private guildLeave(s: Session): void {
    if (!s.guild || !this.guildGap(s)) return;
    this.dropFromGuild(s.profile!, 'left');
    s.guild = null;
    this.pushGuild(s, true, true);
  }

  /** 길드원 한 명을 뺀다(나가기·내보내기·계정 지우기)와 남은 길드원에게 알리기 */
  private dropFromGuild(p: Profile, why: 'left' | 'kicked'): void {
    const before = this.loadGuild(this.online.get(p.id)?.guild ?? this.store.guildOf(p.id)?.id ?? '');
    const r = this.store.leaveGuild(p.id);
    if (!r) return;
    if (!r.rec) { this.guildCache.delete(r.id); this.guildChat.delete(r.id); return; }
    this.guildChanged(r.id);
    this.guildNote(r.id, why === 'kicked' ? `길드장이 ${p.name}님을 내보냈어요` : `${p.name}님이 길드를 나갔어요`);
    if (before?.rec.master === p.id && r.rec.master !== p.id) {
      const next = this.online.get(r.rec.master)?.profile?.name ?? before.members.find((m) => m.id === r.rec!.master)?.name ?? '';
      if (next) this.guildNote(r.id, `이제 ${next}님이 길드장이에요`);
    }
  }

  /** 길드장만: 그 길드원(uid)을 찾는다 */
  private guildTarget(s: Session, uid: unknown): { rec: GuildRec; target: GuildCacheMember } | null {
    const err = (message: string) => this.send(s, { t: 'error', message });
    if (!s.guild || typeof uid !== 'string') return null;
    const g = this.loadGuild(s.guild);
    if (!g) return null;
    if (g.rec.master !== s.profile!.id) { err('길드장만 할 수 있어요'); return null; }
    const target = g.members.find((m) => m.uid === uid);
    if (!target) { err('그 길드원을 찾을 수 없어요'); return null; }
    if (target.id === s.profile!.id) return null;
    return { rec: g.rec, target };
  }

  /** 길드장: 길드원 내보내기(내보낸 사람은 GUILD_KICK_MS 동안 다시 못 들어온다) */
  private guildKick(s: Session, uid: unknown): void {
    const t = this.guildTarget(s, uid);
    if (!t || !this.guildGap(s)) return;
    const o = this.online.get(t.target.id);
    const p = o?.profile ?? this.store.byId(t.target.id);
    if (!p) return;
    this.guildBans.set(`${t.rec.id}\n${t.target.id}`, Date.now() + GUILD_KICK_MS);
    this.dropFromGuild(p, 'kicked');
    if (o) {
      o.guild = null;
      this.pushGuild(o, true, true);
      this.send(o, { t: 'notice', message: `'${t.rec.name}' 길드에서 나가게 되었어요` });
    }
  }

  /** 길드장: 길드장 넘기기 */
  private guildMaster(s: Session, uid: unknown): void {
    const t = this.guildTarget(s, uid);
    if (!t || !this.guildGap(s)) return;
    this.store.updateGuild(t.rec.id, { master: t.target.id });
    this.guildChanged(t.rec.id);
    const name = this.online.get(t.target.id)?.profile?.name ?? t.target.name;
    this.guildNote(t.rec.id, `이제 ${name}님이 길드장이에요`);
  }

  /** 길드장: 공지 한 줄(채팅처럼 다듬는다. 빈 글이면 지운다) */
  private guildNotice(s: Session, raw: unknown): void {
    const err = (message: string) => this.send(s, { t: 'error', message });
    if (!s.guild || typeof raw !== 'string' || raw.length > 200) return;
    const g = this.loadGuild(s.guild);
    if (!g) return;
    if (g.rec.master !== s.profile!.id) { err('길드장만 할 수 있어요'); return; }
    if (s.profile!.mutedUntil > Date.now()) { err(muteText(s.profile!.mutedUntil)); return; }
    const notice = raw.trim() ? cleanChat(raw).slice(0, GUILD_NOTICE_MAX) : '';
    if (notice === g.rec.notice || !this.guildGap(s)) return;
    this.store.updateGuild(g.rec.id, { notice });
    this.guildChanged(g.rec.id);
    this.guildNote(g.rec.id, notice ? `공지: ${notice}` : '공지를 지웠어요');
  }

  // ── 신고 ──
  /**
   * 신고: 공개 번호(uid)의 사람을 사유와 함께 신고한다. 저장소에 남기고(그 사람의 최근 채팅 글을 함께),
   * 채팅·닉네임 신고는 서로 다른 이용자 여럿이 하루 안에 하면 저절로 제재한다. 신고한 사람은 신고된 사람에게 알리지 않는다
   */
  private report(s: Session, uid: unknown, reason: unknown, raw: unknown): void {
    const err = (message: string) => this.send(s, { t: 'error', message });
    if (typeof uid !== 'string' || uid.length > 40 || !isReportReason(reason)) { err('신고 사유를 골라 주세요'); return; }
    const now = Date.now();
    if (now - s.lastReport < 3000) { err('잠시 뒤에 다시 신고해 주세요'); return; }
    const me = s.profile!;
    if (uid === s.uid) { err('나를 신고할 수 없어요'); return; }
    const target = [...this.sessions].find((x) => x.profile && x.uid === uid)?.profile ?? this.store.byPublicId(uid);
    if (!target) { err('신고할 사람을 찾지 못했어요(계정을 지웠을 수 있어요)'); return; }
    const mine = this.store.reportsBy(me.id, now - REPORT_AGAIN_MS);
    if (mine.some((r) => r.target === target.id)) { err('이 사람은 오늘 이미 신고했어요. 운영자가 확인할게요'); return; }
    if (mine.length >= REPORTS_PER_DAY) { err(`신고는 하루에 ${REPORTS_PER_DAY}번까지 할 수 있어요`); return; }
    s.lastReport = now;
    // 다른 사람에게 보낸 귓속말·다른 길드의 글은 붙이지 않는다
    const chat = (this.recentChat.get(target.id) ?? [])
      .filter((l) => now - l.at < EVIDENCE_MS && (l.ch !== 'friend' || l.to === me.id) && (l.ch !== 'guild' || l.g === s.guild))
      .slice(-EVIDENCE_LINES).map(({ at, ch, text }) => ({ at, ch, text }));
    const context = JSON.stringify({ where: this.reportWhere(s, target.id), name: target.name, chat });
    this.store.addReport({
      at: now, reporter: me.id, target: target.id, reason, text: cleanReportText(raw), context, counted: me.stats.games >= REPORTER_MIN_GAMES,
    });
    this.log(`report ${reason}`);
    this.send(s, { t: 'notice', message: '신고를 받았어요. 운영자가 확인할게요' });
    if (AUTO_SANCTION.includes(reason) && this.store.reportersOf(target.id, reason, now - SANCTION_WINDOW_MS).length >= SANCTION_REPORTERS) {
      this.punish(target.id, reason === 'chat' ? 'mute' : 'rename', now, 'reports');
    }
  }

  /** 신고한 곳: 같은 판(하거나 관전하는) · 같은 방 · 광장 */
  private reportWhere(s: Session, targetId: string): string {
    const m = s.match ?? s.watching;
    if (m && m.seats.some((r) => r.profileId === targetId)) return `판(${MODES[m.state.mode].name}, ${m.kind === 'rank' ? '랭크전' : m.kind === 'room' ? '친선전' : '연습'})`;
    if (s.room && s.room.members.some((x) => x.s.profile?.id === targetId)) return '방';
    if (s.guild && this.online.get(targetId)?.guild === s.guild) return '길드';
    return '광장·친구';
  }

  /**
   * 제재: mute(채팅을 하루 막기) · rename(손님 이름으로 바꾸기) · unmute(채팅 막기 풀기).
   * by: reports(신고가 쌓여 저절로) / operator(운영자, /admin/reports). 우편으로 까닭을 알린다
   */
  private punish(targetId: string, kind: 'mute' | 'rename' | 'unmute', now: number, by: 'reports' | 'operator'): Profile | null {
    const online = this.online.get(targetId);
    let p = online?.profile?.id === targetId ? online.profile : this.store.byId(targetId);
    if (!p) return null;
    const why = by === 'reports' ? '신고가 여러 번 들어와' : '운영 정책에 따라';
    let note: string;
    if (kind === 'mute') {
      const until = Math.max(p.mutedUntil, now + MUTE_MS);
      note = `${why} ${kstTime(until)}까지 채팅을 쓸 수 없어요`;
      p = addMail({ ...p, mutedUntil: until }, { title: '채팅이 잠시 막혔어요', body: `${note}. 다른 사람을 배려하는 말을 써 주세요.`, coins: 0 }, now);
      this.store.markHandled(targetId, 'chat');
    } else if (kind === 'rename') {
      const name = guestName();
      note = `${why} 닉네임을 '${name}'(으)로 바꿨어요`;
      p = addMail({ ...p, name }, { title: '닉네임이 바뀌었어요', body: `${note}. 오른쪽 위 정보 버튼에서 다른 이름으로 바꿀 수 있어요.`, coins: 0 }, now);
      this.store.markHandled(targetId, 'name');
      const m = this.active.get(targetId);
      if (m && !m.ended) {
        for (const r of m.seats) if (r.profileId === targetId) r.name = name;
        this.seatsChanged(m);
      }
    } else {
      if (p.mutedUntil <= now) return p;
      note = '채팅 막기가 풀렸어요';
      p = addMail({ ...p, mutedUntil: 0 }, { title: '채팅 막기가 풀렸어요', body: '다시 채팅을 쓸 수 있어요.', coins: 0 }, now);
    }
    this.store.save(p);
    this.log(`sanction ${kind} by ${by}`);
    if (online?.profile?.id === targetId) {
      online.profile = p;
      this.send(online, { t: 'profile', profile: p, note });
    }
    return p;
  }

  /** 선물 코드 넣기: 맞으면 보상을 바로 주고 profile·gift 를 보낸다 */
  private redeem(s: Session, raw: unknown): void {
    const err = (message: string) => this.send(s, { t: 'error', message });
    const me = s.profile!;
    const now = Date.now();
    const fails = (this.giftFails.get(me.id) ?? []).filter((t) => now - t < GIFT_TRY_MS);
    if (fails.length >= GIFT_TRY_MAX) {
      err(`코드를 여러 번 틀렸어요. ${Math.max(1, Math.ceil((fails[0]! + GIFT_TRY_MS - now) / 60_000))}분 뒤에 다시 넣어 주세요`);
      return;
    }
    const code = normalizeGiftCode(raw);
    const row = code ? this.store.giftCode(code) : null;
    if (!row) {
      fails.push(now);
      this.giftFails.set(me.id, fails);
      err(fails.length >= GIFT_TRY_MAX ? '없는 코드예요. 여러 번 틀려서 잠시 넣을 수 없어요' : '없는 코드예요. 글자를 다시 확인해 주세요');
      return;
    }
    if (!row.active) { err('더는 쓸 수 없는 코드예요'); return; }
    if (now < row.starts) { err('아직 쓸 수 없는 코드예요'); return; }
    if (row.ends && now >= row.ends) { err('기한이 지난 코드예요'); return; }
    if (this.store.giftUsed(row.grp, me.id)) { err('이미 받은 선물이에요'); return; }
    if (row.maxUses && row.uses >= row.maxUses) { err(row.maxUses === 1 ? '이미 쓴 코드예요' : '선착순이 끝난 코드예요'); return; }
    let reward: GiftReward | null = null;
    try { reward = cleanGiftReward(JSON.parse(row.reward)); } catch { /* 깨진 보상 */ }
    if (!reward) { err('이 코드의 선물을 찾지 못했어요. 운영자에게 알려 주세요'); return; }
    const { profile, got } = giveGift(me, reward);
    this.store.useGift(row.code, row.grp, me.id, now);
    this.giftFails.delete(me.id);
    this.applyProfile(s, { ok: true, profile });
    this.send(s, { t: 'gift', title: row.title, got });
    this.log('gift redeemed');
  }

  // ── 다이아 충전 ──
  /**
   * 앱이 보낸 Google Play 구매 하나를 확인한다. 서명이 맞고, 우리 앱·아는 상품·결제가 끝났고, 결제할 때 넣은 공개 번호가 이 계정이면
   * 다이아를 넣는다. 이미 넣은 구매 토큰이면 넣지 않고 done(앱이 consume 해 Google Play 쪽을 마무리한다).
   * 확인(await)이 끝난 뒤의 찾기·넣기·저장은 한 번에(그 사이에 다른 메시지가 끼지 않는다) → 같은 결제를 두 번 넣지 않는다
   */
  private async purchase(s: Session, data: unknown, signature: unknown): Promise<void> {
    if (typeof data !== 'string' || typeof signature !== 'string' || !data || data.length > 4000 || signature.length > 1024) return;
    const token = parsePurchase(data)?.purchaseToken ?? '';
    const reply = (state: 'granted' | 'done' | 'pending' | 'later' | 'rejected', message?: string) =>
      this.send(s, { t: 'purchase', token, state, ...(message ? { message } : {}) });
    if (!this.verifyPlay) { reply('later', '지금은 충전을 확인할 수 없어요. 결제는 남아 있으니 나중에 다시 들어오면 받아요'); return; }
    if (s.buying >= PURCHASE_BUSY_MAX) { reply('later'); return; }
    s.buying++;
    let buy;
    try { buy = await this.verifyPlay(data, signature); } finally { s.buying--; }
    if (!this.sessions.has(s) || !s.profile) return; // 확인하는 동안 연결이 끊겼다(앱이 다음 접속 때 다시 보낸다)
    const me = s.profile;
    if (!buy) { this.log('purchase: bad signature'); reply('rejected', '결제를 확인하지 못했어요'); return; }
    const pack = gemPack(buy.productId);
    if (buy.packageName !== PLAY_PACKAGE || !pack) { this.log(`purchase: unknown product ${buy.packageName}/${buy.productId}`); reply('rejected', '모르는 상품이에요'); return; }
    if (buy.purchaseState !== 0) { reply('pending', '결제가 끝나면 다이아를 넣어 드려요'); return; }
    if (buy.obfuscatedAccountId !== s.uid) { reply('rejected', '다른 계정에서 결제한 다이아예요. 결제한 계정으로 들어가면 받아요'); return; }
    const key = hashToken(`play:${buy.purchaseToken}`);
    const had = this.store.purchase(key);
    if (had) { reply(had.profile === me.id ? 'done' : 'rejected', had.profile === me.id ? undefined : '이미 다른 계정에 넣은 결제예요'); return; }
    const gems = packGems(pack) * buy.quantity;
    const now = Date.now();
    if (!this.store.addPurchase({ token: key, profile: me.id, product: pack.id, gems, order: buy.orderId.slice(0, 64), at: now })) { reply('done'); return; }
    s.fresh = false; // 충전한 계정은 버려도 되는 빈 손님 계정이 아니다(Google 로그인으로 저절로 바꾸지 않는다)
    this.applyProfile(s, { ok: true, profile: { ...me, gems: me.gems + gems }, note: `다이아 ${gems}개를 충전했어요` });
    reply('granted');
    this.log(`purchase: ${pack.id} x${buy.quantity}`);
  }

  private sendPurchases(s: Session): void {
    const list = this.store.purchasesOf(s.profile!.id, PURCHASE_LIST_MAX).map((r) => ({ at: r.at, product: r.product, gems: r.gems, order: r.order }));
    this.send(s, { t: 'purchases', list });
  }

  /** 운영자 화면(/admin/gifts): 묶음 목록 */
  giftList(limit = 200): AdminGift[] {
    return this.store.giftGroups(limit).map((g) => {
      let text = '';
      try { const r = cleanGiftReward(JSON.parse(g.reward)); text = r ? giftText(r) : '(깨진 보상)'; } catch { text = '(깨진 보상)'; }
      const shared = g.grp.startsWith('code:');
      return {
        grp: g.grp, name: shared ? g.sample : g.grp.replace(/^batch:/, ''), kind: shared ? 'shared' : 'single', title: g.title, reward: text,
        maxUses: g.maxUses, codes: g.codes, uses: g.uses, starts: g.starts, ends: g.ends, active: g.active, createdAt: g.createdAt,
      };
    });
  }

  /** 운영자 화면(/admin/gifts): 묶음의 코드들 */
  giftCodes(grp: string): { code: string; uses: number; maxUses: number }[] {
    return this.store.giftCodesOf(grp);
  }

  /** 운영자 화면(/admin/gifts): 묶음을 쓸 수 있게·없게 */
  giftToggle(grp: string, active: boolean): string {
    const n = this.store.setGiftActive(grp, active);
    return n ? (active ? '다시 쓸 수 있게 했어요' : '더는 쓸 수 없게 멈췄어요') : '그 코드를 찾지 못했어요';
  }

  /**
   * 운영자 화면(/admin/gifts): 코드 만들기.
   * shared: 여러 사람이 같이 쓰는 코드 하나(code 를 정하지 않으면 만든다, maxUses: 받을 수 있는 사람 수, 0 이면 제한 없음).
   * single: 한 사람만 쓰는 코드 count 개를 name 묶음으로(한 계정은 그 묶음에서 하나만)
   */
  giftCreate(req: AdminGiftCreate, now = Date.now()): { ok: true; message: string; grp: string; codes: string[] } | { ok: false; error: string } {
    const title = typeof req.title === 'string' ? req.title.trim().replace(/\s+/g, ' ') : '';
    if (!title || title.length > 30) return { ok: false, error: '선물 이름을 1~30글자로 적어 주세요' };
    const reward = cleanGiftReward(req.reward);
    if (!reward) return { ok: false, error: '보상(코인 0~100000, 다이아 0~10000, 캐릭터, 꾸미기 20개까지)을 하나 이상 골라 주세요' };
    const starts = Number.isFinite(req.starts) && (req.starts as number) > 0 ? Math.floor(req.starts as number) : now;
    const ends = Number.isFinite(req.ends) && (req.ends as number) > 0 ? Math.floor(req.ends as number) : 0;
    if (ends && ends <= Math.max(starts, now)) return { ok: false, error: '끝나는 때는 시작보다, 그리고 지금보다 뒤여야 해요' };
    const base = { title, reward: JSON.stringify(reward), starts, ends, createdAt: now };
    if (req.kind === 'shared') {
      const maxUses = Number.isInteger(req.maxUses) && (req.maxUses as number) >= 0 && (req.maxUses as number) <= 10_000_000 ? req.maxUses as number : 0;
      let code: string | null;
      if (typeof req.code === 'string' && req.code.trim()) {
        code = normalizeGiftCode(req.code);
        if (!code) return { ok: false, error: '코드는 영어 대문자·숫자 4~20글자로 적어 주세요' };
        if (this.store.giftCode(code)) return { ok: false, error: '이미 있는 코드예요' };
      } else code = this.newGiftCodes(1)[0]!;
      this.store.addGiftCodes([{ ...base, code, grp: `code:${code}`, maxUses }]);
      this.log('gift code created');
      return { ok: true, message: `코드 ${code} 를 만들었어요(${maxUses ? `${maxUses}명까지` : '받는 사람 수 제한 없음'})`, grp: `code:${code}`, codes: [code] };
    }
    if (req.kind !== 'single') return { ok: false, error: '코드 방식을 골라 주세요' };
    const count = Number.isInteger(req.count) ? req.count as number : 0;
    if (count < 1 || count > GIFT_BATCH_MAX) return { ok: false, error: `코드 수는 1~${GIFT_BATCH_MAX}개로 적어 주세요` };
    const name = typeof req.name === 'string' && req.name.trim() ? req.name.trim().replace(/\s+/g, ' ') : `${title} ${new Date(now + 9 * 3600_000).toISOString().slice(0, 10)}`;
    if (name.length > 40) return { ok: false, error: '묶음 이름은 40글자까지예요' };
    const grp = `batch:${name}`;
    if (this.store.giftGroupExists(grp)) return { ok: false, error: '같은 이름의 묶음이 이미 있어요. 다른 이름을 적어 주세요' };
    const codes = this.newGiftCodes(count);
    this.store.addGiftCodes(codes.map((code) => ({ ...base, code, grp, maxUses: 1 })));
    this.log(`gift batch created ${count}`);
    return { ok: true, message: `'${name}' 묶음에 한 번만 쓰는 코드 ${count}개를 만들었어요`, grp, codes };
  }

  /** 아직 없는 새 코드 n 개(GIFT_CODE_LEN 글자) */
  private newGiftCodes(n: number): string[] {
    const out = new Set<string>();
    while (out.size < n) {
      let c = '';
      for (let i = 0; i < GIFT_CODE_LEN; i++) c += GIFT_CODE_CHARS[randomInt(GIFT_CODE_CHARS.length)];
      if (!this.store.giftCode(c)) out.add(c);
    }
    return [...out];
  }

  /** 운영자 화면(/admin/reports): 최근 신고 */
  reportList(limit = 200): AdminReport[] {
    const now = Date.now();
    const who = (id: string) => {
      const p = this.online.get(id)?.profile ?? this.store.byId(id);
      return p ? { uid: publicId(id), name: p.name, games: p.stats.games, mutedUntil: p.mutedUntil > now ? p.mutedUntil : 0 } : { uid: publicId(id), name: '(지운 계정)', games: 0, mutedUntil: 0 };
    };
    return this.store.reports(limit).map((r: ReportRow): AdminReport => {
      let context: AdminReport['context'] = { where: '', name: '', chat: [] };
      try { context = JSON.parse(r.context) as AdminReport['context']; } catch { /* 깨진 기록 */ }
      return {
        id: r.id, at: r.at, reason: r.reason, reasonName: REPORT_REASON_NAMES[r.reason as ReportReason] ?? r.reason, text: r.text,
        counted: r.counted, handled: r.handled, context, reporter: who(r.reporter), target: who(r.target),
      };
    });
  }

  /** 운영자 처리(/admin/reports): uid 의 사람에게 mute·rename·unmute, done 은 그 사유의 신고를 처리함으로 표시 */
  adminAct(uid: string, act: AdminAct, reason?: string): string {
    const p = this.store.byPublicId(uid);
    if (!p) return '그 계정을 찾지 못했어요';
    if (act === 'done') { if (reason) this.store.markHandled(p.id, reason); return '처리함으로 표시했어요'; }
    const r = this.punish(p.id, act, Date.now(), 'operator');
    return r ? (act === 'mute' ? '채팅을 하루 막았어요' : act === 'rename' ? `이름을 '${r.name}'(으)로 바꿨어요` : '채팅 막기를 풀었어요') : '그 계정을 찾지 못했어요';
  }

  private stateOf(s: Session): UserState {
    if (this.inMatch(s)) return 'match';
    if (s.watching) return 'watch';
    if (s.room) return 'room';
    if (s.queued) return 'queue';
    return 'lobby';
  }

  /** 광장 접속자 목록: 로비에 있는 사람 먼저, 그다음 방·줄·대전 중. 이름순 */
  private users(): { online: number; users: OnlineUser[]; matches: LiveMatch[] } {
    const order: Record<UserState, number> = { lobby: 0, room: 1, queue: 2, match: 3, watch: 4 };
    const season = seasonOf(Date.now());
    const all = [...this.sessions].filter((x) => x.profile).map((x): OnlineUser => {
      const p = x.profile!;
      const points = pointsOf(p, season);
      return {
        uid: x.uid, name: p.name, lead: p.team[0], state: this.stateOf(x), games: p.stats.games, firsts: p.stats.firsts,
        ...(points !== undefined ? { points } : {}), ...(p.plate ? { plate: p.plate } : {}),
      };
    });
    all.sort((a, b) => order[a.state] - order[b.state] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { online: all.length, users: all.slice(0, PLAZA_LIST_MAX), matches: this.liveMatches() };
  }

  /** 광장을 열면 접속자 목록과 지난 글을 보낸다. 연 동안은 pushPlaza 가 목록을 다시 보낸다 */
  private plaza(s: Session, open: boolean): void {
    s.plazaOpen = open;
    if (!open) return;
    this.send(s, { t: 'plaza', ...this.users(), history: this.plazaHistory });
  }

  /** 광장을 연 사람들에게 접속자 목록이 바뀌었으면 보낸다(plazaMs 마다) */
  private pushPlaza(): void {
    const viewers = [...this.sessions].filter((x) => x.plazaOpen && x.profile && !this.inMatch(x));
    if (!viewers.length) { this.lastUsers = ''; return; }
    const list = this.users();
    const json = JSON.stringify(list);
    if (json === this.lastUsers) return;
    this.lastUsers = json;
    for (const x of viewers) this.send(x, { t: 'plaza', ...list });
  }

  /** 내가 있는 방으로 광장의 다른 사람을 부른다(로비에서 쉬고 있는 사람만) */
  private invite(s: Session, uid: unknown): void {
    const err = (message: string) => this.send(s, { t: 'error', message });
    const room = s.room;
    if (!room) { err('먼저 방을 만들거나 방에 들어가 주세요'); return; }
    if (room.members.length >= MODES[room.mode].seats) { err('방이 가득 찼습니다'); return; }
    const now = Date.now();
    if (now - s.lastInvite < INVITE_GAP_MS) { err('잠시 뒤에 다시 불러 주세요'); return; }
    const target = typeof uid === 'string' ? [...this.sessions].find((x) => x.profile && x.uid === uid) : undefined;
    if (!target || target === s) { err('그 사람을 찾을 수 없습니다'); return; }
    if (target.room === room) { err('이미 같은 방에 있습니다'); return; }
    if (target.room || target.queued || target.watching || this.inMatch(target)) { err('지금은 부를 수 없습니다(대전·관전 중이거나 다른 방에 있어요)'); return; }
    s.lastInvite = now;
    this.send(target, { t: 'invite', from: s.profile!.name, uid: s.uid, code: room.code, mode: room.mode });
    this.send(s, { t: 'notice', message: `${target.profile!.name}님을 방으로 불렀습니다` });
  }

  // ── 랭킹 ──
  /** 이번 시즌 랭킹 위쪽과 내 순위. 같은 점수는 같은 순위(나보다 점수 높은 사람 수 + 1) */
  private sendRanking(s: Session): void {
    if (!s.profile) return;
    const now = Date.now();
    const season = seasonOf(now);
    if (!this.rankCache || this.rankCache.season !== season || now - this.rankCache.at > RANKING_CACHE_MS) {
      let prev = -1;
      let rank = 0;
      const top = this.store.ranking(season, RANKING_MAX).map((p, i): RankRow => {
        if (p.rank.points !== prev) { rank = i + 1; prev = p.rank.points; }
        return { rank, uid: publicId(p.id), name: p.name, lead: p.team[0], points: p.rank.points, games: p.rank.games, wins: p.rank.wins };
      });
      this.rankCache = { season, at: now, top };
    }
    const mine = pointsOf(s.profile, season);
    const me = mine === undefined ? null : { rank: this.store.rankOf(season, mine), points: mine };
    this.send(s, { t: 'ranking', season, top: this.rankCache.top, me });
  }

  // ── 친구 ──
  private loadFriends(s: Session): void {
    if (!s.profile) { s.friends = []; return; }
    const season = seasonOf(Date.now());
    s.friends = this.store.friendLinks(s.profile.id).flatMap((l): FriendRec[] => {
      const p = this.online.get(l.other)?.profile ?? this.store.byId(l.other);
      if (!p) return [];
      const points = pointsOf(p, season);
      return [{ id: l.other, uid: publicId(l.other), rel: l.rel, at: l.at, name: p.name, lead: p.team[0], games: p.stats.games, firsts: p.stats.firsts, ...(points !== undefined ? { points } : {}) }];
    });
  }

  /** 친구 목록(앱에 보내는 모양). 친구 사이에만 접속 여부·상태·방 코드와 지금 이름을 알린다 */
  private friendView(s: Session): Friend[] {
    const season = seasonOf(Date.now());
    return s.friends.map((r): Friend => {
      const o = r.rel === 'friend' ? this.online.get(r.id) : undefined;
      const p = o?.profile;
      const state = o && p ? this.stateOf(o) : 'off';
      const points = p ? pointsOf(p, season) : r.points;
      return {
        uid: r.uid, name: p?.name ?? r.name, lead: p?.team[0] ?? r.lead, rel: r.rel, state,
        games: p?.stats.games ?? r.games, firsts: p?.stats.firsts ?? r.firsts, at: r.at,
        ...(points !== undefined ? { points } : {}),
        ...(state === 'room' && o?.room ? { room: o.room.code } : {}),
      };
    });
  }

  private pushFriends(s: Session, force = false): void {
    if (!s.profile) return;
    const list = this.friendView(s);
    const json = JSON.stringify(list);
    if (!force && json === s.lastFriends) return;
    s.lastFriends = json;
    this.send(s, { t: 'friends', code: s.friendCode, list });
  }

  /** plazaMs 마다: 친구 상태가 바뀐 사람에게 목록을 다시 보낸다(판 도중인 사람은 끝난 뒤에) */
  private pushAllFriends(): void {
    for (const s of this.sessions) if (s.profile && s.friends.length && !this.inMatch(s)) this.pushFriends(s);
    this.pushAllGuilds();
    const old = Date.now() - ONLINE_NOTE_MS;
    for (const [id, at] of this.lastSeen) if (at < old) this.lastSeen.delete(id);
  }

  /** 이 계정들이 접속해 있으면 친구 목록을 다시 읽어 보낸다(관계가 바뀌었을 때) */
  private refreshFriendsOf(ids: string[]): void {
    for (const id of ids) {
      const o = this.online.get(id);
      if (o) { this.loadFriends(o); this.pushFriends(o, true); }
    }
  }

  /** 접속했다: 판 밖에 있는 친구에게 알린다(잠깐 끊겼다 다시 붙은 것이면 알리지 않는다) */
  private friendOnline(s: Session): void {
    const id = s.profile!.id;
    const seen = this.lastSeen.get(id);
    this.lastSeen.delete(id);
    if (seen !== undefined && Date.now() - seen < ONLINE_NOTE_MS) return;
    for (const f of s.friends) {
      if (f.rel !== 'friend') continue;
      const o = this.online.get(f.id);
      if (o && !this.inMatch(o)) this.send(o, { t: 'friendNote', kind: 'online', uid: s.uid, name: s.profile!.name });
    }
  }

  /** 친구 신청: 접속한 사람의 공개 번호(uid) 또는 친구 코드(code). 그 사람이 먼저 신청했으면 바로 친구가 된다 */
  private friendAdd(s: Session, uid: unknown, code: unknown): void {
    const me = s.profile!;
    const err = (message: string) => this.send(s, { t: 'error', message });
    const now = Date.now();
    if (now - s.lastFriendAdd < FRIEND_GAP_MS) { err('잠시 뒤에 다시 해 주세요'); return; }
    s.lastFriendAdd = now;
    let target: Profile | null = null;
    if (typeof uid === 'string' && uid) {
      target = [...this.sessions].find((x) => x.profile && x.uid === uid)?.profile ?? null;
      const known = s.friends.find((f) => f.uid === uid);
      if (!target && known) target = this.store.byId(known.id);
      if (!target) { err('그 사람을 찾을 수 없습니다'); return; }
    } else if (typeof code === 'string') {
      const c = normalizeFriendCode(code.slice(0, 20));
      if (!c) { err('친구 코드 8글자를 넣어 주세요'); return; }
      target = this.store.byFriendCode(c);
      if (!target) { err('그 친구 코드를 찾을 수 없습니다'); return; }
    } else return;
    if (target.id === me.id) { err('나에게는 친구 신청을 할 수 없어요'); return; }
    const mine = s.friends.find((f) => f.id === target.id);
    if (mine?.rel === 'friend') { err(`${target.name}님은 이미 친구입니다`); return; }
    if (mine?.rel === 'sent') { err('이미 친구 신청을 보냈어요'); return; }
    if (mine?.rel === 'got') { this.acceptFriend(s, mine); return; }
    if (now - (s.requested.get(target.id) ?? -Infinity) < FRIEND_AGAIN_MS) { err('같은 사람에게는 조금 뒤에 다시 신청할 수 있어요'); return; }
    if (countRel(s.friends, 'friend') >= FRIEND_MAX) { err(`친구는 ${FRIEND_MAX}명까지 사귈 수 있어요`); return; }
    if (countRel(s.friends, 'sent') >= FRIEND_SENT_MAX) { err('답을 기다리는 친구 신청이 너무 많아요. 보낸 신청을 정리해 주세요'); return; }
    const theirs = this.store.friendLinks(target.id);
    if (countRel(theirs, 'friend') >= FRIEND_MAX) { err('상대의 친구 목록이 가득 찼어요'); return; }
    if (countRel(theirs, 'got') >= FRIEND_GOT_MAX) { err('상대가 받은 친구 신청이 너무 많아요'); return; }
    this.store.requestFriend(me.id, target.id, now);
    s.requested.set(target.id, now);
    this.loadFriends(s);
    this.pushFriends(s, true);
    this.send(s, { t: 'notice', message: `${target.name}님에게 친구 신청을 보냈어요` });
    const o = this.online.get(target.id);
    if (o) {
      this.loadFriends(o);
      this.pushFriends(o, true);
      this.send(o, { t: 'friendNote', kind: 'request', uid: s.uid, name: me.name });
    }
  }

  private friendAccept(s: Session, uid: unknown): void {
    const rec = s.friends.find((f) => f.uid === uid && f.rel === 'got');
    if (!rec) { this.send(s, { t: 'error', message: '받은 친구 신청이 없어요' }); return; }
    this.acceptFriend(s, rec);
  }

  private acceptFriend(s: Session, rec: FriendRec): void {
    const me = s.profile!;
    const err = (message: string) => this.send(s, { t: 'error', message });
    const theirs = this.store.friendLinks(rec.id);
    if (!theirs.some((l) => l.other === me.id && l.rel === 'sent')) {
      this.loadFriends(s);
      this.pushFriends(s, true);
      err('그 친구 신청은 이미 사라졌어요');
      return;
    }
    if (countRel(s.friends, 'friend') >= FRIEND_MAX) { err(`친구는 ${FRIEND_MAX}명까지 사귈 수 있어요`); return; }
    if (countRel(theirs, 'friend') >= FRIEND_MAX) { err('상대의 친구 목록이 가득 찼어요'); return; }
    this.store.makeFriends(me.id, rec.id, Date.now());
    this.loadFriends(s);
    this.pushFriends(s, true);
    this.send(s, { t: 'notice', message: `${rec.name}님과 친구가 되었어요` });
    const o = this.online.get(rec.id);
    if (o) {
      this.loadFriends(o);
      this.pushFriends(o, true);
      this.send(o, { t: 'friendNote', kind: 'accepted', uid: s.uid, name: me.name });
    }
  }

  /** 받은 신청 거절 / 보낸 신청 취소 / 친구 끊기. 상대에게 따로 알리지 않는다(목록에서만 빠진다) */
  private friendRemove(s: Session, uid: unknown): void {
    const rec = s.friends.find((f) => f.uid === uid);
    if (!rec) { this.pushFriends(s, true); return; }
    this.store.unfriend(s.profile!.id, rec.id);
    this.loadFriends(s);
    this.pushFriends(s, true);
    this.refreshFriendsOf([rec.id]);
  }
}
