/**
 * 클라이언트 ↔ 서버 메시지(WebSocket, JSON 한 줄씩).
 * 서버가 판의 모든 난수와 규칙을 처리하고, 클라이언트는 행동 요청만 보낸다.
 */
import type { BoardId, CharId, DeckCards, ModeId } from './data.ts';
import type { CharWear, DecoId, DecoKind, Look } from './deco.ts';
import type { FriendRel } from './friends.ts';
import type { MatchKind, Profile, SeasonRecord, Summoned } from './progression.ts';
import type { ReportReason } from './report.ts';
import type { StoryOutcome } from './story.ts';
import type { PayWith } from './wallet.ts';
import type { Action, GameEvent, GameView } from './rules.ts';
export type { Profile };

/**
 * 3: hello 에 build(빌드 번호)를 보내고, 서버가 {t:'update'} 로 업데이트를 요구할 수 있다(자동 업데이트).
 * 4: 판 방식(개인전·2:2·3:3)과 판(지도) 고르기. 게임 상태에 mode·편(side)이 생겼다.
 *    (같은 4 안에서 Google 로그인 google·googleSwitch, 채팅 chat·광장 plaza·초대 invite·알림 notice,
 *    친구 friendAdd·friendAccept·friendRemove·friends·friendNote, 랭킹 ranking·시즌 보상 season, result 의 kind·delta,
 *    관전 watch·unwatch·watchEnd·watchers, start 의 watch, plaza 의 matches, 상태 'watch',
 *    하루 미션·출석·우편 daily·missionClaim·mailClaim·attend, 카드 덱 setDeck·useDeck, 보기의 deck·pile,
 *    꾸미기 buyDeco·wearDeco, 자리 정보의 look(주사위 dice 포함), 광장·방의 plate, 방 자리의 wear, 선물 코드 redeem·gift, 튜토리얼 보상 tutorialDone, 신고 report·자리 정보의 uid, 도감 선물 dexClaim,
 *    다이아 충전 purchase·purchases·welcome 의 pay, buyDeco 의 pay, 반짝 조각 상점 sparkBuy·summoned 의 spark,
 *    채팅 귓속말 friend(chat 의 to, 줄의 to·toName)·길드 채팅 guild, 길드 guild·guildList·guildCreate·guildJoin·guildLeave·guildKick·guildMaster·guildNotice, 채팅 줄의 lead 를 더했다.
 *    모르는 메시지는 서로 무시하므로 버전은 그대로)
 * 올리면 예전 앱은 접속할 수 없다. 올릴 때는 업데이트 묶음을 먼저 내보내고 서버를 바꾼다(docs/04)
 */
export const PROTOCOL_VERSION = 4;
export const EMOTES = ['hi', 'gg', 'wow', 'sorry'] as const;
export type EmoteId = (typeof EMOTES)[number];

/** look: 그 자리의 꾸미기(팀 캐릭터 장식·물풍선·주사위·이름표, src/shared/deco.ts) */
/** uid: 사람 자리의 공개 번호(차단·친구 신청·신고에 쓴다, AI·튜토리얼은 없음) */
export interface SeatInfo { seat: number; name: string; bot: boolean; connected: boolean; team: { id: CharId; level: number }[]; look?: Look; uid?: string }
/** 방에서 고르는 판: 판 id 또는 무작위 */
export type BoardPick = BoardId | 'random';
/**
 * 채팅하는 곳: 광장(판 밖의 모두) / 방 / 판(모두) / 판(우리 편만, 팀전) / 친구 한 명에게(귓속말) / 길드.
 * 앱의 채팅 칸 전체·팀·친구·길드(src/ui/chat-hub.ts): 전체 = 광장(판 안에서는 판 모두), 팀 = 방(판 안에서는 우리 편)
 */
export type ChatChannel = 'plaza' | 'room' | 'match' | 'side' | 'friend' | 'guild';
export const CHAT_CHANNELS: readonly ChatChannel[] = ['plaza', 'room', 'match', 'side', 'friend', 'guild'];
/**
 * 채팅 한 줄. uid 는 보낸 사람의 공개 번호(계정 번호에서 만든 것, 차단에 쓴다). sys 는 서버 알림(들어옴·나감).
 * seat 은 판 채팅에서 보낸 자리. to·toName 은 귓속말(friend)을 받는 친구. lead 는 보낸 사람의 대표 캐릭터(판에서는 그 판의 맨 앞, 채팅 줄 얼굴)
 */
export interface ChatLine { ch: ChatChannel; id: number; uid: string; name: string; text: string; at: number; seat?: number; sys?: boolean; to?: string; toName?: string; lead?: CharId }
/** 접속한 사람의 지금 상태(watch: 다른 판 관전 중) */
export type UserState = 'lobby' | 'room' | 'queue' | 'match' | 'watch';
/** 관전할 수 있는 지금 하는 판(광장 목록). 연습 판은 넣지 않는다 */
export interface LiveMatch { id: string; kind: MatchKind; mode: ModeId; board: BoardId; players: { name: string; lead: CharId; bot: boolean }[]; watchers: number }
/** 한 판을 관전할 수 있는 사람 수 */
export const WATCH_MAX = 20;
/** 광장의 접속자 목록 한 줄. lead: 팀 맨 앞(공격 자리) 캐릭터. points: 이번 시즌 랭크 점수(랭크전을 했을 때만). plate: 이름표 */
export interface OnlineUser { uid: string; name: string; lead: CharId; state: UserState; games: number; firsts: number; points?: number; plate?: DecoId }
/** 랭킹 한 줄(src/shared/ranking.ts). wins: 개인전 1등·팀전 이김 */
export interface RankRow { rank: number; uid: string; name: string; lead: CharId; points: number; games: number; wins: number }
/** 랭킹에 보여 주는 인원 */
export const RANKING_MAX = 100;
/** 광장 접속자 목록에 보내는 최대 인원 */
export const PLAZA_LIST_MAX = 100;
/** 광장에서 새로 들어온 사람에게 보여 주는 지난 글 수(서버 메모리에만 있다) */
export const PLAZA_HISTORY = 40;

/**
 * 친구 목록 한 줄(src/shared/friends.ts). state: 친구가 접속해 있으면 지금 상태, 아니면 'off'
 * (신청만 한 사이에는 접속 여부를 알리지 않는다). room: 친구가 방에 있으면 그 방 코드(같이 하기). at: 친구가 된·신청한 때
 */
export interface Friend { uid: string; name: string; lead: CharId; rel: FriendRel; state: UserState | 'off'; games: number; firsts: number; at: number; room?: string; points?: number }

/** 길드원 한 줄. state: 접속해 있으면 지금 상태, 아니면 'off'. at: 들어온 때 */
export interface GuildMember { uid: string; name: string; lead: CharId; master: boolean; state: UserState | 'off'; at: number; games: number; points?: number }
/** 내 길드(src/shared/guild.ts). members 는 길드장, 들어온 차례 */
export interface GuildInfo { id: string; name: string; notice: string; max: number; at: number; members: GuildMember[] }
/** 길드 목록 한 줄(들어갈 길드 고르기) */
export interface GuildRow { id: string; name: string; notice: string; members: number; max: number; master: string }

/** 방 안의 사람: side 는 팀전에서 고른 편(0 빨강, 1 파랑) */
/** wear: 대표 캐릭터(team[0])가 입은 장식(방 자리에 입은 모습으로 세운다) */
export interface RoomMember { name: string; team: { id: CharId; level: number }[]; side: number; host: boolean; plate?: DecoId; wear?: CharWear }

export type ClientMsg =
  /** build: 앱의 빌드 번호(config.ts BUILD_ID). 서버가 내보낸 최신 묶음과 다르면 update 를 받는다 */
  | { t: 'hello'; v: number; token?: string; build?: string }
  | { t: 'rename'; name: string }
  | { t: 'setTeam'; team: CharId[] }
  | { t: 'levelUp'; id: CharId }
  | { t: 'summon' }
  /** 빠른 대전: 판 방식마다 따로 줄을 선다. 판은 무작위 */
  | { t: 'quick'; mode?: ModeId }
  | { t: 'cancel' }
  /** 줄 서는 중: 더 기다리지 않고 빈자리를 AI 로 채워 바로 시작(같은 줄의 사람들도 함께 시작) */
  | { t: 'quickNow' }
  | { t: 'practice'; mode?: ModeId; board?: BoardPick }
  | { t: 'createRoom'; mode?: ModeId }
  | { t: 'joinRoom'; code: string }
  /** 방장: 판 방식·판 바꾸기 */
  | { t: 'roomSet'; mode?: ModeId; board?: BoardPick }
  /** 팀전 방에서 내 편 바꾸기 */
  | { t: 'roomSide' }
  | { t: 'startRoom' }
  | { t: 'leave' }
  | { t: 'act'; a: Action }
  | { t: 'emote'; id: EmoteId }
  /** 내 계정(손님 프로필)을 서버에서 지운다. 판 도중에는 안 됨 */
  | { t: 'deleteAccount' }
  /**
   * Google 로그인: 앱이 받은 Google ID 토큰. 서버가 서명을 확인한 뒤 이 계정을 연결하거나,
   * 이미 다른 기록에 연결된 Google 계정이면 그 기록을 알려 준다(google other). auto: 앱이 켜질 때 저절로 한 로그인
   */
  | { t: 'google'; idToken: string; auto?: boolean }
  /** google other 를 받은 뒤 "그 기록으로 바꾸기" */
  | { t: 'googleSwitch' }
  /** 채팅 보내기(src/shared/chat.ts 로 다듬어 같은 곳에 있는 사람에게 보낸다). to: 귓속말(friend)을 받을 친구의 공개 번호 */
  | { t: 'chat'; ch: ChatChannel; text: string; to?: string }
  /** 광장 화면을 열었다/닫았다: 연 동안 접속자 목록을 받는다(열 때 지난 글도) */
  | { t: 'plaza'; open: boolean }
  /** 내가 있는 방으로 그 사람을 부른다 */
  | { t: 'invite'; uid: string }
  /** 친구 신청: 접속한 사람(uid, 광장·방·판에서 이름을 눌러) 또는 친구 코드(code). 그 사람이 나에게 신청했으면 바로 친구 */
  | { t: 'friendAdd'; uid?: string; code?: string }
  /** 받은 친구 신청 수락 */
  | { t: 'friendAccept'; uid: string }
  /** 받은 신청 거절 / 보낸 신청 취소 / 친구 끊기 */
  | { t: 'friendRemove'; uid: string }
  /** 이번 시즌 랭킹 보기 */
  | { t: 'ranking' }
  /** 관전 시작: 그 사람(공개 번호 uid)이 하는 판, 또는 광장 목록의 판(match) */
  | { t: 'watch'; uid?: string; match?: string }
  /** 관전 그만두기 */
  | { t: 'unwatch' }
  /** 오늘의 미션·출석·우편을 새로 맞춘다(날이 바뀌었을 수 있을 때. 바뀐 게 있으면 profile·attend 를 받는다) */
  | { t: 'daily' }
  /** 다 한 미션 보상 받기(idx: 오늘 미션 자리) / 모든 미션 보너스('bonus') */
  | { t: 'missionClaim'; idx: number | 'bonus' }
  /** 우편 받기: id 가 있으면 그 우편, 없으면 모두 */
  | { t: 'mailClaim'; id?: number }
  /** 선물 코드 넣기(src/shared/gift.ts). 받으면 profile 과 gift 를, 아니면 error 를 받는다 */
  | { t: 'redeem'; code: string }
  /** 도감 선물 받기(src/shared/dex.ts): key 는 'c:캐릭터' · 'b:인연', 'all' 이면 받을 수 있는 것 모두 */
  | { t: 'dexClaim'; key: string }
  /** 카드 덱 저장(slot: 덱 칸, cards: 카드별 장수, name: 덱 이름) */
  | { t: 'setDeck'; slot: number; cards: DeckCards; name?: string }
  /** 판에 가져갈 덱 고르기 */
  | { t: 'useDeck'; slot: number }
  /** 꾸미기 사기(pay: 코인·다이아, 없으면 코인). 장식이면 char 에게 바로 입힌다 */
  | { t: 'buyDeco'; id: DecoId; char?: CharId; pay?: PayWith }
  /**
   * 다이아 충전: Google Play 결제를 마친 구매 정보(data, Google Play 의 JSON 글 그대로)와 서명. 서버가 확인하고 purchase 로 답한다.
   * 앱은 답이 granted·done 일 때만 Google Play 에 '다 썼다'(consume)를 알린다. 끝나지 않은 결제는 접속할 때마다 다시 보낸다
   */
  | { t: 'purchase'; data: string; signature: string }
  /** 내 충전 기록 보기 */
  | { t: 'purchases' }
  /**
   * 반짝 조각 상점(src/shared/sparks.ts): summon 뽑기 1번(뽑기처럼 summoned 를 받는다) / shard 캐릭터(char) 조각 n 개 /
   * deco 이번 주 꾸미기(id, 장식·물풍선·주사위면 char 에게)
   */
  | { t: 'sparkBuy'; item: 'summon' | 'shard' | 'deco'; char?: CharId; n?: number; id?: DecoId }
  /** 꾸미기 입히기·떼기(id null). 장식(머리·등·손)은 char 가 있어야 한다 */
  | { t: 'wearDeco'; kind: DecoKind; id: DecoId | null; char?: CharId }
  /** 튜토리얼을 끝까지 했다(판은 기기 안에서 돈다. 서버는 처음 한 번만 코인을 준다) */
  | { t: 'tutorialDone' }
  /** 이야기 판 단계 시작(src/shared/story.ts 의 단계 id, 열린 단계만) */
  | { t: 'story'; stage: string }
  /** 별 상자 열기(STAR_BOXES 의 n) */
  | { t: 'storyBox'; n: number }
  /** 다른 이용자 신고(uid: 공개 번호, text: 적은 글 100자까지). 서버가 notice 로 받았다고 알린다 */
  | { t: 'report'; uid: string; reason: ReportReason; text?: string }
  /** 내 길드 정보와 길드 채팅 지난 글 받기(길드 화면을 열 때) */
  | { t: 'guild' }
  /** 들어갈 길드 목록(q: 이름 찾기). guildList 로 답한다 */
  | { t: 'guildList'; q?: string }
  /** 길드 만들기(코인 GUILD_COST) / 들어가기 / 나가기 */
  | { t: 'guildCreate'; name: string }
  | { t: 'guildJoin'; id: string }
  | { t: 'guildLeave' }
  /** 길드장: 내보내기 / 길드장 넘기기(uid: 길드원 공개 번호) / 공지 쓰기 */
  | { t: 'guildKick'; uid: string }
  | { t: 'guildMaster'; uid: string }
  | { t: 'guildNotice'; text: string };

/**
 * 충전 확인 결과. granted: 지금 다이아를 넣었다 / done: 전에 이 계정에 넣었다(둘 다 앱이 consume) /
 * pending: 아직 결제 중(끝나면 다시 보낸다) / later: 지금은 확인할 수 없다(나중에 다시) / rejected: 받을 수 없는 결제(서명이 틀림·다른 계정 등)
 */
export type PurchaseState = 'granted' | 'done' | 'pending' | 'later' | 'rejected';
/** 충전 기록 한 줄(order: Google 주문 번호, 영수증·환불 문의에 쓴다) */
export interface PurchaseLog { at: number; product: string; gems: number; order: string }

/** Google 계정에 연결된 다른 기록(바꿀지 묻을 때 보여 준다) */
export interface RecordSummary { name: string; coins: number; chars: number; games: number; firsts: number }

export type ServerMsg =
  /** google: 이 계정이 Google 계정에 연결되어 있다 */
  /** pay: 서버가 다이아 충전을 받는다(Google Play 공개 키가 있다) */
  | { t: 'welcome'; token: string; profile: Profile; google?: boolean; uid?: string; pay?: boolean }
  /**
   * Google 로그인 결과. linked: 이 계정이 연결됨 / other: 그 Google 계정은 다른 기록에 연결되어 있음(googleSwitch 로 바꿀 수 있다)
   * failed: 확인하지 못함(auto 로그인이면 앱은 조용히 넘긴다)
   */
  | { t: 'google'; state: 'linked' } | { t: 'google'; state: 'other'; other: RecordSummary } | { t: 'google'; state: 'failed'; message: string }
  | { t: 'profile'; profile: Profile; note?: string; summoned?: Summoned }
  | { t: 'error'; message: string }
  | { t: 'queue'; mode: ModeId; waiting: number; need: number; seconds: number }
  | { t: 'room'; code: string; host: boolean; mode: ModeId; board: BoardPick; members: RoomMember[]; me: number }
  /** watch: 관전(seat 은 -1, 카드는 모두 가려진다). watchers: 지금 관전하는 사람 수 */
  /** tutorial: 기기 안에서 도는 튜토리얼 판(서버는 보내지 않는다) */
  | { t: 'start'; matchId: string; seat: number; seats: SeatInfo[]; state: GameView; timeLeft: number; practice: boolean; watch?: boolean; watchers?: number; tutorial?: boolean }
  | { t: 'events'; events: GameEvent[]; state: GameView; timeLeft: number }
  | { t: 'seats'; seats: SeatInfo[] }
  | { t: 'emote'; seat: number; id: EmoteId }
  /** place: 개인전은 등수, 팀전은 이긴 편 1 · 진 편 2. kind: 랭크전·친선전·연습. delta: 랭크 점수 변화(랭크전만) */
  /** story: 이야기 판 결과(받은 별·처음 깸·보상) */
  | { t: 'result'; ranking: number[]; coins: number; place: number; profile: Profile; kind?: MatchKind; delta?: number; story?: StoryOutcome }
  | { t: 'left' }
  /** 계정을 지웠다. 이 연결은 더 이상 계정이 없다(다시 hello 하면 새 손님 계정) */
  | { t: 'deleted' }
  | { t: 'chat'; line: ChatLine }
  /** 광장 접속자 목록(online: 모두 몇 명인지). history 는 광장을 열 때만 */
  | { t: 'plaza'; online: number; users: OnlineUser[]; history?: ChatLine[]; matches?: LiveMatch[] }
  /** 다른 사람이 방으로 불렀다 */
  | { t: 'invite'; from: string; uid: string; code: string; mode: ModeId }
  /** 알림 한 줄(초대를 보냈음 등). 앱은 잠깐 띄운다 */
  | { t: 'notice'; message: string }
  /** 내 친구 코드와 친구 목록(접속하면 한 번, 그 뒤로는 바뀌었을 때) */
  | { t: 'friends'; code: string; list: Friend[] }
  /** 친구 소식: request 친구 신청을 받음 / accepted 내 신청을 받아 줌 / online 친구가 접속함 */
  | { t: 'friendNote'; kind: 'request' | 'accepted' | 'online'; uid: string; name: string }
  /** 이번 시즌 랭킹 위쪽 RANKING_MAX 명과 내 순위(랭크전을 안 했으면 null) */
  | { t: 'ranking'; season: string; top: RankRow[]; me: { rank: number; points: number } | null }
  /** 지난 시즌이 끝났다: 등급 보상 코인을 받았다(접속할 때 한 번) */
  | { t: 'season'; ended: SeasonRecord }
  /** 오늘 처음 접속해 출석 도장을 찍었다: 7일 판의 count 째 날, 선물 coins 는 우편함으로 갔다. total: 모두 몇 번 출석했나 */
  | { t: 'attend'; count: number; coins: number; total: number }
  /** 선물 코드로 받은 것(title: 선물 이름, got: 받은 것 한 줄씩. 바뀐 프로필은 profile 로 먼저 온다) */
  | { t: 'gift'; title: string; got: string[] }
  /** 충전 확인 결과(token: 구매 토큰, PurchaseState). 다이아를 넣었으면 바뀐 profile 이 먼저 온다 */
  | { t: 'purchase'; token: string; state: PurchaseState; message?: string }
  /** 내 충전 기록(새것부터) */
  | { t: 'purchases'; list: PurchaseLog[] }
  /** 관전하던 판이 끝났다(ranking: 순위 자리 번호) */
  | { t: 'watchEnd'; ranking: number[] }
  /** 판을 관전하는 사람 수가 바뀌었다(판 사람과 관전하는 사람 모두에게) */
  | { t: 'watchers'; n: number }
  /** 내 길드(없으면 null). 접속할 때, 길드가 바뀌었을 때, guild 를 물었을 때(그때는 길드 채팅 지난 글 history 도) */
  | { t: 'guild'; guild: GuildInfo | null; history?: ChatLine[] }
  /** 들어갈 길드 목록(인원이 많은 차례) */
  | { t: 'guildList'; list: GuildRow[] }
  /** 새 버전이 나왔다: 앱은 "업데이트가 필요합니다"를 띄우고 끝낸다(다음에 켤 때 자동 업데이트). 서버는 바로 연결을 끊는다 */
  | { t: 'update' };

/** 행동 제한 시간(초) */
export const TURN_SECONDS = 15;
/** 빠른 대전: 사람을 기다리는 최대 시간(초). 지나면 빈자리를 봇으로 채운다(기다리기 싫으면 '바로 시작') */
export const QUEUE_SECONDS = 6;

/**
 * 두 팀이 모두 AI 인 전투: 전투 무대를 열지 않고 판 위에 결과만 짧게 보여 준다(사람이 기다리는 시간을 줄인다).
 * bots[seat] = 그 자리가 AI 인지(SeatInfo.bot, 판 상태의 players[].bot 과 같다).
 */
export function quickBattle(bots: readonly boolean[], a: number, b: number): boolean {
  return !!bots[a] && !!bots[b];
}
/**
 * 팀전 판 시작 연출(ms): 판 이름 띄우기(FIRST_BANNER_MS) 뒤 선공 주사위 굴리기(FIRST_DIE_MS, ui/overlays.ts showFirstDie).
 * 서버는 판을 연 뒤 이만큼(startDelayMs) 기다렸다가 첫 행동을 받는다 → 주사위 색을 본 뒤에 첫 차례가 온다
 */
export const FIRST_BANNER_MS = 900;
export const FIRST_DIE_MS = 2200;
export const FIRST_ROLL_MS = FIRST_BANNER_MS + FIRST_DIE_MS;
export function startDelayMs(s: { firstRoll?: unknown }): number {
  return s.firstRoll ? FIRST_ROLL_MS : 0;
}
/** 짧은 전투를 보여 주는 시간(ms): 맞붙음, 결과 */
export const QUICK_CLASH_MS = 500;
export const QUICK_BATTLE_MS = 2000;

/**
 * 이벤트를 화면에 보여 주는 데 걸리는 대략의 시간(ms).
 * 서버는 이만큼 기다린 뒤 봇을 움직이고 제한 시간을 센다 → 사람이 애니메이션을 다 본 뒤에 차례가 온다.
 * bots: 자리마다 AI 인지. AI 끼리 싸우면 전투 시간을 짧게 잡는다(quickBattle).
 */
export function animMs(events: GameEvent[], bots: readonly boolean[] = []): number {
  let ms = 0;
  for (const e of events) {
    switch (e.e) {
      case 'roll': ms += 1000; break;
      case 'move': ms += 180 * e.path.length; break;
      case 'push': ms += 150 * e.path.length + 300; break;
      case 'help': ms += 900; break;
      case 'jump': ms += 900; break;
      case 'clash': ms += quickBattle(bots, e.a, e.b) ? QUICK_CLASH_MS : 1400; break;
      case 'battle': ms += quickBattle(bots, e.a.seat, e.b.seat) ? QUICK_BATTLE_MS : 6000; break;
      case 'out': ms += 1300; break;
      // 이야기 판: 몬스터 싸움은 짧은 판 위 싸움(보스는 조금 길게), 물폭탄
      case 'mclash': ms += 700; break;
      case 'mfight': ms += e.boss ? 3600 : 2600; break;
      case 'mdown': ms += e.boss ? 1600 : 700; break;
      case 'mform': ms += 2600; break;
      case 'bomb': ms += 500; break;
      case 'boom': ms += e.seat !== null ? 1200 : 700; break;
      case 'fate': case 'escape': ms += 1300; break;
      case 'jail': case 'trap': case 'item': case 'joker': ms += 700; break;
      case 'skill': ms += 900; break;
      case 'tile': ms += 450; break;
      case 'draw': case 'steal': ms += 400; break;
      case 'boost': case 'pass': ms += 300; break;
      case 'skip': ms += 600; break;
      case 'finish': case 'end': ms += 800; break;
      default: break;
    }
  }
  return ms;
}
